import { Capacitor } from '@capacitor/core';
import { IndexedChunkStore } from '../storage/IndexedChunkStore';
import { NativeChunkStore } from '../storage/NativeChunkStore';

export class ChunkStore {
  private static isNative = Capacitor.isNativePlatform();

  static async writeChunk(
    sessionId: string,
    chunkIndex: number,
    data: Uint8Array
  ): Promise<void> {
    if (this.isNative) {
      await NativeChunkStore.writeChunk(sessionId, chunkIndex, data);
    } else {
      await IndexedChunkStore.writeChunk(sessionId, chunkIndex, data);
    }
  }

  static async readChunk(
    sessionId: string,
    chunkIndex: number
  ): Promise<Uint8Array | null> {
    if (this.isNative) {
      return await NativeChunkStore.readChunk(sessionId, chunkIndex);
    } else {
      return await IndexedChunkStore.readChunk(sessionId, chunkIndex);
    }
  }

  static async clearSession(sessionId: string, totalChunks: number): Promise<void> {
    if (this.isNative) {
      await NativeChunkStore.clearSession(sessionId);
    } else {
      await IndexedChunkStore.clearSession(sessionId, totalChunks);
    }
  }

  static async finalizeFile(
    sessionId: string,
    totalChunks: number,
    fileName: string,
    fileType: string
  ): Promise<Blob | string> {
    if (this.isNative) {
      return await NativeChunkStore.reconstructFile(sessionId, totalChunks, fileName);
    } else {
      return await IndexedChunkStore.reconstructBlob(sessionId, totalChunks, fileType);
    }
  }
}
