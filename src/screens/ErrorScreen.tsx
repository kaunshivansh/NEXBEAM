import { XCircle } from 'lucide-react';
import { RetryDialog } from '../components/RetryDialog';

interface ErrorScreenProps {
  error: string | null;
  status: string;
  onBack: () => void;
  onRetry: () => void;
}

export function ErrorScreen({ error, status, onBack, onRetry }: ErrorScreenProps) {
  if (error) {
    return (
      <div className="m-auto w-full">
        <RetryDialog 
          error={error}
          onBack={onBack}
          onRetry={onRetry}
        />
      </div>
    );
  }

  if (status === 'disconnected' || status === 'error') {
    return (
      <div className="flex flex-col items-center justify-center gap-4 text-center h-full m-auto w-full animate-in fade-in" role="alert">
        <XCircle size={48} className="text-slate-500 mb-2" aria-hidden="true" />
        <h3 className="text-lg font-semibold text-white">Connection lost or disconnected</h3>
        <p className="text-slate-400 text-sm max-w-xs">The connection to the other device was lost. Please verify you are both on the same network or try pairing again.</p>
        <button 
          onClick={onBack} 
          className="mt-4 px-6 py-2 bg-slate-700 hover:bg-slate-600 rounded-lg text-white font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-slate-500"
        >
          Return to Menu
        </button>
      </div>
    );
  }

  return null;
}
