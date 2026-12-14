'use client';

import { Save } from 'lucide-react';
import styles from './PublishBar.module.css';
import { StableLabel } from '@/components/UI/Button';

interface PublishBarProps {
  isRevision: boolean;
  hasTitle: boolean;
  questionCount: number;
  /** 1-based number of the first question with no text, 0 when all have it. */
  untitledQuestion: number;
  manualStudy: boolean;
  saving: boolean;
  onPublish: () => void;
}
/** Stays at the bottom of the window: what is missing, what follows, and the publish button. */
export function PublishBar({ isRevision, manualStudy, hasTitle, questionCount, untitledQuestion, saving, onPublish }: PublishBarProps) {
  const status = !hasTitle
    ? 'Add a title to publish.'
    : questionCount === 0
    ? 'Add at least one question to publish.'
    : untitledQuestion
    ? `Question ${untitledQuestion} needs text.`
    : (questionCount === 1 ? `Ready to publish: ${questionCount} question.` : `Ready to publish: ${questionCount} questions.`);
  const after = isRevision
    ? 'After publishing you return to the survey. Its schedules stay.'
    : manualStudy
    ? 'Next, after publishing: send the survey to participants.'
    : 'Next, after publishing: set the schedule, then invite participants.';

  return (
    <aside className={`bento-card ${styles.publishBar}`} aria-label="Publish">
      <p className={styles.publishText}>
        <strong>{status}</strong>
        <span>{after}</span>
      </p>
      <button type="button" className="btn btn-primary" onClick={onPublish} disabled={saving}>
        <Save size={16} />
        <StableLabel current={saving ? 'Publishing...' : isRevision ? 'Publish Revision' : 'Publish Survey'} labels={['Publishing...', isRevision ? 'Publish Revision' : 'Publish Survey']} />
      </button>
    </aside>
  );
}
