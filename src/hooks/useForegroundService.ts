import { useEffect, useRef } from 'react';
import { Capacitor } from '@capacitor/core';
import { ForegroundService } from '@capawesome-team/capacitor-android-foreground-service';
import { formatBytes } from '../utils/helpers';

interface ForegroundServiceProps {
  isSending: boolean;
  isReceiving: boolean;
  progress: {
    progress: number;
    bytesTransferred: number;
    totalBytes: number;
    speed: number;
  } | null;
}

export function useForegroundService({ isSending, isReceiving, progress }: ForegroundServiceProps) {
  const isActive = isSending || isReceiving;
  const lastUpdateRef = useRef<number>(0);

  useEffect(() => {
    if (Capacitor.getPlatform() !== 'android') return;

    const startService = async () => {
      try {
        console.log('Starting Foreground Service...');
        await ForegroundService.startForegroundService({
          id: 1001,
          title: isSending ? 'Sending file...' : 'Receiving file...',
          body: 'Transferring in background. Keep app open.',
          smallIcon: 'ic_launcher',
        });
      } catch (err) {
        console.warn('Failed to start Foreground Service:', err);
      }
    };

    const stopService = async () => {
      try {
        console.log('Stopping Foreground Service...');
        await ForegroundService.stopForegroundService();
      } catch (err) {
        console.warn('Failed to stop Foreground Service:', err);
      }
    };

    if (isActive) {
      startService();
    } else {
      stopService();
    }

    return () => {
      if (Capacitor.getPlatform() === 'android') {
        ForegroundService.stopForegroundService().catch((e) =>
          console.warn('Failed to stop Foreground Service on cleanup:', e)
        );
      }
    };
  }, [isActive, isSending]);

  // Update background service notification text when progress or speed updates
  useEffect(() => {
    if (Capacitor.getPlatform() !== 'android' || !progress || !isActive) return;

    const now = Date.now();
    const isFinal = progress.progress === 100;
    if (!isFinal && now - lastUpdateRef.current < 1000) {
      return;
    }
    lastUpdateRef.current = now;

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
  }, [progress, isActive, isSending]);
}
