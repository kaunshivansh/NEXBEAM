import { sha3_256 } from '@noble/hashes/sha3.js';

const HEX_CHARS = '0123456789abcdef';
const BYTE_TO_HEX = new Array<string>(256);
for (let i = 0; i < 256; i++) {
  BYTE_TO_HEX[i] = HEX_CHARS[i >> 4] + HEX_CHARS[i & 0xf];
}

export function computeSHA3(data: Uint8Array): Uint8Array {
  return sha3_256(data);
}

export function bytesToHex(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) {
    s += BYTE_TO_HEX[bytes[i]];
  }
  return s;
}

export function hexToBytes(hex: string): Uint8Array {
  const result = new Uint8Array(hex.length >> 1);
  for (let i = 0; i < result.length; i++) {
    result[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return result;
}


