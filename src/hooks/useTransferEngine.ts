import { useState, useCallback, useEffect, useRef } from 'react';
import type { DataConnection } from 'peerjs';
import { useWakeLock } from './useWakeLock';
import { useForegroundService } from './useForegroundService';
import { useTransferProgress } from './useTransferProgress';
import { useTransferPersistence } from './useTransferPersistence';
import { FileChunker } from '../services/chunker';
import { IncrementalHasher } from '../services/checksum';

const CHUNK_SIZE = 128 * 1024; // 128KB chunks
const MAX_BUFFER = 1024 * 1024 * 16; // 16MB buffer limit for WebRTC

export type TransferMetadata = {
  type: 'metadata';
  name: string;
  size: number;
  fileType: string;
  hash?: string;
};

export type TransferResult = {
  status: 'success' | 'error';
  message: string;
  fileName?: string;
};

export function useTransferEngine(connection: DataConnection | null) {
  const [isSending, setIsSending] = useState(false);
  const [isReceiving, setIsReceiving] = useState(false);
  const [metadata, setMetadata] = useState<TransferMetadata | null>(null);
  const [transferResult, setTransferResult] = useState<TransferResult | null>(null);

  const connectionRef = useRef<DataConnection | null>(null);
  const metadataRef = useRef<TransferMetadata | null>(null);
  const receiveHasherRef = useRef<IncrementalHasher | null>(null);
  const bytesReceivedRef = useRef<number>(0);

  const { progress, startProgress, updateProgress, resetProgress } = useTransferProgress();
  const { appendChunk, finalizeSave, resetPersistence } = useTransferPersistence();

  // Active status hooks for native battery optimizations & screen wake lock
  const isTransferActive = isSending || isReceiving;
  useWakeLock(isTransferActive);
  useForegroundService({ isSending, isReceiving, progress });

  useEffect(() => {
    connectionRef.current = connection;
  }, [connection]);

  const resetTransfer = useCallback(() => {
    setIsSending(false);
    setIsReceiving(false);
    setMetadata(null);
    metadataRef.current = null;
    setTransferResult(null);
    receiveHasherRef.current = null;
    bytesReceivedRef.current = 0;
    resetProgress();
    resetPersistence();
  }, [resetProgress, resetPersistence]);

  const sendFile = useCallback(async (file: File) => {
    const conn = connectionRef.current;
    if (!conn) return;

    resetTransfer();
    setIsSending(true);
    startProgress(file.size);

    try {
      const chunker = new FileChunker(file, CHUNK_SIZE);
      const hasher = new IncrementalHasher('sha256');

      // 1. First Pass: Compute checksum incrementally to prevent loading full file in RAM
      let chunk = await chunker.readNextChunk();
      while (chunk) {
        hasher.update(chunk.data);
        chunk = await chunker.readNextChunk();
      }
      const fileHash = hasher.finalize();

      // Reset chunker back to start for sending
      chunker.reset();

      // 2. Send metadata frame
      const meta: TransferMetadata = {
        type: 'metadata',
        name: file.name,
        size: file.size,
        fileType: file.type,
        hash: fileHash,
      };
      conn.send(meta);

      // 3. Sequential streaming transmission
      let sendChunk = await chunker.readNextChunk();
      while (sendChunk) {
        // Backpressure monitoring
        const dataChannel = conn.dataChannel;
        if (dataChannel && dataChannel.bufferedAmount > MAX_BUFFER) {
          await new Promise<void>((resolve) => {
            const onLow = () => {
              dataChannel.removeEventListener('bufferedamountlow', onLow);
              resolve();
            };
            dataChannel.addEventListener('bufferedamountlow', onLow);
          });
        }

        conn.send(sendChunk.data);
        updateProgress(chunker.getOffset(), file.size);
        sendChunk = await chunker.readNextChunk();
      }

      setIsSending(false);
      setTransferResult({
        status: 'success',
        message: 'File sent successfully!',
        fileName: file.name,
      });
      conn.send({ type: 'complete' });
    } catch (err: unknown) {
      console.error('Error during sendFile:', err);
      setIsSending(false);
      const errMsg = err instanceof Error ? err.message : 'Unknown error';
      setTransferResult({
        status: 'error',
        message: `Failed to send file: ${errMsg}`,
        fileName: file.name,
      });
    }
  }, [startProgress, updateProgress, resetTransfer]);

  // Handle incoming messages
  useEffect(() => {
    if (!connection) return;

    const handleData = async (data: unknown) => {
      const conn = connectionRef.current;
      const currentMeta = metadataRef.current;

      // 1. Binary chunk payloads
      if (data instanceof ArrayBuffer || ArrayBuffer.isView(data) || data instanceof Blob) {
        if (!currentMeta || !receiveHasherRef.current) return;

        let arrayBuffer: ArrayBuffer;
        if (data instanceof ArrayBuffer) {
          arrayBuffer = data;
        } else if (ArrayBuffer.isView(data)) {
          arrayBuffer = (data.buffer as ArrayBuffer).slice(data.byteOffset, data.byteOffset + data.byteLength);
        } else {
          arrayBuffer = await data.arrayBuffer();
        }

        receiveHasherRef.current.update(arrayBuffer);
        bytesReceivedRef.current += arrayBuffer.byteLength;

        // Save chunk on the fly
        await appendChunk(currentMeta.name, arrayBuffer, bytesReceivedRef.current);
        updateProgress(bytesReceivedRef.current, currentMeta.size);
        return;
      }

      // 2. Control protocols (JSON frames)
      if (data && typeof data === 'object' && 'type' in data) {
        const msg = data as Record<string, unknown>;

        if (msg.type === 'metadata') {
          const meta = data as TransferMetadata;
          const MAX_ALLOWED_SIZE = 4 * 1024 * 1024 * 1024; // 4GB limit
          if (meta.size <= 0 || meta.size > MAX_ALLOWED_SIZE) {
            if (conn) {
              conn.send({ type: 'error', message: 'Size limit exceeded' });
              conn.close();
            }
            return;
          }

          // Filename normalization (fix useless escape linter check)
          let sanitizedName = meta.name.replace(/[/\\]/g, '_').replace(/^\.+/, '');
          sanitizedName = sanitizedName.replace(/[^a-zA-Z0-9_\-.]/g, '');
          if (!sanitizedName) sanitizedName = 'download_file';

          const cleanMeta: TransferMetadata = {
            ...meta,
            name: sanitizedName,
          };

          setMetadata(cleanMeta);
          metadataRef.current = cleanMeta;
          setIsReceiving(true);
          bytesReceivedRef.current = 0;
          receiveHasherRef.current = new IncrementalHasher('sha256');
          startProgress(cleanMeta.size);
        } else if (msg.type === 'complete') {
          setIsReceiving(false);
          if (currentMeta && receiveHasherRef.current) {
            const receivedHash = receiveHasherRef.current.finalize();

            if (currentMeta.hash && receivedHash !== currentMeta.hash) {
              setTransferResult({
                status: 'error',
                message: 'File failed integrity check and was discarded.',
                fileName: currentMeta.name,
              });
              resetPersistence();
              return;
            }

            try {
              const fileBlob = await finalizeSave(currentMeta.name, currentMeta.fileType);
              setTransferResult({
                status: 'success',
                message: fileBlob ? 'File downloaded!' : 'Saved to Documents folder',
                fileName: currentMeta.name,
              });
            } catch (err: unknown) {
              const errMsg = err instanceof Error ? err.message : 'Unknown error';
              setTransferResult({
                status: 'error',
                message: `Failed to save: ${errMsg}`,
                fileName: currentMeta.name,
              });
            }
          }
        }
      }
    };

    connection.on('data', handleData);
    return () => {
      connection.off('data', handleData);
    };
  }, [connection, appendChunk, finalizeSave, startProgress, updateProgress, resetPersistence]);

  return {
    sendFile,
    progress,
    isSending,
    isReceiving,
    metadata,
    transferResult,
    resetTransfer,
  };
}
