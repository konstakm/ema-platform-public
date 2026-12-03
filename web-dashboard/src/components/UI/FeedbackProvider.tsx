'use client';

import React, { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { Button } from './Button';

type ToastTone = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

interface ConfirmOptions {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

interface FeedbackContextValue {
  toast: (message: string, tone?: ToastTone) => void;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
}

const FeedbackContext = createContext<FeedbackContextValue>({
  toast: () => {},
  confirm: async () => false,
});

export const useFeedback = () => useContext(FeedbackContext);

export function FeedbackProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmState, setConfirmState] = useState<ConfirmOptions | null>(null);
  const resolverRef = useRef<((val: boolean) => void) | null>(null);
  const nextId = useRef(1);

  const toast = useCallback((message: string, tone: ToastTone = 'info') => {
    const id = nextId.current++;
    setToasts((prev) => [...prev, { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const confirm = useCallback((options: ConfirmOptions) => {
    setConfirmState(options);
    return new Promise<boolean>((resolve) => {
      resolverRef.current = resolve;
    });
  }, []);

  const resolveConfirm = (result: boolean) => {
    setConfirmState(null);
    if (resolverRef.current) {
      resolverRef.current(result);
      resolverRef.current = null;
    }
  };

  return (
    <FeedbackContext.Provider value={{ toast, confirm }}>
      {children}

      {/* Accessible Confirm Dialog */}
      {confirmState && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="ema-confirm-title"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1000,
            background: 'rgba(15, 18, 14, 0.48)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 'var(--space-5)',
          }}
          onClick={() => resolveConfirm(false)}
        >
          <div
            className="bento-card fade-in"
            style={{
              maxWidth: '440px',
              width: '100%',
              padding: 'var(--space-7)',
              borderRadius: 'var(--radius-lg)',
              boxShadow: 'var(--shadow-lg)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id="ema-confirm-title" style={{ margin: '0 0 var(--space-2)', fontSize: 'var(--text-lg)' }}>
              {confirmState.title}
            </h3>
            <p style={{ margin: '0 0 var(--space-6)', color: 'var(--foreground-muted)', lineHeight: 1.55, fontSize: 'var(--text-md)' }}>
              {confirmState.description}
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
              <Button onClick={() => resolveConfirm(false)}>
                {confirmState.cancelLabel || 'Cancel'}
              </Button>
              <Button
                variant={confirmState.danger ? 'danger' : 'primary'}
                onClick={() => resolveConfirm(true)}
                autoFocus
              >
                {confirmState.confirmLabel || 'Confirm'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Non-blocking Toast Stack */}
      <div
        aria-live="polite"
        style={{
          position: 'fixed',
          bottom: '1.5rem',
          right: '1.5rem',
          zIndex: 1050,
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--space-2)',
          maxWidth: '380px',
          pointerEvents: 'none',
        }}
      >
        {toasts.map((item) => {
          const Icon =
            item.tone === 'success' ? CheckCircle2 : item.tone === 'error' ? AlertCircle : Info;
          const iconColor =
            item.tone === 'success'
              ? 'var(--accent-sage)'
              : item.tone === 'error'
              ? 'var(--danger)'
              : 'var(--foreground)';
          return (
            <div
              key={item.id}
              className="bento-card fade-in"
              style={{
                pointerEvents: 'auto',
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--space-3)',
                padding: 'var(--space-3) var(--space-4)',
                borderRadius: '1rem',
                boxShadow: 'var(--shadow)',
                background: 'var(--surface)',
                border: '1px solid var(--surface-border-strong)',
              }}
            >
              <Icon size={18} style={{ color: iconColor, flexShrink: 0 }} />
              <span style={{ fontSize: 'var(--text-md)', fontWeight: 500, flex: 1, lineHeight: 1.4 }}>
                {item.message}
              </span>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => setToasts((prev) => prev.filter((t) => t.id !== item.id))}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--foreground-subtle)',
                  cursor: 'pointer',
                  padding: 'var(--space-1)',
                  display: 'flex',
                }}
              >
                <X size={15} />
              </button>
            </div>
          );
        })}
      </div>
    </FeedbackContext.Provider>
  );
}

/**
 * Reusable Accessible Modal Shell for forms (e.g. Create Study, JSON Import).
 */
export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = '500px',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 990,
        background: 'rgba(15, 18, 14, 0.48)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 'var(--space-5)',
      }}
      onClick={onClose}
    >
      <div
        className="bento-card fade-in"
        style={{
          maxWidth,
          width: '100%',
          padding: 'var(--space-8)',
          borderRadius: 'var(--radius-lg)',
          boxShadow: 'var(--shadow-lg)',
          maxHeight: '90vh',
          overflowY: 'auto',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 'var(--space-5)' }}>
          <div>
            <h2 id={titleId} style={{ margin: 0, fontSize: 'var(--text-xl)' }}>{title}</h2>
            {subtitle && (
              <p style={{ margin: 'var(--space-1) 0 0', color: 'var(--foreground-muted)', fontSize: 'var(--text-md)' }}>
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            aria-label="Close modal"
            onClick={onClose}
            className="btn"
            style={{ padding: 'var(--space-2)', borderRadius: 'var(--radius-full)' }}
          >
            <X size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
