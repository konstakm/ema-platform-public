'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CreditCard, LogOut, User, UserCheck } from 'lucide-react';
import { supabase } from '@/utils/supabase';
import { signOutOnThisDevice } from '@/utils/session';
import { PopoverRoot, PopoverTrigger, PopoverContent } from '@/components/UI/Popover';
import { Tooltip } from '@/components/UI/Tooltip';
import { demo } from '@/config/demo';
import styles from './Sidebar.module.css';

export function AccountPopover({ userEmail }: { userEmail: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  // The Plan and billing link shows only on installations with billing on.
  const [billingOn, setBillingOn] = useState(false);
  // On a public demo, when this demo account and its studies will be deleted.
  const [demoEnds, setDemoEnds] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    supabase.rpc('billing_status').then(({ data }) => {
      if (!cancelled) setBillingOn(Boolean((data as { enabled?: boolean } | null)?.enabled));
    });
    if (demo.enabled) {
      supabase
        .from('demo_accounts')
        .select('expires_at')
        .maybeSingle()
        .then(({ data }) => {
          if (!cancelled && data?.expires_at) setDemoEnds(data.expires_at as string);
        });
    }
    return () => {
      cancelled = true;
    };
  }, []);

  const signOut = async (thenHome: boolean) => {
    setOpen(false);
    await signOutOnThisDevice();
    if (thenHome) router.push('/');
  };

  return (
    <PopoverRoot open={open} onOpenChange={setOpen}>
                <Tooltip label="Account & session options">
                  <PopoverTrigger className={styles.logoutPill} aria-label="Account and sign out">
                    <span className={styles.logoutLabel}>Sign out</span>
                    <LogOut size={15} />
                  </PopoverTrigger>
                </Tooltip>
                <PopoverContent side="bottom" align="end" ariaLabel="Account options">
                  <div className={styles.accountPopoverBody}>
                    <div className={styles.accountHeader}>
                      <span className={styles.accountAvatar} aria-hidden="true">
                        <User size={16} />
                      </span>
                      <div className={styles.accountMeta}>
                        <div className={styles.accountStatus}>
                          {demoEnds
                            ? `Demo account, deleted on ${new Date(demoEnds).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`
                            : 'Signed in'}
                        </div>
                        <div className={styles.accountEmailTitle}>
                          {userEmail || 'Researcher Session'}
                        </div>
                      </div>
                    </div>

                    {billingOn && (
                      <button
                        type="button"
                        onClick={() => {
                          setOpen(false);
                          router.push('/account');
                        }}
                        className={styles.accountActionBtn}
                      >
                        <span className={styles.accountActionTop}>
                          <CreditCard size={14} style={{ color: 'var(--foreground)' }} />
                          <span>Plan and billing</span>
                        </span>
                        <span className={styles.accountActionSub}>Your plan, its limits and invoices</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => signOut(true)}
                      className={styles.accountActionBtn}
                    >
                      <span className={styles.accountActionTop}>
                        <UserCheck size={14} style={{ color: 'var(--foreground)' }} />
                        <span>Change Profile / Switch Account</span>
                      </span>
                      <span className={styles.accountActionSub}>
                        Sign in with a different institutional account
                      </span>
                    </button>

                    <div className={styles.accountDivider} role="separator" />

                    <button
                      type="button"
                      onClick={() => signOut(false)}
                      className={styles.terracottaLogoutBtn}
                    >
                      <LogOut size={15} />
                      <span>Sign out</span>
                    </button>
                  </div>
                </PopoverContent>
    </PopoverRoot>
  );
}
