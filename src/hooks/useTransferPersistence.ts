import { useRef, useCallback } from 'react';
import { Capacitor } from '@capacitor/core';
import { writeNativeChunk, nativeSave } from '../platform/nativeSave';
import { browserSave } from '../platform/browserSave';

export function useTransferPersistence() {
  const receiveBufferRef = useRef<ArrayBuffer[]>([]);
  const isNative = Capacitor.isNativePlatform();

  const resetPersistence = useCallback(() => {
    receiveBufferRef.current = [];
  }, []);

  const appendChunk = useCallback(async (
    fileName: string, 
    chunk: ArrayBuffer, 
    bytesTransferred: number
  ): Promise<void> => {
    if (isNative) {
      // Convert ArrayBuffer to binary string and then Base64 safely
      const uint8 = new Uint8Array(chunk);
      let binary = '';
      const len = uint8.byteLength;
      for (let i = 0; i < len; i++) {
        binary += String.fromCharCode(uint8[i]);
      }
      const base64 = btoa(binary);
      const isFirst = bytesTransferred === chunk.byteLength;
      
      await writeNativeChunk(fileName, base64, isFirst);
    } else {
      receiveBufferRef.current.push(chunk);
    }
  }, [isNative]);

  const finalizeSave = useCallback(async (
    fileName: string, 
    fileType: string
  ): Promise<Blob | null> => {
    if (isNative) {
      // Native chunks are already written directly to Documents
      return null;
    } else {
      const blob = new Blob(receiveBufferRef.current, { type: fileType });
      await browserSave(blob, fileName);
      receiveBufferRef.current = [];
      return blob;
    }
  }, [isNative]);

  // Support full-blob fallback if needed (e.g. for small native files or validation checks)
  const saveCompleteBlob = useCallback(async (
    blob: Blob, 
    fileName: string
  ): Promise<string | null> => {
    if (isNative) {
      return await nativeSave(blob, fileName);
    } else {
      await browserSave(blob, fileName);
      return null;
    }
  }, [isNative]);

  return {
    appendChunk,
    finalizeSave,
    saveCompleteBlob,
    resetPersistence,
    receiveBufferRef
  };
}
