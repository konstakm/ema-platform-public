'use client';

import { useEffect, useMemo, useState } from 'react';
import { History, Search } from 'lucide-react';
import { supabase } from '@/utils/supabase';
import { formatDate, formatDateTime } from '@/utils/format';
import { describeAction } from '@/utils/readableText';
import { useStudy } from '@/components/StudyContext/StudyContext';
import { SkeletonBlock } from '@/components/UI/Skeleton';

interface Entry {
  id: string;
  actor_email: string | null;
  action: string;
  detail: string | null;
  created_at: string;
}

export default function ActivityPage() {
  const { activeStudy, loading: studyLoading } = useStudy();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');

  useEffect(() => {
    async function load() {
      if (!activeStudy) {
        // Until the studies have loaded, "no study" is not known yet: keep the skeleton,
        // or the page flashes its empty state (and its create button) first.
        if (studyLoading) return;
        setEntries([]);
        setLoading(false);
        return;
      }
      setLoading(true);
      const { data } = await supabase
        .from('audit_log')
        .select('*')
        .eq('study_id', activeStudy.id)
        .order('created_at', { ascending: false })
        .limit(200);
      setEntries((data as Entry[]) || []);
      setLoading(false);
    }
    load();
  }, [activeStudy, studyLoading]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (e) =>
        e.action.toLowerCase().includes(q) ||
        describeAction(e.action).toLowerCase().includes(q) ||
        (e.detail || '').toLowerCase().includes(q) ||
        (e.actor_email || '').toLowerCase().includes(q)
    );
  }, [entries, query]);

  const groupedByDay = useMemo(() => {
    const groups: { dayLabel: string; items: Entry[] }[] = [];
    for (const e of filtered) {
      const dayLabel = formatDate(e.created_at);
      const last = groups[groups.length - 1];
      if (last && last.dayLabel === dayLabel) {
        last.items.push(e);
      } else {
        groups.push({ dayLabel, items: [e] });
      }
    }
    return groups;
  }, [filtered]);

  return (
    <div className="page-enter">
      <header
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-end',
          flexWrap: 'wrap',
          gap: 'var(--space-4)',
          marginBottom: 'var(--space-6)',
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: 'var(--text-2xl)' }}>Activity Log</h1>
          <p className="prose" style={{ margin: 'var(--space-1) 0 0', color: 'var(--foreground-muted)', fontSize: 'var(--text-md)' }}>
            {/* No study name here: it arrives after the page and would rewrap this line. The header shows it. */}
            A tamper-resistant record of who changed what in this study. Entries cannot be edited or deleted.
          </p>
        </div>

        <div style={{ position: 'relative', width: 'min(320px, 100%)' }}>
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
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by action or actor..."
            aria-label="Filter activity log"
            className="ema-input"
            style={{ paddingLeft: 'var(--space-10)', borderRadius: 'var(--radius-full)', background: 'var(--surface)' }}
          />
        </div>
      </header>

      {loading ? (
        <div className="bento-card" style={{ padding: 'var(--space-5)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {[1, 2, 3, 4].map((n) => (
            <SkeletonBlock key={n} height="38px" />
          ))}
        </div>
      ) : groupedByDay.length === 0 ? (
        <div className="bento-card" style={{ padding: 'var(--space-12) var(--space-8)', textAlign: 'center' }}>
          <History size={26} aria-hidden="true" style={{ color: 'var(--foreground-muted)' }} />
          <h3 style={{ margin: 'var(--space-2) 0 var(--space-1)' }}>
            {query ? 'No matching entries' : 'No activity yet'}
          </h3>
          <p style={{ margin: 0, color: 'var(--foreground-muted)' }}>
            {query
              ? 'Try a different action name, detail, or researcher email.'
              : 'Publishing surveys, changing schedules, sending reminders and exporting data will appear here.'}
          </p>
        </div>
      ) : (
        <div className="bento-card" style={{ padding: 0, overflow: 'hidden' }}>
          {groupedByDay.map((group) => (
            <section key={group.dayLabel} aria-label={group.dayLabel}>
              <div
                style={{
                  position: 'sticky',
                  top: 0,
                  zIndex: 4,
                  padding: 'var(--space-2) var(--space-4)',
                  background: 'var(--surface-muted)',
                  borderBottom: '1px solid var(--surface-border)',
                  fontSize: 'var(--text-xs)',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: 'var(--tracking-caps)',
                  color: 'var(--foreground-subtle)',
                }}
              >
                {group.dayLabel}
              </div>
              <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {group.items.map((e) => (
                  <li
                    key={e.id}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'minmax(130px, 180px) 1fr',
                      gap: 'var(--space-3)',
                      padding: 'var(--space-3) var(--space-4)',
                      borderBottom: '1px solid var(--border-subtle)',
                      fontSize: 'var(--text-sm)',
                    }}
                  >
                    <time dateTime={e.created_at} style={{ color: 'var(--foreground-muted)' }} className="tabular-nums">
                      {formatDateTime(e.created_at)}
                    </time>
                    <div>
                      <strong>{describeAction(e.action)}</strong>
                      {e.detail && <span style={{ color: 'var(--foreground-muted)' }}> — {e.detail}</span>}
                      <div style={{ fontSize: 'var(--text-xs)', color: 'var(--foreground-muted)', fontFamily: 'var(--font-mono)', marginTop: 2 }}>
                        {e.actor_email || 'Unknown user'}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
