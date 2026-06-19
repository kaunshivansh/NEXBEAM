export interface ResumptionState {
  sessionId: string;
  fileName: string;
  fileSize: number;
  merkleRoot: string;
  chunkSize: number;
  completedChunks: boolean[];
}

export class ResumptionManager {
  private static STORAGE_PREFIX = 'nexbeam_session_';

  static saveSessionState(state: ResumptionState): void {
    const key = `${this.STORAGE_PREFIX}${state.sessionId}`;
    localStorage.setItem(key, JSON.stringify(state));
  }

  static loadSessionState(sessionId: string): ResumptionState | null {
    const key = `${this.STORAGE_PREFIX}${sessionId}`;
    const value = localStorage.getItem(key);
    if (!value) return null;
    try {
      return JSON.parse(value) as ResumptionState;
    } catch {
      return null;
    }
  }

  static deleteSessionState(sessionId: string): void {
    const key = `${this.STORAGE_PREFIX}${sessionId}`;
    localStorage.removeItem(key);
  }

  // Find if there is an unfinished session matching the file metadata (for auto-resume)
  static findMatchingSession(
    fileName: string,
    fileSize: number,
    merkleRoot: string
  ): ResumptionState | null {
    const keys = Object.keys(localStorage);
    for (const key of keys) {
      if (key.startsWith(this.STORAGE_PREFIX)) {
        try {
          const state = JSON.parse(localStorage.getItem(key)!) as ResumptionState;
          if (
            state.fileName === fileName &&
            state.fileSize === fileSize &&
            state.merkleRoot === merkleRoot
          ) {
            return state;
          }
        } catch {
          // ignore invalid JSON
        }
      }
    }
    return null;
  }
}
