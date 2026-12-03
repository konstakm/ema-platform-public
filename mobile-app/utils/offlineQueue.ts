import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './supabase';

const QUEUE_KEY = 'ema_offline_queue';
const SURVEY_CACHE_PREFIX = 'ema_survey_cache_';

export const cacheSurveyData = async (surveyId: string, data: any) => {
  try {
    await AsyncStorage.setItem(`${SURVEY_CACHE_PREFIX}${surveyId}`, JSON.stringify(data));
  } catch {
    // non-fatal
  }
};

export const getCachedSurveyData = async (surveyId: string): Promise<any | null> => {
  try {
    const raw = await AsyncStorage.getItem(`${SURVEY_CACHE_PREFIX}${surveyId}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export interface OfflineJob {
  id: string;
  payload: any[];
  scheduleId: string | null;
  participantId: string;
  isAcuteExperience: boolean;
  safetyAlerts?: any[];
  timestamp: string;
}

export const getOfflineQueueCount = async (): Promise<number> => {
  try {
    const existing = await AsyncStorage.getItem(QUEUE_KEY);
    if (!existing) return 0;
    const queue: OfflineJob[] = JSON.parse(existing);
    return Array.isArray(queue) ? queue.length : 0;
  } catch {
    return 0;
  }
};

export const enqueueJob = async (job: Omit<OfflineJob, 'id' | 'timestamp'>) => {
  try {
    const existing = await AsyncStorage.getItem(QUEUE_KEY);
    const queue: OfflineJob[] = existing ? JSON.parse(existing) : [];

    queue.push({
      ...job,
      id: Date.now().toString() + Math.random().toString(),
      timestamp: new Date().toISOString(),
    });

    await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  } catch (e) {
    console.error('Failed to enqueue offline job', e);
  }
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function withBackoff<T>(fn: () => Promise<T>, maxAttempts = 3, baseDelayMs = 300): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts) {
        const delay = baseDelayMs * Math.pow(3, attempt - 1) + Math.floor(Math.random() * 120);
        await sleep(delay);
      }
    }
  }
  throw lastError;
}

let isSyncing = false;

export const syncOfflineQueue = async (): Promise<{ synced: number; remaining: number }> => {
  if (isSyncing) {
    const remaining = await getOfflineQueueCount();
    return { synced: 0, remaining };
  }

  let synced = 0;
  let remaining = 0;

  try {
    isSyncing = true;
    const existing = await AsyncStorage.getItem(QUEUE_KEY);
    if (!existing) return { synced: 0, remaining: 0 };

    const queue: OfflineJob[] = JSON.parse(existing);
    if (queue.length === 0) return { synced: 0, remaining: 0 };

    const succeededIds = new Set<string>();

    for (const job of queue) {
      try {
        await withBackoff(async () => {
          // 1. Insert responses (use upsert for scheduled prompts; insert for event-contingent where schedule_id is null)
          if (job.scheduleId) {
            const { error: insertError } = await supabase
              .from('responses')
              .upsert(job.payload, { onConflict: 'schedule_id, question_id' });
            if (insertError) throw insertError;
          } else {
            const { error: insertError } = await supabase
              .from('responses')
              .insert(job.payload);
            if (insertError) throw insertError;
          }

          // 2. Flush any deferred clinical safety alerts
          if (job.safetyAlerts && job.safetyAlerts.length > 0) {
            const { error: alertError } = await supabase
              .from('safety_alerts')
              .insert(job.safetyAlerts);
            if (alertError) throw alertError;
          }

          // 3. Mark schedule completed
          if (job.scheduleId) {
            const { error: scheduleError } = await supabase
              .from('schedules')
              .update({ status: 'completed' })
              .eq('id', job.scheduleId);

            if (scheduleError) throw scheduleError;
          }

          // 4. Trigger RPC if needed
          if (job.isAcuteExperience) {
            const { error: rpcError } = await supabase.rpc('schedule_post_intervention', {
              p_participant_id: job.participantId,
              p_session_date: job.timestamp,
            });
            if (rpcError) console.error('Offline sync: Failed to trigger post-intervention schedule', rpcError);
          }
        });
        succeededIds.add(job.id);
        synced++;
      } catch (e) {
        console.error('Offline sync failed for job after retries', job.id, e);
      }
    }

    // Re-read the latest queue so jobs enqueued while sync was in flight are preserved
    const latestRaw = await AsyncStorage.getItem(QUEUE_KEY);
    const latestQueue: OfflineJob[] = latestRaw ? JSON.parse(latestRaw) : [];
    const remainingQueue = latestQueue.filter((j) => !succeededIds.has(j.id));

    remaining = remainingQueue.length;
    await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(remainingQueue));
  } catch (e) {
    console.error('Failed to process offline queue', e);
  } finally {
    isSyncing = false;
  }

  return { synced, remaining };
};
