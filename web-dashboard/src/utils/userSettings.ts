import { setDisplayPreferences } from '@/utils/format';

export type ThemePreference = 'light' | 'dark' | 'system';
export type DensityPreference = 'comfortable' | 'compact';
export type TimeFormatPreference = '24h' | '12h';

export interface ResearcherSettings {
  theme: ThemePreference;
  density: DensityPreference;
  timezone: string;
  timeFormat: TimeFormatPreference;
  excludeTestByDefault: boolean;
  showUnreadBadge: boolean;
}

const STORAGE_KEY = 'ema_researcher_settings_v1';

export const DEFAULT_SETTINGS: ResearcherSettings = {
  theme: 'light',
  density: 'comfortable',
  timezone: process.env.NEXT_PUBLIC_STUDY_TIMEZONE || 'Europe/Helsinki',
  timeFormat: '24h',
  excludeTestByDefault: true,
  showUnreadBadge: true,
};

const LISTED_ZONES = [
  { value: 'Europe/Helsinki', label: 'Helsinki (EET/EEST)' },
  { value: 'Europe/Stockholm', label: 'Stockholm (CET/CEST)' },
  { value: 'Europe/London', label: 'London (GMT/BST)' },
  { value: 'UTC', label: 'UTC (Coordinated Universal)' },
  { value: 'America/New_York', label: 'New York (ET)' },
  { value: 'America/Los_Angeles', label: 'Los Angeles (PT)' },
];

// Researchers outside the listed zones can still choose their own clock.
const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

export const TIMEZONE_OPTIONS =
  !deviceZone || LISTED_ZONES.some((z) => z.value === deviceZone)
    ? LISTED_ZONES
    : [...LISTED_ZONES, { value: deviceZone, label: `This computer (${deviceZone.replace(/_/g, ' ')})` }];

export function loadResearcherSettings(): ResearcherSettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    }
    // Migrate legacy ema_theme key if present
    const legacyTheme = localStorage.getItem('ema_theme') as ThemePreference | null;
    if (legacyTheme === 'light' || legacyTheme === 'dark') {
      return { ...DEFAULT_SETTINGS, theme: legacyTheme };
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_SETTINGS;
}

function applyTimeSettings(settings: ResearcherSettings) {
  setDisplayPreferences({ timeZone: settings.timezone, hour12: settings.timeFormat === '12h' });
}

// Stored time settings must be in place before the first date is drawn.
if (typeof window !== 'undefined') applyTimeSettings(loadResearcherSettings());

export function saveResearcherSettings(next: ResearcherSettings) {
  if (typeof window === 'undefined') return;
  applyTimeSettings(next);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    localStorage.setItem('ema_theme', next.theme === 'dark' ? 'dark' : 'light');
  } catch {
    // ignore storage errors
  }
}

export function applyVisualSettings(settings: ResearcherSettings) {
  if (typeof window === 'undefined') return;
  const resolvedTheme =
    settings.theme === 'system'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
      : settings.theme;
  const root = document.documentElement;
  if (root.getAttribute('data-theme') && root.getAttribute('data-theme') !== resolvedTheme) {
    root.classList.add('theme-transition');
    window.setTimeout(() => root.classList.remove('theme-transition'), 260);
  }
  root.setAttribute('data-theme', resolvedTheme);
  document.documentElement.setAttribute('data-density', settings.density);
}
