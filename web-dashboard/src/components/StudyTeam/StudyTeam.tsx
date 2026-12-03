'use client';

import { useCallback, useEffect, useState } from 'react';
import { Trash2, UserPlus } from 'lucide-react';
import { supabase } from '@/utils/supabase';
import { formatDate } from '@/utils/format';
import { useFeedback } from '@/components/UI/FeedbackProvider';

export type StudyRole =
  | 'owner'
  | 'pi'
  | 'institution_admin'
  | 'researcher'
  | 'collaborator'
  | 'ra'
  | 'data_manager'
  | 'clinical_monitor';

const ROLE_OPTIONS: { value: StudyRole; label: string; hint: string }[] = [
  { value: 'pi', label: 'Principal Investigator (PI)', hint: 'Full protocol, team & export control' },
  { value: 'institution_admin', label: 'Institution Admin', hint: 'License, SSO & oversight' },
  { value: 'researcher', label: 'Researcher / Coordinator', hint: 'Surveys, schedules & chat' },
  { value: 'ra', label: 'Research Assistant (RA)', hint: 'Compliance monitoring only' },
  { value: 'data_manager', label: 'Data Manager / Statistician', hint: 'De-identified exports & audit logs' },
  { value: 'clinical_monitor', label: 'Clinical Monitor', hint: 'Safety alerts & clinical follow-up' },
  { value: 'owner', label: 'Owner (Legacy)', hint: 'Full administrative access' },
  { value: 'collaborator', label: 'Collaborator (Legacy)', hint: 'Operational access' },
];

interface Member {
  user_id: string;
  email: string;
  role: StudyRole;
  added_at: string;
}

export default function StudyTeam({ studyId }: { studyId: string }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [me, setMe] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<StudyRole>('researcher');
  const [busy, setBusy] = useState(false);
  const { toast, confirm } = useFeedback();

  const load = useCallback(async () => {
    const [{ data: userData }, { data, error }] = await Promise.all([
      supabase.auth.getUser(),
      supabase.rpc('study_team', { p_study_id: studyId }),
    ]);
    setMe(userData.user?.id ?? null);
    if (error) toast(error.message, 'error');
    else setMembers((data as Member[]) ?? []);
  }, [studyId, toast]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      supabase.auth.getUser(),
      supabase.rpc('study_team', { p_study_id: studyId }),
    ]).then(([{ data: userData }, { data, error }]) => {
      if (cancelled) return;
      setMe(userData.user?.id ?? null);
      if (error) toast(error.message, 'error');
      else setMembers((data as Member[]) ?? []);
    });
    return () => {
      cancelled = true;
    };
  }, [studyId, toast]);

  const isOwner = members.some(
    (m) => m.user_id === me && ['owner', 'pi', 'institution_admin'].includes(m.role)
  );

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setBusy(true);
    const { error } = await supabase.rpc('add_study_member', {
      p_study_id: studyId,
      p_email: email,
      p_role: role,
    });
    if (error) {
      toast(error.message, 'error');
    } else {
      toast(`${email.trim()} added as ${role}.`, 'success');
      setEmail('');
      await load();
    }
    setBusy(false);
  };

  const changeRole = async (m: Member, next: Member['role']) => {
    const { data, error } = await supabase
      .from('study_researchers')
      .update({ role: next })
      .eq('study_id', studyId)
      .eq('user_id', m.user_id)
      .select('user_id');
    if (error) toast(error.message, 'error');
    else if (!data || data.length === 0) toast('Only owners can change roles.', 'error');
    else toast(`Updated role for ${m.email}.`, 'success');
    await load();
  };

  const remove = async (m: Member) => {
    const self = m.user_id === me;
    const ok = await confirm({
      title: self ? 'Leave this study?' : `Remove ${m.email}?`,
      description: self
        ? 'You will immediately lose access to this study and its participant data.'
        : `${m.email} will no longer be able to view or manage this study.`,
      confirmLabel: self ? 'Leave Study' : 'Remove Member',
      danger: true,
    });
    if (!ok) return;

    const { data, error } = await supabase
      .from('study_researchers')
      .delete()
      .eq('study_id', studyId)
      .eq('user_id', m.user_id)
      .select('user_id');
    if (error) toast(error.message, 'error');
    else if (!data || data.length === 0) toast('Only owners can remove members.', 'error');
    else toast('Team member removed.', 'success');
    await load();
  };

  const cell: React.CSSProperties = {
    padding: 'var(--space-3) var(--space-4)',
    borderBottom: '1px solid var(--surface-border)',
    textAlign: 'left',
  };

  return (
    <section className="bento-card" style={{ padding: 'var(--space-7)', borderRadius: 'var(--radius-lg)' }}>
      <h2 style={{ marginTop: 0 }}>Research Team</h2>
      <p style={{ color: 'var(--foreground-muted)', marginTop: 0, fontSize: 'var(--text-md)', lineHeight: 1.5 }}>
        Row-level security restricts this study&apos;s participants and responses strictly to the researchers listed below. Owners manage team membership; collaborators have full operational access.
      </p>

      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--text-md)' }}>
          <thead>
            <tr>
              <th style={cell}>Researcher Email</th>
              <th style={cell}>Access Role</th>
              <th style={cell}>Added</th>
              {isOwner && <th style={cell} />}
            </tr>
          </thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.user_id}>
                <td style={{ ...cell, fontWeight: 500 }}>
                  {m.email} {m.user_id === me && <span className="locale-pill" style={{ marginLeft: 'var(--space-2)' }}>YOU</span>}
                </td>
                <td style={cell}>
                  {isOwner ? (
                    <select
                      value={m.role}
                      onChange={(e) => changeRole(m, e.target.value as Member['role'])}
                      className="ema-select"
                      style={{ width: 'auto', paddingBlock: 'var(--space-1)', paddingInlineStart: 'var(--space-3)', fontSize: 'var(--text-sm)' }}
                    >
                      {ROLE_OPTIONS.map((r) => (
                        <option key={r.value} value={r.value}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="code-chip">{m.role}</span>
                  )}
                </td>
                <td style={{ ...cell, color: 'var(--foreground-muted)' }}>
                  {formatDate(m.added_at)}
                </td>
                {isOwner && (
                  <td style={{ ...cell, textAlign: 'right' }}>
                    <button
                      type="button"
                      onClick={() => remove(m)}
                      title="Remove from study"
                      aria-label={`Remove ${m.email}`}
                      className="btn btn-danger"
                      style={{ padding: 'var(--space-2) var(--space-3)' }}
                    >
                      <Trash2 size={15} />
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {isOwner && (
        <form
          onSubmit={add}
          style={{ display: 'flex', gap: 'var(--space-2)', marginTop: 'var(--space-5)', flexWrap: 'wrap', alignItems: 'center' }}
        >
          <input
            type="email"
            placeholder="colleague@university.edu"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="ema-input"
            style={{ flex: '1 1 240px' }}
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as Member['role'])}
            className="ema-select"
            style={{ width: 'auto' }}
          >
            {ROLE_OPTIONS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
          <button className="btn btn-primary" type="submit" disabled={busy}>
            <UserPlus size={16} />
            <span>Add Researcher</span>
          </button>
        </form>
      )}
    </section>
  );
}
