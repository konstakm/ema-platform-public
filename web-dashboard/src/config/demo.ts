/**
 * Settings for a public demo installation.
 *
 * NEXT_PUBLIC_DEMO_MODE=true marks the dashboard as a demo: the sign-in page
 * offers "Start a demo" (a personal demo account from the demo-start function,
 * deleted after 7 days) in place of creating an account.
 * NEXT_PUBLIC_DEMO_ACCOUNT_URL is where people get an account of their own.
 */
export const demo = {
  enabled: process.env.NEXT_PUBLIC_DEMO_MODE === 'true',
  accountUrl: process.env.NEXT_PUBLIC_DEMO_ACCOUNT_URL?.trim() || '',
};
