'use client';

import { useState, useEffect } from 'react';
import { ShieldCheck, Lock, Eye, EyeOff, ArrowRight, Building2 } from 'lucide-react';
import { supabase } from '@/utils/supabase';
import BrandMark from '@/components/BrandMark/BrandMark';
import { brand } from '@/config/brand';

const DEMO_SSO_ROLES = [
  { role: 'pi', label: 'Principal Investigator (PI)', email: 'pi@university.edu' },
  { role: 'institution_admin', label: 'Institution Admin', email: 'admin@university.edu' },
  { role: 'researcher', label: 'Researcher / Coordinator', email: 'researcher@university.edu' },
  { role: 'ra', label: 'Research Assistant (RA)', email: 'ra@university.edu' },
  { role: 'data_manager', label: 'Data Manager', email: 'datamanager@university.edu' },
  { role: 'clinical_monitor', label: 'Clinical Monitor', email: 'clinical@university.edu' },
];

export default function AuthGate({ children }: { children: React.ReactNode }) {
  const [authenticated, setAuthenticated] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(true);
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [notice, setNotice] = useState('');
  const [ssoOpen, setSsoOpen] = useState(false);
  const [ssoDomain, setSsoDomain] = useState('helsinki.fi');
  const isLocalMock =
    typeof process !== 'undefined' &&
    (process.env.NEXT_PUBLIC_SUPABASE_URL || '').includes('127.0.0.1');

  const handleInstitutionalSSO = async () => {
    const domain = ssoDomain.trim().toLowerCase();
    if (!domain) {
      setError('Enter your university domain (e.g. helsinki.fi or university.edu).');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const { data, error: ssoError } = await supabase.auth.signInWithSSO({ domain });
      if (ssoError) {
        setError(ssoError.message);
      } else if (data?.url) {
        window.location.href = data.url;
      } else {
        setNotice('SSO redirect initiated. Complete sign-in with your institution IdP.');
      }
    } catch {
      setError('SAML 2.0 / eduGAIN SSO is not configured on this Supabase project yet. Use Demo SSO below to test roles locally.');
    } finally {
      setLoading(false);
    }
  };

  const handleDemoSSORole = async (demoEmail: string, demoRole: string) => {
    if (!isLocalMock) return;
    setLoading(true);
    setError('');
    try {
      const { data, error: err } = await supabase.auth.signInWithPassword({
        email: demoEmail,
        password: 'demo-sso-password',
      });
      if (err) {
        setError(err.message);
      } else if (data.session) {
        if (typeof window !== 'undefined') {
          localStorage.setItem('ema_demo_sso_role', demoRole);
        }
        setAuthenticated(true);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) {
        setAuthenticated(true);
      }
      setChecking(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setAuthenticated(Boolean(session));
    });

    return () => subscription.unsubscribe();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setError('Please enter both your institutional email and password.');
      return;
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
          setAuthenticated(true);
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
        setAuthenticated(true);
      }
    } catch {
      setError('Could not connect to the authentication server. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  if (checking) return null;

  if (!authenticated) {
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
            style={{
              borderRadius: 'var(--radius-xl)',
              padding: 'var(--space-12)',
              color: 'var(--primitive-white)',
              background:
                'var(--gradient-hero)',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              minHeight: '440px',
              boxShadow: 'var(--shadow)',
            }}
          >
            <div>
              <div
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
                {brand.organizationName}. Design longitudinal EMA protocols, monitor participant adherence in real time, and export research-ready datasets with automatic codebooks.
              </p>
            </div>

            <div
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
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', marginBottom: 'var(--space-6)' }}>
              <BrandMark size={32} />
              <div>
                <div style={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: 'var(--text-lg)' }}>
                  Researcher Portal
                </div>
                <div style={{ fontSize: 'var(--text-sm)', color: 'var(--foreground-muted)' }}>
                  {mode === 'signin' ? 'Sign in with your institutional account' : 'Register a researcher account'}
                </div>
              </div>
            </div>

            {notice && (
              <div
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
                  placeholder={mode === 'signup' ? 'Minimum 10 characters' : 'Enter password'}
                  minLength={mode === 'signup' ? 10 : undefined}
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

            {error && (
              <p
                role="alert"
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
              <span>{loading ? 'Authenticating...' : mode === 'signin' ? 'Log In' : 'Create Account'}</span>
              {!loading && <ArrowRight size={16} />}
            </button>

            <button
              type="button"
              onClick={() => {
                setMode(mode === 'signin' ? 'signup' : 'signin');
                setError('');
                setNotice('');
              }}
              style={{
                marginTop: 'var(--space-4)',
                background: 'none',
                border: 'none',
                color: 'var(--foreground-muted)',
                cursor: 'pointer',
                fontSize: 'var(--text-sm)',
                fontWeight: 500,
                textDecoration: 'underline',
              }}
            >
              {mode === 'signin' ? 'No account yet? Create a researcher account' : 'Already registered? Sign in'}
            </button>

            <div style={{ marginTop: 'var(--space-5)', paddingTop: 'var(--space-4)', borderTop: '1px solid var(--border-subtle)' }}>
              <button
                type="button"
                className="btn"
                onClick={() => setSsoOpen((v) => !v)}
                style={{ width: '100%', justifyContent: 'center' }}
              >
                <Building2 size={16} />
                <span>Haka / eduGAIN / Entra ID (SAML 2.0 SSO)</span>
              </button>

              {ssoOpen && (
                <div style={{ marginTop: 'var(--space-3)', display: 'grid', gap: 'var(--space-2)' }}>
                  <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
                    <input
                      type="text"
                      className="ema-input"
                      value={ssoDomain}
                      onChange={(e) => setSsoDomain(e.target.value)}
                      placeholder="university.edu"
                      aria-label="University SSO domain"
                    />
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={handleInstitutionalSSO}
                      disabled={loading}
                    >
                      SSO
                    </button>
                  </div>

                  {isLocalMock && (
                    <div
                      style={{
                        background: 'var(--surface-muted)',
                        borderRadius: 'var(--radius-md)',
                        padding: 'var(--space-3)',
                        fontSize: 'var(--text-sm)',
                      }}
                    >
                      <div style={{ fontWeight: 600, marginBottom: 'var(--space-2)', color: 'var(--foreground-muted)' }}>
                        Local Prototype — Quick Demo University SSO by Role:
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-1)' }}>
                        {DEMO_SSO_ROLES.map((item) => (
                          <button
                            key={item.role}
                            type="button"
                            className="btn"
                            style={{ padding: 'var(--space-1) var(--space-2)', fontSize: 'var(--text-xs)' }}
                            onClick={() => handleDemoSSORole(item.email, item.role)}
                          >
                            {item.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </form>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
