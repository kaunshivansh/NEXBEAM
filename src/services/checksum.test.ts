import { describe, it, expect } from 'vitest';
import { IncrementalHasher } from './checksum';

describe('IncrementalHasher', () => {
  it('should compute correct incremental SHA-256 digests', () => {
    const hasher = new IncrementalHasher('sha256');
    const encoder = new TextEncoder();
    
    hasher.update(encoder.encode('Hello '));
    hasher.update(encoder.encode('world!'));
    
    const hash = hasher.finalize();
    // Precomputed SHA-256 of "Hello world!"
    expect(hash).toBe('c0535e4be2b79ffd93291305436bf889314e4a3faec05ecffcbb7df31ad9e51a');
  });

  it('should compute correct SHA3-256 digests', () => {
    const hasher = new IncrementalHasher('sha3-256');
    const encoder = new TextEncoder();
    
    hasher.update(encoder.encode('Hello '));
    hasher.update(encoder.encode('world!'));
    
    const hash = hasher.finalize();
    // Precomputed SHA3-256 of "Hello world!"
    expect(hash).toBe('d6ea8f9a1f22e1298e5a9506bd066f23cc56001f5d36582344a628649df53ae8');
  });
});
