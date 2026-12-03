'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LogOut,
  Copy,
  Check,
  Sun,
  Moon,
  Monitor,
  AlertTriangle,
  HelpCircle,
  Settings,
  X,
  Rocket,
  CheckCircle2,
  ArrowUpRight,
  Smartphone,
  Sparkles,
  SlidersHorizontal,
  Bell,
  History,
  User,
} from 'lucide-react';
import { supabase } from '@/utils/supabase';
import { useStudy } from '@/components/StudyContext/StudyContext';
import BrandMark from '@/components/BrandMark/BrandMark';
import { useFeedback } from '@/components/UI/FeedbackProvider';
import { usePageHelp } from '@/components/UI/PageHelpContext';
import { brand } from '@/config/brand';
import {
  DEFAULT_SETTINGS,
  TIMEZONE_OPTIONS,
  applyVisualSettings,
  loadResearcherSettings,
  saveResearcherSettings,
  type ResearcherSettings,
} from '@/utils/userSettings';
import styles from './Sidebar.module.css';

const navItems = [
  { href: '/', label: 'Overview' },
  { href: '/protocols', label: 'Studies' },
  { href: '/surveys', label: 'Surveys' },
  { href: '/schedules', label: 'Scheduling' },
  { href: '/participants', label: 'Participants' },
  { href: '/chat', label: 'Messages' },
  { href: '/export', label: 'Data Export' },
  { href: '/activity', label: 'Activity Log' },
  { href: '/compliance', label: 'IT & GDPR Pack' },
];

export default function Sidebar() {
  const pathname = usePathname();
  const [unreadCount, setUnreadCount] = useState(0);
  const [openSafetyAlerts, setOpenSafetyAlerts] = useState(0);
  const [copiedCode, setCopiedCode] = useState(false);
  const [settings, setSettings] = useState<ResearcherSettings>(() =>
    typeof window !== 'undefined' ? loadResearcherSettings() : DEFAULT_SETTINGS
  );
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [notifPermission, setNotifPermission] = useState<string>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'default'
  );
  const [openMenuState, setOpenMenuState] = useState<{ menu: 'help' | 'settings'; path: string } | null>(null);
  const openMenu = openMenuState && openMenuState.path === pathname ? openMenuState.menu : null;
  const setOpenMenu = (next: 'help' | 'settings' | null | ((prev: 'help' | 'settings' | null) => 'help' | 'settings' | null)) => {
    setOpenMenuState((prev) => {
      const current = prev && prev.path === pathname ? prev.menu : null;
      const resolved = typeof next === 'function' ? next(current) : next;
      return resolved ? { menu: resolved, path: pathname } : null;
    });
  };
  const actionsRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const { activeStudy, setActiveStudy, studies, error, retry } = useStudy();
  const { toast } = useFeedback();
  const { guide, launchpad } = usePageHelp();

  // On narrow screens the pill row scrolls: keep the current page's pill in view.
  useEffect(() => {
    const el = navRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
    el?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [pathname]);

  useEffect(() => {
    applyVisualSettings(settings);
  }, [settings]);

  useEffect(() => {
    let cancelled = false;
    supabase.auth.getUser().then(({ data }) => {
      if (!cancelled) setUserEmail(data.user?.email || null);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Re-apply when OS color scheme changes in 'system' mode
  useEffect(() => {
    if (settings.theme !== 'system' || typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyVisualSettings(settings);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [settings]);

  const updateSetting = <K extends keyof ResearcherSettings>(key: K, value: ResearcherSettings[K]) => {
    setSettings((prev) => {
      const next = { ...prev, [key]: value };
      saveResearcherSettings(next);
      applyVisualSettings(next);
      return next;
    });
  };

  const requestDesktopNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      toast('Browser notifications are not supported on this device.', 'info');
      return;
    }
    const perm = await Notification.requestPermission();
    setNotifPermission(perm);
    if (perm === 'granted') {
      toast('Desktop alerts enabled for incoming participant messages.', 'success');
    } else if (perm === 'denied') {
      toast('Notifications are blocked in your browser settings.', 'info');
    }
  };

  // Close popovers on outside click or Escape
  useEffect(() => {
    if (!openMenu) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (actionsRef.current && !actionsRef.current.contains(e.target as Node)) {
        setOpenMenuState(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuState(null);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenu]);

  const activeStudyId = activeStudy?.id ?? null;

  useEffect(() => {
    let cancelled = false;
    async function fetchUnread() {
      if (!activeStudyId) {
        if (!cancelled) setUnreadCount(0);
        return;
      }
      const { count } = await supabase
        .from('chat_messages')
        .select('id, participants!inner(study_id)', { count: 'exact', head: true })
        .eq('participants.study_id', activeStudyId)
        .eq('sender_type', 'participant')
        .eq('is_read', false);

      if (!cancelled && count !== null) setUnreadCount(count);
    }

    fetchUnread();

    const channel = supabase
      .channel(`global_unread_${activeStudyId ?? 'none'}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'chat_messages', filter: 'sender_type=eq.participant' },
        () => fetchUnread()
      )
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [pathname, activeStudyId]);

  useEffect(() => {
    let cancelled = false;
    async function fetchSafetyAlerts() {
      if (!activeStudyId) {
        if (!cancelled) setOpenSafetyAlerts(0);
        return;
      }
      const { count } = await supabase
        .from('safety_alerts')
        .select('*', { count: 'exact', head: true })
        .eq('study_id', activeStudyId)
        .eq('status', 'open');
      if (!cancelled && count !== null) setOpenSafetyAlerts(count);
    }

    fetchSafetyAlerts();
    const timer = activeStudyId ? setInterval(fetchSafetyAlerts, 10000) : null;
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
  }, [activeStudyId, pathname]);

  const handleCopyClinicCode = async () => {
    if (!activeStudy?.clinic_code) return;
    try {
      await navigator.clipboard.writeText(activeStudy.clinic_code);
      setCopiedCode(true);
      toast(`Copied study join code ${activeStudy.clinic_code}`, 'success');
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      toast(`Study join code: ${activeStudy.clinic_code}`, 'info');
    }
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
  };

  return (
    <header className={styles.shellHeader}>
      <div className={styles.topRow}>
        {/* Brand Identity + Compact Single-Line Study Context Selector Pill */}
        <div className={styles.brandCluster}>
          <Link href="/" className={styles.brandLink}>
            <BrandMark size={30} />
            <div className={styles.brandText}>
              <span className={styles.brandName}>{brand.appName}</span>
            </div>
          </Link>

          {studies.length > 0 && (
            <div className={styles.studySelectorPill}>
              <select
                aria-label="Active Protocol Context"
                value={activeStudy?.id || ''}
                onChange={(e) => {
                  const s = studies.find((st) => st.id === e.target.value);
                  setActiveStudy(s || null);
                }}
                className={styles.studySelect}
              >
                <option value="">— No study selected —</option>
                {studies.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              {activeStudy?.clinic_code && (
                <button
                  type="button"
                  onClick={handleCopyClinicCode}
                  className={styles.clinicCodeBtn}
                  title="Copy participant join code"
                >
                  <span>{activeStudy.clinic_code}</span>
                  {copiedCode ? <Check size={12} /> : <Copy size={12} />}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Center Floating Pill Navigation (CoreFlow Aesthetic) */}
        <nav ref={navRef} className={styles.pillNav} aria-label="Primary">
          {navItems.map((item) => {
            const isActive =
              pathname === item.href || (item.href !== '/' && pathname?.startsWith(item.href));

            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isActive ? 'page' : undefined}
                className={`${styles.navPill} ${isActive ? styles.navPillActive : ''}`}
              >
                <span>{item.label}</span>
                {item.href === '/participants' && openSafetyAlerts > 0 && (
                  <span
                    title={`${openSafetyAlerts} open clinical safety alert${openSafetyAlerts === 1 ? '' : 's'}`}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 'var(--space-1)',
                      marginLeft: 'var(--space-1)',
                      color: 'var(--danger)',
                      fontWeight: 700,
                      fontSize: 'var(--text-xs)',
                    }}
                  >
                    <AlertTriangle size={14} color="var(--danger)" fill="var(--danger-bg)" />
                    <span>{openSafetyAlerts}</span>
                  </span>
                )}
                {item.href === '/chat' && settings.showUnreadBadge && unreadCount > 0 && (
                  <span className={styles.unreadDot}>{unreadCount}</span>
                )}
              </Link>
            );
          })}
        </nav>

        {/* Right Actions: Help (?) Circle + Settings Circle + Log Out Pill */}
        <div className={styles.actionsCluster} ref={actionsRef}>
          <button
            type="button"
            onClick={() => setOpenMenu((m) => (m === 'help' ? null : 'help'))}
            className={`${styles.iconPill} ${openMenu === 'help' ? styles.iconPillActive : ''}`}
            aria-label="Page guide & quickstart"
            aria-expanded={openMenu === 'help'}
            title="Guide & 4-step quickstart"
          >
            <HelpCircle size={17} />
          </button>

          <button
            type="button"
            onClick={() => setOpenMenu((m) => (m === 'settings' ? null : 'settings'))}
            className={`${styles.iconPill} ${openMenu === 'settings' ? styles.iconPillActive : ''}`}
            aria-label="Settings"
            aria-expanded={openMenu === 'settings'}
            title="Settings"
          >
            <Settings size={16} />
          </button>

          <button type="button" onClick={handleSignOut} className={styles.logoutPill}>
            <span>Log Out</span>
            <LogOut size={15} />
          </button>

          {/* Help (?) Popover: 4-Step Launchpad + Current Page Guide */}
          {openMenu === 'help' && (
            <div role="dialog" aria-label="Guide and quickstart" className={styles.helpPopover}>
              <div className={styles.popoverHeader}>
                <div className={styles.popoverTitleRow}>
                  <HelpCircle size={16} style={{ color: 'var(--accent-sage-deep)' }} />
                  <strong>Guide &amp; Quickstart</strong>
                </div>
                <button
                  type="button"
                  onClick={() => setOpenMenu(null)}
                  className={styles.popoverClose}
                  aria-label="Close guide"
                >
                  <X size={15} />
                </button>
              </div>

              <div className={styles.popoverScroll}>
                {launchpad && (
                  <section className={styles.launchpadSection}>
                    <div className={styles.launchpadHead}>
                      <div className={styles.launchpadTitleRow}>
                        <Rocket size={15} style={{ color: 'var(--accent-sage-deep)' }} />
                        <strong>How to launch your study in {launchpad.totalCount} steps</strong>
                      </div>
                      <span className={styles.launchpadCount}>
                        {launchpad.readyCount}/{launchpad.totalCount}
                      </span>
                    </div>

                    <div className={styles.launchpadSteps}>
                      {launchpad.steps.map((item) => (
                        <Link
                          key={item.step}
                          href={item.href}
                          onClick={() => setOpenMenu(null)}
                          className={`${styles.launchpadStep} ${item.done ? styles.launchpadStepDone : ''}`}
                        >
                          <div className={styles.launchpadStepTop}>
                            {item.done ? (
                              <CheckCircle2 size={15} style={{ color: 'var(--accent-sage-deep)', flexShrink: 0 }} />
                            ) : (
                              <span className={styles.stepCircle}>{item.step}</span>
                            )}
                            <span className={styles.stepTitle}>{item.title}</span>
                            <ArrowUpRight size={13} style={{ marginLeft: 'auto', opacity: 0.55 }} />
                          </div>
                          <p className={styles.stepDesc}>{item.desc}</p>
                        </Link>
                      ))}
                    </div>

                    {launchpad.onTestParticipant && (
                      <button
                        type="button"
                        onClick={() => {
                          launchpad.onTestParticipant?.();
                          setOpenMenu(null);
                        }}
                        disabled={launchpad.launchingTest}
                        className="btn"
                        style={{ width: '100%', marginTop: 'var(--space-3)', fontSize: 'var(--text-sm)', padding: 'var(--space-2) var(--space-4)' }}
                      >
                        <Smartphone size={14} />
                        <span>{launchpad.launchingTest ? 'Opening...' : 'Test as Participant'}</span>
                      </button>
                    )}
                  </section>
                )}

                {guide ? (
                  <section className={styles.guideSection}>
                    <h4 className={styles.guideHeading}>{guide.title}</h4>
                    <p className={styles.guideSummary}>{guide.summary}</p>
                    {guide.examples && guide.examples.length > 0 && (
                      <div className={styles.guideExamples}>
                        {guide.examples.map((ex, idx) => (
                          <div key={idx} className={styles.guideExampleCard}>
                            <div className={styles.guideExampleLabel}>{ex.label}</div>
                            <div className={styles.guideExampleText}>{ex.text}</div>
                          </div>
                        ))}
                      </div>
                    )}
                    {guide.tip && (
                      <div className={styles.guideTip}>
                        <Sparkles size={14} style={{ flexShrink: 0, marginTop: '2px' }} />
                        <span>{guide.tip}</span>
                      </div>
                    )}
                  </section>
                ) : (
                  !launchpad && (
                    <p className={styles.guideSummary} style={{ margin: 0 }}>
                      Use the top navigation to switch between Overview, Studies, Surveys, Scheduling, Participants, Messages, Data Export, and Activity Log.
                    </p>
                  )
                )}
              </div>
            </div>
          )}

          {/* Settings Popover */}
          {openMenu === 'settings' && (
            <div role="dialog" aria-label="Settings" className={styles.settingsPopover}>
              <div className={styles.popoverHeader}>
                <div className={styles.popoverTitleRow}>
                  <Settings size={15} style={{ color: 'var(--accent-sage-deep)' }} />
                  <strong>Settings</strong>
                </div>
                <button
                  type="button"
                  onClick={() => setOpenMenu(null)}
                  className={styles.popoverClose}
                  aria-label="Close settings"
                >
                  <X size={15} />
                </button>
              </div>

              <div className={styles.settingsScroll}>
                {/* 1. Appearance */}
                <div className={styles.settingsGroup}>
                  <span className={styles.settingsLabel}>Appearance</span>
                  <div className={styles.themeSegment3}>
                    <button
                      type="button"
                      onClick={() => updateSetting('theme', 'light')}
                      className={`${styles.themeOption} ${settings.theme === 'light' ? styles.themeOptionActive : ''}`}
                    >
                      <Sun size={13} />
                      <span>Light</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => updateSetting('theme', 'dark')}
                      className={`${styles.themeOption} ${settings.theme === 'dark' ? styles.themeOptionActive : ''}`}
                    >
                      <Moon size={13} />
                      <span>Dark</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => updateSetting('theme', 'system')}
                      className={`${styles.themeOption} ${settings.theme === 'system' ? styles.themeOptionActive : ''}`}
                    >
                      <Monitor size={13} />
                      <span>System</span>
                    </button>
                  </div>

                  <div className={styles.themeSegment} style={{ marginTop: 'var(--space-1)' }}>
                    <button
                      type="button"
                      onClick={() => updateSetting('density', 'comfortable')}
                      className={`${styles.themeOption} ${settings.density === 'comfortable' ? styles.themeOptionActive : ''}`}
                    >
                      <span>Comfortable</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => updateSetting('density', 'compact')}
                      className={`${styles.themeOption} ${settings.density === 'compact' ? styles.themeOptionActive : ''}`}
                    >
                      <span>Compact</span>
                    </button>
                  </div>
                </div>

                {/* 2. Research & Data Preferences */}
                <div className={styles.settingsGroup}>
                  <span className={styles.settingsLabel}>Research &amp; Timezone</span>
                  <select
                    aria-label="Study display timezone"
                    value={settings.timezone}
                    onChange={(e) => {
                      updateSetting('timezone', e.target.value);
                      toast(`Display timezone set to ${e.target.value}`, 'info');
                    }}
                    className={styles.settingsSelect}
                  >
                    {TIMEZONE_OPTIONS.map((tz) => (
                      <option key={tz.value} value={tz.value}>
                        {tz.label}
                      </option>
                    ))}
                  </select>

                  <div className={styles.settingsInlineRow}>
                    <span className={styles.settingsRowText}>Clock format</span>
                    <div className={styles.miniSegment}>
                      <button
                        type="button"
                        onClick={() => updateSetting('timeFormat', '24h')}
                        className={`${styles.miniSegBtn} ${settings.timeFormat === '24h' ? styles.miniSegBtnActive : ''}`}
                      >
                        24h
                      </button>
                      <button
                        type="button"
                        onClick={() => updateSetting('timeFormat', '12h')}
                        className={`${styles.miniSegBtn} ${settings.timeFormat === '12h' ? styles.miniSegBtnActive : ''}`}
                      >
                        12h
                      </button>
                    </div>
                  </div>

                  <label className={styles.settingsToggleRow}>
                    <span className={styles.settingsRowText}>Exclude test accounts from exports</span>
                    <input
                      type="checkbox"
                      checked={settings.excludeTestByDefault}
                      onChange={(e) => updateSetting('excludeTestByDefault', e.target.checked)}
                      className={styles.settingsCheckbox}
                    />
                  </label>
                </div>

                {/* 3. Notifications */}
                <div className={styles.settingsGroup}>
                  <span className={styles.settingsLabel}>Notifications</span>
                  <label className={styles.settingsToggleRow}>
                    <span className={styles.settingsRowText}>Show unread message badge</span>
                    <input
                      type="checkbox"
                      checked={settings.showUnreadBadge}
                      onChange={(e) => updateSetting('showUnreadBadge', e.target.checked)}
                      className={styles.settingsCheckbox}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={requestDesktopNotifications}
                    className={styles.settingsActionBtn}
                  >
                    <Bell size={14} />
                    <span>
                      {notifPermission === 'granted'
                        ? 'Desktop alerts enabled'
                        : notifPermission === 'denied'
                        ? 'Desktop alerts blocked'
                        : 'Enable desktop alerts'}
                    </span>
                  </button>
                </div>

                {/* 4. Account & Study Shortcuts */}
                <div className={styles.settingsGroup}>
                  <span className={styles.settingsLabel}>Account &amp; Study</span>
                  {userEmail && (
                    <div className={styles.accountBadge}>
                      <User size={13} style={{ flexShrink: 0, opacity: 0.7 }} />
                      <span className={styles.accountEmail}>{userEmail}</span>
                    </div>
                  )}
                  {activeStudy && (
                    <Link
                      href={`/protocols/${activeStudy.id}?tab=texts`}
                      onClick={() => setOpenMenu(null)}
                      className={styles.settingsLink}
                    >
                      <SlidersHorizontal size={14} />
                      <span>Study Settings &amp; Consent</span>
                      <ArrowUpRight size={13} style={{ marginLeft: 'auto', opacity: 0.55 }} />
                    </Link>
                  )}
                  <Link
                    href="/activity"
                    onClick={() => setOpenMenu(null)}
                    className={styles.settingsLink}
                  >
                    <History size={14} />
                    <span>Audit &amp; Activity Log</span>
                    <ArrowUpRight size={13} style={{ marginLeft: 'auto', opacity: 0.55 }} />
                  </Link>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className={styles.errorBanner}>
          <AlertTriangle size={16} />
          <span>{error}</span>
          <button type="button" onClick={retry} className="btn" style={{ padding: 'var(--space-1) var(--space-3)', fontSize: 'var(--text-sm)' }}>
            Try again
          </button>
        </div>
      )}
    </header>
  );
}
