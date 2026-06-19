import { useState, useEffect, useRef } from 'react';
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { ZeroConf } from 'capacitor-zeroconf';
import mqtt from 'mqtt';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '../crypto/Integrity';

export type LocalDevice = {
  name: string;
  peerId: string;
  serviceName: string;
};

export function useLocalDiscovery(myPeerId: string | null, username: string | null = null) {
  const [localDevices, setLocalDevices] = useState<LocalDevice[]>([]);
  const [discoveryError, setDiscoveryError] = useState<string | null>(null);
  
  // Native mDNS ZeroConf references
  const listenerRef = useRef<PluginListenerHandle | null>(null);
  const isRegisteredRef = useRef(false);

  // Web MQTT IP-matching references
  const mqttClientRef = useRef<mqtt.MqttClient | null>(null);
  const webPingIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    // ----------------------------------------------------
    // NATIVE PLATFORM: ZeroConf (mDNS/DNS-SD) Discovery
    // ----------------------------------------------------
    if (Capacitor.isNativePlatform()) {
      const setupNative = async () => {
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
              name: username ? `nexbeam-device-${username}` : `nexbeam-device-${randomId}`,
              port: 5173,
              props: {
                peerId: encodedPeerId
              }
            });
            isRegisteredRef.current = true;
          } catch (err: unknown) {
            console.error("ZeroConf register failed", err);
            const errMsg = err instanceof Error ? err.message : 'Unknown';
            setDiscoveryError(`Register failed: ${errMsg}`);
          }
        }
      };

      setupNative();

      return () => {
        const teardown = async () => {
           try {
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
    }

    // ----------------------------------------------------
    // WEB PLATFORM: Public IP Matching via Secure MQTT
    // ----------------------------------------------------
    else {
      let isSubscribed = false;
      let topic = '';

      const setupWeb = async () => {
        if (!myPeerId) return;

        try {
          // 1. Fetch public IP address securely
          const response = await fetch('https://api.ipify.org?format=json');
          if (!response.ok) throw new Error('Failed to resolve public IP');
          const data = await response.json();
          const publicIp = data.ip;

          // 2. Hash public IP to generate an anonymous broker topic
          const ipHash = bytesToHex(sha256(new TextEncoder().encode(publicIp)));
          topic = `nexbeam/discovery/${ipHash}`;

          console.log('Web Discovery matching initialized on IP hash topic:', topic);

          // 3. Connect to a free, public, secure MQTT broker via WebSocket
          // wss://broker.hivemq.com:8884/mqtt is standard secure HiveMQ WebSocket port
          const client = mqtt.connect('wss://broker.hivemq.com:8884/mqtt', {
            keepalive: 30,
            clientId: `nexbeam_web_${Math.random().toString(16).substring(2, 10)}`,
            clean: true,
          });

          mqttClientRef.current = client;

          client.on('connect', () => {
            client.subscribe(topic, (err) => {
              if (err) {
                console.error('MQTT subscription failed:', err);
                setDiscoveryError('Local discovery subscription failed');
                return;
              }
              isSubscribed = true;

              // Broadcast presence immediately
              const friendlyName = username || `web-device-${Math.floor(Math.random() * 1000)}`;
              const presencePayload = JSON.stringify({
                action: 'added',
                peerId: myPeerId,
                name: friendlyName,
                serviceName: `nexbeam-device-${myPeerId}`
              });
              client.publish(topic, presencePayload);

              // Periodic ping every 10 seconds to refresh active peers
              webPingIntervalRef.current = setInterval(() => {
                client.publish(topic, presencePayload);
              }, 10000);
            });
          });

          // Handle incoming messages from peers on same public IP
          client.on('message', (incomingTopic, message) => {
            if (incomingTopic !== topic) return;

            try {
              const payload = JSON.parse(message.toString());
              if (!payload.peerId || payload.peerId === myPeerId) return;

              if (payload.action === 'added') {
                setLocalDevices(prev => {
                  const filtered = prev.filter(d => d.peerId !== payload.peerId);
                  return [...filtered, {
                    name: payload.name,
                    peerId: payload.peerId,
                    serviceName: payload.serviceName
                  }];
                });
              } else if (payload.action === 'removed') {
                setLocalDevices(prev => prev.filter(d => d.peerId !== payload.peerId));
              }
            } catch (jsonErr) {
              console.error('Failed to parse discovery payload:', jsonErr);
            }
          });

          client.on('error', (err) => {
            console.error('MQTT connection error:', err);
            setDiscoveryError('Discovery server connection failed');
          });

        } catch (ipErr: unknown) {
          console.error('Web IP matching discovery failed:', ipErr);
          const errMsg = ipErr instanceof Error ? ipErr.message : 'Unknown';
          setDiscoveryError(`Web discovery failed: ${errMsg}`);
        }
      };

      setupWeb();

      return () => {
        // Cleanup Web MQTT client and intervals
        if (webPingIntervalRef.current) {
          clearInterval(webPingIntervalRef.current);
          webPingIntervalRef.current = null;
        }

        if (mqttClientRef.current) {
          const client = mqttClientRef.current;
          if (isSubscribed && myPeerId && topic) {
            // Broadcast clean exit signal before disconnecting
            const exitPayload = JSON.stringify({
              action: 'removed',
              peerId: myPeerId
            });
            client.publish(topic, exitPayload, {}, () => {
              client.end();
            });
          } else {
            client.end();
          }
          mqttClientRef.current = null;
        }
      };
    }
  }, [myPeerId, username]);

  return { localDevices, discoveryError };
}
