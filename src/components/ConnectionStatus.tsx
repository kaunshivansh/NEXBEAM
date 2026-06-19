import { Loader2, CheckCircle2, ShieldAlert } from 'lucide-react';
import type { PeerStatus } from '../hooks/usePeer';

interface ConnectionStatusProps {
  status: PeerStatus;
  isSender: boolean;
  pendingConnectionName?: string;
  onApprove?: () => void;
  onReject?: () => void;
  sasCode?: string | null;
}

export function ConnectionStatus({ 
  status, 
  isSender, 
  pendingConnectionName,
  onApprove, 
  onReject,
  sasCode
}: ConnectionStatusProps) {
  if (status === 'connecting') {
    return (
      <div 
        className="flex flex-col items-center gap-4 text-slate-400 animate-in fade-in zoom-in duration-300"
        role="status"
        aria-live="polite"
      >
        <Loader2 size={32} className="animate-spin text-indigo-500" aria-hidden="true" />
        <p>{isSender ? 'Generating secure channel...' : 'Connecting to sender...'}</p>
      </div>
    );
  }

  if (status === 'waiting_approval' && onApprove && onReject) {
    return (
      <div 
        className="flex flex-col items-center gap-6 w-full animate-in fade-in zoom-in duration-300 bg-slate-900/40 p-6 rounded-2xl border border-amber-500/30"
        role="dialog"
        aria-labelledby="approval-title"
        aria-describedby="approval-desc"
      >
        <div className="w-16 h-16 bg-amber-500/10 text-amber-500 rounded-full flex items-center justify-center mb-2" aria-hidden="true">
          <ShieldAlert size={32} />
        </div>
        <h3 className="text-xl font-bold text-white" id="approval-title">Connection Request</h3>
        <p className="text-slate-300 text-sm text-center" id="approval-desc">
          {isSender 
            ? <>
                An incoming client <span className="font-semibold text-indigo-400">{pendingConnectionName || 'Unknown'}</span> wants to connect to download files.
                <br />Do you want to approve this connection?
              </>
            : <>
                An incoming client <span className="font-semibold text-indigo-400">{pendingConnectionName || 'Unknown'}</span> wants to connect to send files.
                <br />Do you want to approve this connection?
              </>}
        </p>
        <div className="flex gap-4 w-full mt-2">
          <button
            onClick={onReject}
            className="flex-1 bg-red-600 hover:bg-red-700 text-white font-medium py-3 rounded-xl transition-all focus:outline-none focus:ring-2 focus:ring-red-500"
          >
            Reject
          </button>
          <button
            onClick={onApprove}
            className="flex-1 bg-green-600 hover:bg-green-700 text-white font-medium py-3 rounded-xl transition-all focus:outline-none focus:ring-2 focus:ring-green-500"
          >
            Approve
          </button>
        </div>
      </div>
    );
  }

  if (status === 'connected') {
    return (
      <div 
        className="flex flex-col items-center gap-6 w-full animate-in fade-in slide-in-from-bottom-4 duration-300"
        role="status"
        aria-live="polite"
      >
        <div className="w-16 h-16 bg-green-500/10 text-green-500 rounded-full flex items-center justify-center mb-2" aria-hidden="true">
          <CheckCircle2 size={32} />
        </div>
        <h3 className="text-xl font-bold text-white">
          {isSender ? 'Receiver Connected' : 'Connected!'}
        </h3>
        
        {sasCode && (
          <div className="bg-slate-900 border border-slate-700 px-4 py-3 rounded-xl flex flex-col items-center gap-1 w-full shadow-inner">
            <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">Verification SAS Code</span>
            <span className="text-3xl font-mono font-bold text-indigo-400 tracking-widest">{sasCode}</span>
            <span className="text-[10px] text-slate-500 text-center mt-1">Confirm this code matches on both devices before sending sensitive files.</span>
          </div>
        )}

        <p className="text-slate-400 text-sm">
          {isSender ? 'Select a file to begin transfer directly to the receiver.' : 'Waiting for sender to select a file...'}
        </p>
      </div>
    );
  }

  return null;
}
