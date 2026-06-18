export interface FileChunk {
  data: Uint8Array;
  offset: number;
}

export class FileChunker {
  private file: Blob;
  private chunkSize: number;
  private offset: number;

  constructor(file: Blob, chunkSize: number = 128 * 1024) {
    this.file = file;
    this.chunkSize = chunkSize;
    this.offset = 0;
  }

  async readNextChunk(): Promise<FileChunk | null> {
    if (this.offset >= this.file.size) {
      return null;
    }

    const nextOffset = Math.min(this.offset + this.chunkSize, this.file.size);
    const slice = this.file.slice(this.offset, nextOffset);
    
    // Read only this slice into memory
    const buffer = await slice.arrayBuffer();
    const chunk: FileChunk = {
      data: new Uint8Array(buffer),
      offset: this.offset
    };

    this.offset = nextOffset;
    return chunk;
  }

  getOffset(): number {
    return this.offset;
  }

  getProgress(): number {
    if (this.file.size === 0) return 100;
    return Math.floor((this.offset / this.file.size) * 100);
  }

  reset(): void {
    this.offset = 0;
  }
}
