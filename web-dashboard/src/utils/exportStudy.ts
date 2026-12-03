import { supabase } from '@/utils/supabase';
import { answeredAt, daysBetweenDates, localDate } from './studyTime';

// Universal EMA Study Data Export:
// 1. answers.csv — long-format answers with study_day (from enrollment, in the participant's local
//    dates), response_latency_sec, and optional anchor offset
// 2. codebook.csv — bilingual dictionary covering slider, likert, rating, number, choice, and show_if branching
// 3. compliance.csv — per-participant adherence summary ready for Methods/Results reporting

type Row = Record<string, unknown>;

const PAGE = 1000;

async function fetchAll<T>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    if (data && data.length > PAGE) throw new Error('the server ignored paging; export stopped');
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) return rows;
  }
}

interface Question {
  id: string;
  survey_id: string;
  question_type: string;
  text: string;
  options: {
    choices?: string[];
    min?: number;
    max?: number;
    scale?: number;
    unit?: string;
    minLabel?: string;
    maxLabel?: string;
    allowMultiple?: boolean;
    is_instruction?: boolean;
    is_optional?: boolean;
    show_if?: { question_order: number; operator: string; value: unknown };
  } | null;
  order_index: number;
  translations: Record<
    string,
    {
      text?: string;
      options?: { choices?: string[]; minLabel?: string; maxLabel?: string };
    }
  > | null;
}

interface Survey {
  id: string;
  title: string;
  is_active: boolean | null;
  trigger_type: string | null;
}

interface Participant {
  id: string;
  access_code: string;
  is_test: boolean | null;
  language: string | null;
  timezone?: string | null;
  consent_version?: string | null;
  estimated_session_date: string | null;
  actual_session_date: string | null;
  created_at: string;
}

interface Schedule {
  id: string;
  participant_id: string;
  survey_id: string;
  trigger_time: string;
  status: string;
}

interface Response {
  id: string;
  participant_id: string;
  survey_id: string;
  question_id: string;
  schedule_id: string | null;
  answer_value: { value?: unknown } | unknown;
  paradata?: {
    opened_at?: string;
    submitted_at?: string;
    duration_ms?: number | null;
    tz_offset_minutes?: number | null;
    survey_version?: number | null;
    edit_count?: number;
    safety_popup_triggered?: boolean;
    lowered_after_popup?: boolean;
  } | null;
  created_at: string;
}

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  let s = typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v);
  // Mitigate spreadsheet formula injection (=, +, -, @, tab, CR) while preserving pure numeric values
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) {
    s = `'${s}`;
  }
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: Row[]): string {
  return (
    '\uFEFF' +
    [header.join(','), ...rows.map((r) => header.map((h) => csvCell(r[h])).join(','))].join('\r\n') +
    '\r\n'
  );
}

export function downloadCsv(filename: string, csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function singleOptionIndex(q: Question, value: string): number | null {
  const normalized = value.trim().toLowerCase();
  const lists: (string[] | undefined)[] = [q.options?.choices];
  if (q.translations && typeof q.translations === 'object') {
    for (const tr of Object.values(q.translations)) {
      if (tr?.options?.choices) lists.push(tr.options.choices);
    }
  }
  for (const list of lists) {
    if (!list) continue;
    const exact = list.indexOf(value);
    if (exact >= 0) return exact;
    const fuzzy = list.findIndex((c) => c.trim().toLowerCase() === normalized);
    if (fuzzy >= 0) return fuzzy;
  }
  return null;
}

function optionIndex(q: Question, value: unknown): number | string | null {
  if (typeof value === 'string') return singleOptionIndex(q, value);
  if (Array.isArray(value)) {
    const indices = value
      .map((item) => (typeof item === 'string' ? singleOptionIndex(q, item) : null))
      .filter((idx): idx is number => idx !== null);
    return indices.length > 0 ? indices.join(' | ') : null;
  }
  return null;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round((sorted[mid - 1] + sorted[mid]) / 2)
    : Math.round(sorted[mid]);
}

export interface StudyExport {
  answers: string;
  codebook: string;
  compliance: string;
  answerCount: number;
  participantCount: number;
}

export async function buildStudyExport(studyId: string, includeTest: boolean): Promise<StudyExport> {
  const surveys = await fetchAll<Survey>((a, b) =>
    supabase
      .from('surveys')
      .select('id, title, is_active, trigger_type')
      .eq('study_id', studyId)
      .order('created_at')
      .range(a, b)
  );
  const surveyIds = surveys.map((s) => s.id);
  const surveyById = new Map(surveys.map((s) => [s.id, s]));

  const questions = surveyIds.length
    ? await fetchAll<Question>((a, b) =>
        supabase
          .from('questions')
          .select('id, survey_id, question_type, text, options, order_index, translations')
          .in('survey_id', surveyIds)
          .order('survey_id')
          .order('order_index')
          .range(a, b)
      )
    : [];
  const questionById = new Map(questions.map((q) => [q.id, q]));

  let participants = await fetchAll<Participant>((a, b) =>
    supabase
      .from('participants')
      .select(
        'id, access_code, is_test, language, timezone, consent_version, estimated_session_date, actual_session_date, created_at'
      )
      .eq('study_id', studyId)
      .order('created_at')
      .range(a, b)
  );
  if (!includeTest) participants = participants.filter((p) => !p.is_test);
  const participantById = new Map(participants.map((p) => [p.id, p]));

  const schedules = surveyIds.length
    ? await fetchAll<Schedule>((a, b) =>
        supabase
          .from('schedules')
          .select('id, participant_id, survey_id, trigger_time, status')
          .in('survey_id', surveyIds)
          .order('trigger_time')
          .range(a, b)
      )
    : [];
  const scheduleById = new Map(schedules.map((sc) => [sc.id, sc]));

  const responses = surveyIds.length
    ? await fetchAll<Response>((a, b) =>
        supabase
          .from('responses')
          .select('id, participant_id, survey_id, question_id, schedule_id, answer_value, paradata, created_at')
          .in('survey_id', surveyIds)
          .order('created_at')
          .order('id')
          .range(a, b)
      )
    : [];

  const latenciesByParticipant = new Map<string, number[]>();

  const answerRows: Row[] = [];
  for (const r of responses) {
    const p = participantById.get(r.participant_id);
    if (!p) continue;
    const q = questionById.get(r.question_id);
    const s = surveyById.get(r.survey_id);
    const rawVal = r.answer_value;
    const value =
      rawVal && typeof rawVal === 'object' && 'value' in (rawVal as Record<string, unknown>)
        ? (rawVal as { value?: unknown }).value
        : rawVal;

    const anchorDate = p.actual_session_date ?? p.estimated_session_date;
    const answered = answeredAt(r.created_at, r.paradata?.submitted_at);
    const answeredDate = localDate(answered, p.timezone, r.paradata?.tz_offset_minutes);
    const studyDay = (daysBetweenDates(localDate(p.created_at, p.timezone), answeredDate) ?? 0) + 1;
    const sch = r.schedule_id ? scheduleById.get(r.schedule_id) : undefined;
    const latencySec =
      sch && sch.trigger_time
        ? Math.max(0, Math.round((Date.parse(answered) - Date.parse(sch.trigger_time)) / 1000))
        : null;

    if (latencySec !== null) {
      const list = latenciesByParticipant.get(p.id) || [];
      list.push(latencySec);
      latenciesByParticipant.set(p.id, list);
    }

    const isChoice = q?.question_type === 'multiple_choice';
    answerRows.push({
      participant: p.access_code,
      is_test: p.is_test ? 1 : 0,
      participant_language: p.language,
      study_day: studyDay,
      survey: s?.title,
      survey_id: r.survey_id,
      question_id: r.question_id,
      question_order: q?.order_index,
      question_type: q?.question_type,
      question_text: q?.text,
      answer: Array.isArray(value) ? value.join(' | ') : value,
      answer_number:
        typeof value === 'number'
          ? value
          : typeof value === 'string' && value !== '' && !isNaN(Number(value)) && !isChoice
          ? Number(value)
          : isChoice && q
          ? optionIndex(q, value)
          : null,
      answered_at_utc: answered,
      answered_local_date: answeredDate,
      received_at_utc: r.created_at,
      response_latency_sec: latencySec,
      opened_at_utc: r.paradata?.opened_at ?? null,
      duration_ms: r.paradata?.duration_ms ?? null,
      tz_offset_minutes: r.paradata?.tz_offset_minutes ?? null,
      survey_version: r.paradata?.survey_version ?? 1,
      edit_count: r.paradata?.edit_count ?? 0,
      safety_popup_triggered: r.paradata?.safety_popup_triggered ? 1 : 0,
      lowered_after_popup: r.paradata?.lowered_after_popup ? 1 : 0,
      anchor_event_date: anchorDate,
      day_relative_to_anchor: daysBetweenDates(anchorDate, answeredDate),
      schedule_id: r.schedule_id,
    });
  }

  const codebookRows: Row[] = questions.map((q) => {
    const s = surveyById.get(q.survey_id);
    const choices = q.options?.choices ?? [];
    const fiChoices = q.translations?.fi?.options?.choices ?? [];
    const showIf = q.options?.show_if;
    let meaning = '';
    if (q.question_type === 'slider') {
      meaning = `VAS ${q.options?.min ?? 0}-${q.options?.max ?? 100}${
        q.options?.minLabel || q.options?.maxLabel
          ? ` (${q.options?.minLabel ?? ''} .. ${q.options?.maxLabel ?? ''})`
          : ''
      }`;
    } else if (q.question_type === 'likert' || q.question_type === 'rating') {
      meaning = `1-${q.options?.scale ?? 5}${
        q.options?.minLabel || q.options?.maxLabel
          ? ` (1=${q.options?.minLabel ?? ''}, ${q.options?.scale ?? 5}=${q.options?.maxLabel ?? ''})`
          : ''
      }`;
    } else if (q.question_type === 'number') {
      meaning = `numeric ${q.options?.min ?? 0}-${q.options?.max ?? ''}${
        q.options?.unit ? ` (${q.options.unit})` : ''
      }`;
    } else if (q.question_type === 'multiple_choice') {
      meaning = choices
        .map((c, i) => `${i} = ${c}${fiChoices[i] ? ` / ${fiChoices[i]}` : ''}`)
        .join('; ');
    }

    return {
      survey: s?.title,
      survey_id: q.survey_id,
      survey_active: s?.is_active ? 1 : 0,
      survey_trigger: s?.trigger_type,
      question_id: q.id,
      question_order: q.order_index,
      question_type: q.question_type,
      optional: q.options?.is_optional ? 1 : 0,
      instruction_only: q.options?.is_instruction ? 1 : 0,
      show_if_rule: showIf
        ? `Q#${showIf.question_order + 1} ${showIf.operator} ${String(showIf.value)}`
        : '',
      text_en: q.text,
      text_fi: q.translations?.fi?.text,
      answer_number_means: meaning,
      multiple_answers_allowed: q.options?.allowMultiple ? 1 : 0,
    };
  });

  const nowMs = Date.now();
  const complianceRows: Row[] = participants.map((p) => {
    const pScheds = schedules.filter(
      (sc) => sc.participant_id === p.id && sc.status !== 'cancelled' && Date.parse(sc.trigger_time) <= nowMs
    );
    const completed = pScheds.filter((sc) => sc.status === 'completed').length;
    const missed = pScheds.filter((sc) => sc.status === 'missed').length;
    const pendingDue = pScheds.filter((sc) => sc.status === 'pending' || sc.status === 'sent').length;
    const totalDue = pScheds.length;
    const compliancePct = totalDue > 0 ? Math.round((completed / totalDue) * 1000) / 10 : null;
    const latencies = latenciesByParticipant.get(p.id) || [];

    return {
      participant: p.access_code,
      is_test: p.is_test ? 1 : 0,
      language: p.language,
      timezone: p.timezone ?? 'Europe/Helsinki',
      consent_version: p.consent_version ?? 'v1.0',
      enrolled_at_utc: p.created_at,
      prompts_due: totalDue,
      prompts_completed: completed,
      prompts_missed: missed,
      prompts_still_open: pendingDue,
      compliance_percent: compliancePct,
      median_response_latency_sec: median(latencies),
    };
  });

  return {
    answers: toCsv(
      [
        'participant',
        'is_test',
        'participant_language',
        'study_day',
        'survey',
        'survey_id',
        'question_id',
        'question_order',
        'question_type',
        'question_text',
        'answer',
        'answer_number',
        'answered_at_utc',
        'answered_local_date',
        'received_at_utc',
        'response_latency_sec',
        'opened_at_utc',
        'duration_ms',
        'tz_offset_minutes',
        'survey_version',
        'edit_count',
        'safety_popup_triggered',
        'lowered_after_popup',
        'anchor_event_date',
        'day_relative_to_anchor',
        'schedule_id',
      ],
      answerRows
    ),
    codebook: toCsv(
      [
        'survey',
        'survey_id',
        'survey_active',
        'survey_trigger',
        'question_id',
        'question_order',
        'question_type',
        'optional',
        'instruction_only',
        'show_if_rule',
        'text_en',
        'text_fi',
        'answer_number_means',
        'multiple_answers_allowed',
      ],
      codebookRows
    ),
    compliance: toCsv(
      [
        'participant',
        'is_test',
        'language',
        'timezone',
        'consent_version',
        'enrolled_at_utc',
        'prompts_due',
        'prompts_completed',
        'prompts_missed',
        'prompts_still_open',
        'compliance_percent',
        'median_response_latency_sec',
      ],
      complianceRows
    ),
    answerCount: answerRows.length,
    participantCount: participants.length,
  };
}
