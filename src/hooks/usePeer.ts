import { useState, useEffect, useRef, useCallback } from 'react';
import Peer, { type DataConnection } from 'peerjs';

const SIGNALING_TIMEOUT_MS = 15_000; // 15 seconds to connect to signaling server

export type PeerStatus = 'disconnected' | 'connecting' | 'idle_connected' | 'connected' | 'error' | 'waiting_approval';

export function usePeer() {
  const [peerId, setPeerId] = useState<string | null>(null);
  const [status, setStatus] = useState<PeerStatus>('disconnected');
  const [error, setError] = useState<string | null>(null);
  const [connection, setConnection] = useState<DataConnection | null>(null);
  const [pendingConnection, setPendingConnection] = useState<DataConnection | null>(null);
  
  const peerRef = useRef<Peer | null>(null);

  const setupConnection = useCallback((conn: DataConnection) => {
    // If connection is already open when the event fires
    if (conn.open) {
      setConnection(conn);
      setStatus('connected');
    }

    conn.on('open', () => {
      setConnection(conn);
      setStatus('connected');
    });

    conn.on('close', () => {
      setConnection(null);
      setStatus('disconnected');
    });

    conn.on('error', (err) => {
      console.error('Connection error:', err);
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
      // Send approval confirmation control signal to connection
      conn.send({ type: 'connection_approved' });
    }
  }, [pendingConnection, setupConnection]);

  const rejectConnection = useCallback(() => {
    if (pendingConnection) {
      pendingConnection.send({ type: 'connection_rejected' });
      // Small delay before close to allow the packet to send
      const conn = pendingConnection;
      setTimeout(() => {
        conn.close();
      }, 500);
      setPendingConnection(null);
      setStatus('idle_connected');
    }
  }, [pendingConnection]);

  const initializePeer = useCallback((id?: string) => {
    if (peerRef.current) {
      peerRef.current.destroy();
    }
    
    setStatus('connecting');
    setError(null);
    setConnection(null);
    setPendingConnection(null);
    
    // Set debug levels dynamically (2 for dev, 0 for production to remove logs)
    const debugLevel = import.meta.env.DEV ? 2 : 0;

    // ICE servers: STUN for NAT traversal + TURN relay fallback for restrictive networks
    const iceConfig = {
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun.relay.metered.ca:80' },
        {
          urls: 'turn:global.relay.metered.ca:80',
          username: 'e7e5c05e9b29f4a72c34bbcb',
          credential: 'qMPKCLi3+sNFKT6f',
        },
        {
          urls: 'turn:global.relay.metered.ca:80?transport=tcp',
          username: 'e7e5c05e9b29f4a72c34bbcb',
          credential: 'qMPKCLi3+sNFKT6f',
        },
        {
          urls: 'turn:global.relay.metered.ca:443',
          username: 'e7e5c05e9b29f4a72c34bbcb',
          credential: 'qMPKCLi3+sNFKT6f',
        },
        {
          urls: 'turns:global.relay.metered.ca:443?transport=tcp',
          username: 'e7e5c05e9b29f4a72c34bbcb',
          credential: 'qMPKCLi3+sNFKT6f',
        },
      ],
    };

    // We prefix the ID to avoid random collisions, if no ID is passed we don't force a specific ID.
    const peerOptions = { debug: debugLevel, config: iceConfig };
    const peer = id 
      ? new Peer(`nexbeam-${id}`, peerOptions) 
      : new Peer(peerOptions);

    // Timeout: if signaling server never responds, transition to error
    // so the user can go back instead of being stuck forever.
    let signalingResolved = false;
    const signalingTimeout = setTimeout(() => {
      if (!signalingResolved) {
        signalingResolved = true;
        console.warn('Signaling server connection timed out.');
        setError('Could not reach the server. Check your internet connection and try again.');
        setStatus('error');
        try { peer.destroy(); } catch (_) { /* ignore */ }
      }
    }, SIGNALING_TIMEOUT_MS);

    peer.on('open', (assignedId) => {
      signalingResolved = true;
      clearTimeout(signalingTimeout);
      setPeerId(assignedId.replace('nexbeam-', ''));
      setStatus('idle_connected');
    });

    peer.on('connection', (conn) => {
      // Prompt user for connection approval
      setPendingConnection(conn);
      setStatus('waiting_approval');
    });

    peer.on('error', (err) => {
      signalingResolved = true;
      clearTimeout(signalingTimeout);
      console.error('PeerJS Error:', err);
      setError(err.message);
      setStatus('error');
    });

    peer.on('disconnected', () => {
      signalingResolved = true;
      clearTimeout(signalingTimeout);
      setStatus('disconnected');
      setConnection(null);
      setPendingConnection(null);
    });

    peerRef.current = peer;
  }, []);

  const connectToPeer = useCallback((targetId: string) => {
    if (!peerRef.current) return;
    setStatus('connecting');
    setError(null);
    
    const conn = peerRef.current.connect(`nexbeam-${targetId}`, {
      reliable: true,
    });
    
    // 10 second connection handshake timeout
    const timeoutId = setTimeout(() => {
      if (conn && !conn.open) {
        console.warn('Connection handshake timed out.');
        conn.close();
        setError('Connection attempt timed out. Please check the code and try again.');
        setStatus('error');
      }
    }, 10000);

    conn.on('open', () => {
      clearTimeout(timeoutId);
    });

    conn.on('error', () => {
      clearTimeout(timeoutId);
    });

    setupConnection(conn);
  }, [setupConnection]);

  const disconnect = useCallback(() => {
    if (peerRef.current) {
      peerRef.current.destroy();
      peerRef.current = null;
    }
    setConnection(null);
    setPendingConnection(null);
    setPeerId(null);
    setStatus('disconnected');
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (peerRef.current) {
        peerRef.current.destroy();
      }
    };
  }, []);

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
