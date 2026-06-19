import { useState, useCallback, useEffect, useRef } from 'react';
import type { DataConnection } from 'peerjs';
import type { CustomConnection } from './usePeer';
import { useWakeLock } from './useWakeLock';
import { useForegroundService } from './useForegroundService';
import { TransferEngine } from '../engine/TransferEngine';
import type { ControlMessage } from '../protocol/MessageTypes';

export type TransferProgress = {
  progress: number;
  bytesTransferred: number;
  totalBytes: number;
  speed: number;
};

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
  const [progress, setProgress] = useState<TransferProgress | null>(null);
  const [sasCode, setSasCode] = useState<string | null>(null);

  const engineRef = useRef<TransferEngine | null>(null);

  // Active status hooks for native battery optimizations & screen wake lock
  const isTransferActive = isSending || isReceiving;
  useWakeLock(isTransferActive);
  useForegroundService({ isSending, isReceiving, progress });

  const resetTransfer = useCallback(() => {
    setIsSending(false);
    setIsReceiving(false);
    setMetadata(null);
    setTransferResult(null);
    setProgress(null);
    setSasCode(null);
  }, []);

  const sendFile = useCallback(async (file: File) => {
    if (!engineRef.current) return;
    setIsSending(true);
    setIsReceiving(false);
    setTransferResult(null);
    setProgress({
      progress: 0,
      bytesTransferred: 0,
      totalBytes: file.size,
      speed: 0,
    });
    try {
      await engineRef.current.sendFile(file);
    } catch (err: unknown) {
      console.error('sendFile error:', err);
      setIsSending(false);
      const msg = err instanceof Error ? err.message : String(err);
      setTransferResult({
        status: 'error',
        message: msg,
        fileName: file.name
      });
    }
  }, []);

  // Handle incoming messages
  useEffect(() => {
    if (!connection) {
      engineRef.current = null;
      return;
    }

    const isInitiator = (connection as CustomConnection).isInitiator === true;

    const delegate = {
      onProgress: (prog: TransferProgress) => {
        setProgress(prog);
      },
      onHandshakeComplete: (sas: string) => {
        setSasCode(sas);
      },
      onSuccess: (result: Blob | string, fileName: string) => {
        setIsSending(false);
        setIsReceiving(false);
        if (typeof result === 'string') {
          setTransferResult({
            status: 'success',
            message: 'Saved natively to Documents',
            fileName,
          });
        } else {
          try {
            const url = URL.createObjectURL(result);
            const a = document.createElement('a');
            a.href = url;
            a.download = fileName;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);

            setTransferResult({
              status: 'success',
              message: 'Downloaded file successfully',
              fileName,
            });
          } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err);
            setTransferResult({
              status: 'error',
              message: `Failed to save file: ${msg}`,
              fileName,
            });
          }
        }
      },
      onError: (message: string) => {
        setIsSending(false);
        setIsReceiving(false);
        setTransferResult({
          status: 'error',
          message,
        });
      },
      sendControlMessage: (msg: ControlMessage) => {
        connection.send(msg);
      },
      sendBinaryChunk: (data: Uint8Array) => {
        connection.send(data);
      },
      getConnection: () => connection,
    };

    const engine = new TransferEngine(isInitiator, delegate);
    engineRef.current = engine;

    // Initiator starts the handshake upon receiving 'connection_approved' message from host

    const handleData = async (data: unknown) => {
      try {
        if (data instanceof ArrayBuffer || ArrayBuffer.isView(data) || data instanceof Blob) {
          let arrayBuffer: ArrayBuffer;
          if (data instanceof ArrayBuffer) {
            arrayBuffer = data;
          } else if (ArrayBuffer.isView(data)) {
            arrayBuffer = (data.buffer as ArrayBuffer).slice(data.byteOffset, data.byteOffset + data.byteLength);
          } else {
            arrayBuffer = await data.arrayBuffer();
          }
          await engine.handleBinaryBlock(new Uint8Array(arrayBuffer));
        } else if (data && typeof data === 'object' && 'type' in data) {
          const msg = data as ControlMessage;
          if (msg.type === 'metadata') {
            setMetadata({
              type: 'metadata',
              name: msg.name,
              size: msg.size,
              fileType: msg.fileType || 'application/octet-stream',
            });
            setIsReceiving(true);
            setIsSending(false);
            setProgress({
              progress: 0,
              bytesTransferred: 0,
              totalBytes: msg.size,
              speed: 0,
            });
          }
          await engine.handleControlMessage(msg);
        }
      } catch (err: unknown) {
        console.error('Data handling error:', err);
        const msg = err instanceof Error ? err.message : String(err);
        delegate.onError(msg);
      }
    };

    connection.on('data', handleData);
    return () => {
      connection.off('data', handleData);
    };
  }, [connection]);

  const abandonSession = useCallback(async () => {
    if (engineRef.current) {
      await engineRef.current.abandonSession();
    }
  }, []);

  return {
    sendFile,
    progress,
    isSending,
    isReceiving,
    metadata,
    transferResult,
    resetTransfer,
    sasCode,
    abandonSession,
  };
}
