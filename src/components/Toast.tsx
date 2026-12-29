import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import './Toast.css';

export type ToastVariant = 'success' | 'neutral' | 'error';

export interface ToastOptions {
  message: string;
  variant?: ToastVariant;
  undo?: () => void;
}

interface ToastEntry extends ToastOptions {
  id: number;
}

interface ToastContextValue {
  addToast: (toast: ToastOptions) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used within ToastProvider');
  return context;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastEntry[]>([]);
  const nextId = useRef(0);

  const addToast = useCallback((toast: ToastOptions) => {
    const entry: ToastEntry = { ...toast, id: ++nextId.current };
    setToasts((current) => [...current, entry].slice(-3));
  }, []);

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const active = document.activeElement;
      if (active instanceof HTMLElement && active.closest('[data-escape-boundary]')) return;
      event.preventDefault();
      setToasts((current) => current.slice(0, -1));
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <ToastContext.Provider value={{ addToast }}>
      {children}
      <div className="toast-stack" aria-label="Notifications">
        {toasts.map((toast) => (
          <ToastItem key={toast.id} toast={toast} dismiss={dismiss} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

function ToastItem({
  toast,
  dismiss,
}: {
  toast: ToastEntry;
  dismiss: (id: number) => void;
}) {
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const remaining = useRef(5000);
  const startedAt = useRef(0);
  const onDismiss = useCallback(() => dismiss(toast.id), [dismiss, toast.id]);

  useEffect(() => {
    if (paused) return;
    startedAt.current = Date.now();
    const timer = window.setTimeout(onDismiss, remaining.current);
    return () => window.clearTimeout(timer);
  }, [paused, onDismiss]);

  const pause = () => {
    if (pausedRef.current) return;
    remaining.current = Math.max(0, remaining.current - (Date.now() - startedAt.current));
    pausedRef.current = true;
    setPaused(true);
  };

  const resume = () => {
    if (!pausedRef.current) return;
    pausedRef.current = false;
    setPaused(false);
  };

  const handleBlur = (event: React.FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) resume();
  };

  return (
    <div
      className={`toast-item toast-item--${toast.variant ?? 'success'} ${paused ? 'is-paused' : ''}`}
      role="status"
      aria-live="polite"
      onMouseEnter={pause}
      onMouseLeave={resume}
      onFocusCapture={pause}
      onBlurCapture={handleBlur}
    >
      <span className="toast-icon" aria-hidden="true">
        {toast.variant === 'success' ? (
          <svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="8" /><path d="m6 10 2.5 2.5L14 7" /></svg>
        ) : toast.variant === 'error' ? (
          <svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="8" /><path d="M10 6v5m0 3h.01" /></svg>
        ) : null}
      </span>
      <span className="toast-message">{toast.message}</span>
      {toast.undo && (
        <button
          className="toast-undo"
          onClick={() => {
            toast.undo?.();
            onDismiss();
          }}
        >
          Undo
        </button>
      )}
      <button className="toast-close" onClick={onDismiss} aria-label="Dismiss notification">
        ×
      </button>
      <span className="toast-progress" aria-hidden="true" />
    </div>
  );
}
