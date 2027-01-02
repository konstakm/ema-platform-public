'use client';

import { useState } from 'react';
import styles from '@/app/page.module.css';

export interface DayBucket {
  label: string;
  count: number;
  isFuture: boolean;
}

const W = 460;
const H = 155;

export function ResponseChart({ days }: { days: DayBucket[] }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const rawMax = Math.max(4, ...days.map((t) => t.count));
  const maxVal = rawMax % 2 === 0 ? rawMax : rawMax + 1; // even, so the mid tick is a whole number
  const points = days.map((t, idx) => ({
    ...t,
    x: 36 + (idx * (W - 64)) / (days.length - 1),
    y: H - 28 - (t.count / maxVal) * (H - 56),
  }));
  // The line stops at today: days still to come are not zero responses.
  const past = points.filter((p) => !p.isFuture);
  const peak = past.reduce((best, p) => (p.count >= best.count ? p : best), past[0]);
  // Straight segments: smoothing would draw overshoot between daily counts.
  // Today is still going, so its segment is dashed: a low count today is not a drop.
  const settled = past.slice(0, -1);
  const today = past[past.length - 1];
  const line = settled.map((p, i) => `${i ? 'L' : 'M'} ${p.x} ${p.y}`).join(' ');
  const last = settled[settled.length - 1];
  const todayLine = last && today ? `M ${last.x} ${last.y} L ${today.x} ${today.y}` : '';
  const hot = hovered !== null ? points[hovered] : null;
  const guide = hot && !hot.isFuture ? hot : peak;
  const tip = hot && hovered !== null ? { pt: hot, prev: hovered > 0 ? points[hovered - 1].count : null } : null;

  return (
    <div className={styles.splineContainer}>
      {tip && (() => {
        const delta = tip.prev !== null ? tip.pt.count - tip.prev : 0;
        const deltaStr = delta !== 0 ? ` (${delta > 0 ? `+${delta}` : delta})` : '';
        return (
          <div className={styles.chartTooltip} style={{ left: `${Math.min(84, Math.max(16, (tip.pt.x / W) * 100))}%` }} role="status" aria-live="polite">
            {tip.pt.label}: {(tip.pt.count === 1 ? `${tip.pt.count} answer` : `${tip.pt.count} answers`)}{deltaStr}
          </div>
        );
      })()}
      <svg viewBox={`0 0 ${W} ${H}`} className={styles.splineSvg} role="img" aria-label="Responses this week, Monday to Sunday" onMouseLeave={() => setHovered(null)}>
        {[maxVal, maxVal / 2, 0].map((tick, idx) => (
          <text key={idx} x="6" y={28 + (idx * (H - 56)) / 2 + 4} className={styles.axisLabel}>
            {tick}
          </text>
        ))}
        {guide && (
          <>
            <line x1={guide.x} y1={guide.y} x2={guide.x} y2={H - 22} stroke="rgba(255,255,255,0.65)" strokeWidth="1.5" strokeDasharray="3 4" />
            <circle cx={guide.x} cy={guide.y} r="5" fill="var(--primitive-white)" />
          </>
        )}
        {line && <path d={line} fill="none" stroke="rgba(255, 255, 255, 0.92)" strokeWidth="2.75" strokeLinecap="round" />}
        {todayLine && <path d={todayLine} fill="none" stroke="rgba(255, 255, 255, 0.6)" strokeWidth="2.25" strokeLinecap="round" strokeDasharray="2 6" />}
        {today && <circle cx={today.x} cy={today.y} r="3.5" fill="none" stroke="rgba(255, 255, 255, 0.85)" strokeWidth="1.5" />}
        {points.map((pt, idx) => (
          <g key={idx}>
            <rect
              x={pt.x - 24}
              y={10}
              width={48}
              height={H - 26}
              fill="transparent"
              style={{ cursor: 'crosshair' }}
              tabIndex={0}
              role="img"
              aria-label={pt.isFuture ? `${pt.label}: upcoming` : `${pt.label}: ${pt.count} responses${pt === today ? ' so far' : ''}`}
              onMouseEnter={() => setHovered(idx)}
              onFocus={() => setHovered(idx)}
              onBlur={() => setHovered(null)}
            />
            <text x={pt.x} y={H - 4} textAnchor="middle" className={styles.axisLabel} opacity={pt.isFuture ? 0.6 : 1}>
              {pt.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}
