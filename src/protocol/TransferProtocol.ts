import { bytesToHex } from '../crypto/Integrity';

export interface SackPayload {
  type: 'sack';
  sessionId: string;
  cumulativeAck: number; // Highest chunk index received in sequence
  sackBitset: string;    // Hex-encoded bitset: bit i = 1 means chunk i is received
}

export class TransferProtocol {
  // Generate a Selective ACK (SACK) frame from the receiver's completed bitmap
  static generateSack(completed: boolean[]): { cumulativeAck: number; sackBitset: string } {
    let cumulativeAck = -1;

    // Find the highest continuous sequence of received chunks
    for (let i = 0; i < completed.length; i++) {
      if (completed[i]) {
        cumulativeAck = i;
      } else {
        break;
      }
    }

    const byteLen = Math.ceil(completed.length / 8);
    const bitset = new Uint8Array(byteLen);
    for (let i = 0; i < completed.length; i++) {
      if (completed[i]) {
        bitset[i >> 3] |= 1 << (i & 7);
      }
    }

    return { cumulativeAck, sackBitset: bytesToHex(bitset) };
  }
}
