import Link from 'next/link';
import { ArrowLeft, Compass } from 'lucide-react';
import { buttonClass } from '@/components/UI/Button';

export default function NotFound() {
  return (
    <div
      style={{
        minHeight: '60vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 'var(--space-8)',
      }}
    >
      <div
        className="card"
        style={{
          maxWidth: 440,
          width: '100%',
          textAlign: 'center',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 'var(--space-4)',
        }}
      >
        <div
          style={{
            width: 52,
            height: 52,
            borderRadius: 'var(--radius-full)',
            background: 'var(--accent-sage-subtle)',
            color: 'var(--accent-sage-deep)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Compass size={24} aria-hidden="true" />
        </div>
        <h1 style={{ fontSize: 'var(--text-xl)', margin: 0 }}>Page not found</h1>
        <p style={{ color: 'var(--foreground-muted)', margin: 0, fontSize: 'var(--text-md)' }}>
          The study, survey, or dashboard route you requested does not exist.
        </p>
        <Link href="/" className={buttonClass({ variant: 'primary' })} style={{ marginTop: 'var(--space-2)' }}>
          <ArrowLeft size={16} aria-hidden="true" /> Back to Dashboard
        </Link>
      </div>
    </div>
  );
}
