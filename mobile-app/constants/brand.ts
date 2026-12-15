import { Platform } from 'react-native';
import { TOKENS } from './tokens.generated';

/**
 * Branding of the participant app (set per installation).
 *
 * Synced with `web-dashboard/src/config/brand.ts` — edit once per institutional
 * deployment or override via EXPO_PUBLIC_BRAND_* environment variables.
 */

export type BrandPalette = {
  [K in keyof typeof TOKENS.colors]: string;
};

/** Corner radius of the phone screen: the desktop web frame and bottom sheets share it. */
export const SCREEN_RADIUS = 38;

export const BRAND = {
  appName: process.env.EXPO_PUBLIC_BRAND_NAME || 'EMA Survey Studio',
  organizationName:
    process.env.EXPO_PUBLIC_BRAND_ORG || 'Research study app',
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

/**
 * Font families for styles. The web build loads the brand fonts; native
 * uses the system font, so these are undefined there.
 */
export const FONT: { body?: string; display?: string; mono?: string } =
  Platform.OS === 'web' ? TOKENS.fonts : {};
