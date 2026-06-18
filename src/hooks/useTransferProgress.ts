import { useState, useCallback, useRef } from 'react';

export type TransferProgress = {
  progress: number;
  bytesTransferred: number;
  totalBytes: number;
  speed: number;
};

export function useTransferProgress() {
  const [progress, setProgress] = useState<TransferProgress | null>(null);
  const startTime = useRef<number>(0);

  const startProgress = useCallback((totalBytes: number) => {
    startTime.current = Date.now();
    setProgress({
      progress: 0,
      bytesTransferred: 0,
      totalBytes,
      speed: 0
    });
  }, []);

  const updateProgress = useCallback((bytesTransferred: number, totalBytes: number) => {
    const elapsedSec = (Date.now() - startTime.current) / 1000;
    const speed = elapsedSec > 0 ? bytesTransferred / elapsedSec : 0;
    setProgress({
      progress: Math.min(100, Math.floor((bytesTransferred / totalBytes) * 100)),
      bytesTransferred,
      totalBytes,
      speed
    });
  }, []);

  const resetProgress = useCallback(() => {
    setProgress(null);
  }, []);

  return { progress, startProgress, updateProgress, resetProgress };
}
