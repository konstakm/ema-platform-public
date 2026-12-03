'use client';

import SurveyComposer from '@/components/SurveyComposer/SurveyComposer';
import { useStudy } from '@/components/StudyContext/StudyContext';

export default function CreateSurveyPage() {
  const { activeStudy } = useStudy();
  return <SurveyComposer mode="create" studyId={activeStudy?.id || null} />;
}
