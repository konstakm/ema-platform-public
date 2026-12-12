import { describePipedText } from '@/utils/readableText';
import type { SurveyQuestionDetail } from './useSurveyData';
import styles from '@/app/surveys/[id]/page.module.css';

export function QuestionsTable({ questions, loading, lang }: { questions: SurveyQuestionDetail[]; loading: boolean; lang: 'en' | 'fi' }) {
  return (
    <div className={`${styles.tableContainer} bento-card`} style={{ overflowX: 'auto' }}>
      <table className={`${styles.table} table-cards`}>
        <thead>
          <tr>
            <th style={{ width: '80px' }}>Order</th>
            <th style={{ width: '160px' }}>Type</th>
            <th>Question</th>
            <th>Scale / Options</th>
          </tr>
        </thead>
        <tbody>
          {loading ? (
            <tr>
              <td colSpan={4} style={{ textAlign: 'center', color: 'var(--foreground-muted)' }}>
                Loading structure...
              </td>
            </tr>
          ) : questions.length === 0 ? (
            <tr>
              <td colSpan={4} style={{ textAlign: 'center', color: 'var(--foreground-muted)' }}>
                This survey has no questions defined.
              </td>
            </tr>
          ) : (
            questions.map((q, index) => (
              <tr key={q.id}>
                <td data-label="Order" style={{ fontWeight: 700, fontFamily: 'var(--font-mono)', color: 'var(--foreground)' }}>
                  #{index + 1}
                </td>
                <td data-label="Type">
                  <span className="code-chip" style={{ textTransform: 'capitalize' }}>
                    {q.options?.is_instruction ? 'instruction' : q.question_type.replace('_', ' ')}
                  </span>
                </td>
                <td data-label="Question" style={{ fontWeight: 500 }}>
                  {lang === 'en' ? (
                    describePipedText(q.text)
                  ) : q.translations?.fi?.text ? (
                    describePipedText(q.translations.fi.text)
                  ) : (
                    <span style={{ color: 'var(--foreground-muted)' }}>
                      {describePipedText(q.text)} <em>(English, no Finnish text)</em>
                    </span>
                  )}
                </td>
                <td data-label="Scale / options" style={{ color: 'var(--foreground-muted)', fontSize: 'var(--text-sm)', fontFamily: 'var(--font-mono)' }}>
                  <div>
                    {q.options?.choices
                      ? q.options.choices.join(' · ')
                      : q.options?.scale !== undefined
                      ? `1 – ${q.options.scale} scale`
                      : q.options?.min !== undefined
                      ? `${q.options.min} – ${q.options.max}`
                      : q.options?.is_instruction
                      ? 'Info text (no answer)'
                      : 'Free text'}
                  </div>
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
