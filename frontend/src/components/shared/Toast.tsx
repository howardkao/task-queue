import { useState, useCallback, createContext, useContext } from 'react';

interface ToastAction {
  label: string;
  onClick: () => void;
}

interface ToastMessage {
  id: number;
  text: string;
  type: 'error' | 'success';
  action?: ToastAction;
}

interface ToastContextValue {
  showToast: (text: string, type?: 'error' | 'success', action?: ToastAction) => void;
}

const ToastContext = createContext<ToastContextValue>({ showToast: () => {} });

export function useToast() {
  return useContext(ToastContext);
}

let nextId = 0;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const dismissToast = useCallback((id: number) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  const showToast = useCallback((text: string, type: 'error' | 'success' = 'error', action?: ToastAction) => {
    const id = nextId++;
    setToasts(prev => [...prev, { id, text, type, action }]);
    setTimeout(() => dismissToast(id), action ? 7000 : 4000);
  }, [dismissToast]);

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div style={{
        position: 'fixed', bottom: '20px', right: '20px',
        display: 'flex', flexDirection: 'column', gap: '8px',
        zIndex: 1000, maxWidth: 'calc(100vw - 40px)',
      }}>
        {toasts.map(toast => (
          <div
            key={toast.id}
            style={{
              padding: '12px 18px',
              borderRadius: '12px',
              fontSize: '13px',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: '14px',
              color: '#fff',
              background: toast.type === 'error' ? '#E14747' : toast.action ? '#1D212B' : '#4ade80',
              boxShadow: '0 4px 6px rgba(0,0,0,0.1)',
              animation: 'slideIn 0.2s ease',
              maxWidth: '320px',
            }}
          >
            <span role="status" style={{ overflowWrap: 'anywhere' }}>{toast.text}</span>
            {toast.action && (
              <button
                type="button"
                onClick={() => {
                  dismissToast(toast.id);
                  toast.action?.onClick();
                }}
                style={{
                  border: 'none', padding: 0, background: 'transparent', color: '#F7B0A8',
                  font: 'inherit', cursor: 'pointer',
                }}
              >
                {toast.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
