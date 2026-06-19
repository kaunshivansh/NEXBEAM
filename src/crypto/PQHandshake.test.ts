import { describe, it, expect } from 'vitest';
import { PQHandshake, type HandshakeResult } from './PQHandshake';
import type { ControlMessage } from '../protocol/MessageTypes';

describe('PQHandshake Protocol & SAS Verification', () => {
  it('should complete handshake and derive identical keys and SAS on both initiator and receiver', async () => {
    let initiatorResult: HandshakeResult | null = null;
    let receiverResult: HandshakeResult | null = null;
    let initiatorError: Error | null = null;
    let receiverError: Error | null = null;

    // Set up handshake instances
    const initiator = new PQHandshake(
      true, // isInitiator
      async (msg: ControlMessage) => {
        // Forward control message from initiator to receiver
        await receiver.handleMessage(msg);
      },
      (result) => {
        initiatorResult = result;
      },
      (err) => {
        initiatorError = err;
      }
    );

    const receiver = new PQHandshake(
      false, // isInitiator
      async (msg: ControlMessage) => {
        // Forward control message from receiver to initiator
        await initiator.handleMessage(msg);
      },
      (result) => {
        receiverResult = result;
      },
      (err) => {
        receiverError = err;
      }
    );

    // Start handshake
    initiator.start();

    // Wait a brief tick for async crypto operations (ML-KEM / ML-DSA) to resolve
    await new Promise((resolve) => setTimeout(resolve, 100));

    // Verify no errors occurred
    expect(initiatorError).toBeNull();
    expect(receiverError).toBeNull();

    // Verify both completed
    expect(initiatorResult).not.toBeNull();
    expect(receiverResult).not.toBeNull();

    const initRes = initiatorResult as unknown as HandshakeResult;
    const recvRes = receiverResult as unknown as HandshakeResult;

    // Assert sender/receiver symmetric keys are matched (transposed correctly)
    expect(initRes.senderKey).toEqual(recvRes.receiverKey);
    expect(initRes.receiverKey).toEqual(recvRes.senderKey);

    // Assert SAS matches on both devices
    expect(initRes.sas).toBe(recvRes.sas);
    expect(initRes.sas.length).toBe(6);
    expect(/^[0-9]{6}$/.test(initRes.sas)).toBe(true);
  });
});
