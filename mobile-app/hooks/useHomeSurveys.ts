import { useCallback, useRef, useState } from 'react';
import { readParticipant } from '../utils/participantStorage';
import { supabase } from '../utils/supabase';
import { getOfflineQueueCount, getQueuedScheduleIds, syncOfflineQueue } from '../utils/offlineQueue';
import { syncLocalNotificationsAndTimezone } from './usePushNotifications';

const byTriggerDesc = (a: any, b: any) =>
  new Date(b.trigger_time).getTime() - new Date(a.trigger_time).getTime();

/** Loads the participant's open, completed and self-initiated surveys, syncing the offline queue first. */
export function useHomeSurveys() {
  const [pendingSurveys, setPendingSurveys] = useState<any[]>([]);
  const [completedSurveys, setCompletedSurveys] = useState<any[]>([]);
  const [eventSurveys, setEventSurveys] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [participantCode, setParticipantCode] = useState<string | null>(null);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [nextUpcomingTime, setNextUpcomingTime] = useState<string | null>(null);
  // The last load failed (offline or a server error). The screen keeps what it
  // showed before, but must not claim there is nothing to answer.
  const [loadError, setLoadError] = useState(false);
  // Focus, app-resume and push can all trigger a load; only the newest one may write state.
  const latestRequest = useRef(0);

  const fetchSurveys = useCallback(
    async (isRefresh = false) => {
      const request = ++latestRequest.current;
      if (!isRefresh) setLoading(true);
      else setRefreshing(true);
      const stale = () => request !== latestRequest.current;
      const finish = () => {
        setLoading(false);
        setRefreshing(false);
      };

      const syncRes = await syncOfflineQueue();
      const syncCount = syncRes.remaining ?? (await getOfflineQueueCount());
      const queuedScheduleIds = await getQueuedScheduleIds();
      const { id: pId, code: pCode } = await readParticipant();
      if (stale()) return;
      setPendingSyncCount(syncCount);
      setParticipantCode(pCode);

      if (!pId) return finish();

      const { data: pRow, error: pError } = await supabase
        .from('participants')
        .select('study_id, studies(schedule_mode)')
        .eq('id', pId)
        .maybeSingle();
      // Offline or a server error: keep what is already on screen rather than
      // showing "no surveys". supabase-js reports these as `error`.
      if (pError && !stale()) setLoadError(true);
      if (pError || !pRow?.study_id || stale()) return finish();

      const studyId = pRow?.study_id;
      const studyRel = (pRow as any)?.studies;
      const scheduleMode = studyRel?.schedule_mode || 'enrollment';

      let surveysQuery = supabase
        .from('surveys')
        .select('*')
        .eq('is_active', true)
        .order('created_at', { ascending: false });
      surveysQuery = surveysQuery.eq('study_id', studyId);

      const [surveysRes, responsesRes, schedulesRes] = await Promise.all([
        surveysQuery,
        // Only anchor-event studies hide event check-ins that were already answered.
        scheduleMode === 'anchor_event'
          ? supabase.from('responses').select('survey_id').eq('participant_id', pId)
          : Promise.resolve({ data: null, error: null }),
        supabase.from('schedules').select('*, surveys(*)').eq('participant_id', pId),
      ]);
      if (stale()) return;
      if (surveysRes.error || responsesRes.error || schedulesRes.error) {
        setLoadError(true);
        return finish();
      }
      setLoadError(false);
      const activeSurveys = surveysRes.data;
      const responsesData = responsesRes.data;
      const scheduleData = schedulesRes.data;
      if (stale()) return;

      if (scheduleData) syncLocalNotificationsAndTimezone(scheduleData, pId);

      const completedEventSet = new Set(responsesData?.map((r) => r.survey_id) || []);
      const events = activeSurveys?.filter((s) => s.trigger_type === 'event') || [];
      setEventSurveys(
        scheduleMode === 'anchor_event' ? events.filter((s) => !completedEventSet.has(s.id)) : events
      );

      const now = Date.now();
      const bufferEnd = now + 5 * 60000;
      const pendingBySurvey: Record<string, any> = {};
      const completed: any[] = [];
      const expiredIds: string[] = [];
      let earliestFutureMs: number | null = null;

      for (const sch of scheduleData || []) {
        // An older version's prompt is shown only once it was sent with that
        // version: publishing a revision moves waiting prompts to the new one.
        if (!sch.surveys?.is_active && sch.status !== 'sent') continue;

        // Answered offline and waiting to sync: show it as done, so it is
        // neither answered twice nor marked missed.
        const status = queuedScheduleIds.has(sch.id) ? 'completed' : sch.status;

        if ((status === 'pending' || status === 'sent') && sch.expires_at && new Date(sch.expires_at).getTime() < now) {
          expiredIds.push(sch.id);
          continue;
        }

        const item = {
          ...sch.surveys,
          schedule_id: sch.id,
          trigger_time: sch.trigger_time,
          expires_at: sch.expires_at || null,
          status,
        };

        if (status === 'completed') {
          completed.push(item);
        } else if (status === 'sent' || status === 'pending') {
          const triggerMs = new Date(sch.trigger_time).getTime();
          if (status === 'sent' || triggerMs <= bufferEnd) {
            // One card per survey: keep the most recent prompt.
            const prev = pendingBySurvey[item.id];
            if (!prev || new Date(item.trigger_time) > new Date(prev.trigger_time)) pendingBySurvey[item.id] = item;
          } else if (earliestFutureMs === null || triggerMs < earliestFutureMs) {
            earliestFutureMs = triggerMs;
          }
        }
      }

      // Prompts nobody answered in time: mark them missed in one request.
      if (expiredIds.length > 0) {
        void supabase.from('schedules').update({ status: 'missed' }).in('id', expiredIds);
      }

      setNextUpcomingTime(earliestFutureMs ? new Date(earliestFutureMs).toISOString() : null);
      setPendingSurveys(Object.values(pendingBySurvey).sort(byTriggerDesc));
      setCompletedSurveys(completed.sort(byTriggerDesc));
      finish();
    },
    []
  );

  return {
    fetchSurveys,
    pendingSurveys,
    completedSurveys,
    eventSurveys,
    loading,
    refreshing,
    participantCode,
    pendingSyncCount,
    nextUpcomingTime,
    loadError,
  };
}
