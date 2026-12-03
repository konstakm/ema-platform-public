// One place for date/time display so the dashboard never mixes en-US and local formats.
// Default is fi-FI (24.11.2026, 17.02) because studies run in Europe/Helsinki. Set
// NEXT_PUBLIC_DISPLAY_LOCALE (for example en-GB) to change it for a deployment.
const LOCALE = process.env.NEXT_PUBLIC_DISPLAY_LOCALE || 'fi-FI';

function toDate(value: string | number | Date): Date {
  return value instanceof Date ? value : new Date(value);
}

export function formatDate(value: string | number | Date): string {
  const d = toDate(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(LOCALE, { day: 'numeric', month: 'numeric', year: 'numeric' });
}

export function formatDateTime(value: string | number | Date): string {
  const d = toDate(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(LOCALE, {
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Short form for recent activity: "2.12. 17.02". */
export function formatShortDateTime(value: string | number | Date): string {
  const d = toDate(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(LOCALE, {
    day: 'numeric',
    month: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatWeekday(value: string | number | Date): string {
  return toDate(value).toLocaleDateString(LOCALE, { weekday: 'short' });
}
