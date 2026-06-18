import '@testing-library/jest-dom';
import { vi } from 'vitest';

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
