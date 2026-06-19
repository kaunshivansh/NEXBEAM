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
  fileHash: string; // Hex encoded SHA3-256 of the entire file
};

export type CompletePayload = {
  type: 'complete';
  sessionId: string;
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
  | SackPayload
  | CompletePayload
  | ConnectionApprovedPayload
  | PingPayload;
