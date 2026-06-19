import { useState, useEffect, useRef } from 'react';
import { Capacitor } from '@capacitor/core';
import { ZeroConf } from 'capacitor-zeroconf';

export type LocalDevice = {
  name: string;
  peerId: string;
  serviceName: string;
};

export function useLocalDiscovery(myPeerId: string | null, username: string | null = null) {
  const [localDevices, setLocalDevices] = useState<LocalDevice[]>([]);
  const [discoveryError, setDiscoveryError] = useState<string | null>(null);
  
  const isRegisteredRef = useRef(false);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let cancelled = false;

    const setupNative = async () => {
      // Watch for services — use callback param (not addListener), because the
      // Android plugin sends events via RETURN_CALLBACK on the watch() call itself
      try {
        await ZeroConf.watch(
          { type: '_nexbeam._tcp.', domain: 'local.' },
          (result) => {
            if (cancelled) return;

            if (result.action === 'resolved' || result.action === 'added') {
              const service = result.service;
              if (service.txtRecord?.peerId) {
                try {
                  const decodedPeerId = atob(service.txtRecord.peerId);
                  if (decodedPeerId === myPeerId) return;

                  setLocalDevices(prev => {
                    const filtered = prev.filter(d => d.peerId !== decodedPeerId);
                    const friendlyName = service.name.replace('nexbeam-device-', '');
                    return [...filtered, { 
                      name: friendlyName, 
                      peerId: decodedPeerId,
                      serviceName: service.name 
                    }];
                  });
                } catch (e) {
                  console.error('Failed to decode ZeroConf peer ID:', e);
                }
              }
            } else if (result.action === 'removed') {
              setLocalDevices(prev => prev.filter(d => d.serviceName !== result.service.name));
            }
          }
        );
      } catch (err: unknown) {
        if (cancelled) return;
        console.error("ZeroConf watch failed", err);
        const errMsg = err instanceof Error ? err.message : 'Unknown';
        setDiscoveryError(`Watch failed: ${errMsg}`);
        return;
      }

      if (cancelled || !myPeerId) return;

      try {
        const randomId = Math.floor(Math.random() * 1000);
        const encodedPeerId = btoa(myPeerId);
        
        await ZeroConf.register({
          type: '_nexbeam._tcp.',
          domain: 'local.',
          name: username ? `nexbeam-device-${username}` : `nexbeam-device-${randomId}`,
          port: 0,
          props: {
            peerId: encodedPeerId
          }
        });
        isRegisteredRef.current = true;
      } catch (err: unknown) {
        if (cancelled) return;
        console.error("ZeroConf register failed", err);
        const errMsg = err instanceof Error ? err.message : 'Unknown';
        setDiscoveryError(`Register failed: ${errMsg}`);
      }
    };

    setupNative();

    return () => {
      cancelled = true;
      const teardown = async () => {
        try {
          await ZeroConf.unwatch({ type: '_nexbeam._tcp.', domain: 'local.' });
          if (isRegisteredRef.current) {
            await ZeroConf.stop();
            isRegisteredRef.current = false;
          }
        } catch (e) {
          console.error("ZeroConf teardown failed", e);
        }
      };
      teardown();
    };
  }, [myPeerId, username]);

  return { localDevices, discoveryError };
}
