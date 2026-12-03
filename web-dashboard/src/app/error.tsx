'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle, RotateCcw, Home } from 'lucide-react';
import { Button, buttonClass } from '@/components/UI/Button';

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Unhandled dashboard error:', error);
  }, [error]);

  return (
    <div
      role="alert"
      style={{
        minHeight: '60vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 'var(--space-8)',
      }}
    >
      <div
        className="card"
        style={{
          maxWidth: 480,
          width: '100%',
          textAlign: 'center',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 'var(--space-4)',
        }}
      >
        <div
          style={{
            width: 52,
            height: 52,
            borderRadius: 'var(--radius-full)',
            background: 'var(--danger-bg)',
            color: 'var(--danger)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <AlertTriangle size={24} aria-hidden="true" />
        </div>
        <h1 style={{ fontSize: 'var(--text-xl)', margin: 0 }}>Something went wrong</h1>
        <p style={{ color: 'var(--foreground-muted)', margin: 0, fontSize: 'var(--text-md)' }}>
          {error.message || 'An unexpected error occurred while rendering this view.'}
        </p>
        <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap', justifyContent: 'center', marginTop: 'var(--space-2)' }}>
          <Button variant="primary" onClick={reset}>
            <RotateCcw size={16} aria-hidden="true" /> Try again
          </Button>
          <Link href="/" className={buttonClass({ variant: 'secondary' })}>
            <Home size={16} aria-hidden="true" /> Dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
