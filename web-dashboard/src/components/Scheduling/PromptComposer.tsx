'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Send, Clock, Shuffle } from 'lucide-react';
import { supabase } from '@/utils/supabase';
import { getDisplayPreferences, zonedToDate } from '@/utils/format';
import { isSchedulable, hasPassed, windowProblem } from '@/utils/scheduling';
import { useFeedback } from '@/components/UI/FeedbackProvider';
import { SelectField } from '@/components/UI/SelectField';
import { EmptyState } from '@/components/UI/EmptyState';
import { Switch } from '@/components/UI/Switch';
import { getErrorMessage, type ParticipantRow, type SurveyRow } from '@/types/ema';
import styles from './sends.module.css';

interface PromptComposerProps {
  surveys: SurveyRow[];
  participants: ParticipantRow[];
  /** Set on a survey's own page: the survey is already chosen. */
  fixedSurveyId?: string;
  /** Set when the people were already picked in a list: no "send to" choice, no card around the form. */
  targetIds?: string[];
  onCreated: () => void;
  onClose: () => void;
}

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

/** A prompt sent once (or repeated) to one or all participants, outside the study's automatic rules. */
export function PromptComposer({ surveys, participants, fixedSurveyId, targetIds, onCreated, onClose }: PromptComposerProps) {
  const { toast, confirm } = useFeedback();
  const [chosenSurvey, setChosenSurvey] = useState('');
  const selectedSurvey = fixedSurveyId ?? chosenSurvey;
  const [selectedParticipant, setSelectedParticipant] = useState('ALL');
  const [scheduleDate, setScheduleDate] = useState('');
  const [scheduleTime, setScheduleTime] = useState('');
  const [recurrence, setRecurrence] = useState('none');
  const [recurrenceEnd, setRecurrenceEnd] = useState('');
  const [useTimeWindow, setUseTimeWindow] = useState(false);
  const [windowStart, setWindowStart] = useState('09:00');
  const [windowEnd, setWindowEnd] = useState('20:00');
  const [loading, setLoading] = useState(false);
  const eligible = participants.filter(isSchedulable);
  const picked = targetIds ? eligible.filter((p) => targetIds.includes(p.id)) : null;
  const skipped = targetIds && picked ? targetIds.length - picked.length : 0;
  const zoneName = getDisplayPreferences().timeZone.replace(/_/g, ' ');

  const handleSendNow = async () => {
    await createSchedule(new Date());
  };

  const handleSchedule = async () => {
    if (!scheduleDate) return toast('Select a start date first.', 'error');

    let time = scheduleTime;
    if (useTimeWindow) {
      const problem = windowProblem(windowStart, windowEnd, 1, null);
      if (problem) return toast(problem, 'error');
      time = randomTimeBetween(windowStart, windowEnd);
    }
    if (!time) return toast('Select a send time or a random window.', 'error');

    // A time already gone would be delivered at once. Within today's window there is still time to answer.
    if (hasPassed(zonedToDate(scheduleDate, useTimeWindow ? windowEnd : time))) {
      return toast('That time has already passed. Choose a later one, or use Send Now.', 'error');
    }
    await createSchedule(zonedToDate(scheduleDate, time));
  };

  const createSchedule = async (triggerTime: Date) => {
    if (!selectedSurvey) return toast('Select a survey first.', 'error');
    setLoading(true);

    try {
      let targetParticipants: string[] = [];

      if (picked) {
        if (picked.length === 0) {
          toast('None of the selected participants can receive surveys.', 'error');
          setLoading(false);
          return;
        }
        const ok = await confirm({
          title: (picked.length === 1 ? `Send to ${picked.length} selected participant?` : `Send to ${picked.length} selected participants?`),
          description: picked.map((p) => p.access_code).join(', '),
          confirmLabel: 'Send survey',
        });
        if (!ok) {
          setLoading(false);
          return;
        }
        targetParticipants = picked.map((p) => p.id);
      } else if (selectedParticipant === 'ALL') {
        if (eligible.length === 0) {
          toast('No active participants available to schedule.', 'error');
          setLoading(false);
          return;
        }
        const ok = await confirm({
          title: `Send to all ${eligible.length} active participant(s)?`,
          description: 'This creates a send for every active participant in the study (excluding withdrawn/archived).',
          confirmLabel: 'Send to all',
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
        // through the last minute of the chosen day
        recurrence_end: recurrenceEnd ? new Date(zonedToDate(recurrenceEnd, '23:59').getTime() + 59_000).toISOString() : null,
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

      onCreated();
    } catch (err: unknown) {
      toast(`Error creating schedule: ${getErrorMessage(err)}`, 'error');
    } finally {
      setLoading(false);
    }
  };

  if (!picked && eligible.length === 0) {
    return (
      <div id="new-prompt">
        <EmptyState title="No participants yet" text="There is nobody to send this to. Invite people first, then come back and send.">
          <Link href="/participants" className="btn btn-primary">
            Invite participants
          </Link>
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </EmptyState>
      </div>
    );
  }

  return (
      <div id="new-prompt" className={picked ? undefined : `bento-card fade-in ${styles.card} ${styles.formCard}`}>
        {!picked && (
          <h2 style={{ marginTop: 0, marginBottom: 'var(--space-2)' }}>{fixedSurveyId ? 'Send once' : 'New send'}</h2>
        )}
        {picked && (
          <p className={styles.zoneHint}>
            {`To: ${picked.map((p) => p.access_code).join(', ') || 'nobody'}.`}
            {skipped > 0 && ` ${skipped} withdrawn or archived left out.`}
          </p>
        )}
        <p className={styles.zoneHint}>
          {`Dates and times are in ${zoneName}, as chosen in Settings. Repeating random windows follow each participant's local time.`}
        </p>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 'var(--space-4)' }}>
          {!fixedSurveyId && (
          <div className={styles.formGroup}>
            <label htmlFor="prompt-survey">Survey</label>
            <SelectField
              id="prompt-survey"
              ariaLabel="Survey"
              value={selectedSurvey || '__none__'}
              onValueChange={(val) => setChosenSurvey(val === '__none__' ? '' : val)}
              options={[
                { value: '__none__', label: 'Choose a survey' },
                ...surveys.map((s) => ({
                  value: s.id,
                  label: `${s.title}${s.trigger_type === 'event' ? ` (${'Event'})` : ''}`,
                })),
              ]}
            />
          </div>
          )}

          {!picked && (
          <div className={styles.formGroup}>
            <label htmlFor="prompt-target">Send To</label>
            <SelectField
              id="prompt-target"
              ariaLabel="Send to"
              value={selectedParticipant}
              onValueChange={setSelectedParticipant}
              options={[
                { value: 'ALL', label: `All active participants (${eligible.length})` },
                ...eligible.map((p) => ({ value: p.id, label: p.access_code })),
              ]}
            />
          </div>
          )}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 'var(--space-4)' }}>
          <div className={styles.formGroup}>
            <label htmlFor="schedules-start-date">Start Date</label>
            <input
              id="schedules-start-date"
              type="date"
              className="ema-input"
              value={scheduleDate}
              onChange={(e) => setScheduleDate(e.target.value)}
            />
          </div>
          {!useTimeWindow && (
            <div className={styles.formGroup}>
              <label htmlFor="schedules-time-of-day">Time of Day</label>
              <input
                id="schedules-time-of-day"
                type="time"
                className="ema-input"
                value={scheduleTime}
                onChange={(e) => setScheduleTime(e.target.value)}
              />
            </div>
          )}
        </div>

        <div className={styles.formGroup}>
          <div className={styles.checkboxLabel}>
            <Switch
              ariaLabel="Random time within a window"
              checked={useTimeWindow}
              onCheckedChange={setUseTimeWindow}
            />
            <Shuffle size={16} />
            <span>Random time within a window</span>
          </div>
        </div>

        {useTimeWindow && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-4)' }}>
            <div className={styles.formGroup}>
              <label htmlFor="schedules-window-start">Window Start</label>
              <input
                id="schedules-window-start"
                type="time"
                className="ema-input"
                value={windowStart}
                onChange={(e) => setWindowStart(e.target.value)}
              />
            </div>
            <div className={styles.formGroup}>
              <label htmlFor="schedules-window-end">Window End</label>
              <input
                id="schedules-window-end"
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
            <label htmlFor="prompt-recurrence">Repeats</label>
            <SelectField
              id="prompt-recurrence"
              ariaLabel="Repeats"
              value={recurrence}
              onValueChange={setRecurrence}
              options={[
                { value: 'none', label: 'Once' },
                { value: 'hourly', label: 'Hourly' },
                { value: 'daily', label: 'Daily' },
                { value: 'weekly', label: 'Weekly' },
                { value: 'monthly', label: 'Monthly' },
              ]}
            />
          </div>
          {recurrence !== 'none' && (
            <div className={styles.formGroup}>
              <label htmlFor="schedules-repeat-until-optional">Repeat Until (optional)</label>
              <input
                id="schedules-repeat-until-optional"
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
            <span>Send Now</span>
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

          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
        </div>
        {!loading && (!selectedSurvey || !scheduleDate) && (
          <p className={styles.formHint} role="status">
            {!selectedSurvey
              ? 'Choose a survey to send it now or schedule it.'
              : 'Pick a start date to schedule it for later. You can still send it now.'}
          </p>
        )}
      </div>
  );
}
