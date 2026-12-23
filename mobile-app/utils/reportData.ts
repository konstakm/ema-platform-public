import { buildWeek, scaleOf, toPercent, type Answer, type Scale } from './trajectory';
import { getLocalizedField } from './i18n';

// Rows as the report query returns them (joins are loosely typed by supabase-js).
export type ReportRow = any;

const answerOf = (row: ReportRow) => {
  const v = row.answer_value;
  return v && typeof v === 'object' && v.value !== undefined ? v.value : v;
};

/** How many check-ins were done, how many are open, and the share answered of those due. */
export function computeAdherence(
  schedules: { status: string; trigger_time: string; expires_at?: string | null }[],
  rows: ReportRow[]
) {
  const distinctCheckins = new Set(
    rows.map((r) => (r.schedule_id ? `sch_${r.schedule_id}` : `ev_${r.survey_id}_${r.created_at?.slice(0, 16)}`))
  );
  const now = Date.now();
  const dueBy = now + 5 * 60000;
  let completed = 0;
  let missed = 0;
  let open = 0;
  for (const s of schedules) {
    if (s.status === 'completed') completed++;
    else if (s.status === 'missed') missed++;
    else if (s.status === 'sent' || s.status === 'pending') {
      // Counted as the Surveys tab shows them: an expired prompt is missed
      // (the home screen marks it so), not open. Cancelled prompts are neither.
      if (s.expires_at && new Date(s.expires_at).getTime() < now) missed++;
      else if (s.status === 'sent' || new Date(s.trigger_time).getTime() <= dueBy) open++;
    }
  }
  const due = completed + missed + open;
  return {
    entries: Math.max(completed, distinctCheckins.size),
    open,
    rate: due > 0 ? Math.round((completed / due) * 100) : distinctCheckins.size > 0 ? 100 : 0,
  };
}

/** One weekly trajectory per numeric question, all on the week of the latest answer. */
export function buildMetrics(rows: ReportRow[], lang: string) {
  const byQuestion = new Map<string, { label: string; scale: Scale; answers: Answer[] }>();

  for (const r of rows) {
    const q = r.questions;
    if (!q) continue;
    const qText = getLocalizedField(q, lang, 'text');
    if (!qText) continue;
    const val = answerOf(r);
    const num = val === null || val === '' ? NaN : Number(val);
    if (isNaN(num)) continue;

    const scale = scaleOf({ ...q.options, ...q.translations?.[lang]?.options });
    if (!byQuestion.has(qText)) {
      // Researchers can name a metric with options.short_label; else the question itself is shown
      byQuestion.set(qText, { label: q.translations?.[lang]?.options?.short_label || q.options?.short_label || qText, scale, answers: [] });
    }
    byQuestion.get(qText)!.answers.push({ time: new Date(r.created_at).getTime(), value: toPercent(num, scale) });
  }

  if (byQuestion.size === 0) return [];
  const end = Math.max(...Array.from(byQuestion.values()).flatMap((m) => m.answers.map((a) => a.time)));
  return Array.from(byQuestion, ([id, m]) => ({ id, label: m.label, scale: m.scale, week: buildWeek(m.answers, end) }));
}

// A leading = + - @ would run as a spreadsheet formula, so it is escaped.
const csvCell = (val: unknown) => {
  let s = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

export function buildReportCsv(rows: ReportRow[], lang: string) {
  const lines = rows.map((r) => {
    let answer = answerOf(r);
    if (answer && typeof answer === 'object') answer = JSON.stringify(answer);
    const survey = getLocalizedField(r.surveys, lang, 'title') || 'Unknown';
    const question = getLocalizedField(r.questions, lang, 'text') || 'Unknown';
    return `${new Date(r.created_at).toISOString()},${csvCell(survey)},${csvCell(question)},${csvCell(answer)}`;
  });
  return ['Date,Survey,Question,Answer', ...lines].join('\n') + '\n';
}
