'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Download, Trash2, MoreHorizontal, Edit3, Send } from 'lucide-react';
import { supabase } from '@/utils/supabase';
import { useFeedback } from '@/components/UI/FeedbackProvider';
import { SegmentedControl } from '@/components/UI/SegmentedControl';
import { StudyPath, StudyPathView } from '@/components/Scheduling/StudyPath';
import { EmptyState } from '@/components/UI/EmptyState';
import { MenuContent, MenuItem, MenuRoot, MenuTrigger } from '@/components/UI/ActionMenu';
import { SubmissionList } from '@/components/Surveys/SubmissionList';
import { QuestionsTable } from '@/components/Surveys/QuestionsTable';
import { useSurveyData } from '@/components/Surveys/useSurveyData';
import { SurveyScheduleTab } from '@/components/Scheduling/SurveyScheduleTab';
import { useSendTargets } from '@/components/Scheduling/useSendTargets';
import { ParticipationSummary } from '@/components/Surveys/ParticipationSummary';
import { fetchAll } from '@/utils/fetchAll';
import { groupSubmissions, summarizeParticipation } from '@/utils/participation';
import { rulesForMode } from '@/utils/scheduling';
import styles from './page.module.css';

export default function SurveyResponsesPage() {
  const { id } = useParams();
  const router = useRouter();
  const { toast, confirm } = useFeedback();
  const { survey, study, rules, setRules, questions, responses, loading, loadError, notFound } = useSurveyData(id);
  const searchParams = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const activeTab = requestedTab === 'schedule' || requestedTab === 'responses' ? requestedTab : 'questions';
  // The tab lives in the address, so links can open it; Next keeps useSearchParams in step.
  const setActiveTab = (tab: 'questions' | 'schedule' | 'responses') =>
    window.history.replaceState(null, '', `?tab=${tab}`);
  const [sentCount, setSentCount] = useState(0);
  // null until read, so the page never claims "nothing sent" too early.
  const [sends, setSends] = useState<{ participant_id: string; status: string }[] | null>(null);
  const [startSending, setStartSending] = useState(false);
  const [participantId, setParticipantId] = useState<string | null>(null);
  const { surveys, participants, loaded: targetsLoaded, failed: targetsFailed } = useSendTargets(survey?.study_id);
  const [lang, setLang] = useState<'en' | 'fi'>('en');

  // Prompt statuses change as people answer, so read them each time the answers are opened.
  useEffect(() => {
    if (activeTab !== 'responses') return;
    let cancelled = false;
    fetchAll<{ participant_id: string; status: string }>((from, to) =>
      supabase.from('schedules').select('participant_id, status').eq('survey_id', id).order('id').range(from, to)
    )
      .then((rows) => {
        if (!cancelled) setSends(rows);
      })
      .catch((error: unknown) => console.error(error));
    return () => {
      cancelled = true;
    };
  }, [id, activeTab]);

  const answersUnknown = () => {
    toast('The answers could not be loaded, so this is not safe to do now. Reload the page and try again.', 'error');
  };

  const handleDelete = async () => {
    if (loadError) return answersUnknown();
    if (responses.length > 0) {
      toast(
        'This survey already has participant answers and cannot be deleted. Edit to archive it instead.',
        'error'
      );
      return;
    }
    const ok = await confirm({
      title: 'Delete survey?',
      description: 'This permanently deletes the survey and all of its questions.',
      confirmLabel: 'Delete Survey',
      danger: true,
    });
    if (!ok) return;

    const { data, error } = await supabase.from('surveys').delete().eq('id', id).select('id');
    if (error) {
      toast(`Failed to delete survey: ${error.message}`, 'error');
    } else if (!data || data.length === 0) {
      toast('Survey could not be deleted because answers exist or permissions are restricted.', 'error');
    } else {
      toast('Survey deleted.', 'success');
      router.push('/surveys');
    }
  };

  const handleRouteToEdit = async () => {
    if (loadError) return answersUnknown();
    if (responses.length > 0) {
      const proceed = await confirm({
        title: 'Create versioned copy?',
        description:
          'Participants have already answered this survey. Saving edits will safely publish a new active version and archive this historical version so existing data remains intact.',
        confirmLabel: 'Continue to Editor',
      });
      if (!proceed) return;
    }
    router.push(`/surveys/${id}/edit`);
  };

  const participation = summarizeParticipation(participants, sends ?? [], responses);
  // One submission per answered prompt, as the Answers tab counts them (not one per question).
  const submissionCount = groupSubmissions(responses).length;
  const shownResponses = participantId ? responses.filter((r) => r.participant_id === participantId) : responses;
  const activeRules = rulesForMode(rules, study?.schedule_mode);
  const noAnswers = activeTab === 'responses' && !loading && !loadError && targetsLoaded && sends !== null && responses.length === 0;
  const ownRuleCount = activeRules.filter((r) => r.survey_id === id).length;

  if (notFound) {
    return (
      <div className="bento-card" style={{ padding: 'var(--space-12)', textAlign: 'center', color: 'var(--foreground-muted)' }}>
        <p style={{ marginTop: 0 }}>Survey not found or you do not have access to it.</p>
        <Link href="/surveys" className="btn">Back to surveys</Link>
      </div>
    );
  }

  return (
    <div className="page-enter">
      {loadError && (
        <p role="alert" className="bento-card" style={{ marginBottom: 'var(--space-4)', color: 'var(--danger)' }}>
          This survey could not be loaded completely, so what is shown may be missing answers. Reload the page to try again.
        </p>
      )}

      <header className={styles.header} style={{ marginBottom: 'var(--space-6)', flexWrap: 'wrap', gap: 'var(--space-4)' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--space-4)' }}>
          <Link href="/surveys" className="btn" aria-label="Back to surveys">
            <ArrowLeft size={17} />
          </Link>
          <div>
            <h1 className={styles.title} style={{ fontSize: 'var(--text-2xl)' }}>
              {lang === 'en'
                ? survey?.title || 'Loading Survey...'
                : survey?.translations?.fi?.title || survey?.title || 'Loading Survey...'}
            </h1>
            <span style={{ color: 'var(--foreground-muted)', fontSize: 'var(--text-sm)', fontFamily: 'var(--font-mono)' }}>
              {(questions.length === 1 ? `${questions.length} question` : `${questions.length} questions`)} · {(submissionCount === 1 ? `${submissionCount} submission` : `${submissionCount} submissions`)}
            </span>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
          <button type="button" className="btn" onClick={handleRouteToEdit}>
            <Edit3 size={16} />
            <span>Edit Survey</span>
          </button>
          <button type="button" className="btn" onClick={() => router.push('/export')}>
            <Download size={16} />
            <span>Export CSV</span>
          </button>
          <MenuRoot>
            <MenuTrigger className="btn" aria-label="More survey actions">
              <MoreHorizontal size={16} aria-hidden="true" />
            </MenuTrigger>
            <MenuContent>
              <MenuItem danger onClick={handleDelete}>
                <Trash2 size={15} aria-hidden="true" />
                <span>Delete survey</span>
              </MenuItem>
            </MenuContent>
          </MenuRoot>
        </div>
      </header>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-5)', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
        <SegmentedControl
          ariaLabel="Survey sections"
          value={activeTab}
          onChange={(tab) => {
            setStartSending(false);
            setActiveTab(tab);
          }}
          options={[
            { value: 'questions', label: 'Questions', count: questions.length },
            { value: 'schedule', label: 'Schedule', count: ownRuleCount },
            { value: 'responses', label: 'Answers' },
          ]}
        />

        {activeTab === 'questions' && (
          <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
            <button
              type="button"
              className={`btn ${lang === 'en' ? 'btn-primary' : ''}`}
              style={{ padding: 'var(--space-2) var(--space-3)', fontSize: 'var(--text-sm)' }}
              onClick={() => setLang('en')}
            >
              EN · English
            </button>
            <button
              type="button"
              className={`btn ${lang === 'fi' ? 'btn-primary' : ''}`}
              style={{ padding: 'var(--space-2) var(--space-3)', fontSize: 'var(--text-sm)' }}
              onClick={() => setLang('fi')}
            >
              FI · Suomi
            </button>
          </div>
        )}
      </div>

      {/* Under the tabs, so it is seen at once and the tabs never move when it hides. */}
      {survey?.is_active && study && targetsLoaded && !loading && (
        <div style={{ marginBottom: 'var(--space-5)' }}>
          <StudyPath
            studyId={study.id}
            scheduleMode={study.schedule_mode}
            surveyId={survey.id}
            refreshKey={`${activeRules.length}-${participants.length}-${sentCount}`}
            currentHref={`/surveys/${survey.id}?tab=${activeTab}`}
          />
        </div>
      )}
      {/* Its place is held while the survey loads: only an archived survey turns out to have none. */}
      {!loadError && (loading || !targetsLoaded || !study) && survey?.is_active !== false && (
        <div style={{ marginBottom: 'var(--space-5)' }}>
          <StudyPathView path={null} />
        </div>
      )}

      {activeTab === 'schedule' &&
        (survey && study && targetsLoaded ? (
          <SurveyScheduleTab
            key={survey.id}
            survey={survey}
            study={study}
            rules={rules}
            onRulesChange={setRules}
            onSent={() => setSentCount((c) => c + 1)}
            startSending={startSending}
            surveys={surveys}
            participants={participants}
          />
        ) : (
          <p style={{ color: 'var(--foreground-muted)' }}>{loading ? 'Loading schedule...' : targetsFailed ? 'This study\'s participants could not be loaded. Reload the page to try again.' : 'This survey could not be loaded.'}</p>
        ))}

      {activeTab === 'responses' && !loading && targetsLoaded && participation.length > 0 && (
        <div style={{ marginBottom: 'var(--space-4)' }}>
          <ParticipationSummary rows={participation} selectedId={participantId} onSelect={setParticipantId} />
        </div>
      )}

      {noAnswers && participation.length === 0 && (
        <EmptyState title="No one has joined yet" text="Answers can arrive once people are in the study.">
          <Link href="/participants" className="btn btn-primary">
            Invite participants
          </Link>
        </EmptyState>
      )}

      {noAnswers && participation.length > 0 && (
        <EmptyState
          title="Waiting for the first answer"
          text={
            !survey?.is_active
              ? 'This survey is archived and got no answers.'
              : sends && sends.length > 0
              ? 'It has been sent or scheduled. Answers appear here as soon as someone replies.'
              : 'Nobody has been sent this survey yet.'
          }
        >
          {survey?.is_active && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setStartSending(true);
                setActiveTab('schedule');
              }}
            >
              <Send size={16} aria-hidden="true" />
              <span>Send now</span>
            </button>
          )}
        </EmptyState>
      )}

      {activeTab === 'responses' && !noAnswers && (
        <SubmissionList
          rows={shownResponses}
          questionOrder={questions.map((q) => q.id)}
          emptyText={loading ? 'Loading answers...' : participantId ? 'No answers from this participant yet.' : 'No answers recorded yet.'}
        />
      )}

      {activeTab === 'questions' && <QuestionsTable questions={questions} loading={loading} lang={lang} />}
    </div>
  );
}
