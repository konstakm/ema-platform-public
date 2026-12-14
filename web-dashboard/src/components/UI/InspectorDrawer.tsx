'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { useMediaQuery, useSheetPushBack } from './useSheetPushBack';
import { AnimatePresence, motion, useDragControls, useReducedMotion, type PanInfo } from 'motion/react';
import { X } from 'lucide-react';
import styles from './InspectorDrawer.module.css';

interface InspectorDrawerProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
}

// Apple WWDC18 exponential momentum projection (decelerationRate = 0.998)
function projectMomentum(velocityPxPerSec: number, decelerationRate = 0.998) {
  return ((velocityPxPerSec / 1000) * decelerationRate) / (1 - decelerationRate);
}

/**
 * Apple-style frosted slide-over Inspector Drawer:
 * - Desktop: slides from the right with a critically damped spring (`bounce: 0, duration: 0.34`).
 * - Mobile (≤768px): slides from the bottom as a 1:1 draggable sheet with momentum projection.
 */
export function InspectorDrawer({
  open,
  onClose,
  title,
  subtitle,
  children,
}: InspectorDrawerProps) {
  const titleId = useId();
  const shouldReduce = useReducedMotion();
  // Drag starts only from the grab handle so the body keeps native touch scrolling.
  const dragControls = useDragControls();
  const drawerRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [releaseVelocity, setReleaseVelocity] = useState(0);
  // Same breakpoint as the CSS that turns the drawer into a bottom sheet.
  const isMobile = useMediaQuery('(max-width: 768px)');
  useSheetPushBack(open);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    requestAnimationFrame(() => {
      drawerRef.current?.focus();
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setReleaseVelocity(0);
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
      previousFocusRef.current?.focus?.();
    };
  }, [open, onClose]);

  // Closes without a gesture: no velocity left over from an earlier flick.
  const closeStill = () => {
    setReleaseVelocity(0);
    onClose();
  };

  const handleDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (!isMobile) return;
    // Decide from where the flick is going, not where the finger let go (Apple §6).
    const projected = info.offset.y + projectMomentum(info.velocity.y);
    if (info.offset.y > 110 || info.velocity.y > 450 || projected > 220) {
      setReleaseVelocity(info.velocity.y);
      onClose();
    }
    // Otherwise dragSnapToOrigin springs it home, carrying the release velocity.
  };

  // Animate x / y, never a `transform` string: Motion drops the drag's `y` whenever a
  // `transform` value exists, so the sheet would not follow the finger, and a string
  // cannot take the release velocity.
  const initialVariant = shouldReduce
    ? { opacity: 0 }
    : isMobile
    ? { y: '100%' }
    : { opacity: 0, x: '100%' };

  const animateVariant = shouldReduce ? { opacity: 1 } : isMobile ? { y: 0 } : { opacity: 1, x: 0 };

  const exitVariant = shouldReduce
    ? { opacity: 0 }
    : isMobile
    ? {
        y: '100%',
        // Leaves at the finger's speed, so there is no seam between drag and animation (Apple §5).
        transition: { type: 'spring' as const, bounce: 0, duration: 0.32, velocity: releaseVelocity },
      }
    : { opacity: 0, x: '100%' };

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            key="inspector-scrim"
            className={styles.scrim}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
            onClick={closeStill}
            aria-hidden="true"
          />
          <motion.aside
            key="inspector-panel"
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            className={styles.drawer}
            initial={initialVariant}
            animate={animateVariant}
            exit={exitVariant}
            transition={
              shouldReduce
                ? { duration: 0.16, ease: [0.23, 1, 0.32, 1] }
                : { type: 'spring', bounce: 0, duration: 0.34 }
            }
            drag={isMobile && !shouldReduce ? 'y' : false}
            dragListener={false}
            dragControls={dragControls}
            dragConstraints={{ top: 0, bottom: 0 }}
            // Upward: rubber-band hard (nothing above). Downward: follows the finger 1:1.
            dragElastic={{ top: 0.08, bottom: 1 }}
            dragSnapToOrigin
            // Critically damped return when the release does not dismiss (damping ratio ≈ 1).
            dragTransition={{ bounceStiffness: 520, bounceDamping: 46 }}
            onDragStart={() => setReleaseVelocity(0)}
            onDragEnd={handleDragEnd}
          >
            <div
              className={styles.grabHandleRow}
              aria-hidden="true"
              onPointerDown={(e) => dragControls.start(e)}
            >
              <span className={styles.grabHandle} />
            </div>
            <div className={styles.header}>
              <div className={styles.titleWrap}>
                <h2 id={titleId} className={styles.title}>{title}</h2>
                {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
              </div>
              <button
                type="button"
                onClick={closeStill}
                aria-label="Close inspector"
                className={styles.closeBtn}
              >
                <X size={16} />
              </button>
            </div>
            <div className={styles.body}>{children}</div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
