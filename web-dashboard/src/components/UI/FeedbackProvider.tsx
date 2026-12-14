'use client';

import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import { Toaster, toast as sonnerToast } from 'sonner';
import { Dialog } from '@base-ui/react/dialog';
import { AlertDialog } from '@base-ui/react/alert-dialog';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { Button } from './Button';
import styles from './FeedbackProvider.module.css';
import { useSheetPushBack } from './useSheetPushBack';

type ToastTone = 'success' | 'error' | 'info';

export interface ToastOptions {
  description?: string;
  action?: {
    label: string;
    onClick: () => void;
  };
  duration?: number;
}

interface ConfirmOptions {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

interface FeedbackContextValue {
  toast: (message: string, tone?: ToastTone, options?: ToastOptions) => void;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
}

const FeedbackContext = createContext<FeedbackContextValue>({
  toast: () => {},
  confirm: async () => false,
});

export const useFeedback = () => useContext(FeedbackContext);

export function FeedbackProvider({ children }: { children: React.ReactNode }) {
  const [confirmState, setConfirmState] = useState<ConfirmOptions | null>(null);
  const resolverRef = useRef<((val: boolean) => void) | null>(null);
  // Confirm dialogs push the page back like every other modal surface (Apple §12).
  useSheetPushBack(Boolean(confirmState));

  const toast = useCallback((message: string, tone: ToastTone = 'info', options?: ToastOptions) => {
    const icon =
      tone === 'success' ? (
        <CheckCircle2 size={17} style={{ color: 'var(--foreground)' }} />
      ) : tone === 'error' ? (
        <AlertCircle size={17} style={{ color: 'var(--danger)' }} />
      ) : (
        <Info size={17} style={{ color: 'var(--foreground-muted)' }} />
      );

    sonnerToast(message, {
      icon,
      description: options?.description,
      duration: options?.duration ?? 4200,
      action: options?.action
        ? {
            label: options.action.label,
            onClick: options.action.onClick,
          }
        : undefined,
    });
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

      {/* Accessible Confirm Dialog via Base UI AlertDialog */}
      <AlertDialog.Root
        open={Boolean(confirmState)}
        onOpenChange={(open) => {
          if (!open && confirmState) resolveConfirm(false);
        }}
      >
        <AlertDialog.Portal>
          <AlertDialog.Backdrop className={styles.backdrop} />
          <AlertDialog.Popup className={`${styles.popup} ${styles.confirmPopup}`}>
            <AlertDialog.Title className={styles.title}>
              {confirmState?.title && confirmState.title}
            </AlertDialog.Title>
            <AlertDialog.Description className={styles.confirmDesc}>
              {confirmState?.description && confirmState.description}
            </AlertDialog.Description>
            <div className={styles.confirmActions}>
              <Button onClick={() => resolveConfirm(false)}>
                {confirmState?.cancelLabel || 'Cancel'}
              </Button>
              <Button
                variant={confirmState?.danger ? 'danger' : 'primary'}
                onClick={() => resolveConfirm(true)}
                autoFocus
              >
                {confirmState?.confirmLabel || 'Confirm'}
              </Button>
            </div>
          </AlertDialog.Popup>
        </AlertDialog.Portal>
      </AlertDialog.Root>

      {/* Sonner Non-blocking Toast Stack (400ms ease, swipe-to-dismiss, tab-hidden pause) */}
      <Toaster
        position="bottom-right"
        gap={8}
        toastOptions={{
          style: {
            background: 'var(--popover-glass)',
            backdropFilter: 'blur(20px) saturate(180%)',
            WebkitBackdropFilter: 'blur(20px) saturate(180%)',
            color: 'var(--foreground)',
            border: '1px solid var(--glass-border)',
            borderRadius: 'var(--radius-md)',
            boxShadow: 'var(--shadow-popover)',
            fontFamily: 'var(--font-sans)',
            fontSize: 'var(--text-sm)',
            fontWeight: 500,
          },
        }}
      />
    </FeedbackContext.Provider>
  );
}

/**
 * Reusable Accessible Modal Shell built on Base UI Dialog.
 * Centered scale(0.96) + opacity entrance (220ms) and faster exit (160ms) with focus trapping.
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
  useSheetPushBack(open);
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className={styles.backdrop} />
        <Dialog.Popup
          className={styles.popup}
          style={{ '--modal-max-width': maxWidth } as React.CSSProperties}
        >
          <div className={styles.header}>
            <div>
              <Dialog.Title className={styles.title}>{title}</Dialog.Title>
              {subtitle && (
                <Dialog.Description className={styles.subtitle}>
                  {subtitle}
                </Dialog.Description>
              )}
            </div>
            <Dialog.Close
              aria-label="Close modal"
              className="btn btn-icon btn-sm"
            >
              <X size={16} />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
