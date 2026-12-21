'use client';

import { useState } from 'react';
import { ArrowRight, Check, Copy } from 'lucide-react';
import { supabase } from '@/utils/supabase';

/** What the demo-start function returns for a new demo account. */
interface DemoAccount {
  email: string;
  password: string;
  expires_at: string;
  clinic_code: string;
}

const formatDay = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

const textStyle = { fontSize: 'var(--text-sm)', lineHeight: 1.6, color: 'var(--foreground-muted)', margin: 0 } as const;

function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div style={{ marginBottom: 'var(--space-3)' }}>
      <div style={{ fontSize: 'var(--text-sm)', fontWeight: 600, marginBottom: 'var(--space-1)' }}>{label}</div>
      <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
        <code
          className="ema-input"
          style={{ flex: 1, fontFamily: 'var(--font-mono)', overflowWrap: 'anywhere', userSelect: 'all' }}
        >
          {value}
        </code>
        <button
          type="button"
          className="btn"
          aria-label={`Copy ${label.toLowerCase()}`}
          onClick={() => {
            void navigator.clipboard?.writeText(value).then(() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1500);
            });
          }}
        >
          {copied ? <Check size={15} /> : <Copy size={15} />}
        </button>
      </div>
    </div>
  );
}

/**
 * The sign-in page's "Start a demo" tab on a public demo installation: makes a
 * personal demo account with its own copy of the example study, shows its
 * sign-in details, and signs in.
 */
export function DemoStart() {
  const [account, setAccount] = useState<DemoAccount | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const start = async () => {
    setLoading(true);
    setError('');
    try {
      const { data, error: fnError } = await supabase.functions.invoke('demo-start', { body: {} });
      if (fnError) {
        // The function explains refusals (limits) in its JSON body.
        let message = 'The demo could not be started. Please try again later.';
        try {
          const body = await (fnError as { context?: Response }).context?.json();
          if (body?.error) message = body.error;
        } catch {
          // No readable body: keep the general message.
        }
        setError(message);
        return;
      }
      setAccount(data as DemoAccount);
    } catch {
      setError('Could not reach the demo service. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const signIn = async () => {
    if (!account) return;
    setLoading(true);
    setError('');
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: account.email,
      password: account.password,
    });
    // On success the sign-in page closes by itself.
    if (signInError) setError(signInError.message);
    setLoading(false);
  };

  if (account) {
    return (
      <div className="fade-in">
        <p style={{ ...textStyle, marginBottom: 'var(--space-4)' }}>
          Your demo is ready. Save these to come back to it later: it is deleted with everything in it on{' '}
          <strong style={{ color: 'var(--foreground)' }}>{formatDay(account.expires_at)}</strong>.
        </p>
        <CopyRow label="Email" value={account.email} />
        <CopyRow label="Password" value={account.password} />
        <p style={{ ...textStyle, marginBottom: 'var(--space-2)' }}>
          To try the participant app, join your study on your phone with the code{' '}
          <strong style={{ color: 'var(--foreground)', fontFamily: 'var(--font-mono)' }}>{account.clinic_code}</strong>.
        </p>
        {error && (
          <p role="alert" style={{ color: 'var(--danger)', fontSize: 'var(--text-sm)', fontWeight: 500 }}>
            {error}
          </p>
        )}
        <button
          type="button"
          onClick={signIn}
          disabled={loading}
          className="btn btn-primary"
          style={{ width: '100%', padding: 'var(--space-3) var(--space-5)', marginTop: 'var(--space-3)', fontSize: 'var(--text-md)' }}
        >
          <span>{loading ? 'Signing in...' : 'Open my demo'}</span>
          {!loading && <ArrowRight size={16} />}
        </button>
      </div>
    );
  }

  return (
    <div className="fade-in">
      <p style={{ ...textStyle, marginBottom: 'var(--space-3)' }}>
        Get a demo account of your own, with a copy of an example study and a week of made-up answers. Change the
        surveys, create studies, and join on your phone to see what participants see.
      </p>
      <p style={{ ...textStyle, marginBottom: 'var(--space-4)' }}>
        No email needed. Only you can see your demo, and it is deleted with everything in it after 7 days.
      </p>
      {error && (
        <p role="alert" style={{ color: 'var(--danger)', fontSize: 'var(--text-sm)', fontWeight: 500 }}>
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={start}
        disabled={loading}
        className="btn btn-primary"
        style={{ width: '100%', padding: 'var(--space-3) var(--space-5)', marginTop: 'var(--space-3)', fontSize: 'var(--text-md)' }}
      >
        <span>{loading ? 'Preparing your demo...' : 'Start a demo'}</span>
        {!loading && <ArrowRight size={16} />}
      </button>
    </div>
  );
}
