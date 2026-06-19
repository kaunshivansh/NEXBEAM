export class IndexedChunkStore {
  private static DB_NAME = 'nexbeam_chunk_store';
  private static STORE_NAME = 'chunks';
  private static dbPromise: Promise<IDBDatabase> | null = null;

  private static openDB(): Promise<IDBDatabase> {
    if (this.dbPromise) {
      return this.dbPromise;
    }
    this.dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(this.DB_NAME, 1);
      
      request.onupgradeneeded = (event: IDBVersionChangeEvent) => {
        const db = (event.target as IDBOpenDBRequest).result;
        if (!db.objectStoreNames.contains(this.STORE_NAME)) {
          // Key is a combined string of sessionId + chunkIndex
          db.createObjectStore(this.STORE_NAME);
        }
      };

      request.onsuccess = (event: Event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        db.onversionchange = () => {
          db.close();
          this.dbPromise = null;
          console.warn('IndexedChunkStore database connection closed due to version change.');
        };
        resolve(db);
      };

      request.onblocked = () => {
        console.warn('IndexedChunkStore database upgrade blocked. Please close other tabs and reload.');
      };

      request.onerror = (event: Event) => {
        this.dbPromise = null;
        reject((event.target as IDBOpenDBRequest).error);
      };
    });
    return this.dbPromise;
  }

  private static writeQueue = new Map<string, {
    sessionId: string;
    chunkIndex: number;
    data: Uint8Array;
    resolve: () => void;
    reject: (err: unknown) => void;
  }>();
  private static isFlushing = false;

  private static async triggerFlush(): Promise<void> {
    if (this.isFlushing || this.writeQueue.size === 0) {
      return;
    }
    this.isFlushing = true;

    let currentBatch: [string, {
      sessionId: string;
      chunkIndex: number;
      data: Uint8Array;
      resolve: () => void;
      reject: (err: unknown) => void;
    }][] = [];

    try {
      const db = await this.openDB();
      currentBatch = Array.from(this.writeQueue.entries());
      this.writeQueue.clear();

      if (currentBatch.length === 0) {
        this.isFlushing = false;
        return;
      }

      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(this.STORE_NAME, 'readwrite');
        const store = transaction.objectStore(this.STORE_NAME);

        const requests: { request: IDBRequest; item: typeof currentBatch[0][1] }[] = [];

        for (const [key, item] of currentBatch) {
          const request = store.put(item.data, key);
          requests.push({ request, item });
        }

        transaction.oncomplete = () => {
          for (const { item } of requests) {
            item.resolve();
          }
          resolve();
        };

        transaction.onerror = () => {
          const error = transaction.error || new Error('Transaction failed');
          for (const { item } of requests) {
            item.reject(error);
          }
          reject(error);
        };
      });
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      console.error('Failed to flush chunks:', error);
      for (const [, item] of currentBatch) {
        item.reject(error);
      }
    } finally {
      this.isFlushing = false;
      if (this.writeQueue.size > 0) {
        setTimeout(() => this.triggerFlush(), 0);
      }
    }
  }

  static async writeChunk(
    sessionId: string,
    chunkIndex: number,
    data: Uint8Array
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const key = `${sessionId}_${chunkIndex}`;
      this.writeQueue.set(key, { sessionId, chunkIndex, data, resolve, reject });
      this.triggerFlush();
    });
  }

  static async readChunk(
    sessionId: string,
    chunkIndex: number
  ): Promise<Uint8Array | null> {
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(this.STORE_NAME, 'readonly');
      const store = transaction.objectStore(this.STORE_NAME);
      const key = `${sessionId}_${chunkIndex}`;
      
      const request = store.get(key);
      
      request.onsuccess = () => {
        resolve(request.result ? (request.result as Uint8Array) : null);
      };
      request.onerror = () => reject(request.error);
    });
  }

  static async clearSession(sessionId: string, totalChunks: number): Promise<void> {
    // Clear queued writes for this session first
    for (const [key, item] of this.writeQueue.entries()) {
      if (item.sessionId === sessionId) {
        item.resolve();
        this.writeQueue.delete(key);
      }
    }

    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(this.STORE_NAME, 'readwrite');
      const store = transaction.objectStore(this.STORE_NAME);
      
      for (let i = 0; i < totalChunks; i++) {
        store.delete(`${sessionId}_${i}`);
      }

      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
  }

  static async reconstructBlob(
    sessionId: string,
    totalChunks: number,
    fileType: string
  ): Promise<Blob> {
    const chunks: Uint8Array[] = new Array(totalChunks);
    const BATCH = 64;
    for (let start = 0; start < totalChunks; start += BATCH) {
      const end = Math.min(start + BATCH, totalChunks);
      const batch = await Promise.all(
        Array.from({ length: end - start }, (_, i) =>
          this.readChunk(sessionId, start + i)
        )
      );
      for (let i = 0; i < batch.length; i++) {
        const chunk = batch[i];
        if (!chunk) {
          throw new Error(`Missing chunk index ${start + i} during reconstruction.`);
        }
        chunks[start + i] = chunk;
      }
    }
    return new Blob(chunks as BlobPart[], { type: fileType });
  }
}
