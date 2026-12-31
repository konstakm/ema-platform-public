import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './supabase';
import { getParticipantId } from './participantStorage';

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
  /** Steps already saved on the server, so a retry never inserts them twice. */
  done?: { responses?: boolean };
  timestamp: string;
}

type JobSteps = Pick<OfflineJob, 'payload' | 'scheduleId' | 'participantId' | 'isAcuteExperience' | 'done'>;

/**
 * Sends one submission step by step. Completed steps are recorded in `job.done`,
 * so calling it again after a failure continues where it stopped instead of
 * re-inserting responses.
 */
/**
 * A database error can carry the rejected row (participant id, answers).
 * Log only its code so nothing identifying reaches the console.
 */
export function errorCode(e: unknown): string {
  if (e && typeof e === 'object') {
    const { code, name } = e as { code?: unknown; name?: unknown };
    if (typeof code === 'string' && code) return code;
    if (typeof name === 'string' && name) return name;
  }
  return 'unknown';
}

/**
 * The server refused the answer for good: the study was closed, the
 * participant withdrew, or a rule refused the row (raised exception, row-level
 * security, constraint or data error). Unlike a network error or an expired
 * session, retrying can never succeed, so the answer must not wait in the
 * offline queue.
 */
export function isPermanentRejection(e: unknown): boolean {
  const code = errorCode(e);
  return code === 'P0001' || code === '42501' || /^2[23][0-9A-Z]{3}$/.test(code);
}

export async function runJob(job: JobSteps, sessionDate: string): Promise<void> {
  const done = (job.done ??= {});

  if (!done.responses) {
    // Scheduled prompts upsert; event-contingent ones (no schedule_id) insert.
    const { error } = job.scheduleId
      ? await supabase.from('responses').upsert(job.payload, { onConflict: 'schedule_id, question_id' })
      : await supabase.from('responses').insert(job.payload);
    if (error) throw error;
    done.responses = true;
  }

  if (job.scheduleId) {
    const { error } = await supabase.from('schedules').update({ status: 'completed' }).eq('id', job.scheduleId);
    if (error) {
      // The answers are already saved. If the prompt was closed (marked
      // missed, or cancelled with its study) meanwhile, the database refuses
      // the status change; retrying can never succeed, so treat the job as done.
      const { data } = await supabase.from('schedules').select('status').eq('id', job.scheduleId).maybeSingle();
      if (data?.status !== 'missed' && data?.status !== 'completed' && data?.status !== 'cancelled') throw error;
    }
  }

  if (job.isAcuteExperience) {
    const { error } = await supabase.rpc('schedule_post_intervention', {
      p_participant_id: job.participantId || null,
      p_session_date: sessionDate,
    });
    if (error) console.error('Failed to trigger post-intervention schedule', errorCode(error));
  }
}

/** Prompts whose answers are waiting in the offline queue. */
export const getQueuedScheduleIds = async (): Promise<Set<string>> => {
  try {
    const raw = await AsyncStorage.getItem(QUEUE_KEY);
    const queue: OfflineJob[] = raw ? JSON.parse(raw) : [];
    return new Set(queue.map((j) => j.scheduleId).filter((id): id is string => !!id));
  } catch {
    return new Set();
  }
};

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
      if (isPermanentRejection(err)) break;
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
    const progress = new Map<string, OfflineJob['done']>();
    // Answers belong to the participant who gave them. After someone else
    // joins on this device they can never be sent, so they are dropped.
    const currentParticipant = await getParticipantId();

    for (const job of queue) {
      if (job.participantId && job.participantId !== currentParticipant) {
        succeededIds.add(job.id);
        continue;
      }
      try {
        await withBackoff(() => runJob(job, job.timestamp));
        succeededIds.add(job.id);
        synced++;
      } catch (e) {
        if (isPermanentRejection(e)) {
          // Refused for good (e.g. the study closed meanwhile): drop it
          // instead of retrying it on every sync.
          console.warn('A queued answer was refused by the server and dropped', errorCode(e));
          succeededIds.add(job.id);
          continue;
        }
        console.error('Offline sync failed for a queued answer after retries', errorCode(e));
        progress.set(job.id, job.done);
      }
    }

    // Re-read the latest queue so jobs enqueued while sync was in flight are preserved
    const latestRaw = await AsyncStorage.getItem(QUEUE_KEY);
    const latestQueue: OfflineJob[] = latestRaw ? JSON.parse(latestRaw) : [];
    const remainingQueue = latestQueue
      .filter((j) => !succeededIds.has(j.id))
      .map((j) => (progress.has(j.id) ? { ...j, done: progress.get(j.id) } : j));

    remaining = remainingQueue.length;
    await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(remainingQueue));
  } catch (e) {
    console.error('Failed to process offline queue', errorCode(e));
  } finally {
    isSyncing = false;
  }

  return { synced, remaining };
};
