import { Send, Download } from 'lucide-react';
import { DeviceList } from '../components/DeviceList';
import type { LocalDevice } from '../components/DeviceList';

interface IdleScreenProps {
  isNative: boolean;
  localDevices: LocalDevice[];
  discoveryError: string | null;
  onSendMode: () => void;
  onReceiveMode: () => void;
  onLocalConnect: (peerId: string) => void;
}

export function IdleScreen({
  isNative,
  localDevices,
  discoveryError,
  onSendMode,
  onReceiveMode,
  onLocalConnect
}: IdleScreenProps) {
  return (
    <div className="flex flex-col gap-6 m-auto w-full">
      <div className="flex flex-col gap-3">
        <p className="text-slate-400 text-center mb-1 font-medium">Secure, fast, P2P file transfers.</p>
        
        <button 
          onClick={onSendMode}
          className="w-full group relative flex items-center justify-center gap-3 bg-indigo-500 hover:bg-indigo-600 text-white p-4 rounded-xl font-medium transition-all hover:scale-[1.02] active:scale-[0.98] focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 focus:ring-offset-slate-800"
          aria-label="Send File: Generate pairing code to share files"
        >
          <Send size={20} className="transition-transform group-hover:translate-x-1" aria-hidden="true" />
          <span>Send File</span>
        </button>
        
        <button 
          onClick={onReceiveMode}
          className="w-full group flex items-center justify-center gap-3 bg-slate-700 hover:bg-slate-600 text-white p-4 rounded-xl font-medium transition-all hover:scale-[1.02] active:scale-[0.98] focus:outline-none focus:ring-2 focus:ring-slate-500 focus:ring-offset-2 focus:ring-offset-slate-800"
          aria-label="Receive File: Enter code or scan QR to receive files"
        >
          <Download size={20} className="transition-transform group-hover:translate-y-1" aria-hidden="true" />
          <span>Receive File</span>
        </button>
      </div>

      {isNative && (
        <DeviceList 
          localDevices={localDevices}
          discoveryError={discoveryError}
          onConnect={onLocalConnect}
        />
      )}
    </div>
  );
}
