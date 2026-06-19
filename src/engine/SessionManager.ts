import { ResumptionManager, type ResumptionState } from './ResumptionManager';

export class SessionManager {
  static startNewSession(
    fileName: string,
    fileSize: number,
    merkleRoot: string,
    chunkSize: number
  ): ResumptionState {
    const sessionId = `session-${Math.random().toString(36).substring(2, 15)}-${Date.now()}`;
    const totalChunks = Math.ceil(fileSize / chunkSize);
    const completedChunks = new Array(totalChunks).fill(false);

    const state: ResumptionState = {
      sessionId,
      fileName,
      fileSize,
      merkleRoot,
      chunkSize,
      completedChunks
    };

    ResumptionManager.saveSessionState(state);
    return state;
  }

  static getOrResumeSession(
    fileName: string,
    fileSize: number,
    merkleRoot: string,
    chunkSize: number
  ): ResumptionState {
    // Check if there is an existing session we can resume
    const existing = ResumptionManager.findMatchingSession(fileName, fileSize, merkleRoot);
    if (existing) {
      console.log('Resuming existing file transfer session:', existing.sessionId);
      return existing;
    }

    return this.startNewSession(fileName, fileSize, merkleRoot, chunkSize);
  }

  static markChunkCompleted(sessionId: string, chunkIndex: number): void {
    const state = ResumptionManager.loadSessionState(sessionId);
    if (!state) return;

    if (chunkIndex >= 0 && chunkIndex < state.completedChunks.length) {
      state.completedChunks[chunkIndex] = true;
      ResumptionManager.saveSessionState(state);
    }
  }

  static getProgress(state: ResumptionState): number {
    const total = state.completedChunks.length;
    if (total === 0) return 100;
    const completedCount = state.completedChunks.filter(Boolean).length;
    return Math.floor((completedCount / total) * 100);
  }
}
