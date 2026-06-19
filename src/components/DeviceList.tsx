import { useEffect, useRef, useState } from 'react';
import { Send, Wifi } from 'lucide-react';

export type LocalDevice = {
  name: string;
  peerId: string;
};

interface DeviceListProps {
  localDevices: LocalDevice[];
  discoveryError: string | null;
  onConnect: (peerId: string) => void;
}

export function DeviceList({ localDevices, discoveryError, onConnect }: DeviceListProps) {
  const [focusedIndex, setFocusedIndex] = useState<number>(-1);
  const listRef = useRef<HTMLDivElement | null>(null);

  // Announce the number of devices discovered to screen readers
  const prevCountRef = useRef(localDevices.length);
  useEffect(() => {
    if (localDevices.length !== prevCountRef.current) {
      prevCountRef.current = localDevices.length;
    }
  }, [localDevices.length]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (localDevices.length === 0) return;

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setFocusedIndex(prev => (prev + 1) % localDevices.length);
        break;
      case 'ArrowUp':
        e.preventDefault();
        setFocusedIndex(prev => (prev - 1 + localDevices.length) % localDevices.length);
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        if (focusedIndex >= 0 && focusedIndex < localDevices.length) {
          onConnect(localDevices[focusedIndex].peerId);
        }
        break;
      default:
        break;
    }
  };

  return (
    <div className="mt-4 border-t border-slate-700 pt-6 animate-in fade-in slide-in-from-bottom-2">
      <div className="flex items-center justify-center gap-2 text-indigo-400 mb-4">
        <Wifi size={18} className="animate-pulse" aria-hidden="true" />
        <h2 className="text-sm font-semibold uppercase tracking-wider">Nearby Devices</h2>
      </div>

      {/* Screen Reader Announcement */}
      <div className="sr-only" aria-live="polite">
        {localDevices.length === 0 
          ? 'Searching for nearby devices on your Wi-Fi'
          : `${localDevices.length} device${localDevices.length === 1 ? '' : 's'} available`}
      </div>

      <div 
        ref={listRef}
        role="listbox"
        aria-label="Nearby Devices on Local Wi-Fi"
        onKeyDown={handleKeyDown}
        onFocus={() => {
          if (focusedIndex === -1 && localDevices.length > 0) {
            setFocusedIndex(0);
          }
        }}
        onBlur={() => setFocusedIndex(-1)}
        className="flex flex-col gap-2 outline-none"
        tabIndex={localDevices.length > 0 ? 0 : -1}
      >
        {localDevices.map((device, index) => {
          const isFocused = index === focusedIndex;
          return (
            <div 
              key={device.peerId}
              role="option"
              aria-selected={isFocused}
              tabIndex={-1}
              onClick={() => onConnect(device.peerId)}
              onMouseEnter={() => setFocusedIndex(index)}
              className={`flex items-center justify-between w-full p-4 rounded-xl border transition-all cursor-pointer group ${
                isFocused 
                  ? 'bg-slate-700 border-indigo-500 ring-2 ring-indigo-500/50' 
                  : 'bg-slate-800/50 border-slate-700 hover:border-indigo-500/50'
              }`}
            >
              <span className="text-slate-200 font-medium">{device.name}</span>
              <Send size={16} className={`transition-colors ${isFocused ? 'text-indigo-400' : 'text-slate-500 group-hover:text-indigo-400'}`} />
            </div>
          );
        })}

        {localDevices.length === 0 && !discoveryError && (
          <p className="text-center text-slate-500 text-sm py-2" role="status">Searching your Wi-Fi...</p>
        )}

        {discoveryError && (
          <p className="text-center text-red-400 text-xs py-2 bg-red-500/10 rounded-lg border border-red-500/20" role="alert">
            {discoveryError}
          </p>
        )}
      </div>
    </div>
  );
}
