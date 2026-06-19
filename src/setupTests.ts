import '@testing-library/jest-dom';
import { vi } from 'vitest';

// Mock localStorage globally to prevent Node 20+ experimental warnings and conflicts
const store: Record<string, string> = {};
const baseMock = {
  getItem: (key: string) => store[key] || null,
  setItem: (key: string, value: string) => { store[key] = String(value); },
  removeItem: (key: string) => { delete store[key]; },
  clear: () => {
    Object.keys(store).forEach(key => delete store[key]);
  },
  key: (index: number) => Object.keys(store)[index] || null,
  get length() {
    return Object.keys(store).length;
  }
};

const mockLocalStorage = new Proxy(baseMock, {
  get(target, prop, receiver) {
    if (prop in target) {
      return Reflect.get(target, prop, receiver);
    }
    if (typeof prop === 'string') {
      return store[prop] || null;
    }
    return undefined;
  },
  set(target, prop, value, receiver) {
    if (typeof prop === 'string') {
      store[prop] = String(value);
      return true;
    }
    return Reflect.set(target, prop, value, receiver);
  },
  deleteProperty(target, prop) {
    if (typeof prop === 'string') {
      delete store[prop];
      return true;
    }
    return Reflect.deleteProperty(target, prop);
  },
  ownKeys() {
    return Object.keys(store);
  },
  getOwnPropertyDescriptor(_target, prop) {
    if (typeof prop === 'string' && prop in store) {
      return {
        enumerable: true,
        configurable: true,
        value: store[prop]
      };
    }
    return undefined;
  }
});

Object.defineProperty(globalThis, 'localStorage', {
  value: mockLocalStorage,
  writable: true,
});
if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'localStorage', {
    value: mockLocalStorage,
    writable: true,
  });
}


// Mock Capacitor Core
vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: vi.fn(() => false),
    getPlatform: vi.fn(() => 'web')
  }
}));

// Mock Capacitor App
vi.mock('@capacitor/app', () => ({
  App: {
    addListener: vi.fn(() => Promise.resolve({ remove: vi.fn() })),
    exitApp: vi.fn()
  }
}));

// Mock Capacitor Filesystem
vi.mock('@capacitor/filesystem', () => ({
  Filesystem: {
    writeFile: vi.fn(() => Promise.resolve({ uri: 'file://test' })),
    appendFile: vi.fn(() => Promise.resolve()),
    deleteFile: vi.fn(() => Promise.resolve()),
    getUri: vi.fn(() => Promise.resolve({ uri: 'file://test' }))
  },
  Directory: {
    Documents: 'DOCUMENTS'
  }
}));

// Mock Capacitor Android Foreground Service
vi.mock('@capawesome-team/capacitor-android-foreground-service', () => ({
  ForegroundService: {
    startForegroundService: vi.fn(() => Promise.resolve()),
    stopForegroundService: vi.fn(() => Promise.resolve()),
    updateForegroundService: vi.fn(() => Promise.resolve())
  }
}));

// Mock ZeroConf
vi.mock('capacitor-zeroconf', () => ({
  ZeroConf: {
    watch: vi.fn(() => Promise.resolve()),
    unwatch: vi.fn(() => Promise.resolve()),
    register: vi.fn(() => Promise.resolve()),
    stop: vi.fn(() => Promise.resolve()),
    addListener: vi.fn(() => Promise.resolve({ remove: vi.fn() }))
  }
}));

// Mock PeerJS
vi.mock('peerjs', () => {
  return {
    default: vi.fn().mockImplementation(() => ({
      on: vi.fn(),
      connect: vi.fn(),
      destroy: vi.fn(),
      reconnect: vi.fn(),
      disconnect: vi.fn(),
      disconnected: false,
      destroyed: false
    }))
  };
});

// Mock html5-qrcode
vi.mock('html5-qrcode', () => ({
  Html5Qrcode: vi.fn().mockImplementation(() => ({
    start: vi.fn(() => Promise.resolve()),
    stop: vi.fn(() => Promise.resolve()),
    isScanning: false
  }))
}));
