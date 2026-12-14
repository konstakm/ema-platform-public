'use client';

import { useState } from 'react';
import { Calendar } from 'lucide-react';
import type { ScheduleRule } from '@/utils/scheduling';

export function ScheduleSimulator({ rules }: { rules: ScheduleRule[] }) {
  const [open, setOpen] = useState(false);
  const enrollmentRules = rules.filter((r) => r.phase === 'enrollment');
  const horizon = Math.max(
    14,
    ...enrollmentRules.map((r) => r.offset_days + 1 + (r.recurrence !== 'none' ? r.recurrence_end_offset_days ?? 14 : 0))
  );
  const days = Array.from({ length: Math.min(horizon, 120) }, (_, i) => i);
  const countFor = (day: number) =>
    enrollmentRules.reduce((sum, r) => {
      const rel = day - r.offset_days;
      if (rel < 0) return sum;
      if (r.recurrence === 'none') return sum + (rel === 0 ? 1 : 0);
      const end = r.recurrence_end_offset_days ?? 14;
      if (rel > end) return sum;
      if (r.recurrence === 'weekly') return sum + (rel % 7 === 0 ? 1 : 0);
      if (r.recurrence === 'monthly') return sum + (rel % 30 === 0 ? 1 : 0);
      return sum + (r.prompts_per_day && r.prompts_per_day > 1 ? r.prompts_per_day : 1);
    }, 0);
  const counts = days.map(countFor);
  const total = counts.reduce((a, b) => a + b, 0);
  const max = Math.max(1, ...counts);

  return (
    <div style={{ marginBottom: 'var(--space-4)' }}>
      <button type="button" className="btn" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <Calendar size={15} /> {open ? 'Hide timeline preview' : 'Preview participant timeline'}
      </button>
      {open && (
        <div className="bento-card" style={{ marginTop: 'var(--space-2)', padding: 'var(--space-4) var(--space-5)' }}>
          <p style={{ margin: '0 0 var(--space-3)', fontSize: 'var(--text-sm)' }}>
            {`A participant who joins today would receive ${total} sends over ${days.length} days (max ${max}/day). Each bar is one day (Day 1 on the left).`}
          </p>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 70, overflowX: 'auto' }} role="img" aria-label={`${total} sends over ${days.length} days`}>
            {counts.map((c, i) => (
              <div key={i} title={(c === 1 ? `Day ${i + 1}: ${c} send` : `Day ${i + 1}: ${c} sends`)} style={{ flex: '1 0 6px', minWidth: 6, height: c === 0 ? 3 : `${(c / max) * 100}%`, background: c === 0 ? 'var(--border-strong)' : 'var(--gradient-bar)', borderRadius: 2 }} />
            ))}
          </div>
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--foreground-muted)', marginTop: 'var(--space-2)' }}>
            {'Preview covers rules that start on enrollment. Event-based rules depend on each participant\'s event date.'}
          </div>
        </div>
      )}
    </div>
  );
}
