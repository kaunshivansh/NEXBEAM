import { SessionStore } from '../storage/SessionStore';

export interface ResumptionState {
  sessionId: string;
  fileName: string;
  fileSize: number;
  merkleRoot: string;
  chunkSize: number;
  completedChunks: boolean[];
  completedCount: number; // maintained incrementally
  merkleLeaves?: string[]; // stored leaves
}

export class ResumptionManager {
  static async saveSessionState(state: ResumptionState): Promise<void> {
    await SessionStore.save(state);
  }

  static async loadSessionState(sessionId: string): Promise<ResumptionState | null> {
    return await SessionStore.load(sessionId);
  }

  static async deleteSessionState(sessionId: string): Promise<void> {
    await SessionStore.delete(sessionId);
  }

  // Find if there is an unfinished session matching the file metadata (for auto-resume)
  static async findMatchingSession(
    fileName: string,
    fileSize: number,
    merkleRoot: string
  ): Promise<ResumptionState | null> {
    return await SessionStore.findMatching(fileName, fileSize, merkleRoot);
  }
}
