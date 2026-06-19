export class IndexedChunkStore {
  private static DB_NAME = 'nexbeam_chunk_store';
  private static STORE_NAME = 'chunks';
  private static dbInstance: IDBDatabase | null = null;

  private static openDB(): Promise<IDBDatabase> {
    if (this.dbInstance) {
      return Promise.resolve(this.dbInstance);
    }
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.DB_NAME, 1);
      
      request.onupgradeneeded = (event: IDBVersionChangeEvent) => {
        const db = (event.target as IDBOpenDBRequest).result;
        if (!db.objectStoreNames.contains(this.STORE_NAME)) {
          // Key is a combined string of sessionId + chunkIndex
          db.createObjectStore(this.STORE_NAME);
        }
      };

      request.onsuccess = (event: Event) => {
        this.dbInstance = (event.target as IDBOpenDBRequest).result;
        resolve(this.dbInstance);
      };

      request.onerror = (event: Event) => {
        reject((event.target as IDBOpenDBRequest).error);
      };
    });
  }

  static async writeChunk(
    sessionId: string,
    chunkIndex: number,
    data: Uint8Array
  ): Promise<void> {
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(this.STORE_NAME, 'readwrite');
      const store = transaction.objectStore(this.STORE_NAME);
      const key = `${sessionId}_${chunkIndex}`;
      
      const request = store.put(data, key);
      
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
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
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(this.STORE_NAME, 'readonly');
      const store = transaction.objectStore(this.STORE_NAME);
      const chunks: Uint8Array[] = new Array(totalChunks);
      let loaded = 0;
      let failed = false;

      for (let i = 0; i < totalChunks; i++) {
        const key = `${sessionId}_${i}`;
        const request = store.get(key);
        request.onsuccess = () => {
          if (failed) return;
          if (!request.result) {
            failed = true;
            reject(new Error(`Missing chunk index ${i} during reconstruction.`));
            return;
          }
          chunks[i] = request.result as Uint8Array;
          loaded++;
          if (loaded === totalChunks) {
            resolve(new Blob(chunks as unknown as BlobPart[], { type: fileType }));
          }
        };
        request.onerror = () => {
          if (failed) return;
          failed = true;
          reject(request.error);
        };
      }
    });
  }
}
