import type { ResumptionState } from '../engine/ResumptionManager';

const DB_NAME = 'nexbeam_sessions';
const STORE_NAME = 'sessions';

class MemorySessionStore {
  private static store = new Map<string, ResumptionState>();

  static async save(state: ResumptionState): Promise<void> {
    this.store.set(state.sessionId, JSON.parse(JSON.stringify(state)));
  }

  static async load(sessionId: string): Promise<ResumptionState | null> {
    const val = this.store.get(sessionId);
    return val ? JSON.parse(JSON.stringify(val)) : null;
  }

  static async delete(sessionId: string): Promise<void> {
    this.store.delete(sessionId);
  }

  static async findMatching(
    fileName: string,
    fileSize: number,
    fileHash: string
  ): Promise<ResumptionState | null> {
    for (const state of this.store.values()) {
      if (
        state.fileName === fileName &&
        state.fileSize === fileSize &&
        state.fileHash === fileHash
      ) {
        return JSON.parse(JSON.stringify(state));
      }
    }
    return null;
  }
}

export class SessionStore {
  private static dbPromise: Promise<IDBDatabase> | null = null;
  private static useMemory = typeof window === 'undefined' || typeof window.indexedDB === 'undefined';

  private static openDB(): Promise<IDBDatabase> {
    if (this.dbPromise) {
      return this.dbPromise;
    }
    this.dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 3);
      req.onupgradeneeded = () => {
        const db = req.result;
        let store: IDBObjectStore;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          store = db.createObjectStore(STORE_NAME);
        } else {
          store = req.transaction!.objectStore(STORE_NAME);
        }
        if (store.indexNames.contains('matching_idx')) {
          store.deleteIndex('matching_idx');
        }
        store.createIndex('matching_idx', ['fileName', 'fileSize', 'fileHash'], { unique: false });
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          this.dbPromise = null;
          console.warn('SessionStore database connection closed due to version change.');
        };
        resolve(db);
      };
      req.onblocked = () => {
        console.warn('SessionStore database upgrade blocked. Please close other tabs and reload.');
      };
      req.onerror = () => {
        this.dbPromise = null;
        reject(req.error);
      };
    });
    return this.dbPromise;
  }

  static async save(state: ResumptionState): Promise<void> {
    if (this.useMemory) {
      return MemorySessionStore.save(state);
    }
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(state, state.sessionId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  static async load(sessionId: string): Promise<ResumptionState | null> {
    if (this.useMemory) {
      return MemorySessionStore.load(sessionId);
    }
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(sessionId);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => reject(req.error);
    });
  }

  static async delete(sessionId: string): Promise<void> {
    if (this.useMemory) {
      return MemorySessionStore.delete(sessionId);
    }
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(sessionId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  static async findMatching(
    fileName: string,
    fileSize: number,
    fileHash: string
  ): Promise<ResumptionState | null> {
    if (this.useMemory) {
      return MemorySessionStore.findMatching(fileName, fileSize, fileHash);
    }
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      if (!store.indexNames.contains('matching_idx')) {
        // Fallback to cursor scanning if index is not created yet
        const req = store.openCursor();
        const results: ResumptionState[] = [];
        req.onsuccess = () => {
          const cursor = req.result;
          if (!cursor) {
            const match = results.find(
              s => s.fileName === fileName && s.fileSize === fileSize && s.fileHash === fileHash
            );
            resolve(match ?? null);
            return;
          }
          results.push(cursor.value as ResumptionState);
          cursor.continue();
        };
        req.onerror = () => reject(req.error);
        return;
      }

      const index = store.index('matching_idx');
      const range = IDBKeyRange.only([fileName, fileSize, fileHash]);
      const req = index.get(range);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => reject(req.error);
    });
  }
}
