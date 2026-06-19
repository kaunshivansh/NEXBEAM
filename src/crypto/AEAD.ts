export class AEAD {
  // Helper to import raw keys into Web Crypto API
  private static async importKey(rawKey: Uint8Array): Promise<CryptoKey> {
    return await window.crypto.subtle.importKey(
      'raw',
      rawKey as unknown as ArrayBufferView<ArrayBuffer>,
      { name: 'AES-GCM' },
      false,
      ['encrypt', 'decrypt']
    );
  }

  // Generate a unique 96-bit (12-byte) nonce based on the chunk index
  // This prevents nonce reuse and replay attacks.
  private static generateNonce(chunkIndex: number): Uint8Array {
    const nonce = new Uint8Array(12);
    const view = new DataView(nonce.buffer);
    // Write chunkIndex as a 64-bit big-endian integer in the last 8 bytes
    view.setBigUint64(4, BigInt(chunkIndex), false);
    return nonce;
  }

  // Encrypt chunk using AES-256-GCM
  static async encryptChunk(
    rawKey: Uint8Array,
    chunkIndex: number,
    plaintext: Uint8Array
  ): Promise<Uint8Array> {
    const cryptoKey = await this.importKey(rawKey);
    const nonce = this.generateNonce(chunkIndex);

    const ciphertextBuffer = await window.crypto.subtle.encrypt(
      {
        name: 'AES-GCM',
        iv: nonce as unknown as ArrayBufferView<ArrayBuffer>,
        tagLength: 128 // 16 bytes auth tag
      },
      cryptoKey,
      plaintext as unknown as ArrayBufferView<ArrayBuffer>
    );

    return new Uint8Array(ciphertextBuffer);
  }

  // Decrypt chunk using AES-256-GCM
  static async decryptChunk(
    rawKey: Uint8Array,
    chunkIndex: number,
    ciphertext: Uint8Array
  ): Promise<Uint8Array> {
    const cryptoKey = await this.importKey(rawKey);
    const nonce = this.generateNonce(chunkIndex);

    const plaintextBuffer = await window.crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: nonce as unknown as ArrayBufferView<ArrayBuffer>,
        tagLength: 128
      },
      cryptoKey,
      ciphertext as unknown as ArrayBufferView<ArrayBuffer>
    );

    return new Uint8Array(plaintextBuffer);
  }
}
