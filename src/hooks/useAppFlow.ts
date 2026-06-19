import { useState, useRef, useCallback, useEffect } from 'react';
import { usePeer } from './usePeer';
import { useTransferEngine } from './useTransferEngine';
import { useLocalDiscovery } from './useLocalDiscovery';
import { generateCodePhrase, isValidCodePhrase } from '../utils/helpers';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { useMachine } from '@xstate/react';
import { transferMachine } from './useTransferMachine';
import type { TransferState } from './useTransferMachine';

export type AppMode = 'idle' | 'send' | 'receive';

export function useAppFlow() {
  const [machineState, sendMachine] = useMachine(transferMachine);
  const [mode, setMode] = useState<AppMode>('idle');
  const [codeInput, setCodeInput] = useState('');
  const [showScanner, setShowScanner] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const lastModeRef = useRef<AppMode>('idle');
  const backPressRef = useRef(0);

  const [username, setUsernameState] = useState<string>(() => {
    return localStorage.getItem('nexbeam_username') || '';
  });

  const {
    peerId,
    status,
    error,
    connection,
    pendingConnection,
    approveConnection,
    rejectConnection,
    initializePeer,
    connectToPeer,
    disconnect,
  } = usePeer(username);

  const setUsername = useCallback((newUsername: string) => {
    setUsernameState(newUsername);
    if (newUsername) {
      localStorage.setItem('nexbeam_username', newUsername);
    } else {
      localStorage.removeItem('nexbeam_username');
    }
  }, []);

  const transfer = useTransferEngine(connection);
  const discovery = useLocalDiscovery(peerId, username || null);

  // Sync mode state with state machine value changes
  useEffect(() => {
    const val = machineState.value as TransferState;
    if (val === 'idle' || val === 'discovering') {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMode('idle');
    }
  }, [machineState.value]);

  // Sync mode changes to lastModeRef (ignoring 'idle' to preserve last active mode)
  useEffect(() => {
    if (mode !== 'idle') {
      lastModeRef.current = mode;
    }
  }, [mode]);

  // Synchronize peer connection status with state machine transitions
  useEffect(() => {
    if (status === 'connected') {
      sendMachine({ type: 'CONNECTION_ESTABLISHED' });
    } else if (status === 'error') {
      sendMachine({ type: 'CONNECTION_FAILED' });
    } else if (status === 'disconnected') {
      sendMachine({ type: 'DISCONNECT' });
    }
  }, [status, sendMachine]);

  // Synchronize file transfer status with state machine transitions
  useEffect(() => {
    if (transfer.isSending) {
      sendMachine({ type: 'START_SENDING' });
    } else if (transfer.isReceiving) {
      sendMachine({ type: 'START_RECEIVING' });
    } else if (transfer.transferResult) {
      if (transfer.transferResult.status === 'success') {
        sendMachine({ type: 'TRANSFER_COMPLETE' });
      } else {
        sendMachine({ type: 'TRANSFER_ERROR' });
      }
    }
  }, [transfer.isSending, transfer.isReceiving, transfer.transferResult, sendMachine]);

  // Handle switching to send mode
  const handleSendMode = useCallback(() => {
    setMode('send');
    sendMachine({ type: 'START_SEND' });
    const code = generateCodePhrase();
    initializePeer(code);
  }, [initializePeer, sendMachine]);

  // Handle switching to receive mode
  const handleReceiveMode = useCallback(() => {
    setMode('receive');
    sendMachine({ type: 'START_RECEIVE' });
    if (status !== 'idle_connected') {
      initializePeer();
    }
  }, [status, initializePeer, sendMachine]);

  // Handle local Discovery pairing
  const handleLocalConnect = useCallback((targetPeerId: string) => {
    setMode('send');
    sendMachine({ type: 'DEVICE_SELECTED' });
    connectToPeer(targetPeerId);
  }, [connectToPeer, sendMachine]);

  // Go back to main screen
  const handleBack = useCallback(() => {
    disconnect();
    transfer.abandonSession();
    transfer.resetTransfer();
    setMode('idle');
    sendMachine({ type: 'CANCEL' });
    setCodeInput('');
    setValidationError(null);
    initializePeer(); // Return to local discovery broadcast
  }, [disconnect, transfer, initializePeer, sendMachine]);

  // Submit transfer pairing code
  const handleConnectSubmit = useCallback((code: string) => {
    setValidationError(null);
    if (!isValidCodePhrase(code)) {
      setValidationError('Invalid code phrase format. Code should be adjective-noun-4digits.');
      return;
    }
    sendMachine({ type: 'CONNECT' });
    connectToPeer(code);
  }, [connectToPeer, sendMachine, setValidationError]);

  // Retry action restoring previous screen context (Phase 6 requirement)
  const handleRetry = useCallback(() => {
    disconnect();
    transfer.abandonSession();
    transfer.resetTransfer();
    setCodeInput('');
    setValidationError(null);
    sendMachine({ type: 'RETRY' });

    const prevMode = lastModeRef.current;
    setMode(prevMode);

    if (prevMode === 'send') {
      const code = generateCodePhrase();
      initializePeer(code);
    } else {
      initializePeer();
    }
  }, [disconnect, transfer, initializePeer, sendMachine]);

  // Android hardware back button handler
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    const listener = App.addListener('backButton', ({ canGoBack }) => {
      if (mode !== 'idle') {
        handleBack();
      } else if (canGoBack) {
        window.history.back();
      } else {
        const now = Date.now();
        if (now - backPressRef.current < 2000) {
          App.exitApp();
        } else {
          backPressRef.current = now;
        }
      }
    });

    return () => {
      listener.then(l => l.remove());
    };
  }, [mode, handleBack]);

  // Automatic transition to receive mode when client connects on signaling server
  useEffect(() => {
    if (mode === 'idle' && connection && status === 'connected') {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMode('receive');
    }
  }, [mode, connection, status]);

  return {
    mode,
    codeInput,
    setCodeInput,
    showScanner,
    setShowScanner,
    validationError,
    setValidationError,
    peerId,
    status,
    error,
    connection,
    pendingConnection,
    approveConnection,
    rejectConnection,
    connectToPeer,
    handleSendMode,
    handleReceiveMode,
    handleLocalConnect,
    handleBack,
    handleConnectSubmit,
    handleRetry,
    transfer,
    discovery,
    username,
    setUsername,
  };
}
