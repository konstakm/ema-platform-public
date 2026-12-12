'use client';

import React, { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import styles from './HoldToConfirmButton.module.css';

interface HoldToConfirmButtonProps {
  onConfirm: () => void;
  children: React.ReactNode;
  holdLabel?: string;
  holdMs?: number;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
  title?: string;
}

/** How far (px) the pointer may drift outside the button before the hold is cancelled (Apple §10). */
const HOLD_SLOP = 10;
/** How long the filled "done" state stays before the button settles. */
const CONFIRMED_MS = 600;

/**
 * Emil's asymmetric hold-to-confirm button:
 * - Deliberate linear clip-path fill while holding (pointer or Space/Enter); the fill and the
 *   timer share `holdMs` through `--hold-ms`, so the fill always ends on the frame it confirms.
 * - Snappy 200ms ease-out snap-back if released early.
 * - Pointer capture plus a 10px slop: a finger that wanders slightly off the edge keeps holding.
 * - On confirm the fill stays a moment and the device ticks (where it can), so the commit is felt.
 */
export function HoldToConfirmButton({
  onConfirm,
  children,
  holdLabel,
  holdMs = 1400,
  disabled,
  className,
  ariaLabel,
  title,
}: HoldToConfirmButtonProps) {
  const [holding, setHolding] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const confirmedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancel = () => {
    setHolding(false);
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const start = () => {
    if (disabled || confirmed || timerRef.current) return;
    setHolding(true);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setHolding(false);
      setConfirmed(true);
      // Same frame as the visual commit (Apple §13 Harmony); ignored where unsupported.
      navigator.vibrate?.(12);
      onConfirm();
      confirmedTimerRef.current = setTimeout(() => setConfirmed(false), CONFIRMED_MS);
    }, holdMs);
  };

  useEffect(
    () => () => {
      cancel();
      if (confirmedTimerRef.current) clearTimeout(confirmedTimerRef.current);
    },
    []
  );

  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={ariaLabel}
      title={title || 'Press and hold to confirm'}
      data-confirmed={confirmed ? 'true' : undefined}
      style={{ '--hold-ms': `${holdMs}ms` } as React.CSSProperties}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        // Keep receiving moves and the release even when the finger leaves the button.
        e.currentTarget.setPointerCapture(e.pointerId);
        start();
      }}
      onPointerMove={(e) => {
        if (!timerRef.current) return;
        const r = e.currentTarget.getBoundingClientRect();
        const outside =
          e.clientX < r.left - HOLD_SLOP ||
          e.clientX > r.right + HOLD_SLOP ||
          e.clientY < r.top - HOLD_SLOP ||
          e.clientY > r.bottom + HOLD_SLOP;
        if (outside) cancel();
      }}
      onPointerUp={cancel}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
      // Long-press on touch would otherwise open the context menu halfway through the hold.
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
          e.preventDefault();
          start();
        }
      }}
      onKeyUp={(e) => {
        if (e.key === ' ' || e.key === 'Enter') {
          cancel();
        }
      }}
      onBlur={cancel}
      className={clsx(styles.btnHold, holding && styles.holding, className)}
    >
      {children}
      <span className={styles.fill} aria-hidden="true">
        {holdLabel ?? 'Keep holding…'}
      </span>
    </button>
  );
}
