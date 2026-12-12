'use client';

import Link from 'next/link';
import { Sun, Moon, Monitor, Settings, X, ArrowUpRight, SlidersHorizontal, Bell, History, User } from 'lucide-react';
import { useState } from 'react';
import { useFeedback } from '@/components/UI/FeedbackProvider';
import { SegmentedControl } from '@/components/UI/SegmentedControl';
import { Switch } from '@/components/UI/Switch';
import { PopoverRoot, PopoverTrigger, PopoverContent, PopoverClose } from '@/components/UI/Popover';
import { SelectField } from '@/components/UI/SelectField';
import { Tooltip } from '@/components/UI/Tooltip';
import { TIMEZONE_OPTIONS, type ResearcherSettings } from '@/utils/userSettings';
import styles from './Sidebar.module.css';

export function SettingsPopover({
  settings,
  updateSetting,
  userEmail,
  studyId,
}: {
  settings: ResearcherSettings;
  updateSetting: <K extends keyof ResearcherSettings>(key: K, value: ResearcherSettings[K]) => void;
  userEmail: string | null;
  studyId: string | null;
}) {
  const { toast } = useFeedback();
  const [open, setOpen] = useState(false);
  const [notifPermission, setNotifPermission] = useState<string>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'default'
  );

  const requestDesktopNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      toast('Browser notifications are not supported on this device.', 'info');
      return;
    }
    const perm = await Notification.requestPermission();
    setNotifPermission(perm);
    if (perm === 'granted') toast('Desktop alerts enabled for incoming participant messages.', 'success');
    else if (perm === 'denied') toast('Notifications are blocked in your browser settings.', 'info');
  };

  return (
    <PopoverRoot open={open} onOpenChange={setOpen}>
      <Tooltip label="Appearance & researcher settings">
        <PopoverTrigger className={styles.iconPill} aria-label="Settings">
          <Settings size={16} />
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent side="bottom" align="end" ariaLabel="Settings">
                  <div className={styles.settingsPopoverBody}>
                    <div className={styles.popoverHeader}>
                      <div className={styles.popoverTitleRow}>
                        <Settings size={15} style={{ color: 'var(--foreground)' }} />
                        <strong>Settings</strong>
                      </div>
                      <PopoverClose className={styles.popoverClose} aria-label="Close settings">
                        <X size={15} />
                      </PopoverClose>
                    </div>

                    <div className={styles.settingsScroll}>

                      <div className={styles.settingsGroup}>
                        <span className={styles.settingsLabel}>Appearance</span>
                        <SegmentedControl
                          ariaLabel="Color theme"
                          fullWidth
                          value={settings.theme}
                          onChange={(t) => updateSetting('theme', t)}
                          options={[
                            { value: 'light', label: 'Light', icon: <Sun size={13} /> },
                            { value: 'dark', label: 'Dark', icon: <Moon size={13} /> },
                            { value: 'system', label: 'System', icon: <Monitor size={13} /> },
                          ]}
                        />
                        <SegmentedControl
                          ariaLabel="Spacing"
                          fullWidth
                          value={settings.density}
                          onChange={(d) => updateSetting('density', d)}
                          options={[
                            { value: 'comfortable', label: 'Normal' },
                            { value: 'compact', label: 'Tight' },
                          ]}
                        />
                      </div>

                      <div className={styles.settingsGroup}>
                        <span className={styles.settingsLabel}>{'Research & Timezone'}</span>
                        <SelectField
                          ariaLabel="Study display timezone"
                          value={settings.timezone}
                          onValueChange={(tz) => {
                            updateSetting('timezone', tz);
                            toast(`Display timezone set to ${tz}`, 'info');
                          }}
                          options={TIMEZONE_OPTIONS.map((z) => ({ ...z, label: z.label }))}
                        />

                        <div className={styles.settingsInlineRow}>
                          <span className={styles.settingsRowText}>Clock format</span>
                          <SegmentedControl
                            ariaLabel="Clock format"
                            size="sm"
                            value={settings.timeFormat}
                            onChange={(fmt) => updateSetting('timeFormat', fmt)}
                            options={[
                              { value: '24h', label: '24h' },
                              { value: '12h', label: '12h' },
                            ]}
                          />
                        </div>

                        <label className={styles.settingsToggleRow}>
                          <span className={styles.settingsRowText}>Exclude test accounts from exports</span>
                          <Switch
                            ariaLabel="Exclude test accounts from exports"
                            checked={settings.excludeTestByDefault}
                            onCheckedChange={(checked) => updateSetting('excludeTestByDefault', checked)}
                          />
                        </label>
                      </div>

                      <div className={styles.settingsGroup}>
                        <span className={styles.settingsLabel}>Notifications</span>
                        <label className={styles.settingsToggleRow}>
                          <span className={styles.settingsRowText}>Show unread message badge</span>
                          <Switch
                            ariaLabel="Show unread message badge"
                            checked={settings.showUnreadBadge}
                            onCheckedChange={(checked) => updateSetting('showUnreadBadge', checked)}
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

                      <div className={styles.settingsGroup}>
                        <span className={styles.settingsLabel}>{'Account & Study'}</span>
                        {userEmail && (
                          <div className={styles.accountBadge}>
                            <User size={13} style={{ flexShrink: 0, opacity: 0.7 }} />
                            <span className={styles.accountEmail}>{userEmail}</span>
                          </div>
                        )}
                        {studyId && (
                          <Link
                            href={`/protocols/${studyId}?tab=texts`}
                            onClick={() => setOpen(false)}
                            className={styles.settingsLink}
                          >
                            <SlidersHorizontal size={14} />
                            <span>{'Study Settings & Consent'}</span>
                            <ArrowUpRight size={13} style={{ marginLeft: 'auto', opacity: 0.55 }} />
                          </Link>
                        )}
                        <Link
                          href="/activity"
                          onClick={() => setOpen(false)}
                          className={styles.settingsLink}
                        >
                          <History size={14} />
                          <span>{'Audit & Activity Log'}</span>
                          <ArrowUpRight size={13} style={{ marginLeft: 'auto', opacity: 0.55 }} />
                        </Link>
                      </div>
                    </div>
                  </div>
      </PopoverContent>
    </PopoverRoot>
  );
}
