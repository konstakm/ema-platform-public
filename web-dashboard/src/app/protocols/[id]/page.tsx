'use client';

import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { supabase } from '@/utils/supabase';
import { useStudy } from '@/components/StudyContext/StudyContext';
import StudyTeam from '@/components/StudyTeam/StudyTeam';
import StudyStatus from '@/components/Studies/StudyStatus';
import StudyTexts from '@/components/StudyTexts/StudyTexts';
import { useFeedback } from '@/components/UI/FeedbackProvider';
import { SegmentedControl } from '@/components/UI/SegmentedControl';
import { StudyPath } from '@/components/Scheduling/StudyPath';
import { ScheduleSimulator } from '@/components/Scheduling/ScheduleSimulator';
import { StudyScheduleOverview } from '@/components/Scheduling/StudyScheduleOverview';
import { rulesForMode, type ScheduleRule } from '@/utils/scheduling';
import type { ScheduleMode, SurveyRow } from '@/types/ema';
import styles from './page.module.css';

export default function ProtocolBuilder() {
  const { id } = useParams();
  const { setActiveStudy } = useStudy();
  const { toast } = useFeedback();

  const [protocolName, setProtocolName] = useState('');
  const [clinicCode, setClinicCode] = useState('');
  const [scheduleMode, setScheduleMode] = useState<ScheduleMode>('enrollment');
  const [anchorLabel, setAnchorLabel] = useState('');
  const [rules, setRules] = useState<ScheduleRule[]>([]);
  const [surveys, setSurveys] = useState<SurveyRow[]>([]);
  const [loading, setLoading] = useState(true);
  // The study does not exist or is not this researcher's, or loading failed:
  // the page must not offer to add surveys to whichever study was selected before.
  const [studyMissing, setStudyMissing] = useState<'not_found' | 'error' | null>(null);
  const searchParams = useSearchParams();
  const initialTab = searchParams.get('tab');
  const [sectionTab, setSectionTab] = useState<'timeline' | 'texts' | 'team' | 'status'>(
    initialTab === 'texts' || initialTab === 'team' || initialTab === 'timeline' || initialTab === 'status'
      ? initialTab
      : 'timeline'
  );

  useEffect(() => {
    async function loadData() {
      if (!id) return;

      const [{ data: study, error: studyError }, { data: surveysData }, { data: rulesData }] = await Promise.all([
        supabase.from('studies').select('*').eq('id', id).maybeSingle(),
        supabase.from('surveys').select('*').eq('study_id', id).eq('is_active', true).order('created_at'),
        supabase
          .from('study_protocols')
          .select('*, surveys(title)')
          .eq('study_id', id)
          .order('offset_days', { ascending: true }),
      ]);
      setStudyMissing(study ? null : studyError ? 'error' : 'not_found');
      if (study) {
        const mode = (study.schedule_mode as ScheduleMode) || 'enrollment';
        setProtocolName(study.name);
        setClinicCode(study.clinic_code || '');
        setScheduleMode(mode);
        setAnchorLabel(study.anchor_label || '');
        setActiveStudy(study);
      }

      if (surveysData) setSurveys(surveysData);
      if (rulesData) setRules(rulesData);
      setLoading(false);
    }
    loadData();
  }, [id, setActiveStudy]);

  const handleSaveScheduleMode = async (
    nextMode: ScheduleMode,
    nextAnchor: string
  ) => {
    const { data: updated, error } = await supabase
      .from('studies')
      .update({
        schedule_mode: nextMode,
        anchor_label: nextMode === 'anchor_event' ? nextAnchor.trim() || 'Event' : null,
      })
      .eq('id', id)
      .select('id');

    if (error) {
      toast(`Failed to update scheduling mode: ${error.message}`, 'error');
    } else if (!updated || updated.length === 0) {
      toast('Permission denied: only study owners or PIs can change scheduling mode.', 'error');
    } else {
      setScheduleMode(nextMode);
      toast('Updated study scheduling mode.', 'success');
    }
  };

  if (loading) {
    return (
      <div className="bento-card" style={{ padding: 'var(--space-12)', textAlign: 'center', color: 'var(--foreground-muted)' }}>
        Loading study configuration...
      </div>
    );
  }

  if (studyMissing) {
    return (
      <div className="bento-card" role="alert" style={{ padding: 'var(--space-12)', textAlign: 'center', display: 'grid', gap: 'var(--space-4)', justifyItems: 'center' }}>
        <strong>{studyMissing === 'error' ? 'Could not load this study' : 'Study not found'}</strong>
        <span style={{ color: 'var(--foreground-muted)' }}>
          {studyMissing === 'error'
            ? 'Check your connection and reload the page.'
            : 'It may have been deleted, or you are not on its team.'}
        </span>
        <Link href="/protocols" className="btn">
          <ArrowLeft size={16} aria-hidden="true" />
          <span>All studies</span>
        </Link>
      </div>
    );
  }

  return (
    <div className={`page-enter ${styles.container}`}>
      <header className={styles.header}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--space-4)', flexWrap: 'wrap' }}>
          <Link href="/protocols" className="btn" aria-label="Back to studies">
            <ArrowLeft size={17} />
          </Link>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
              <h1 className={styles.title}>{protocolName}</h1>
              {clinicCode && <span className="code-chip">{clinicCode}</span>}
            </div>
            <span style={{ color: 'var(--foreground-muted)', fontSize: 'var(--text-md)' }}>
              Schedule overview, consent texts and your research team
            </span>
          </div>
        </div>
      </header>

      <div style={{ marginBottom: 'var(--space-5)' }}>
        <SegmentedControl
          ariaLabel="Study configuration sections"
          value={sectionTab}
          onChange={setSectionTab}
          options={[
            { value: 'timeline', label: 'Schedule', count: rulesForMode(rules, scheduleMode).length },
            { value: 'texts', label: 'Consent & GDPR Texts' },
            { value: 'team', label: 'Research Team' },
            { value: 'status', label: 'Status & data deletion' },
          ]}
        />
      </div>

      {sectionTab === 'timeline' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
          <StudyPath
            studyId={String(id)}
            scheduleMode={scheduleMode}
            refreshKey={`${surveys.length}-${rules.length}`}
            stepsOnly={surveys.length === 0}
          />
          {surveys.length === 0 ? (
            <section className={`bento-card ${styles.start}`}>
              <h2>Your study is ready</h2>
              <p>Start by writing the first survey. After that you choose how it reaches people, then invite them.</p>
              <Link href="/surveys/create" className="btn btn-primary">
                <span>Create survey</span>
                <ArrowRight size={17} aria-hidden="true" />
              </Link>
            </section>
          ) : (
            <>
          {/* The study-wide choice; the schedules themselves live on each survey. */}
          <section className="bento-card" style={{ padding: 'var(--space-6)' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 'var(--space-4)', alignItems: 'end' }}>
              <div className={styles.formGroup}>
                <label htmlFor="id-scheduling-mode">When do schedules start?</label>
                <select
                  id="id-scheduling-mode"
                  className="ema-select"
                  value={scheduleMode}
                  onChange={(e) => {
                    const next = e.target.value as ScheduleMode;
                    handleSaveScheduleMode(next, anchorLabel);
                  }}
                >
                  <option value="enrollment">When each participant joins (most studies)</option>
                  <option value="anchor_event">Around an event date, before and after</option>
                  <option value="manual">Never automatically: I send surveys by hand</option>
                </select>
              </div>

              {scheduleMode === 'anchor_event' && (
                <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'flex-end' }}>
                  <div className={styles.formGroup} style={{ flex: 1 }}>
                    <label htmlFor="id-anchor-event-name">Event name</label>
                    <input
                      id="id-anchor-event-name"
                      className="ema-input"
                      placeholder="e.g. Exam Day, Workshop, Study Visit"
                      value={anchorLabel}
                      onChange={(e) => setAnchorLabel(e.target.value)}
                    />
                  </div>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => handleSaveScheduleMode('anchor_event', anchorLabel)}
                  >
                    Save Label
                  </button>
                </div>
              )}
            </div>
          </section>

          {rulesForMode(rules, scheduleMode).length > 0 && scheduleMode === 'enrollment' && <ScheduleSimulator rules={rules} />}
          <StudyScheduleOverview surveys={surveys} rules={rules} scheduleMode={scheduleMode} anchorLabel={anchorLabel} />
            </>
          )}
        </div>
      )}

      {sectionTab === 'texts' && typeof id === 'string' && <StudyTexts studyId={id} />}
      {sectionTab === 'team' && typeof id === 'string' && <StudyTeam studyId={id} />}
      {sectionTab === 'status' && typeof id === 'string' && <StudyStatus studyId={id} />}
    </div>
  );
}
