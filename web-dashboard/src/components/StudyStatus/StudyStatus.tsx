'use client';

import { useCallback, useEffect, useState } from 'react';
import { Lock, Unlock } from 'lucide-react';
import { supabase } from '@/utils/supabase';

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

function isoDate(d: Date) {
  return d.toISOString().slice(0, 10);
}

// Closing a study and the GDPR record: once closed, the study takes no new
// participants or answers and sends no notifications, and all participant
// data is deleted on the chosen date (purge_closed_studies, run daily).
// Owners act; the database enforces it.
export default function StudyStatus({ studyId }: { studyId: string }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [erasures, setErasures] = useState<Erasure[]>([]);
  const [deleteAfter, setDeleteAfter] = useState(isoDate(new Date(Date.now() + 365 * 86400000)));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  const load = useCallback(async () => {
    const [{ data: s }, { data: e }] = await Promise.all([
      supabase.from('studies').select('closed_at, delete_data_after, data_deleted_at').eq('id', studyId).maybeSingle(),
      supabase.from('participant_erasures').select('id, erased_at, answers_deleted, reason').eq('study_id', studyId).order('erased_at', { ascending: false }),
    ]);
    setStatus((s as Status) ?? null);
    setErasures((e as Erasure[]) ?? []);
    if (s?.delete_data_after) setDeleteAfter(s.delete_data_after);
  }, [studyId]);

  useEffect(() => {
    load();
  }, [load]);

  const run = async (fn: () => PromiseLike<{ error: { message: string } | null }>, done: string) => {
    setBusy(true);
    setMessage(null);
    const { error } = await fn();
    setMessage(error ? { text: error.message, error: true } : { text: done, error: false });
    await load();
    setBusy(false);
  };

  const close = () => {
    const firstTime = !status?.closed_at;
    if (firstTime && !window.confirm(
      `Close this study? New participants can no longer join, pending notifications are cancelled and no new answers are accepted. All participant data will be deleted on ${deleteAfter}.`
    )) return;
    run(
      () => supabase.rpc('close_study', { p_study_id: studyId, p_delete_data_after: deleteAfter }),
      firstTime ? `Closed. Participant data will be deleted on ${deleteAfter}.` : `Deletion date set to ${deleteAfter}.`
    );
  };

  const reopen = () => {
    if (!window.confirm('Reopen this study? Participants can join and answer again. Cancelled notifications are not restored.')) return;
    run(() => supabase.rpc('reopen_study', { p_study_id: studyId }), 'Reopened.');
  };

  if (!status) return null;

  const box: React.CSSProperties = { marginTop: '2rem', padding: '1.5rem', borderRadius: 'var(--radius-lg)' };

  return (
    <section className="glass" style={box}>
      <h2 style={{ marginTop: 0 }}>Study status and data deletion</h2>

      {status.data_deleted_at ? (
        <p>
          Closed. All participant data was deleted on {new Date(status.data_deleted_at).toLocaleDateString()}. The study
          design (surveys, protocol) is kept.
        </p>
      ) : status.closed_at ? (
        <p>
          <strong>Closed</strong> on {new Date(status.closed_at).toLocaleDateString()}: no new participants, answers or
          notifications. All participant data will be deleted on <strong>{status.delete_data_after}</strong>. Export the
          data before then.
        </p>
      ) : (
        <p style={{ opacity: 0.8 }}>
          <strong>Open.</strong> When data collection ends, close the study and choose when its participant data is
          deleted, as your data management plan and privacy notice say.
        </p>
      )}

      {!status.data_deleted_at && (
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <label style={{ fontSize: '0.9rem' }}>
            Delete participant data on{' '}
            <input type="date" value={deleteAfter} min={isoDate(new Date())} onChange={(e) => setDeleteAfter(e.target.value)} />
          </label>
          <button className="btn btn-primary" onClick={close} disabled={busy}>
            <Lock size={16} /> {status.closed_at ? 'Change date' : 'Close study'}
          </button>
          {status.closed_at && (
            <button className="btn" onClick={reopen} disabled={busy}>
              <Unlock size={16} /> Reopen
            </button>
          )}
        </div>
      )}
      {message && (
        <p style={{ color: message.error ? 'var(--danger)' : 'var(--primary)', fontSize: '0.9rem' }}>{message.text}</p>
      )}

      <h3 style={{ marginBottom: '0.5rem' }}>Erasures on request</h3>
      {erasures.length === 0 ? (
        <p style={{ opacity: 0.6, fontSize: '0.9rem', marginTop: 0 }}>
          None. Owners erase a participant&apos;s data from the Participants page (Erase data).
        </p>
      ) : (
        <ul style={{ fontSize: '0.9rem', marginTop: 0 }}>
          {erasures.map((e) => (
            <li key={e.id}>
              {new Date(e.erased_at).toLocaleString()}: one participant, {e.answers_deleted} answers
              {e.reason ? ` (${e.reason})` : ''}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
