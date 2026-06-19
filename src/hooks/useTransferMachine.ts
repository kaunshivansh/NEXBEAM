import { createMachine } from 'xstate';

export type TransferState = 
  | 'idle' 
  | 'discovering' 
  | 'pairing' 
  | 'connecting' 
  | 'connected' 
  | 'sending' 
  | 'receiving' 
  | 'completed' 
  | 'failed' 
  | 'disconnected';

export const transferMachine = createMachine({
  id: 'transfer',
  initial: 'idle',
  states: {
    idle: {
      on: {
        START_SEND: 'pairing',
        START_RECEIVE: 'pairing',
        START_DISCOVER: 'discovering',
        CONNECTION_ESTABLISHED: 'connected',
      }
    },
    discovering: {
      on: {
        DEVICE_SELECTED: 'connecting',
        CANCEL: 'idle'
      }
    },
    pairing: {
      on: {
        CONNECT: 'connecting',
        CONNECTION_ESTABLISHED: 'connected',
        CANCEL: 'idle'
      }
    },
    connecting: {
      on: {
        CONNECTION_ESTABLISHED: 'connected',
        CONNECTION_FAILED: 'failed',
        CANCEL: 'idle'
      }
    },
    connected: {
      on: {
        START_SENDING: 'sending',
        START_RECEIVING: 'receiving',
        DISCONNECT: 'disconnected'
      }
    },
    sending: {
      on: {
        TRANSFER_COMPLETE: 'completed',
        TRANSFER_ERROR: 'failed',
        DISCONNECT: 'disconnected'
      }
    },
    receiving: {
      on: {
        TRANSFER_COMPLETE: 'completed',
        TRANSFER_ERROR: 'failed',
        DISCONNECT: 'disconnected'
      }
    },
    completed: {
      on: {
        DONE: 'idle',
        SEND_ANOTHER: 'connected'
      }
    },
    failed: {
      on: {
        RETRY: 'idle',
        CANCEL: 'idle'
      }
    },
    disconnected: {
      on: {
        RETURN: 'idle'
      }
    }
  }
});
