import { describe, it, expect } from 'vitest';
import { generateCodePhrase, isValidCodePhrase, formatBytes } from './helpers';

describe('helpers', () => {
  describe('generateCodePhrase', () => {
    it('should generate a code phrase matching the pattern adjective-noun-4digits', () => {
      const code = generateCodePhrase();
      expect(isValidCodePhrase(code)).toBe(true);
    });
  });

  describe('isValidCodePhrase', () => {
    it('should validate correct code phrases', () => {
      expect(isValidCodePhrase('purple-elephant-1234')).toBe(true);
      expect(isValidCodePhrase('fast-tiger-9999')).toBe(true);
    });

    it('should invalidate incorrect format code phrases', () => {
      expect(isValidCodePhrase('invalid-phrase')).toBe(false);
      expect(isValidCodePhrase('purple-elephant-abc1')).toBe(false);
      expect(isValidCodePhrase('purple-elephant-123')).toBe(false); // only 3 digits
      expect(isValidCodePhrase('nonexistent-elephant-1234')).toBe(false); // word not in list
    });
  });

  describe('formatBytes', () => {
    it('should format bytes to correct human readable string', () => {
      expect(formatBytes(0)).toBe('0 Bytes');
      expect(formatBytes(1024)).toBe('1 KB');
      expect(formatBytes(1024 * 1024)).toBe('1 MB');
      expect(formatBytes(1.5 * 1024 * 1024 * 1024)).toBe('1.5 GB');
    });
  });
});
