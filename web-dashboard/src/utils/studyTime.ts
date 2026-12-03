// Dates and times for the study export. No imports, so scripts/tests can load it.

const DEFAULT_ZONE = 'Europe/Helsinki';
// A device clock this far ahead of the server is wrong, not merely drifting.
const MAX_CLOCK_AHEAD_MS = 5 * 60_000;

export function daysBetweenDates(fromIso: string | null, atIso: string): number | null {
  if (!fromIso) return null;
  const start = Date.parse(`${fromIso.slice(0, 10)}T00:00:00Z`);
  const day = Date.parse(`${atIso.slice(0, 10)}T00:00:00Z`);
  return Math.round((day - start) / 86400000);
}

function dateInZone(ms: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(ms);
  const get = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/**
 * The participant's calendar date (YYYY-MM-DD) at a moment. offsetMinutes is the
 * device's UTC offset recorded with an answer (positive east of Greenwich).
 */
export function localDate(iso: string, timeZone: string | null | undefined, offsetMinutes?: number | null): string {
  const ms = Date.parse(iso);
  if (typeof offsetMinutes === 'number' && Number.isFinite(offsetMinutes)) {
    return new Date(ms + offsetMinutes * 60_000).toISOString().slice(0, 10);
  }
  try {
    return dateInZone(ms, timeZone || DEFAULT_ZONE);
  } catch {
    return dateInZone(ms, DEFAULT_ZONE);
  }
}

/**
 * When an answer was given. Answers queued offline reach the server later, so
 * the device's submission time is preferred over the server's insert time.
 */
export function answeredAt(receivedAtIso: string, submittedAtIso: string | null | undefined): string {
  const submitted = submittedAtIso ? Date.parse(submittedAtIso) : NaN;
  if (Number.isNaN(submitted) || submitted > Date.parse(receivedAtIso) + MAX_CLOCK_AHEAD_MS) return receivedAtIso;
  return submittedAtIso as string;
}
