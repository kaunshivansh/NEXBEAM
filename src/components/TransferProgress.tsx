import { formatBytes } from '../utils/helpers';

interface TransferProgressProps {
  isSending: boolean;
  progress: {
    progress: number;
    bytesTransferred: number;
    totalBytes: number;
    speed: number;
  };
  fileName?: string;
}

export function TransferProgress({ isSending, progress, fileName }: TransferProgressProps) {
  const percentage = progress.progress;
  const speedFormatted = `${formatBytes(progress.speed)}/s`;
  const transferredFormatted = formatBytes(progress.bytesTransferred);
  const totalFormatted = formatBytes(progress.totalBytes);

  return (
    <div 
      className="w-full flex flex-col gap-6 animate-in fade-in duration-300"
      role="progressbar"
      aria-valuenow={percentage}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuetext={`${percentage}% complete, ${transferredFormatted} of ${totalFormatted} transferred at ${speedFormatted}`}
    >
      <div className="text-left">
        <h3 className="font-semibold text-white truncate mb-1" id="progress-label">
          {isSending ? 'Sending File...' : `Receiving: ${fileName || 'File'}`}
        </h3>
        <p className="text-sm text-slate-400 font-mono" aria-describedby="progress-label">
          {transferredFormatted} / {totalFormatted}
        </p>
      </div>
      
      <div className="w-full h-3 bg-slate-900 rounded-full overflow-hidden border border-slate-700">
        <div 
          className={`h-full transition-all duration-300 ease-out relative ${isSending ? 'bg-indigo-500' : 'bg-green-500'}`}
          style={{ width: `${percentage}%` }}
        >
          <div className="absolute inset-0 bg-white/20 animate-pulse" />
        </div>
      </div>

      <div className="flex justify-between items-center text-sm font-mono text-slate-400 bg-slate-900 p-3 rounded-lg border border-slate-700">
        <span>{percentage}%</span>
        <span>{speedFormatted}</span>
      </div>
    </div>
  );
}
