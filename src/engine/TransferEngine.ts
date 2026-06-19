import { PQHandshake, type HandshakeResult } from '../crypto/PQHandshake';
import { AEAD } from '../crypto/AEAD';
import { Capacitor } from '@capacitor/core';
import { ChunkStore } from './ChunkStore';
import { SessionManager } from './SessionManager';
import { ResumptionManager, type ResumptionState } from './ResumptionManager';
import { ChunkScheduler } from './ChunkScheduler';
import type { SackPayload } from '../protocol/TransferProtocol';
import type { ControlMessage, FileMetadataPayload } from '../protocol/MessageTypes';
import { sha3_256 } from '@noble/hashes/sha3.js';
import { bytesToHex, hexToBytes } from '../crypto/Integrity';
import { telemetry } from '../utils/telemetry';

export interface TransferEngineDelegate {
  onProgress: (progress: { progress: number; bytesTransferred: number; totalBytes: number; speed: number }) => void;
  onSuccess: (result: Blob | string, fileName: string) => void;
  onError: (message: string) => void;
  sendControlMessage: (msg: ControlMessage) => void;
  sendBinaryChunk: (data: Uint8Array) => void;
  getConnection?: () => unknown;
  onHandshakeComplete?: (sas: string) => void;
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
  private initialCompletedCount = 0;
  private lastChunkTimes = new Map<number, number>();

  // SACK debouncing (coalescing)
  private sackScheduled = false;
  private sackTimeout: ReturnType<typeof setTimeout> | null = null;

  // Background writes and throttled saves
  private pendingWrites = new Set<Promise<unknown>>();
  private lastStateSaveTime = 0;
  private stateSaveTimeout: ReturnType<typeof setTimeout> | null = null;

  // Continuous sliding-window send state (decoupled from SACK receipt)
  private inFlight = new Set<number>();
  private sendLoopRunning = false;
  private nextUnsentIdx = 0;

  // Periodic retry loop to recover lost chunks and SACKs on unreliable transport
  private retryInterval: ReturnType<typeof setInterval> | null = null;

  // Incremental SACK tracking
  private sackBitsetBytes: Uint8Array | null = null;
  private cumulativeAck = -1;
  private cachedSackHex = '';
  private sackDirty = false;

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
    if (this.delegate.onHandshakeComplete) {
      this.delegate.onHandshakeComplete(result.sas);
    }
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

      // Validate metadata limits and names
      if (meta.size <= 0 || meta.chunkSize <= 0) {
        this.delegate.onError('Invalid file size or chunk size.');
        return;
      }
      const totalChunksCount = Math.ceil(meta.size / meta.chunkSize);
      if (totalChunksCount > 2000000) {
        this.delegate.onError('File requires too many chunks (exceeds limit).');
        return;
      }
      if (!meta.name || meta.name.length > 255 || meta.name.includes('/') || meta.name.includes('\\') || meta.name.includes('..')) {
        this.delegate.onError('Invalid file name.');
        return;
      }

      // Get or resume existing session dynamically
      this.sessionState = await SessionManager.getOrResumeSession(
        meta.name,
        meta.size,
        meta.fileHash,
        meta.chunkSize
      );

      // Validate resumed session metadata matches incoming metadata
      if (
        this.sessionState.fileHash !== meta.fileHash ||
        this.sessionState.chunkSize !== meta.chunkSize ||
        this.sessionState.fileSize !== meta.size
      ) {
        await ResumptionManager.deleteSessionState(this.sessionState.sessionId);
        this.sessionState = await SessionManager.startNewSession(
          meta.name,
          meta.size,
          meta.fileHash,
          meta.chunkSize
        );
      }

      this.finalized = false;
      this.startTime = Date.now();
      this.initialCompletedCount = this.sessionState.completedCount;
      this.initSackTracking();

      this.delegate.onProgress({
        progress: SessionManager.getProgress(this.sessionState),
        bytesTransferred: Math.min(
          this.sessionState.completedCount * this.sessionState.chunkSize,
          this.sessionState.fileSize
        ),
        totalBytes: this.sessionState.fileSize,
        speed: 0
      });

      // Check if file is already fully received
      if (this.sessionState.completedCount === this.sessionState.completedChunks.length && !this.finalized) {
        this.finalized = true;
        this.stopRetryLoop();
        this.forceFlushSack();
        if (this.stateSaveTimeout) {
          clearTimeout(this.stateSaveTimeout);
          this.stateSaveTimeout = null;
        }
        try {
          const result = await ChunkStore.finalizeFile(
            this.sessionState.sessionId,
            this.sessionState.completedChunks.length,
            this.sessionState.fileName,
            'application/octet-stream'
          );

          // Clean up session state and chunk caches
          try {
            await ResumptionManager.deleteSessionState(this.sessionState.sessionId);
            await ChunkStore.clearSession(this.sessionState.sessionId, this.sessionState.completedChunks.length);
          } catch (cleanupErr) {
            console.error('Failed to clean up session:', cleanupErr);
          }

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
      this.startRetryLoop();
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
        telemetry.logEvent('rtt_update', {
          rttSample,
          targetSize: this.scheduler.getChunkSize(),
          cwnd: this.scheduler.getWindowSize()
        });
      }

      // Remove stale in-flight entries
      this.cleanStaleInFlight();

      // Decode SACK bitset and update completed state
      const completed = this.sessionState.completedChunks;
      const bitset = hexToBytes(sack.sackBitset);
      for (let i = 0; i < completed.length; i++) {
        const byteIdx = i >> 3;
        const bitIdx = i & 7;
        if (byteIdx < bitset.length && (bitset[byteIdx] & (1 << bitIdx))) {
          this.inFlight.delete(i);
          if (!completed[i]) {
            completed[i] = true;
            this.sessionState.completedCount++;
          }
        }
      }
      await ResumptionManager.saveSessionState(this.sessionState);

      const completedCount = this.sessionState.completedCount;
      const bytesTransferred = completedCount * this.sessionState.chunkSize;
      const elapsed = (Date.now() - this.startTime) / 1000;
      const newBytes = (completedCount - this.initialCompletedCount) * this.sessionState.chunkSize;

      this.delegate.onProgress({
        progress: SessionManager.getProgress(this.sessionState),
        bytesTransferred: Math.min(bytesTransferred, this.sessionState.fileSize),
        totalBytes: this.sessionState.fileSize,
        speed: elapsed > 0 ? newBytes / elapsed : 0
      });

      // Check if all chunks are now acknowledged by the receiver
      if (completedCount >= this.sessionState.completedChunks.length && !this.finalized) {
        this.finalized = true;
        this.stopRetryLoop();
        this.delegate.onProgress({
          progress: 100,
          bytesTransferred: this.sessionState.fileSize,
          totalBytes: this.sessionState.fileSize,
          speed: elapsed > 0 ? newBytes / elapsed : 0
        });
        // Don't wait for the 'complete' message — sender knows transfer is done
        return;
      }

      // Continuous send loop picks up available window slots automatically
      this.runSendLoop();
    }

    else if (msg.type === 'complete') {
      if (!this.sessionState) return;
      this.finalized = true;
      this.stopRetryLoop();

      // Clean up session state and chunk caches on sender side
      try {
        await ResumptionManager.deleteSessionState(this.sessionState.sessionId);
        await ChunkStore.clearSession(this.sessionState.sessionId, this.sessionState.completedChunks.length);
      } catch (cleanupErr) {
        console.error('Failed to clean up session:', cleanupErr);
      }

      this.delegate.onSuccess('File sent successfully!', this.sessionState.fileName);
    }

    else if (msg.type === 'ping') {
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

      // Decrypt chunk using AES-GCM
      const decrypted = await AEAD.decryptChunk(this.decryptKey, chunkIndex, ciphertext);

      // Write chunk to IndexedDB/Native file cache asynchronously
      const writePromise = ChunkStore.writeChunk(this.sessionState.sessionId, chunkIndex, decrypted);

      // Update in-memory state so SACK can be generated correctly
      if (chunkIndex >= 0 && chunkIndex < this.sessionState.completedChunks.length && !this.sessionState.completedChunks[chunkIndex]) {
        this.sessionState.completedChunks[chunkIndex] = true;
        this.sessionState.completedCount++;

        // Update incremental SACK state
        if (this.sackBitsetBytes) {
          this.sackBitsetBytes[chunkIndex >> 3] |= 1 << (chunkIndex & 7);

          // Increment cumulativeAck if we received the next expected chunk
          if (chunkIndex === this.cumulativeAck + 1) {
            let next = chunkIndex;
            while (next < this.sessionState.completedChunks.length && this.sessionState.completedChunks[next]) {
              this.cumulativeAck = next;
              next++;
            }
          }
          this.sackDirty = true;
        }
      }
      const saveStatePromise = this.saveSessionStateThrottled();

      const combinedPromise = Promise.all([writePromise, saveStatePromise]).then(() => {
        this.pendingWrites.delete(combinedPromise);
      }).catch(err => {
        this.pendingWrites.delete(combinedPromise);
        const msg = err instanceof Error ? err.message : String(err);
        this.delegate.onError(`Storage write failed: ${msg}`);
      });
      this.pendingWrites.add(combinedPromise);

      const elapsed = (Date.now() - this.startTime) / 1000;
      const completedCount = this.sessionState.completedCount;
      const bytesTransferred = completedCount * this.sessionState.chunkSize;
      const newBytes = (completedCount - this.initialCompletedCount) * this.sessionState.chunkSize;

      this.delegate.onProgress({
        progress: SessionManager.getProgress(this.sessionState),
        bytesTransferred: Math.min(bytesTransferred, this.sessionState.fileSize),
        totalBytes: this.sessionState.fileSize,
        speed: elapsed > 0 ? newBytes / elapsed : 0
      });

      // Send SACK acknowledgement back to receiver (debounced)
      this.scheduleSack();

      // Check if file is fully received and not already finalized
      if (completedCount === this.sessionState.completedChunks.length && !this.finalized) {
        this.finalized = true;
        this.stopRetryLoop();
        this.forceFlushSack();

        // Force final save of session state
        if (this.stateSaveTimeout) {
          clearTimeout(this.stateSaveTimeout);
          this.stateSaveTimeout = null;
        }
        const finalSavePromise = ResumptionManager.saveSessionState(this.sessionState);

        // Wait for all background writes and final save to complete before finalizing
        const allWrites = Promise.all([finalSavePromise, ...Array.from(this.pendingWrites)]);
        allWrites.then(async () => {
          try {
            const result = await ChunkStore.finalizeFile(
              this.sessionState!.sessionId,
              this.sessionState!.completedChunks.length,
              this.sessionState!.fileName,
              'application/octet-stream'
            );

            // Verify final hash integrity on web platform
            if (!Capacitor.isNativePlatform() && result instanceof Blob) {
              const hash = sha3_256.create();
              const streamChunk = 1024 * 1024;
              let offset = 0;
              while (offset < result.size) {
                const slice = result.slice(offset, Math.min(offset + streamChunk, result.size));
                const buf = new Uint8Array(await slice.arrayBuffer());
                hash.update(buf);
                offset += streamChunk;
              }
              const calculatedHash = bytesToHex(hash.digest());
              if (calculatedHash !== this.sessionState!.fileHash) {
                throw new Error(`Integrity check failed: hash mismatch. Expected ${this.sessionState!.fileHash}, got ${calculatedHash}`);
              }
            }

            // Clean up session state and chunk caches
            try {
              await ResumptionManager.deleteSessionState(this.sessionState!.sessionId);
              await ChunkStore.clearSession(this.sessionState!.sessionId, this.sessionState!.completedChunks.length);
            } catch (cleanupErr) {
              console.error('Failed to clean up session:', cleanupErr);
            }

            this.delegate.onSuccess(
              result,
              this.sessionState!.fileName
            );

            this.delegate.sendControlMessage({
              type: 'complete',
              sessionId: this.sessionState!.sessionId
            });
          } catch (err: unknown) {
            this.finalized = false;
            const msg = err instanceof Error ? err.message : String(err);
            telemetry.logError(msg, 'TransferEngine: ReconstructFile');
            this.delegate.onError(`Failed to stitch file: ${msg}`);
          }
        }).catch((err: unknown) => {
          this.finalized = false;
          const msg = err instanceof Error ? err.message : String(err);
          telemetry.logError(msg, 'TransferEngine: PendingWritesFinalization');
          this.delegate.onError(`Storage writes failed during finalization: ${msg}`);
        });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      telemetry.logError(msg, 'TransferEngine: BlockDecryption');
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

      // Single-pass streaming SHA3-256 of the entire file
      const hash = sha3_256.create();
      const streamChunk = 1024 * 1024;
      let offset = 0;
      while (offset < file.size) {
        const slice = file.slice(offset, Math.min(offset + streamChunk, file.size));
        const buf = new Uint8Array(await slice.arrayBuffer());
        hash.update(buf);
        offset += streamChunk;
      }
      const fileHash = bytesToHex(hash.digest());

      // Get or resume existing session
      this.sessionState = await SessionManager.getOrResumeSession(
        file.name,
        file.size,
        fileHash,
        chunkSize
      );
      this.finalized = false;

      this.startTime = Date.now();
      this.initialCompletedCount = this.sessionState.completedCount;
      this.initSackTracking();
      this.nextUnsentIdx = 0;
      this.inFlight.clear();

      // Send metadata descriptor frame (without per-chunk Merkle leaves)
      const meta: FileMetadataPayload = {
        type: 'metadata',
        sessionId: this.sessionState.sessionId,
        name: file.name,
        size: file.size,
        fileType: file.type,
        chunkSize,
        fileHash,
      };

      this.delegate.sendControlMessage(meta);

      // Start periodic retry loop and continuous sliding-window send loop
      this.startRetryLoop();
      this.runSendLoop();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.delegate.onError(`File hashing failed: ${msg}`);
    }
  }

  private sendSack() {
    if (!this.sessionState) return;

    if (this.sackDirty && this.sackBitsetBytes) {
      this.cachedSackHex = bytesToHex(this.sackBitsetBytes);
      this.sackDirty = false;
    }

    this.delegate.sendControlMessage({
      type: 'sack',
      sessionId: this.sessionState.sessionId,
      cumulativeAck: this.cumulativeAck,
      sackBitset: this.cachedSackHex
    });
  }

  private scheduleSack(): void {
    if (this.sackScheduled) return;
    this.sackScheduled = true;
    this.sackTimeout = setTimeout(() => {
      this.sackScheduled = false;
      this.sackTimeout = null;
      this.sendSack();
    }, 2);
  }

  private forceFlushSack(): void {
    if (this.sackTimeout) {
      clearTimeout(this.sackTimeout);
      this.sackTimeout = null;
    }
    this.sackScheduled = false;
    this.sendSack();
  }

  // Periodic retry loop — recovers from lost chunks/SACKs on unreliable transport.
  // Without this, dropped packets cause a permanent deadlock where the sender
  // thinks chunks are in-flight and the receiver has no way to re-request them.
  private startRetryLoop(): void {
    if (this.retryInterval) return;
    this.retryInterval = setInterval(() => {
      if (this.finalized || !this.sessionState) {
        this.stopRetryLoop();
        return;
      }

      if (this.file) {
        // Sender: clean stale in-flight entries and restart send loop to retransmit
        this.cleanStaleInFlight();
        this.runSendLoop();
      } else {
        // Receiver: re-send SACK so sender knows what's still missing
        this.sendSack();
      }
    }, 500);
  }

  private stopRetryLoop(): void {
    if (this.retryInterval) {
      clearInterval(this.retryInterval);
      this.retryInterval = null;
    }
  }

  private cleanStaleInFlight(): void {
    const now = Date.now();
    const rttEstimate = this.scheduler.getRtt();
    const staleThreshold = Math.max(500, rttEstimate * 3);
    let lossDetected = false;
    for (const [idx, sentTime] of this.lastChunkTimes) {
      if (this.inFlight.has(idx) && now - sentTime > staleThreshold) {
        this.inFlight.delete(idx);
        lossDetected = true;
      }
    }
    if (lossDetected) {
      this.scheduler.updateMetrics(rttEstimate, true);
      telemetry.logEvent('congestion_loss_detected', {
        rttEstimate,
        targetSize: this.scheduler.getChunkSize(),
        cwnd: this.scheduler.getWindowSize()
      });
    }
  }

  private async saveSessionStateThrottled(): Promise<void> {
    if (!this.sessionState) return;

    const now = Date.now();
    const delay = Math.max(0, 250 - (now - this.lastStateSaveTime));

    if (delay === 0) {
      this.lastStateSaveTime = now;
      if (this.stateSaveTimeout) {
        clearTimeout(this.stateSaveTimeout);
        this.stateSaveTimeout = null;
      }
      await ResumptionManager.saveSessionState(this.sessionState);
    } else if (!this.stateSaveTimeout) {
      this.stateSaveTimeout = setTimeout(async () => {
        this.lastStateSaveTime = Date.now();
        this.stateSaveTimeout = null;
        if (this.sessionState) {
          await ResumptionManager.saveSessionState(this.sessionState);
        }
      }, delay);
    }
  }

  private async drainIfNeeded(): Promise<void> {
    if (!this.delegate.getConnection) return;
    const conn = this.delegate.getConnection();
    if (!conn) return;
    const dc = (conn as unknown as { dataChannel?: RTCDataChannel }).dataChannel;
    if (!dc) return;
    const HIGH_WATER = 2 * 1024 * 1024; // 2MB high-water mark (was 16MB — reduces burst-pause swing)
    while (dc.bufferedAmount > HIGH_WATER) {
      await new Promise(r => setTimeout(r, 5));
    }
  }

  // Continuous send loop — runs in background, keeps the pipe full up to cwnd
  // without waiting for SACK receipts.
  private async runSendLoop(): Promise<void> {
    if (this.sendLoopRunning || this.finalized) return;
    this.sendLoopRunning = true;

    try {
      const windowSize = this.scheduler.getWindowSize();
      const maxConcurrent = Math.min(windowSize, 64);
      const workers = Array.from({ length: maxConcurrent }, () => this.sendWorker());
      await Promise.all(workers);
    } finally {
      this.sendLoopRunning = false;
    }
  }

  // Each worker continuously grabs the next unsent chunk, encrypts it,
  // and pushes it onto the wire — no RTT wait between batches.
  private async sendWorker(): Promise<void> {
    while (!this.finalized && this.sessionState && this.file) {
      // Wait for congestion window to have capacity
      const cwnd = this.scheduler.getWindowSize();
      while (this.inFlight.size >= cwnd) {
        if (this.finalized) return;
        await new Promise(r => setTimeout(r, 1));
      }

      // Atomically grab the next chunk to send (handles hole-filling)
      const taskIdx = this.claimNextChunk();
      if (taskIdx === -1) return;
      if (this.finalized) return;

      const start = taskIdx * this.sessionState.chunkSize;
      const end = Math.min(start + this.sessionState.chunkSize, this.sessionState.fileSize);
      const slice = this.file!.slice(start, end);
      const arrayBuffer = await slice.arrayBuffer();
      const encrypted = await AEAD.encryptChunk(this.encryptKey!, taskIdx, new Uint8Array(arrayBuffer));

      const data = new Uint8Array(4 + encrypted.byteLength);
      const view = new DataView(data.buffer);
      view.setUint32(0, taskIdx, false);
      data.set(encrypted, 4);

      this.lastChunkTimes.set(taskIdx, Date.now());

      await this.drainIfNeeded();
      this.delegate.sendBinaryChunk(data);
    }
  }

  // Claim the lowest-indexed unsent, un-inflight chunk.
  // Returns -1 if nothing remains to send.
  private claimNextChunk(): number {
    if (!this.sessionState) return -1;
    const completed = this.sessionState.completedChunks;

    // Scan forward from last sent position (fast path: monotonic order)
    while (this.nextUnsentIdx < completed.length) {
      const idx = this.nextUnsentIdx++;
      if (!completed[idx] && !this.inFlight.has(idx)) {
        this.inFlight.add(idx);
        return idx;
      }
    }

    // No forward progress possible; check for holes behind the counter
    // (retransmit missing chunks after loss)
    for (let i = 0; i < completed.length; i++) {
      if (!completed[i] && !this.inFlight.has(i)) {
        this.nextUnsentIdx = i + 1;
        this.inFlight.add(i);
        return i;
      }
    }

    return -1;
  }

  async abandonSession(): Promise<void> {
    if (!this.sessionState) return;
    try {
      await ResumptionManager.deleteSessionState(this.sessionState.sessionId);
      await ChunkStore.clearSession(this.sessionState.sessionId, this.sessionState.completedChunks.length);
    } catch (err) {
      console.error('Failed to abandon session:', err);
    }
  }

  private initSackTracking(): void {
    if (!this.sessionState) return;
    const completed = this.sessionState.completedChunks;
    const byteLen = Math.ceil(completed.length / 8);
    this.sackBitsetBytes = new Uint8Array(byteLen);

    // Find the highest continuous sequence of received chunks (cumulativeAck)
    let cumulativeAck = -1;
    for (let i = 0; i < completed.length; i++) {
      if (completed[i]) {
        cumulativeAck = i;
        this.sackBitsetBytes[i >> 3] |= 1 << (i & 7);
      } else {
        break;
      }
    }
    this.cumulativeAck = cumulativeAck;

    // Fill in the rest of the bits for completed but out-of-order chunks
    for (let i = cumulativeAck + 1; i < completed.length; i++) {
      if (completed[i]) {
        this.sackBitsetBytes[i >> 3] |= 1 << (i & 7);
      }
    }

    this.cachedSackHex = bytesToHex(this.sackBitsetBytes);
    this.sackDirty = false;
  }
}
