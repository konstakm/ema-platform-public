'use client';

import { useEffect, useState } from 'react';
import { CreditCard, ExternalLink } from 'lucide-react';
import { supabase } from '@/utils/supabase';
import { formatDate } from '@/utils/format';
import { SkeletonBlock } from '@/components/UI/Skeleton';

interface PlanInfo {
  id: string;
  name: string;
  description?: string | null;
  max_studies: number | null;
  max_participants: number | null;
  payment_link_url?: string | null;
}

interface BillingStatus {
  enabled: boolean;
  unlimited: boolean;
  active: boolean;
  plan: PlanInfo | null;
  status: string | null;
  current_period_end: string | null;
  studies_used: number;
  customer_portal_url: string | null;
  plans: PlanInfo[];
}

const STATUS_WORDS: Record<string, string> = {
  trialing: 'Trial',
  active: 'Active',
  past_due: 'Payment overdue',
  canceled: 'Cancelled',
  unpaid: 'Unpaid',
  incomplete: 'Payment not completed',
  incomplete_expired: 'Payment not completed',
  paused: 'Paused',
};

// e.g. "1 study", "3 studies", "Unlimited studies"
const limit = (n: number | null, one: string, many: string) =>
  n === null ? `Unlimited ${many}` : `${n} ${n === 1 ? one : many}`;

// The Stripe Payment Link with the account's id, so the payment is matched to
// this account, and its email filled in.
function checkoutUrl(link: string, userId: string, email: string | null) {
  const url = new URL(link);
  url.searchParams.set('client_reference_id', userId);
  if (email) url.searchParams.set('prefilled_email', email);
  return url.toString();
}

export default function AccountPage() {
  const [billing, setBilling] = useState<BillingStatus | null>(null);
  const [user, setUser] = useState<{ id: string; email: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([supabase.rpc('billing_status'), supabase.auth.getUser()]).then(([b, u]) => {
      if (cancelled) return;
      if (b.error) setError('Could not load your plan. Reload the page to try again.');
      else setBilling(b.data as BillingStatus);
      if (u.data.user) setUser({ id: u.data.user.id, email: u.data.user.email ?? null });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const card: React.CSSProperties = { padding: 'var(--space-6)', marginBottom: 'var(--space-5)' };

  return (
    <div className="page-enter" style={{ maxWidth: 880 }}>
      <header style={{ marginBottom: 'var(--space-6)' }}>
        <h1 style={{ margin: 0, fontSize: 'var(--text-2xl)' }}>Plan and billing</h1>
        <p className="prose" style={{ margin: 'var(--space-1) 0 0', color: 'var(--foreground-muted)', fontSize: 'var(--text-md)' }}>
          Your plan sets how many studies you can run and how many participants each study can take.
        </p>
      </header>

      {error && (
        <div className="bento-card" role="alert" style={card}>
          {error}
        </div>
      )}

      {!billing && !error && (
        <div className="bento-card" style={{ ...card, display: 'grid', gap: 'var(--space-3)' }}>
          <SkeletonBlock height="28px" />
          <SkeletonBlock height="60px" />
        </div>
      )}

      {billing && !billing.enabled && (
        <div className="bento-card" style={card}>
          <h2 style={{ marginTop: 0 }}>No billing on this installation</h2>
          <p style={{ marginBottom: 0, color: 'var(--foreground-muted)' }}>
            This installation has no plans or limits. Its administrator decides who can create studies.
          </p>
        </div>
      )}

      {billing && billing.enabled && billing.unlimited && (
        <div className="bento-card" style={card}>
          <h2 style={{ marginTop: 0 }}>Unlimited account</h2>
          <p style={{ marginBottom: 0, color: 'var(--foreground-muted)' }}>
            Your account was set up by the service&apos;s administrators and has no plan limits.
          </p>
        </div>
      )}

      {billing && billing.enabled && !billing.unlimited && (
        <>
          <section className="bento-card" style={card} aria-label="Your plan">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--space-4)', flexWrap: 'wrap' }}>
              <div>
                <h2 style={{ margin: 0 }}>{billing.plan?.name ?? 'No plan yet'}</h2>
                <p style={{ margin: 'var(--space-1) 0 0', color: 'var(--foreground-muted)' }}>
                  {billing.status ? STATUS_WORDS[billing.status] ?? billing.status : 'Choose a plan below to create studies.'}
                  {billing.current_period_end && billing.active
                    ? ` · renews or ends on ${formatDate(billing.current_period_end)}`
                    : ''}
                </p>
              </div>
              {billing.customer_portal_url && billing.status && (
                <a className="btn" href={billing.customer_portal_url} target="_blank" rel="noopener noreferrer">
                  <CreditCard size={16} aria-hidden="true" />
                  <span>Manage plan, payment and invoices</span>
                  <ExternalLink size={14} aria-hidden="true" />
                </a>
              )}
            </div>
            {billing.plan && (
              <p style={{ marginBottom: 0 }}>
                {billing.studies_used} of {billing.plan.max_studies ?? 'unlimited'} studies in use ·{' '}
                {limit(billing.plan.max_participants, 'participant per study', 'participants per study')}
              </p>
            )}
            {billing.status && !billing.active && (
              <p style={{ marginBottom: 0, color: 'var(--foreground-muted)' }}>
                Your studies and their data are kept, and you can export them. To create studies or take new
                participants, choose a plan again.
              </p>
            )}
          </section>

          {!billing.active && billing.plans.length > 0 && (
            <section aria-label="Plans" style={{ display: 'grid', gap: 'var(--space-4)', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
              {billing.plans.map((plan) => (
                <div key={plan.id} className="bento-card" style={{ padding: 'var(--space-5)', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
                  <h3 style={{ margin: 0 }}>{plan.name}</h3>
                  {plan.description && <p style={{ margin: 0, color: 'var(--foreground-muted)' }}>{plan.description}</p>}
                  <p style={{ margin: 0 }}>
                    {limit(plan.max_studies, 'study', 'studies')} · {limit(plan.max_participants, 'participant per study', 'participants per study')}
                  </p>
                  {plan.payment_link_url && user ? (
                    <a
                      className="btn btn-primary"
                      style={{ marginTop: 'auto', justifyContent: 'center' }}
                      href={checkoutUrl(plan.payment_link_url, user.id, user.email)}
                    >
                      Choose {plan.name}
                    </a>
                  ) : (
                    <p style={{ margin: 'auto 0 0', fontSize: 'var(--text-sm)', color: 'var(--foreground-muted)' }}>
                      Contact us to choose this plan.
                    </p>
                  )}
                </div>
              ))}
            </section>
          )}
          {!billing.active && (
            <p style={{ fontSize: 'var(--text-sm)', color: 'var(--foreground-muted)' }}>
              Payments are handled by Stripe. After paying, come back to this page: your plan is active within a
              minute.
            </p>
          )}
        </>
      )}
    </div>
  );
}
