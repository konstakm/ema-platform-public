'use client';

import { useState } from 'react';
import { ChevronDown, LayoutTemplate } from 'lucide-react';
import { supabase } from '@/utils/supabase';
import { Modal, useFeedback } from '@/components/UI/FeedbackProvider';
import { STUDY_TEMPLATES, type StudyTemplate } from '@/utils/studyTemplates';
import { logAudit } from '@/utils/audit';
import type { StudySummary, ScheduleMode } from '@/types/ema';
import styles from '@/app/protocols/page.module.css';
import { StableLabel } from '@/components/UI/Button';
import { demo } from '@/config/demo';

function localToDbTime(local: string) {
  const clean = local.trim();
  return clean.length >= 5 ? `${clean.slice(0, 5)}:00` : '09:00:00';
}
/** Adds a template's survey, questions and schedule to a new study. Returns false if any part failed. */
async function applyTemplate(studyId: string, t: StudyTemplate) {
  const { data: survey, error: sErr } = await supabase
    .from('surveys')
    .insert([{ study_id: studyId, title: t.survey.title, description: t.survey.description, is_active: true, trigger_type: 'scheduled' }])
    .select()
    .single();
  if (sErr || !survey) return false;
  const rows = t.survey.questions.map((q, i) => ({
    survey_id: survey.id,
    question_type: q.type,
    text: q.text,
    options: q.optional ? { ...(q.options || {}), is_optional: true } : q.options || null,
    order_index: i,
  }));
  const { error: qErr } = await supabase.from('questions').insert(rows);
  const { error: rErr } = qErr
    ? { error: qErr }
    : await supabase.from('study_protocols').insert([
        {
          study_id: studyId,
          phase: 'enrollment',
          survey_id: survey.id,
          offset_days: t.rule.offset_days,
          time_of_day: null,
          window_start: localToDbTime(t.rule.window_start),
          window_end: localToDbTime(t.rule.window_end),
          recurrence: t.rule.recurrence,
          recurrence_end_offset_days: t.rule.recurrence_end_offset_days,
          prompts_per_day: t.rule.prompts_per_day,
          min_gap_minutes: t.rule.min_gap_minutes,
          expiry_minutes: t.rule.expiry_minutes,
        },
      ]);
  // A half-built survey would be a confusing leftover; it has no answers yet, so it can go.
  if (rErr) await supabase.from('surveys').delete().eq('id', survey.id);
  return !rErr;
}

const labelStyle = { display: 'block', fontSize: 'var(--text-sm)', fontWeight: 600, marginBottom: 'var(--space-1)' } as const;

export function CreateStudyModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (study: StudySummary) => void;
}) {
  const { toast } = useFeedback();
  const [studyName, setStudyName] = useState('');
  const [clinicCode, setClinicCode] = useState('');
  const [scheduleMode, setScheduleMode] = useState<ScheduleMode>('enrollment');
  const [anchorLabel, setAnchorLabel] = useState('');
  const [creating, setCreating] = useState(false);
  const [template, setTemplate] = useState<StudyTemplate | null>(null);
  const [showTemplates, setShowTemplates] = useState(false);

  const pickTemplate = (t: StudyTemplate | null) => {
    setTemplate(t);
    setShowTemplates(false);
    if (t) {
      setScheduleMode('enrollment');
      if (!studyName.trim()) setStudyName(t.suggestedStudyName);
      if (!clinicCode.trim()) setClinicCode(t.suggestedCode);
    }
  };
  /** On a demo, an account the visitor made themselves cannot create studies: say why and where to go. */
  const showDemoRefusal = () => {
    let site = '';
    try {
      site = demo.accountUrl ? new URL(demo.accountUrl).host : '';
    } catch {
      site = '';
    }
    toast("This is a demo, so accounts made here can't create studies.", 'error', {
      description: site
        ? `Sign out and choose "Start a demo" to try it. For an account of your own, go to ${site}.`
        : 'Sign out and choose "Start a demo" to try it.',
      action: site
        ? { label: `Open ${site}`, onClick: () => window.open(demo.accountUrl, '_blank', 'noopener') }
        : undefined,
      duration: 15000,
    });
  };
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = studyName.trim();
    const formattedCode = clinicCode.trim().toUpperCase();

    if (!trimmedName) {
      toast('Please enter a study name.', 'error');
      return;
    }
    if (!/^[A-Z0-9-]{5,40}$/.test(formattedCode)) {
      toast('Join code must be 5–40 uppercase letters, digits, or hyphens.', 'error');
      return;
    }

    setCreating(true);
    try {
      const { data, error } = await supabase.rpc('create_study', {
        p_name: trimmedName,
        p_clinic_code: formattedCode,
        p_schedule_mode: scheduleMode,
        p_anchor_label: scheduleMode === 'anchor_event' ? anchorLabel.trim() || 'Event' : null,
      });
      // create_study() returns a table (an array of one row); accept a single row too.
      const created = Array.isArray(data) ? data[0] : data && typeof data === 'object' ? data : null;
      if (error) {
        // create_study() refuses accounts that are not on the researcher list with this text.
        if (demo.enabled && error.message.includes('cannot create studies')) {
          showDemoRefusal();
        } else {
          toast(`Failed to create study: ${error.message}`, 'error');
        }
        return;
      }
      if (!created?.id) {
        toast('The server did not confirm the new study. Reload the page to see whether it was created before trying again.', 'error');
        return;
      }

      const templateOk = template ? await applyTemplate(created.id, template) : true;
      void logAudit(created.id, 'Study created', template ? `${created.name} (template: ${template.name})` : created.name);
      onCreated(created);
      setStudyName('');
      setClinicCode('');
      setScheduleMode('enrollment');
      setAnchorLabel('');
      setTemplate(null);
      setShowTemplates(false);
      if (template && !templateOk) {
        toast('Study created, but the template could not be fully applied. Add the survey manually.', 'error');
      } else {
        toast(
          template
            ? `Created "${created.name}" with survey and schedule from template.`
            : `Created study "${created.name}" (${created.clinic_code})`,
          'success'
        );
      }
    } finally {
      setCreating(false);
    }
  };

  return (
      <Modal
        open={open}
        onClose={onClose}
        title="Create Research Study"
        subtitle="Only your research team can see this study."
        maxWidth="540px"
      >
        <form onSubmit={handleSubmit}>
          {/* The empty study is the default and stays on top; templates open only when asked for. */}
          <div className={styles.templatePicker}>
            <button
              type="button"
              className={styles.templateOption}
              aria-pressed={template === null}
              onClick={() => pickTemplate(null)}
            >
              <strong>Empty study</strong>
              <span>Start from scratch and build your own surveys and schedule.</span>
            </button>

            {template && !showTemplates && (
              <button type="button" className={styles.templateOption} aria-pressed="true" onClick={() => setShowTemplates(true)}>
                <strong>{template.name}</strong>
                <span>{template.description}</span>
                <small>{template.meta}</small>
              </button>
            )}

            <button
              type="button"
              className={`btn ${styles.templateToggle}`}
              aria-expanded={showTemplates}
              aria-controls="study-templates"
              onClick={() => setShowTemplates((v) => !v)}
            >
              <LayoutTemplate size={16} aria-hidden="true" />
              <span>{showTemplates ? 'Hide templates' : template ? 'Change template' : 'Study templates'}</span>
              <ChevronDown size={15} aria-hidden="true" className={showTemplates ? styles.chevronOpen : undefined} />
            </button>

            {showTemplates && (
              <div id="study-templates" className={styles.templateList}>
                {STUDY_TEMPLATES.map((t) => (
                  <button
                    type="button"
                    key={t.id}
                    className={styles.templateOption}
                    aria-pressed={template?.id === t.id}
                    onClick={() => pickTemplate(t)}
                  >
                    <strong>{t.name}</strong>
                    <span>{t.description}</span>
                    <small>{t.meta}</small>
                  </button>
                ))}
              </div>
            )}
          </div>

          <label style={{ display: 'block', marginBottom: 'var(--space-4)' }}>
            <span style={labelStyle}>
              Study Name
            </span>
            <input
              className="ema-input"
              placeholder="e.g. University Student Sleep & Wellbeing 2027"
              value={studyName}
              onChange={(e) => setStudyName(e.target.value)}
              autoFocus
            />
          </label>

          <label style={{ display: 'block', marginBottom: 'var(--space-4)' }}>
            <span style={labelStyle}>
              Join code
            </span>
            <input
              className="ema-input"
              style={{ fontFamily: 'var(--font-mono)', textTransform: 'uppercase', letterSpacing: '0.06em' }}
              placeholder="e.g. SLEEP-LAB-2027"
              value={clinicCode}
              onChange={(e) => setClinicCode(e.target.value.toUpperCase())}
            />
          </label>

          <label style={{ display: 'block', marginBottom: 'var(--space-4)' }}>
            <span style={labelStyle}>
              When do schedules start?
            </span>
            <select
              className="ema-select"
              value={scheduleMode}
              onChange={(e) => setScheduleMode(e.target.value as ScheduleMode)}
            >
              <option value="enrollment">
                When each participant joins (most studies)
              </option>
              <option value="anchor_event">
                Around an event date, before and after
              </option>
              <option value="manual">Never automatically: I send surveys by hand</option>
            </select>
          </label>

          {scheduleMode === 'anchor_event' && (
            <label style={{ display: 'block', marginBottom: 'var(--space-5)' }}>
              <span style={labelStyle}>
                {'Event Label (shown to participants & in timeline)'}
              </span>
              <input
                className="ema-input"
                placeholder="e.g. Exam Day, Workshop, Lab Visit"
                value={anchorLabel}
                onChange={(e) => setAnchorLabel(e.target.value)}
              />
            </label>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)', marginTop: 'var(--space-5)' }}>
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={creating}>
              <StableLabel current={creating ? 'Creating...' : 'Create Study'} labels={['Creating...', 'Create Study']} />
            </button>
          </div>
        </form>
      </Modal>
  );
}
