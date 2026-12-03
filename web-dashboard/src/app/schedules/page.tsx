'use client';

import { useCallback, useEffect, useState } from 'react';
import { Send, Clock, Repeat, Trash2, Shuffle, Pencil } from 'lucide-react';
import { supabase } from '@/utils/supabase';
import { formatDateTime } from '@/utils/format';
import { useStudy } from '@/components/StudyContext/StudyContext';
import { Modal, useFeedback } from '@/components/UI/FeedbackProvider';
import { InfoGuide } from '@/components/UI/InfoGuide';
import { logAudit } from '@/utils/audit';
import { getErrorMessage, type ParticipantRow, type SurveyRow } from '@/types/ema';
import styles from './page.module.css';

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
  participants?: { access_code?: string } | null;
}

export default function SchedulesDashboard() {
  const { activeStudy } = useStudy();
  const { toast, confirm } = useFeedback();
  const [surveys, setSurveys] = useState<SurveyRow[]>([]);
  const [participants, setParticipants] = useState<ParticipantRow[]>([]);
  const [schedules, setSchedules] = useState<ScheduleItem[]>([]);

  const [selectedSurvey, setSelectedSurvey] = useState('');
  const [selectedParticipant, setSelectedParticipant] = useState('ALL');
  const [scheduleDate, setScheduleDate] = useState('');
  const [scheduleTime, setScheduleTime] = useState('');
  const [recurrence, setRecurrence] = useState('none');
  const [recurrenceEnd, setRecurrenceEnd] = useState('');
  const [useTimeWindow, setUseTimeWindow] = useState(false);
  const [windowStart, setWindowStart] = useState('09:00');
  const [windowEnd, setWindowEnd] = useState('20:00');

  const [loading, setLoading] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<ScheduleItem | null>(null);
  const [editSurveyId, setEditSurveyId] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editTime, setEditTime] = useState('');
  const [editRecurrence, setEditRecurrence] = useState('none');
  const [editWindowStart, setEditWindowStart] = useState('');
  const [editWindowEnd, setEditWindowEnd] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const openEditModal = (sch: ScheduleItem) => {
    const dt = new Date(sch.trigger_time);
    const pad = (n: number) => String(n).padStart(2, '0');
    setEditingSchedule(sch);
    setEditSurveyId(sch.survey_id || '');
    setEditDate(`${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`);
    setEditTime(`${pad(dt.getHours())}:${pad(dt.getMinutes())}`);
    setEditRecurrence(sch.recurrence || 'none');
    setEditWindowStart(sch.window_start ? String(sch.window_start).slice(0, 5) : '');
    setEditWindowEnd(sch.window_end ? String(sch.window_end).slice(0, 5) : '');
  };

  const handleSaveScheduleEdit = async () => {
    if (!editingSchedule || !editDate || !editTime) {
      toast('Please specify both date and time.', 'error');
      return;
    }
    setSavingEdit(true);
    const nextTrigger = new Date(`${editDate}T${editTime}:00`);
    const nextExpires = editingSchedule.expiry_minutes
      ? new Date(nextTrigger.getTime() + Number(editingSchedule.expiry_minutes) * 60_000).toISOString()
      : editingSchedule.expires_at ?? null;

    const { error } = await supabase
      .from('schedules')
      .update({
        survey_id: editSurveyId || editingSchedule.survey_id,
        trigger_time: nextTrigger.toISOString(),
        expires_at: nextExpires,
        recurrence: editRecurrence,
        window_start: editWindowStart ? `${editWindowStart}:00` : null,
        window_end: editWindowEnd ? `${editWindowEnd}:00` : null,
      })
      .eq('id', editingSchedule.id);

    setSavingEdit(false);
    if (error) {
      toast(`Failed to update schedule: ${error.message}`, 'error');
    } else {
      void logAudit(
        activeStudy?.id,
        'schedule.updated',
        `${editingSchedule.participants?.access_code || editingSchedule.participant_id} → ${formatDateTime(nextTrigger)}`
      );
      toast('Scheduled prompt updated.', 'success');
      setEditingSchedule(null);
      fetchData();
    }
  };

  const triggerNotifications = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('push-scheduler');
      if (error) throw error;
      toast(
        `Notification engine executed (${data?.processed ?? data?.sent ?? 0} dispatches processed).`,
        'success'
      );
      fetchData();
    } catch (err: unknown) {
      toast(`Notification engine error: ${getErrorMessage(err)}`, 'error');
    } finally {
      setLoading(false);
    }
  };

  const fetchData = useCallback(async () => {
    if (!activeStudy) return;

    const [surveysRes, participantsRes] = await Promise.all([
      supabase
        .from('surveys')
        .select('*')
        .eq('is_active', true)
        .eq('study_id', activeStudy.id)
        .order('created_at', { ascending: false }),
      supabase
        .from('participants')
        .select('*')
        .eq('study_id', activeStudy.id)
        .order('created_at', { ascending: false }),
    ]);

    const surveyIds = surveysRes.data?.map((s) => s.id) || [];

    const schedulesRes = await supabase
      .from('schedules')
      .select('*, surveys(title), participants(access_code)')
      .in('survey_id', surveyIds.length > 0 ? surveyIds : ['00000000-0000-0000-0000-000000000000'])
      .order('trigger_time', { ascending: false })
      .limit(50);

    if (surveysRes.data) setSurveys(surveysRes.data);
    if (participantsRes.data) setParticipants(participantsRes.data);
    if (schedulesRes.data) setSchedules(schedulesRes.data);
  }, [activeStudy]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!cancelled) await fetchData();
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [fetchData]);

  function randomTimeBetween(start: string, end: string): string {
    const [startH, startM] = start.split(':').map(Number);
    const [endH, endM] = end.split(':').map(Number);
    const startMinutes = startH * 60 + startM;
    const endMinutes = endH * 60 + endM;
    const randomMinutes =
      startMinutes + Math.floor(Math.random() * Math.max(1, endMinutes - startMinutes));
    const h = String(Math.floor(randomMinutes / 60)).padStart(2, '0');
    const m = String(randomMinutes % 60).padStart(2, '0');
    return `${h}:${m}`;
  }

  const handleSendNow = async () => {
    await createSchedule(new Date());
  };

  const handleSchedule = async () => {
    if (!scheduleDate) return toast('Select a start date first.', 'error');

    let time = scheduleTime;
    if (useTimeWindow) {
      time = randomTimeBetween(windowStart, windowEnd);
    }
    if (!time) return toast('Select a trigger time or enable a randomized window.', 'error');

    const dateObj = new Date(`${scheduleDate}T${time}:00`);
    await createSchedule(dateObj);
  };

  const createSchedule = async (triggerTime: Date) => {
    if (!selectedSurvey) return toast('Select a survey instrument first.', 'error');
    setLoading(true);

    try {
      let targetParticipants: string[] = [];

      if (selectedParticipant === 'ALL') {
        const eligible = participants.filter(
          (p) => p.status !== 'withdrawn' && p.status !== 'archived'
        );
        if (eligible.length === 0) {
          toast('No active participants available to schedule.', 'error');
          setLoading(false);
          return;
        }
        const ok = await confirm({
          title: `Broadcast to all ${eligible.length} active participant(s)?`,
          description: 'This creates a scheduled prompt for every active participant in the study (excluding withdrawn/archived).',
          confirmLabel: 'Schedule Broadcast',
        });
        if (!ok) {
          setLoading(false);
          return;
        }
        targetParticipants = eligible.map((p) => p.id);
      } else {
        targetParticipants = [selectedParticipant];
      }

      const rowsToInsert = targetParticipants.map((pId) => ({
        survey_id: selectedSurvey,
        participant_id: pId,
        trigger_time: triggerTime.toISOString(),
        status: 'pending',
        recurrence: recurrence,
        recurrence_end: recurrenceEnd ? new Date(`${recurrenceEnd}T23:59:59`).toISOString() : null,
        window_start: useTimeWindow ? windowStart : null,
        window_end: useTimeWindow ? windowEnd : null,
      }));

      const { error } = await supabase.from('schedules').insert(rowsToInsert);
      if (error) throw error;

      // Best-effort immediate dispatch; schedules are already saved and cron will deliver if this fails
      try {
        await supabase.functions.invoke('push-scheduler');
      } catch {
        // non-fatal
      }

      toast(`Scheduled survey for ${targetParticipants.length} participant(s).`, 'success');

      setScheduleDate('');
      setScheduleTime('');
      setRecurrence('none');
      setRecurrenceEnd('');
      setUseTimeWindow(false);
      fetchData();
    } catch (err: unknown) {
      toast(`Error creating schedule: ${getErrorMessage(err)}`, 'error');
    } finally {
      setLoading(false);
    }
  };

  const deleteSchedule = async (scheduleId: string) => {
    const ok = await confirm({
      title: 'Cancel scheduled prompt?',
      description: 'Removes this scheduled prompt (and stops future occurrences if recurring).',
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
      none: '—',
      hourly: 'Hourly',
      daily: 'Daily',
      weekly: 'Weekly',
      monthly: 'Monthly',
    };
    return labels[r] || r;
  };

  return (
    <div className={`fade-in ${styles.container}`}>
      <div className={styles.header}>
        <div>
          <h1 style={{ margin: 0, fontSize: 'var(--text-2xl)' }}>Scheduling &amp; Live Queue</h1>
          <p style={{ margin: 'var(--space-1) 0 0', color: 'var(--foreground-muted)', fontSize: 'var(--text-md)' }}>
            Send immediate or ad-hoc prompts and monitor every scheduled prompt across your cohort.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={triggerNotifications}
          disabled={loading}
        >
          <Send size={16} />
          <span>Run Push Engine</span>
        </button>
      </div>

      <InfoGuide
        storageKey="scheduling"
        title="Manual Prompts vs. Automated Study Rules"
        summary="Use this page to send one-off prompts immediately (e.g., to test a survey or run an unscheduled check-in) and to inspect the live queue of pending, completed, and missed prompts."
        examples={[
          {
            label: 'Random Time Window',
            text: 'Instead of asking at the exact same minute every day (where participants anticipate the beep), pick a window like 09:00–20:00 so the prompt arrives at an unpredictable moment.',
          },
          {
            label: 'Automatic Rules',
            text: 'For multi-day studies (e.g. 3×/day for 14 days), define reusable rules inside Studies → [Your Study] → Schedule & Rules so every new participant is scheduled automatically.',
          },
          {
            label: 'Send Now',
            text: 'Great for live classroom sessions, workshops, or testing your phone app — delivers the survey immediately.',
          },
        ]}
      />

      <div className={`bento-card ${styles.card} ${styles.formCard}`}>
        <h2 style={{ marginTop: 0, marginBottom: 'var(--space-5)' }}>Schedule Manual Prompt</h2>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 'var(--space-4)' }}>
          <div className={styles.formGroup}>
            <label>Survey Instrument</label>
            <select
              className="ema-select"
              value={selectedSurvey}
              onChange={(e) => setSelectedSurvey(e.target.value)}
            >
              <option value="">Choose a survey</option>
              {surveys.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title} {s.trigger_type === 'event' ? '(Event)' : ''}
                </option>
              ))}
            </select>
          </div>

          <div className={styles.formGroup}>
            <label>Target Cohort / Participant</label>
            <select
              className="ema-select"
              value={selectedParticipant}
              onChange={(e) => setSelectedParticipant(e.target.value)}
            >
              <option value="ALL">All Enrolled Participants ({participants.length})</option>
              {participants.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.access_code}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 'var(--space-4)' }}>
          <div className={styles.formGroup}>
            <label>Start Date</label>
            <input
              type="date"
              className="ema-input"
              value={scheduleDate}
              onChange={(e) => setScheduleDate(e.target.value)}
            />
          </div>
          {!useTimeWindow && (
            <div className={styles.formGroup}>
              <label>Time of Day</label>
              <input
                type="time"
                className="ema-input"
                value={scheduleTime}
                onChange={(e) => setScheduleTime(e.target.value)}
              />
            </div>
          )}
        </div>

        <div className={styles.formGroup}>
          <label className={styles.checkboxLabel}>
            <input
              type="checkbox"
              checked={useTimeWindow}
              onChange={(e) => setUseTimeWindow(e.target.checked)}
            />
            <Shuffle size={16} />
            <span>Randomize trigger within time window</span>
          </label>
        </div>

        {useTimeWindow && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-4)' }}>
            <div className={styles.formGroup}>
              <label>Window Start</label>
              <input
                type="time"
                className="ema-input"
                value={windowStart}
                onChange={(e) => setWindowStart(e.target.value)}
              />
            </div>
            <div className={styles.formGroup}>
              <label>Window End</label>
              <input
                type="time"
                className="ema-input"
                value={windowEnd}
                onChange={(e) => setWindowEnd(e.target.value)}
              />
            </div>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 'var(--space-4)' }}>
          <div className={styles.formGroup}>
            <label>Recurrence</label>
            <select
              className="ema-select"
              value={recurrence}
              onChange={(e) => setRecurrence(e.target.value)}
            >
              <option value="none">One-time prompt</option>
              <option value="hourly">Hourly</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
            </select>
          </div>
          {recurrence !== 'none' && (
            <div className={styles.formGroup}>
              <label>Repeat Until (optional)</label>
              <input
                type="date"
                className="ema-input"
                value={recurrenceEnd}
                onChange={(e) => setRecurrenceEnd(e.target.value)}
              />
            </div>
          )}
        </div>

        <div className={styles.buttonRow} style={{ flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleSendNow}
            disabled={loading || !selectedSurvey}
          >
            <Send size={16} />
            <span>Dispatch Immediately</span>
          </button>

          <button
            type="button"
            className="btn"
            onClick={handleSchedule}
            disabled={loading || !selectedSurvey || !scheduleDate}
          >
            <Clock size={16} />
            <span>{recurrence !== 'none' ? 'Start Recurring Schedule' : 'Schedule for Later'}</span>
          </button>
        </div>
        {!loading && (!selectedSurvey || !scheduleDate) && (
          <p className={styles.formHint} role="status">
            {!selectedSurvey
              ? 'Choose a survey to send it now or schedule it.'
              : 'Pick a start date to schedule it for later. You can still dispatch it immediately.'}
          </p>
        )}
      </div>

      <div className={`bento-card ${styles.card}`}>
        <h2 style={{ marginTop: 0 }}>Scheduled & Completed Prompts</h2>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Status</th>
              <th>Survey</th>
              <th>Participant</th>
              <th>Trigger Time</th>
              <th>Repeat</th>
              <th>Window</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {schedules.map((sch) => (
              <tr key={sch.id}>
                <td>{getStatusBadge(sch.status)}</td>
                <td style={{ fontWeight: 500 }}>{sch.surveys?.title}</td>
                <td>
                  <span className="code-chip">{sch.participants?.access_code}</span>
                </td>
                <td className="tabular-nums" style={{ fontSize: 'var(--text-sm)', color: 'var(--foreground-muted)' }}>
                  {formatDateTime(sch.trigger_time)}
                </td>
                <td>
                  {sch.recurrence && sch.recurrence !== 'none' ? (
                    <span className="code-chip">
                      <Repeat size={12} /> {recurrenceLabel(sch.recurrence)}
                    </span>
                  ) : (
                    '—'
                  )}
                </td>
                <td>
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
                    {sch.status !== 'completed' && (
                      <button
                        type="button"
                        className="btn"
                        style={{ padding: 'var(--space-1) var(--space-2)' }}
                        onClick={() => openEditModal(sch)}
                        aria-label="Edit schedule"
                        title="Edit scheduled prompt"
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
            {schedules.length === 0 && (
              <tr>
                <td colSpan={7} style={{ textAlign: 'center', color: 'var(--foreground-muted)', padding: 'var(--space-8)' }}>
                  No schedules queued yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <Modal
        open={Boolean(editingSchedule)}
        onClose={() => setEditingSchedule(null)}
        title={`Edit Scheduled Prompt (${editingSchedule?.participants?.access_code || ''})`}
      >
        <div style={{ display: 'grid', gap: 'var(--space-4)' }}>
          <div className={styles.formGroup} style={{ margin: 0 }}>
            <label>Survey Instrument</label>
            <select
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
              <label>Trigger Date</label>
              <input
                type="date"
                className="ema-input"
                value={editDate}
                onChange={(e) => setEditDate(e.target.value)}
              />
            </div>
            <div className={styles.formGroup} style={{ margin: 0 }}>
              <label>Trigger Time</label>
              <input
                type="time"
                className="ema-input"
                value={editTime}
                onChange={(e) => setEditTime(e.target.value)}
              />
            </div>
          </div>

          <div className={styles.formGroup} style={{ margin: 0 }}>
            <label>Repeat</label>
            <select
              className="ema-select"
              value={editRecurrence}
              onChange={(e) => setEditRecurrence(e.target.value)}
            >
              <option value="none">None (One-off)</option>
              <option value="hourly">Hourly</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
            </select>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}>
            <div className={styles.formGroup} style={{ margin: 0 }}>
              <label>Window Start (optional)</label>
              <input
                type="time"
                className="ema-input"
                value={editWindowStart}
                onChange={(e) => setEditWindowStart(e.target.value)}
              />
            </div>
            <div className={styles.formGroup} style={{ margin: 0 }}>
              <label>Window End (optional)</label>
              <input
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
              {savingEdit ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
