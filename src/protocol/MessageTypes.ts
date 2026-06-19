import type { SackPayload } from './TransferProtocol';

export type HandshakeMsgInit = {
  type: 'handshake_init';
  x25519PubKey: string; // Hex encoded
  mlkemPubKey: string;   // Hex encoded
  mldsaPubKey: string;   // Hex encoded
};

export type HandshakeMsgResponse = {
  type: 'handshake_response';
  x25519PubKey: string; // Hex encoded
  mlkemPubKey: string;   // Hex encoded
  mldsaPubKey: string;   // Hex encoded
};

export type HandshakeMsgEncap = {
  type: 'handshake_encap';
  ciphertext: string; // Hex encoded
};

export type HandshakeMsgVerify = {
  type: 'handshake_verify';
  signature: string; // Hex encoded (ML-DSA-65 signature over transcript hash)
};

export type FileMetadataPayload = {
  type: 'metadata';
  sessionId: string;
  name: string;
  size: number;
  fileType: string;
  chunkSize: number;
  merkleRoot: string; // Hex encoded SHA3-256 Merkle root
  merkleLeaves?: string[]; // Array of hex-encoded leaves
};

export type AckPayload = {
  type: 'ack';
  sessionId: string;
  ackBitmap: string; // Hex encoded or base64 representation of bitmask
  receivedCount: number;
};

export type CompletePayload = {
  type: 'complete';
  sessionId: string;
};

export type ErrorPayload = {
  type: 'error';
  message: string;
};

export type ConnectionApprovedPayload = {
  type: 'connection_approved';
};

export type PingPayload = {
  type: 'ping';
};

export type ControlMessage =
  | HandshakeMsgInit
  | HandshakeMsgResponse
  | HandshakeMsgEncap
  | HandshakeMsgVerify
  | FileMetadataPayload
  | AckPayload
  | SackPayload
  | CompletePayload
  | ErrorPayload
  | ConnectionApprovedPayload
  | PingPayload;
