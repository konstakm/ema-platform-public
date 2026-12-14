'use client';

import { useCallback, useEffect, useState } from 'react';
import { Lock, Unlock } from 'lucide-react';
import { supabase } from '@/utils/supabase';
import { formatDate, formatDateTime } from '@/utils/format';
import { useFeedback } from '@/components/UI/FeedbackProvider';

interface Status {
  closed_at: string | null;
  delete_data_after: string | null;
  data_deleted_at: string | null;
}

interface Erasure {
  id: number;
  erased_at: string;
  answers_deleted: number;
  reason: string | null;
}

const fetchStatus = (studyId: string) =>
  Promise.all([
    supabase.from('studies').select('closed_at, delete_data_after, data_deleted_at').eq('id', studyId).maybeSingle(),
    supabase.from('participant_erasures').select('id, erased_at, answers_deleted, reason').eq('study_id', studyId).order('erased_at', { ascending: false }),
  ]);

const isoDate = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Closing a study and the GDPR record: once closed, the study takes no new participants or
 * answers and sends no notifications, and all participant data is deleted on the chosen date
 * (purge_closed_studies, run daily). Owners act; the database enforces it.
 */
export default function StudyStatus({ studyId }: { studyId: string }) {
  const { toast, confirm } = useFeedback();
  const [status, setStatus] = useState<Status | null>(null);
  const [erasures, setErasures] = useState<Erasure[]>([]);
  const [deleteAfter, setDeleteAfter] = useState(() => isoDate(new Date(Date.now() + 365 * 86400000)));
  const [busy, setBusy] = useState(false);

  const apply = useCallback(
    ([s, e]: Awaited<ReturnType<typeof fetchStatus>>) => {
      if (s.error || e.error) {
        toast(`Could not load the study status: ${(s.error || e.error)?.message}`, 'error');
        return;
      }
      setStatus((s.data as Status) ?? null);
      setErasures((e.data as Erasure[]) ?? []);
      if (s.data?.delete_data_after) setDeleteAfter(s.data.delete_data_after);
    },
    [toast]
  );

  const load = useCallback(async () => apply(await fetchStatus(studyId)), [studyId, apply]);

  useEffect(() => {
    let active = true;
    void fetchStatus(studyId).then((result) => {
      if (active) apply(result);
    });
    return () => {
      active = false;
    };
  }, [studyId, apply]);

  const run = async (fn: () => PromiseLike<{ error: { message: string } | null }>, done: string) => {
    setBusy(true);
    try {
      const { error } = await fn();
      toast(error ? error.message : done, error ? 'error' : 'success');
      await load();
    } finally {
      setBusy(false);
    }
  };

  const close = async () => {
    const firstTime = !status?.closed_at;
    // Ask only about a date the database will accept.
    if (!deleteAfter || deleteAfter < isoDate(new Date())) {
      toast('Choose a deletion date that is today or later.', 'error');
      return;
    }
    if (
      firstTime &&
      !(await confirm({
        title: 'Close this study?',
        description: `New participants can no longer join, pending notifications are cancelled and no new answers are accepted. All participant data will be deleted on ${formatDate(deleteAfter)}.`,
        confirmLabel: 'Close study',
        danger: true,
      }))
    )
      return;
    await run(
      () => supabase.rpc('close_study', { p_study_id: studyId, p_delete_data_after: deleteAfter }),
      firstTime ? `Closed. Participant data will be deleted on ${formatDate(deleteAfter)}.` : `Deletion date set to ${formatDate(deleteAfter)}.`
    );
  };

  const reopen = async () => {
    const ok = await confirm({
      title: 'Reopen this study?',
      description: 'Participants can join and answer again. Cancelled notifications are not restored.',
      confirmLabel: 'Reopen',
    });
    if (ok) await run(() => supabase.rpc('reopen_study', { p_study_id: studyId }), 'Reopened.');
  };

  if (!status) return null;

  return (
    <section className="bento-card" style={{ padding: 'var(--space-5)' }}>
      <h2 style={{ marginTop: 0 }}>Study status and data deletion</h2>

      {status.data_deleted_at ? (
        <p>
          {`Closed. All participant data was deleted on ${formatDate(status.data_deleted_at)}. The study design (surveys, schedules) is kept.`}
        </p>
      ) : status.closed_at ? (
        <p>
          {`Closed on ${formatDate(status.closed_at)}: no new participants, answers or notifications. All participant data will be deleted on ${status.delete_data_after ? formatDate(status.delete_data_after) : '—'}. Export the data before then.`}
        </p>
      ) : (
        <p style={{ color: 'var(--foreground-muted)' }}>
          <strong>Open.</strong>{' '}When data collection ends, close the study and choose when its participant data is deleted, as your data management plan and privacy notice say.
        </p>
      )}

      {!status.data_deleted_at && (
        <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', alignItems: 'center' }}>
          <label style={{ fontSize: 'var(--text-sm)' }}>
            Delete participant data on{' '}
            <input type="date" className="ema-input" value={deleteAfter} min={isoDate(new Date())} onChange={(e) => setDeleteAfter(e.target.value)} />
          </label>
          <button type="button" className="btn btn-primary" onClick={close} disabled={busy}>
            <Lock size={16} aria-hidden="true" /> {status.closed_at ? 'Change date' : 'Close study'}
          </button>
          {status.closed_at && (
            <button type="button" className="btn" onClick={reopen} disabled={busy}>
              <Unlock size={16} aria-hidden="true" />{' '}Reopen
            </button>
          )}
        </div>
      )}

      <h3 style={{ marginBottom: 'var(--space-2)' }}>Data erased on request</h3>
      {erasures.length === 0 ? (
        <p style={{ color: 'var(--foreground-muted)', fontSize: 'var(--text-sm)', marginTop: 0 }}>
          {'None. Owners erase a participant\'s data from the Participants page (row menu, Erase permanently).'}
        </p>
      ) : (
        <ul style={{ fontSize: 'var(--text-sm)', marginTop: 0 }}>
          {erasures.map((e) => (
            <li key={e.id}>
              {(e.answers_deleted === 1 ? `${formatDateTime(e.erased_at)}: one participant, ${e.answers_deleted} answer` : `${formatDateTime(e.erased_at)}: one participant, ${e.answers_deleted} answers`)}{e.reason ? ` (${e.reason})` : ''}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
