import { TOKENS } from './tokens.generated';

/**
 * Centralized White-Label & Institutional Branding for the Participant PWA.
 *
 * Synced with `web-dashboard/src/config/brand.ts` — edit once per institutional
 * deployment or override via EXPO_PUBLIC_BRAND_* environment variables.
 */

export const BRAND_CHART = TOKENS.chart;
export const BRAND_CHART_DARK = TOKENS.chartDark;

export type BrandPalette = {
  [K in keyof typeof TOKENS.colors]: string;
};

export const BRAND = {
  appName: process.env.EXPO_PUBLIC_BRAND_NAME || 'EMA Hub',
  organizationName:
    process.env.EXPO_PUBLIC_BRAND_ORG || 'Clinical Research Companion',
  privacyBadge:
    process.env.EXPO_PUBLIC_BRAND_PRIVACY_BADGE || '100% Anonymous Study Participation',
  // Values come from design-tokens/tokens.json (node scripts/build-tokens.mjs).
  colors: { ...TOKENS.colors } as BrandPalette,
  darkColors: { ...TOKENS.darkColors } as BrandPalette,
  chart: TOKENS.chart,
  chartDark: TOKENS.chartDark,
  fonts: { ...TOKENS.fonts },
  radius: { ...TOKENS.radius },
  space: { ...TOKENS.space },
  fontSize: { ...TOKENS.fontSize },
  motion: { ...TOKENS.motion },
};
