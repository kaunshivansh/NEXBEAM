import { useState, useEffect, useRef } from 'react';
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { ZeroConf } from 'capacitor-zeroconf';

export type LocalDevice = {
  name: string;
  peerId: string;
  serviceName: string;
};

export function useLocalDiscovery(myPeerId: string | null) {
  const [localDevices, setLocalDevices] = useState<LocalDevice[]>([]);
  const [discoveryError, setDiscoveryError] = useState<string | null>(null);
  
  const listenerRef = useRef<PluginListenerHandle | null>(null);
  const isRegisteredRef = useRef(false);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) {
      console.log('Skipping ZeroConf: Not a native platform');
      return;
    }

    const setup = async () => {
      try {
        console.log('Starting ZeroConf watch...');
        await ZeroConf.watch({ type: '_nexbeam._tcp.', domain: 'local.' });
        
        if (listenerRef.current) {
          listenerRef.current.remove();
          listenerRef.current = null;
        }

        const listener = await ZeroConf.addListener('discover', (result) => {
          console.log('ZeroConf discover event:', result);
          if (result.action === 'resolved' || result.action === 'added') {
            const service = result.service;
            if (service.txtRecord && service.txtRecord.peerId) {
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
        });

        listenerRef.current = listener;
      } catch (err: unknown) {
        console.error("ZeroConf watch failed", err);
        const errMsg = err instanceof Error ? err.message : 'Unknown';
        setDiscoveryError(`Watch failed: ${errMsg}`);
      }

      if (myPeerId) {
        try {
          console.log('Registering ZeroConf service for peer:', myPeerId);
          const randomId = Math.floor(Math.random() * 1000);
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
          isRegisteredRef.current = true;
          console.log('ZeroConf service registered!');
        } catch (err: unknown) {
          console.error("ZeroConf register failed", err);
          const errMsg = err instanceof Error ? err.message : 'Unknown';
          setDiscoveryError(`Register failed: ${errMsg}`);
        }
      }
    };

    setup();

    return () => {
      const teardown = async () => {
         try {
           console.log('Stopping ZeroConf...');
           
           if (listenerRef.current) {
             listenerRef.current.remove();
             listenerRef.current = null;
           }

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
  }, [myPeerId]);

  return { localDevices, discoveryError };
}
