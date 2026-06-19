import { useAppFlow } from './hooks/useAppFlow';
import { IdleScreen } from './screens/IdleScreen';
import { SendScreen } from './screens/SendScreen';
import { ReceiveScreen } from './screens/ReceiveScreen';
import { ErrorScreen } from './screens/ErrorScreen';
import { ConnectionStatus } from './components/ConnectionStatus';
import { Send, ArrowLeft } from 'lucide-react';

export default function App() {
  const {
    mode,
    peerId,
    status,
    error,
    connection,
    pendingConnection,
    approveConnection,
    rejectConnection,
    handleSendMode,
    handleReceiveMode,
    handleLocalConnect,
    handleBack,
    handleRetry,
    handleConnectSubmit,
    transfer,
    discovery,
    codeInput,
    setCodeInput,
    showScanner,
    setShowScanner,
    validationError,
    setValidationError,
    username,
    setUsername
  } = useAppFlow();

  const isErrorState = error || ((status === 'disconnected' || status === 'error') && mode !== 'idle');

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md bg-slate-800 rounded-2xl shadow-xl overflow-hidden border border-slate-700">
        
        {/* Header */}
        <div className="bg-slate-900 p-6 border-b border-slate-700 flex items-center justify-between">
          {mode !== 'idle' ? (
            <button 
              onClick={handleBack} 
              className="p-2 hover:bg-slate-800 rounded-full transition-colors text-slate-400 hover:text-white focus:outline-none focus:ring-2 focus:ring-slate-500"
              aria-label="Go Back to Menu"
            >
              <ArrowLeft size={20} aria-hidden="true" />
            </button>
          ) : <div className="w-9" />}
          
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-indigo-500 rounded-xl flex items-center justify-center rotate-3 shadow-lg shadow-indigo-500/20" aria-hidden="true">
              <Send size={20} className="text-white -ml-1 mt-1" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-white">NEXBEAM</h1>
          </div>
          <div className="w-9" />
        </div>

        {/* Content Area */}
        <div className="p-6 min-h-[320px] flex flex-col justify-center">
          {isErrorState ? (
            <ErrorScreen 
              error={error}
              status={status}
              onBack={handleBack}
              onRetry={handleRetry}
            />
          ) : status === 'waiting_approval' ? (
            <ConnectionStatus 
              status={status}
              isSender={mode === 'send'}
              onApprove={approveConnection}
              onReject={rejectConnection}
              pendingConnectionName={
                pendingConnection?.metadata?.username || 
                pendingConnection?.peer?.replace('nexbeam-', '')
              }
            />
          ) : mode === 'idle' ? (
            <IdleScreen 
              localDevices={discovery.localDevices}
              discoveryError={discovery.discoveryError}
              username={username}
              onUsernameChange={setUsername}
              onSendMode={handleSendMode}
              onReceiveMode={handleReceiveMode}
              onLocalConnect={handleLocalConnect}
            />
          ) : mode === 'send' ? (
            <SendScreen 
              peerId={peerId}
              status={status}
              connection={connection}
              approveConnection={approveConnection}
              rejectConnection={rejectConnection}
              transfer={transfer}
              onBack={handleBack}
            />
          ) : (
            <ReceiveScreen 
              codeInput={codeInput}
              setCodeInput={setCodeInput}
              showScanner={showScanner}
              setShowScanner={setShowScanner}
              validationError={validationError}
              setValidationError={setValidationError}
              status={status}
              connection={connection}
              connectToPeer={handleConnectSubmit}
              transfer={transfer}
              onBack={handleBack}
            />
          )}
        </div>
      </div>
      
      <div className="mt-8 text-center text-slate-500 text-sm">
        <p>End-to-End Encrypted WebRTC Transfer</p>
      </div>
    </div>
  );
}
