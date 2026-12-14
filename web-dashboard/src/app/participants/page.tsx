'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'motion/react';
import {
  UserPlus,
  RefreshCw,
  Trash2,
  Copy,
  Search,
  QrCode as QrIcon,
  MessageSquare,
  AlertTriangle,
  Printer,
  ExternalLink,
  MoreHorizontal,
  Archive,
  PanelRightOpen,
  X,
  FlaskConical,
  Send,
} from 'lucide-react';
import { supabase } from '@/utils/supabase';
import { formatDate, formatDateTime, formatShortDateTime } from '@/utils/format';
import { useStudy } from '@/components/StudyContext/StudyContext';
import { Modal, useFeedback } from '@/components/UI/FeedbackProvider';
import { EraseParticipantModal } from '@/components/Studies/EraseParticipantModal';
import { InfoGuide } from '@/components/UI/InfoGuide';
import { StudyPath, StudyPathView } from '@/components/Scheduling/StudyPath';
import { SendToSelected } from '@/components/Scheduling/SendToSelected';
import { EmptyState } from '@/components/UI/EmptyState';
import { NewAccessCode } from '@/components/Participants/NewAccessCode';
import { SendGuide } from '@/components/Scheduling/SendGuide';
import { isSchedulable } from '@/utils/scheduling';
import { QrCode } from '@/components/UI/QrCode';
import { SegmentedControl } from '@/components/UI/SegmentedControl';
import { MenuRoot, MenuTrigger, MenuContent, MenuItem } from '@/components/UI/ActionMenu';
import { InspectorDrawer } from '@/components/UI/InspectorDrawer';
import { HoldToConfirmButton } from '@/components/UI/HoldToConfirmButton';
import { logAudit } from '@/utils/audit';
import { computeAdherence } from '@/utils/adherence';
import { fetchAll } from '@/utils/fetchAll';
import { buildMagicJoinUrl } from '@/utils/participantApp';
import { getErrorMessage, type ParticipantRow, type ScheduleRow, type ResponseRow } from '@/types/ema';
import styles from './page.module.css';
import { StableLabel } from '@/components/UI/Button';

export default function ParticipantsPage() {
  // Fade the right edge of the table while more columns are scrolled out of view.
  const tableScrollRef = useRef<HTMLDivElement>(null);
  const [moreToRight, setMoreToRight] = useState(false);
  const updateScrollHint = useCallback(() => {
    const el = tableScrollRef.current;
    if (!el) return;
    setMoreToRight(el.scrollWidth - el.scrollLeft - el.clientWidth > 4);
  }, []);
  const { activeStudy, loading: studyLoading } = useStudy();
  const { toast, confirm } = useFeedback();
  const [participants, setParticipants] = useState<ParticipantRow[]>([]);

  useEffect(() => {
    updateScrollHint();
    window.addEventListener('resize', updateScrollHint);
    return () => window.removeEventListener('resize', updateScrollHint);
  }, [updateScrollHint, participants.length]);

  const [schedules, setSchedules] = useState<ScheduleRow[]>([]);
  const [responses, setResponses] = useState<ResponseRow[]>([]);
  const [referenceNow, setReferenceNow] = useState<number>(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  // True when schedules or answers failed to load: nobody is then flagged for
  // a reminder, instead of everyone looking inactive.
  const [adherenceFailed, setAdherenceFailed] = useState(false);
  const latestFetch = useRef(0);
  const [sendOpen, setSendOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'study' | 'test' | 'at_risk' | 'inactive_48h'>(() => {
    if (typeof window !== 'undefined') {
      const f = new URLSearchParams(window.location.search).get('filter');
      if (f === 'study' || f === 'test' || f === 'at_risk' || f === 'inactive_48h') return f;
    }
    return 'all';
  });

  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [erasing, setErasing] = useState<{ id: string; access_code: string } | null>(null);
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const [sentCount, setSentCount] = useState(0);
  const [newCode, setNewCode] = useState<string | null>(null);

  const fetchParticipants = useCallback(async () => {
    if (!activeStudy) return;
    const request = ++latestFetch.current;
    // A slower response for a previously selected study must not overwrite this one.
    const stale = () => request !== latestFetch.current;
    setLoading(true);
    const [pRes, sRes] = await Promise.all([
      supabase
        .from('participants')
        .select('*')
        .eq('study_id', activeStudy.id)
        .order('created_at', { ascending: false }),
      supabase.from('surveys').select('id').eq('study_id', activeStudy.id),
    ]);

    if (stale()) return;
    if (pRes.error) {
      console.error('Error fetching participants:', pRes.error);
      toast(`Could not load participants: ${pRes.error.message}`, 'error');
    }
    const pList = (pRes.data || []) as ParticipantRow[];
    setParticipants(pList);

    const surveyIds = ((sRes.data || []) as { id: string }[]).map((s) => s.id);
    setAdherenceFailed(!!sRes.error);
    if (sRes.error) {
      toast(`Could not load adherence data: ${sRes.error.message}`, 'error');
      setSchedules([]);
      setResponses([]);
    } else if (surveyIds.length > 0 && pList.length > 0) {
      try {
        // Paged: a long study easily passes the 1000-row limit, which would skew adherence and last activity.
        const [sch, resp] = await Promise.all([
          fetchAll<ScheduleRow>((from, to) =>
            supabase
              .from('schedules')
              .select('id, participant_id, survey_id, status, trigger_time, expires_at')
              .in('survey_id', surveyIds)
              .order('id')
              .range(from, to)
          ),
          fetchAll<ResponseRow>((from, to) =>
            supabase
              .from('responses')
              .select('id, participant_id, created_at')
              .in('survey_id', surveyIds)
              .order('id')
              .range(from, to)
          ),
        ]);
        if (stale()) return;
        setSchedules(sch);
        setResponses(resp);
      } catch (e) {
        if (stale()) return;
        setAdherenceFailed(true);
        toast(`Could not load adherence data: ${getErrorMessage(e)}`, 'error');
        setSchedules([]);
        setResponses([]);
      }
    } else {
      setSchedules([]);
      setResponses([]);
    }

    setReferenceNow(Date.now());
    setLoading(false);
  }, [activeStudy, toast]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!activeStudy) {
        // Until the studies have loaded, "no study" is not known yet: keep the skeleton,
        // or the page flashes its empty state (and its create button) first.
        if (!studyLoading) setLoading(false);
        return;
      }
      await fetchParticipants();
      // A selection from another study must not be acted on here.
      if (!cancelled) setSelectedIds(new Set());
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [activeStudy, studyLoading, fetchParticipants]);

  const adherenceByParticipant = useMemo(
    () => computeAdherence(adherenceFailed ? [] : participants, schedules, responses, referenceNow),
    [adherenceFailed, participants, schedules, responses, referenceNow]
  );

  const [reminderText, setReminderText] = useState(
    'Hi! Just a friendly check-in: you have a few open surveys waiting. It only takes a minute whenever you have time. Thank you for taking part!'
  );
  const [sendingReminder, setSendingReminder] = useState(false);

  const sendReminders = async () => {
    const targets = participants.filter((p) => adherenceByParticipant.get(p.id)?.atRisk);
    if (targets.length === 0 || !reminderText.trim()) return;
    const ok = await confirm({
      title: (targets.length === 1 ? `Send reminder to ${targets.length} participant?` : `Send reminder to ${targets.length} participants?`),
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
    void logAudit(activeStudy?.id, 'Reminder sent', `${targets.length} participant(s) flagged as needing a reminder`);
    toast((targets.length === 1 ? `Reminder sent to ${targets.length} participant.` : `Reminder sent to ${targets.length} participants.`), 'success');
  };

  const { atRiskCount, inactive48hCount } = useMemo(() => {
    const all = Array.from(adherenceByParticipant.values());
    return { atRiskCount: all.filter((a) => a.atRisk).length, inactive48hCount: all.filter((a) => a.inactive48h).length };
  }, [adherenceByParticipant]);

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
  const schedulableFiltered = useMemo(() => filteredParticipants.filter(isSchedulable), [filteredParticipants]);

  const generateAccessCode = async () => {
    if (!activeStudy) return toast('Select an active study first.', 'error');
    setGenerating(true);
    // The database makes the code (long and from a strong random source).
    const { data, error } = await supabase
      .from('participants')
      .insert([{ study_id: activeStudy.id }])
      .select('access_code')
      .single();
    if (error || !data?.access_code) {
      toast('Could not create a participant code.', 'error');
    } else {
      setNewCode(data.access_code);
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
      title: (selectedIds.size === 1 ? `Remove ${selectedIds.size} participant?` : `Remove ${selectedIds.size} participants?`),
      description:
        'Only test participants and participants without recorded answers can be deleted; active study participants with data are automatically preserved.',
      confirmLabel: 'Remove',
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
        toast(((data?.length ?? 0) === 1 ? `Removed ${(data?.length ?? 0)} participant.` : `Removed ${(data?.length ?? 0)} participants.`), 'success');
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
      toast(currentStatus ? 'Counted as a real participant again.' : 'Marked as a test account: left out of exports by default.', 'success');
      fetchParticipants();
    }
  };

  const toggleArchive = async (p: ParticipantRow) => {
    // Restoring someone who had withdrawn must not make them active again.
    const next = p.status === 'archived' ? (p.withdrawn_at ? 'withdrawn' : 'active') : 'archived';
    const { error } = await supabase.from('participants').update({ status: next }).eq('id', p.id);
    if (error) {
      toast(`Could not update ${p.access_code}: ${error.message}`, 'error');
      return;
    }
    await logAudit(activeStudy?.id, next === 'archived' ? 'Participant archived' : 'Participant restored');
    toast(next === 'archived' ? `${p.access_code} archived. Its place is free and answers are kept.` : next === 'withdrawn' ? `${p.access_code} restored. It stays withdrawn.` : `${p.access_code} reactivated.`, 'success');
    fetchParticipants();
  };

  const studyJoinUrl = activeStudy?.clinic_code ? buildMagicJoinUrl(activeStudy.clinic_code) : '';

  return (
    <div className="page-enter">
      <header className={styles.header} style={{ flexWrap: 'wrap', gap: 'var(--space-4)' }}>
        <div>
          <h1 className={styles.title}>{'Participants & Recruitment'}</h1>
          <p style={{ margin: 'var(--space-1) 0 0', color: 'var(--foreground-muted)', fontSize: 'var(--text-md)' }}>
            Invite people and follow how they are doing. Everyone who joins gets the study schedule.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
          {/* Held (disabled) while the study loads, so the buttons beside it do not move under a tap */}
          {(activeStudy?.clinic_code || studyLoading) && (
            <button type="button" className="btn btn-primary" onClick={() => setQrModalOpen(true)} disabled={!activeStudy}>
              <QrIcon size={16} />
              <span>Invite (QR poster)</span>
            </button>
          )}
          <button
            type="button"
            className="btn"
            onClick={generateAccessCode}
            disabled={generating}
          >
            {generating ? <RefreshCw size={16} className="spin" /> : <UserPlus size={16} />}
            <span>New participant code</span>
          </button>
        </div>
      </header>

      {activeStudy && (
        <div className={styles.studyPathWrap}>
          <StudyPath
            studyId={activeStudy.id}
            scheduleMode={activeStudy.schedule_mode}
            refreshKey={`${participants.length}-${sentCount}`}
            currentHref="/participants"
            hideOnPhoneWhenDone
            renderNext={(next) =>
              next.key === 'follow' || (next.key === 'send' && participants.some(isSchedulable)) ? (
                <SendGuide
                  kind={next.key === 'send' ? 'send' : activeStudy.schedule_mode === 'manual' ? 'manual' : 'auto'}
                  selectedCount={selectedIds.size}
                  selectableCount={schedulableFiltered.length}
                  responsesHref={next.key === 'follow' ? next.href : undefined}
                  onSelectAll={() => setSelectedIds(new Set(schedulableFiltered.map((p) => p.id)))}
                  onSend={() => setSendOpen(true)}
                />
              ) : null
            }
          />
        </div>
      )}
      {!activeStudy && studyLoading && (
        <div className={styles.studyPathWrap}>
          <StudyPathView path={null} />
        </div>
      )}

      <InfoGuide
        storageKey="participants"
        title="How anonymous joining and reminders work"
        summary="Participants never enter their name, email or phone number, which helps with GDPR and ethics review."
        examples={[
          {
            label: 'Join code and participant code',
            text: `Share the join code (${activeStudy?.clinic_code || 'STUDY-2027'}) with the QR poster or join link. Everyone who joins gets their own anonymous participant code (e.g. ABCDE-FGHJK).`,
          },
          {
            label: 'Answer rate and reminders',
            text: 'Each row shows how many surveys a participant has answered. If someone misses 2 or more, or answers fewer than half, a "Needs reminder" badge appears so you can send them a message.',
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
            aria-label="Search by participant code"
            placeholder="Search by participant code..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="ema-input"
            style={{ paddingLeft: 'var(--space-10)', borderRadius: 'var(--radius-full)', background: 'var(--surface)' }}
          />
        </div>

        <SegmentedControl
          ariaLabel="Filter participants"
          value={filterMode}
          onChange={setFilterMode}
          options={[
            { value: 'all', label: 'All' },
            { value: 'study', label: 'Real Participants' },
            { value: 'at_risk', label: 'Needs reminder', count: atRiskCount },
            { value: 'inactive_48h', label: 'No answers 48h', count: inactive48hCount },
            { value: 'test', label: 'Test Accounts' },
          ]}
        />
      </div>

      {filterMode === 'at_risk' && atRiskCount > 0 && (
        <div className="bento-card" style={{ padding: 'var(--space-4) var(--space-5)', marginBottom: 'var(--space-4)' }}>
          <label style={{ display: 'block', fontWeight: 600, fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }} htmlFor="reminder-text">
            {(atRiskCount === 1 ? `Reminder message to ${atRiskCount} participant` : `Reminder message to ${atRiskCount} participants`)}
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
              <StableLabel current={sendingReminder ? 'Sending...' : 'Send reminder'} labels={['Sending...', 'Send reminder']} />
            </button>
          </div>
        </div>
      )}

      {!loading && participants.length === 0 ? (
        <EmptyState
          title="No participants yet"
          text="Share the join link or QR poster. People appear here as soon as they join."
        >
          <button type="button" className="btn btn-primary" onClick={() => setQrModalOpen(true)}>
            <QrIcon size={16} aria-hidden="true" />
            <span>Invite (QR poster)</span>
          </button>
        </EmptyState>
      ) : (
      <div
        ref={tableScrollRef}
        onScroll={updateScrollHint}
        className={`${styles.tableContainer} bento-card ${moreToRight ? styles.moreToRight : ''}`}
      >
        <table className={`${styles.table} table-cards`}>
          <thead>
            <tr>
              <th style={{ width: '40px' }}>
                <label className={styles.checkHit}>
                  <input
                    type="checkbox"
                    aria-label="Select all participants"
                    checked={
                      filteredParticipants.length > 0 && selectedIds.size === filteredParticipants.length
                  }
                    onChange={toggleAll}
                  />
                </label>
              </th>
              <th>Participant code</th>
              <th>Answer rate</th>
              <th>Last Activity</th>
              <th>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                  Status
                  {atRiskCount > 0 && (
                    <span
                      title={(atRiskCount === 1 ? `${atRiskCount} participant needs a reminder` : `${atRiskCount} participants need a reminder`)}
                      aria-label={(atRiskCount === 1 ? `${atRiskCount} participant needs a reminder` : `${atRiskCount} participants need a reminder`)}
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
              <th>Enrolled</th>
              <th style={{ textAlign: 'right' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} style={{ textAlign: 'center', color: 'var(--foreground-muted)' }}>
                  Loading participants...
                </td>
              </tr>
            ) : filteredParticipants.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ textAlign: 'center', color: 'var(--foreground-muted)' }}>
                  No matching participants found.
                </td>
              </tr>
            ) : (
              filteredParticipants.map((p) => {
                const stats = adherenceByParticipant.get(p.id);
                const pct = stats?.rate ?? null;
                return (
                  <tr
                    key={p.id}
                    className={inspectedId === p.id ? styles.rowSelected : undefined}
                    onClick={() => setInspectedId(p.id)}
                  >
                    <td onClick={(e) => e.stopPropagation()}>
                      <label className={styles.checkHit}>
                        <input
                          type="checkbox"
                          aria-label={`Select ${p.access_code}`}
                          checked={selectedIds.has(p.id)}
                          onChange={() => toggleSelection(p.id)}
                        />
                      </label>
                    </td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          onClick={() => copyText(p.access_code, p.access_code)}
                          className="code-chip"
                          style={{ border: 'none', cursor: 'pointer' }}
                          title="Click to copy participant code"
                        >
                          <span>{p.access_code}</span>
                          <Copy size={12} />
                        </button>
                        <span className="locale-pill">{String(p.language || 'en').toUpperCase()}</span>
                        {p.is_test && (
                          <span
                            title="Test account: left out of exports unless you include test accounts"
                            style={{
                              fontSize: 'var(--text-xs)',
                              fontWeight: 600,
                              padding: '0.12rem var(--space-2)',
                              borderRadius: 'var(--radius-full)',
                              background: 'var(--surface-muted)',
                              color: 'var(--warning)',
                            }}
                          >
                            Test
                          </span>
                        )}
                        {p.status === 'withdrawn' && (
                          <span
                            title={p.withdrawal_reason || 'Withdrawn'}
                            style={{
                              fontSize: 'var(--text-xs)',
                              fontWeight: 600,
                              padding: '0.12rem var(--space-2)',
                              borderRadius: 'var(--radius-full)',
                              background: 'var(--surface-muted)',
                              color: 'var(--foreground-muted)',
                            }}
                          >
                            Withdrawn
                            {p.withdrawal_reason
                              ? `: ${p.withdrawal_reason}`
                              : ''}
                          </span>
                        )}
                      </div>
                    </td>
                    <td data-label="Answer rate">
                      {pct === null ? (
                        <span style={{ fontSize: 'var(--text-sm)', color: 'var(--foreground-muted)' }}>
                          No surveys sent yet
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
                              {`${stats?.completed}/${stats?.due} answered`}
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
                                    ? 'var(--gradient-bar)'
                                    : pct >= 50
                                    ? 'var(--gradient-bar-warning)'
                                    : 'var(--gradient-bar-danger)',
                                borderRadius: 999,
                              }}
                            />
                          </div>
                        </div>
                      )}
                    </td>
                    <td data-label="Last activity" style={{ fontSize: 'var(--text-sm)', color: 'var(--foreground-muted)' }} className="tabular-nums">
                      {stats?.lastResponseAt
                        ? formatShortDateTime(stats.lastResponseAt)
                        : 'No responses yet'}
                    </td>
                    <td data-label="Status">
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
                            background: 'var(--gradient-badge-warm)',
                            color: 'var(--foreground)',
                          }}
                        >
                          <AlertTriangle size={12} style={{ color: 'var(--accent-warm-deep)' }} />{' '}Needs reminder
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
                    <td data-label="Enrolled" style={{ fontSize: 'var(--text-sm)', color: 'var(--foreground-muted)' }} className="tabular-nums">
                      {formatDate(p.created_at)}
                    </td>
                    <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                      <div className={styles.rowActions} role="group" aria-label={`Actions for ${p.access_code}`}>
                        <button
                          type="button"
                          onClick={() => setInspectedId(p.id)}
                          className={styles.rowAction}
                          title="Show participant details"
                        >
                          <PanelRightOpen size={13} /> <span className={styles.rowActionLabel}>Details</span>
                        </button>
                        <Link
                          href={`/chat?participant=${p.id}`}
                          className={styles.rowAction}
                          title="Message participant anonymously"
                        >
                          <MessageSquare size={13} /> <span className={styles.rowActionLabel}>Message</span>
                        </Link>
                        <MenuRoot>
                          <MenuTrigger
                            className={`${styles.rowAction} ${styles.rowActionMore}`}
                            aria-label={`More actions for ${p.access_code}`}
                          >
                            <MoreHorizontal size={14} />
                          </MenuTrigger>
                          <MenuContent side="bottom" align="end">
                            <MenuItem
                              onClick={() => toggleArchive(p)}
                            >
                              <Archive size={14} />
                              <span>{p.status === 'archived' ? 'Restore participant' : 'Archive'}</span>
                            </MenuItem>
                            <MenuItem onClick={() => toggleTestStatus(p.id, p.is_test || false)}>
                              <FlaskConical size={14} />
                              <span>{p.is_test ? 'Unmark as test account' : 'Mark as test account'}</span>
                            </MenuItem>
                            <MenuItem danger onClick={() => setErasing({ id: p.id, access_code: p.access_code })}>
                              <Trash2 size={14} />
                              <span>Erase permanently</span>
                            </MenuItem>
                          </MenuContent>
                        </MenuRoot>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      )}

      <NewAccessCode code={newCode} onClose={() => setNewCode(null)} onCopy={copyText} />

      <EraseParticipantModal participant={erasing} onClose={() => setErasing(null)} onErased={fetchParticipants} />

      {/* Invite & QR Recruitment Kit Modal */}
      <Modal
        open={qrModalOpen}
        onClose={() => setQrModalOpen(false)}
        title="Invite participants"
        subtitle={`Share this QR code or join link to invite people to "${activeStudy?.name || ''}". Made on your computer, with no tracking.`}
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
              JOIN CODE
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
            Scanning this QR code opens the participant app with the join code filled in. Participants read your consent text and get an anonymous participant code. No email or password is needed.
          </p>

          <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', justifyContent: 'center', width: '100%' }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => copyText(studyJoinUrl, 'magic invite link')}
            >
              <Copy size={15} />{' '}Copy join link
            </button>
            <a
              href={studyJoinUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn"
            >
              <ExternalLink size={15} />{' '}Open join page
            </a>
            <button type="button" className="btn" onClick={() => window.print()}>
              <Printer size={15} />{' '}Print poster
            </button>
          </div>
        </div>
      </Modal>

      {activeStudy && (
        <SendToSelected
          open={sendOpen && selectedIds.size > 0}
          studyId={activeStudy.id}
          participantIds={Array.from(selectedIds)}
          onClose={() => setSendOpen(false)}
          onSent={() => {
            setSendOpen(false);
            setSentCount((c) => c + 1);
            setSelectedIds(new Set());
            fetchParticipants();
          }}
        />
      )}

      {/* Floating Translucent Bulk Selection Bar */}
      <AnimatePresence>
        {selectedIds.size > 0 && (
          <motion.div
            key="bulk-bar"
            className={styles.floatingBulkBar}
            initial={{ opacity: 0, transform: 'translate(-50%, 100%)' }}
            animate={{ opacity: 1, transform: 'translate(-50%, 0%)' }}
            exit={{ opacity: 0, transform: 'translate(-50%, 100%)' }}
            transition={{ type: 'spring', bounce: 0, duration: 0.3 }}
          >
            <span style={{ fontSize: 'var(--text-sm)', fontWeight: 600 }} className="tabular-nums">
              {selectedIds.size}{' '}selected
            </span>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setSendOpen(true)}>
              <Send size={14} aria-hidden="true" />
              <span>Send survey</span>
            </button>
            <button type="button" className="btn btn-danger btn-sm" onClick={deleteSelected}>
              <Trash2 size={14} />
              <span>Remove</span>
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-icon"
              aria-label="Clear selection"
              onClick={() => setSelectedIds(new Set())}
            >
              <X size={14} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Frosted Slide-Over Participant Inspector Drawer */}
      {(() => {
        const inspected = participants.find((p) => p.id === inspectedId) || null;
        const inspectedStats = inspected ? adherenceByParticipant.get(inspected.id) : null;
        const inspectedResponses = inspected
          ? responses
            .filter((r) => r.participant_id === inspected.id)
            .sort((a, b) => b.created_at.localeCompare(a.created_at))
            .slice(0, 6)
          : [];
        const joinUrl = inspected ? buildMagicJoinUrl(inspected.access_code) : '';

        return (
          <InspectorDrawer
            open={Boolean(inspected)}
            onClose={() => setInspectedId(null)}
            title={
              inspected ? (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                  <span style={{ fontFamily: 'var(--font-mono)' }}>{inspected.access_code}</span>
                  <span className="locale-pill">{String(inspected.language || 'en').toUpperCase()}</span>
                </span>
              ) : ''
            }
            subtitle={inspected ? `Enrolled ${formatDate(inspected.created_at)} · ${inspected.status || 'active'}` : undefined}
          >
            {inspected && (
              <>
                {/* Adherence Summary */}
                <div className={styles.inspectorSection}>
                  <span className={styles.inspectorKicker}>Answer rate</span>
                  <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 'var(--space-3)' }}>
                    <strong style={{ fontSize: 'var(--text-2xl)', fontFamily: 'var(--font-display)' }} className="tabular-nums">
                      {inspectedStats?.rate !== null && inspectedStats?.rate !== undefined ? `${inspectedStats.rate}%` : '—'}
                    </strong>
                    <span style={{ fontSize: 'var(--text-sm)', color: 'var(--foreground-muted)' }} className="tabular-nums">
                      {`${inspectedStats?.completed ?? 0} / ${inspectedStats?.due ?? 0} answered · ${inspectedStats?.missed ?? 0} missed`}
                    </span>
                  </div>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--foreground-muted)' }}>
                    Last answer:{' '}{inspectedStats?.lastResponseAt ? formatDateTime(inspectedStats.lastResponseAt) : 'No answers yet'}
                  </div>
                </div>

                {/* Recent Responses */}
                <div className={styles.inspectorSection}>
                  <span className={styles.inspectorKicker}>Recent answers ({inspectedResponses.length})</span>
                  {inspectedResponses.length === 0 ? (
                    <span style={{ fontSize: 'var(--text-sm)', color: 'var(--foreground-muted)' }}>No answers yet.</span>
                  ) : (
                    <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
                      {inspectedResponses.map((r) => (
                        <li key={r.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-xs)', color: 'var(--foreground-muted)' }}>
                          <span>Answered</span>
                          <time className="tabular-nums">{formatShortDateTime(r.created_at)}</time>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Magic Join QR */}
                <div className={styles.inspectorSection} style={{ alignItems: 'center', textAlign: 'center' }}>
                  <span className={styles.inspectorKicker}>Personal join QR</span>
                  <div style={{ padding: 'var(--space-3)', borderRadius: 'var(--radius-md)', background: 'var(--primitive-white)' }}>
                    <QrCode value={joinUrl} size={136} label={`Join QR for ${inspected.access_code}`} />
                  </div>
                  <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', justifyContent: 'center' }}>
                    <button type="button" className="btn btn-sm" onClick={() => copyText(joinUrl, 'magic link')}>
                      <Copy size={13} />{' '}Copy Link
                    </button>
                    <Link href={`/chat?participant=${inspected.id}`} className="btn btn-primary btn-sm">
                      <MessageSquare size={13} />{' '}Open Chat
                    </Link>
                  </div>
                </div>

                {/* Archive / Restore with Hold-to-Confirm */}
                <div className={styles.inspectorSection}>
                  <span className={styles.inspectorKicker}>Status</span>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 'var(--space-3)' }}>
                    <span style={{ fontSize: 'var(--text-xs)', color: 'var(--foreground-muted)' }}>
                      {inspected.status === 'archived'
                        ? 'Archived (answers preserved).'
                        : 'Hold to archive. This frees a participant place.'}
                    </span>
                    <HoldToConfirmButton
                      holdLabel="Archiving…"
                      onConfirm={() => toggleArchive(inspected)}
                    >
                      <Archive size={13} />
                      <span>{inspected.status === 'archived' ? 'Hold to restore' : 'Hold to archive'}</span>
                    </HoldToConfirmButton>
                  </div>
                </div>
              </>
            )}
          </InspectorDrawer>
        );
      })()}
    </div>
  );
}
