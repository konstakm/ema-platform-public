import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Platform, useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { BRAND, type BrandPalette } from './brand';

export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedColorScheme = 'light' | 'dark';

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
  setThemePreference: (next: ThemePreference) => Promise<void>;
}

const PREF_STORAGE_KEY = 'ema_theme_preference';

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
  setThemePreference: async () => {},
});

export const useTenantTheme = () => useContext(ThemeContext);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const [hydrated, setHydrated] = useState(Platform.OS !== 'web');
  const [themePreference, setThemePreferenceState] = useState<ThemePreference>('system'); // follow the OS until the participant picks a theme

  useEffect(() => {
    setHydrated(true);
    AsyncStorage.getItem(PREF_STORAGE_KEY)
      .then((rawPref) => {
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


  const value = useMemo(
    () => ({
      brandName: BRAND.appName,
      orgName: BRAND.organizationName,
      primaryColor: colors.sageDeep,
      accentColor: colors.sage,
      colorScheme,
      isDark,
      themePreference,
      colors,
      chartColors,
      setThemePreference,
    }),
    [
      colors,
      chartColors,
      colorScheme,
      isDark,
      themePreference,
      setThemePreference,
    ]
  );

  return (
    <ThemeContext.Provider value={value}>
      {children}
    </ThemeContext.Provider>
  );
}
