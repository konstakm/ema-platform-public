'use client';

import { useCallback, useEffect, useState } from 'react';
import { Repeat, Trash2, Shuffle, Pencil } from 'lucide-react';
import { supabase } from '@/utils/supabase';
import { formatDateTime, getDisplayPreferences, zonedParts, zonedToDate } from '@/utils/format';
import { Modal, useFeedback } from '@/components/UI/FeedbackProvider';
import { logAudit } from '@/utils/audit';
import { fetchAll } from '@/utils/fetchAll';
import { hasPassed, isSchedulable, movedExpiry, windowProblem } from '@/utils/scheduling';
import type { SurveyRow } from '@/types/ema';
import styles from './sends.module.css';
import { StableLabel } from '@/components/UI/Button';

interface ScheduleItem {
  id: string;
  survey_id: string;
  participant_id: string;
  trigger_time: string;
  status: string;
  recurrence?: string | null;
  window_start?: string | null;
  window_end?: string | null;
  expiry_minutes?: number | null;
  expires_at?: string | null;
  surveys?: { title?: string } | null;
  participants?: { access_code?: string; status?: string | null } | null;
}

/** A pending send for someone who withdrew or was archived: the scheduler never delivers it. */
const isStopped = (s: ScheduleItem) => s.status === 'pending' && !!s.participants && !isSchedulable(s.participants);

interface PromptQueueProps {
  studyId: string;
  surveys: SurveyRow[];
  /** Limits the queue to one survey. */
  surveyId?: string;
  /** Change it to reload after prompts were created elsewhere. */
  refreshKey?: number;
}

/** Pending, sent, answered and missed prompts, newest first. */
export function PromptQueue({ studyId, surveys, surveyId, refreshKey = 0 }: PromptQueueProps) {
  const { toast, confirm } = useFeedback();
  const [schedules, setSchedules] = useState<ScheduleItem[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [shown, setShown] = useState(50);
  const [editingSchedule, setEditingSchedule] = useState<ScheduleItem | null>(null);
  const [editSurveyId, setEditSurveyId] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editTime, setEditTime] = useState('');
  const [editRecurrence, setEditRecurrence] = useState('none');
  const [editWindowStart, setEditWindowStart] = useState('');
  const [editWindowEnd, setEditWindowEnd] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const openEditModal = (sch: ScheduleItem) => {
    const trigger = zonedParts(sch.trigger_time);
    setEditingSchedule(sch);
    setEditSurveyId(sch.survey_id || '');
    setEditDate(trigger.date);
    setEditTime(trigger.time);
    setEditRecurrence(sch.recurrence || 'none');
    setEditWindowStart(sch.window_start ? String(sch.window_start).slice(0, 5) : '');
    setEditWindowEnd(sch.window_end ? String(sch.window_end).slice(0, 5) : '');
  };

  const handleSaveScheduleEdit = async () => {
    if (!editingSchedule || !editDate || !editTime) {
      toast('Please specify both date and time.', 'error');
      return;
    }
    if (editWindowStart || editWindowEnd) {
      const problem = windowProblem(editWindowStart, editWindowEnd, 1, null);
      if (problem) {
        toast(problem, 'error');
        return;
      }
    }
    const nextTrigger = zonedToDate(editDate, editTime);
    if (Number.isNaN(nextTrigger.getTime())) {
      toast('Enter a valid date and time.', 'error');
      return;
    }
    // An untouched past time may be saved again; moving a send into the past would deliver it at once.
    const moved = Math.abs(nextTrigger.getTime() - Date.parse(editingSchedule.trigger_time)) >= 60_000;
    const cancelled = editingSchedule.status === 'cancelled';
    if ((moved || cancelled) && hasPassed(nextTrigger)) {
      toast('That time has already passed. Choose a later one.', 'error');
      return;
    }
    setSavingEdit(true);
    if (cancelled) {
      // Closing a study cancels its sends; nothing may go out while it is closed.
      const { data: study, error: studyError } = await supabase.from('studies').select('closed_at').eq('id', studyId).single();
      if (studyError || study?.closed_at) {
        setSavingEdit(false);
        toast(studyError ? `Failed to update schedule: ${studyError.message}` : 'This study is closed, so nothing can be sent. Reopen it first.', 'error');
        return;
      }
    }
    const nextExpires = movedExpiry(editingSchedule.trigger_time, editingSchedule.expires_at, nextTrigger, editingSchedule.expiry_minutes);
    // The push scheduler only sends pending rows: a sent or missed prompt moved
    // to a new time has to become pending again, or it is never delivered.
    const reopen = cancelled || editingSchedule.status === 'sent' || editingSchedule.status === 'missed';

    const { error } = await supabase
      .from('schedules')
      .update({
        survey_id: editSurveyId || editingSchedule.survey_id,
        trigger_time: nextTrigger.toISOString(),
        expires_at: nextExpires,
        recurrence: editRecurrence,
        window_start: editWindowStart ? `${editWindowStart}:00` : null,
        window_end: editWindowEnd ? `${editWindowEnd}:00` : null,
        ...(reopen ? { status: 'pending' } : {}),
      })
      .eq('id', editingSchedule.id);

    setSavingEdit(false);
    if (error) {
      toast(`Failed to update schedule: ${error.message}`, 'error');
    } else {
      void logAudit(studyId, 'Scheduled send moved', `Moved to ${formatDateTime(nextTrigger)}`);
      toast(cancelled ? 'The send is scheduled again.' : 'Scheduled send updated.', 'success');
      setEditingSchedule(null);
      fetchData();
    }
  };

  const surveyIdList = surveyId ?? surveys.map((s) => s.id).join(',');

  const loadSchedules = useCallback(async () => {
    if (!surveyIdList) return { rows: [] as ScheduleItem[], failed: false };
    try {
      const all = await fetchAll<ScheduleItem>((from, to) =>
        supabase
          .from('schedules')
          .select('*, surveys(title), participants(access_code, status)')
          .in('survey_id', surveyIdList.split(','))
          .order('trigger_time', { ascending: false })
          .order('id')
          .range(from, to) as unknown as PromiseLike<{ data: ScheduleItem[] | null; error: { message: string } | null }>
      );
      // What is still to come first, the soonest on top; then what has happened, newest first.
      // Sends stopped by a withdrawal are not waiting; they go with what has happened.
      const waiting = all.filter((s) => s.status === 'pending' && !isStopped(s)).reverse();
      const rest = all.filter((s) => s.status !== 'pending' || isStopped(s));
      return { rows: [...waiting, ...rest], failed: false };
    } catch (error) {
      console.error(error);
      return { rows: [] as ScheduleItem[], failed: true };
    }
  }, [surveyIdList]);

  const fetchData = useCallback(async () => {
    const result = await loadSchedules();
    if (!result.failed) setSchedules(result.rows);
    setLoadFailed(result.failed);
  }, [loadSchedules]);

  useEffect(() => {
    let cancelled = false;
    void loadSchedules().then((result) => {
      if (cancelled) return;
      if (!result.failed) setSchedules(result.rows);
      setLoadFailed(result.failed);
    });
    return () => {
      cancelled = true;
    };
  }, [loadSchedules, refreshKey]);

  const deleteSchedule = async (scheduleId: string) => {
    const ok = await confirm({
      title: 'Cancel scheduled send?',
      description: 'Removes this scheduled send (and stops future occurrences if recurring).',
      confirmLabel: 'Delete Schedule',
      danger: true,
    });
    if (!ok) return;
    const { error: delErr } = await supabase.from('schedules').delete().eq('id', scheduleId);
    if (delErr) {
      toast(`Failed to remove schedule: ${delErr.message}`, 'error');
      return;
    }
    toast('Schedule removed.', 'success');
    fetchData();
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'pending':
        return <span className={styles.statusPending}>PENDING</span>;
      case 'sent':
        return <span className={styles.statusSent}>SENT</span>;
      case 'completed':
        return (
          <span
            style={{
              background: 'var(--success-bg)',
              color: 'var(--success)',
              padding: 'var(--space-1) var(--space-2)',
              borderRadius: 'var(--radius-full)',
              fontSize: 'var(--text-xs)',
              fontWeight: 700,
            }}
          >
            COMPLETED
          </span>
        );
      case 'missed':
        return (
          <span
            style={{
              background: 'var(--danger-bg)',
              color: 'var(--danger)',
              padding: 'var(--space-1) var(--space-2)',
              borderRadius: 'var(--radius-full)',
              fontSize: 'var(--text-xs)',
              fontWeight: 700,
            }}
          >
            MISSED
          </span>
        );
      default:
        return <span>{status.toUpperCase()}</span>;
    }
  };

  const recurrenceLabel = (r: string) => {
    const labels: Record<string, string> = {
      hourly: 'Hourly',
      daily: 'Daily',
      weekly: 'Weekly',
      monthly: 'Monthly',
    };
    return labels[r] ?? r;
  };

  const zoneName = getDisplayPreferences().timeZone.replace(/_/g, ' ');

  return (
    <>
      <div className={`bento-card ${styles.card}`}>
        <div className={styles.queueHeader}>
          <h2 style={{ margin: 0 }}>{surveyId ? 'Upcoming and sent' : 'Send queue'}</h2>
          {/* The scheduler only accepts its own secret (it sends for every study), so a
              browser cannot start it: say when sends go out instead of offering a button. */}
          <span style={{ color: 'var(--foreground-muted)', fontSize: 'var(--text-sm)' }}>
            Sends go out automatically every 5 minutes.
          </span>
        </div>
        <table className={`${styles.table} table-cards`}>
          <thead>
            <tr>
              <th>Status</th>
              {!surveyId && <th>Survey</th>}
              <th>Participant</th>
              <th>Send time</th>
              <th>Repeat</th>
              <th>Window</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {schedules.slice(0, shown).map((sch) => (
              <tr key={sch.id}>
                <td data-label="Status">
                  {isStopped(sch) ? (
                    <span title={`${sch.participants?.access_code ?? 'This participant'} is ${sch.participants?.status}: this send is never delivered.`}>
                      STOPPED
                    </span>
                  ) : (
                    getStatusBadge(sch.status)
                  )}
                </td>
                {!surveyId && <td data-label="Survey" style={{ fontWeight: 500 }}>{sch.surveys?.title}</td>}
                <td data-label="Participant">
                  <span className="code-chip">{sch.participants?.access_code}</span>
                </td>
                <td data-label="Send time" className="tabular-nums" style={{ fontSize: 'var(--text-sm)', color: 'var(--foreground-muted)' }}>
                  {formatDateTime(sch.trigger_time)}
                </td>
                <td data-label="Repeat" className={sch.recurrence && sch.recurrence !== 'none' ? undefined : styles.emptyOnPhone}>
                  {sch.recurrence && sch.recurrence !== 'none' ? (
                    <span className="code-chip">
                      <Repeat size={12} /> {recurrenceLabel(sch.recurrence)}
                    </span>
                  ) : (
                    '—'
                  )}
                </td>
                <td data-label="Window" className={sch.window_start && sch.window_end ? undefined : styles.emptyOnPhone}>
                  {sch.window_start && sch.window_end ? (
                    <span className={styles.statusWindow}>
                      <Shuffle size={12} /> {sch.window_start.slice(0, 5)}–{sch.window_end.slice(0, 5)}
                    </span>
                  ) : (
                    '—'
                  )}
                </td>
                <td style={{ textAlign: 'right' }}>
                  <div style={{ display: 'inline-flex', gap: 'var(--space-1)', justifyContent: 'flex-end' }}>
                    {sch.status !== 'completed' && isSchedulable(sch.participants ?? {}) && (
                      <button
                        type="button"
                        className="btn"
                        style={{ padding: 'var(--space-1) var(--space-2)' }}
                        onClick={() => openEditModal(sch)}
                        aria-label="Edit schedule"
                        title="Edit scheduled send"
                      >
                        <Pencil size={14} />
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-danger"
                      style={{ padding: 'var(--space-1) var(--space-2)' }}
                      onClick={() => deleteSchedule(sch.id)}
                      aria-label="Delete schedule"
                      title="Delete schedule"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {loadFailed && (
              <tr>
                <td colSpan={surveyId ? 6 : 7} role="alert" style={{ textAlign: 'center', color: 'var(--danger)', padding: 'var(--space-6)' }}>
                  Could not load the queue{schedules.length > 0 ? ', so this list may be out of date' : ''}.{' '}
                  <button type="button" className="btn btn-sm" onClick={() => void fetchData()}>
                    Retry
                  </button>
                </td>
              </tr>
            )}
            {schedules.length === 0 && !loadFailed && (
              <tr>
                <td colSpan={surveyId ? 6 : 7} style={{ textAlign: 'center', color: 'var(--foreground-muted)', padding: 'var(--space-8)' }}>
                  Nothing queued yet. Prompts appear here once participants have a schedule, or when you send one.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {schedules.length > shown && (
          <button type="button" className="btn" onClick={() => setShown((n) => n + 100)}>
            {`Show more (${schedules.length - shown} left)`}
          </button>
        )}
      </div>

      <Modal
        open={Boolean(editingSchedule)}
        onClose={() => setEditingSchedule(null)}
        title={`Edit scheduled send (${editingSchedule?.participants?.access_code || ''})`}
      >
        <div style={{ display: 'grid', gap: 'var(--space-4)' }}>
          <p className={styles.zoneHint} style={{ margin: 0 }}>{`Send date and time are in ${zoneName}.`}</p>
          <div className={styles.formGroup} style={{ margin: 0 }}>
            <label htmlFor="schedules-survey-instrument">Survey</label>
            <select
              id="schedules-survey-instrument"
              className="ema-select"
              value={editSurveyId}
              onChange={(e) => setEditSurveyId(e.target.value)}
            >
              {surveys.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}>
            <div className={styles.formGroup} style={{ margin: 0 }}>
              <label htmlFor="schedules-trigger-date">Send date</label>
              <input
                id="schedules-trigger-date"
                type="date"
                className="ema-input"
                value={editDate}
                onChange={(e) => setEditDate(e.target.value)}
              />
            </div>
            <div className={styles.formGroup} style={{ margin: 0 }}>
              <label htmlFor="schedules-trigger-time">Send time</label>
              <input
                id="schedules-trigger-time"
                type="time"
                className="ema-input"
                value={editTime}
                onChange={(e) => setEditTime(e.target.value)}
              />
            </div>
          </div>

          <div className={styles.formGroup} style={{ margin: 0 }}>
            <label htmlFor="schedules-repeat">Repeat</label>
            <select
              id="schedules-repeat"
              className="ema-select"
              value={editRecurrence}
              onChange={(e) => setEditRecurrence(e.target.value)}
            >
              <option value="none">Once</option>
              <option value="hourly">Hourly</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
            </select>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}>
            <div className={styles.formGroup} style={{ margin: 0 }}>
              <label htmlFor="schedules-window-start-optional">Window Start (optional)</label>
              <input
                id="schedules-window-start-optional"
                type="time"
                className="ema-input"
                value={editWindowStart}
                onChange={(e) => setEditWindowStart(e.target.value)}
              />
            </div>
            <div className={styles.formGroup} style={{ margin: 0 }}>
              <label htmlFor="schedules-window-end-optional">Window End (optional)</label>
              <input
                id="schedules-window-end-optional"
                type="time"
                className="ema-input"
                value={editWindowEnd}
                onChange={(e) => setEditWindowEnd(e.target.value)}
              />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)', marginTop: 'var(--space-2)' }}>
            <button type="button" className="btn" onClick={() => setEditingSchedule(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleSaveScheduleEdit}
              disabled={savingEdit}
            >
              <StableLabel current={savingEdit ? 'Saving...' : 'Save Changes'} labels={['Saving...', 'Save Changes']} />
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}
