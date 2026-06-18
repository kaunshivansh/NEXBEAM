import { sha256 } from '@noble/hashes/sha2.js';
import { sha3_256 } from '@noble/hashes/sha3.js';

export type HashAlgorithm = 'sha256' | 'sha3-256';

export class IncrementalHasher {
  private hasher: ReturnType<typeof sha256.create> | ReturnType<typeof sha3_256.create>;

  constructor(algorithm: HashAlgorithm = 'sha256') {
    if (algorithm === 'sha3-256') {
      this.hasher = sha3_256.create();
    } else {
      this.hasher = sha256.create();
    }
  }

  update(chunk: Uint8Array | ArrayBuffer): void {
    const data = chunk instanceof ArrayBuffer ? new Uint8Array(chunk) : chunk;
    this.hasher.update(data);
  }

  finalize(): string {
    const hashBytes = this.hasher.digest();
    // Convert to hex string
    return Array.from(hashBytes)
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');
  }
}
