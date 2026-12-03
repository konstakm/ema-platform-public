export interface TemplateQuestion {
  type: 'slider' | 'likert' | 'multiple_choice' | 'open_text' | 'number';
  text: string;
  options?: Record<string, unknown> | null;
  optional?: boolean;
}

export interface StudyTemplate {
  id: string;
  name: string;
  description: string;
  meta: string;
  suggestedStudyName: string;
  suggestedCode: string;
  survey: { title: string; description: string; questions: TemplateQuestion[] };
  rule: {
    recurrence: 'daily' | 'weekly';
    offset_days: number;
    window_start: string;
    window_end: string;
    recurrence_end_offset_days: number;
    prompts_per_day: number;
    min_gap_minutes: number | null;
    expiry_minutes: number;
  };
}

const likert5 = (minLabel: string, maxLabel: string) => ({ scale: 5, minLabel, maxLabel });
const slider100 = (minLabel: string, maxLabel: string) => ({ min: 0, max: 100, minLabel, maxLabel });

export const STUDY_TEMPLATES: StudyTemplate[] = [
  {
    id: 'mood-stress',
    name: 'Mood & Stress Diary',
    description: 'Short check-ins several times a day to track how people feel and what is going on.',
    meta: '3 prompts/day · 14 days · 5 questions',
    suggestedStudyName: 'Daily Mood & Stress Study',
    suggestedCode: 'MOOD-2027',
    survey: {
      title: 'Daily Check-in',
      description: 'Takes about one minute. Answer based on how you feel right now.',
      questions: [
        { type: 'slider', text: 'Right now, how positive do you feel?', options: slider100('Not at all', 'Very much') },
        { type: 'slider', text: 'Right now, how stressed do you feel?', options: slider100('Not at all', 'Very much') },
        { type: 'likert', text: 'How much energy do you have right now?', options: likert5('Very low', 'Very high') },
        {
          type: 'multiple_choice',
          text: 'What are you doing right now?',
          options: { choices: ['Working or studying', 'Resting', 'Socialising', 'Commuting', 'Exercising', 'Other'], allowMultiple: false },
        },
        { type: 'open_text', text: 'Anything you want to add? (optional)', optional: true },
      ],
    },
    rule: { recurrence: 'daily', offset_days: 0, window_start: '09:00:00', window_end: '21:00:00', recurrence_end_offset_days: 13, prompts_per_day: 3, min_gap_minutes: 120, expiry_minutes: 90 },
  },
  {
    id: 'sleep-diary',
    name: 'Sleep Diary',
    description: 'One morning questionnaire about last night’s sleep and how rested people feel.',
    meta: '1 prompt/day · 14 days · 5 questions',
    suggestedStudyName: 'Sleep Diary Study',
    suggestedCode: 'SLEEP-2027',
    survey: {
      title: 'Morning Sleep Diary',
      description: 'Please answer about last night.',
      questions: [
        { type: 'number', text: 'About how many hours did you sleep?', options: { min: 0, max: 14, unit: 'hours' } },
        { type: 'number', text: 'How many minutes did it take you to fall asleep?', options: { min: 0, max: 240, unit: 'minutes' } },
        { type: 'likert', text: 'How would you rate your sleep quality?', options: likert5('Very poor', 'Very good') },
        { type: 'likert', text: 'How rested do you feel this morning?', options: likert5('Not rested', 'Fully rested') },
        { type: 'open_text', text: 'Anything that disturbed your sleep? (optional)', optional: true },
      ],
    },
    rule: { recurrence: 'daily', offset_days: 0, window_start: '07:00:00', window_end: '10:00:00', recurrence_end_offset_days: 13, prompts_per_day: 1, min_gap_minutes: null, expiry_minutes: 240 },
  },
  {
    id: 'weekly-wellbeing',
    name: 'Weekly Wellbeing Check-in',
    description: 'A light-touch weekly survey, ideal for long studies, workplaces and classes.',
    meta: '1 prompt/week · 12 weeks · 4 questions',
    suggestedStudyName: 'Weekly Wellbeing Study',
    suggestedCode: 'WELLBEING-2027',
    survey: {
      title: 'Weekly Check-in',
      description: 'Think about the past 7 days.',
      questions: [
        { type: 'likert', text: 'Overall, how satisfied were you with this past week?', options: likert5('Not satisfied', 'Very satisfied') },
        { type: 'slider', text: 'How manageable was your workload?', options: slider100('Overwhelming', 'Very manageable') },
        { type: 'likert', text: 'How connected did you feel to other people?', options: likert5('Not connected', 'Very connected') },
        { type: 'open_text', text: 'What was the best thing about this week? (optional)', optional: true },
      ],
    },
    rule: { recurrence: 'weekly', offset_days: 0, window_start: '10:00:00', window_end: '18:00:00', recurrence_end_offset_days: 83, prompts_per_day: 1, min_gap_minutes: null, expiry_minutes: 1440 },
  },
];
