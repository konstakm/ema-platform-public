'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  CheckCircle2,
  Circle,
  Download,
  Plus,
  Users,
  MessageSquare,
  Smartphone,
  Pencil,
  ExternalLink,
  X,
  AlertTriangle,
  Clock,
} from 'lucide-react';
import styles from './page.module.css';
import { supabase } from '@/utils/supabase';
import { formatWeekday } from '@/utils/format';
import { useStudy } from '@/components/StudyContext/StudyContext';
import { InfoGuide } from '@/components/UI/InfoGuide';
import { usePageHelp } from '@/components/UI/PageHelpContext';
import { useFeedback } from '@/components/UI/FeedbackProvider';
import { buildMagicJoinUrl } from '@/utils/participantApp';
import type { ParticipantRow, SurveyRow, ResponseRow, ScheduleRow } from '@/types/ema';

interface DayBucket {
  label: string;
  count: number;
}

interface CustomQuickLink {
  id: string;
  label: string;
  url: string;
}

const CUSTOM_LINKS_KEY = 'ema_custom_quick_actions_v1';

function buildSmoothPath(points: { x: number; y: number }[]) {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x} ${points[0].y}`;
  // Straight segments: smoothing would draw overshoot between daily counts.
  for (let i = 1; i < points.length; i++) {
    d += ` L ${points[i].x} ${points[i].y}`;
  }
  return d;
}

export default function Home() {
  const { activeStudy } = useStudy();
  const { toast } = useFeedback();
  const { setLaunchpad } = usePageHelp();
  const [loading, setLoading] = useState(true);
  const [participants, setParticipants] = useState<ParticipantRow[]>([]);
  const [surveys, setSurveys] = useState<SurveyRow[]>([]);
  const [responses, setResponses] = useState<ResponseRow[]>([]);
  const [schedules, setSchedules] = useState<ScheduleRow[]>([]);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [attentionError, setAttentionError] = useState(false);
  const [openSafetyAlerts, setOpenSafetyAlerts] = useState<{ id: string; participant_id: string }[]>([]);
  const [referenceNow, setReferenceNow] = useState<number>(() => Date.now());
  const [protocolCount, setProtocolCount] = useState(0);
  const [hasConsentTexts, setHasConsentTexts] = useState(false);
  const [launchingTest, setLaunchingTest] = useState(false);
  const [customLinks, setCustomLinks] = useState<CustomQuickLink[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const saved = localStorage.getItem(CUSTOM_LINKS_KEY);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [editingQuickActions, setEditingQuickActions] = useState(false);
  const [newLinkLabel, setNewLinkLabel] = useState('');
  const [newLinkUrl, setNewLinkUrl] = useState('');

  const persistCustomLinks = (next: CustomQuickLink[]) => {
    setCustomLinks(next);
    try {
      localStorage.setItem(CUSTOM_LINKS_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const handleAddCustomLink = (e: React.FormEvent) => {
    e.preventDefault();
    const label = newLinkLabel.trim();
    let url = newLinkUrl.trim();
    if (!label || !url) return;
    if (/^(javascript|data|vbscript):/i.test(url) || url.startsWith('//')) {
      toast('Only http(s) URLs or internal /paths are allowed.', 'error');
      return;
    }
    if (!url.startsWith('/') && !/^https?:\/\//i.test(url)) {
      url = `https://${url}`;
    }
    const next = [...customLinks, { id: `${Date.now()}`, label, url }];
    persistCustomLinks(next);
    setNewLinkLabel('');
    setNewLinkUrl('');
    toast(`Added "${label}" to Quick Actions`, 'success');
  };

  const handleRemoveCustomLink = (id: string) => {
    persistCustomLinks(customLinks.filter((l) => l.id !== id));
  };

  const launchTestParticipant = async () => {
    if (!activeStudy) return;
    setLaunchingTest(true);
    try {
      const existingTest = participants.find((p) => p.is_test);
      let code = existingTest?.access_code;
      if (!code) {
        code = `TEST-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
        const { error } = await supabase
          .from('participants')
          .insert([{ access_code: code, study_id: activeStudy.id, is_test: true }]);
        if (error) {
          toast('Could not create test participant code.', 'error');
          setLaunchingTest(false);
          return;
        }
      }
      const url = buildMagicJoinUrl(code);
      window.open(url, '_blank', 'noopener,noreferrer');
      toast(`Opened Participant App with test code ${code} (excluded from real exports by default).`, 'success');
    } finally {
      setLaunchingTest(false);
    }
  };

  useEffect(() => {
    let active = true;
    async function fetchTelemetry() {
      if (!activeStudy) {
        setLoading(false);
        return;
      }
      setLoading(true);

      const [pRes, sRes, protoRes, studyRes, unreadRes, alertsRes] = await Promise.all([
        supabase.from('participants').select('*').eq('study_id', activeStudy.id).order('created_at', { ascending: false }),
        supabase
          .from('surveys')
          .select('*, questions:questions(count)')
          .eq('study_id', activeStudy.id)
          .order('created_at', { ascending: false }),
        supabase.from('study_protocols').select('id', { count: 'exact', head: true }).eq('study_id', activeStudy.id),
        supabase.from('studies').select('participant_texts').eq('id', activeStudy.id).maybeSingle(),
        supabase
          .from('chat_messages')
          .select('id, participants!inner(study_id)', { count: 'exact', head: true })
          .eq('participants.study_id', activeStudy.id)
          .eq('sender_type', 'participant')
          .eq('is_read', false),
        supabase
          .from('safety_alerts')
          .select('id, participant_id')
          .eq('study_id', activeStudy.id)
          .eq('status', 'open'),
      ]);

      const allSurveys = (sRes.data || []) as SurveyRow[];
      const activeSurveys = allSurveys.filter((s) => s.is_active);
      const surveyIds = allSurveys.map((s) => s.id);
      const safeIds = surveyIds.length > 0 ? surveyIds : ['00000000-0000-0000-0000-000000000000'];

      const [rRes, schRes] = await Promise.all([
        supabase.from('responses').select('id, created_at, survey_id, participant_id').in('survey_id', safeIds),
        supabase.from('schedules').select('id, status, trigger_time, survey_id, participant_id').in('survey_id', safeIds),
      ]);

      if (!active) return;

      setParticipants((pRes.data || []) as ParticipantRow[]);
      setSurveys(activeSurveys);
      setResponses((rRes.data || []) as ResponseRow[]);
      setSchedules((schRes.data || []) as ScheduleRow[]);
      setProtocolCount(protoRes.count || 0);
      setUnreadMessages(unreadRes.count || 0);
      setOpenSafetyAlerts((alertsRes.data || []) as { id: string; participant_id: string }[]);
      // If any source of the attention summary failed, do not claim "all clear".
      setAttentionError(Boolean(pRes.error || unreadRes.error || alertsRes.error || rRes.error));

      const texts = (studyRes.data?.participant_texts as Record<string, { consent_body?: string }>) || {};
      setHasConsentTexts(Boolean(texts.en?.consent_body || texts.fi?.consent_body));
      setReferenceNow(Date.now());
      setLoading(false);
    }

    fetchTelemetry();
    return () => {
      active = false;
    };
  }, [activeStudy]);

  // 6-period trajectory for the Hero Organic Sage Spline Card
  const trajectory: DayBucket[] = useMemo(() => {
    const days: DayBucket[] = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 86_400_000);
      const key = d.toISOString().slice(0, 10);
      const label = formatWeekday(d);
      const count = responses.filter((r) => String(r.created_at || '').slice(0, 10) === key).length;
      days.push({ label, count });
    }
    return days;
  }, [responses]);

  // Clear adherence stats for radial gauge + 3-way breakdown
  const adherenceStats = useMemo(() => {
    const activeSchedules = schedules.filter((s) => s.status !== 'cancelled');
    const completed = activeSchedules.filter((s) => s.status === 'completed').length;
    const pending = activeSchedules.filter((s) => s.status === 'pending' || s.status === 'sent').length;
    const missed = activeSchedules.filter((s) => s.status === 'missed').length;
    const total = activeSchedules.length;
    const rate = total > 0 ? Math.round((completed / total) * 100) : 0;
    const completedPct = total > 0 ? (completed / total) * 100 : 0;
    const pendingPct = total > 0 ? (pending / total) * 100 : 0;
    const missedPct = total > 0 ? (missed / total) * 100 : 0;
    return { completed, pending, missed, total, rate, completedPct, pendingPct, missedPct };
  }, [schedules]);

  const totalQuestions = useMemo(
    () => surveys.reduce((acc, s) => acc + (s.questions?.[0]?.count || 0), 0),
    [surveys]
  );

  // Unified "Needs Attention Today" summary (alerts + unread chat + 48h inactive participants)
  const attentionSummary = useMemo(() => {
    const nowMs = referenceNow;
    const latestRespByP = new Map<string, number>();
    for (const r of responses) {
      const ts = Date.parse(r.created_at);
      if (!Number.isNaN(ts)) {
        const prev = latestRespByP.get(r.participant_id);
        if (!prev || ts > prev) latestRespByP.set(r.participant_id, ts);
      }
    }
    let inactive48h = 0;
    for (const p of participants) {
      if (p.is_test || p.status === 'completed' || p.status === 'archived') continue;
      const lastMs = latestRespByP.get(p.id) ?? Date.parse(p.created_at);
      if (!Number.isNaN(lastMs) && (nowMs - lastMs) / 3600_000 >= 48) {
        inactive48h++;
      }
    }
    const alertParticipants = new Set(openSafetyAlerts.map((a) => a.participant_id)).size;
    const totalItems = openSafetyAlerts.length + unreadMessages + inactive48h;
    return {
      alertCount: openSafetyAlerts.length,
      alertParticipants,
      unreadMessages,
      inactive48h,
      totalItems,
    };
  }, [participants, responses, openSafetyAlerts, unreadMessages, referenceNow]);

  // Readiness items
  const readiness = [
    { label: 'Consent & GDPR notice', done: hasConsentTexts, href: activeStudy ? `/protocols/${activeStudy.id}` : '/protocols' },
    { label: 'Active questionnaires', done: surveys.length > 0, href: '/surveys' },
    { label: 'Timeline protocol rules', done: protocolCount > 0, href: activeStudy ? `/protocols/${activeStudy.id}` : '/protocols' },
    { label: 'Participants enrolled', done: participants.length > 0, href: '/participants' },
  ];
  const readyCount = readiness.filter((r) => r.done).length;

  // Register 4-step Launchpad into the top-right (?) Help circle button
  useEffect(() => {
    if (!activeStudy) {
      setLaunchpad(null);
      return;
    }
    setLaunchpad({
      readyCount,
      totalCount: 4,
      launchingTest,
      onTestParticipant: launchTestParticipant,
      steps: [
        {
          step: '1',
          title: 'Study & Consent',
          desc: 'Name your study and add the consent notice participants see on join.',
          done: hasConsentTexts,
          href: `/protocols/${activeStudy.id}`,
          cta: 'Open Study Settings',
        },
        {
          step: '2',
          title: 'Build Surveys',
          desc: 'Create 1–2 min check-ins using sliders, Likert scales, or templates.',
          done: surveys.length > 0,
          href: '/surveys/create',
          cta: 'Create Survey',
        },
        {
          step: '3',
          title: 'Set Timing Rules',
          desc: 'Choose how many times per day and what time window prompts arrive.',
          done: protocolCount > 0,
          href: `/protocols/${activeStudy.id}`,
          cta: 'Configure Timing',
        },
        {
          step: '4',
          title: 'Invite via QR / Link',
          desc: 'Share a printable QR flyer or magic join link — zero emails collected.',
          done: participants.length > 0,
          href: '/participants',
          cta: 'Open Invite Kit',
        },
      ],
    });
    return () => setLaunchpad(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStudy, readyCount, hasConsentTexts, surveys.length, protocolCount, participants.length, launchingTest, setLaunchpad]);

  // Chart coordinates
  const chartW = 460;
  const chartH = 155;
  const rawMax = Math.max(4, ...trajectory.map((t) => t.count));
  const maxVal = rawMax % 2 === 0 ? rawMax : rawMax + 1; // even, so the mid tick is a whole number
  const chartPoints = trajectory.map((t, idx) => {
    const x = 36 + (idx * (chartW - 64)) / (trajectory.length - 1);
    const y = chartH - 28 - (t.count / maxVal) * (chartH - 56);
    return { x, y, ...t };
  });
  const peakPoint = chartPoints.reduce((best, p) => (p.count >= best.count ? p : best), chartPoints[0]);
  const splinePath = buildSmoothPath(chartPoints);

  if (!activeStudy && !loading) {
    return (
      <div className="bento-card fade-in" style={{ padding: '3.5rem var(--space-8)', textAlign: 'center' }}>
        <h1 style={{ marginTop: 0, fontSize: 'var(--text-2xl)' }}>Welcome to EMA Hub</h1>
        <p style={{ color: 'var(--foreground-muted)', maxWidth: '520px', margin: '0 auto var(--space-7)', lineHeight: 1.6 }}>
          Create your first study to unlock live telemetry, participant onboarding codes, and survey scheduling.
        </p>
        <Link href="/protocols" className="btn btn-primary">
          <Plus size={17} />
          <span>Create First Study Protocol</span>
        </Link>
      </div>
    );
  }

  return (
    <div className={`fade-in ${styles.bentoWrapper}`}>
      <InfoGuide
        storageKey="overview"
        title="How to read this Overview dashboard"
        summary="This page gives you a real-time pulse of your study. Every metric updates automatically as participants submit momentary check-ins from their phones."
        examples={[
          {
            label: 'Response Trajectory',
            text: 'Shows how many survey submissions arrived each day over the last 6 days. Sudden drops usually mean a reminder window expired or participants need a friendly check-in.',
          },
          {
            label: 'Schedule Adherence %',
            text: 'The percentage of scheduled prompts answered on time. In peer-reviewed EMA research, 70%–85% adherence is considered strong.',
          },
          {
            label: 'Test as Participant',
            text: 'Click "Test as Participant" in the ? menu or Quick Actions to try your own surveys on a phone-sized screen. Test accounts are excluded from real CSV exports by default.',
          },
        ]}
      />

      {/* Nothing to triage: one quiet line instead of three empty tiles */}
      {!loading && attentionError && (
        <section className={`${styles.allClearStrip} ${styles.errorStrip}`} role="alert" aria-label="Needs Attention Today">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>Could not check for alerts and messages</span>
          <span className={styles.allClearHint}>Reload the page to try again.</span>
        </section>
      )}

      {!loading && !attentionError && attentionSummary.totalItems === 0 && (
        <section className={styles.allClearStrip} aria-label="Needs Attention Today">
          <CheckCircle2 size={16} aria-hidden="true" />
          <span>Nothing needs your attention today</span>
          <span className={styles.allClearHint}>No safety alerts, unread messages or inactive participants</span>
        </section>
      )}

      {/* Unified "Needs Attention Today" Triage Card: only when there is something to act on */}
      {!loading && !attentionError && attentionSummary.totalItems > 0 && (
        <section
          className="bento-card"
          aria-label="Needs Attention Today"
          style={{
            padding: 'var(--space-4) var(--space-5)',
            marginBottom: 'var(--space-5)',
            borderLeft:
              attentionSummary.alertCount > 0
                ? '4px solid var(--danger)'
                : attentionSummary.totalItems > 0
                ? '4px solid var(--accent-sage-deep)'
                : '4px solid var(--accent-sage)',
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
                  background:
                    attentionSummary.alertCount > 0
                      ? 'var(--danger-bg)'
                      : 'var(--surface-muted)',
                  color:
                    attentionSummary.alertCount > 0
                      ? 'var(--danger)'
                      : 'var(--foreground-muted)',
                }}
              >
                {attentionSummary.totalItems === 0
                  ? 'All clear'
                  : `${attentionSummary.totalItems} item${attentionSummary.totalItems === 1 ? '' : 's'}`}
              </span>
            </div>
            <span style={{ fontSize: 'var(--text-sm)', color: 'var(--foreground-muted)' }}>
              Safety alerts, unread messages &amp; 48h inactive participants in one view
            </span>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 170px), 1fr))',
              gap: 'var(--space-3)',
            }}
          >
            <Link
              href="/participants"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: 'var(--space-3) var(--space-4)',
                borderRadius: '12px',
                background:
                  attentionSummary.alertCount > 0
                    ? 'var(--danger-bg)'
                    : 'var(--surface-muted)',
                color: 'inherit',
                textDecoration: 'none',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <AlertTriangle
                  size={18}
                  style={{
                    color:
                      attentionSummary.alertCount > 0
                        ? 'var(--danger)'
                        : 'var(--foreground-muted)',
                  }}
                />
                <div>
                  <div style={{ fontSize: 'var(--text-sm)', color: 'var(--foreground-muted)' }}>
                    Safety Alerts
                  </div>
                  <strong style={{ fontSize: 'var(--text-base)' }} className="tabular-nums">
                    {attentionSummary.alertCount}
                    {attentionSummary.alertParticipants > 0
                      ? ` (${attentionSummary.alertParticipants} ppl)`
                      : ''}
                  </strong>
                </div>
              </div>
              <ArrowUpRight size={16} style={{ color: 'var(--foreground-muted)' }} />
            </Link>

            <Link
              href="/chat"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: 'var(--space-3) var(--space-4)',
                borderRadius: '12px',
                background: 'var(--surface-muted)',
                color: 'inherit',
                textDecoration: 'none',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <MessageSquare
                  size={18}
                  style={{
                    color:
                      attentionSummary.unreadMessages > 0
                        ? 'var(--accent-sage-deep)'
                        : 'var(--foreground-muted)',
                  }}
                />
                <div>
                  <div style={{ fontSize: 'var(--text-sm)', color: 'var(--foreground-muted)' }}>
                    Unread Messages
                  </div>
                  <strong style={{ fontSize: 'var(--text-base)' }} className="tabular-nums">
                    {attentionSummary.unreadMessages}
                  </strong>
                </div>
              </div>
              <ArrowUpRight size={16} style={{ color: 'var(--foreground-muted)' }} />
            </Link>

            <Link
              href="/participants?filter=inactive_48h"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: 'var(--space-3) var(--space-4)',
                borderRadius: '12px',
                background: 'var(--surface-muted)',
                color: 'inherit',
                textDecoration: 'none',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <Clock
                  size={18}
                  style={{
                    color:
                      attentionSummary.inactive48h > 0
                        ? 'var(--warning)'
                        : 'var(--foreground-muted)',
                  }}
                />
                <div>
                  <div style={{ fontSize: 'var(--text-sm)', color: 'var(--foreground-muted)' }}>
                    Inactive 48h+
                  </div>
                  <strong style={{ fontSize: 'var(--text-base)' }} className="tabular-nums">
                    {attentionSummary.inactive48h}
                  </strong>
                </div>
              </div>
              <ArrowUpRight size={16} style={{ color: 'var(--foreground-muted)' }} />
            </Link>
          </div>
        </section>
      )}

      {/* Top Row: 3-Column Signature CoreFlow Bento Grid */}
      <div className={styles.topBentoGrid}>
        {/* 1. Hero Organic Sage Mesh Spline Card */}
        <section className={styles.heroSageCard} aria-label="Response Trajectory">
          <div className={styles.heroHeader}>
            <div>
              <h2 className={styles.heroTitle}>
                <span className="tabular-nums">{responses.length}</span> Responses Logged
              </h2>
              <p className={styles.heroSubtitle}>6-day ecological momentary trajectory</p>
            </div>

            {/* Floating Enrolled Pill Badge (matching reference top-right white badge) */}
            <Link href="/participants" className={styles.floatingCohortCard}>
              <div className={styles.avatarRow}>
                {participants.slice(0, 3).map((p, idx) => (
                  <span
                    key={p.id}
                    className={styles.miniAvatar}
                    style={{
                      marginLeft: idx === 0 ? 0 : '-8px',
                      background: idx % 2 === 0 ? 'var(--primitive-sage-550)' : 'var(--primitive-sage-700)',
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
                <span className="tabular-nums">{participants.length}</span> enrolled
              </div>
            </Link>
          </div>

          <div className={styles.splineContainer}>
            <svg viewBox={`0 0 ${chartW} ${chartH}`} className={styles.splineSvg} role="img" aria-label="6-day response trend chart">
              {/* Y-axis subtle ticks */}
              {[maxVal, maxVal / 2, 0].map((tick, idx) => {
                const y = 28 + (idx * (chartH - 56)) / 2;
                return (
                  <text key={idx} x="6" y={y + 4} className={styles.axisLabel}>
                    {tick}
                  </text>
                );
              })}

              {/* Vertical dashed peak guide */}
              {peakPoint && (
                <>
                  <line
                    x1={peakPoint.x}
                    y1={peakPoint.y}
                    x2={peakPoint.x}
                    y2={chartH - 22}
                    stroke="rgba(255,255,255,0.65)"
                    strokeWidth="1.5"
                    strokeDasharray="3 4"
                  />
                  <circle cx={peakPoint.x} cy={peakPoint.y} r="5" fill="var(--primitive-white)" />
                </>
              )}

              {/* Smooth spline curve */}
              <path
                d={splinePath}
                fill="none"
                stroke="rgba(255, 255, 255, 0.92)"
                strokeWidth="2.75"
                strokeLinecap="round"
              />

              {/* X-axis day labels */}
              {chartPoints.map((pt, idx) => (
                <text key={idx} x={pt.x} y={chartH - 4} textAnchor="middle" className={styles.axisLabel}>
                  {pt.label}
                </text>
              ))}
            </svg>
          </div>
        </section>

        {/* 2. Clear Schedule Adherence Gauge & Breakdown Meter */}
        <section className={`bento-card ${styles.adherenceCard}`} aria-label="Protocol Adherence">
          <div className={styles.cardTopMeta}>
            <h2 className={styles.cardHeading}>Schedule Adherence</h2>
            <span className={styles.subtleMeta}>
              <span className="tabular-nums">{adherenceStats.completed}/{adherenceStats.total}</span> answered
            </span>
          </div>

          <div className={styles.gaugeWrap}>
            <svg viewBox="0 0 140 140" className={styles.gaugeSvg} role="img" aria-label={`Schedule adherence: ${adherenceStats.rate}%`}>
              <circle
                cx="70"
                cy="70"
                r="54"
                fill="none"
                stroke="var(--surface-border)"
                strokeWidth="12"
              />
              <circle
                cx="70"
                cy="70"
                r="54"
                fill="none"
                stroke="var(--primitive-sage-600)"
                strokeWidth="12"
                strokeLinecap="round"
                strokeDasharray={2 * Math.PI * 54}
                strokeDashoffset={2 * Math.PI * 54 * (1 - adherenceStats.rate / 100)}
                transform="rotate(-90 70 70)"
              />
            </svg>
            <div className={styles.gaugeCenter}>
              <span className={`${styles.gaugePct} tabular-nums`}>{adherenceStats.rate}%</span>
              <span className={styles.gaugeLabel}>completed</span>
            </div>
          </div>

          {/* Proportional 3-state bar + exact counts */}
          <div className={styles.meterFooter}>
            <div className={styles.segmentedBar} aria-hidden="true">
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
                  <span className={styles.meterDot} style={{ background: 'var(--primitive-sage-600)' }} />
                  Done
                </span>
                <strong className="tabular-nums">{adherenceStats.completed}</strong>
              </div>
              <div className={styles.meterStat}>
                <span className={styles.meterStatLabel}>
                  <span className={styles.meterDot} style={{ background: 'var(--primitive-sage-200)' }} />
                  Pending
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
                {unreadMessages > 0 ? 'Needs reply' : 'All clear'}
              </span>
            </div>

            <p className={styles.messagingSub}>
              {unreadMessages > 0
                ? `${unreadMessages} unread anonymous participant ${unreadMessages === 1 ? 'message' : 'messages'} waiting.`
                : 'Direct anonymous 1-to-1 support channel with your cohort.'}
            </p>

            <div className={styles.kpiBottomRow}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 'var(--space-2)' }}>
                <div className={`${styles.kpiNumber} tabular-nums`}>{unreadMessages}</div>
                <span className={styles.subtleMeta}>unread</span>
              </div>
              <Link href="/chat" className="btn btn-primary">
                Open Inbox
              </Link>
            </div>
          </section>

          <section className={`bento-card ${styles.compactKpiCard}`}>
            <div className={styles.cardTopMeta}>
              <h2 className={styles.cardHeading}>Schedules in Queue</h2>
              <span className={styles.subtleMeta}>{adherenceStats.pending} awaiting answer</span>
            </div>
            <div className={styles.kpiBottomRow}>
              <div className={`${styles.kpiNumber} tabular-nums`}>{schedules.length}</div>
              <Link href="/schedules" className="btn">
                See more
              </Link>
            </div>
          </section>
        </div>
      </div>

      {/* Bottom Row: Summary Strips + Warm Terracotta Clinical Readiness Card */}
      <div className={styles.bottomBentoGrid}>
        <div className={styles.summaryColumn}>
          <Link href="/participants" className={`bento-card ${styles.stripCard}`}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
              <Users size={19} style={{ color: 'var(--accent-sage-deep)' }} />
              <div>
                <div className={styles.stripTitle}>Enrolled Participants</div>
                <div className={styles.subtleMeta}>
                  Join code: <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 600 }}>{activeStudy?.clinic_code}</span>
                </div>
              </div>
            </div>
            <span className="count-circle">{participants.length}</span>
          </Link>

          <div className={`bento-card ${styles.readinessChecklistCard}`}>
            <div className={styles.cardTopMeta} style={{ marginBottom: 'var(--space-3)' }}>
              <h3 style={{ margin: 0, fontSize: 'var(--text-base)' }}>Study Setup Checklist</h3>
              <span className="code-chip">{readyCount}/4 done</span>
            </div>
            <div className={styles.checklistGrid}>
              {readiness.map((item) => (
                <Link key={item.label} href={item.href} className={styles.checkItem}>
                  {item.done ? (
                    <CheckCircle2 size={16} style={{ color: 'var(--accent-sage-deep)', flexShrink: 0 }} />
                  ) : (
                    <Circle size={16} style={{ color: 'var(--foreground-subtle)', flexShrink: 0 }} />
                  )}
                  <span>{item.label}</span>
                  <ArrowUpRight size={14} style={{ marginLeft: 'auto', opacity: 0.45 }} />
                </Link>
              ))}
            </div>
          </div>
        </div>

        <div className={styles.summaryColumn}>
          <Link href="/surveys" className={`bento-card ${styles.stripCard}`}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
              <CheckCircle2 size={19} style={{ color: 'var(--accent-sage-deep)' }} />
              <div>
                <div className={styles.stripTitle}>Active Surveys</div>
                <div className={styles.subtleMeta}>
                  {totalQuestions} configured {totalQuestions === 1 ? 'item' : 'items'} across study
                </div>
              </div>
            </div>
            <span className="count-circle">{surveys.length}</span>
          </Link>

          <div className={`bento-card ${styles.quickActionsCard}`}>
            <div className={styles.cardTopMeta} style={{ marginBottom: 'var(--space-3)' }}>
              <h3 style={{ margin: 0, fontSize: 'var(--text-base)' }}>Quick Actions</h3>
              <button
                type="button"
                onClick={() => setEditingQuickActions((v) => !v)}
                className="btn"
                style={{ padding: 'var(--space-1) var(--space-3)', fontSize: 'var(--text-xs)' }}
                aria-expanded={editingQuickActions}
              >
                <Pencil size={12} />
                <span>{editingQuickActions ? 'Done' : 'Edit'}</span>
              </button>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
              <Link href="/surveys/create" className="btn">
                <Plus size={15} /> New Survey
              </Link>
              <Link href="/participants" className="btn">
                <Plus size={15} /> Invite / QR Kit
              </Link>
              <button
                type="button"
                onClick={launchTestParticipant}
                disabled={launchingTest}
                className="btn"
              >
                <Smartphone size={15} /> Test App
              </button>
              {activeStudy && (
                <Link href={`/protocols/${activeStudy.id}`} className="btn">
                  Schedule Rules ({protocolCount})
                </Link>
              )}

              {customLinks.map((link) => {
                const isExternal = /^https?:\/\//i.test(link.url);
                return (
                  <span
                    key={link.id}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)' }}
                  >
                    {isExternal ? (
                      <a
                        href={link.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn"
                      >
                        <ExternalLink size={13} />
                        <span>{link.label}</span>
                      </a>
                    ) : (
                      <Link href={link.url} className="btn">
                        <ArrowUpRight size={14} />
                        <span>{link.label}</span>
                      </Link>
                    )}
                    {editingQuickActions && (
                      <button
                        type="button"
                        onClick={() => handleRemoveCustomLink(link.id)}
                        aria-label={`Remove ${link.label}`}
                        title={`Remove ${link.label}`}
                        style={{
                          width: 24,
                          height: 24,
                          borderRadius: 'var(--radius-full)',
                          border: '1px solid var(--surface-border)',
                          background: 'var(--danger-bg)',
                          color: 'var(--danger)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                        }}
                      >
                        <X size={12} />
                      </button>
                    )}
                  </span>
                );
              })}
            </div>

            {editingQuickActions && (
              <form
                onSubmit={handleAddCustomLink}
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 'var(--space-2)',
                  marginTop: 'var(--space-3)',
                  paddingTop: 'var(--space-3)',
                  borderTop: '1px solid var(--surface-border)',
                }}
              >
                <input
                  type="text"
                  placeholder="Label (e.g. REDCap)"
                  value={newLinkLabel}
                  onChange={(e) => setNewLinkLabel(e.target.value)}
                  className="ema-input"
                  style={{ flex: '1 1 120px', padding: 'var(--space-2) var(--space-3)', fontSize: 'var(--text-sm)' }}
                  required
                />
                <input
                  type="text"
                  placeholder="URL (https://... or /export)"
                  value={newLinkUrl}
                  onChange={(e) => setNewLinkUrl(e.target.value)}
                  className="ema-input"
                  style={{ flex: '1.4 1 160px', padding: 'var(--space-2) var(--space-3)', fontSize: 'var(--text-sm)' }}
                  required
                />
                <button
                  type="submit"
                  className="btn btn-primary"
                  style={{ padding: 'var(--space-2) var(--space-3)', fontSize: 'var(--text-sm)' }}
                >
                  <Plus size={14} /> Add
                </button>
              </form>
            )}
          </div>
        </div>

        {/* Warm Terracotta Spotlight Card (adapted from reference bottom-right Special Offer card) */}
        <section className={`bento-card ${styles.spotlightExportCard}`} aria-label="Research Dataset Export">
          <div>
            <h2 className={styles.spotlightTitle}>Dataset & Codebook</h2>
            <p className={styles.spotlightBody}>
              Download anonymous CSV answers paired with a codebook explaining every column ready for R, SPSS, Python, or Excel.
            </p>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 'var(--space-5)' }}>
            <span className="tabular-nums" style={{ fontSize: 'var(--text-sm)', color: 'var(--foreground-muted)' }}>
              {responses.length} {responses.length === 1 ? 'row' : 'rows'}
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
    </div>
  );
}
