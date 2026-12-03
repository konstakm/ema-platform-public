import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Platform, useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { BRAND, type BrandPalette } from './brand';

export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedColorScheme = 'light' | 'dark';

export interface DynamicTenantTheme {
  brandName?: string;
  orgName?: string;
  primaryColor?: string;
  accentColor?: string;
  preset?: string;
}

export interface StudySafetyConfig {
  mode: 'anonymous_popup' | 'clinical_alert';
  crisisTitle_en?: string;
  crisisBody_en?: string;
  crisisTitle_fi?: string;
  crisisBody_fi?: string;
  crisisPhone?: string;
}

interface ThemeContextValue {
  brandName: string;
  orgName: string;
  primaryColor: string;
  accentColor: string;
  colorScheme: ResolvedColorScheme;
  isDark: boolean;
  themePreference: ThemePreference;
  colors: BrandPalette;
  chartColors: readonly string[];
  safetyConfig: StudySafetyConfig;
  setThemePreference: (next: ThemePreference) => Promise<void>;
  applyStudyTheme: (
    theme?: DynamicTenantTheme | null,
    safety?: StudySafetyConfig | null
  ) => Promise<void>;
  resetTheme: () => Promise<void>;
}

const THEME_STORAGE_KEY = 'ema_dynamic_theme';
const SAFETY_STORAGE_KEY = 'ema_study_safety_config';
const PREF_STORAGE_KEY = 'ema_theme_preference';

const DEFAULT_SAFETY: StudySafetyConfig = {
  mode: 'anonymous_popup',
  crisisTitle_en: 'Immediate Support Available',
  crisisBody_en:
    'We noticed a high distress rating. If you need support right now, free confidential help is available 24/7.',
  crisisTitle_fi: 'Välitöntä tukea on saatavilla',
  crisisBody_fi:
    'Huomasimme korkean kuormitusarvion. Jos tarvitset keskusteluapua, et ole yksin — luottamuksellista apua on saatavilla 24/7.',
  crisisPhone: '09 2525 0111 / 112',
};

const ThemeContext = createContext<ThemeContextValue>({
  brandName: BRAND.appName,
  orgName: BRAND.organizationName,
  primaryColor: BRAND.colors.sageDeep,
  accentColor: BRAND.colors.sage,
  colorScheme: 'light',
  isDark: false,
  themePreference: 'system',
  colors: BRAND.colors,
  chartColors: BRAND.chart,
  safetyConfig: DEFAULT_SAFETY,
  setThemePreference: async () => {},
  applyStudyTheme: async () => {},
  resetTheme: async () => {},
});

export const useTenantTheme = () => useContext(ThemeContext);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const [hydrated, setHydrated] = useState(Platform.OS !== 'web');
  const [theme, setTheme] = useState<DynamicTenantTheme>({});
  const [safetyConfig, setSafetyConfig] = useState<StudySafetyConfig>(DEFAULT_SAFETY);
  const [themePreference, setThemePreferenceState] = useState<ThemePreference>('system');

  useEffect(() => {
    setHydrated(true);
    Promise.all([
      AsyncStorage.getItem(THEME_STORAGE_KEY),
      AsyncStorage.getItem(SAFETY_STORAGE_KEY),
      AsyncStorage.getItem(PREF_STORAGE_KEY),
    ])
      .then(([rawTheme, rawSafety, rawPref]) => {
        if (rawTheme) setTheme(JSON.parse(rawTheme));
        if (rawSafety) setSafetyConfig({ ...DEFAULT_SAFETY, ...JSON.parse(rawSafety) });
        if (rawPref === 'light' || rawPref === 'dark' || rawPref === 'system') {
          setThemePreferenceState(rawPref);
        }
      })
      .catch(() => {});
  }, []);

  // Avoid React hydration mismatch on static Web SSR when client OS is in dark mode
  const colorScheme: ResolvedColorScheme = !hydrated
    ? 'light'
    : themePreference === 'system'
      ? systemScheme === 'dark'
        ? 'dark'
        : 'light'
      : themePreference;
  const isDark = colorScheme === 'dark';
  const colors = isDark ? BRAND.darkColors : BRAND.colors;
  const chartColors = isDark ? BRAND.chartDark : BRAND.chart;

  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      document.documentElement.dataset.theme = colorScheme;
      document.documentElement.style.colorScheme = colorScheme;
      if (document.body) {
        document.body.style.backgroundColor = colors.frame;
      }
      const metaTheme = document.getElementById('meta-theme-color');
      if (metaTheme) {
        metaTheme.setAttribute('content', colors.canvas);
      }
    }
  }, [colorScheme, colors.canvas, colors.frame]);

  const setThemePreference = useCallback(async (next: ThemePreference) => {
    setThemePreferenceState(next);
    await AsyncStorage.setItem(PREF_STORAGE_KEY, next).catch(() => {});
  }, []);

  const applyStudyTheme = useCallback(async (
    nextTheme?: DynamicTenantTheme | null,
    nextSafety?: StudySafetyConfig | null
  ) => {
    if (nextTheme && Object.keys(nextTheme).length > 0) {
      const serialized = JSON.stringify(nextTheme);
      setTheme((prev) => (JSON.stringify(prev) === serialized ? prev : nextTheme));
      await AsyncStorage.setItem(THEME_STORAGE_KEY, serialized).catch(() => {});
    }
    if (nextSafety && Object.keys(nextSafety).length > 0) {
      const merged = { ...DEFAULT_SAFETY, ...nextSafety };
      const serialized = JSON.stringify(merged);
      setSafetyConfig((prev) => (JSON.stringify(prev) === serialized ? prev : merged));
      await AsyncStorage.setItem(SAFETY_STORAGE_KEY, serialized).catch(() => {});
    }
  }, []);

  const resetTheme = useCallback(async () => {
    setTheme({});
    setSafetyConfig(DEFAULT_SAFETY);
    await AsyncStorage.multiRemove([THEME_STORAGE_KEY, SAFETY_STORAGE_KEY]).catch(() => {});
  }, []);

  const value = useMemo(
    () => ({
      brandName: theme.brandName || BRAND.appName,
      orgName: theme.orgName || BRAND.organizationName,
      primaryColor: theme.primaryColor || colors.sageDeep,
      accentColor: theme.accentColor || colors.sage,
      colorScheme,
      isDark,
      themePreference,
      colors,
      chartColors,
      safetyConfig,
      setThemePreference,
      applyStudyTheme,
      resetTheme,
    }),
    [
      theme,
      colors,
      chartColors,
      colorScheme,
      isDark,
      themePreference,
      safetyConfig,
      setThemePreference,
      applyStudyTheme,
      resetTheme,
    ]
  );

  return (
    <ThemeContext.Provider value={value}>
      {children}
    </ThemeContext.Provider>
  );
}
