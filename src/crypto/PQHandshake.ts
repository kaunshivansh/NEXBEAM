import { x25519 } from '@noble/curves/ed25519.js';
import { KeyManager, type KeyPairHex } from './KeyManager';
import { hexToBytes, bytesToHex } from './Integrity';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import type { ControlMessage } from '../protocol/MessageTypes';

export interface HandshakeResult {
  senderKey: Uint8Array;
  receiverKey: Uint8Array;
  peerMLDSAPub: string;
  sas: string;
}

export class PQHandshake {
  private isInitiator: boolean;
  private sendControl: (msg: ControlMessage) => void;

  // Local keys
  private x25519Keys!: KeyPairHex;
  private mlkemKeys!: KeyPairHex;
  private mldsaKeys!: KeyPairHex;

  // Peer keys
  private peerX25519Pub: string = '';
  private peerMLKEMPub: string = '';
  private peerMLDSAPub: string = '';

  // Secrets
  private ecdhSecret: Uint8Array | null = null;
  private kemSecret: Uint8Array | null = null;

  // Transcript parts
  private encapCiphertext: string = '';

  private onComplete: (result: HandshakeResult) => void;
  private onError: (err: Error) => void;

  constructor(
    isInitiator: boolean,
    sendControl: (msg: ControlMessage) => void,
    onComplete: (result: HandshakeResult) => void,
    onError: (err: Error) => void
  ) {
    this.isInitiator = isInitiator;
    this.sendControl = sendControl;
    this.onComplete = onComplete;
    this.onError = onError;
    this.generateLocalKeys();
  }

  private generateLocalKeys() {
    this.x25519Keys = KeyManager.generateX25519();
    this.mlkemKeys = KeyManager.generateMLKEM();
    this.mldsaKeys = KeyManager.generateMLDSA();
  }

  // Start the handshake if initiator
  start() {
    if (!this.isInitiator) return;

    const initMsg: ControlMessage = {
      type: 'handshake_init',
      x25519PubKey: this.x25519Keys.publicKey,
      mlkemPubKey: this.mlkemKeys.publicKey,
      mldsaPubKey: this.mldsaKeys.publicKey
    };
    
    this.sendControl(initMsg);
  }

  // Handle incoming control messages during handshake
  async handleMessage(msg: ControlMessage): Promise<void> {
    try {
      if (msg.type === 'handshake_init' && !this.isInitiator) {
        this.peerX25519Pub = msg.x25519PubKey;
        this.peerMLKEMPub = msg.mlkemPubKey;
        this.peerMLDSAPub = msg.mldsaPubKey;

        // Reply with handshake_response
        const resMsg: ControlMessage = {
          type: 'handshake_response',
          x25519PubKey: this.x25519Keys.publicKey,
          mlkemPubKey: this.mlkemKeys.publicKey,
          mldsaPubKey: this.mldsaKeys.publicKey
        };
        this.sendControl(resMsg);
      }

      else if (msg.type === 'handshake_response' && this.isInitiator) {
        this.peerX25519Pub = msg.x25519PubKey;
        this.peerMLKEMPub = msg.mlkemPubKey;
        this.peerMLDSAPub = msg.mldsaPubKey;

        // ECDH Secret calculation
        this.ecdhSecret = x25519.getSharedSecret(
          hexToBytes(this.x25519Keys.privateKey),
          hexToBytes(this.peerX25519Pub)
        );

        // ML-KEM Encapsulate
        const { cipherText, sharedSecret } = ml_kem768.encapsulate(
          hexToBytes(this.peerMLKEMPub)
        );
        this.kemSecret = sharedSecret;
        this.encapCiphertext = bytesToHex(cipherText);

        // Send KEM Ciphertext
        this.sendControl({
          type: 'handshake_encap',
          ciphertext: this.encapCiphertext
        });
      }

      else if (msg.type === 'handshake_encap' && !this.isInitiator) {
        this.encapCiphertext = msg.ciphertext;
        
        // ECDH Secret calculation for receiver
        this.ecdhSecret = x25519.getSharedSecret(
          hexToBytes(this.x25519Keys.privateKey),
          hexToBytes(this.peerX25519Pub)
        );

        // ML-KEM Decapsulate
        this.kemSecret = ml_kem768.decapsulate(
          hexToBytes(this.encapCiphertext),
          hexToBytes(this.mlkemKeys.privateKey)
        );

        // Send verification signature
        const transcript = this.buildTranscriptBytes();
        const sig = KeyManager.signTranscript(transcript, this.mldsaKeys.privateKey);
        
        this.sendControl({
          type: 'handshake_verify',
          signature: bytesToHex(sig)
        });
      }

      else if (msg.type === 'handshake_verify') {
        const transcript = this.buildTranscriptBytes();
        const sigBytes = hexToBytes(msg.signature);

        const isValid = KeyManager.verifyTranscript(
          transcript,
          sigBytes,
          this.peerMLDSAPub
        );

        if (!isValid) {
          throw new Error('Handshake signature validation failed. Potential MITM attack!');
        }

        if (this.isInitiator) {
          // Initiator sends its signature back
          const mySig = KeyManager.signTranscript(transcript, this.mldsaKeys.privateKey);
          this.sendControl({
            type: 'handshake_verify',
            signature: bytesToHex(mySig)
          });
        }

        // Both derive symmetric keys
        if (this.ecdhSecret && this.kemSecret) {
          const keys = KeyManager.deriveFromSecrets(
            this.ecdhSecret,
            this.kemSecret,
            transcript
          );
          
          // Complete handshake
          this.onComplete({
            senderKey: this.isInitiator ? keys.senderKey : keys.receiverKey,
            receiverKey: this.isInitiator ? keys.receiverKey : keys.senderKey,
            peerMLDSAPub: this.peerMLDSAPub,
            sas: keys.sas
          });
        }
      }
    } catch (err: unknown) {
      this.onError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  private buildTranscriptBytes(): Uint8Array {
    const encoder = new TextEncoder();

    const initX25519 = this.isInitiator ? this.x25519Keys.publicKey : this.peerX25519Pub;
    const initMLKEM = this.isInitiator ? this.mlkemKeys.publicKey : this.peerMLKEMPub;
    const initMLDSA = this.isInitiator ? this.mldsaKeys.publicKey : this.peerMLDSAPub;

    const accX25519 = this.isInitiator ? this.peerX25519Pub : this.x25519Keys.publicKey;
    const accMLKEM = this.isInitiator ? this.peerMLKEMPub : this.mlkemKeys.publicKey;
    const accMLDSA = this.isInitiator ? this.peerMLDSAPub : this.mldsaKeys.publicKey;

    const parts = [
      initX25519,
      initMLKEM,
      initMLDSA,
      accX25519,
      accMLKEM,
      accMLDSA,
      this.encapCiphertext
    ].join('|');
    return encoder.encode(parts);
  }
}
