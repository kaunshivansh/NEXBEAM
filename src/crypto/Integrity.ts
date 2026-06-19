import { sha3_256 } from '@noble/hashes/sha3.js';

export function computeSHA3(data: Uint8Array): Uint8Array {
  return sha3_256(data);
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

export function hexToBytes(hex: string): Uint8Array {
  const matches = hex.match(/.{1,2}/g) || [];
  return new Uint8Array(matches.map(byte => parseInt(byte, 16)));
}

export function buildMerkleRoot(leaves: Uint8Array[]): Uint8Array {
  if (leaves.length === 0) {
    return computeSHA3(new Uint8Array(0));
  }

  let currentLevel = leaves;

  while (currentLevel.length > 1) {
    const nextLevel: Uint8Array[] = [];
    for (let i = 0; i < currentLevel.length; i += 2) {
      const left = currentLevel[i];
      // If there is no right node, duplicate the left node
      const right = i + 1 < currentLevel.length ? currentLevel[i + 1] : left;
      
      const combined = new Uint8Array(left.length + right.length);
      combined.set(left);
      combined.set(right, left.length);
      
      nextLevel.push(computeSHA3(combined));
    }
    currentLevel = nextLevel;
  }

  return currentLevel[0];
}
