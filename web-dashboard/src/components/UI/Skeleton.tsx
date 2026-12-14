import clsx from 'clsx';
import styles from './Skeleton.module.css';

export function SkeletonBlock({
  width = '100%',
  height = '16px',
  borderRadius,
  className,
}: {
  width?: string | number;
  height?: string | number;
  borderRadius?: string;
  className?: string;
}) {
  return (
    <div
      aria-hidden="true"
      className={clsx(styles.bone, className)}
      style={{ width, height, borderRadius }}
    />
  );
}

/** Exact-geometry skeleton matching Overview Bento Grid to eliminate cold-load CLS. */
export function BentoOverviewSkeleton() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }} aria-busy="true" aria-label="Loading overview">
      <SkeletonBlock height="40px" borderRadius="var(--radius-full)" />
      <div className={styles.bentoTop}>
        <div className="bento-card" style={{ padding: 'var(--space-7)', minHeight: '295px', borderRadius: 'var(--radius-xl)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--space-4)' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', flex: '1 1 auto', minWidth: 0 }}>
              <SkeletonBlock width="210px" height="28px" />
              <SkeletonBlock width="180px" height="14px" />
            </div>
            <SkeletonBlock width="110px" height="52px" borderRadius="var(--radius-md)" />
          </div>
          <SkeletonBlock width="100%" height="140px" borderRadius="var(--radius-md)" />
        </div>
        <div className="bento-card" style={{ padding: 'var(--space-6)', minHeight: '295px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', alignItems: 'center' }}>
          <SkeletonBlock width="100%" height="20px" />
          <SkeletonBlock width="138px" height="138px" borderRadius="var(--radius-full)" />
          <SkeletonBlock width="100%" height="44px" />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
          <div className="bento-card" style={{ padding: 'var(--space-6)', flex: 1.35 }}><SkeletonBlock height="100%" /></div>
          <div className="bento-card" style={{ padding: 'var(--space-5)', flex: 0.85 }}><SkeletonBlock height="100%" /></div>
        </div>
      </div>
      <div className={styles.bentoBottom}>
        <div className="bento-card" style={{ padding: 'var(--space-5)', minHeight: '180px' }}><SkeletonBlock height="100%" /></div>
        <div className="bento-card" style={{ padding: 'var(--space-5)', minHeight: '180px' }}><SkeletonBlock height="100%" /></div>
        <div className="bento-card" style={{ padding: 'var(--space-6)', minHeight: '180px' }}><SkeletonBlock height="100%" /></div>
      </div>
    </div>
  );
}
