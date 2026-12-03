import React from 'react';

/**
 * Radial Botanical-Precision Emblem inspired by the CoreFlow sunburst mark.
 * Renders cleanly at any size and inherits color or uses token accents.
 */
export default function BrandMark({
  size = 30,
  color = 'currentColor',
}: {
  size?: number;
  color?: string;
}) {
  const rays = Array.from({ length: 20 }, (_, i) => i * 18);
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      <circle cx="18" cy="18" r="17" stroke={color} strokeOpacity="0.16" strokeWidth="1.2" />
      {rays.map((deg, idx) => (
        <line
          key={deg}
          x1="18"
          y1={idx % 2 === 0 ? '3.5' : '6'}
          x2="18"
          y2="12.5"
          stroke={color}
          strokeWidth={idx % 2 === 0 ? '1.6' : '1.15'}
          strokeLinecap="round"
          transform={`rotate(${deg} 18 18)`}
        />
      ))}
      <circle cx="18" cy="18" r="3.4" fill="var(--accent-sage)" />
    </svg>
  );
}
