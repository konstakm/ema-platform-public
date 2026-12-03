'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Calendar, ArrowUpRight, Copy } from 'lucide-react';
import { supabase } from '@/utils/supabase';
import { formatDate } from '@/utils/format';
import { useStudy } from '@/components/StudyContext/StudyContext';
import { Modal, useFeedback } from '@/components/UI/FeedbackProvider';
import { InfoGuide } from '@/components/UI/InfoGuide';
import { STUDY_TEMPLATES, type StudyTemplate } from '@/utils/studyTemplates';
import { logAudit } from '@/utils/audit';
import type { StudySummary, ScheduleMode } from '@/types/ema';
import styles from './page.module.css';

function localToDbTime(local: string) {
  const clean = local.trim();
  return clean.length >= 5 ? `${clean.slice(0, 5)}:00` : '09:00:00';
}

export default function ProtocolsPage() {
  const router = useRouter();
  const { setActiveStudy, retry } = useStudy();
  const { toast } = useFeedback();
  const [studies, setStudies] = useState<StudySummary[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [studyName, setStudyName] = useState('');
  const [clinicCode, setClinicCode] = useState('');
  const [scheduleMode, setScheduleMode] = useState<'enrollment' | 'anchor_event' | 'manual'>('enrollment');
  const [anchorLabel, setAnchorLabel] = useState('');
  const [creating, setCreating] = useState(false);
  const [template, setTemplate] = useState<StudyTemplate | null>(null);

  const pickTemplate = (t: StudyTemplate | null) => {
    setTemplate(t);
    if (t) {
      setScheduleMode('enrollment');
      if (!studyName.trim()) setStudyName(t.suggestedStudyName);
      if (!clinicCode.trim()) setClinicCode(t.suggestedCode);
    }
  };

  const applyTemplate = async (studyId: string, t: StudyTemplate) => {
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
    if (qErr) return false;
    const { error: rErr } = await supabase.from('study_protocols').insert([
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
    return !rErr;
  };

  useEffect(() => {
    async function fetchStudies() {
      const { data, error } = await supabase
        .from('studies')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) console.error('Error fetching studies:', error);
      else setStudies(data || []);
      setLoading(false);
    }
    fetchStudies();
  }, []);

  const handleCreateSubmit = async (e: React.FormEvent) => {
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
    const { data, error } = await supabase.rpc('create_study', {
      p_name: trimmedName,
      p_clinic_code: formattedCode,
      p_schedule_mode: scheduleMode,
      p_anchor_label: scheduleMode === 'anchor_event' ? anchorLabel.trim() || 'Anchor Event' : null,
    });
    const created = Array.isArray(data) ? data[0] : null;
    setCreating(false);

    if (error) {
      toast(`Failed to create study: ${error.message}`, 'error');
    } else if (created) {
      let templateOk = true;
      if (template) templateOk = await applyTemplate(created.id, template);
      void logAudit(created.id, 'Study created', template ? `${created.name} (template: ${template.name})` : created.name);
      setStudies([created, ...studies]);
      setActiveStudy(created);
      retry();
      setModalOpen(false);
      setStudyName('');
      setClinicCode('');
      setScheduleMode('enrollment');
      setAnchorLabel('');
      setTemplate(null);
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
    }
  };

  const copyCode = async (e: React.MouseEvent, code: string) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(code);
      toast(`Copied join code ${code}`, 'success');
    } catch {
      toast(`Join code: ${code}`, 'info');
    }
  };

  const modeBadgeLabel = (s: StudySummary) => {
    const mode = s.schedule_mode || 'enrollment';
    if (mode === 'enrollment') return 'Starts on Enrollment (Day 0)';
    if (mode === 'manual') return 'Manual / Calendar Dispatches';
    return `Around ${s.anchor_label || 'Event Date'}`;
  };

  return (
    <div className="fade-in">
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>Research Studies</h1>
          <p style={{ margin: 'var(--space-1) 0 0', color: 'var(--foreground-muted)', fontSize: 'var(--text-md)' }}>
            Create isolated EMA studies, pick how timelines start, customize consent notices, and manage your research team.
          </p>
        </div>
        <button type="button" onClick={() => setModalOpen(true)} className="btn btn-primary">
          <Plus size={17} />
          <span>New Study</span>
        </button>
      </header>

      <InfoGuide
        storageKey="studies_list"
        title="What is a Research Study & which scheduling mode should I pick?"
        summary="Each study is a separate, GDPR-isolated workspace with its own join code, surveys, timing rules, and participant roster. Pick the scheduling mode that fits your research design:"
        examples={[
          {
            label: 'Start on Enrollment (Most Popular)',
            text: 'As soon as a participant joins on their phone, their Day 1 → Day 14 (or 30) survey schedule starts automatically. Ideal for sleep diaries, mood/stress tracking, workplace wellbeing, and student studies.',
          },
          {
            label: 'Around an Anchor Event',
            text: 'Schedules prompts before and after a specific date (e.g., 7 days before and 14 days after an Exam Day, Workshop, Marathon, or Lab Visit).',
          },
          {
            label: 'Manual Dispatches Only',
            text: 'No automatic rules — you trigger prompts manually whenever you want from the Scheduling page.',
          },
        ]}
      />

      {loading ? (
        <div className="bento-card" style={{ textAlign: 'center', padding: 'var(--space-12)', color: 'var(--foreground-muted)' }}>
          Loading studies...
        </div>
      ) : studies.length === 0 ? (
        <div className="bento-card" style={{ textAlign: 'center', padding: '4rem var(--space-8)' }}>
          <h3 style={{ marginTop: 0, marginBottom: 'var(--space-2)' }}>No Research Studies Yet</h3>
          <p style={{ color: 'var(--foreground-muted)', marginBottom: 'var(--space-7)' }}>
            Create a study to generate a participant join code and start building questionnaires.
          </p>
          <button type="button" onClick={() => setModalOpen(true)} className="btn btn-primary">
            <Plus size={17} />
            <span>Create First Study</span>
          </button>
        </div>
      ) : (
        <div className={styles.grid}>
          {studies.map((study) => (
            <div
              key={study.id}
              role="button"
              tabIndex={0}
              className={`${styles.card} bento-card`}
              onClick={() => {
                setActiveStudy(study);
                router.push(`/protocols/${study.id}`);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setActiveStudy(study);
                  router.push(`/protocols/${study.id}`);
                }
              }}
            >
              <div className={styles.cardHeader}>
                <h3 className={styles.cardTitle}>{study.name}</h3>
                <ArrowUpRight size={18} style={{ color: 'var(--foreground-subtle)', flexShrink: 0 }} />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', flex: 1 }}>
                <div>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--foreground-muted)', marginBottom: 'var(--space-1)' }}>
                    Participant Join Code
                  </div>
                  <button
                    type="button"
                    onClick={(e) => copyCode(e, study.clinic_code)}
                    className="code-chip"
                    style={{ border: 'none', cursor: 'pointer' }}
                    title="Copy join code"
                  >
                    <span>{study.clinic_code}</span>
                    <Copy size={12} />
                  </button>
                </div>

                <div>
                  <span style={{ fontSize: 'var(--text-sm)', color: 'var(--foreground-muted)' }}>
                    {modeBadgeLabel(study)}
                  </span>
                </div>
              </div>

              <div className={styles.cardFooter}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-1)' }}>
                  <Calendar size={14} />
                  Created {formatDate(study.created_at)}
                </span>
                <span style={{ fontWeight: 600, color: 'var(--foreground)' }}>Configure →</span>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Create Research Study"
        subtitle="Creates an isolated RLS-protected study workspace for any research domain."
        maxWidth="540px"
      >
        <form onSubmit={handleCreateSubmit}>
          <div style={{ marginBottom: 'var(--space-4)' }}>
            <span style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 600, marginBottom: 'var(--space-2)' }}>
              Start from a template
            </span>
            <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
              {[null, ...STUDY_TEMPLATES].map((t) => {
                const selected = (template?.id ?? null) === (t?.id ?? null);
                return (
                  <button
                    type="button"
                    key={t?.id ?? 'blank'}
                    onClick={() => pickTemplate(t)}
                    aria-pressed={selected}
                    style={{
                      textAlign: 'left',
                      padding: 'var(--space-3) var(--space-3)',
                      borderRadius: 'var(--radius-md)',
                      border: selected ? '2px solid var(--accent-sage-deep)' : '1px solid var(--border-strong)',
                      background: selected ? 'var(--accent-sage-subtle)' : 'var(--surface)',
                      color: 'var(--foreground)',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ fontWeight: 600, fontSize: 'var(--text-sm)' }}>{t ? t.name : 'Blank study'}</div>
                    <div style={{ fontSize: 'var(--text-sm)', color: 'var(--foreground-muted)', marginTop: 2 }}>
                      {t ? t.description : 'Start from scratch and build your own surveys and schedule.'}
                    </div>
                    {t && (
                      <div style={{ fontSize: 'var(--text-xs)', color: 'var(--accent-sage-deep)', marginTop: 4, fontWeight: 600 }}>
                        {t.meta}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <label style={{ display: 'block', marginBottom: 'var(--space-4)' }}>
            <span style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 600, marginBottom: 'var(--space-1)' }}>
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
            <span style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 600, marginBottom: 'var(--space-1)' }}>
              Participant Join Code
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
            <span style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 600, marginBottom: 'var(--space-1)' }}>
              Scheduling Architecture
            </span>
            <select
              className="ema-select"
              value={scheduleMode}
              onChange={(e) => setScheduleMode(e.target.value as ScheduleMode)}
            >
              <option value="enrollment">
                Start on Enrollment (Day 0 → Day N) — Recommended for general EMA
              </option>
              <option value="anchor_event">
                Around a Specific Event Date (Before &amp; After an event)
              </option>
              <option value="manual">Manual / Calendar Dispatches Only</option>
            </select>
          </label>

          {scheduleMode === 'anchor_event' && (
            <label style={{ display: 'block', marginBottom: 'var(--space-5)' }}>
              <span style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 600, marginBottom: 'var(--space-1)' }}>
                Event Label (shown to participants &amp; in timeline)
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
            <button type="button" className="btn" onClick={() => setModalOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={creating}>
              {creating ? 'Creating...' : 'Create Study'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
