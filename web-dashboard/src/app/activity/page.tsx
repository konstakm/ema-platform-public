'use client';

import { useEffect, useState } from 'react';
import { History } from 'lucide-react';
import { supabase } from '@/utils/supabase';
import { formatDateTime } from '@/utils/format';
import { useStudy } from '@/components/StudyContext/StudyContext';

interface Entry {
  id: string;
  actor_email: string | null;
  action: string;
  detail: string | null;
  created_at: string;
}

export default function ActivityPage() {
  const { activeStudy } = useStudy();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      if (!activeStudy) {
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
  }, [activeStudy]);

  return (
    <div className="fade-in">
      <header style={{ marginBottom: 'var(--space-6)' }}>
        <h1 style={{ margin: 0, fontSize: 'var(--text-2xl)' }}>Activity Log</h1>
        <p style={{ margin: 'var(--space-1) 0 0', color: 'var(--foreground-muted)', fontSize: 'var(--text-md)' }}>
          A tamper-resistant record of who changed what in {activeStudy?.name || 'your study'}. Useful for ethics
          committees and audits. Entries cannot be edited or deleted.
        </p>
      </header>

      {loading ? (
        <div className="bento-card" style={{ padding: 'var(--space-8)', textAlign: 'center', color: 'var(--foreground-muted)' }}>
          Loading activity...
        </div>
      ) : entries.length === 0 ? (
        <div className="bento-card" style={{ padding: 'var(--space-12) var(--space-8)', textAlign: 'center' }}>
          <History size={26} aria-hidden="true" style={{ color: 'var(--foreground-muted)' }} />
          <h3 style={{ margin: 'var(--space-2) 0 var(--space-1)' }}>No activity yet</h3>
          <p style={{ margin: 0, color: 'var(--foreground-muted)' }}>
            Publishing surveys, changing schedules, sending reminders and exporting data will appear here.
          </p>
        </div>
      ) : (
        <div className="bento-card" style={{ padding: 0, overflow: 'hidden' }}>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {entries.map((e) => (
              <li
                key={e.id}
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'minmax(130px, 170px) 1fr',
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
                  <strong>{e.action}</strong>
                  {e.detail && <span style={{ color: 'var(--foreground-muted)' }}> — {e.detail}</span>}
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--foreground-muted)' }}>
                    {e.actor_email || 'Unknown user'}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
