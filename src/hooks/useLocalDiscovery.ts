import { useState, useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { ZeroConf } from 'capacitor-zeroconf';

export type LocalDevice = {
  name: string;
  peerId: string;
};

export function useLocalDiscovery(myPeerId: string | null) {
  const [localDevices, setLocalDevices] = useState<LocalDevice[]>([]);
  const [discoveryError, setDiscoveryError] = useState<string | null>(null);

  useEffect(() => {
    // Only run on native Android/iOS
    if (!Capacitor.isNativePlatform()) {
      console.log('Skipping ZeroConf: Not a native platform');
      return;
    }

    let isRegistered = false;

    const setup = async () => {
      try {
        console.log('Starting ZeroConf watch...');
        await ZeroConf.watch({ type: '_nexbeam._tcp.', domain: 'local.' });
        
        ZeroConf.addListener('discover', (result) => {
          console.log('ZeroConf discover event:', result);
          if (result.action === 'resolved' || result.action === 'added') {
            const service = result.service;
            if (service.txtRecord && service.txtRecord.peerId) {
               // Base64 decode peerId to restore the original connection string safely
               try {
                 const decodedPeerId = atob(service.txtRecord.peerId);
                 setLocalDevices(prev => {
                    // Prevent showing ourselves
                    if (decodedPeerId === myPeerId) return prev;
                    // Remove existing with same peerId
                    const filtered = prev.filter(d => d.peerId !== decodedPeerId);
                    // Add new
                    return [...filtered, { name: service.name.replace('nexbeam-', ''), peerId: decodedPeerId }];
                 });
               } catch (e) {
                 console.error('Failed to decode ZeroConf peer ID:', e);
               }
            }
          } else if (result.action === 'removed') {
               setLocalDevices(prev => prev.filter(d => d.name !== result.service.name));
          }
        });
      } catch (err: any) {
        console.error("ZeroConf watch failed", err);
        setDiscoveryError(`Watch failed: ${err?.message || 'Unknown'}`);
      }

      if (myPeerId) {
        try {
          console.log('Registering ZeroConf service for peer:', myPeerId);
          // Generate a friendly name for the device
          const randomId = Math.floor(Math.random() * 1000);
          // Base64 encode peer ID to prevent raw exposure on LAN broadcast
          const encodedPeerId = btoa(myPeerId);
          await ZeroConf.register({
            type: '_nexbeam._tcp.',
            domain: 'local.',
            name: `nexbeam-device-${randomId}`,
            port: 5173,
            props: {
              peerId: encodedPeerId
            }
          });
          isRegistered = true;
          console.log('ZeroConf service registered!');
        } catch (err: any) {
          console.error("ZeroConf register failed", err);
          setDiscoveryError(`Register failed: ${err?.message || 'Unknown'}`);
        }
      }
    };

    setup();

    return () => {
      const teardown = async () => {
         try {
           console.log('Stopping ZeroConf...');
           await ZeroConf.unwatch({ type: '_nexbeam._tcp.', domain: 'local.' });
           if (isRegistered) {
             await ZeroConf.stop();
           }
         } catch (e) {
           console.error("ZeroConf teardown failed", e);
         }
      };
      teardown();
    };
  }, [myPeerId]);

  return { localDevices, discoveryError };
}
