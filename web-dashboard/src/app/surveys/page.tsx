'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Plus, Calendar, Zap, Search, ListChecks } from 'lucide-react';
import { supabase } from '@/utils/supabase';
import { formatDate } from '@/utils/format';
import { fetchAll } from '@/utils/fetchAll';
import { isSchedulable, ruleLine, rulesForMode, type ScheduleRule } from '@/utils/scheduling';
import { useStudy } from '@/components/StudyContext/StudyContext';
import { StudyPath, StudyPathView } from '@/components/Scheduling/StudyPath';
import { SegmentedControl } from '@/components/UI/SegmentedControl';
import { SkeletonBlock } from '@/components/UI/Skeleton';
import { Tooltip } from '@/components/UI/Tooltip';
import type { SurveyRow } from '@/types/ema';
import styles from './page.module.css';

interface SurveyListItem extends SurveyRow {
  responses?: { count?: number }[];
}

export default function SurveysPage() {
  const { activeStudy, loading: studyLoading } = useStudy();
  const [surveys, setSurveys] = useState<SurveyListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'archived'>('all');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<{
    studyId: string;
    rules: ScheduleRule[];
    participantIds: Set<string>;
    answeredBy: Map<string, Set<string>>;
  } | null>(null);

  // Schedule and answer status for the cards.
  useEffect(() => {
    if (!activeStudy) return;
    let cancelled = false;
    async function load(studyId: string) {
      const [{ data: rules }, { data: people }, { data: ids }] = await Promise.all([
        supabase.from('study_protocols').select('*').eq('study_id', studyId),
        supabase.from('participants').select('id, status').eq('study_id', studyId),
        supabase.from('surveys').select('id').eq('study_id', studyId),
      ]);
      const surveyIds = (ids || []).map((s: { id: string }) => s.id);
      const answers = surveyIds.length
        ? await fetchAll<{ survey_id: string; participant_id: string }>((from, to) =>
            supabase.from('responses').select('survey_id, participant_id').in('survey_id', surveyIds).order('id').range(from, to)
          )
        : [];
      if (cancelled) return;
      const participantIds = new Set<string>(
        (people || []).filter(isSchedulable).map((p: { id: string }) => p.id)
      );
      const answeredBy = new Map<string, Set<string>>();
      for (const a of answers) {
        if (!participantIds.has(a.participant_id)) continue;
        answeredBy.set(a.survey_id, (answeredBy.get(a.survey_id) ?? new Set()).add(a.participant_id));
      }
      setStatus({ studyId, rules: rules || [], participantIds, answeredBy });
    }
    load(activeStudy.id).catch((error: unknown) => console.error('Error loading survey status:', error));
    return () => {
      cancelled = true;
    };
  }, [activeStudy]);
  const current = status && status.studyId === activeStudy?.id ? status : null;

  useEffect(() => {
    async function fetchSurveys() {
      if (!activeStudy) {
        // Until the studies have loaded, "no study" is not known yet: keep the skeleton,
        // or the page flashes its empty state (and its create button) first.
        if (studyLoading) return;
        setSurveys([]);
        setLoading(false);
        return;
      }
      setLoading(true);
      const { data, error } = await supabase
        .from('surveys')
        .select(
          `
          *,
          questions:questions(count),
          responses:responses(count)
        `
        )
        .eq('study_id', activeStudy.id)
        .order('created_at', { ascending: false });

      if (error) console.error('Error fetching surveys:', error);
      else setSurveys(data || []);
      setLoading(false);
    }
    fetchSurveys();
  }, [activeStudy, studyLoading]);

  const activeCount = useMemo(() => surveys.filter((s) => s.is_active).length, [surveys]);
  const archivedCount = useMemo(() => surveys.filter((s) => !s.is_active).length, [surveys]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return surveys.filter((s) => {
      if (statusFilter === 'active' && !s.is_active) return false;
      if (statusFilter === 'archived' && s.is_active) return false;
      if (q) {
        return (
          s.title.toLowerCase().includes(q) ||
          (s.description || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [surveys, statusFilter, query]);

  return (
    <div className="page-enter">
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>Surveys</h1>
          <p className="prose" style={{ margin: 'var(--space-1) 0 0', color: 'var(--foreground-muted)', fontSize: 'var(--text-md)' }}>
            Open a survey to write its questions, set its schedule and see who has answered.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
          <Link href="/schedules" className="btn">
            <ListChecks size={17} />
            <span>All sends</span>
          </Link>
          <Link href="/surveys/create" className="btn btn-primary">
            <Plus size={17} />
            <span>New survey</span>
          </Link>
        </div>
      </header>

      {(activeStudy || studyLoading) && (
        <div style={{ marginBottom: 'var(--space-5)' }}>
          {activeStudy ? (
            <StudyPath studyId={activeStudy.id} scheduleMode={activeStudy.schedule_mode} currentHref="/surveys" />
          ) : (
            <StudyPathView path={null} />
          )}
        </div>
      )}

      {/* Shown while loading too: it sits above the cards, so arriving late would push them down */}
      {(loading || surveys.length > 0) && (
        <div className={styles.toolbar}>
          <div style={{ position: 'relative', flex: '1 1 240px', maxWidth: '340px' }}>
            <Search
              size={15}
              aria-hidden="true"
              style={{
                position: 'absolute',
                left: '0.9rem',
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--foreground-subtle)',
              }}
            />
            <input
              type="search"
              placeholder="Search surveys..."
              aria-label="Search surveys"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="ema-input"
              style={{ paddingLeft: 'var(--space-10)', borderRadius: 'var(--radius-full)', background: 'var(--surface)' }}
            />
          </div>

          <SegmentedControl
            ariaLabel="Filter surveys by status"
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { value: 'all', label: 'All', count: surveys.length },
              { value: 'active', label: 'Active', count: activeCount },
              { value: 'archived', label: 'Archived', count: archivedCount },
            ]}
          />
        </div>
      )}

      {loading ? (
        <div className={styles.grid} aria-busy="true" aria-label="Loading surveys">
          {[1, 2, 3].map((n) => (
            <div key={n} className={`${styles.card} bento-card`} style={{ minHeight: '210px', cursor: 'default' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--space-3)' }}>
                <SkeletonBlock width="65%" height="22px" />
                <SkeletonBlock width="64px" height="22px" borderRadius="var(--radius-full)" />
              </div>
              <SkeletonBlock width="100%" height="36px" />
              <SkeletonBlock width="55%" height="16px" />
              <div style={{ marginTop: 'auto', paddingTop: 'var(--space-4)', borderTop: '1px solid var(--surface-border)', display: 'flex', justifyContent: 'space-between' }}>
                <SkeletonBlock width="90px" height="14px" />
                <SkeletonBlock width="80px" height="14px" />
              </div>
            </div>
          ))}
        </div>
      ) : surveys.length === 0 ? (
        <div className="bento-card" style={{ textAlign: 'center', padding: '4rem var(--space-8)' }}>
          <h3 style={{ marginTop: 0, marginBottom: 'var(--space-2)' }}>No Surveys Configured</h3>
          <p style={{ color: 'var(--foreground-muted)', marginBottom: 'var(--space-7)' }}>
            Build a slider, multiple-choice, or open-text instrument or import one from JSON.
          </p>
          <Link href="/surveys/create" className="btn btn-primary">
            Create First Survey
          </Link>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bento-card" style={{ textAlign: 'center', padding: '3rem var(--space-6)', color: 'var(--foreground-muted)' }}>
          No surveys match your current filter.
        </div>
      ) : (
        <div className={styles.grid}>
          {filtered.map((survey) => {
            const respCount = survey.responses?.[0]?.count ?? 0;
            const own = rulesForMode(current?.rules ?? [], activeStudy?.schedule_mode).filter((r) => r.survey_id === survey.id);
            const manual = activeStudy?.schedule_mode === 'manual';
            return (
              <Link href={`/surveys/${survey.id}`} key={survey.id} style={{ textDecoration: 'none' }}>
                <div className={`${styles.card} bento-card`}>
                  <div className={styles.cardHeader}>
                    <h3 className={styles.cardTitle}>{survey.title}</h3>
                    <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center', flexShrink: 0 }}>
                      <Tooltip label={survey.translations?.fi?.title ? 'English and Finnish' : 'English only'}>
                        <span className={styles.languages}>
                          {survey.translations?.fi?.title ? 'EN, FI' : 'EN'}
                        </span>
                      </Tooltip>
                      <span
                        className={`${styles.badge} ${
                          survey.is_active ? styles.badgeActive : styles.badgeDraft
                        }`}
                      >
                        {survey.is_active ? 'Active' : 'Archived'}
                      </span>
                    </div>
                  </div>

                  <p className={styles.cardDesc}>{survey.description || 'No description provided.'}</p>

                  <p className={styles.cardMeta}>
                    {survey.trigger_type === 'event' && (
                      <span className={styles.metaItem}>
                        <Zap size={14} />
                        Triggered by an event
                      </span>
                    )}
                    {respCount > 0 && (
                      <Tooltip label="This survey has collected data. Editing it publishes a new version so existing data stays intact.">
                        <span className={`${styles.metaItem} tabular-nums`}>
                          {(respCount === 1 ? `${respCount} answer` : `${respCount} answers`)}{' '}· versioned
                        </span>
                      </Tooltip>
                    )}
                  </p>

                  {current && survey.is_active && (
                    <div className={styles.status}>
                      <span className={own.length === 0 && !manual && survey.trigger_type !== 'event' ? styles.noSchedule : undefined}>
                        {own.length === 0 && survey.trigger_type === 'event'
                          ? 'Participants start it themselves'
                          : manual
                          ? 'Sent by hand'
                          : own.length === 0
                          ? 'No schedule yet'
                          : `${ruleLine(own[0])}${own.length > 1 ? ` ${`(+${own.length - 1} more)`}` : ''}`}
                      </span>
                      <span className="tabular-nums">
                        {current.participantIds.size === 0
                          ? 'No participants yet'
                          : `${current.answeredBy.get(survey.id)?.size ?? 0} of ${current.participantIds.size} participants have answered`}
                      </span>
                    </div>
                  )}
                  {/* The two status lines arrive after the cards: hold their place so the
                      footer (and the next row of cards) does not drop when they land. */}
                  {!current && survey.is_active && (
                    <div className={styles.status} aria-hidden="true">
                      <span>{'\u00a0'}</span>
                      <span>{'\u00a0'}</span>
                    </div>
                  )}

                  <div className={styles.cardFooter}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-1)' }} className="tabular-nums">
                      <Calendar size={14} />
                      {formatDate(survey.created_at)}
                    </span>
                    <span className="tabular-nums" style={{ fontWeight: 600, color: 'var(--foreground)' }}>
                      {((survey.questions?.[0]?.count || 0) === 1 ? `${(survey.questions?.[0]?.count || 0)} question` : `${(survey.questions?.[0]?.count || 0)} questions`)}
                    </span>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
