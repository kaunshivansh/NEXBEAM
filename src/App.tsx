import { useState, useEffect, useRef, useCallback } from 'react';
import { Send, Download, ArrowLeft, File as FileIcon, Loader2, CheckCircle2, XCircle, Wifi, QrCode, ShieldAlert, RefreshCw } from 'lucide-react';
import QRCode from 'react-qr-code';
import { usePeer } from './hooks/usePeer';
import { useFileTransfer } from './hooks/useFileTransfer';
import { useLocalDiscovery } from './hooks/useLocalDiscovery';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { generateCodePhrase, isValidCodePhrase, formatBytes } from './utils/helpers';
import { QRScanner } from './components/QRScanner';

function App() {
  const [mode, setMode] = useState<'idle' | 'send' | 'receive'>('idle');
  const [codeInput, setCodeInput] = useState('');
  const [showScanner, setShowScanner] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  
  const { 
    peerId, 
    status, 
    error, 
    connection, 
    pendingConnection, 
    approveConnection, 
    rejectConnection, 
    initializePeer, 
    connectToPeer, 
    disconnect 
  } = usePeer();
  const { sendFile, progress, isSending, isReceiving, metadata, transferResult, resetTransfer } = useFileTransfer(connection);
  const { localDevices, discoveryError } = useLocalDiscovery(peerId);
  const isNative = Capacitor.isNativePlatform();

  // Android hardware back button handling
  const backPressRef = useRef(0);
  const modeRef = useRef(mode);
  useEffect(() => { modeRef.current = mode; }, [mode]);

  useEffect(() => {
    if (!isNative) return;

    const listener = CapApp.addListener('backButton', ({ canGoBack }) => {
      const currentMode = modeRef.current;

      if (currentMode !== 'idle') {
        // Navigate back to idle from any sub-screen
        handleBack();
      } else if (canGoBack) {
        // If the webview has browser history, go back
        window.history.back();
      } else {
        // Double-tap to exit from idle
        const now = Date.now();
        if (now - backPressRef.current < 2000) {
          CapApp.exitApp();
        } else {
          backPressRef.current = now;
          // Could show a toast here, but keeping it simple
        }
      }
    });

    return () => {
      listener.then(l => l.remove());
    };
  }, [isNative]); // eslint-disable-line react-hooks/exhaustive-deps

  // If we receive an incoming connection while idle, automatically switch to receive mode
  useEffect(() => {
    if (mode === 'idle' && connection && status === 'connected') {
      setMode('receive');
    }
  }, [mode, connection, status]);

  // Handle switching to send mode
  const handleSendMode = () => {
    const code = generateCodePhrase();
    setMode('send');
    initializePeer(code);
  };

  // Handle switching to receive mode
  const handleReceiveMode = () => {
    setMode('receive');
    // If not already idle_connected, initialize
    if (status !== 'idle_connected') {
       initializePeer();
    }
  };

  const handleLocalConnect = (targetPeerId: string) => {
    setMode('send');
    connectToPeer(targetPeerId);
  };

  const handleBack = useCallback(() => {
    disconnect();
    resetTransfer();
    setMode('idle');
    setCodeInput('');
    setValidationError(null);
    initializePeer(); // Re-initialize to get back on the local network radar
  }, [disconnect, initializePeer, resetTransfer]);

  const handleConnectSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    if (!isValidCodePhrase(codeInput)) {
      setValidationError('Invalid code phrase format. Code should be adjective-noun-4digits.');
      return;
    }
    connectToPeer(codeInput);
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      sendFile(e.target.files[0]);
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md bg-slate-800 rounded-2xl shadow-xl overflow-hidden border border-slate-700">
        
        {/* Header */}
        <div className="bg-slate-900 p-6 border-b border-slate-700 flex items-center justify-between">
          {mode !== 'idle' ? (
            <button onClick={handleBack} className="p-2 hover:bg-slate-800 rounded-full transition-colors text-slate-400 hover:text-white">
              <ArrowLeft size={20} />
            </button>
          ) : <div className="w-9" />}
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-indigo-500 rounded-xl flex items-center justify-center rotate-3 shadow-lg shadow-indigo-500/20">
              <Send size={20} className="text-white -ml-1 mt-1" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-white">NEXBEAM</h1>
          </div>
          <div className="w-9" />
        </div>

        {/* Content */}
        <div className="p-6 min-h-[320px] flex flex-col">
          
          {/* Global Error Banner */}
          {error && mode !== 'idle' && (
            <div className="w-full bg-red-500/10 border border-red-500/30 text-red-400 p-4 rounded-xl mb-6 text-sm text-center animate-in fade-in slide-in-from-top-2">
              <p className="font-bold mb-1 flex items-center justify-center gap-2">
                <XCircle size={16} /> Error
              </p>
              <p className="mb-3">{error.replace('PeerJS: ', '')}</p>
              <div className="flex gap-3 justify-center">
                <button
                  onClick={handleBack}
                  className="px-4 py-2 bg-slate-700 hover:bg-slate-600 rounded-lg text-white text-xs font-medium transition-colors flex items-center gap-1.5"
                >
                  <ArrowLeft size={14} /> Go Back
                </button>
                <button
                  onClick={() => {
                    setMode('idle');
                    disconnect();
                    setCodeInput('');
                    setValidationError(null);
                    // Small delay then retry the same mode
                    setTimeout(() => {
                      handleSendMode();
                    }, 100);
                  }}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 rounded-lg text-white text-xs font-medium transition-colors flex items-center gap-1.5"
                >
                  <RefreshCw size={14} /> Retry
                </button>
              </div>
            </div>
          )}

          {/* Fallback for disconnected/error after connection attempt */}
          {!error && (status === 'disconnected' || status === 'error') && mode !== 'idle' && (
            <div className="flex flex-col items-center justify-center gap-4 text-center h-full m-auto animate-in fade-in">
              <XCircle size={48} className="text-slate-500 mb-2" />
              <p className="text-slate-300">Connection lost or disconnected.</p>
              <button onClick={handleBack} className="mt-4 px-6 py-2 bg-slate-700 hover:bg-slate-600 rounded-lg text-white font-medium transition-colors">
                Return to Menu
              </button>
            </div>
          )}

          {/* IDLE MODE */}
          {mode === 'idle' && (
            <div className="flex flex-col gap-6 m-auto w-full">
              <div className="flex flex-col gap-3">
                <p className="text-slate-400 text-center mb-1">Secure, fast, P2P file transfers.</p>
                <button 
                  onClick={handleSendMode}
                  className="w-full group relative flex items-center justify-center gap-3 bg-indigo-500 hover:bg-indigo-600 text-white p-4 rounded-xl font-medium transition-all hover:scale-[1.02] active:scale-[0.98]"
                >
                  <Send size={20} className="transition-transform group-hover:translate-x-1" />
                  Send File
                </button>
                <button 
                  onClick={handleReceiveMode}
                  className="w-full group flex items-center justify-center gap-3 bg-slate-700 hover:bg-slate-600 text-white p-4 rounded-xl font-medium transition-all hover:scale-[1.02] active:scale-[0.98]"
                >
                  <Download size={20} className="transition-transform group-hover:translate-y-1" />
                  Receive File
                </button>
              </div>

              {/* Local Discovery UI */}
              {isNative && (
                <div className="mt-4 border-t border-slate-700 pt-6 animate-in fade-in slide-in-from-bottom-2">
                  <div className="flex items-center justify-center gap-2 text-indigo-400 mb-4">
                    <Wifi size={18} className="animate-pulse" />
                    <p className="text-sm font-semibold uppercase tracking-wider">Nearby Devices</p>
                  </div>
                  <div className="flex flex-col gap-2">
                    {localDevices.map(device => (
                      <button 
                        key={device.peerId}
                        onClick={() => handleLocalConnect(device.peerId)}
                        className="flex items-center justify-between w-full bg-slate-800/50 hover:bg-slate-700 border border-slate-700 hover:border-indigo-500/50 p-4 rounded-xl transition-all group"
                      >
                        <span className="text-slate-200 font-medium">{device.name}</span>
                        <Send size={16} className="text-slate-500 group-hover:text-indigo-400 transition-colors" />
                      </button>
                    ))}
                    {localDevices.length === 0 && !discoveryError && (
                      <p className="text-center text-slate-500 text-sm py-2">Searching your Wi-Fi...</p>
                    )}
                    {discoveryError && (
                      <p className="text-center text-red-400 text-xs py-2 bg-red-500/10 rounded-lg">{discoveryError}</p>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* SEND MODE */}
          {mode === 'send' && status !== 'disconnected' && status !== 'error' && !error && (
            <div className="flex flex-col h-full items-center justify-center text-center m-auto w-full">
              {status === 'connecting' && (
                <div className="flex flex-col items-center gap-4 text-slate-400 animate-in fade-in zoom-in duration-300">
                  <Loader2 size={32} className="animate-spin text-indigo-500" />
                  <p>Generating secure channel...</p>
                </div>
              )}
              
              {status === 'idle_connected' && !connection && (
                <div className="flex flex-col items-center gap-6 w-full animate-in fade-in zoom-in duration-300">
                  <div className="w-full">
                    <p className="text-sm font-medium text-slate-400 uppercase tracking-wider mb-2">Your Transfer Code</p>
                    <div className="bg-slate-900 border border-slate-700 px-4 py-4 rounded-xl select-all mb-6">
                      <span className="text-2xl sm:text-3xl font-mono font-bold text-white tracking-widest">{peerId}</span>
                    </div>
                    
                    {peerId && (
                      <div className="flex justify-center p-4 bg-white rounded-xl shadow-lg border-4 border-slate-900 w-fit mx-auto">
                        <QRCode value={btoa(peerId)} size={160} level="M" />
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-3 text-slate-400 bg-slate-900/50 px-4 py-3 rounded-lg border border-slate-700/50 mt-2">
                    <Loader2 size={16} className="animate-spin" />
                    <p className="text-sm">Waiting for receiver to connect...</p>
                  </div>
                </div>
              )}

              {status === 'waiting_approval' && pendingConnection && (
                <div className="flex flex-col items-center gap-6 w-full animate-in fade-in zoom-in duration-300 bg-slate-900/40 p-6 rounded-2xl border border-amber-500/30">
                  <div className="w-16 h-16 bg-amber-500/10 text-amber-500 rounded-full flex items-center justify-center mb-2">
                    <ShieldAlert size={32} />
                  </div>
                  <h3 className="text-xl font-bold text-white">Connection Request</h3>
                  <p className="text-slate-300 text-sm">
                    An incoming client wants to connect to download files. Do you want to approve this connection?
                  </p>
                  <div className="flex gap-4 w-full mt-2">
                    <button
                      onClick={rejectConnection}
                      className="flex-1 bg-red-600 hover:bg-red-700 text-white font-medium py-3 rounded-xl transition-all"
                    >
                      Reject
                    </button>
                    <button
                      onClick={approveConnection}
                      className="flex-1 bg-green-600 hover:bg-green-700 text-white font-medium py-3 rounded-xl transition-all"
                    >
                      Approve
                    </button>
                  </div>
                </div>
              )}

              {connection && status === 'connected' && !isSending && !transferResult && (
                <div className="flex flex-col items-center gap-6 w-full animate-in fade-in slide-in-from-bottom-4 duration-300">
                  <div className="w-16 h-16 bg-green-500/10 text-green-500 rounded-full flex items-center justify-center mb-2">
                    <CheckCircle2 size={32} />
                  </div>
                  <h3 className="text-xl font-bold text-white">Receiver Connected</h3>
                  <p className="text-slate-400 text-sm">Select a file to begin transfer directly to the receiver.</p>
                  
                  <label className="w-full cursor-pointer group flex items-center justify-center gap-3 bg-indigo-500 hover:bg-indigo-600 text-white p-4 rounded-xl font-medium transition-all hover:scale-[1.02] active:scale-[0.98]">
                    <FileIcon size={20} />
                    Select File to Send
                    <input type="file" className="hidden" onChange={handleFileSelect} />
                  </label>
                </div>
              )}

              {isSending && progress && (
                <div className="w-full flex flex-col gap-6 animate-in fade-in duration-300">
                  <div className="text-left">
                    <h3 className="font-semibold text-white truncate mb-1">Sending File...</h3>
                    <p className="text-sm text-slate-400 font-mono">
                      {formatBytes(progress.bytesTransferred)} / {formatBytes(progress.totalBytes)}
                    </p>
                  </div>
                  
                  <div className="w-full h-3 bg-slate-900 rounded-full overflow-hidden border border-slate-700">
                    <div 
                      className="h-full bg-indigo-500 transition-all duration-300 ease-out relative"
                      style={{ width: `${progress.progress}%` }}
                    >
                      <div className="absolute inset-0 bg-white/20 animate-pulse" />
                    </div>
                  </div>

                  <div className="flex justify-between items-center text-sm font-mono text-slate-400 bg-slate-900 p-3 rounded-lg border border-slate-700">
                    <span>{progress.progress}%</span>
                    <span>{formatBytes(progress.speed)}/s</span>
                  </div>
                </div>
              )}

              {/* Send Complete */}
              {transferResult && !isSending && (
                <div className="flex flex-col items-center gap-6 w-full animate-in fade-in zoom-in duration-300">
                  <div className={`w-16 h-16 rounded-full flex items-center justify-center mb-2 ${
                    transferResult.status === 'success' ? 'bg-green-500/10 text-green-500' : 'bg-red-500/10 text-red-500'
                  }`}>
                    {transferResult.status === 'success' ? <CheckCircle2 size={32} /> : <XCircle size={32} />}
                  </div>
                  <h3 className="text-xl font-bold text-white">
                    {transferResult.status === 'success' ? 'Transfer Complete!' : 'Transfer Failed'}
                  </h3>
                  {transferResult.fileName && (
                    <p className="text-slate-400 text-sm font-mono truncate max-w-full">{transferResult.fileName}</p>
                  )}
                  <p className="text-slate-400 text-sm">{transferResult.message}</p>
                  <div className="flex gap-3 w-full">
                    <button
                      type="button"
                      onClick={handleBack}
                      className="flex-1 bg-slate-700 hover:bg-slate-600 active:bg-slate-500 text-white p-3 rounded-xl font-medium transition-colors relative z-10"
                    >
                      Done
                    </button>
                    {connection && transferResult.status === 'success' && (
                      <button
                        type="button"
                        onClick={() => {
                          const input = document.createElement('input');
                          input.type = 'file';
                          input.onchange = (e) => {
                            const target = e.target as HTMLInputElement;
                            if (target.files && target.files.length > 0) {
                              resetTransfer();
                              sendFile(target.files[0]);
                            }
                          };
                          input.click();
                        }}
                        className="flex-1 flex items-center justify-center gap-2 bg-indigo-500 hover:bg-indigo-600 active:bg-indigo-400 text-white p-3 rounded-xl font-medium transition-colors"
                      >
                        <Send size={16} />
                        Send Another
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* RECEIVE MODE */}
          {mode === 'receive' && status !== 'disconnected' && status !== 'error' && !error && (
            <div className="flex flex-col h-full items-center justify-center w-full m-auto">
              {!connection && status !== 'connecting' && (
                <div className="w-full flex flex-col gap-6 animate-in fade-in duration-300">
                  <form 
                    onSubmit={handleConnectSubmit}
                    className="flex flex-col gap-6"
                  >
                    <div className="flex flex-col gap-2">
                      <label className="text-sm font-medium text-slate-400 uppercase tracking-wider text-center">Enter Transfer Code</label>
                      <div className="flex gap-2">
                        <input 
                          type="text" 
                          value={codeInput}
                          onChange={(e) => {
                            setCodeInput(e.target.value);
                            setValidationError(null);
                          }}
                          placeholder="e.g. purple-elephant-3200"
                          className="w-full bg-slate-900 border border-slate-700 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 rounded-xl px-4 py-4 text-center font-mono text-lg text-white placeholder:text-slate-600 transition-all outline-none"
                          autoFocus
                        />
                        <button
                          type="button"
                          onClick={() => setShowScanner(true)}
                          className="bg-slate-700 hover:bg-slate-600 text-white p-4 rounded-xl transition-all"
                          title="Scan QR Code"
                        >
                          <QrCode size={24} />
                        </button>
                      </div>
                      {validationError && (
                        <p className="text-red-400 text-xs text-center mt-1 bg-red-500/10 py-2 rounded-lg border border-red-500/20">
                          {validationError}
                        </p>
                      )}
                    </div>
                    <button 
                      type="submit"
                      disabled={!codeInput.trim()}
                      className="w-full group flex items-center justify-center gap-3 bg-indigo-500 hover:bg-indigo-600 disabled:opacity-50 disabled:cursor-not-allowed text-white p-4 rounded-xl font-medium transition-all active:scale-[0.98]"
                    >
                      <Download size={20} />
                      Connect & Receive
                    </button>
                  </form>
                  
                  {showScanner && (
                    <QRScanner 
                      onClose={() => setShowScanner(false)}
                      onScan={(code) => {
                        setShowScanner(false);
                        let targetCode = code;
                        try {
                          // Try decoding the base64 value
                          targetCode = atob(code);
                        } catch (e) {
                          // Fallback to literal code if scanning old codes or plain text
                        }
                        setCodeInput(targetCode);
                        connectToPeer(targetCode);
                      }}
                    />
                  )}
                </div>
              )}

              {status === 'connecting' && (
                 <div className="flex flex-col items-center gap-4 text-slate-400 animate-in fade-in zoom-in duration-300">
                   <Loader2 size={32} className="animate-spin text-indigo-500" />
                   <p>Connecting to sender...</p>
                 </div>
              )}

              {connection && status === 'connected' && !isReceiving && !transferResult && (
                 <div className="flex flex-col items-center gap-6 text-center animate-in fade-in zoom-in duration-300">
                   <div className="w-16 h-16 bg-green-500/10 text-green-500 rounded-full flex items-center justify-center mb-2">
                     <CheckCircle2 size={32} />
                   </div>
                   <h3 className="text-xl font-bold text-white">Connected!</h3>
                   <p className="text-slate-400">Waiting for sender to select a file...</p>
                 </div>
              )}

              {isReceiving && progress && metadata && (
                <div className="w-full flex flex-col gap-6 animate-in fade-in duration-300">
                  <div className="text-left">
                    <h3 className="font-semibold text-white truncate mb-1">Receiving: {metadata.name}</h3>
                    <p className="text-sm text-slate-400 font-mono">
                      {formatBytes(progress.bytesTransferred)} / {formatBytes(progress.totalBytes)}
                    </p>
                  </div>
                  
                  <div className="w-full h-3 bg-slate-900 rounded-full overflow-hidden border border-slate-700">
                    <div 
                      className="h-full bg-green-500 transition-all duration-300 ease-out relative"
                      style={{ width: `${progress.progress}%` }}
                    >
                      <div className="absolute inset-0 bg-white/20 animate-pulse" />
                    </div>
                  </div>

                  <div className="flex justify-between items-center text-sm font-mono text-slate-400 bg-slate-900 p-3 rounded-lg border border-slate-700">
                    <span>{progress.progress}%</span>
                    <span>{formatBytes(progress.speed)}/s</span>
                  </div>
                </div>
              )}

              {/* Receive Complete */}
              {transferResult && !isReceiving && (
                <div className="flex flex-col items-center gap-6 w-full text-center animate-in fade-in zoom-in duration-300">
                  <div className={`w-16 h-16 rounded-full flex items-center justify-center mb-2 ${
                    transferResult.status === 'success' ? 'bg-green-500/10 text-green-500' : 'bg-red-500/10 text-red-500'
                  }`}>
                    {transferResult.status === 'success' ? <CheckCircle2 size={32} /> : <XCircle size={32} />}
                  </div>
                  <h3 className="text-xl font-bold text-white">
                    {transferResult.status === 'success' ? 'File Received!' : 'Receive Failed'}
                  </h3>
                  {transferResult.fileName && (
                    <p className="text-slate-400 text-sm font-mono truncate max-w-full">{transferResult.fileName}</p>
                  )}
                  <p className="text-slate-400 text-sm">{transferResult.message}</p>
                  <button
                    onClick={handleBack}
                    className="w-full bg-slate-700 hover:bg-slate-600 text-white p-3 rounded-xl font-medium transition-all"
                  >
                    Done
                  </button>
                </div>
              )}
            </div>
          )}

        </div>
      </div>
      
      {/* Footer branding/info */}
      <div className="mt-8 text-center text-slate-500 text-sm">
        <p>End-to-End Encrypted WebRTC Transfer</p>
      </div>
    </div>
  );
}

export default App;
