import { Download, QrCode, CheckCircle2, XCircle } from 'lucide-react';
import { QRScanner } from '../components/QRScanner';
import { ConnectionStatus } from '../components/ConnectionStatus';
import { TransferProgress } from '../components/TransferProgress';
import type { PeerStatus } from '../hooks/usePeer';
import type { TransferMetadata, TransferResult, TransferProgress as ProgressType } from '../hooks/useTransferEngine';
import type { DataConnection } from 'peerjs';

interface ReceiveScreenProps {
  codeInput: string;
  setCodeInput: (val: string) => void;
  showScanner: boolean;
  setShowScanner: (val: boolean) => void;
  validationError: string | null;
  setValidationError: (val: string | null) => void;
  status: PeerStatus;
  connection: DataConnection | null;
  connectToPeer: (code: string) => void;
  transfer: {
    progress: ProgressType | null;
    isReceiving: boolean;
    metadata: TransferMetadata | null;
    transferResult: TransferResult | null;
    sasCode?: string | null;
  };
  onBack: () => void;
}

export function ReceiveScreen({
  codeInput,
  setCodeInput,
  showScanner,
  setShowScanner,
  validationError,
  setValidationError,
  status,
  connection,
  connectToPeer,
  transfer,
  onBack
}: ReceiveScreenProps) {
  const { progress, isReceiving, metadata, transferResult } = transfer;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!codeInput.trim()) return;
    connectToPeer(codeInput);
  };

  const handleQRScan = (code: string) => {
    setShowScanner(false);
    let targetCode = code;
    try {
      targetCode = atob(code);
    } catch {
      // If code was not base64 encoded, fallback to literal scan text
    }
    setCodeInput(targetCode);
    connectToPeer(targetCode);
  };

  const handleQRClose = () => {
    setShowScanner(false);
  };

  // 1. Loading/connecting status
  if (status === 'connecting') {
    return <ConnectionStatus status={status} isSender={false} />;
  }

  // 2. Receiving progress active
  if (isReceiving && progress && metadata) {
    return <TransferProgress isSending={false} progress={progress} fileName={metadata.name} />;
  }

  // 3. Connection success, waiting for file
  if (connection && status === 'connected' && !isReceiving && !transferResult) {
    return <ConnectionStatus status={status} isSender={false} sasCode={transfer.sasCode} />;
  }

  // 4. Transfer completed
  if (transferResult && !isReceiving) {
    const isSuccess = transferResult.status === 'success';
    return (
      <div className="flex flex-col items-center gap-6 w-full text-center animate-in fade-in zoom-in duration-300">
        <div 
          className={`w-16 h-16 rounded-full flex items-center justify-center mb-2 ${
            isSuccess ? 'bg-green-500/10 text-green-500' : 'bg-red-500/10 text-red-500'
          }`}
          aria-hidden="true"
        >
          {isSuccess ? <CheckCircle2 size={32} /> : <XCircle size={32} />}
        </div>
        <h3 className="text-xl font-bold text-white">
          {isSuccess ? 'File Received!' : 'Receive Failed'}
        </h3>
        {transferResult.fileName && (
          <p className="text-slate-400 text-sm font-mono truncate max-w-full" aria-label={`File name: ${transferResult.fileName}`}>
            {transferResult.fileName}
          </p>
        )}
        <p className="text-slate-400 text-sm" role="status">{transferResult.message}</p>
        <button
          onClick={onBack}
          className="w-full bg-slate-700 hover:bg-slate-600 text-white p-3 rounded-xl font-medium transition-all focus:outline-none focus:ring-2 focus:ring-slate-500"
        >
          Done
        </button>
      </div>
    );
  }

  // 5. Code input screen (pairing menu)
  return (
    <div className="w-full flex flex-col gap-6 animate-in fade-in duration-300">
      <form onSubmit={handleSubmit} className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <label className="text-sm font-semibold text-slate-400 uppercase tracking-wider text-center" id="input-code-label">
            Enter Transfer Code
          </label>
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
              aria-describedby="input-code-label"
              autoFocus
            />
            <button
              type="button"
              onClick={() => setShowScanner(true)}
              className="bg-slate-700 hover:bg-slate-600 text-white p-4 rounded-xl transition-all focus:outline-none focus:ring-2 focus:ring-slate-500"
              title="Scan QR Code"
              aria-label="Scan pairing QR Code using camera"
            >
              <QrCode size={24} aria-hidden="true" />
            </button>
          </div>
          {validationError && (
            <p className="text-red-400 text-xs text-center mt-1 bg-red-500/10 py-2 rounded-lg border border-red-500/20" role="alert">
              {validationError}
            </p>
          )}
        </div>
        <button 
          type="submit"
          disabled={!codeInput.trim()}
          className="w-full group flex items-center justify-center gap-3 bg-indigo-500 hover:bg-indigo-600 disabled:opacity-50 disabled:cursor-not-allowed text-white p-4 rounded-xl font-medium transition-all active:scale-[0.98] focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          <Download size={20} aria-hidden="true" />
          <span>Connect & Receive</span>
        </button>
      </form>
      
      {showScanner && (
        <QRScanner 
          onClose={handleQRClose}
          onScan={handleQRScan}
        />
      )}
    </div>
  );
}
