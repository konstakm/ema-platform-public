import { useEffect, useState } from 'react';
import { supabase } from '@/utils/supabase';
import { fetchAll } from '@/utils/fetchAll';
import { useStudy } from '@/components/StudyContext/StudyContext';
import type { ScheduleRule } from '@/utils/scheduling';
import type { StudySummary, SurveyRow } from '@/types/ema';

export interface SurveyQuestionDetail {
  id: string;
  order_index: number;
  text: string;
  text_fi?: string | null;
  question_type: string;
  required?: boolean;
  options?: {
    min?: number;
    max?: number;
    minLabel?: string;
    maxLabel?: string;
    choices?: string[];
    [key: string]: unknown;
  } | null;
  options_fi?: {
    minLabel?: string;
    maxLabel?: string;
    choices?: string[];
    [key: string]: unknown;
  } | null;
  translations?: Record<string, { text?: string; options?: { minLabel?: string; maxLabel?: string; choices?: string[] } }> | null;
}

export interface SurveyResponseDetail {
  id: string;
  created_at: string;
  participant_id: string;
  question_id: string;
  schedule_id?: string | null;
  answer_value: unknown;
  paradata?: Record<string, unknown> | null;
  participants?: { access_code?: string } | null;
  questions?: { text?: string; question_type?: string; options?: SurveyQuestionDetail['options'] } | null;
}

/** Everything the survey page shows: the survey, its study, schedules, questions and answers. */
export function useSurveyData(id: string | string[] | undefined) {
  const { setActiveStudy } = useStudy();
  const [survey, setSurvey] = useState<SurveyRow | null>(null);
  const [study, setStudy] = useState<StudySummary | null>(null);
  const [rules, setRules] = useState<ScheduleRule[]>([]);
  const [questions, setQuestions] = useState<SurveyQuestionDetail[]>([]);
  const [responses, setResponses] = useState<SurveyResponseDetail[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    (async () => {
      try {
        const { data: surveyData, error: surveyError } = await supabase.from('surveys').select('*').eq('id', id).single();
        // No row: deleted, or not the reader's study. Reloading would not help.
        if (surveyError?.code === 'PGRST116') {
          if (!cancelled) setNotFound(true);
          return;
        }
        if (surveyError) throw new Error(surveyError.message);
        if (cancelled) return;
        const studyId = surveyData?.study_id;

        const [studyRes, ruleRes, qRes, responseRows] = await Promise.all([
          studyId ? supabase.from('studies').select('*').eq('id', studyId).single() : null,
          studyId
            ? supabase.from('study_protocols').select('*, surveys(title)').eq('study_id', studyId).order('offset_days', { ascending: true })
            : null,
          supabase.from('questions').select('*').eq('survey_id', id).order('order_index', { ascending: true }),
          fetchAll<SurveyResponseDetail>((from, to) =>
            supabase
              .from('responses')
              .select('id, created_at, participant_id, question_id, schedule_id, answer_value, paradata, participants(access_code), questions(text, question_type, options)')
              .eq('survey_id', id)
              .order('created_at', { ascending: false })
              .order('id')
              .range(from, to) as unknown as PromiseLike<{ data: SurveyResponseDetail[] | null; error: { message: string } | null }>
          ),
        ]);
        for (const res of [studyRes, ruleRes, qRes]) if (res?.error) throw new Error(res.error.message);
        // A newer visit may have started while this one was reading.
        if (cancelled) return;

        const studyData: StudySummary | null = studyRes?.data ?? null;
        setSurvey(surveyData);
        setStudy(studyData);
        setRules(ruleRes?.data || []);
        if (studyData) setActiveStudy(studyData);
        setQuestions(qRes.data || []);
        setResponses(responseRows);
        setLoadError(false);
      } catch (error) {
        // Never show a failed read as an empty survey: nothing here can be trusted.
        console.error(error);
        if (!cancelled) setLoadError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id, setActiveStudy]);

  return { survey, study, rules, setRules, questions, responses, loading, loadError, notFound };
}
