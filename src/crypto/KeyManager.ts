import { x25519 } from '@noble/curves/ed25519.js';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha3_256 } from '@noble/hashes/sha3.js';
import { bytesToHex, hexToBytes } from './Integrity';

export interface KeyPairHex {
  publicKey: string;
  privateKey: string;
}

export class KeyManager {
  // 1. Generate X25519 Keypair
  static generateX25519(): KeyPairHex {
    const privateKey = x25519.utils.randomSecretKey();
    const publicKey = x25519.getPublicKey(privateKey);
    return {
      publicKey: bytesToHex(publicKey),
      privateKey: bytesToHex(privateKey)
    };
  }

  // 2. Generate ML-KEM-768 Keypair
  static generateMLKEM(): KeyPairHex {
    const keys = ml_kem768.keygen();
    return {
      publicKey: bytesToHex(keys.publicKey),
      privateKey: bytesToHex(keys.secretKey)
    };
  }

  // 3. Generate ML-DSA-65 Keypair
  static generateMLDSA(): KeyPairHex {
    const keys = ml_dsa65.keygen();
    return {
      publicKey: bytesToHex(keys.publicKey),
      privateKey: bytesToHex(keys.secretKey)
    };
  }

  static deriveFromSecrets(
    ecdhSecret: Uint8Array,
    kemSecret: Uint8Array,
    transcript: Uint8Array
  ): { senderKey: Uint8Array; receiverKey: Uint8Array; sas: string } {
    // Combine both secrets: ECDH (32 bytes) + KEM (32 bytes) = 64 bytes
    const combinedSecret = new Uint8Array(ecdhSecret.length + kemSecret.length);
    combinedSecret.set(ecdhSecret);
    combinedSecret.set(kemSecret, ecdhSecret.length);

    // Salt is derived from the SHA3-256 hash of the handshake transcript
    const salt = sha3_256(transcript);

    // Derive independent keys for transmission directions to prevent replay reflection attacks
    const senderKey = hkdf(sha3_256, combinedSecret, salt, new TextEncoder().encode('nexbeam-sender-key'), 32);
    const receiverKey = hkdf(sha3_256, combinedSecret, salt, new TextEncoder().encode('nexbeam-receiver-key'), 32);

    // Derive Short Authentication String (SAS)
    const sasBytes = hkdf(sha3_256, combinedSecret, salt, new TextEncoder().encode('nexbeam-sas'), 32);
    const view = new DataView(sasBytes.buffer, sasBytes.byteOffset, sasBytes.byteLength);
    const sasNum = view.getUint32(0, false) % 1000000;
    const sas = String(sasNum).padStart(6, '0');

    return { senderKey, receiverKey, sas };
  }

  // 5. Digital Signatures: sign & verify handshake transcript using ML-DSA-65
  static signTranscript(transcript: Uint8Array, mldsaSecretKeyHex: string): Uint8Array {
    return ml_dsa65.sign(transcript, hexToBytes(mldsaSecretKeyHex));
  }

  static verifyTranscript(transcript: Uint8Array, signature: Uint8Array, mldsaPublicKeyHex: string): boolean {
    return ml_dsa65.verify(signature, transcript, hexToBytes(mldsaPublicKeyHex));
  }
}
