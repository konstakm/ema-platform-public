export type RulePhase = 'enrollment' | 'pre_intervention' | 'post_intervention';

export interface ScheduleRule {
  id: string;
  study_id?: string;
  phase: RulePhase;
  survey_id: string;
  offset_days: number;
  time_of_day: string | null;
  window_start: string | null;
  window_end: string | null;
  recurrence: string;
  recurrence_end_offset_days: number | null;
  prompts_per_day?: number | null;
  min_gap_minutes?: number | null;
  expiry_minutes: number | null;
  surveys?: { title?: string } | null;
}

type RuleTiming = Omit<ScheduleRule, 'id' | 'survey_id'>;

const CADENCE: Record<string, string> = {
  hourly: 'Every hour',
  daily: 'Every day',
  weekly: 'Every week',
  monthly: 'Every month',
};

const clock = (value: string | null) => (value ? value.slice(0, 5) : '');
const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

/** A schedule rule in plain words. Times are each participant's local wall-clock time. */
export function describeRule(rule: RuleTiming, eventName = 'the event') {
  let when: string;
  if (rule.phase === 'enrollment') {
    when = rule.offset_days === 0 ? 'From the day they join' : `From day ${rule.offset_days + 1} after joining`;
    if (rule.recurrence === 'none' && rule.offset_days > 0) when = `On day ${rule.offset_days + 1} after joining`;
  } else if (rule.offset_days === 0) {
    when = `On the day of ${eventName}`;
  } else {
    when = `${days(Math.abs(rule.offset_days))} ${rule.offset_days < 0 ? 'before' : 'after'} ${eventName}`;
  }

  const time = rule.time_of_day
    ? `At ${clock(rule.time_of_day)}`
    : `Random time ${clock(rule.window_start)}–${clock(rule.window_end)}`;

  let repeat = 'Once';
  if (rule.recurrence !== 'none') {
    const many = (rule.prompts_per_day ?? 1) > 1;
    const cadence = many
      ? `${rule.prompts_per_day}× per day, at least ${rule.min_gap_minutes ?? 90} min apart`
      : CADENCE[rule.recurrence] ?? rule.recurrence;
    repeat = `${cadence} · ${days(rule.recurrence_end_offset_days ?? 14)}`;
  }

  const expiry = rule.expiry_minutes ? `Open for ${rule.expiry_minutes} min` : null;

  return { when, time, repeat, expiry };
}

/** One line for lists: how often and at what time. */
export function ruleLine(rule: RuleTiming) {
  const { repeat, time } = describeRule(rule);
  return `${repeat} · ${time}`;
}

/** Withdrawn and archived participants never get new prompts. */
export function isSchedulable(participant: { status?: string | null }) {
  return participant.status !== 'withdrawn' && participant.status !== 'archived';
}

/** The mobile app runs only the rules that match how the study starts; the others lie unused. */
export function rulesForMode<T extends { phase: RulePhase }>(rules: T[], mode: 'enrollment' | 'anchor_event' | 'manual' | undefined) {
  if (mode === 'manual') return [];
  const anchored = mode === 'anchor_event';
  return rules.filter((rule) => (rule.phase !== 'enrollment') === anchored);
}

/** Surveys sent on a schedule first; ones participants start themselves last. */
export function timedFirst<T extends { trigger_type?: string | null }>(surveys: T[]) {
  return [...surveys].sort((a, b) => Number(a.trigger_type === 'event') - Number(b.trigger_type === 'event'));
}

export type RulePreset = 'once' | 'daily' | 'several' | 'custom';

/** Which of the form's common choices a schedule is. */
export function presetOf(recurrence: string, promptsPerDay: number): RulePreset {
  if (recurrence === 'none') return 'once';
  if (recurrence !== 'daily') return 'custom';
  return promptsPerDay > 1 ? 'several' : 'daily';
}

export function applyPreset(preset: Exclude<RulePreset, 'custom'>, promptsPerDay: number) {
  if (preset === 'once') return { recurrence: 'none', promptsPerDay: 1 };
  if (preset === 'daily') return { recurrence: 'daily', promptsPerDay: 1 };
  return { recurrence: 'daily', promptsPerDay: promptsPerDay > 1 ? promptsPerDay : 3 };
}

const minutesOf = (clockValue: string | null | undefined) => {
  const match = /^(\d{1,2}):(\d{2})/.exec(clockValue ?? '');
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};

/** Why a random-time window cannot work, or null when it can. Times are HH:mm. */
export function windowProblem(start: string | null, end: string | null, promptsPerDay: number, minGapMinutes: number | null): string | null {
  const from = minutesOf(start);
  const to = minutesOf(end);
  if (from === null || to === null) return 'Choose both an earliest and a latest time.';
  if (to <= from) return 'Latest must be after earliest.';
  if (promptsPerDay > 1 && minGapMinutes && (promptsPerDay - 1) * minGapMinutes > to - from) {
    return `${promptsPerDay} prompts with at least ${minGapMinutes} minutes between them do not fit in this window. Widen it or lower the number.`;
  }
  return null;
}

/** A send set for a moment already gone would be delivered at once. */
export function hasPassed(at: Date): boolean {
  return at.getTime() < Date.now();
}

/** The time limit of a send that is moved: it keeps the same room to answer. */
export function movedExpiry(oldTrigger: string, oldExpiresAt: string | null | undefined, newTrigger: Date, expiryMinutes: number | null | undefined): string | null {
  if (expiryMinutes) return new Date(newTrigger.getTime() + Number(expiryMinutes) * 60_000).toISOString();
  const was = Date.parse(oldTrigger);
  const until = oldExpiresAt ? Date.parse(oldExpiresAt) : NaN;
  if (Number.isNaN(was) || Number.isNaN(until)) return null;
  return new Date(newTrigger.getTime() + (until - was)).toISOString();
}
