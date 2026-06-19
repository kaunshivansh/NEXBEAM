import QRCode from 'react-qr-code';
import { Loader2, CheckCircle2, XCircle, Send, File as FileIcon } from 'lucide-react';
import { ConnectionStatus } from '../components/ConnectionStatus';
import { TransferProgress } from '../components/TransferProgress';
import type { PeerStatus } from '../hooks/usePeer';
import type { TransferMetadata, TransferResult, TransferProgress as ProgressType } from '../hooks/useTransferEngine';
import type { DataConnection } from 'peerjs';

interface SendScreenProps {
  peerId: string | null;
  status: PeerStatus;
  connection: DataConnection | null;
  approveConnection: () => void;
  rejectConnection: () => void;
  transfer: {
    sendFile: (file: File) => void;
    progress: ProgressType | null;
    isSending: boolean;
    metadata: TransferMetadata | null;
    transferResult: TransferResult | null;
    resetTransfer: () => void;
    sasCode?: string | null;
  };
  onBack: () => void;
}

export function SendScreen({
  peerId,
  status,
  connection,
  approveConnection,
  rejectConnection,
  transfer,
  onBack
}: SendScreenProps) {
  const { sendFile, progress, isSending, transferResult, resetTransfer } = transfer;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      sendFile(e.target.files[0]);
    }
  };

  const handleSendAnother = () => {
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
  };

  // 1. Loading/connecting status
  if (status === 'connecting') {
    return <ConnectionStatus status={status} isSender={true} />;
  }

  // 2. Pair and share code
  if (status === 'idle_connected' && !connection) {
    return (
      <div className="flex flex-col items-center gap-6 w-full animate-in fade-in zoom-in duration-300">
        <div className="w-full text-center">
          <h2 className="text-sm font-semibold text-slate-400 uppercase tracking-wider mb-2" id="code-label">Your Transfer Code</h2>
          <div 
            className="bg-slate-900 border border-slate-700 px-4 py-4 rounded-xl select-all mb-6 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            tabIndex={0}
            aria-describedby="code-label"
          >
            <span className="text-2xl sm:text-3xl font-mono font-bold text-white tracking-widest">{peerId}</span>
          </div>
          
          {peerId && (
            <div 
              className="flex justify-center p-4 bg-white rounded-xl shadow-lg border-4 border-slate-900 w-fit mx-auto"
              aria-label="QR Code for Pairing"
            >
              <QRCode value={btoa(peerId)} size={160} level="M" />
            </div>
          )}
        </div>
        <div className="flex items-center gap-3 text-slate-400 bg-slate-900/50 px-4 py-3 rounded-lg border border-slate-700/50 mt-2" role="status">
          <Loader2 size={16} className="animate-spin text-indigo-500" aria-hidden="true" />
          <p className="text-sm font-medium">Waiting for receiver to connect...</p>
        </div>
      </div>
    );
  }

  // 3. Approval request
  if (status === 'waiting_approval') {
    return (
      <ConnectionStatus 
        status={status} 
        isSender={true} 
        onApprove={approveConnection} 
        onReject={rejectConnection} 
      />
    );
  }

  // 4. Send progress active
  if (isSending && progress) {
    return <TransferProgress isSending={true} progress={progress} />;
  }

  // 5. Transfer finished (success or error result)
  if (transferResult && !isSending) {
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
          {isSuccess ? 'Transfer Complete!' : 'Transfer Failed'}
        </h3>
        {transferResult.fileName && (
          <p className="text-slate-400 text-sm font-mono truncate max-w-full" aria-label={`File name: ${transferResult.fileName}`}>
            {transferResult.fileName}
          </p>
        )}
        <p className="text-slate-400 text-sm" role="status">{transferResult.message}</p>
        <div className="flex gap-3 w-full">
          <button
            type="button"
            onClick={onBack}
            className="flex-1 bg-slate-700 hover:bg-slate-600 active:bg-slate-500 text-white p-3 rounded-xl font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-slate-500"
          >
            Done
          </button>
          {connection && isSuccess && (
            <button
              type="button"
              onClick={handleSendAnother}
              className="flex-1 flex items-center justify-center gap-2 bg-indigo-500 hover:bg-indigo-600 active:bg-indigo-400 text-white p-3 rounded-xl font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <Send size={16} aria-hidden="true" />
              <span>Send Another</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  // 6. Connected - wait for user to select file
  if (connection && status === 'connected' && !isSending && !transferResult) {
    return (
      <div className="flex flex-col h-full items-center justify-center w-full">
        <ConnectionStatus status={status} isSender={true} sasCode={transfer.sasCode} />
        <div className="w-full mt-6 animate-in fade-in slide-in-from-bottom-2 duration-300">
          <label className="w-full cursor-pointer group flex items-center justify-center gap-3 bg-indigo-500 hover:bg-indigo-600 text-white p-4 rounded-xl font-medium transition-all hover:scale-[1.02] active:scale-[0.98] focus-within:ring-2 focus-within:ring-indigo-500 focus-within:ring-offset-2 focus-within:ring-offset-slate-800">
            <FileIcon size={20} aria-hidden="true" />
            <span>Select File to Send</span>
            <input type="file" className="hidden" onChange={handleFileChange} />
          </label>
        </div>
      </div>
    );
  }

  return null;
}
