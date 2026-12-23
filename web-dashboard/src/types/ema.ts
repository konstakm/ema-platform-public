export type ScheduleMode = 'enrollment' | 'anchor_event' | 'manual';

export interface StudySummary {
  id: string;
  name: string;
  clinic_code: string;
  schedule_mode?: ScheduleMode;
  anchor_label?: string | null;
  /** Set when the study was closed. */
  closed_at?: string | null;
  created_at: string;
}

export interface ParticipantRow {
  id: string;
  study_id?: string;
  access_code: string;
  status?: string | null;
  is_test?: boolean | null;
  language?: string | null;
  session_date?: string | null;
  enrolled_at?: string | null;
  timezone?: string | null;
  consent_version?: string | null;
  consented_at?: string | null;
  withdrawal_reason?: string | null;
  withdrawn_at?: string | null;
  created_at: string;
}

export interface SurveyRow {
  id: string;
  study_id?: string;
  title: string;
  title_fi?: string | null;
  description?: string | null;
  description_fi?: string | null;
  trigger_type?: string | null;
  translations?: Record<string, { title?: string; description?: string; event_label?: string }> | null;
  is_active?: boolean | null;
  version?: number | null;
  created_at: string;
  questions?: { count?: number }[];
}

export interface ScheduleRow {
  id: string;
  survey_id: string;
  participant_id: string;
  trigger_time: string;
  status: string;
  recurrence_rule?: string | null;
  random_window_minutes?: number | null;
  expires_at?: string | null;
  prompted_at?: string | null;
  surveys?: { title?: string } | { title?: string }[] | null;
  participants?: { access_code?: string } | { access_code?: string }[] | null;
}

export interface ResponseRow {
  id: string;
  participant_id: string;
  survey_id?: string;
  question_id?: string;
  schedule_id?: string | null;
  answer_value?: unknown;
  paradata?: Record<string, unknown> | null;
  created_at: string;
  participants?: { access_code?: string } | { access_code?: string }[] | null;
  questions?: {
    id?: string;
    question_text?: string;
    question_type?: string;
    order_index?: number;
    options?: Record<string, unknown> | null;
  } | null;
}

export interface MessageRow {
  id: string;
  participant_id: string;
  sender_type: 'researcher' | 'participant' | string;
  content: string;
  is_read?: boolean;
  created_at: string;
}

export function getErrorMessage(err: unknown, fallback = 'Unexpected error'): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'object' && err !== null && 'message' in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === 'string' && msg) return msg;
  }
  return fallback;
}
