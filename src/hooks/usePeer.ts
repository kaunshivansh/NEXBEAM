import { useState, useEffect, useRef, useCallback } from 'react';
import Peer, { type DataConnection } from 'peerjs';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';

const SIGNALING_TIMEOUT_MS = 15_000;

export type PeerStatus = 
  | 'disconnected' 
  | 'connecting' 
  | 'idle_connected' 
  | 'connected' 
  | 'error' 
  | 'waiting_approval';

export interface CustomConnection extends DataConnection {
  isInitiator?: boolean;
}

export function usePeer(username?: string) {
  const [peerId, setPeerId] = useState<string | null>(null);
  const [status, setStatus] = useState<PeerStatus>('disconnected');
  const [error, setError] = useState<string | null>(null);
  const [connection, setConnection] = useState<DataConnection | null>(null);
  const [pendingConnection, setPendingConnection] = useState<DataConnection | null>(null);
  const [iceServers, setIceServers] = useState<RTCIceServer[]>([]);
  
  const peerRef = useRef<Peer | null>(null);

  useEffect(() => {
    const fetchIce = async () => {
      try {
        const res = await fetch('/api/turn');
        if (res.ok) {
          const data = await res.json();
          const formatted: RTCIceServer[] = [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'stun:stun.nextcloud.com:443' }
          ];
          if (Array.isArray(data)) {
            for (const s of data) {
              if (s.urls) {
                if (Array.isArray(s.urls)) {
                  for (const u of s.urls) {
                    formatted.push({
                      urls: u,
                      username: s.username,
                      credential: s.credential
                    });
                  }
                } else {
                  formatted.push(s);
                }
              }
            }
          }
          setIceServers(formatted);
        }
      } catch (err) {
        console.warn('Failed to fetch dynamic TURN credentials, using defaults:', err);
      }
    };
    fetchIce();
  }, []);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const keepaliveIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Register a timeout to clean up on unmount or reset
  const setTrackedTimeout = useCallback((fn: () => void, ms: number) => {
    const id = setTimeout(fn, ms);
    timersRef.current.push(id);
    return id;
  }, []);

  const clearTrackedTimeouts = useCallback(() => {
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
  }, []);

  const setupConnection = useCallback((conn: DataConnection) => {
    const configureDataChannel = () => {
      const dc = (conn as unknown as { dataChannel?: RTCDataChannel }).dataChannel;
      if (dc) {
        dc.bufferedAmountLowThreshold = 512 * 1024; // 512KB low-water threshold
      }
    };

    let lastSentAt = Date.now();
    const originalSend = conn.send.bind(conn);
    conn.send = (data: unknown, chunked?: boolean) => {
      lastSentAt = Date.now();
      return originalSend(data, chunked);
    };

    if (keepaliveIntervalRef.current) {
      clearInterval(keepaliveIntervalRef.current);
    }
    
    keepaliveIntervalRef.current = setInterval(() => {
      if (conn.open && Date.now() - lastSentAt > 20_000) {
        conn.send({ type: 'ping' });
      }
    }, 20_000);

    if (conn.open) {
      configureDataChannel();
      setConnection(conn);
      setStatus('connected');
    }

    conn.on('open', () => {
      configureDataChannel();
      setConnection(conn);
      setStatus('connected');
    });

    conn.on('close', () => {
      if (keepaliveIntervalRef.current) {
        clearInterval(keepaliveIntervalRef.current);
        keepaliveIntervalRef.current = null;
      }
      setConnection(null);
      setStatus('disconnected');
    });

    conn.on('error', (err) => {
      console.error('Connection error:', err);
      if (keepaliveIntervalRef.current) {
        clearInterval(keepaliveIntervalRef.current);
        keepaliveIntervalRef.current = null;
      }
      setError(err.message);
      setConnection(null);
      setStatus('error');
    });
  }, []);

  const approveConnection = useCallback(() => {
    if (pendingConnection) {
      const conn = pendingConnection;
      setPendingConnection(null);
      setupConnection(conn);
      conn.send({ type: 'connection_approved' });
    }
  }, [pendingConnection, setupConnection]);

  const rejectConnection = useCallback(() => {
    if (pendingConnection) {
      pendingConnection.send({ type: 'connection_rejected' });
      const conn = pendingConnection;
      setTrackedTimeout(() => {
        conn.close();
      }, 500);
      setPendingConnection(null);
      setStatus('idle_connected');
    }
  }, [pendingConnection, setTrackedTimeout]);

  const initializePeer = useCallback((id?: string) => {
    if (peerRef.current) {
      peerRef.current.destroy();
    }
    
    clearTrackedTimeouts();
    if (keepaliveIntervalRef.current) {
      clearInterval(keepaliveIntervalRef.current);
      keepaliveIntervalRef.current = null;
    }
    
    setStatus('connecting');
    setError(null);
    setConnection(null);
    setPendingConnection(null);
    
    const debugLevel = import.meta.env.DEV ? 2 : 0;

    const fallbackIceServers = [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun.nextcloud.com:443' },
      { urls: 'stun:stun.bethesda.net:3478' },
      { urls: 'stun:stun.freeswitch.org:3478' },
      { urls: 'stun:stun.sonetel.net:3478' },
      { urls: 'stun:stun.voipia.net:3478' },
      { urls: 'stun:stun.relay.metered.ca:80' }
    ];

    const iceConfig = {
      iceServers: iceServers.length > 0 ? iceServers : fallbackIceServers
    };

    const peerOptions = { debug: debugLevel, config: iceConfig };
    const peer = id 
      ? new Peer(`nexbeam-${id}`, peerOptions) 
      : new Peer(peerOptions);

    let signalingResolved = false;
    
    setTrackedTimeout(() => {
      if (!signalingResolved) {
        signalingResolved = true;
        console.warn('Signaling server connection timed out.');
        setError('Could not reach the server. Check your internet connection and try again.');
        setStatus('error');
        try { 
          peer.destroy(); 
        } catch {
          // ignore
        }
      }
    }, SIGNALING_TIMEOUT_MS);

    peer.on('open', (assignedId) => {
      signalingResolved = true;
      setPeerId(assignedId.replace('nexbeam-', ''));
      setStatus('idle_connected');
    });

    peer.on('connection', (conn) => {
      (conn as CustomConnection).isInitiator = false;
      setPendingConnection(conn);
      setStatus('waiting_approval');
    });

    peer.on('error', (err) => {
      signalingResolved = true;
      console.error('PeerJS Error:', err);
      
      if (err.type === 'peer-unavailable') {
        setError('The code entered is invalid or the other device is not online.');
        setStatus('error');
      } else if (err.type === 'webrtc') {
        console.warn('WebRTC negotiation error occurred during peer setup:', err);
      } else if (['network', 'socket-error', 'socket-closed'].includes(err.type)) {
        console.warn('Signaling server network error. Attempting background reconnect...');
        setTrackedTimeout(() => {
          if (peerRef.current && peerRef.current.disconnected && !peerRef.current.destroyed) {
            peerRef.current.reconnect();
          }
        }, 3000);
      } else {
        setError(err.message);
        setStatus('error');
      }
    });

    peer.on('disconnected', () => {
      signalingResolved = true;
      console.log('Peer disconnected from signaling server.');
      
      setStatus((prev) => {
        if (prev === 'connected' || prev === 'waiting_approval') {
          return prev;
        }
        return 'disconnected';
      });

      setTrackedTimeout(() => {
        if (peerRef.current && peerRef.current.disconnected && !peerRef.current.destroyed) {
          console.log('Attempting background reconnection to signaling server...');
          peerRef.current.reconnect();
        }
      }, 3000);
    });

    peerRef.current = peer;
  }, [clearTrackedTimeouts, setTrackedTimeout, iceServers]);

  const connectToPeer = useCallback((targetId: string) => {
    if (!peerRef.current) return;
    
    let attempts = 0;
    const maxAttempts = 3;

    const attemptConnect = () => {
      if (!peerRef.current || peerRef.current.destroyed) return;

      if (peerRef.current.disconnected) {
        console.log('Peer is disconnected from signaling server, reconnecting...');
        peerRef.current.reconnect();
      }

      attempts++;
      console.log(`Connecting to peer: nexbeam-${targetId} (Attempt ${attempts}/${maxAttempts})`);
      setStatus('connecting');
      setError(null);

      const conn = peerRef.current.connect(`nexbeam-${targetId}`, {
        reliable: true,          // Reliable SCTP — native retransmission, no chunk loss
        serialization: 'binary', // Force binary mode to skip msgpack overhead
        metadata: { username }   // Pass username to sender
      });
      (conn as CustomConnection).isInitiator = true;

      const handshakeTimeout = setTrackedTimeout(() => {
        if (conn && !conn.open) {
          console.warn(`Connection handshake attempt ${attempts} timed out.`);
          conn.close();
          
          if (attempts < maxAttempts) {
            console.log(`Retrying connection in 2 seconds...`);
            setTrackedTimeout(attemptConnect, 2000);
          } else {
            setError('Connection attempt timed out. Please check the code and try again.');
            setStatus('error');
          }
        }
      }, 15000);

      conn.on('open', () => {
        const dc = (conn as unknown as { dataChannel?: RTCDataChannel }).dataChannel;
        if (dc) {
          dc.bufferedAmountLowThreshold = 512 * 1024; // 512KB low-water threshold
        }
        clearTimeout(handshakeTimeout);
        console.log('Connection established successfully on attempt', attempts);
        setupConnection(conn);
      });

      conn.on('error', (err) => {
        clearTimeout(handshakeTimeout);
        console.error(`Connection attempt ${attempts} error:`, err);
        
        if (attempts < maxAttempts) {
          console.log(`Retrying connection in 2 seconds...`);
          setTrackedTimeout(attemptConnect, 2000);
        } else {
          setError(err.message || 'Negotiation of connection failed. Please try again.');
          setStatus('error');
        }
      });
    };

    attemptConnect();
  }, [setupConnection, setTrackedTimeout, username]);

  const disconnect = useCallback(() => {
    clearTrackedTimeouts();
    if (keepaliveIntervalRef.current) {
      clearInterval(keepaliveIntervalRef.current);
      keepaliveIntervalRef.current = null;
    }
    if (peerRef.current) {
      peerRef.current.destroy();
      peerRef.current = null;
    }
    setConnection(null);
    setPendingConnection(null);
    setPeerId(null);
    setStatus('disconnected');
  }, [clearTrackedTimeouts]);

  // Reconnect when app comes back to foreground
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    const handleStateChange = (state: { isActive: boolean }) => {
      if (state.isActive) {
        console.log('App returned to foreground, checking signaling connection...');
        if (peerRef.current && peerRef.current.disconnected && !peerRef.current.destroyed) {
          console.log('Peer is disconnected, reconnecting to signaling server...');
          peerRef.current.reconnect();
        }
      }
    };

    const listenerPromise = App.addListener('appStateChange', handleStateChange);

    return () => {
      listenerPromise.then(l => l.remove());
    };
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      clearTrackedTimeouts();
      if (keepaliveIntervalRef.current) {
        clearInterval(keepaliveIntervalRef.current);
      }
      if (peerRef.current) {
        peerRef.current.destroy();
      }
    };
  }, [clearTrackedTimeouts]);

  return { 
    peerId, 
    status, 
    error, 
    connection, 
    pendingConnection,
    approveConnection, 
    rejectConnection,
    initializePeer, 
    connectToPeer, 
    disconnect 
  };
}
