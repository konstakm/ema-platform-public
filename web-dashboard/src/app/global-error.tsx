'use client';

// global-error replaces the root layout, so load the brand fonts/tokens explicitly.
import './globals.css';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          fontFamily: "var(--font-sans, 'Red Hat Text'), system-ui, -apple-system, sans-serif",
          background: 'var(--primitive-alabaster)',
          color: 'var(--primitive-obsidian)',
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 'var(--space-8)',
        }}
      >
        <div
          role="alert"
          style={{
            background: 'var(--primitive-white)',
            borderRadius: 'var(--radius-lg)',
            padding: 'var(--space-8)',
            maxWidth: 460,
            width: '100%',
            boxShadow: '0 8px 24px rgba(15,15,15,0.08)',
            textAlign: 'center',
          }}
        >
          <h1 style={{ marginTop: 0, fontSize: 'var(--text-xl)' }}>Application Error</h1>
          <p style={{ color: 'var(--primitive-ink-muted)', fontSize: 'var(--text-md)' }}>
            {error.message || 'A critical error prevented the application from loading.'}
          </p>
          <button
            type="button"
            onClick={reset}
            style={{
              marginTop: 'var(--space-3)',
              padding: 'var(--space-3) var(--space-6)',
              borderRadius: 'var(--radius-full)',
              border: 'none',
              background: 'var(--primitive-obsidian)',
              color: 'var(--primitive-white)',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Reload application
          </button>
        </div>
      </body>
    </html>
  );
}
