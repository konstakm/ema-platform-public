'use client';

import React, { useEffect, useLayoutEffect, useRef } from 'react';
import clsx from 'clsx';
import styles from './SegmentedControl.module.css';

interface SegmentedOption<T extends string> {
  value: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
  count?: number;
  ariaLabel?: string;
}

interface SegmentedControlProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  options: SegmentedOption<T>[];
  ariaLabel: string;
  size?: 'md' | 'sm';
  fullWidth?: boolean;
  className?: string;
}

// Matches --duration-segment and --ease-out in tokens.generated.css.
const THUMB_DURATION = 240;
const THUMB_EASING = 'cubic-bezier(0.23, 1, 0.32, 1)';

/**
 * Apple-style segmented control. The thumb sits inside the selected segment (so the
 * server-rendered page already shows it). When the selection moves, the thumb is FLIP-animated
 * with the Web Animations API: transform only, so it runs on the compositor even while the
 * newly selected view is rendering. A click mid-slide starts from where the thumb is.
 */
export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  ariaLabel,
  size = 'md',
  fullWidth = false,
  className,
}: SegmentedControlProps<T>) {
  const thumbRef = useRef<HTMLSpanElement>(null);
  // The thumb's on-screen box just before a selection change, read while it may still be
  // mid-slide, so the next slide starts from where it is rather than where it was headed.
  const fromRect = useRef<DOMRect | null>(null);

  const captureThumb = () => {
    fromRect.current = thumbRef.current?.getBoundingClientRect() ?? null;
  };

  const trackRef = useRef<HTMLDivElement>(null);
  const optionValues = options.map((o) => o.value).join();
  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const update = () =>
      track.toggleAttribute('data-clipped', track.scrollWidth - track.clientWidth - track.scrollLeft > 1);
    // Segments are observed too: a count badge arriving widens them without resizing the track.
    const observer = new ResizeObserver(update);
    [track, ...track.children].forEach((el) => observer.observe(el));
    track.addEventListener('scroll', update, { passive: true });
    return () => {
      observer.disconnect();
      track.removeEventListener('scroll', update);
    };
  }, [optionValues]);

  const select = (next: T) => {
    if (next === value) return;
    captureThumb();
    onChange(next);
  };

  useLayoutEffect(() => {
    const thumb = thumbRef.current;
    const from = fromRect.current;
    fromRect.current = null;
    if (!thumb || !from) return;
    thumb.getAnimations().forEach((a) => a.cancel());
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const to = thumb.getBoundingClientRect();
    if (!to.width) return;
    const dx = from.left - to.left;
    const sx = from.width / to.width;
    if (Math.abs(dx) < 0.5 && Math.abs(sx - 1) < 0.01) return;
    thumb.animate(
      [{ transform: `translateX(${dx}px) scaleX(${sx})` }, { transform: 'none' }],
      { duration: THUMB_DURATION, easing: THUMB_EASING }
    );
  }, [value]);

  const handleKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const dir = e.key === 'ArrowRight' ? 1 : -1;
    const nextIdx = (idx + dir + options.length) % options.length;
    select(options[nextIdx].value);
    // Focus follows the selection, as in a native radio group.
    (e.currentTarget.parentElement?.children[nextIdx] as HTMLElement | undefined)?.focus();
  };

  return (
    <div
      ref={trackRef}
      role="radiogroup"
      aria-label={ariaLabel}
      className={clsx(
        styles.track,
        size === 'sm' && styles.compact,
        fullWidth && styles.fullWidth,
        className
      )}
    >
      {options.map((opt, idx) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={opt.ariaLabel}
            data-active={active ? 'true' : undefined}
            tabIndex={active ? 0 : -1}
            onClick={() => select(opt.value)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={styles.item}
          >
            {active && (
              <span ref={thumbRef} aria-hidden="true" className={styles.thumb} />
            )}
            {opt.icon}
            <span
              className={styles.label}
              data-text={typeof opt.label === 'string' ? opt.label : undefined}
            >
              {opt.label}
            </span>
            {typeof opt.count === 'number' && (
              <span className={styles.badge}>{opt.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
