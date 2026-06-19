import { ResumptionManager, type ResumptionState } from './ResumptionManager';

// Per-session debounce state to avoid IndexedDB sync on every chunk
const pendingSaves = new Map<string, ReturnType<typeof setTimeout>>();
const stateCache = new Map<string, ResumptionState>();

function schedulePersist(sessionId: string): void {
  const existing = pendingSaves.get(sessionId);
  if (existing) clearTimeout(existing);
  pendingSaves.set(sessionId, setTimeout(async () => {
    pendingSaves.delete(sessionId);
    const cached = stateCache.get(sessionId);
    if (cached) {
      try {
        await ResumptionManager.saveSessionState(cached);
      } catch {
        // Best-effort persistence
      }
    }
  }, 200));
}

export class SessionManager {
  static async startNewSession(
    fileName: string,
    fileSize: number,
    merkleRoot: string,
    chunkSize: number,
    merkleLeaves?: string[]
  ): Promise<ResumptionState> {
    const sessionId = `session-${crypto.randomUUID()}-${Date.now()}`;
    const totalChunks = Math.ceil(fileSize / chunkSize);
    const completedChunks = new Array(totalChunks).fill(false);

    const state: ResumptionState = {
      sessionId,
      fileName,
      fileSize,
      merkleRoot,
      chunkSize,
      completedChunks,
      completedCount: 0,
      merkleLeaves
    };

    await ResumptionManager.saveSessionState(state);
    return state;
  }

  static async getOrResumeSession(
    fileName: string,
    fileSize: number,
    merkleRoot: string,
    chunkSize: number,
    merkleLeaves?: string[]
  ): Promise<ResumptionState> {
    // Check if there is an existing session we can resume
    const existing = await ResumptionManager.findMatchingSession(fileName, fileSize, merkleRoot);
    if (existing) {
      console.log('Resuming existing file transfer session:', existing.sessionId);
      
      // Upgrade existing session state to support O(1) progress if it doesn't exist
      if (typeof existing.completedCount !== 'number') {
        existing.completedCount = existing.completedChunks.filter(Boolean).length;
      }
      
      // Ensure we carry over or store merkleLeaves if they are provided but missing
      if (merkleLeaves && (!existing.merkleLeaves || existing.merkleLeaves.length === 0)) {
        existing.merkleLeaves = merkleLeaves;
        await ResumptionManager.saveSessionState(existing);
      }
      
      return existing;
    }

    return await this.startNewSession(fileName, fileSize, merkleRoot, chunkSize, merkleLeaves);
  }

  static async markChunkCompleted(sessionId: string, chunkIndex: number): Promise<void> {
    // Update in-memory cache synchronously
    let state = stateCache.get(sessionId);
    if (!state) {
      const loaded = await ResumptionManager.loadSessionState(sessionId);
      if (!loaded) return;
      stateCache.set(sessionId, loaded);
      state = loaded;
    }

    if (chunkIndex >= 0 && chunkIndex < state.completedChunks.length && !state.completedChunks[chunkIndex]) {
      state.completedChunks[chunkIndex] = true;
      if (typeof state.completedCount !== 'number') {
        state.completedCount = state.completedChunks.filter(Boolean).length;
      } else {
        state.completedCount++;
      }
    }

    // Schedule a debounced IndexedDB write
    schedulePersist(sessionId);
  }

  // Force an immediate flush of the pending save (e.g. on transfer complete)
  static async flushPendingSave(sessionId: string): Promise<void> {
    const existing = pendingSaves.get(sessionId);
    if (existing) {
      clearTimeout(existing);
      pendingSaves.delete(sessionId);
    }
    const cached = stateCache.get(sessionId);
    if (cached) {
      await ResumptionManager.saveSessionState(cached);
    }
  }

  static getProgress(state: ResumptionState): number {
    const total = state.completedChunks.length;
    if (total === 0) return 100;
    const completedCount = typeof state.completedCount === 'number'
      ? state.completedCount
      : state.completedChunks.filter(Boolean).length;
    return Math.floor((completedCount / total) * 100);
  }
}
