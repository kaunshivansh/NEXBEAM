import { PQHandshake, type HandshakeResult } from '../crypto/PQHandshake';
import { AEAD } from '../crypto/AEAD';
import { ChunkStore } from './ChunkStore';
import { SessionManager } from './SessionManager';
import { ResumptionManager, type ResumptionState } from './ResumptionManager';
import { ChunkScheduler } from './ChunkScheduler';
import { TransferProtocol } from '../protocol/TransferProtocol';
import type { SackPayload } from '../protocol/TransferProtocol';
import type { ControlMessage, FileMetadataPayload } from '../protocol/MessageTypes';
import { bytesToHex, computeSHA3, buildMerkleRoot } from '../crypto/Integrity';

export interface TransferEngineDelegate {
  onProgress: (progress: { progress: number; bytesTransferred: number; totalBytes: number; speed: number }) => void;
  onSuccess: (result: Blob | string, fileName: string) => void;
  onError: (message: string) => void;
  sendControlMessage: (msg: ControlMessage) => void;
  sendBinaryChunk: (data: Uint8Array) => void;
  getConnection?: () => unknown;
}

export class TransferEngine {
  private delegate: TransferEngineDelegate;
  private handshake: PQHandshake;
  private handshakeCompleted = false;
  private finalized = false;

  private isInitiator: boolean;

  // Session keys derived from PQHandshake
  private encryptKey: Uint8Array | null = null;
  private decryptKey: Uint8Array | null = null;

  // Active Session State
  private sessionState: ResumptionState | null = null;
  private scheduler = new ChunkScheduler();
  private file: File | null = null;
  
  // Timing metrics for RTT and throughput
  private startTime = 0;
  private lastChunkTimes = new Map<number, number>();

  // SACK debouncing (coalescing)
  private sackScheduled = false;
  private sackTimeout: ReturnType<typeof setTimeout> | null = null;

  constructor(isInitiator: boolean, delegate: TransferEngineDelegate) {
    this.isInitiator = isInitiator;
    this.delegate = delegate;

    this.handshake = new PQHandshake(
      isInitiator,
      delegate.sendControlMessage,
      (result) => this.handleHandshakeSuccess(result),
      (err) => this.delegate.onError(`Handshake failed: ${err.message}`)
    );
  }

  // Generate handshakes on connection open
  startHandshake(): void {
    this.handshake.start();
  }

  private handleHandshakeSuccess(result: HandshakeResult) {
    this.encryptKey = result.senderKey;
    this.decryptKey = result.receiverKey;
    this.handshakeCompleted = true;
    console.log('Post-Quantum hybrid handshake completed successfully!');
  }

  // Handle incoming control messages
  async handleControlMessage(msg: ControlMessage): Promise<void> {
    if (msg.type === 'connection_approved') {
      if (this.isInitiator) {
        this.startHandshake();
      }
      return;
    }

    if (!this.handshakeCompleted) {
      await this.handshake.handleMessage(msg);
      return;
    }

    if (msg.type === 'metadata') {
      const meta = msg as FileMetadataPayload;
      
      // Get or resume existing session dynamically
      this.sessionState = await SessionManager.getOrResumeSession(
        meta.name,
        meta.size,
        meta.merkleRoot,
        meta.chunkSize,
        meta.merkleLeaves
      );

      // Validate resumed session metadata matches incoming metadata (Optimization 13)
      if (
        this.sessionState.merkleRoot !== meta.merkleRoot ||
        this.sessionState.chunkSize !== meta.chunkSize ||
        this.sessionState.fileSize !== meta.size
      ) {
        await ResumptionManager.deleteSessionState(this.sessionState.sessionId);
        this.sessionState = await SessionManager.startNewSession(
          meta.name,
          meta.size,
          meta.merkleRoot,
          meta.chunkSize,
          meta.merkleLeaves
        );
      }
      
      this.finalized = false;
      this.startTime = Date.now();
      
      this.delegate.onProgress({
        progress: SessionManager.getProgress(this.sessionState),
        bytesTransferred: Math.min(
          this.sessionState.completedCount * this.sessionState.chunkSize,
          this.sessionState.fileSize
        ),
        totalBytes: this.sessionState.fileSize,
        speed: 0
      });

      // Check if file is already fully received (fixes the stuck screen bug!)
      if (this.sessionState.completedCount === this.sessionState.completedChunks.length && !this.finalized) {
        this.finalized = true;
        this.forceFlushSack(); // Force SACK acknowledgement immediately
        try {
          const result = await ChunkStore.finalizeFile(
            this.sessionState.sessionId,
            this.sessionState.completedChunks.length,
            this.sessionState.fileName,
            'application/octet-stream'
          );

          this.delegate.onSuccess(
            result,
            this.sessionState.fileName
          );

          this.delegate.sendControlMessage({
            type: 'complete',
            sessionId: this.sessionState.sessionId
          });
        } catch (err: unknown) {
          this.finalized = false;
          const msg = err instanceof Error ? err.message : String(err);
          this.delegate.onError(`Failed to stitch file: ${msg}`);
        }
        return;
      }

      // Request missing chunks by sending the SACK bitmap back
      this.sendSack();
    }

    else if (msg.type === 'sack') {
      const sack = msg as SackPayload;
      if (!this.sessionState) return;

      // Update RTT metrics from SACK response
      const now = Date.now();
      const lastSentTime = this.lastChunkTimes.get(sack.cumulativeAck);
      if (lastSentTime) {
        const rttSample = now - lastSentTime;
        this.scheduler.updateMetrics(rttSample, false);
      }

      // Mark peer completed chunks based on SACK
      const completed = this.sessionState.completedChunks;
      for (let i = 0; i <= sack.cumulativeAck; i++) {
        if (!completed[i]) {
          completed[i] = true;
          this.sessionState.completedCount++;
        }
      }
      for (const idx of sack.sackList) {
        if (!completed[idx]) {
          completed[idx] = true;
          this.sessionState.completedCount++;
        }
      }
      await ResumptionManager.saveSessionState(this.sessionState);

      const completedCount = this.sessionState.completedCount;
      const bytesTransferred = completedCount * this.sessionState.chunkSize;
      const elapsed = (Date.now() - this.startTime) / 1000;

      this.delegate.onProgress({
        progress: SessionManager.getProgress(this.sessionState),
        bytesTransferred: Math.min(bytesTransferred, this.sessionState.fileSize),
        totalBytes: this.sessionState.fileSize,
        speed: elapsed > 0 ? bytesTransferred / elapsed : 0
      });

      // Transmit the next sliding window batch of chunks
      await this.sendNextBatch();
    }

    else if (msg.type === 'complete') {
      if (!this.sessionState) return;
      this.delegate.onSuccess('File sent successfully!', this.sessionState.fileName);
    }

    else if (msg.type === 'ping') {
      // Keepalive ping no-op
      return;
    }
  }

  // Handle incoming encrypted binary data blocks
  async handleBinaryBlock(data: Uint8Array): Promise<void> {
    if (!this.decryptKey || !this.sessionState) return;

    try {
      // Data format: [4 bytes chunkIndex] + [IV/AES-GCM encrypted payload]
      const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
      const chunkIndex = view.getUint32(0, false);
      const ciphertext = data.subarray(4);

      // Decrypt chunk dynamically using AES-GCM
      const decrypted = await AEAD.decryptChunk(this.decryptKey, chunkIndex, ciphertext);

      // Verify block integrity using SHA3-256 (Merkle Leaf Validation - Optimization 8)
      if (this.sessionState.merkleLeaves) {
        const leafHash = bytesToHex(computeSHA3(decrypted));
        const expectedLeaf = this.sessionState.merkleLeaves[chunkIndex];
        if (expectedLeaf && leafHash !== expectedLeaf) {
          this.delegate.onError(`Merkle leaf mismatch at chunk ${chunkIndex} — data integrity violation`);
          return;
        }
      }

      // Write chunk to IndexedDB/Native file cache
      await ChunkStore.writeChunk(this.sessionState.sessionId, chunkIndex, decrypted);
      
      // Update in-memory state so SACK can be generated correctly from it
      if (chunkIndex >= 0 && chunkIndex < this.sessionState.completedChunks.length && !this.sessionState.completedChunks[chunkIndex]) {
        this.sessionState.completedChunks[chunkIndex] = true;
        this.sessionState.completedCount++;
      }
      await SessionManager.markChunkCompleted(this.sessionState.sessionId, chunkIndex);

      const elapsed = (Date.now() - this.startTime) / 1000;
      const completedCount = this.sessionState.completedCount;
      const bytesTransferred = completedCount * this.sessionState.chunkSize;
      
      this.delegate.onProgress({
        progress: SessionManager.getProgress(this.sessionState),
        bytesTransferred: Math.min(bytesTransferred, this.sessionState.fileSize),
        totalBytes: this.sessionState.fileSize,
        speed: elapsed > 0 ? bytesTransferred / elapsed : 0
      });

      // Send SACK acknowledgement back to sender (Optimization 6: debounced)
      this.scheduleSack();

      // Check if file is fully received and not already finalized
      if (completedCount === this.sessionState.completedChunks.length && !this.finalized) {
        this.finalized = true;
        this.forceFlushSack(); // Force final SACK immediately
        try {
          const result = await ChunkStore.finalizeFile(
            this.sessionState.sessionId,
            this.sessionState.completedChunks.length,
            this.sessionState.fileName,
            'application/octet-stream' // generic fallback
          );

          this.delegate.onSuccess(
            result,
            this.sessionState.fileName
          );

          this.delegate.sendControlMessage({
            type: 'complete',
            sessionId: this.sessionState.sessionId
          });
        } catch (err: unknown) {
          this.finalized = false;
          const msg = err instanceof Error ? err.message : String(err);
          this.delegate.onError(`Failed to stitch file: ${msg}`);
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.delegate.onError(`Block decryption failed: ${msg}`);
    }
  }

  // Initiator sends a file
  async sendFile(file: File): Promise<void> {
    if (!this.encryptKey) {
      this.delegate.onError('Session encryption not established.');
      return;
    }

    this.file = file;

    try {
      const chunkSize = this.scheduler.getChunkSize();
      const totalChunks = Math.ceil(file.size / chunkSize);
      
      // Calculate Merkle tree leaves concurrently using a worker pool (concurrency 16)
      const leaves: Uint8Array[] = new Array(totalChunks);
      let leafIndex = 0;

      const hashWorker = async () => {
        while (true) {
          const i = leafIndex++;
          if (i >= totalChunks) break;
          const slice = file.slice(i * chunkSize, (i + 1) * chunkSize);
          const buf = new Uint8Array(await slice.arrayBuffer());
          leaves[i] = computeSHA3(buf);
        }
      };

      const workers = Array.from({ length: 16 }, () => hashWorker());
      await Promise.all(workers);

      const merkleLeaves = leaves.map(bytesToHex);
      const merkleRoot = bytesToHex(buildMerkleRoot(leaves));

      // Get or resume existing session
      this.sessionState = await SessionManager.getOrResumeSession(
        file.name,
        file.size,
        merkleRoot,
        chunkSize,
        merkleLeaves
      );
      this.finalized = false;

      this.startTime = Date.now();

      // Send metadata descriptor frame
      const meta: FileMetadataPayload = {
        type: 'metadata',
        sessionId: this.sessionState.sessionId,
        name: file.name,
        size: file.size,
        fileType: file.type,
        chunkSize,
        merkleRoot,
        merkleLeaves
      };

      this.delegate.sendControlMessage(meta);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.delegate.onError(`File hashing failed: ${msg}`);
    }
  }

  private sendSack() {
    if (!this.sessionState) return;
    const sack = TransferProtocol.generateSack(this.sessionState.completedChunks);
    this.delegate.sendControlMessage({
      type: 'sack',
      sessionId: this.sessionState.sessionId,
      cumulativeAck: sack.cumulativeAck,
      sackList: sack.sackList
    });
  }

  private scheduleSack(): void {
    if (this.sackScheduled) return;
    this.sackScheduled = true;
    this.sackTimeout = setTimeout(() => {
      this.sackScheduled = false;
      this.sackTimeout = null;
      this.sendSack();
    }, 8);
  }

  private forceFlushSack(): void {
    if (this.sackTimeout) {
      clearTimeout(this.sackTimeout);
      this.sackTimeout = null;
    }
    this.sackScheduled = false;
    this.sendSack();
  }

  private async drainIfNeeded(): Promise<void> {
    if (!this.delegate.getConnection) return;
    const conn = this.delegate.getConnection();
    if (!conn) return;
    const dc = (conn as unknown as { dataChannel?: RTCDataChannel }).dataChannel;
    if (!dc) return;
    const HIGH_WATER = 4 * 1024 * 1024; // 4MB high-water mark
    if (dc.bufferedAmount > HIGH_WATER) {
      await new Promise<void>(resolve => {
        const onLow = () => {
          dc.removeEventListener('bufferedamountlow', onLow);
          resolve();
        };
        dc.addEventListener('bufferedamountlow', onLow);
      });
    }
  }

  private async sendNextBatch(): Promise<void> {
    if (!this.encryptKey || !this.sessionState || !this.file) return;

    const { completedChunks, chunkSize, fileSize } = this.sessionState;
    const windowSize = this.scheduler.getWindowSize();
    const totalChunks = completedChunks.length;

    // Get the SACK status of the receiver (we map out-of-order chunks received)
    const sack = TransferProtocol.generateSack(completedChunks);

    // Compute the next set of chunk indexes to send using sliding window
    const sequence = TransferProtocol.getNextChunkSequence(
      sack.cumulativeAck,
      sack.sackList,
      totalChunks,
      windowSize,
      completedChunks
    );

    if (sequence.length === 0) return;

    // Fan out reads + encrypts concurrently (Optimization 2)
    const encryptedChunks = await Promise.all(
      sequence.map(async (idx) => {
        const start = idx * chunkSize;
        const end = Math.min(start + chunkSize, fileSize);
        const slice = this.file!.slice(start, end);
        const arrayBuffer = await slice.arrayBuffer();
        const encrypted = await AEAD.encryptChunk(this.encryptKey!, idx, new Uint8Array(arrayBuffer));
        
        // Data format: [4 bytes chunkIndex] + [IV/AES-GCM encrypted payload]
        const data = new Uint8Array(4 + encrypted.byteLength);
        const view = new DataView(data.buffer);
        view.setUint32(0, idx, false); // big-endian
        data.set(encrypted, 4);

        this.lastChunkTimes.set(idx, Date.now());
        return data;
      })
    );

    for (const frame of encryptedChunks) {
      await this.drainIfNeeded();
      this.delegate.sendBinaryChunk(frame);
    }
  }
}
