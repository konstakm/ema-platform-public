import { useId } from 'react';

/**
 * EMA Survey Studio logo mark: a checked answer and an open one.
 * Source artwork: design-tokens/brand/logo-mark.svg. The colors are fixed brand
 * artwork and do not follow the theme.
 */
export default function BrandMark({ size = 30 }: { size?: number }) {
  const id = useId();
  const g = `${id}g`, o = `${id}o`, gc = `${id}gc`, oc = `${id}oc`;
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#23629D" /><stop offset="1" stopColor="#5AAADA" /></linearGradient>
        <linearGradient id={o} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#F59A2E" /><stop offset="1" stopColor="#E0352B" /></linearGradient>
        <linearGradient id={gc} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#23629D" /><stop offset="1" stopColor="#44A4D6" /></linearGradient>
        <linearGradient id={oc} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#E0352B" /><stop offset="1" stopColor="#F59A2E" /></linearGradient>
      </defs>
      <circle cx="6.5" cy="11" r="4.6" stroke={`url(#${gc})`} strokeWidth="2.2" />
      <path d="M4.4 11.1l1.7 1.8 4.4-4.6" stroke="#23629D" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="15" y="7.5" width="20" height="7" rx="3.5" fill={`url(#${g})`} />
      <circle cx="6.5" cy="25" r="4.6" stroke={`url(#${oc})`} strokeWidth="2.2" />
      <rect x="15" y="21.5" width="20" height="7" rx="3.5" fill={`url(#${o})`} />
    </svg>
  );
}
