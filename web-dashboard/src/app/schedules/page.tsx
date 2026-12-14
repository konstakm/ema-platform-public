'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Plus } from 'lucide-react';
import { useStudy } from '@/components/StudyContext/StudyContext';
import { PromptComposer } from '@/components/Scheduling/PromptComposer';
import { PromptQueue } from '@/components/Scheduling/PromptQueue';
import { useSendTargets } from '@/components/Scheduling/useSendTargets';
import styles from './page.module.css';

export default function AllSendsPage() {
  const { activeStudy } = useStudy();
  const { surveys, participants } = useSendTargets(activeStudy?.id);
  const [showForm, setShowForm] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  return (
    <div className={`page-enter ${styles.container}`}>
      <header className={styles.header}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--space-4)' }}>
          <Link href="/surveys" className="btn" aria-label="Back to surveys">
            <ArrowLeft size={17} />
          </Link>
          <div>
            <h1 style={{ margin: 0, fontSize: 'var(--text-2xl)' }}>All sends</h1>
            <p style={{ margin: 'var(--space-1) 0 0', color: 'var(--foreground-muted)', fontSize: 'var(--text-md)' }}>
              Every queued and delivered send across your surveys. Set up automatic schedules inside each survey.
            </p>
          </div>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => setShowForm((v) => !v)}
          aria-expanded={showForm}
          aria-controls="new-prompt"
        >
          <Plus size={16} />
          <span>{showForm ? 'Close' : 'New send'}</span>
        </button>
      </header>

      {showForm && (
        <PromptComposer
          surveys={surveys}
          participants={participants}
          onClose={() => setShowForm(false)}
          onCreated={() => {
            setShowForm(false);
            setRefreshKey((k) => k + 1);
          }}
        />
      )}

      {activeStudy && (
        <PromptQueue key={activeStudy.id} studyId={activeStudy.id} surveys={surveys} refreshKey={refreshKey} />
      )}
    </div>
  );
}
