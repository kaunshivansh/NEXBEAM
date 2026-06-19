import { Component, type ErrorInfo, type ReactNode } from 'react';
import { telemetry } from '../utils/telemetry';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught error:', error, errorInfo);
    telemetry.logError(error, `ReactErrorBoundary: ${errorInfo.componentStack}`);
  }

  private handleReload = () => {
    window.location.reload();
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center p-6 selection:bg-indigo-500 selection:text-white animate-fade-in">
          <div className="max-w-md w-full bg-slate-900/60 backdrop-blur-xl border border-slate-800/80 rounded-2xl p-8 shadow-2xl text-center space-y-6">
            <div className="w-16 h-16 mx-auto bg-red-500/10 border border-red-500/30 rounded-full flex items-center justify-center text-red-500 text-3xl">
              ⚠️
            </div>
            
            <div className="space-y-2">
              <h1 className="text-2xl font-bold bg-gradient-to-r from-indigo-400 to-purple-400 bg-clip-text text-transparent">
                Something went wrong
              </h1>
              <p className="text-slate-400 text-sm leading-relaxed">
                An unexpected error occurred. You can try reloading the application to resume.
              </p>
            </div>

            <button
              onClick={this.handleReload}
              className="w-full py-3 px-4 bg-gradient-to-r from-indigo-500 to-purple-600 hover:from-indigo-600 hover:to-purple-700 text-white font-medium rounded-xl shadow-lg shadow-indigo-500/20 active:scale-[0.98] transition duration-200"
            >
              Reload Application
            </button>

            {this.state.error && (
              <details className="text-left bg-slate-950/80 border border-slate-800/60 rounded-lg p-4 text-xs font-mono text-slate-500 cursor-pointer group">
                <summary className="outline-none select-none text-slate-400 hover:text-slate-300 font-sans font-medium mb-2">
                  Technical Details
                </summary>
                <div className="max-h-40 overflow-y-auto whitespace-pre-wrap leading-normal select-text text-red-400/90 mt-1">
                  {this.state.error.toString()}
                  {this.state.error.stack && `\n\nStack:\n${this.state.error.stack}`}
                </div>
              </details>
            )}
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
