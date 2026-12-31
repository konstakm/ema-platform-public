export interface WeekDay {
  /** Calendar date, YYYY-MM-DD. */
  day: string;
  date: Date;
  count: number;
  isFuture: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');
const deviceDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/**
 * The current calendar week, Monday to Sunday, with responses counted per day.
 * toDay decides which calendar date a moment falls on (the viewer's time zone).
 */
export function buildWeek(
  responses: { created_at: string; participant_id?: string; schedule_id?: string | null }[],
  now: Date = new Date(),
  toDay: (moment: Date) => string = deviceDay
): WeekDay[] {
  const today = toDay(now);
  // Calendar arithmetic in UTC, so a daylight-saving change cannot shift a day.
  const todayMs = Date.parse(`${today}T00:00:00Z`);
  const mondayMs = todayMs - ((new Date(todayMs).getUTCDay() + 6) % 7) * 86_400_000;
  // One per submission: every question of an answered prompt is its own row.
  const seen = new Set<string>();
  const answered: string[] = [];
  for (const r of responses) {
    const key = r.participant_id ? `${r.participant_id}|${r.schedule_id || r.created_at}` : null;
    if (key) {
      if (seen.has(key)) continue;
      seen.add(key);
    }
    answered.push(toDay(new Date(r.created_at)));
  }

  return Array.from({ length: 7 }, (_, i) => {
    const day = new Date(mondayMs + i * 86_400_000).toISOString().slice(0, 10);
    const [y, m, d] = day.split('-').map(Number);
    return {
      day,
      date: new Date(y, m - 1, d),
      count: answered.filter((a) => a === day).length,
      isFuture: day > today,
    };
  });
}
