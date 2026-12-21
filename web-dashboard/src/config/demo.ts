/**
 * Settings for a public demo installation.
 *
 * NEXT_PUBLIC_DEMO_MODE=true marks the dashboard as a demo: visitors share one
 * demo account, and accounts they create themselves cannot create studies.
 * NEXT_PUBLIC_DEMO_ACCOUNT_URL is where people get an account of their own.
 */
export const demo = {
  enabled: process.env.NEXT_PUBLIC_DEMO_MODE === 'true',
  accountUrl: process.env.NEXT_PUBLIC_DEMO_ACCOUNT_URL?.trim() || '',
};
