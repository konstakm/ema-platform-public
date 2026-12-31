'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import NumberFlow from '@number-flow/react';
import { ArrowUpRight, CheckCircle2, Download, Plus, MessageSquare, AlertTriangle, Clock } from 'lucide-react';
import styles from './page.module.css';
import { supabase } from '@/utils/supabase';
import { formatShortDateTime, formatWeekday, zonedParts } from '@/utils/format';
import { StudyPathView } from '@/components/Scheduling/StudyPath';
import { useStudyPath } from '@/components/Scheduling/useStudyPath';
import { useUnreadMessages } from '@/components/Messaging/useUnreadMessages';
import { buildWeek } from '@/utils/weekTrajectory';
import { computeAdherence, summarizeSchedules } from '@/utils/adherence';
import { useStudy } from '@/components/StudyContext/StudyContext';
import { InfoGuide } from '@/components/UI/InfoGuide';
import { usePageHelp } from '@/components/UI/PageHelpContext';
import { useFeedback } from '@/components/UI/FeedbackProvider';
import { BentoOverviewSkeleton } from '@/components/UI/Skeleton';
import { buildMagicJoinUrl } from '@/utils/participantApp';
import { useOverviewData } from '@/components/Overview/useOverviewData';
import { QuickActions } from '@/components/Overview/QuickActions';
import { ResponseChart } from '@/components/Overview/ResponseChart';

export default function Home() {
  const { activeStudy, loading: studyLoading, error: studyError, retry: retryStudies } = useStudy();
  const { toast } = useFeedback();
  const { setLaunchpad } = usePageHelp();
  const { loading, error: attentionError, participants, surveys, responses, schedules, protocolCount, hasConsentTexts, referenceNow } =
    useOverviewData(activeStudy?.id);
  const unread = useUnreadMessages(activeStudy?.id ?? null);
  const unreadMessages = unread.count ?? 0;
  const [launchingTest, setLaunchingTest] = useState(false);

  const launchTestParticipant = async () => {
    if (!activeStudy) return;
    setLaunchingTest(true);
    try {
      let code = participants.find((p) => p.is_test)?.access_code;
      if (!code) {
        // The database makes the code (long and from a strong random source).
        const { data, error } = await supabase
          .from('participants')
          .insert([{ study_id: activeStudy.id, is_test: true }])
          .select('access_code')
          .single();
        if (error || !data?.access_code) {
          toast('Could not create test participant code.', 'error');
          return;
        }
        code = data.access_code as string;
      }
      window.open(buildMagicJoinUrl(code), '_blank', 'noopener,noreferrer');
      toast(`Opened Participant App with test code ${code} (excluded from real exports by default).`, 'success');
    } finally {
      setLaunchingTest(false);
    }
  };

  // Monday-to-Sunday trajectory for the Hero Organic Sage Spline Card
  const trajectory = useMemo(
    () => buildWeek(responses, new Date(), (d) => zonedParts(d).date).map((d) => ({ label: formatWeekday(d.day), count: d.count, isFuture: d.isFuture })),
    [responses]
  );

  const weekTotal = useMemo(() => trajectory.reduce((sum, d) => sum + d.count, 0), [trajectory]);

  // Answer rate over sends that are due, the same rule as the participants page.
  // Sends still ahead are left out, so they cannot pull the rate down.
  const adherenceStats = useMemo(() => {
    const { due: total, completed, missed, waiting: pending, rate: dueRate } = summarizeSchedules(schedules, referenceNow);
    const rate = dueRate ?? 0;
    const completedPct = total > 0 ? (completed / total) * 100 : 0;
    const pendingPct = total > 0 ? (pending / total) * 100 : 0;
    const missedPct = total > 0 ? (missed / total) * 100 : 0;
    return { completed, pending, missed, total, rate, completedPct, pendingPct, missedPct };
  }, [schedules, referenceNow]);

  const totalQuestions = useMemo(
    () => surveys.reduce((acc, s) => acc + (s.questions?.[0]?.count || 0), 0),
    [surveys]
  );

  // "Needs Attention Today" summary (participants with no answers in 48h)
  // Same 48-hour rule as the participants page flags
  const inactive48h = useMemo(() => {
    let count = 0;
    for (const a of computeAdherence(participants, [], responses, referenceNow).values()) {
      if (a.inactive48h) count++;
    }
    return count;
  }, [participants, responses, referenceNow]);

  const path = useStudyPath({
    studyId: activeStudy?.id,
    scheduleMode: activeStudy?.schedule_mode,
    refreshKey: `${participants.length}-${surveys.length}-${schedules.length}-${responses.length}`,
  });
  const readyCount = path?.steps.filter((step) => step.done).length ?? 0;
  const pathKey = path ? path.steps.map((step) => `${step.key}:${step.done}:${step.href}`).join('|') : '';

  // The same four steps in the top-right (?) Help menu
  useEffect(() => {
    if (!activeStudy || !path) {
      setLaunchpad(null);
      return;
    }
    const text: Record<string, { desc: string; cta: string }> = {
      survey: { desc: 'Write the questions participants will answer.', cta: 'Open survey' },
      schedule: { desc: 'Choose when the survey reaches people by itself.', cta: 'Set schedule' },
      participants: { desc: 'Share the join link or QR poster. Add the consent notice in Study settings first.', cta: 'Open participants' },
      send: { desc: 'Select participants and send them a survey.', cta: 'Choose participants' },
      answers: { desc: 'See who has answered and who has not.', cta: 'View answers' },
    };
    setLaunchpad({
      readyCount,
      totalCount: path.steps.length,
      launchingTest,
      onTestParticipant: launchTestParticipant,
      steps: path.steps.map((step, index) => ({
        step: String(index + 1),
        title: step.label,
        done: step.done,
        href: step.href,
        ...text[step.key],
      })),
    });
    return () => setLaunchpad(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStudy, pathKey, launchingTest, setLaunchpad]);

  const nextPromptAt = useMemo(() => {
    const ahead = schedules
      .filter((s) => s.status === 'pending' && Date.parse(s.trigger_time) > referenceNow)
      .map((s) => s.trigger_time)
      .sort((a, b) => Date.parse(a) - Date.parse(b));
    return ahead[0] ?? null;
  }, [schedules, referenceNow]);


  // Until the studies have loaded, "no study" is not known yet: without this the page
  // flashes the first-run welcome (and its create button) before the overview.
  if (loading || studyLoading) {
    return <BentoOverviewSkeleton />;
  }

  // The studies could not be loaded: this is not a first visit, so do not offer to create one.
  if (!activeStudy && studyError) {
    return (
      <div className={`bento-card ${styles.welcomeCard}`} role="alert">
        <h1 style={{ margin: 0, fontSize: 'var(--text-2xl)' }}>Could not load your studies</h1>
        <p className="prose" style={{ color: 'var(--foreground-muted)', margin: 0, lineHeight: 1.6 }}>
          Check your connection and try again. Your studies and their data are safe.
        </p>
        <div>
          <button type="button" className="btn btn-primary" onClick={retryStudies}>
            <span>Try again</span>
          </button>
        </div>
      </div>
    );
  }

  if (!activeStudy) {
    return (
      <div className={`bento-card ${styles.welcomeCard}`}>
        <h1 className={styles.staggerItem} style={{ margin: 0, fontSize: 'var(--text-2xl)', '--stagger-delay': '0ms' } as React.CSSProperties}>
          Welcome to EMA Survey Studio
        </h1>
        <p
          className={`prose ${styles.staggerItem}`}
          style={{ color: 'var(--foreground-muted)', margin: 0, lineHeight: 1.6, '--stagger-delay': '50ms' } as React.CSSProperties}
        >
          Create your first study to get a join code, build surveys and schedule them.
        </p>
        <div
          className={`${styles.welcomeSteps} ${styles.staggerItem}`}
          style={{ '--stagger-delay': '90ms' } as React.CSSProperties}
        >
          <span className={styles.welcomePill}>{'1. Name study & consent'}</span>
          <span className={styles.welcomePill}>2. Build 1–2 min surveys</span>
          <span className={styles.welcomePill}>3. Invite via anonymous QR</span>
        </div>
        <div className={styles.staggerItem} style={{ '--stagger-delay': '120ms' } as React.CSSProperties}>
          <Link href="/protocols" className="btn btn-primary">
            <Plus size={17} />
            <span>Create Your First Study</span>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className={`page-enter ${styles.bentoWrapper}`}>
      <h1 className="sr-only">Overview</h1>
      <InfoGuide
        storageKey="overview"
        title="How to read this Overview dashboard"
        summary="This page shows how your study is going. The numbers update as participants answer on their phones."
        examples={[
          {
            label: 'Response Trajectory',
            text: 'Shows how many answers arrived each day this week. A sudden drop often means participants need a reminder.',
          },
          {
            label: 'Answer rate %',
            text: 'The share of scheduled surveys answered on time. In EMA research, 70–85% is considered good.',
          },
          {
            label: 'Try as participant',
            text: 'Choose "Try as participant" in the ? menu or Quick Actions to answer your own surveys on a phone-sized screen. Test accounts are left out of exports by default.',
          },
        ]}
      />

      {/* Nothing to triage: one quiet line instead of three empty tiles */}
      {attentionError && (
        <section className={`${styles.allClearStrip} ${styles.errorStrip}`} role="alert" aria-label="Needs Attention Today">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>Could not check who needs attention</span>
          <span className={styles.allClearHint}>Reload the page to try again.</span>
        </section>
      )}

      {!attentionError && inactive48h === 0 && (
        <section className={styles.allClearStrip} aria-label="Needs Attention Today">
          <CheckCircle2 size={16} aria-hidden="true" />
          <span>Nothing needs your attention today</span>
          <span className={styles.allClearHint}>
            {surveys.length === 0
              ? 'No surveys yet'
              : participants.some((p) => !p.is_test && p.status === 'active')
                ? 'Everyone is answering'
                : 'No active participants yet'}
          </span>
        </section>
      )}

      {/* Unified "Needs Attention Today" Triage Card: only when there is something to act on */}
      {!attentionError && inactive48h > 0 && (
        <section
          className="bento-card"
          aria-label="Needs Attention Today"
          style={{
            padding: 'var(--space-4) var(--space-5)',
            borderLeft: '4px solid var(--accent-warm)',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 'var(--space-2)',
              marginBottom: 'var(--space-3)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
              <strong style={{ fontSize: 'var(--text-base)' }}>Needs Attention Today</strong>
              <span
                style={{
                  fontSize: 'var(--text-xs)',
                  fontWeight: 700,
                  padding: '0.15rem var(--space-2)',
                  borderRadius: 'var(--radius-full)',
                  background: 'var(--surface-muted)',
                  color: 'var(--foreground-muted)',
                }}
              >
                {inactive48h === 1 ? '1 item' : `${inactive48h} items`}
              </span>
            </div>
            <span style={{ fontSize: 'var(--text-sm)', color: 'var(--foreground-muted)' }}>
              Participants with no answers in 48 hours
            </span>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 170px), 1fr))',
              gap: 'var(--space-3)',
            }}
          >

            <Link href="/participants?filter=inactive_48h" className={styles.triageTile}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <Clock
                  size={18}
                  style={{
                    color: 'var(--warning)',
                  }}
                />
                <div>
                  <div style={{ fontSize: 'var(--text-sm)', color: 'var(--foreground-muted)' }}>
                    No answers 48h+
                  </div>
                  <strong style={{ fontSize: 'var(--text-base)' }} className="tabular-nums">
                    {inactive48h}
                  </strong>
                </div>
              </div>
              <ArrowUpRight size={16} style={{ color: 'var(--foreground-muted)' }} />
            </Link>
          </div>
        </section>
      )}

      <div>
        <StudyPathView path={path} currentHref="/" />
        {!hasConsentTexts && (
          <p style={{ margin: 'var(--space-2) var(--space-2) 0', fontSize: 'var(--text-sm)', color: 'var(--foreground-muted)' }}>
            No consent notice yet.{' '}
            <Link href={`/protocols/${activeStudy.id}?tab=texts`} style={{ fontWeight: 600, textDecoration: 'underline' }}>
              Write the consent and GDPR texts
            </Link>{' '}
            before inviting people.
          </p>
        )}
      </div>

      {/* Top Row: 3-Column Signature CoreFlow Bento Grid */}
      <div className={styles.topBentoGrid}>
        {/* 1. Hero Organic Sage Mesh Spline Card */}
        <section className={styles.heroSageCard} aria-label="Response Trajectory">
          <div className={styles.heroHeader}>
            <div>
              <h2 className={styles.heroTitle}>
                <span className="tabular-nums"><NumberFlow value={weekTotal} /></span>{' '}{weekTotal === 1 ? "submission" : "submissions"}
              </h2>
              <p className={styles.heroSubtitle}>This week, Monday to Sunday</p>
            </div>

            {/* Floating Enrolled Pill Badge (matching reference top-right white badge) */}
            <Link href="/participants" className={styles.floatingCohortCard}>
              <div className={styles.avatarRow}>
                {participants.slice(0, 3).map((p, idx) => (
                  <span
                    key={p.id}
                    className={styles.miniAvatar}
                    style={{
                      marginLeft: idx === 0 ? 0 : '-6px',
                      background: 'var(--gradient-slate)',
                    }}
                  >
                    {String(p.access_code || 'P').slice(-2)}
                  </span>
                ))}
                {participants.length > 3 && (
                  <span className={styles.miniAvatarDark}>+{participants.length - 3}</span>
                )}
              </div>
              <div className={styles.floatingCohortLabel}>
                <span className="tabular-nums">{participants.length}</span>{' '}enrolled
              </div>
            </Link>
          </div>

          <ResponseChart days={trajectory} />
        </section>

        {/* 2. Clear Schedule Adherence Gauge & Breakdown Meter */}
        <section className={`bento-card ${styles.adherenceCard}`} aria-label="Answer rate">
          <div className={styles.cardTopMeta}>
            <h2 className={styles.cardHeading}>Answer rate</h2>
            <span className={styles.subtleMeta}>
              <span className="tabular-nums">{adherenceStats.completed}/{adherenceStats.total}</span>{' '}answered
            </span>
          </div>

          <div className={styles.rateRow}>
            <span className={`${styles.gaugePct} tabular-nums`}>
              <NumberFlow value={adherenceStats.rate} suffix="%" />
            </span>
            <span className={styles.gaugeLabel}>answered</span>
          </div>

          {/* Proportional 3-state bar + exact counts */}
          <div className={styles.meterFooter}>
            <div className={styles.segmentedBar} role="img" aria-label={`Answer rate: ${adherenceStats.rate}%`}>
              {adherenceStats.completedPct > 0 && (
                <div className={styles.segCompleted} style={{ width: `${adherenceStats.completedPct}%` }} />
              )}
              {adherenceStats.pendingPct > 0 && (
                <div className={styles.segPending} style={{ width: `${adherenceStats.pendingPct}%` }} />
              )}
              {adherenceStats.missedPct > 0 && (
                <div className={styles.segMissed} style={{ width: `${adherenceStats.missedPct}%` }} />
              )}
            </div>

            <div className={styles.meterStatsRow}>
              <div className={styles.meterStat}>
                <span className={styles.meterStatLabel}>
                  <span className={styles.meterDot} style={{ background: 'var(--gradient-bar)' }} />
                  Answered
                </span>
                <strong className="tabular-nums">{adherenceStats.completed}</strong>
              </div>
              <div className={styles.meterStat}>
                <span className={styles.meterStatLabel}>
                  <span className={styles.meterDot} style={{ background: 'var(--gradient-bar-soft)' }} />
                  Waiting
                </span>
                <strong className="tabular-nums">{adherenceStats.pending}</strong>
              </div>
              <div className={styles.meterStat}>
                <span className={styles.meterStatLabel}>
                  <span className={styles.meterDot} style={{ background: 'var(--accent-warm)' }} />
                  Missed
                </span>
                <strong className="tabular-nums">{adherenceStats.missed}</strong>
              </div>
            </div>
          </div>
        </section>

        {/* 3. Right Stacked Action KPI Cards (Participant Messaging promoted to top) */}
        <div className={styles.rightStack}>
          <section
            className={`bento-card ${styles.messagingHeroCard} ${unreadMessages > 0 ? styles.messagingHeroAlert : ''}`}
            aria-label="Participant Messaging"
          >
            <div className={styles.cardTopMeta}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <span className={styles.messagingIconBadge} aria-hidden="true">
                  <MessageSquare size={16} />
                </span>
                <h2 className={styles.cardHeading}>Participant Messaging</h2>
              </div>
              <span className={styles.subtleMeta}>
                {unread.error ? 'Could not check' : unread.count === null ? 'Checking…' : unreadMessages > 0 ? 'Needs reply' : 'All clear'}
              </span>
            </div>

            <p className={styles.messagingSub}>
              {unreadMessages > 0
                ? (unreadMessages === 1 ? `${unreadMessages} unread participant message waiting.` : `${unreadMessages} unread participant messages waiting.`)
                : 'Direct anonymous 1-to-1 support channel with your participants.'}
            </p>

            <div className={styles.kpiBottomRow}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 'var(--space-2)' }}>
                <div className={`${styles.kpiNumber} tabular-nums`}><NumberFlow value={unreadMessages} /></div>
                <span className={styles.subtleMeta}>{unreadMessages === 1 ? "unread message" : "unread messages"}</span>
              </div>
              <Link href="/chat" className="btn btn-primary">
                Open Inbox
              </Link>
            </div>
          </section>

          <section className={`bento-card ${styles.compactKpiCard}`}>
            <div className={styles.cardTopMeta}>
              <h2 className={styles.cardHeading}>Not answered yet</h2>
              <span className={styles.subtleMeta}>
                {nextPromptAt ? `Next ${formatShortDateTime(nextPromptAt)}` : 'Nothing scheduled ahead'}
              </span>
            </div>
            <div className={styles.kpiBottomRow}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 'var(--space-2)' }}>
                <div className={`${styles.kpiNumber} tabular-nums`}><NumberFlow value={adherenceStats.pending} /></div>
                <span className={styles.subtleMeta}>not yet answered</span>
              </div>
              <Link href="/schedules" className="btn">
                See sends
              </Link>
            </div>
          </section>
        </div>
      </div>

      {/* Bottom Row: Summary Strips + Warm Terracotta Clinical Readiness Card */}
      <div className={styles.bottomBentoGrid}>
        <div className={styles.summaryColumn}>
          {/* Only as tall as its content */}
          <section className={`bento-card ${styles.spotlightExportCard}`} aria-label="Research Dataset Export">
            <div>
              <h2 className={styles.spotlightTitle}>{'Dataset & Codebook'}</h2>
              <p className={styles.spotlightBody}>
                Download anonymous CSV answers paired with a codebook explaining every column ready for R, SPSS, Python, or Excel.
              </p>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 'var(--space-5)' }}>
              <span className="tabular-nums" style={{ fontSize: 'var(--text-sm)', color: 'var(--foreground-muted)' }}>
                {(responses.length === 1 ? `${responses.length} row` : `${responses.length} rows`)}
              </span>
              <Link
                href="/export"
                className="btn"
              >
                <Download size={15} />
                <span>Export CSV</span>
              </Link>
            </div>
          </section>
        </div>

        <div className={styles.summaryColumn}>
          <Link href="/surveys" className={`bento-card ${styles.stripCard}`}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
              <CheckCircle2 size={19} style={{ color: 'var(--foreground)' }} />
              <div>
                <div className={styles.stripTitle}>Active Surveys</div>
                <div className={styles.subtleMeta}>
                  {(totalQuestions === 1 ? `${totalQuestions} question in this study` : `${totalQuestions} questions in this study`)}
                </div>
              </div>
            </div>
            <span className="count-circle"><NumberFlow value={surveys.length} /></span>
          </Link>

          <QuickActions studyId={activeStudy.id} protocolCount={protocolCount} launchingTest={launchingTest} onLaunchTest={launchTestParticipant} />
        </div>

      </div>
    </div>
  );
}
