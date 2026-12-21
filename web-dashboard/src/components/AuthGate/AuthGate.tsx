'use client';

import { useState, useEffect, useRef } from 'react';
import type { Session } from '@supabase/supabase-js';
import { ShieldCheck, Lock, Eye, EyeOff, ArrowRight } from 'lucide-react';
import { supabase } from '@/utils/supabase';
import BrandMark from '@/components/BrandMark/BrandMark';
import { SegmentedControl } from '@/components/UI/SegmentedControl';
import { SkeletonBlock } from '@/components/UI/Skeleton';
import { brand } from '@/config/brand';

import { passwordProblem, PASSWORD_MIN_LENGTH } from '@/utils/passwordPolicy';
import {
  IDLE_LIMIT_MS,
  SIGN_OUT_REASON_KEY,
  readLastActivity,
  signOutOnThisDevice,
  writeLastActivity,
} from '@/utils/session';
import { SetNewPassword } from './SetNewPassword';
import { DemoStart } from './DemoStart';
import { demo } from '@/config/demo';

// A password reset link opens the dashboard with type=recovery in the URL.
// Read it now: the Supabase client removes it from the URL once it has the session.
const RECOVERY_IN_URL =
  typeof window !== 'undefined' && /type=recovery/.test(window.location.hash + window.location.search);

type Stage = 'checking' | 'signed_out' | 'set_password' | 'ready';

const IDLE_NOTICE = 'You were signed out after 30 minutes without activity.';

// Where a session stands: no session, choosing a new password after a reset link, or ready.
// A second sign-in step (authenticator app) is not part of this version.
function stageFor(session: Session | null, recoveryPending: boolean): Stage {
  if (!session) return 'signed_out';
  return recoveryPending ? 'set_password' : 'ready';
}

// Shown once after an automatic sign-out (the reason survives the reload).
function takeIdleNotice(): string {
  try {
    if (typeof window !== 'undefined' && sessionStorage.getItem(SIGN_OUT_REASON_KEY) === 'idle') {
      sessionStorage.removeItem(SIGN_OUT_REASON_KEY);
      return IDLE_NOTICE;
    }
  } catch {
    // Storage blocked: no notice.
  }
  return '';
}

export default function AuthGate({ children }: { children: React.ReactNode }) {
  const [stage, setStage] = useState<Stage>('checking');
  const recoveryPending = useRef(RECOVERY_IN_URL);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  // A public demo opens on "Start a demo" and has no self-service sign-up.
  const [mode, setMode] = useState<'signin' | 'signup' | 'demo'>(demo.enabled ? 'demo' : 'signin');
  const [notice, setNotice] = useState(takeIdleNotice);

  const resolveStage = (session: Session | null) => {
    setStage(stageFor(session, recoveryPending.current));
  };

  useEffect(() => {
    const update = (session: Session | null) => {
      setStage(stageFor(session, recoveryPending.current));
    };

    supabase.auth.getSession().then(async ({ data: { session } }) => {
      // A session left open on this computer for longer than the limit ends here.
      const last = readLastActivity();
      if (session && last && Date.now() - last > IDLE_LIMIT_MS) {
        await signOutOnThisDevice('idle');
        setNotice(IDLE_NOTICE);
        setStage('signed_out');
        return;
      }
      update(session);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') recoveryPending.current = true;
      // Supabase calls inside this callback can deadlock; run them after it.
      setTimeout(() => void update(session), 0);
    });

    return () => subscription.unsubscribe();
  }, []);

  // Sign out after 30 minutes without activity in any tab.
  useEffect(() => {
    if (stage !== 'ready') return;
    let lastWrite = 0;
    const mark = () => {
      const now = Date.now();
      if (now - lastWrite > 15_000) {
        lastWrite = now;
        writeLastActivity(now);
      }
    };
    mark();
    const events: (keyof WindowEventMap)[] = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
    events.forEach((name) => window.addEventListener(name, mark, { passive: true }));
    const timer = window.setInterval(() => {
      const last = readLastActivity() ?? lastWrite;
      if (Date.now() - last > IDLE_LIMIT_MS) {
        void signOutOnThisDevice('idle').then(() => {
          setNotice(IDLE_NOTICE);
          setStage('signed_out');
        });
      }
    }, 30_000);
    return () => {
      events.forEach((name) => window.removeEventListener(name, mark));
      window.clearInterval(timer);
    };
  }, [stage]);

  const handleForgotPassword = async () => {
    if (!email.trim()) {
      setError('Type your email first, then choose Forgot password.');
      return;
    }
    setLoading(true);
    setError('');
    await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin });
    setLoading(false);
    // The same message whether or not the account exists.
    setNotice('If an account uses that email, we sent it a link to choose a new password.');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'demo') return;
    if (!email.trim() || !password) {
      setError('Please enter both your institutional email and password.');
      return;
    }
    if (mode === 'signup') {
      const problem = passwordProblem(password);
      if (problem) {
        setError(problem);
        return;
      }
    }
    setLoading(true);
    setError('');

    try {
      if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: window.location.origin },
        });
        if (error) {
          setError(error.message);
        } else if (data.session) {
          await resolveStage(data.session);
        } else {
          setNotice('Check your email and open the confirmation link, then sign in here.');
          setMode('signin');
        }
        return;
      }
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        setError(error.message);
      } else if (data.session) {
        await resolveStage(data.session);
      }
    } catch {
      setError('Could not connect to the authentication server. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  if (stage === 'set_password') {
    return (
      <SetNewPassword
        onDone={() => {
          recoveryPending.current = false;
          setStage('ready');
        }}
      />
    );
  }

  if (stage === 'checking') {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 'var(--space-3)',
          background: 'var(--background)',
        }}
        aria-busy="true"
        aria-label="Checking researcher session"
      >
        <BrandMark size={38} />
        <SkeletonBlock width="140px" height="10px" borderRadius="var(--radius-full)" />
      </div>
    );
  }

  if (stage === 'signed_out') {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'var(--background)',
          padding: 'var(--space-6)',
        }}
      >
        <div
          className="fade-in"
          style={{
            width: '100%',
            maxWidth: '980px',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
            gap: 'var(--space-6)',
            alignItems: 'stretch',
          }}
        >
          {/* Left Botanical Sage Institutional Showcase Card */}
          <div
            className="auth-hero"
            style={{
              borderRadius: 'var(--radius-xl)',
              color: 'var(--primitive-white)',
              background:
                'var(--gradient-hero)',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              boxShadow: 'var(--shadow)',
            }}
          >
            <div>
              <div
                className="auth-hero-extra"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 'var(--space-2)',
                  background: 'rgba(255, 255, 255, 0.16)',
                  backdropFilter: 'blur(8px)',
                  padding: 'var(--space-2) var(--space-4)',
                  borderRadius: 'var(--radius-full)',
                  fontSize: 'var(--text-sm)',
                  fontWeight: 600,
                  marginBottom: 'var(--space-8)',
                }}
              >
                <ShieldCheck size={15} />
                <span>{brand.departmentBadge}</span>
              </div>

              <h1
                style={{
                  fontSize: 'var(--text-3xl)',
                  lineHeight: 1.12,
                  margin: '0 0 var(--space-4)',
                  fontWeight: 700,
                }}
              >
                {brand.appName}
              </h1>
              <p
                style={{
                  fontSize: 'var(--text-base)',
                  lineHeight: 1.6,
                  margin: 0,
                  color: 'rgba(255, 255, 255, 0.9)',
                }}
              >
                {`${brand.organizationName}. Plan EMA studies, follow how participants answer, and export data with a codebook.`}
              </p>
            </div>

            <div
              className="auth-hero-extra"
              style={{
                marginTop: 'var(--space-10)',
                padding: 'var(--space-4) var(--space-5)',
                borderRadius: '1.1rem',
                background: 'rgba(15, 15, 15, 0.22)',
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--space-3)',
                fontSize: 'var(--text-sm)',
              }}
            >
              <Lock size={16} style={{ flexShrink: 0 }} />
              <span>{brand.complianceNote}</span>
            </div>
          </div>

          {/* Right Crisp Bento Authentication Card */}
          <form
            onSubmit={handleSubmit}
            className="bento-card"
            style={{
              borderRadius: 'var(--radius-xl)',
              padding: 'var(--space-12)',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'center',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-3)', flexWrap: 'wrap', marginBottom: 'var(--space-6)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
                <BrandMark size={32} />
                <div>
                  <div style={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: 'var(--text-lg)' }}>
                    Researcher Portal
                  </div>
                  <div style={{ fontSize: 'var(--text-sm)', color: 'var(--foreground-muted)' }}>
                    {mode === 'demo'
                      ? 'Try it with a demo account of your own'
                      : mode === 'signin'
                        ? 'Sign in with your institutional account'
                        : 'Register a researcher account'}
                  </div>
                </div>
              </div>
              <SegmentedControl
                ariaLabel="Authentication mode"
                size="sm"
                value={mode}
                onChange={(nextMode) => {
                  setMode(nextMode);
                  setError('');
                  setNotice('');
                }}
                options={
                  demo.enabled
                    ? [
                        { value: 'demo', label: 'Start a demo' },
                        { value: 'signin', label: 'Sign In' },
                      ]
                    : [
                        { value: 'signin', label: 'Sign In' },
                        { value: 'signup', label: 'Create Account' },
                      ]
                }
              />
            </div>

            {notice && (
              <div
                className="fade-in"
                style={{
                  padding: 'var(--space-3) var(--space-4)',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--success-bg)',
                  color: 'var(--success)',
                  fontSize: 'var(--text-sm)',
                  marginBottom: 'var(--space-4)',
                }}
              >
                {notice}
              </div>
            )}

            {mode === 'demo' ? (
              <DemoStart />
            ) : (
              <>
                <label style={{ display: 'block', marginBottom: 'var(--space-4)' }}>
                  <span style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 600, marginBottom: 'var(--space-2)' }}>
                    Institutional Email
                  </span>
                  <input
                    type="email"
                    placeholder="researcher@university.edu"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setError('');
                    }}
                    className="ema-input"
                    autoComplete="email"
                    autoFocus
                  />
                </label>

                <label style={{ display: 'block', marginBottom: 'var(--space-3)' }}>
                  <span style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 600, marginBottom: 'var(--space-2)' }}>
                    Password
                  </span>
                  <div style={{ position: 'relative' }}>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      placeholder={mode === 'signup' ? `Minimum ${PASSWORD_MIN_LENGTH} characters` : 'Enter password'}
                      minLength={mode === 'signup' ? PASSWORD_MIN_LENGTH : undefined}
                      autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        setError('');
                      }}
                      className="ema-input"
                      style={{ paddingRight: 'var(--space-12)' }}
                    />
                    <button
                      type="button"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setShowPassword((v) => !v)}
                      style={{
                        position: 'absolute',
                        right: '0.75rem',
                        top: '50%',
                        transform: 'translateY(-50%)',
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--foreground-muted)',
                        cursor: 'pointer',
                        display: 'flex',
                        padding: 'var(--space-1)',
                      }}
                    >
                      {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </div>
                </label>

                {mode === 'signin' && (
                  <button
                    type="button"
                    onClick={handleForgotPassword}
                    disabled={loading}
                    style={{
                      alignSelf: 'flex-start',
                      background: 'transparent',
                      border: 'none',
                      padding: 0,
                      marginBottom: 'var(--space-2)',
                      color: 'var(--primary)',
                      fontSize: 'var(--text-sm)',
                      fontWeight: 500,
                      cursor: 'pointer',
                    }}
                  >
                    Forgot password?
                  </button>
                )}

                {error && (
                  <p
                    role="alert"
                    className="fade-in"
                    style={{
                      color: 'var(--danger)',
                      fontSize: 'var(--text-sm)',
                      margin: 'var(--space-1) 0 var(--space-3)',
                      fontWeight: 500,
                    }}
                  >
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="btn btn-primary"
                  style={{ width: '100%', padding: 'var(--space-3) var(--space-5)', marginTop: 'var(--space-3)', fontSize: 'var(--text-md)' }}
                >
                  <span>{loading ? 'Authenticating...' : mode === 'signin' ? 'Sign In' : 'Create Account'}</span>
                  {!loading && <ArrowRight size={16} />}
                </button>
              </>
            )}
          </form>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
