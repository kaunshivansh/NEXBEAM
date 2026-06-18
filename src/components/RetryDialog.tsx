import { ArrowLeft, RefreshCw, XCircle } from 'lucide-react';

interface RetryDialogProps {
  error: string;
  onBack: () => void;
  onRetry: () => void;
}

export function RetryDialog({ error, onBack, onRetry }: RetryDialogProps) {
  return (
    <div 
      className="w-full bg-red-500/10 border border-red-500/30 text-red-400 p-4 rounded-xl mb-6 text-sm text-center animate-in fade-in slide-in-from-top-2"
      role="alert"
      aria-labelledby="error-title"
      aria-describedby="error-desc"
    >
      <p className="font-bold mb-1 flex items-center justify-center gap-2" id="error-title">
        <XCircle size={16} aria-hidden="true" /> Error
      </p>
      <p className="mb-3 font-medium" id="error-desc">{error.replace('PeerJS: ', '')}</p>
      
      <div className="flex gap-3 justify-center">
        <button
          onClick={onBack}
          className="px-4 py-2 bg-slate-700 hover:bg-slate-600 rounded-lg text-white text-xs font-medium transition-colors flex items-center gap-1.5 focus:outline-none focus:ring-2 focus:ring-slate-500 focus:ring-offset-2 focus:ring-offset-slate-800"
        >
          <ArrowLeft size={14} aria-hidden="true" /> Go Back
        </button>
        <button
          onClick={onRetry}
          className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 rounded-lg text-white text-xs font-medium transition-colors flex items-center gap-1.5 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 focus:ring-offset-slate-800"
        >
          <RefreshCw size={14} aria-hidden="true" /> Retry
        </button>
      </div>
    </div>
  );
}
