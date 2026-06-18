import { useCallback, useEffect, useRef } from 'react';

// Use standard WakeLockSentinel type if available, otherwise fallback to any/unknown
interface TrackedWakeLock {
  release: () => Promise<void>;
}

export function useWakeLock(isActive: boolean) {
  const wakeLockRef = useRef<TrackedWakeLock | null>(null);

  const requestWakeLock = useCallback(async () => {
    if ('wakeLock' in navigator) {
      try {
        if (!wakeLockRef.current) {
          const sentinel = await (navigator as unknown as { wakeLock: { request: (type: string) => Promise<TrackedWakeLock> } }).wakeLock.request('screen');
          wakeLockRef.current = sentinel;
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

  useEffect(() => {
    if (isActive) {
      requestWakeLock();
    } else {
      releaseWakeLock();
    }
    return () => {
      releaseWakeLock();
    };
  }, [isActive, requestWakeLock, releaseWakeLock]);

  // Re-acquire lock if returning to foreground
  useEffect(() => {
    const handleVisibilityChange = async () => {
      if (document.visibilityState === 'visible' && isActive) {
        await requestWakeLock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isActive, requestWakeLock]);

  return { requestWakeLock, releaseWakeLock };
}
