'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus, Calendar, ArrowUpRight, Copy } from 'lucide-react';
import { supabase } from '@/utils/supabase';
import { fetchAll } from '@/utils/fetchAll';
import { formatDate } from '@/utils/format';
import { useStudy } from '@/components/StudyContext/StudyContext';
import { useFeedback } from '@/components/UI/FeedbackProvider';
import { InfoGuide } from '@/components/UI/InfoGuide';
import { CreateStudyModal } from '@/components/Studies/CreateStudyModal';
import { nextStep } from '@/utils/nextStep';
import { isSchedulable, rulesForMode, timedFirst, type RulePhase } from '@/utils/scheduling';
import type { StudySummary } from '@/types/ema';
import styles from './page.module.css';

export default function ProtocolsPage() {
  const router = useRouter();
  const { activeStudy, setActiveStudy, retry } = useStudy();
  const { toast } = useFeedback();
  const [studies, setStudies] = useState<StudySummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [contents, setContents] = useState<{
    surveys: { id: string; study_id: string; is_active?: boolean; trigger_type?: string | null }[];
    rules: { study_id: string; survey_id: string; phase: RulePhase }[];
    participants: { study_id: string; status?: string | null }[];
  } | null>(null);
  const [showAllWhenNone, setShowAllWhenNone] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);

  useEffect(() => {
    async function fetchStudies() {
      const { data, error } = await supabase.from('studies').select('*').order('created_at', { ascending: false });
      if (error) toast(`Could not load studies: ${error.message}`, 'error');
      else setStudies(data || []);
      setLoading(false);
    }
    fetchStudies();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // What each study already contains, for the counts and the next step on its card.
  useEffect(() => {
    // Wait for the studies list, then read again only when a study is added.
    if (loading) return;
    let cancelled = false;
    // Every study's rows are read together, so they are paged past the 1000-row limit.
    Promise.all([
      fetchAll<{ id: string; study_id: string; is_active?: boolean; trigger_type?: string | null }>((from, to) =>
        supabase.from('surveys').select('id, study_id, is_active, trigger_type').order('id').range(from, to)
      ),
      fetchAll<{ id: string; study_id: string; survey_id: string; phase: RulePhase }>((from, to) =>
        supabase.from('study_protocols').select('id, study_id, survey_id, phase').order('id').range(from, to)
      ),
      fetchAll<{ id: string; study_id: string; status?: string | null }>((from, to) =>
        supabase.from('participants').select('id, study_id, status').order('id').range(from, to)
      ),
    ])
      .then(([surveys, rules, participants]) => {
        if (!cancelled) setContents({ surveys, rules, participants });
      })
      .catch(() => {
        // The cards then show "Open" instead of counts, which is true, not a wrong count.
      });
    return () => {
      cancelled = true;
    };
  }, [loading, studies.length]);

  const describeStudy = (study: StudySummary) => {
    if (!contents) return null;
    const surveyIds = timedFirst(contents.surveys.filter((s) => s.study_id === study.id && s.is_active)).map((s) => s.id);
    const ownRules = rulesForMode(contents.rules.filter((r) => r.study_id === study.id), study.schedule_mode);
    const scheduledSurveyIds = ownRules.map((r) => r.survey_id);
    const participantCount = contents.participants.filter((p) => p.study_id === study.id && isSchedulable(p)).length;
    return {
      summary: [
        (surveyIds.length === 1 ? `${surveyIds.length} survey` : `${surveyIds.length} surveys`),
        (ownRules.length === 1 ? `${ownRules.length} schedule` : `${ownRules.length} schedules`),
        (participantCount === 1 ? `${participantCount} participant` : `${participantCount} participants`),
      ].join(' · '),
      next: nextStep({
        studyId: study.id,
        scheduleMode: study.schedule_mode || 'enrollment',
        surveyIds,
        scheduledSurveyIds,
        participantCount,
      }),
    };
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
    if (mode === 'enrollment') return 'Schedules start when a participant joins';
    if (mode === 'manual') return 'Surveys are sent by hand';
    return `Schedules run around ${s.anchor_label || 'an event date'}`;
  };

  return (
    <div className="page-enter">
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>Studies</h1>
          <p style={{ margin: 'var(--space-1) 0 0', color: 'var(--foreground-muted)', fontSize: 'var(--text-md)' }}>
            A study holds its surveys, their schedules and its participants.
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
            label: 'When each participant joins (recommended)',
            text: 'As soon as a participant joins on their phone, their Day 1 → Day 14 (or 30) survey schedule starts automatically. Ideal for sleep diaries, mood/stress tracking, workplace wellbeing, and student studies.',
          },
          {
            label: 'Around an event date',
            text: 'Schedules surveys before and after a specific date (e.g., 7 days before and 14 days after an Exam Day, Workshop, Marathon, or Lab Visit).',
          },
          {
            label: 'By Hand Only',
            text: 'No automatic schedules. You send each survey yourself from the survey, on its Schedule tab.',
          },
        ]}
      />

      {loading ? (
        <div className="bento-card" style={{ textAlign: 'center', padding: 'var(--space-12)', color: 'var(--foreground-muted)' }}>
          Loading studies...
        </div>
      ) : !activeStudy && !showAllWhenNone ? (
        <div className="bento-card fade-in" style={{ textAlign: 'center', padding: '4rem var(--space-8)' }}>
          <h3 style={{ marginTop: 0, marginBottom: 'var(--space-2)', fontSize: 'var(--text-xl)' }}>No Study Selected</h3>
          <p className="prose" style={{ color: 'var(--foreground-muted)', margin: '0 auto var(--space-6)' }}>
            Choose a study from the study menu at the top, or create a new study protocol to configure timelines, consent notices, and your research team.
          </p>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
            <button type="button" onClick={() => setModalOpen(true)} className="btn btn-primary">
              <Plus size={17} />
              <span>New Study</span>
            </button>
            {studies.length > 0 && (
              <button type="button" onClick={() => setShowAllWhenNone(true)} className="btn">
                <span>Browse All Studies ({studies.length})</span>
              </button>
            )}
          </div>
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
          {studies.map((study) => {
            const info = describeStudy(study);
            return (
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
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexShrink: 0 }}>
                  {study.closed_at && (
                    <span className="code-chip" style={{ fontSize: 'var(--text-xs)' }}>Closed</span>
                  )}
                  {activeStudy?.id === study.id && (
                    <span className="code-chip" style={{ fontSize: 'var(--text-xs)' }}>Selected</span>
                  )}
                  <ArrowUpRight size={18} style={{ color: 'var(--foreground-subtle)', flexShrink: 0 }} />
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', flex: 1 }}>
                <div>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--foreground-muted)', marginBottom: 'var(--space-1)' }}>
                    Join code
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
                {/* Always one line tall: the counts arrive after the cards, and a line that
                    appeared then would push the card's button down. */}
                <span className="tabular-nums" style={{ fontSize: 'var(--text-sm)', fontWeight: 600 }}>
                  {info ? info.summary : '\u00a0'}
                </span>
              </div>

              <div className={styles.cardFooter}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-1)' }}>
                  <Calendar size={14} />
                  Created{' '}{formatDate(study.created_at)}
                </span>
                {info ? (
                  <Link
                    href={info.next.href}
                    className="btn btn-sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveStudy(study);
                    }}
                    onKeyDown={(e) => e.stopPropagation()}
                  >
                    {info.next.cta} →
                  </Link>
                ) : (
                  // Same box as the next-step button that replaces it once the counts load,
                  // so the footer keeps its height and the button does not move under a tap.
                  <span className="btn btn-sm" style={{ pointerEvents: 'none' }}>Open →</span>
                )}
              </div>
            </div>
            );
          })}
        </div>
      )}
      <CreateStudyModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onCreated={(created) => {
          setStudies((prev) => [created, ...prev]);
          router.push(`/protocols/${created.id}`);
          setActiveStudy(created);
          retry();
          setModalOpen(false);
        }}
      />
    </div>
  );
}
