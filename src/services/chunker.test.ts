import { describe, it, expect } from 'vitest';
import { FileChunker } from './chunker';

describe('FileChunker', () => {
  it('should chunk files correctly according to specified chunk sizes', async () => {
    const encoder = new TextEncoder();
    const mockData = encoder.encode('abcdefghijklmnopqrstuvwxyz'); // 26 bytes
    const mockBlob = new Blob([mockData]);
    
    // Chunk size 10 bytes: expects 3 chunks (10, 10, 6)
    const chunker = new FileChunker(mockBlob, 10);
    
    const chunk1 = await chunker.readNextChunk();
    expect(chunk1).not.toBeNull();
    expect(chunk1?.offset).toBe(0);
    expect(chunk1?.data.length).toBe(10);
    expect(new TextDecoder().decode(chunk1?.data)).toBe('abcdefghij');
    expect(chunker.getProgress()).toBe(38); // 10/26 -> ~38%

    const chunk2 = await chunker.readNextChunk();
    expect(chunk2).not.toBeNull();
    expect(chunk2?.offset).toBe(10);
    expect(chunk2?.data.length).toBe(10);
    expect(new TextDecoder().decode(chunk2?.data)).toBe('klmnopqrst');
    expect(chunker.getProgress()).toBe(76); // 20/26 -> ~76%

    const chunk3 = await chunker.readNextChunk();
    expect(chunk3).not.toBeNull();
    expect(chunk3?.offset).toBe(20);
    expect(chunk3?.data.length).toBe(6);
    expect(new TextDecoder().decode(chunk3?.data)).toBe('uvwxyz');
    expect(chunker.getProgress()).toBe(100);

    const chunk4 = await chunker.readNextChunk();
    expect(chunk4).toBeNull();
  });
});
