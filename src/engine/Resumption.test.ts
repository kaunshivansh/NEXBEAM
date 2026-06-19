import { describe, it, expect, beforeEach } from 'vitest';
import { TransferProtocol } from '../protocol/TransferProtocol';
import { ResumptionManager } from './ResumptionManager';
import { SessionManager } from './SessionManager';

describe('Resumption & SACK Protocol', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe('Selective Repeat ARQ (SACK)', () => {
    it('should generate correct cumulativeAck and sackList for out-of-order received chunks', () => {
      // Index:      0     1      2      3     4
      const bitmap = [true, true, false, true, false];
      
      const sack = TransferProtocol.generateSack(bitmap);
      
      expect(sack.cumulativeAck).toBe(1); // 0 and 1 are continuous
      expect(sack.sackList).toEqual([3]); // 3 is received out-of-order
    });

    it('should determine the correct next sequence of chunks to transmit based on window size', () => {
      const cumulativeAck = 1;
      const sackList = [3];
      const totalChunks = 6;
      const windowSize = 3;
      const completed = [true, true, false, true, false, false];

      const sequence = TransferProtocol.getNextChunkSequence(
        cumulativeAck,
        sackList,
        totalChunks,
        windowSize,
        completed
      );

      // Expected missing chunks within window size 3:
      // index 2 (missing)
      // index 4 (missing)
      // index 5 (missing)
      // (index 3 is already received/SACKed, so it should be skipped)
      expect(sequence).toEqual([2, 4, 5]);
    });
  });

  describe('Session & Resumption Manager', () => {
    it('should persist and load session state correctly in local storage', async () => {
      const state = await SessionManager.startNewSession(
        'test-archive.zip',
        5242880, // 5MB
        'merkle-hash-12345',
        131072 // 128KB chunk size
      );

      expect(state.sessionId).toBeDefined();
      expect(state.fileName).toBe('test-archive.zip');
      expect(state.completedChunks.length).toBe(40); // 5MB / 128KB = 40 chunks
      expect(state.completedChunks.every(c => c === false)).toBe(true);

      const loaded = await ResumptionManager.loadSessionState(state.sessionId);
      expect(loaded).not.toBeNull();
      expect(loaded?.merkleRoot).toBe('merkle-hash-12345');
    });

    it('should resume an existing session when file metadata matches', async () => {
      // 1. Start a session
      const originalState = await SessionManager.getOrResumeSession(
        'project.pdf',
        1048576, // 1MB (8 chunks of 128KB)
        'pdf-merkle-root',
        131072
      );

      const sessionId = originalState.sessionId;

      // 2. Mark some chunks as completed (simulating partial download)
      await SessionManager.markChunkCompleted(sessionId, 0);
      await SessionManager.markChunkCompleted(sessionId, 1);
      await SessionManager.markChunkCompleted(sessionId, 4);

      // 3. Request the session again simulating reconnect/resumption
      const resumedState = await SessionManager.getOrResumeSession(
        'project.pdf',
        1048576,
        'pdf-merkle-root',
        131072
      );

      // Verify the session ID is preserved and completed chunks are maintained
      expect(resumedState.sessionId).toBe(sessionId);
      expect(resumedState.completedChunks[0]).toBe(true);
      expect(resumedState.completedChunks[1]).toBe(true);
      expect(resumedState.completedChunks[2]).toBe(false); // not completed
      expect(resumedState.completedChunks[4]).toBe(true);

      // Verify progress calculation matches
      // 3 completed out of 8 = 37.5% -> 37%
      expect(SessionManager.getProgress(resumedState)).toBe(37);
    });

    it('should start a new session if file size or hash differs (prevent mismatch collisions)', async () => {
      const state1 = await SessionManager.getOrResumeSession(
        'data.bin',
        2048,
        'hash-A',
        1024
      );

      const state2 = await SessionManager.getOrResumeSession(
        'data.bin',
        2048,
        'hash-B', // different hash
        1024
      );

      expect(state1.sessionId).not.toBe(state2.sessionId);
    });
  });
});
