import { useState, useCallback, useEffect, useRef } from 'react';
import type { DataConnection } from 'peerjs';
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { ForegroundService } from '@capawesome-team/capacitor-android-foreground-service';
import { formatBytes } from '../utils/helpers';

const CHUNK_SIZE = 128 * 1024; // 128KB chunks
const MAX_BUFFER = 1024 * 1024 * 16; // 16MB buffer limit for WebRTC

export type TransferMetadata = {
  type: 'metadata';
  name: string;
  size: number;
  fileType: string;
  hash?: string; // SHA-256 checksum
};

export type TransferProgress = {
  progress: number; // 0 to 100
  bytesTransferred: number;
  totalBytes: number;
  speed: number; // bytes per second
};

export type TransferResult = {
  status: 'success' | 'error';
  message: string;
  fileName?: string;
};

// Helper to compute SHA-256 of a File or Blob in browser
async function computeSHA256(file: Blob): Promise<string> {
  const buffer = await file.arrayBuffer();
  const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

export function useFileTransfer(connection: DataConnection | null) {
  const [progress, setProgress] = useState<TransferProgress | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [isReceiving, setIsReceiving] = useState(false);
  const [metadata, setMetadataState] = useState<TransferMetadata | null>(null);
  const [transferResult, setTransferResult] = useState<TransferResult | null>(null);
  
  // Use refs to avoid stale closures in event listeners
  const connectionRef = useRef<DataConnection | null>(null);
  const metadataRef = useRef<TransferMetadata | null>(null);
  
  useEffect(() => {
    connectionRef.current = connection;
  }, [connection]);

  const setMetadata = (meta: TransferMetadata | null) => {
    metadataRef.current = meta;
    setMetadataState(meta);
  };

  // Screen Wake Lock API to prevent the device from sleeping during transfer
  const wakeLockRef = useRef<any>(null);

  const requestWakeLock = useCallback(async () => {
    if ('wakeLock' in navigator) {
      try {
        if (!wakeLockRef.current) {
          wakeLockRef.current = await navigator.wakeLock.request('screen');
          console.log('Screen Wake Lock acquired.');
        }
      } catch (err) {
        console.warn('Failed to acquire Screen Wake Lock:', err);
      }
    }
  }, []);

  const releaseWakeLock = useCallback(async () => {
    if (wakeLockRef.current) {
      try {
        await wakeLockRef.current.release();
        wakeLockRef.current = null;
        console.log('Screen Wake Lock released.');
      } catch (err) {
        console.warn('Failed to release Screen Wake Lock:', err);
      }
    }
  }, []);

  // Request wake lock when transfer starts, release when it finishes or fails
  useEffect(() => {
    if (isSending || isReceiving) {
      requestWakeLock();
    } else {
      releaseWakeLock();
    }
    return () => {
      releaseWakeLock();
    };
  }, [isSending, isReceiving, requestWakeLock, releaseWakeLock]);

  // Re-acquire wake lock if returning to foreground while transfer is active
  useEffect(() => {
    const handleVisibilityChange = async () => {
      if (document.visibilityState === 'visible' && (isSending || isReceiving)) {
        await requestWakeLock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isSending, isReceiving, requestWakeLock]);

  // Start / Stop Android Foreground Service based on active transfer state
  useEffect(() => {
    if (Capacitor.getPlatform() !== 'android') return;

    const manageForegroundService = async () => {
      try {
        if (isSending || isReceiving) {
          console.log('Starting Foreground Service...');
          await ForegroundService.startForegroundService({
            id: 1001,
            title: isSending ? 'Sending file...' : 'Receiving file...',
            body: 'Transferring in background. Keep app open.',
            smallIcon: 'ic_launcher',
          });
        } else {
          console.log('Stopping Foreground Service...');
          await ForegroundService.stopForegroundService();
        }
      } catch (err) {
        console.warn('Failed to manage Foreground Service:', err);
      }
    };

    manageForegroundService();

    return () => {
      if (Capacitor.getPlatform() === 'android') {
        ForegroundService.stopForegroundService().catch((e) =>
          console.warn('Failed to stop Foreground Service on cleanup:', e)
        );
      }
    };
  }, [isSending, isReceiving]);

  // Update Android Foreground Service notification with progress and speed
  useEffect(() => {
    if (Capacitor.getPlatform() !== 'android' || !progress) return;
    if (!isSending && !isReceiving) return;

    const updateNotification = async () => {
      try {
        const titleText = isSending ? 'Sending file...' : 'Receiving file...';
        const speedText = formatBytes(progress.speed);
        await ForegroundService.updateForegroundService({
          id: 1001,
          title: titleText,
          body: `Progress: ${progress.progress}% (${speedText}/s)`,
          smallIcon: 'ic_launcher',
        });
      } catch (err) {
        console.warn('Failed to update Foreground Service progress:', err);
      }
    };

    updateNotification();
  }, [progress, isSending, isReceiving]);

  // Receiving state
  const receiveBuffer = useRef<ArrayBuffer[]>([]);
  const receivedBytes = useRef(0);
  const startTime = useRef<number>(0);

  // Reset all transfer state so the UI is fully interactive again
  const resetTransfer = useCallback(() => {
    setProgress(null);
    setIsSending(false);
    setIsReceiving(false);
    setMetadata(null);
    setTransferResult(null);
    receiveBuffer.current = [];
    receivedBytes.current = 0;
  }, []);

  // Send a file
  const sendFile = useCallback(async (file: File) => {
    const conn = connectionRef.current;
    if (!conn) return;

    setTransferResult(null);
    setIsSending(true);
    setProgress({ progress: 0, bytesTransferred: 0, totalBytes: file.size, speed: 0 });
    startTime.current = Date.now();

    let fileHash = '';
    try {
      fileHash = await computeSHA256(file);
    } catch (err) {
      console.error('Failed to compute checksum:', err);
    }

    // 1. Send metadata
    const meta: TransferMetadata = {
      type: 'metadata',
      name: file.name,
      size: file.size,
      fileType: file.type,
      hash: fileHash
    };
    conn.send(meta);

    // 2. Chunk and send
    let offset = 0;
    const reader = new FileReader();

    const readNextChunk = () => {
      const slice = file.slice(offset, offset + CHUNK_SIZE);
      reader.readAsArrayBuffer(slice);
    };

    reader.onload = async (e) => {
      if (!e.target || !e.target.result) return;
      
      const arrayBuffer = e.target.result as ArrayBuffer;
      
      // Await buffer to clear if too full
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

      conn.send(arrayBuffer);
      offset += arrayBuffer.byteLength;

      const elapsedSec = (Date.now() - startTime.current) / 1000;
      const speed = elapsedSec > 0 ? offset / elapsedSec : 0;

      setProgress({
        progress: Math.floor((offset / file.size) * 100),
        bytesTransferred: offset,
        totalBytes: file.size,
        speed,
      });

      if (offset < file.size) {
        readNextChunk();
      } else {
        setIsSending(false);
        setTransferResult({ status: 'success', message: 'File sent successfully!', fileName: file.name });
        // Inform recipient we're done
        conn.send({ type: 'complete' });
      }
    };

    // Begin reading
    readNextChunk();

  }, []);

  // Handle incoming data
  useEffect(() => {
    if (!connection) return;

    const handleData = async (data: unknown) => {
      const currentMeta = metadataRef.current;
      const conn = connectionRef.current;

      // Handle binary chunks first
      if (data instanceof ArrayBuffer || ArrayBuffer.isView(data) || data instanceof Blob) {
        if (!currentMeta) return;
        
        let arrayBuffer: ArrayBuffer;
        if (data instanceof ArrayBuffer) {
          arrayBuffer = data;
        } else if (ArrayBuffer.isView(data)) {
          arrayBuffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
        } else { // Blob
          arrayBuffer = await data.arrayBuffer();
        }

        receiveBuffer.current.push(arrayBuffer);
        receivedBytes.current += arrayBuffer.byteLength;
        
        const elapsedSec = (Date.now() - startTime.current) / 1000;
        const speed = elapsedSec > 0 ? receivedBytes.current / elapsedSec : 0;
        
        setProgress({
          progress: Math.floor((receivedBytes.current / currentMeta.size) * 100),
          bytesTransferred: receivedBytes.current,
          totalBytes: currentMeta.size,
          speed,
        });
        return;
      }

      // Handle JSON control messages
      if (data && typeof data === 'object' && 'type' in data) {
        const msgType = (data as Record<string, unknown>).type;
        
        if (msgType === 'metadata') {
          const meta = data as TransferMetadata;
          
          // 1. File size validation (e.g., max 4GB = 4 * 1024 * 1024 * 1024 bytes)
          const MAX_ALLOWED_SIZE = 4 * 1024 * 1024 * 1024;
          if (meta.size <= 0 || meta.size > MAX_ALLOWED_SIZE) {
            console.error('Invalid or excessive file size:', meta.size);
            if (conn) {
              conn.send({ type: 'error', message: 'File size validation failed. Size limit exceeded.' });
              conn.close();
            }
            return;
          }
          
          // 2. Filename sanitization (prevent path traversal, remove hidden flags, normalize)
          let sanitizedName = meta.name.replace(/[/\\]/g, '_'); // Replace slashes with underscores
          sanitizedName = sanitizedName.replace(/^\.+/, ''); // Remove leading dots
          // Keep alphanumeric, spaces, dashes, underscores, and dots only
          sanitizedName = sanitizedName.replace(/[^a-zA-Z0-9_\-\. ]/g, ''); 
          if (!sanitizedName || sanitizedName === 'CON' || sanitizedName === 'PRN' || sanitizedName === 'AUX' || sanitizedName === 'NUL') {
            sanitizedName = 'downloaded_file';
          }
          
          const cleanMeta: TransferMetadata = {
            ...meta,
            name: sanitizedName
          };
          
          setMetadata(cleanMeta);
          setIsReceiving(true);
          receiveBuffer.current = [];
          receivedBytes.current = 0;
          startTime.current = Date.now();
          setProgress({ progress: 0, bytesTransferred: 0, totalBytes: cleanMeta.size, speed: 0 });
        } else if (msgType === 'complete') {
          setIsReceiving(false);
          if (currentMeta) {
            const blob = new Blob(receiveBuffer.current, { type: currentMeta.fileType });
            
            // Verify file integrity check if hash exists
            if (currentMeta.hash) {
              try {
                const receivedHash = await computeSHA256(blob);
                if (receivedHash !== currentMeta.hash) {
                  console.error('File integrity verification failed!', receivedHash, 'vs', currentMeta.hash);
                  setTransferResult({ status: 'error', message: 'File failed integrity check and was discarded.', fileName: currentMeta.name });
                  receiveBuffer.current = [];
                  setMetadata(null);
                  return;
                }
              } catch (e) {
                console.error('Failed verification calculation', e);
              }
            }

            if (Capacitor.isNativePlatform()) {
              try {
                const reader = new FileReader();
                const base64Promise = new Promise<string>((resolve, reject) => {
                  reader.onloadend = () => {
                    try {
                      const base64data = reader.result as string;
                      resolve(base64data.split(',')[1]);
                    } catch (err) {
                      reject(err);
                    }
                  };
                  reader.onerror = () => reject(reader.error);
                });
                reader.readAsDataURL(blob);
                const base64 = await base64Promise;
                
                await Filesystem.writeFile({
                  path: currentMeta.name,
                  data: base64,
                  directory: Directory.Documents,
                });
                setTransferResult({ status: 'success', message: `Saved to Documents folder`, fileName: currentMeta.name });
              } catch (e: any) {
                console.error('Error saving file natively:', e);
                setTransferResult({ status: 'error', message: `Failed to save: ${e.message}`, fileName: currentMeta.name });
              }
            } else {
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = currentMeta.name;
              document.body.appendChild(a);
              a.click();
              document.body.removeChild(a);
              URL.revokeObjectURL(url);
              setTransferResult({ status: 'success', message: 'File downloaded!', fileName: currentMeta.name });
            }
            
            // Reset receive buffer
            receiveBuffer.current = [];
          }
        }
      }
    };

    connection.on('data', handleData);
    return () => {
      connection.off('data', handleData);
    };
  }, [connection]);

  return { sendFile, progress, isSending, isReceiving, metadata, transferResult, resetTransfer };
}
