'use client';

import { useState } from 'react';
import { SegmentedControl } from '@/components/UI/SegmentedControl';
import { formatDateTime } from '@/utils/format';
import type { ParticipationRow } from '@/utils/participation';
import styles from './ParticipationSummary.module.css';

interface ParticipationSummaryProps {
  rows: ParticipationRow[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}

/** One line per participant: has this person answered this survey? */
export function ParticipationSummary({ rows, selectedId, onSelect }: ParticipationSummaryProps) {
  const [filter, setFilter] = useState<'all' | 'waiting'>('all');
  const unanswered = rows.filter((r) => r.answered === 0);
  const visible = filter === 'waiting' ? unanswered : rows;

  return (
    <section className={`bento-card ${styles.card}`} aria-label="Sent">
      <div className={styles.header}>
        <div>
          <h2>Sent</h2>
          <p>
            {`${rows.length - unanswered.length} of ${rows.length} participants have answered. Choose a participant to see only their answers.`}
          </p>
        </div>
        <SegmentedControl
          ariaLabel="Filter participants"
          size="sm"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All', count: rows.length },
            { value: 'waiting', label: 'Not answered yet', count: unanswered.length },
          ]}
        />
      </div>

      <div className={styles.scroll}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Participant</th>
              <th>Answered</th>
              <th>Missed</th>
              <th>Waiting for answer</th>
              <th>Coming up</th>
              <th>Last answer</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => {
              const selected = row.id === selectedId;
              return (
                <tr key={row.id} className={selected ? styles.selected : undefined}>
                  <td>
                    <button
                      type="button"
                      className={styles.pick}
                      aria-pressed={selected}
                      onClick={() => onSelect(selected ? null : row.id)}
                    >
                      {row.code}
                    </button>
                  </td>
                  <td data-label="Answered" className={row.answered === 0 ? styles.muted : undefined}>{row.answered}</td>
                  <td data-label="Missed" className={row.missed > 0 ? styles.missed : styles.muted}>{row.missed}</td>
                  <td data-label="Waiting" className={styles.muted}>{row.open}</td>
                  <td data-label="Coming up" className={styles.muted}>{row.upcoming}</td>
                  <td data-label="Last answer" className={styles.muted}>{row.lastAnswerAt ? formatDateTime(row.lastAnswerAt) : '—'}</td>
                </tr>
              );
            })}
            {visible.length === 0 && (
              <tr>
                <td colSpan={6} className={styles.empty}>
                  {rows.length === 0 ? 'No participants have joined yet.' : 'Everyone has answered at least once.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
