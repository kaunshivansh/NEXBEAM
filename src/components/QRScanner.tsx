import { useEffect, useRef } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { X } from 'lucide-react';

interface QRScannerProps {
  onScan: (code: string) => void;
  onClose: () => void;
}

export function QRScanner({ onScan, onClose }: QRScannerProps) {
  const scannerRef = useRef<Html5Qrcode | null>(null);

  useEffect(() => {
    const html5QrCode = new Html5Qrcode('qr-reader');
    scannerRef.current = html5QrCode;

    html5QrCode.start(
      { facingMode: 'environment' },
      {
        fps: 10,
        qrbox: { width: 250, height: 250 },
        aspectRatio: 1.0,
      },
      (decodedText) => {
        // Success
        if (scannerRef.current) {
          scannerRef.current.stop().then(() => {
            onScan(decodedText);
          }).catch(console.error);
        }
      },
      () => {
        // Parse errors are expected continuously while scanning, ignore them
      }
    ).catch((err) => {
      console.error('Failed to start scanner', err);
      alert('Camera access denied or unavailable.');
      onClose();
    });

    return () => {
      if (scannerRef.current && scannerRef.current.isScanning) {
        scannerRef.current.stop().catch(console.error);
      }
    };
  }, [onScan, onClose]);

  return (
    <div className="fixed inset-0 z-50 bg-black/90 flex flex-col items-center justify-center p-4 animate-in fade-in">
      <div className="w-full max-w-sm relative">
        <button 
          onClick={onClose}
          className="absolute -top-12 right-0 p-2 text-white/70 hover:text-white bg-white/10 rounded-full transition-colors z-10"
        >
          <X size={24} />
        </button>
        <div className="rounded-2xl overflow-hidden bg-black border-2 border-indigo-500 shadow-[0_0_30px_rgba(99,102,241,0.3)]">
          <div id="qr-reader" className="w-full" />
        </div>
        <p className="text-center text-white/70 mt-6 font-medium tracking-wide">Align QR Code within the frame</p>
      </div>
    </div>
  );
}
