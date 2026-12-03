'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  UserPlus,
  RefreshCw,
  Trash2,
  RotateCcw,
  Copy,
  Search,
  QrCode as QrIcon,
  MessageSquare,
  AlertTriangle,
  Printer,
  ExternalLink,
  MoreHorizontal,
  Archive,
} from 'lucide-react';
import { supabase } from '@/utils/supabase';
import { formatDate, formatDateTime, formatShortDateTime } from '@/utils/format';
import { useStudy } from '@/components/StudyContext/StudyContext';
import { Modal, useFeedback } from '@/components/UI/FeedbackProvider';
import { InfoGuide } from '@/components/UI/InfoGuide';
import { QrCode } from '@/components/UI/QrCode';
import { logAudit } from '@/utils/audit';
import { buildMagicJoinUrl } from '@/utils/participantApp';
import type { ParticipantRow, ScheduleRow, ResponseRow } from '@/types/ema';
import styles from './page.module.css';

interface SafetyAlertRow {
  id: string;
  participant_id: string;
  question_id?: string | null;
  threshold_label?: string | null;
  trigger_value?: string | number | null;
  answer_value?: unknown;
  status: string;
  created_at: string;
}

interface AdherenceInfo {
  completed: number;
  due: number;
  missed: number;
  rate: number | null;
  lastResponseAt: string | null;
  inactive48h: boolean;
  atRisk: boolean;
}

export default function ParticipantsPage() {
  // Fade the right edge of the table while more columns are scrolled out of view.
  const tableScrollRef = useRef<HTMLDivElement>(null);
  const [moreToRight, setMoreToRight] = useState(false);
  const updateScrollHint = useCallback(() => {
    const el = tableScrollRef.current;
    if (!el) return;
    setMoreToRight(el.scrollWidth - el.scrollLeft - el.clientWidth > 4);
  }, []);
  const { activeStudy } = useStudy();
  const { toast, confirm } = useFeedback();
  const [participants, setParticipants] = useState<ParticipantRow[]>([]);

  // Row menus (<details data-row-menu>): close on outside click, on picking an item, and on
  // Escape (which also hands focus back to the button that opened the menu).
  useEffect(() => {
    const openMenus = () => document.querySelectorAll<HTMLDetailsElement>('details[data-row-menu][open]');
    const onClick = (e: MouseEvent) => {
      const target = e.target as Element | null;
      const pickedItem = Boolean(target?.closest?.('[role="menuitem"]'));
      openMenus().forEach((d) => {
        if (pickedItem ? d.contains(target) : !d.contains(target)) d.open = false;
      });
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      openMenus().forEach((d) => {
        d.open = false;
        d.querySelector('summary')?.focus();
      });
    };
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  useEffect(() => {
    updateScrollHint();
    window.addEventListener('resize', updateScrollHint);
    return () => window.removeEventListener('resize', updateScrollHint);
  }, [updateScrollHint, participants.length]);
  const [schedules, setSchedules] = useState<ScheduleRow[]>([]);
  const [responses, setResponses] = useState<ResponseRow[]>([]);
  const [safetyAlerts, setSafetyAlerts] = useState<SafetyAlertRow[]>([]);
  const [referenceNow, setReferenceNow] = useState<number>(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'study' | 'test' | 'at_risk' | 'inactive_48h'>(() => {
    if (typeof window !== 'undefined') {
      const f = new URLSearchParams(window.location.search).get('filter');
      if (f === 'study' || f === 'test' || f === 'at_risk' || f === 'inactive_48h') return f;
    }
    return 'all';
  });
  const [qrModalOpen, setQrModalOpen] = useState(false);

  const fetchParticipants = useCallback(async () => {
    if (!activeStudy) return;
    setLoading(true);
    const [pRes, sRes, aRes] = await Promise.all([
      supabase
        .from('participants')
        .select('*')
        .eq('study_id', activeStudy.id)
        .order('created_at', { ascending: false }),
      supabase.from('surveys').select('id').eq('study_id', activeStudy.id),
      supabase
        .from('safety_alerts')
        .select('*')
        .eq('study_id', activeStudy.id)
        .eq('status', 'open')
        .order('created_at', { ascending: false }),
    ]);

    if (pRes.error) console.error('Error fetching participants:', pRes.error);
    const pList = (pRes.data || []) as ParticipantRow[];
    setParticipants(pList);
    setSafetyAlerts((aRes.data || []) as SafetyAlertRow[]);

    const surveyIds = ((sRes.data || []) as { id: string }[]).map((s) => s.id);
    if (surveyIds.length > 0 && pList.length > 0) {
      const [schRes, respRes] = await Promise.all([
        supabase
          .from('schedules')
          .select('id, participant_id, survey_id, status, trigger_time, expires_at')
          .in('survey_id', surveyIds),
        supabase
          .from('responses')
          .select('id, participant_id, created_at')
          .in('survey_id', surveyIds),
      ]);
      setSchedules((schRes.data || []) as ScheduleRow[]);
      setResponses((respRes.data || []) as ResponseRow[]);
    } else {
      setSchedules([]);
      setResponses([]);
    }

    setReferenceNow(Date.now());
    setLoading(false);
  }, [activeStudy]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!activeStudy) {
        setLoading(false);
        return;
      }
      await fetchParticipants();
    }
    if (!cancelled) void load();
    return () => {
      cancelled = true;
    };
  }, [activeStudy, fetchParticipants]);

  const adherenceByParticipant = useMemo(() => {
    const map = new Map<string, AdherenceInfo>();
    const schedByP = new Map<string, ScheduleRow[]>();
    for (const s of schedules) {
      const arr = schedByP.get(s.participant_id);
      if (arr) arr.push(s);
      else schedByP.set(s.participant_id, [s]);
    }
    const latestRespByP = new Map<string, string>();
    for (const r of responses) {
      const prev = latestRespByP.get(r.participant_id);
      if (!prev || new Date(r.created_at).getTime() > new Date(prev).getTime()) {
        latestRespByP.set(r.participant_id, r.created_at);
      }
    }

    for (const p of participants) {
      const pSched = schedByP.get(p.id) || [];
      let completed = 0;
      let missed = 0;
      let due = 0;

      for (const s of pSched) {
        if (s.status === 'cancelled') continue;
        const isDue =
          s.status === 'completed' ||
          s.status === 'missed' ||
          new Date(s.trigger_time).getTime() <= referenceNow;
        if (!isDue) continue;
        due++;
        if (s.status === 'completed') completed++;
        else if (
          s.status === 'missed' ||
          (s.expires_at && new Date(s.expires_at).getTime() < referenceNow)
        ) {
          missed++;
        }
      }

      const rate = due > 0 ? Math.round((completed / due) * 100) : null;
      const lastResponseAt = latestRespByP.get(p.id) || null;
      const hoursSinceLast = lastResponseAt
        ? (referenceNow - new Date(lastResponseAt).getTime()) / 3600_000
        : (referenceNow - new Date(p.created_at).getTime()) / 3600_000;
      const inactive48h =
        !p.is_test &&
        p.status !== 'completed' &&
        p.status !== 'archived' &&
        hoursSinceLast >= 48;
      const atRisk =
        !p.is_test && (missed >= 2 || inactive48h || (due >= 2 && rate !== null && rate < 50));

      map.set(p.id, { completed, due, missed, rate, lastResponseAt, inactive48h, atRisk });
    }
    return map;
  }, [participants, schedules, responses, referenceNow]);

  const [reminderText, setReminderText] = useState(
    'Hi! Just a friendly check-in: you have a few open surveys waiting. It only takes a minute whenever you have time. Thank you for taking part!'
  );
  const [sendingReminder, setSendingReminder] = useState(false);

  const sendReminders = async () => {
    const targets = participants.filter((p) => adherenceByParticipant.get(p.id)?.atRisk);
    if (targets.length === 0 || !reminderText.trim()) return;
    const ok = await confirm({
      title: `Send reminder to ${targets.length} participant${targets.length === 1 ? '' : 's'}?`,
      description: 'The message appears in their in-app Messages tab. Participants stay anonymous to you.',
      confirmLabel: 'Send reminder',
    });
    if (!ok) return;
    setSendingReminder(true);
    const { error } = await supabase.from('chat_messages').insert(
      targets.map((p) => ({ participant_id: p.id, sender_type: 'researcher', text: reminderText.trim() }))
    );
    setSendingReminder(false);
    if (error) {
      toast(`Could not send reminders: ${error.message}`, 'error');
      return;
    }
    void logAudit(activeStudy?.id, 'Reminder sent', `${targets.length} participant(s) flagged as needing check-in`);
    toast(`Reminder sent to ${targets.length} participant${targets.length === 1 ? '' : 's'}.`, 'success');
  };

  const atRiskCount = useMemo(
    () => Array.from(adherenceByParticipant.values()).filter((a) => a.atRisk).length,
    [adherenceByParticipant]
  );

  const inactive48hCount = useMemo(
    () => Array.from(adherenceByParticipant.values()).filter((a) => a.inactive48h).length,
    [adherenceByParticipant]
  );

  const filteredParticipants = useMemo(() => {
    return participants.filter((p) => {
      if (filterMode === 'test' && !p.is_test) return false;
      if (filterMode === 'study' && p.is_test) return false;
      if (filterMode === 'at_risk' && !adherenceByParticipant.get(p.id)?.atRisk) return false;
      if (filterMode === 'inactive_48h' && !adherenceByParticipant.get(p.id)?.inactive48h) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        return (
          String(p.access_code || '').toLowerCase().includes(q) ||
          String(p.id || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [participants, filterMode, searchQuery, adherenceByParticipant]);

  const generateAccessCode = async () => {
    if (!activeStudy) return toast('Select an active study first.', 'error');
    setGenerating(true);
    const code = Math.random().toString(36).substring(2, 8).toUpperCase();
    const { error } = await supabase
      .from('participants')
      .insert([{ access_code: code, study_id: activeStudy.id }]);
    if (error) {
      toast('Failed to generate access code.', 'error');
    } else {
      toast(`Generated participant access code ${code}`, 'success');
      await fetchParticipants();
    }
    setGenerating(false);
  };

  const copyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast(`Copied ${label} to clipboard`, 'success');
    } catch {
      toast(`${label}: ${value}`, 'info');
    }
  };

  const toggleSelection = (id: string) => {
    const newSelection = new Set(selectedIds);
    if (newSelection.has(id)) newSelection.delete(id);
    else newSelection.add(id);
    setSelectedIds(newSelection);
  };

  const toggleAll = () => {
    if (selectedIds.size === filteredParticipants.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredParticipants.map((p) => p.id)));
    }
  };

  const deleteSelected = async () => {
    if (selectedIds.size === 0) return;
    const ok = await confirm({
      title: `Remove ${selectedIds.size} participant(s)?`,
      description:
        'Only test participants and participants without recorded answers can be deleted; active study participants with data are automatically preserved.',
      confirmLabel: 'Delete Selected',
      danger: true,
    });
    if (!ok) return;

    const { data, error } = await supabase
      .from('participants')
      .delete()
      .in('id', Array.from(selectedIds))
      .select('id');

    if (error) {
      toast('Error deleting participants.', 'error');
    } else {
      const kept = selectedIds.size - (data?.length ?? 0);
      if (kept > 0) {
        toast(
          `${data?.length ?? 0} deleted; ${kept} preserved because they have study answers.`,
          'info'
        );
      } else {
        toast(`Removed ${data?.length ?? 0} participant(s).`, 'success');
      }
      setSelectedIds(new Set());
      fetchParticipants();
    }
  };

  const toggleTestStatus = async (id: string, currentStatus: boolean) => {
    const { error } = await supabase
      .from('participants')
      .update({ is_test: !currentStatus })
      .eq('id', id);
    if (error) {
      toast('Error updating test participant flag.', 'error');
    } else {
      fetchParticipants();
    }
  };

  const resetEvents = async (id: string) => {
    const ok = await confirm({
      title: 'Reset event-triggered surveys?',
      description:
        'Attempts to reset event-triggered survey completions for this participant (subject to database data-retention policies).',
      confirmLabel: 'Reset Events',
    });
    if (!ok) return;

    if (!activeStudy) return;
    const { data: eventSurveys } = await supabase
      .from('surveys')
      .select('id')
      .eq('trigger_type', 'event')
      .eq('study_id', activeStudy.id);
    if (!eventSurveys || eventSurveys.length === 0) {
      toast('No event-triggered surveys exist in this study.', 'info');
      return;
    }

    const eventIds = eventSurveys.map((s) => s.id);
    const { data, error } = await supabase
      .from('responses')
      .delete()
      .eq('participant_id', id)
      .in('survey_id', eventIds)
      .select('id');

    if (error) {
      toast('Error resetting event surveys.', 'error');
    } else if (!data || data.length === 0) {
      toast('Protected: logged study answers cannot be deleted from the dashboard.', 'info');
    } else {
      toast('Event surveys reset for participant.', 'success');
    }
  };

  // GDPR erasure on request: the participant's row, answers, schedules and
  // chat. Only the study's owners; the database checks the typed code.
  const eraseParticipant = async (p: { id: string; access_code: string }) => {
    const typed = window.prompt(
      `Erase ALL data of participant ${p.access_code}: answers, schedules and messages. This cannot be undone.\n\nType the participant code to confirm:`
    );
    if (typed === null) return;
    const reason = window.prompt('Reason, for the erasure log (optional, do not include personal details):') ?? '';
    const { data, error } = await supabase.rpc('erase_participant', {
      p_participant_id: p.id,
      p_access_code: typed,
      p_reason: reason,
    });
    if (error) {
      toast(error.message, 'error');
    } else {
      toast(`Erased: the participant and ${data} answers.`, 'success');
      fetchParticipants();
    }
  };

  const studyJoinUrl = activeStudy?.clinic_code ? buildMagicJoinUrl(activeStudy.clinic_code) : '';

  const printFlyer = () => {
    window.print();
  };

  return (
    <div className="fade-in">
      <header className={styles.header} style={{ flexWrap: 'wrap', gap: 'var(--space-4)' }}>
        <div>
          <h1 className={styles.title}>Participants &amp; Recruitment</h1>
          <p style={{ margin: 'var(--space-1) 0 0', color: 'var(--foreground-muted)', fontSize: 'var(--text-md)' }}>
            Anonymous participant roster, live adherence monitoring, and QR/Link recruitment kit.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
          {selectedIds.size > 0 && (
            <button type="button" className="btn btn-danger" onClick={deleteSelected}>
              <Trash2 size={16} />
              <span>Delete Selected ({selectedIds.size})</span>
            </button>
          )}
          {activeStudy?.clinic_code && (
            <button type="button" className="btn" onClick={() => setQrModalOpen(true)}>
              <QrIcon size={16} />
              <span>Invite &amp; QR Poster</span>
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary"
            onClick={generateAccessCode}
            disabled={generating}
          >
            {generating ? <RefreshCw size={16} className="spin" /> : <UserPlus size={16} />}
            <span>Generate Access Code</span>
          </button>
        </div>
      </header>

      <InfoGuide
        storageKey="participants"
        title="How anonymous recruitment & Dropout Watch work"
        summary="Participants never enter their name, email, or phone number — making GDPR and university IRB/ethics approval straightforward."
        examples={[
          {
            label: 'Study Join Code vs. Personal ID',
            text: `Share the Study Join Code (${activeStudy?.clinic_code || 'STUDY-2027'}) via QR flyer or link. Each person who joins automatically receives their own unique anonymous Participant ID (e.g. DEMO-1001).`,
          },
          {
            label: 'Adherence & Dropout Watch',
            text: 'Each row shows how many due prompts a participant has completed. If someone misses 2+ prompts or drops below 50%, a "Needs Check-in" badge appears so you can send a friendly anonymous message.',
          },
          {
            label: 'Test Accounts',
            text: 'Tick the "Test" box on your own phone account so your trial answers are automatically excluded when you export real research data.',
          },
        ]}
      />

      {/* Search & Filter Toolbar */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 'var(--space-3)',
          flexWrap: 'wrap',
          marginBottom: 'var(--space-4)',
        }}
      >
        <div style={{ position: 'relative', flex: '1 1 260px', maxWidth: '360px' }}>
          <Search
            size={16}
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
            placeholder="Search by participant ID..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="ema-input"
            style={{ paddingLeft: 'var(--space-10)', borderRadius: 'var(--radius-full)', background: 'var(--surface)' }}
          />
        </div>

        <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'study', label: 'Study Only' },
              { id: 'at_risk', label: `Needs Check-in (${atRiskCount})` },
              { id: 'inactive_48h', label: `Inactive 48h (${inactive48hCount})` },
              { id: 'test', label: 'Test Accounts' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterMode(tab.id)}
              className={`btn ${filterMode === tab.id ? 'btn-primary' : ''}`}
              style={{ padding: 'var(--space-2) var(--space-4)', fontSize: 'var(--text-sm)' }}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {safetyAlerts.length > 0 && (() => {
        const grouped = Array.from(
          safetyAlerts.reduce((acc, alert) => {
            const list = acc.get(alert.participant_id) || [];
            list.push(alert);
            acc.set(alert.participant_id, list);
            return acc;
          }, new Map<string, SafetyAlertRow[]>())
        );
        return (
          <section
            className="bento-card"
            style={{
              padding: 'var(--space-4) var(--space-5)',
              marginBottom: 'var(--space-4)',
              border: '2px solid var(--danger)',
              background: 'var(--danger-bg)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--space-2)', marginBottom: 'var(--space-2)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', fontWeight: 700, color: 'var(--danger)' }}>
                <AlertTriangle size={18} />
                <span>
                  Open Clinical Safety Alerts ({safetyAlerts.length} across {grouped.length} participant{grouped.length === 1 ? '' : 's'})
                </span>
              </div>
            </div>
            <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
              {grouped.map(([participantId, alerts]) => {
                const latest = alerts[0];
                const p = participants.find((x) => x.id === participantId);
                return (
                  <div
                    key={participantId}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 'var(--space-3)',
                      flexWrap: 'wrap',
                      background: 'var(--primitive-white)',
                      padding: 'var(--space-3) var(--space-4)',
                      borderRadius: '10px',
                    }}
                  >
                    <div style={{ fontSize: 'var(--text-sm)' }}>
                      <strong>{p?.access_code || participantId}</strong>
                      {alerts.length > 1 && (
                        <span
                          style={{
                            marginLeft: 'var(--space-2)',
                            padding: '0.1rem var(--space-2)',
                            borderRadius: 'var(--radius-full)',
                            background: 'var(--danger-bg)',
                            color: 'var(--danger)',
                            fontWeight: 700,
                            fontSize: 'var(--text-xs)',
                          }}
                        >
                          ×{alerts.length}
                        </span>
                      )}{' '}
                      triggered <code>{latest.threshold_label || 'risk'}</code> (latest value{' '}
                      <strong>{latest.trigger_value}</strong>){' '}
                      <span style={{ color: 'var(--foreground-muted)' }}>
                        · {formatDateTime(latest.created_at)}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ padding: 'var(--space-1) var(--space-3)', fontSize: 'var(--text-sm)' }}
                      onClick={async () => {
                        const { data: userData } = await supabase.auth.getUser();
                        const ids = alerts.map((a) => a.id);
                        const { data: updated, error: ackErr } = await supabase
                          .from('safety_alerts')
                          .update({
                            status: 'acknowledged',
                            acknowledged_by: userData?.user?.email || 'clinical_monitor',
                            acknowledged_at: new Date().toISOString(),
                          })
                          .in('id', ids)
                          .select('id');
                        if (ackErr || !updated || updated.length === 0) {
                          toast(
                            ackErr?.message || 'Permission denied: only clinical monitors or study owners can acknowledge safety alerts.',
                            'error'
                          );
                          return;
                        }
                        await logAudit(
                          activeStudy?.id,
                          'safety_alert.acknowledged',
                          `Participant ${p?.access_code || participantId} (${updated.length} alert${updated.length === 1 ? '' : 's'}, latest value ${latest.trigger_value})`
                        );
                        toast(
                          updated.length > 1
                            ? `Acknowledged all ${updated.length} alerts for ${p?.access_code || participantId}.`
                            : 'Safety alert acknowledged and logged.',
                          'success'
                        );
                        fetchParticipants();
                      }}
                    >
                      {alerts.length > 1 ? `Acknowledge All (${alerts.length})` : 'Acknowledge'}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })()}

      {filterMode === 'at_risk' && atRiskCount > 0 && (
        <div className="bento-card" style={{ padding: 'var(--space-4) var(--space-5)', marginBottom: 'var(--space-4)' }}>
          <label style={{ display: 'block', fontWeight: 600, fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }} htmlFor="reminder-text">
            Reminder message to {atRiskCount} participant{atRiskCount === 1 ? '' : 's'}
          </label>
          <textarea
            id="reminder-text"
            className="ema-input"
            rows={3}
            value={reminderText}
            onChange={(e) => setReminderText(e.target.value)}
            style={{ resize: 'vertical' }}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 'var(--space-2)' }}>
            <button type="button" className="btn btn-primary" onClick={sendReminders} disabled={sendingReminder || !reminderText.trim()}>
              {sendingReminder ? 'Sending...' : 'Send reminder'}
            </button>
          </div>
        </div>
      )}

      <div
        ref={tableScrollRef}
        onScroll={updateScrollHint}
        className={`${styles.tableContainer} bento-card ${moreToRight ? styles.moreToRight : ''}`}
      >
        <table className={styles.table}>
          <thead>
            <tr>
              <th style={{ width: '40px' }}>
                <input
                  type="checkbox"
                  checked={
                    filteredParticipants.length > 0 && selectedIds.size === filteredParticipants.length
                  }
                  onChange={toggleAll}
                  style={{ cursor: 'pointer' }}
                />
              </th>
              <th>Participant ID</th>
              <th>Adherence</th>
              <th>Last Activity</th>
              <th>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                  Status
                  {atRiskCount > 0 && (
                    <span
                      title={`${atRiskCount} participant${atRiskCount === 1 ? '' : 's'} need check-in`}
                      aria-label={`${atRiskCount} participant${atRiskCount === 1 ? '' : 's'} need check-in`}
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: 'var(--radius-full)',
                        background: 'var(--danger)',
                        display: 'inline-block',
                        flexShrink: 0,
                        boxShadow: '0 0 0 2px var(--danger-bg)',
                      }}
                    />
                  )}
                </span>
              </th>
              <th>Test Flag</th>
              <th>Enrolled</th>
              <th style={{ textAlign: 'right' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={8} style={{ textAlign: 'center', color: 'var(--foreground-muted)' }}>
                  Loading cohort...
                </td>
              </tr>
            ) : filteredParticipants.length === 0 ? (
              <tr>
                <td colSpan={8} style={{ textAlign: 'center', color: 'var(--foreground-muted)' }}>
                  No matching participants found.
                </td>
              </tr>
            ) : (
              filteredParticipants.map((p) => {
                const stats = adherenceByParticipant.get(p.id);
                const pct = stats?.rate ?? null;
                return (
                  <tr key={p.id}>
                    <td>
                      <input
                        type="checkbox"
                        checked={selectedIds.has(p.id)}
                        onChange={() => toggleSelection(p.id)}
                        style={{ cursor: 'pointer' }}
                      />
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          onClick={() => copyText(p.access_code, p.access_code)}
                          className="code-chip"
                          style={{ border: 'none', cursor: 'pointer' }}
                          title="Click to copy participant ID"
                        >
                          <span>{p.access_code}</span>
                          <Copy size={12} />
                        </button>
                        <span className="locale-pill">{String(p.language || 'en').toUpperCase()}</span>
                        {p.status === 'withdrawn' && (
                          <span
                            title={(p as ParticipantRow & { withdrawal_reason?: string | null }).withdrawal_reason || 'Withdrawn'}
                            style={{
                              fontSize: 'var(--text-xs)',
                              fontWeight: 600,
                              padding: '0.12rem var(--space-2)',
                              borderRadius: 'var(--radius-full)',
                              background: 'var(--danger-bg)',
                              color: 'var(--danger)',
                            }}
                          >
                            Withdrawn
                            {(p as ParticipantRow & { withdrawal_reason?: string | null }).withdrawal_reason
                              ? `: ${(p as ParticipantRow & { withdrawal_reason?: string | null }).withdrawal_reason}`
                              : ''}
                          </span>
                        )}
                      </div>
                    </td>
                    <td>
                      {pct === null ? (
                        <span style={{ fontSize: 'var(--text-sm)', color: 'var(--foreground-muted)' }}>
                          No prompts due yet
                        </span>
                      ) : (
                        <div style={{ minWidth: '130px' }}>
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              fontSize: 'var(--text-xs)',
                              marginBottom: 'var(--space-1)',
                            }}
                          >
                            <strong className="tabular-nums">{pct}%</strong>
                            <span style={{ color: 'var(--foreground-muted)' }} className="tabular-nums">
                              {stats?.completed}/{stats?.due} due
                            </span>
                          </div>
                          <div
                            style={{
                              height: 6,
                              borderRadius: 999,
                              background: 'var(--surface-muted)',
                              overflow: 'hidden',
                            }}
                          >
                            <div
                              style={{
                                height: '100%',
                                width: `${pct}%`,
                                background:
                                  pct >= 70
                                    ? 'var(--accent-sage-deep)'
                                    : pct >= 50
                                    ? 'var(--warning)'
                                    : 'var(--danger)',
                                borderRadius: 999,
                              }}
                            />
                          </div>
                        </div>
                      )}
                    </td>
                    <td style={{ fontSize: 'var(--text-sm)', color: 'var(--foreground-muted)' }} className="tabular-nums">
                      {stats?.lastResponseAt
                        ? formatShortDateTime(stats.lastResponseAt)
                        : 'No responses yet'}
                    </td>
                    <td>
                      {stats?.atRisk ? (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 'var(--space-1)',
                            padding: 'var(--space-1) var(--space-2)',
                            borderRadius: 999,
                            fontSize: 'var(--text-xs)',
                            fontWeight: 700,
                            background: 'var(--danger-bg)',
                            color: 'var(--danger)',
                          }}
                        >
                          <AlertTriangle size={12} /> Needs Check-in
                        </span>
                      ) : (
                        <span
                          className={`${styles.badge} ${
                            (p.status || 'active') === 'active' ? styles.badgeActive : styles.badgeInactive
                          }`}
                        >
                          {p.status || 'active'}
                        </span>
                      )}
                    </td>
                    <td>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-2)', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={p.is_test || false}
                          onChange={() => toggleTestStatus(p.id, p.is_test || false)}
                        />
                        {p.is_test && (
                          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--warning)', fontWeight: 600 }}>
                            Test
                          </span>
                        )}
                      </label>
                    </td>
                    <td style={{ fontSize: 'var(--text-sm)', color: 'var(--foreground-muted)' }} className="tabular-nums">
                      {formatDate(p.created_at)}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', gap: 'var(--space-1)', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        <Link
                          href="/chat"
                          className="btn btn-sm"
                          title="Message participant anonymously"
                        >
                          <MessageSquare size={13} /> Message
                        </Link>
                        <details className={styles.rowMenu} data-row-menu>
                          <summary className="btn btn-icon btn-sm" aria-label={`More actions for ${p.access_code}`}>
                            <MoreHorizontal size={14} />
                          </summary>
                          <div className={styles.rowMenuList} role="menu">
                            <button
                              type="button"
                              role="menuitem"
                              onClick={async () => {
                            const nextStatus = p.status === 'archived' ? 'active' : 'archived';
                            await supabase
                              .from('participants')
                              .update({ status: nextStatus })
                              .eq('id', p.id);
                            await logAudit(
                              activeStudy?.id,
                              nextStatus === 'archived' ? 'participant.archived' : 'participant.reactivated',
                              `${p.access_code} (${nextStatus === 'archived' ? 'slot freed' : 'slot active'})`
                            );
                            toast(
                              nextStatus === 'archived'
                                ? `${p.access_code} archived — active slot freed (answers kept).`
                                : `${p.access_code} reactivated.`,
                              'success'
                            );
                            fetchParticipants();
                          }}
                              title={
                                p.status === 'archived'
                                  ? 'Reactivate participant'
                                  : 'Archive participant to free an active license slot (answers kept)'
                              }
                            >
                              <Archive size={14} />
                              {p.status === 'archived' ? 'Restore participant' : 'Archive and free slot'}
                            </button>
                            <button type="button" role="menuitem" onClick={() => resetEvents(p.id)}>
                              <RotateCcw size={14} />
                              Reset event surveys
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => eraseParticipant(p)}
                              title="Erase this participant's data on request (GDPR). Owners only."
                            >
                              <Trash2 size={14} />
                              Erase data (GDPR)
                            </button>
                          </div>
                        </details>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Invite & QR Recruitment Kit Modal */}
      <Modal
        open={qrModalOpen}
        onClose={() => setQrModalOpen(false)}
        title="Participant Invite & QR Flyer"
        subtitle={`Share this QR code or magic link to recruit participants into "${activeStudy?.name || ''}". Generated 100% locally — no third-party tracking.`}
        maxWidth="560px"
      >
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 'var(--space-4)',
            padding: 'var(--space-4) var(--space-2) var(--space-2)',
            textAlign: 'center',
          }}
        >
          <div
            style={{
              padding: 'var(--space-4)',
              borderRadius: 'var(--radius-lg)',
              background: 'var(--primitive-white)',
              border: '1px solid var(--border-subtle)',
              boxShadow: '0 8px 24px rgba(15, 15, 15, 0.06)',
            }}
          >
            <QrCode value={studyJoinUrl} size={200} label={`QR code for ${activeStudy?.name}`} />
          </div>

          <div>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--foreground-muted)', marginBottom: 'var(--space-1)' }}>
              STUDY JOIN CODE
            </div>
            <div
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: 'var(--text-xl)',
                fontWeight: 700,
                letterSpacing: '0.08em',
              }}
            >
              {activeStudy?.clinic_code}
            </div>
          </div>

          <div
            style={{
              width: '100%',
              padding: 'var(--space-3) var(--space-3)',
              borderRadius: 'var(--radius-md)',
              background: 'var(--surface-muted)',
              border: '1px solid var(--border-subtle)',
              fontFamily: 'var(--font-mono)',
              fontSize: 'var(--text-xs)',
              wordBreak: 'break-all',
              color: 'var(--foreground)',
            }}
          >
            {studyJoinUrl}
          </div>

          <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--foreground-muted)', lineHeight: 1.5 }}>
            Scanning this QR code opens the Participant App with the study code pre-filled. Participants review your consent form and get an anonymous ID automatically — no email or password required.
          </p>

          <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', justifyContent: 'center', width: '100%' }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => copyText(studyJoinUrl, 'magic invite link')}
            >
              <Copy size={15} /> Copy Magic Link
            </button>
            <a
              href={studyJoinUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn"
            >
              <ExternalLink size={15} /> Open Join Page
            </a>
            <button type="button" className="btn" onClick={printFlyer}>
              <Printer size={15} /> Print Flyer
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
