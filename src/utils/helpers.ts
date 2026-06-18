export const adjectives = ['purple', 'fast', 'brave', 'silent', 'clever', 'lucky', 'proud', 'wild', 'calm', 'bold', 'swift', 'witty'];
export const nouns = ['elephant', 'tiger', 'eagle', 'shark', 'falcon', 'wolf', 'bear', 'fox', 'lion', 'hawk', 'owl', 'stag'];

export function generateCodePhrase(): string {
  const adj = adjectives[Math.floor(Math.random() * adjectives.length)];
  const noun = nouns[Math.floor(Math.random() * nouns.length)];
  const num = Math.floor(1000 + Math.random() * 9000); // 1000 to 9999 (9000 combinations)
  return `${adj}-${noun}-${num}`;
}

export function isValidCodePhrase(code: string): boolean {
  const pattern = new RegExp(`^(${adjectives.join('|')})-(${nouns.join('|')})-\\d{4}$`);
  return pattern.test(code.trim().toLowerCase());
}

export function formatBytes(bytes: number, decimals = 2) {
  if (!+bytes) return '0 Bytes';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}
