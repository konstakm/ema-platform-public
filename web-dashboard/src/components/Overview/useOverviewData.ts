import { useEffect, useState } from 'react';
import { supabase } from '@/utils/supabase';
import { fetchAll } from '@/utils/fetchAll';
import type { ParticipantRow, SurveyRow, ResponseRow, ScheduleRow } from '@/types/ema';

export interface OverviewData {
  loading: boolean;
  /** True when a source of the attention summary failed: do not claim "all clear". */
  error: boolean;
  participants: ParticipantRow[];
  surveys: SurveyRow[];
  responses: ResponseRow[];
  schedules: ScheduleRow[];
  protocolCount: number;
  hasConsentTexts: boolean;
  referenceNow: number;
}

const EMPTY: OverviewData = {
  loading: true,
  error: false,
  participants: [],
  surveys: [],
  responses: [],
  schedules: [],
  protocolCount: 0,
  hasConsentTexts: false,
  referenceNow: 0,
};

const NO_STUDY: OverviewData = { ...EMPTY, loading: false };

export function useOverviewData(studyId: string | undefined): OverviewData {
  // Data is kept with the study it belongs to: while another study's data
  // is held, this study is still loading.
  const [loaded, setLoaded] = useState<{ studyId: string; data: OverviewData } | null>(null);

  useEffect(() => {
    if (!studyId) return;
    let active = true;
    const setData = (data: OverviewData) => setLoaded({ studyId, data });

    (async () => {
      try {
        const [participants, surveyRes, protoRes, studyRes] = await Promise.all([
          fetchAll<ParticipantRow>((from, to) =>
            supabase.from('participants').select('*').eq('study_id', studyId).order('created_at', { ascending: false }).order('id').range(from, to)
          ),
          supabase.from('surveys').select('*, questions:questions(count)').eq('study_id', studyId).order('created_at', { ascending: false }),
          supabase.from('study_protocols').select('id', { count: 'exact', head: true }).eq('study_id', studyId),
          supabase.from('studies').select('participant_texts').eq('id', studyId).maybeSingle(),
        ]);
        const allSurveys = (surveyRes.data || []) as SurveyRow[];
        const surveyIds = allSurveys.map((s) => s.id);
        // Without surveys there is nothing to count; skip the queries instead of filtering on a dummy id.
        const [responses, schedules] = surveyIds.length
          ? await Promise.all([
              fetchAll<ResponseRow>((from, to) =>
                supabase.from('responses').select('id, created_at, survey_id, participant_id, schedule_id').in('survey_id', surveyIds).order('id').range(from, to)
              ),
              fetchAll<ScheduleRow>((from, to) =>
                supabase.from('schedules').select('id, status, trigger_time, survey_id, participant_id').in('survey_id', surveyIds).order('id').range(from, to)
              ),
            ])
          : [[], []];
        if (!active) return;
        const texts = (studyRes.data?.participant_texts as Record<string, { consent_body?: string }>) || {};
        setData({
          loading: false,
          error: Boolean(surveyRes.error),
          participants,
          surveys: allSurveys.filter((s) => s.is_active),
          responses,
          schedules,
          protocolCount: protoRes.count || 0,
          hasConsentTexts: Boolean(texts.en?.consent_body || texts.fi?.consent_body),
          referenceNow: Date.now(),
        });
      } catch {
        if (active) setData({ ...EMPTY, loading: false, error: true, referenceNow: Date.now() });
      }
    })();

    return () => {
      active = false;
    };
  }, [studyId]);

  if (!studyId) return NO_STUDY;
  return loaded?.studyId === studyId ? loaded.data : EMPTY;
}
