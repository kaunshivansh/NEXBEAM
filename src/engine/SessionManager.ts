import { ResumptionManager, type ResumptionState } from './ResumptionManager';

export class SessionManager {
  static async startNewSession(
    fileName: string,
    fileSize: number,
    fileHash: string,
    chunkSize: number
  ): Promise<ResumptionState> {
    const sessionId = `session-${crypto.randomUUID()}-${Date.now()}`;
    const totalChunks = Math.ceil(fileSize / chunkSize);
    const completedChunks = new Array(totalChunks).fill(false);

    const state: ResumptionState = {
      sessionId,
      fileName,
      fileSize,
      fileHash,
      chunkSize,
      completedChunks,
      completedCount: 0
    };

    await ResumptionManager.saveSessionState(state);
    return state;
  }

  static async getOrResumeSession(
    fileName: string,
    fileSize: number,
    fileHash: string,
    chunkSize: number
  ): Promise<ResumptionState> {
    // Check if there is an existing session we can resume
    const existing = await ResumptionManager.findMatchingSession(fileName, fileSize, fileHash);
    if (existing) {
      console.log('Resuming existing file transfer session:', existing.sessionId);
      
      // Upgrade existing session state to support O(1) progress if it doesn't exist
      if (typeof existing.completedCount !== 'number') {
        existing.completedCount = existing.completedChunks.filter(Boolean).length;
      }
      
      return existing;
    }

    return await this.startNewSession(fileName, fileSize, fileHash, chunkSize);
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
