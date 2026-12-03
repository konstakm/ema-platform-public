'use client';

import { logAudit } from '@/utils/audit';
import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Copy,
  Trash2,
  Plus,
  Save,
  FileJson,
  Sparkles,
  GitBranch,
  Smartphone,
  X,
} from 'lucide-react';
import { supabase } from '@/utils/supabase';
import { useFeedback, Modal } from '@/components/UI/FeedbackProvider';
import { InfoGuide } from '@/components/UI/InfoGuide';
import styles from './SurveyComposer.module.css';

export type BuilderQuestionType =
  | 'slider'
  | 'likert'
  | 'multiple_choice'
  | 'number'
  | 'rating'
  | 'open_text'
  | 'instruction';

export interface ShowIfRule {
  question_order: number;
  operator: 'eq' | 'neq' | 'gte' | 'lte';
  value: string | number;
}

export interface BuilderQuestion {
  id: string;
  type: BuilderQuestionType;
  text_en: string;
  text_fi: string;
  is_optional: boolean;
  min: number | '';
  max: number | '';
  scale: number;
  unit: string;
  minLabel_en: string;
  maxLabel_en: string;
  minLabel_fi: string;
  maxLabel_fi: string;
  choices_en: string[];
  choices_fi: string[];
  allowMultiple: boolean;
  show_if: ShowIfRule | null;
  safety_threshold?: { operator: 'gte' | 'lte'; value: number | '' } | null;
}

type PreviewAnswerValue = string | number | string[] | undefined;

function resolvePreviewPiping(
  text: string,
  allQuestions: BuilderQuestion[],
  answers: Record<string, PreviewAnswerValue>
): string {
  if (!text || !text.includes('{{')) return text;
  return text.replace(/\{\{\s*q(\d+)\s*\}\}/gi, (_m, n) => {
    const q = allQuestions[Number(n) - 1];
    if (!q) return '';
    const v = answers[q.id];
    if (v === null || v === undefined || v === '') return '—';
    return Array.isArray(v) ? v.join(', ') : String(v);
  });
}

interface StarterTemplate {
  id: string;
  badge: string;
  title_en: string;
  title_fi: string;
  desc_en: string;
  desc_fi: string;
  triggerType: 'scheduled' | 'event';
  eventLabel_en?: string;
  eventLabel_fi?: string;
  questions: Omit<BuilderQuestion, 'id'>[];
}

const uid = () => Math.random().toString(36).slice(2, 10);

const STARTER_TEMPLATES: StarterTemplate[] = [
  {
    id: 'sema3-migration-esm',
    badge: 'SEMA3 Migration · 6×/day',
    title_en: 'SEMA3-Style Momentary Affect & Context (ESM)',
    title_fi: 'SEMA3-siirtymäpohja: Hetkellinen tunnetila ja konteksti (ESM)',
    desc_en: 'Ready-made momentary affect, context, piping, and clinical safety trigger template for teams migrating from SEMA3.',
    desc_fi: 'Valmis hetkellisen tunnetilan, kontekstin ja turvarajan sisältävä ESM-pohja SEMA3:sta siirtyville tutkimusryhmille.',
    triggerType: 'scheduled',
    questions: [
      {
        type: 'slider',
        text_en: 'Right now, how happy or content do you feel?',
        text_fi: 'Kuinka tyytyväiseksi tai iloiseksi tunnet olosi juuri nyt?',
        is_optional: false,
        min: 0,
        max: 100,
        scale: 5,
        unit: '',
        minLabel_en: 'Not at all',
        maxLabel_en: 'Extremely',
        minLabel_fi: 'Ei lainkaan',
        maxLabel_fi: 'Erittäin paljon',
        choices_en: [],
        choices_fi: [],
        allowMultiple: false,
        show_if: null,
      },
      {
        type: 'slider',
        text_en: 'Right now, how distressed or overwhelmed do you feel?',
        text_fi: 'Kuinka kuormittuneeksi tai ahdistuneeksi tunnet olosi juuri nyt?',
        is_optional: false,
        min: 0,
        max: 100,
        scale: 5,
        unit: '',
        minLabel_en: 'Not at all',
        maxLabel_en: 'Extremely',
        minLabel_fi: 'Ei lainkaan',
        maxLabel_fi: 'Erittäin paljon',
        choices_en: [],
        choices_fi: [],
        allowMultiple: false,
        show_if: null,
        safety_threshold: { operator: 'gte', value: 85 },
      },
      {
        type: 'multiple_choice',
        text_en: 'Who are you with right now?',
        text_fi: 'Kenen seurassa olet juuri nyt?',
        is_optional: false,
        min: 0,
        max: 100,
        scale: 5,
        unit: '',
        minLabel_en: '',
        maxLabel_en: '',
        minLabel_fi: '',
        maxLabel_fi: '',
        choices_en: ['Alone', 'Family / Partner', 'Friends', 'Colleagues / Classmates', 'Strangers'],
        choices_fi: ['Yksin', 'Perhe / Puoliso', 'Ystävät', 'Kollegat / Opiskelukaverit', 'Tuntemattomat'],
        allowMultiple: true,
        show_if: null,
      },
    ],
  },
  {
    id: 'wellbeing-ema',
    badge: 'EMA · 3×/day',
    title_en: 'Daily Wellbeing & Mood Check-in',
    title_fi: 'Päivittäinen vireys- ja mielialakysely',
    desc_en: 'Quick momentary check-in with conditional stress follow-up.',
    desc_fi: 'Nopea hetkellinen vointikysely ehdollisella kuormitusjatkokysymyksellä.',
    triggerType: 'scheduled',
    questions: [
      {
        type: 'slider',
        text_en: 'How positive is your mood right now?',
        text_fi: 'Kuinka hyvä mielialasi on juuri nyt?',
        is_optional: false,
        min: 0,
        max: 100,
        scale: 5,
        unit: '',
        minLabel_en: 'Very low',
        maxLabel_en: 'Very positive',
        minLabel_fi: 'Erittäin matala',
        maxLabel_fi: 'Erittäin hyvä',
        choices_en: [],
        choices_fi: [],
        allowMultiple: false,
        show_if: null,
      },
      {
        type: 'likert',
        text_en: 'Right now, I feel stressed or overloaded.',
        text_fi: 'Tunnen itseni juuri nyt kuormittuneeksi tai stressaantuneeksi.',
        is_optional: false,
        min: 1,
        max: 5,
        scale: 5,
        unit: '',
        minLabel_en: 'Strongly disagree',
        maxLabel_en: 'Strongly agree',
        minLabel_fi: 'Täysin eri mieltä',
        maxLabel_fi: 'Täysin samaa mieltä',
        choices_en: [],
        choices_fi: [],
        allowMultiple: false,
        show_if: null,
      },
      {
        type: 'open_text',
        text_en: 'What is contributing most to your stress right now?',
        text_fi: 'Mikä kuormittaa sinua tällä hetkellä eniten?',
        is_optional: true,
        min: 0,
        max: 100,
        scale: 5,
        unit: '',
        minLabel_en: '',
        maxLabel_en: '',
        minLabel_fi: '',
        maxLabel_fi: '',
        choices_en: [],
        choices_fi: [],
        allowMultiple: false,
        show_if: { question_order: 1, operator: 'gte', value: 4 },
      },
    ],
  },
  {
    id: 'sleep-diary',
    badge: 'Morning Diary',
    title_en: 'Morning Sleep & Recovery Log',
    title_fi: 'Aamuinen uni- ja palautumispäiväkirja',
    desc_en: 'Tracks sleep duration, restfulness, and nighttime awakenings.',
    desc_fi: 'Seuraa unen kestoa, palauttavuutta ja yöheräilyä.',
    triggerType: 'scheduled',
    questions: [
      {
        type: 'number',
        text_en: 'Approximately how many hours did you sleep last night?',
        text_fi: 'Kuinka monta tuntia nukuit suurin piirtein viime yönä?',
        is_optional: false,
        min: 0,
        max: 16,
        scale: 5,
        unit: 'h',
        minLabel_en: '',
        maxLabel_en: '',
        minLabel_fi: '',
        maxLabel_fi: '',
        choices_en: [],
        choices_fi: [],
        allowMultiple: false,
        show_if: null,
      },
      {
        type: 'rating',
        text_en: 'How restorative was your sleep overall?',
        text_fi: 'Kuinka palauttavaa unesi oli kokonaisuutena?',
        is_optional: false,
        min: 1,
        max: 5,
        scale: 5,
        unit: '',
        minLabel_en: 'Poor',
        maxLabel_en: 'Restorative',
        minLabel_fi: 'Heikko',
        maxLabel_fi: 'Erittäin palauttava',
        choices_en: [],
        choices_fi: [],
        allowMultiple: false,
        show_if: null,
      },
      {
        type: 'multiple_choice',
        text_en: 'Did you wake up during the night?',
        text_fi: 'Heräilitkö yön aikana?',
        is_optional: false,
        min: 0,
        max: 100,
        scale: 5,
        unit: '',
        minLabel_en: '',
        maxLabel_en: '',
        minLabel_fi: '',
        maxLabel_fi: '',
        choices_en: ['No awakenings', 'Once briefly', 'Several times'],
        choices_fi: ['En heräillyt', 'Kerran lyhyesti', 'Useita kertoja'],
        allowMultiple: false,
        show_if: null,
      },
    ],
  },
  {
    id: 'work-flow',
    badge: 'ESM · Work / Study',
    title_en: 'Focus, Context & Cognitive Load',
    title_fi: 'Keskittyminen, tilanne ja kuormitus',
    desc_en: 'Experience sampling for workplace, academic, or learning studies.',
    desc_fi: 'Kokemusotantakysely työ-, oppimis- tai arkitutkimukseen.',
    triggerType: 'scheduled',
    questions: [
      {
        type: 'multiple_choice',
        text_en: 'What is your primary activity right now?',
        text_fi: 'Mitä teet pääasiassa juuri nyt?',
        is_optional: false,
        min: 0,
        max: 100,
        scale: 5,
        unit: '',
        minLabel_en: '',
        maxLabel_en: '',
        minLabel_fi: '',
        maxLabel_fi: '',
        choices_en: ['Focused work / study', 'Meeting / collaboration', 'Break / rest', 'Leisure / other'],
        choices_fi: ['Keskittymistyö / opiskelu', 'Palaveri / yhteistyö', 'Tauko / lepo', 'Vapaa-aika / muu'],
        allowMultiple: false,
        show_if: null,
      },
      {
        type: 'slider',
        text_en: 'How absorbed and focused are you in what you are doing?',
        text_fi: 'Kuinka syventynyt ja keskittynyt olet tekemiseesi?',
        is_optional: false,
        min: 0,
        max: 100,
        scale: 5,
        unit: '',
        minLabel_en: 'Distracted',
        maxLabel_en: 'Deeply focused',
        minLabel_fi: 'Hajamielinen',
        maxLabel_fi: 'Syvästi keskittynyt',
        choices_en: [],
        choices_fi: [],
        allowMultiple: false,
        show_if: null,
      },
    ],
  },
  {
    id: 'event-diary',
    badge: 'Event-Triggered',
    title_en: 'Momentary Event / Symptom Log',
    title_fi: 'Tapahtuma- tai oirepäiväkirja',
    desc_en: 'Participant-initiated entry whenever a target event occurs.',
    desc_fi: 'Osallistujan itse käynnistämä kirjaus silloin kun tapahtuma ilmenee.',
    triggerType: 'event',
    eventLabel_en: 'Log Event Now',
    eventLabel_fi: 'Kirjaa tapahtuma',
    questions: [
      {
        type: 'rating',
        text_en: 'How intense or notable was this event?',
        text_fi: 'Kuinka voimakas tai merkittävä tämä tilanne oli?',
        is_optional: false,
        min: 1,
        max: 5,
        scale: 5,
        unit: '',
        minLabel_en: 'Mild',
        maxLabel_en: 'Very strong',
        minLabel_fi: 'Lievä',
        maxLabel_fi: 'Erittäin voimakas',
        choices_en: [],
        choices_fi: [],
        allowMultiple: false,
        show_if: null,
      },
      {
        type: 'open_text',
        text_en: 'Briefly describe the situation:',
        text_fi: 'Kuvaile tilannetta lyhyesti:',
        is_optional: false,
        min: 0,
        max: 100,
        scale: 5,
        unit: '',
        minLabel_en: '',
        maxLabel_en: '',
        minLabel_fi: '',
        maxLabel_fi: '',
        choices_en: [],
        choices_fi: [],
        allowMultiple: false,
        show_if: null,
      },
    ],
  },
];

export function evaluateShowIf(
  rule: ShowIfRule | null | undefined,
  questions: BuilderQuestion[],
  previewAnswers: Record<string, PreviewAnswerValue>
): boolean {
  if (!rule) return true;
  const targetQ = questions[rule.question_order];
  if (!targetQ) return true;
  const actual = previewAnswers[targetQ.id];
  if (actual === undefined || actual === null || actual === '') return false;

  const targetNum = Number(rule.value);
  const actualNum = Number(actual);
  switch (rule.operator) {
    case 'eq':
      return String(actual).toLowerCase() === String(rule.value).toLowerCase();
    case 'neq':
      return String(actual).toLowerCase() !== String(rule.value).toLowerCase();
    case 'gte':
      return !isNaN(actualNum) && !isNaN(targetNum) && actualNum >= targetNum;
    case 'lte':
      return !isNaN(actualNum) && !isNaN(targetNum) && actualNum <= targetNum;
    default:
      return true;
  }
}

interface DbQuestionRecord {
  text?: string | null;
  question_type?: string | null;
  options?: {
    is_instruction?: boolean;
    is_optional?: boolean;
    min?: number;
    max?: number;
    scale?: number;
    unit?: string;
    minLabel?: string;
    maxLabel?: string;
    choices?: string[];
    allowMultiple?: boolean;
    show_if?: ShowIfRule | null;
    safety_threshold?: { operator: 'gte' | 'lte'; value: number } | null;
  } | null;
  translations?: {
    fi?: {
      text?: string;
      options?: {
        minLabel?: string;
        maxLabel?: string;
        choices?: string[];
      };
    };
  } | null;
}

export function mapDbQuestionToBuilder(q: DbQuestionRecord): BuilderQuestion {
  const opts = q.options || {};
  const optsFi = q.translations?.fi?.options || {};
  const rawType: BuilderQuestionType = opts.is_instruction
    ? 'instruction'
    : (q.question_type as BuilderQuestionType) || 'open_text';

  return {
    id: uid(),
    type: rawType,
    text_en: q.text || '',
    text_fi: q.translations?.fi?.text || '',
    is_optional: Boolean(opts.is_optional),
    min: opts.min ?? 0,
    max: opts.max ?? (rawType === 'number' ? 24 : 100),
    scale: opts.scale ?? 5,
    unit: opts.unit ?? '',
    minLabel_en: opts.minLabel || '',
    maxLabel_en: opts.maxLabel || '',
    minLabel_fi: optsFi.minLabel || '',
    maxLabel_fi: optsFi.maxLabel || '',
    choices_en: Array.isArray(opts.choices) ? opts.choices : ['', ''],
    choices_fi: Array.isArray(optsFi.choices) ? optsFi.choices : [],
    allowMultiple: Boolean(opts.allowMultiple),
    show_if: opts.show_if || null,
    safety_threshold: opts.safety_threshold || null,
  };
}

export default function SurveyComposer({
  mode,
  studyId,
  existingSurveyId,
  initialData,
}: {
  mode: 'create' | 'edit';
  studyId: string | null;
  existingSurveyId?: string;
  initialData?: {
    title_en: string;
    title_fi: string;
    desc_en: string;
    desc_fi: string;
    triggerType: 'scheduled' | 'event';
    eventLabel_en: string;
    eventLabel_fi: string;
    questions: BuilderQuestion[];
  };
}) {
  const router = useRouter();
  const { toast } = useFeedback();

  const [lang, setLang] = useState<'en' | 'fi'>('en');
  const [titleEn, setTitleEn] = useState(initialData?.title_en || '');
  const [titleFi, setTitleFi] = useState(initialData?.title_fi || '');
  const [descEn, setDescEn] = useState(initialData?.desc_en || '');
  const [descFi, setDescFi] = useState(initialData?.desc_fi || '');
  const [triggerType, setTriggerType] = useState<'scheduled' | 'event'>(
    initialData?.triggerType || 'scheduled'
  );
  const [eventLabelEn, setEventLabelEn] = useState(initialData?.eventLabel_en || '');
  const [eventLabelFi, setEventLabelFi] = useState(initialData?.eventLabel_fi || '');
  const [questions, setQuestions] = useState<BuilderQuestion[]>(initialData?.questions || []);
  const [saving, setSaving] = useState(false);

  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [jsonOpen, setJsonOpen] = useState(false);
  const [jsonInput, setJsonInput] = useState('{\n  "title": "",\n  "description": "",\n  "questions": []\n}');
  const [previewAnswers, setPreviewAnswers] = useState<Record<string, PreviewAnswerValue>>({});

  const addQuestion = (type: BuilderQuestionType) => {
    setQuestions((prev) => [
      ...prev,
      {
        id: uid(),
        type,
        text_en: '',
        text_fi: '',
        is_optional: false,
        min: type === 'likert' || type === 'rating' ? 1 : 0,
        max: type === 'number' ? 24 : 100,
        scale: 5,
        unit: type === 'number' ? 'h' : '',
        minLabel_en: type === 'likert' ? 'Not at all' : type === 'slider' ? 'Low' : '',
        maxLabel_en: type === 'likert' ? 'Very much' : type === 'slider' ? 'High' : '',
        minLabel_fi: type === 'likert' ? 'Ei lainkaan' : type === 'slider' ? 'Matala' : '',
        maxLabel_fi: type === 'likert' ? 'Erittäin paljon' : type === 'slider' ? 'Korkea' : '',
        choices_en: type === 'multiple_choice' ? ['Option 1', 'Option 2'] : [],
        choices_fi: type === 'multiple_choice' ? ['Vaihtoehto 1', 'Vaihtoehto 2'] : [],
        allowMultiple: false,
        show_if: null,
      },
    ]);
  };

  const updateQuestion = (id: string, patch: Partial<BuilderQuestion>) => {
    setQuestions((prev) => prev.map((q) => (q.id === id ? { ...q, ...patch } : q)));
  };

  const remapShowIfAfterReorder = (
    prevList: BuilderQuestion[],
    nextList: BuilderQuestion[]
  ): BuilderQuestion[] => {
    const newIndexById = new Map<string, number>();
    nextList.forEach((q, idx) => newIndexById.set(q.id, idx));
    return nextList.map((q, idx) => {
      if (!q.show_if) return q;
      const oldTarget = prevList[q.show_if.question_order];
      if (!oldTarget) return { ...q, show_if: null };
      const mappedIdx = newIndexById.get(oldTarget.id);
      if (mappedIdx === undefined || mappedIdx >= idx) {
        return { ...q, show_if: null };
      }
      if (mappedIdx === q.show_if.question_order) return q;
      return { ...q, show_if: { ...q.show_if, question_order: mappedIdx } };
    });
  };

  const moveQuestion = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= questions.length) return;
    setQuestions((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, moved);
      return remapShowIfAfterReorder(prev, copy);
    });
  };

  const duplicateQuestion = (index: number) => {
    setQuestions((prev) => {
      const src = prev[index];
      const clone: BuilderQuestion = {
        ...src,
        id: uid(),
        choices_en: [...src.choices_en],
        choices_fi: [...src.choices_fi],
        show_if: src.show_if ? { ...src.show_if } : null,
      };
      const copy = [...prev];
      copy.splice(index + 1, 0, clone);
      return remapShowIfAfterReorder(prev, copy);
    });
  };

  const removeQuestion = (id: string) => {
    setQuestions((prev) => {
      const next = prev.filter((q) => q.id !== id);
      return remapShowIfAfterReorder(prev, next);
    });
  };

  const applyTemplate = (tpl: StarterTemplate) => {
    setTitleEn(tpl.title_en);
    setTitleFi(tpl.title_fi);
    setDescEn(tpl.desc_en);
    setDescFi(tpl.desc_fi);
    setTriggerType(tpl.triggerType);
    setEventLabelEn(tpl.eventLabel_en || '');
    setEventLabelFi(tpl.eventLabel_fi || '');
    setQuestions(tpl.questions.map((q) => ({ ...q, id: uid() })));
    setPreviewAnswers({});
    setTemplatesOpen(false);
    toast(`Loaded starter template "${lang === 'fi' ? tpl.title_fi : tpl.title_en}".`, 'success');
  };

  const handleJsonImport = () => {
    try {
      const parsed = JSON.parse(jsonInput);
      if (parsed.title) setTitleEn(parsed.title);
      if (parsed.title_fi) setTitleFi(parsed.title_fi);
      if (parsed.description) setDescEn(parsed.description);
      if (parsed.description_fi) setDescFi(parsed.description_fi);
      if (Array.isArray(parsed.questions)) {
        setQuestions(parsed.questions.map(mapDbQuestionToBuilder));
      }
      setJsonOpen(false);
      toast('Imported survey from JSON.', 'success');
    } catch {
      toast('Invalid JSON syntax.', 'error');
    }
  };

  const handlePublish = async () => {
    // Support single-language authoring (FI-only, EN-only, or bilingual!)
    const resolvedTitleEn = titleEn.trim() || titleFi.trim();
    const resolvedTitleFi = titleFi.trim() || null;
    const resolvedDescEn = descEn.trim() || descFi.trim() || '';
    const resolvedDescFi = descFi.trim() || null;

    if (!resolvedTitleEn) {
      return toast('Enter a survey title (in Finnish or English).', 'error');
    }
    if (questions.length === 0) {
      return toast('Add at least one question before publishing.', 'error');
    }
    if (!studyId) {
      return toast('Select an active study protocol first.', 'error');
    }

    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      if (!q.text_en.trim() && !q.text_fi.trim()) {
        return toast(`Question #${i + 1} needs a question prompt.`, 'error');
      }
      if (q.type === 'multiple_choice') {
        const validEn = q.choices_en.map((c) => c.trim()).filter(Boolean);
        const validFi = q.choices_fi.map((c) => c.trim()).filter(Boolean);
        if (validEn.length < 2 && validFi.length < 2) {
          return toast(`Question #${i + 1} needs at least 2 answer choices.`, 'error');
        }
      }
      if (q.type === 'slider' || q.type === 'number') {
        if (q.min === '' || q.max === '' || isNaN(Number(q.min)) || isNaN(Number(q.max))) {
          return toast(`Question #${i + 1}: Scale min and max cannot be empty.`, 'error');
        }
        if (Number(q.min) >= Number(q.max)) {
          return toast(`Question #${i + 1}: Scale min must be smaller than max.`, 'error');
        }
      }
      if (q.safety_threshold && (q.safety_threshold.value === '' || isNaN(Number(q.safety_threshold.value)))) {
        return toast(`Question #${i + 1}: Clinical safety trigger value cannot be empty.`, 'error');
      }
    }

    setSaving(true);

    let nextVersion = 1;
    if (mode === 'edit' && existingSurveyId) {
      const { data: prevSurvey } = await supabase
        .from('surveys')
        .select('version')
        .eq('id', existingSurveyId)
        .maybeSingle();
      if (prevSurvey && typeof prevSurvey.version === 'number') {
        nextVersion = prevSurvey.version + 1;
      }
    }

    const resolvedEventEn =
      triggerType === 'event'
        ? eventLabelEn.trim() || eventLabelFi.trim() || resolvedTitleEn
        : null;
    const resolvedEventFi =
      triggerType === 'event' ? eventLabelFi.trim() || resolvedTitleFi : null;

    const { data: surveyRow, error: surveyErr } = await supabase
      .from('surveys')
      .insert([
        {
          study_id: studyId,
          title: resolvedTitleEn,
          description: resolvedDescEn,
          is_active: true,
          version: nextVersion,
          trigger_type: triggerType,
          event_label: resolvedEventEn,
          translations: {
            fi: {
              title: resolvedTitleFi,
              description: resolvedDescFi,
              event_label: resolvedEventFi,
            },
          },
        },
      ])
      .select()
      .single();

    if (surveyErr || !surveyRow) {
      toast(`Failed to save survey: ${surveyErr?.message || 'Unknown error'}`, 'error');
      setSaving(false);
      return;
    }

    const rows = questions.map((q, index) => {
      const dbType = q.type === 'instruction' ? 'open_text' : q.type;
      const baseTextEn = q.text_en.trim() || q.text_fi.trim();
      const baseTextFi = q.text_fi.trim() || null;

      const commonMeta: Record<string, unknown> = {};
      if (q.is_optional) commonMeta.is_optional = true;
      if (q.show_if) commonMeta.show_if = q.show_if;
      if (q.safety_threshold) commonMeta.safety_threshold = q.safety_threshold;

      let optionsEn: Record<string, unknown> | null = null;
      let optionsFi: Record<string, unknown> | null = null;

      if (q.type === 'instruction') {
        optionsEn = { is_instruction: true, ...commonMeta };
        optionsFi = { is_instruction: true };
      } else if (q.type === 'slider') {
        optionsEn = {
          min: Number(q.min),
          max: Number(q.max),
          minLabel: q.minLabel_en || q.minLabel_fi || undefined,
          maxLabel: q.maxLabel_en || q.maxLabel_fi || undefined,
          ...commonMeta,
        };
        optionsFi = {
          min: Number(q.min),
          max: Number(q.max),
          minLabel: q.minLabel_fi || undefined,
          maxLabel: q.maxLabel_fi || undefined,
        };
      } else if (q.type === 'likert' || q.type === 'rating') {
        optionsEn = {
          scale: Number(q.scale) || 5,
          minLabel: q.minLabel_en || q.minLabel_fi || undefined,
          maxLabel: q.maxLabel_en || q.maxLabel_fi || undefined,
          ...commonMeta,
        };
        optionsFi = {
          scale: Number(q.scale) || 5,
          minLabel: q.minLabel_fi || undefined,
          maxLabel: q.maxLabel_fi || undefined,
        };
      } else if (q.type === 'number') {
        optionsEn = {
          min: Number(q.min),
          max: Number(q.max),
          unit: q.unit.trim() || undefined,
          ...commonMeta,
        };
        optionsFi = {
          min: Number(q.min),
          max: Number(q.max),
          unit: q.unit.trim() || undefined,
        };
      } else if (q.type === 'multiple_choice') {
        const cleanEn = q.choices_en.map((c) => c.trim()).filter(Boolean);
        const cleanFi = q.choices_fi.map((c) => c.trim()).filter(Boolean);
        const primaryChoices = cleanEn.length >= 2 ? cleanEn : cleanFi;
        optionsEn = {
          choices: primaryChoices,
          allowMultiple: q.allowMultiple,
          ...commonMeta,
        };
        optionsFi =
          cleanFi.length > 0
            ? {
                choices: cleanFi,
                allowMultiple: q.allowMultiple,
              }
            : null;
      } else {
        optionsEn = Object.keys(commonMeta).length > 0 ? commonMeta : null;
      }

      return {
        survey_id: surveyRow.id,
        question_type: dbType,
        text: baseTextEn,
        options: optionsEn,
        translations: {
          fi: {
            text: baseTextFi,
            options: optionsFi,
          },
        },
        order_index: index,
      };
    });

    const { error: qErr } = await supabase.from('questions').insert(rows);

    if (qErr) {
      // Clean up the newly created empty survey so the prior version stays intact
      await supabase.from('surveys').delete().eq('id', surveyRow.id);
      toast(`Failed to save questions: ${qErr.message}`, 'error');
      setSaving(false);
      return;
    }

    if (mode === 'edit' && existingSurveyId) {
      await supabase.from('surveys').update({ is_active: false }).eq('id', existingSurveyId);
      await supabase
        .from('study_protocols')
        .update({ survey_id: surveyRow.id })
        .eq('survey_id', existingSurveyId);
    }

    setSaving(false);
    void logAudit(studyId, mode === 'edit' ? 'Survey revised (new version)' : 'Survey published', resolvedTitleEn);
    toast(
      mode === 'edit'
        ? 'Published new survey revision and archived prior version.'
        : `Published survey "${resolvedTitleEn}".`,
      'success'
    );
    router.push('/surveys');
  };

  const visiblePreviewQuestions = useMemo(
    () => questions.filter((q) => evaluateShowIf(q.show_if, questions, previewAnswers)),
    [questions, previewAnswers]
  );

  const handleTestOnMe = async () => {
    if (!studyId || !existingSurveyId) {
      toast('Publish the survey first to send a live "Test on me" prompt.', 'info');
      return;
    }
    const { data: testParticipants } = await supabase
      .from('participants')
      .select('id, access_code')
      .eq('study_id', studyId)
      .eq('is_test', true)
      .limit(1);

    const tester = testParticipants?.[0];
    if (!tester) {
      toast('Create a test participant on the Participants page first.', 'info');
      return;
    }
    const nowIso = new Date().toISOString();
    const expiresIso = new Date(Date.now() + 60 * 60_000).toISOString();
    const { error } = await supabase.from('schedules').insert([
      {
        participant_id: tester.id,
        survey_id: existingSurveyId,
        trigger_time: nowIso,
        status: 'pending',
        expiry_minutes: 60,
        expires_at: expiresIso,
      },
    ]);
    if (error) {
      toast(error.message, 'error');
    } else {
      void logAudit(studyId, 'survey.test_on_me', `Queued immediate prompt for ${tester.access_code}`);
      toast(`Test prompt queued for ${tester.access_code}! Open the participant app to answer now.`, 'success');
    }
  };

  return (
    <div className="fade-in">
      {/* Top Action Bar */}
      <header className={styles.topHeader}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
          <Link
            href={mode === 'edit' && existingSurveyId ? `/surveys/${existingSurveyId}` : '/surveys'}
            className="btn"
            aria-label="Back"
          >
            <ArrowLeft size={17} />
          </Link>
          <div>
            <h1 style={{ margin: 0, fontSize: 'var(--text-2xl)' }}>
              {mode === 'edit' ? 'Edit Survey Instrument' : 'Survey Studio'}
            </h1>
            <span style={{ fontSize: 'var(--text-sm)', color: 'var(--foreground-muted)' }}>
              Author in Finnish, English, or both — preview live on mobile as you build
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
          <button type="button" className="btn" onClick={() => setTemplatesOpen(true)}>
            <Sparkles size={16} style={{ color: 'var(--accent-sage-deep)' }} />
            <span>Starter Templates</span>
          </button>
          <button type="button" className="btn" onClick={() => setJsonOpen(true)}>
            <FileJson size={16} />
            <span>JSON Import</span>
          </button>
          <button type="button" className="btn btn-primary" onClick={handlePublish} disabled={saving}>
            <Save size={16} />
            <span>{saving ? 'Publishing...' : mode === 'edit' ? 'Publish Revision' : 'Publish Survey'}</span>
          </button>
        </div>
      </header>

      {/* Two-Column Studio Workspace: Left Editor + Right Sticky Phone Preview */}
      <div className={styles.studioGrid}>
        {/* Left Column: Builder */}
        <div className={styles.editorCol}>
          {/* Language Switcher Bar */}
          <div className={`bento-card ${styles.langBar}`}>
            <span style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--foreground-muted)' }}>
              Editing &amp; Preview Language:
            </span>
            <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
              <button
                type="button"
                className={`btn ${lang === 'fi' ? 'btn-primary' : ''}`}
                style={{ padding: 'var(--space-2) var(--space-4)', fontSize: 'var(--text-sm)' }}
                onClick={() => setLang('fi')}
              >
                FI · Suomi
              </button>
              <button
                type="button"
                className={`btn ${lang === 'en' ? 'btn-primary' : ''}`}
                style={{ padding: 'var(--space-2) var(--space-4)', fontSize: 'var(--text-sm)' }}
                onClick={() => setLang('en')}
              >
                EN · English
              </button>
            </div>
          </div>

          {/* Metadata Card */}
          <InfoGuide
            storageKey="survey_composer"
            title="Choosing Question Types & Conditional Logic (Show If)"
            summary="Keep EMA check-ins short (under 90 seconds) so participants stay engaged over multi-week studies. Use the live phone preview on the right to test your questions as you build."
            examples={[
              {
                label: 'Slider (0–100 VAS)',
                text: 'Best for continuous states like mood, energy, pain, or fatigue. Gives fine-grained numeric data ideal for longitudinal graphs and multilevel modeling.',
              },
              {
                label: 'Likert (1–5 / 1–7)',
                text: 'Best for agreement or validated short-form scales (e.g., "Right now I feel stressed: 1 Strongly disagree → 5 Strongly agree").',
              },
              {
                label: 'Conditional "Show If"',
                text: 'Keep surveys short by showing follow-ups only when relevant — e.g. only ask "What caused your stress?" if Stress ≥ 4.',
              },
            ]}
          />

          <section className={`bento-card ${styles.card}`}>
            <h2 className={styles.cardTitle}>Survey Details ({lang.toUpperCase()})</h2>

            <div className={styles.field}>
              <label>Title</label>
              <input
                className="ema-input"
                placeholder={
                  lang === 'fi'
                    ? 'esim. Päivittäinen hyvinvointikysely'
                    : 'e.g. Daily Wellbeing Check-in'
                }
                value={lang === 'en' ? titleEn : titleFi}
                onChange={(e) =>
                  lang === 'en' ? setTitleEn(e.target.value) : setTitleFi(e.target.value)
                }
              />
            </div>

            <div className={styles.field}>
              <label>Description / Participant Instructions (optional)</label>
              <textarea
                className="ema-textarea"
                rows={2}
                placeholder={
                  lang === 'fi'
                    ? 'Lyhyt ohje osallistujalle kyselyn alussa...'
                    : 'Brief instructions shown at the top of the questionnaire...'
                }
                value={lang === 'en' ? descEn : descFi}
                onChange={(e) =>
                  lang === 'en' ? setDescEn(e.target.value) : setDescFi(e.target.value)
                }
              />
            </div>

            <div className={styles.row2}>
              <div className={styles.field}>
                <label>Delivery Trigger</label>
                <select
                  className="ema-select"
                  value={triggerType}
                  onChange={(e) => setTriggerType(e.target.value as 'scheduled' | 'event')}
                >
                  <option value="scheduled">Scheduled (automatic or timed prompts)</option>
                  <option value="event">Self-Initiated Button (participant logs event anytime)</option>
                </select>
              </div>

              {triggerType === 'event' && (
                <div className={styles.field}>
                  <label>Home Screen Button Text ({lang.toUpperCase()})</label>
                  <input
                    className="ema-input"
                    placeholder={lang === 'fi' ? 'esim. Kirjaa tapahtuma' : 'e.g. Log Event Now'}
                    value={lang === 'en' ? eventLabelEn : eventLabelFi}
                    onChange={(e) =>
                      lang === 'en'
                        ? setEventLabelEn(e.target.value)
                        : setEventLabelFi(e.target.value)
                    }
                  />
                </div>
              )}
            </div>
          </section>

          {/* Questions Card */}
          <section className={`bento-card ${styles.card}`}>
            <div className={styles.paletteHeader}>
              <h2 className={styles.cardTitle} style={{ margin: 0 }}>
                Questions ({questions.length})
              </h2>
              <div className={styles.typeButtons}>
                <button type="button" className="btn" onClick={() => addQuestion('slider')}>
                  <Plus size={14} /> Slider (0–100)
                </button>
                <button type="button" className="btn" onClick={() => addQuestion('likert')}>
                  <Plus size={14} /> Likert (1–5 / 1–7)
                </button>
                <button type="button" className="btn" onClick={() => addQuestion('multiple_choice')}>
                  <Plus size={14} /> Choice
                </button>
                <button type="button" className="btn" onClick={() => addQuestion('number')}>
                  <Plus size={14} /> Number + Unit
                </button>
                <button type="button" className="btn" onClick={() => addQuestion('rating')}>
                  <Plus size={14} /> Quick Rating
                </button>
                <button type="button" className="btn" onClick={() => addQuestion('open_text')}>
                  <Plus size={14} /> Open Text
                </button>
                <button type="button" className="btn" onClick={() => addQuestion('instruction')}>
                  <Plus size={14} /> Section Note
                </button>
              </div>
            </div>

            {questions.length === 0 ? (
              <div className={styles.emptyBox}>
                <p style={{ margin: '0 0 var(--space-3)' }}>
                  Start from scratch using the question types above, or pick a ready-made EMA template.
                </p>
                <button type="button" className="btn btn-primary" onClick={() => setTemplatesOpen(true)}>
                  <Sparkles size={15} /> Browse Starter Templates
                </button>
              </div>
            ) : (
              <div className={styles.qList}>
                {questions.map((q, idx) => (
                  <div key={q.id} className={styles.qCard}>
                    {/* Question Toolbar */}
                    <div className={styles.qToolbar}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                        <span className="count-circle">{idx + 1}</span>
                        <select
                          className="ema-select"
                          style={{ width: 'auto', paddingBlock: 'var(--space-1)', paddingInlineStart: 'var(--space-3)', fontSize: 'var(--text-sm)' }}
                          value={q.type}
                          onChange={(e) =>
                            updateQuestion(q.id, { type: e.target.value as BuilderQuestionType })
                          }
                        >
                          <option value="slider">Slider (VAS)</option>
                          <option value="likert">Likert Scale</option>
                          <option value="multiple_choice">Multiple Choice</option>
                          <option value="number">Numeric Input</option>
                          <option value="rating">Quick 1–5 Rating</option>
                          <option value="open_text">Open Text</option>
                          <option value="instruction">Instruction / Stem</option>
                        </select>

                        {q.type !== 'instruction' && (
                          <label className={styles.inlineToggle}>
                            <input
                              type="checkbox"
                              checked={!q.is_optional}
                              onChange={(e) =>
                                updateQuestion(q.id, { is_optional: !e.target.checked })
                              }
                            />
                            <span>Required</span>
                          </label>
                        )}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-1)' }}>
                        <button
                          type="button"
                          className={styles.miniIconBtn}
                          onClick={() => moveQuestion(idx, -1)}
                          disabled={idx === 0}
                          title="Move up"
                          aria-label="Move question up"
                        >
                          <ArrowUp size={15} />
                        </button>
                        <button
                          type="button"
                          className={styles.miniIconBtn}
                          onClick={() => moveQuestion(idx, 1)}
                          disabled={idx === questions.length - 1}
                          title="Move down"
                          aria-label="Move question down"
                        >
                          <ArrowDown size={15} />
                        </button>
                        <button
                          type="button"
                          className={styles.miniIconBtn}
                          onClick={() => duplicateQuestion(idx)}
                          title="Duplicate question"
                          aria-label="Duplicate question"
                        >
                          <Copy size={15} />
                        </button>
                        <button
                          type="button"
                          className={`${styles.miniIconBtn} ${styles.dangerIcon}`}
                          onClick={() => removeQuestion(q.id)}
                          title="Delete question"
                          aria-label="Delete question"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>

                    {/* Question Prompt */}
                    <input
                      className="ema-input"
                      style={{ background: 'var(--surface)' }}
                      placeholder={
                        lang === 'fi'
                          ? 'Kirjoita kysymys suomeksi...'
                          : 'Enter question prompt...'
                      }
                      value={lang === 'en' ? q.text_en : q.text_fi}
                      onChange={(e) =>
                        lang === 'en'
                          ? updateQuestion(q.id, { text_en: e.target.value })
                          : updateQuestion(q.id, { text_fi: e.target.value })
                      }
                    />

                    {/* Type-Specific Settings */}
                    {q.type === 'slider' && (
                      <div className={styles.row4}>
                        <div className={styles.field}>
                          <label>Min</label>
                          <input
                            type="number"
                            className="ema-input"
                            style={{
                              background: 'var(--surface)',
                              borderColor: q.min === '' ? 'var(--danger)' : undefined,
                            }}
                            value={q.min}
                            onChange={(e) =>
                              updateQuestion(q.id, {
                                min: e.target.value === '' ? '' : Number(e.target.value),
                              })
                            }
                          />
                        </div>
                        <div className={styles.field}>
                          <label>Max</label>
                          <input
                            type="number"
                            className="ema-input"
                            style={{
                              background: 'var(--surface)',
                              borderColor: q.max === '' ? 'var(--danger)' : undefined,
                            }}
                            value={q.max}
                            onChange={(e) =>
                              updateQuestion(q.id, {
                                max: e.target.value === '' ? '' : Number(e.target.value),
                              })
                            }
                          />
                        </div>
                        <div className={styles.field}>
                          <label>Left Anchor ({lang.toUpperCase()})</label>
                          <input
                            className="ema-input"
                            style={{ background: 'var(--surface)' }}
                            placeholder={lang === 'fi' ? 'esim. Ei lainkaan' : 'e.g. Not at all'}
                            value={lang === 'en' ? q.minLabel_en : q.minLabel_fi}
                            onChange={(e) =>
                              lang === 'en'
                                ? updateQuestion(q.id, { minLabel_en: e.target.value })
                                : updateQuestion(q.id, { minLabel_fi: e.target.value })
                            }
                          />
                        </div>
                        <div className={styles.field}>
                          <label>Right Anchor ({lang.toUpperCase()})</label>
                          <input
                            className="ema-input"
                            style={{ background: 'var(--surface)' }}
                            placeholder={lang === 'fi' ? 'esim. Erittäin paljon' : 'e.g. Extremely'}
                            value={lang === 'en' ? q.maxLabel_en : q.maxLabel_fi}
                            onChange={(e) =>
                              lang === 'en'
                                ? updateQuestion(q.id, { maxLabel_en: e.target.value })
                                : updateQuestion(q.id, { maxLabel_fi: e.target.value })
                            }
                          />
                        </div>
                      </div>
                    )}

                    {(q.type === 'likert' || q.type === 'rating') && (
                      <div className={styles.row3}>
                        <div className={styles.field}>
                          <label>Points</label>
                          <select
                            className="ema-select"
                            style={{ backgroundColor: 'var(--surface)' }}
                            value={q.scale}
                            onChange={(e) => updateQuestion(q.id, { scale: Number(e.target.value) })}
                          >
                            <option value={5}>1 – 5 Scale</option>
                            <option value={7}>1 – 7 Scale</option>
                            <option value={4}>1 – 4 Scale</option>
                            <option value={10}>1 – 10 Scale</option>
                          </select>
                        </div>
                        <div className={styles.field}>
                          <label>Low Label ({lang.toUpperCase()})</label>
                          <input
                            className="ema-input"
                            style={{ background: 'var(--surface)' }}
                            placeholder={lang === 'fi' ? 'Täysin eri mieltä' : 'Strongly disagree'}
                            value={lang === 'en' ? q.minLabel_en : q.minLabel_fi}
                            onChange={(e) =>
                              lang === 'en'
                                ? updateQuestion(q.id, { minLabel_en: e.target.value })
                                : updateQuestion(q.id, { minLabel_fi: e.target.value })
                            }
                          />
                        </div>
                        <div className={styles.field}>
                          <label>High Label ({lang.toUpperCase()})</label>
                          <input
                            className="ema-input"
                            style={{ background: 'var(--surface)' }}
                            placeholder={lang === 'fi' ? 'Täysin samaa mieltä' : 'Strongly agree'}
                            value={lang === 'en' ? q.maxLabel_en : q.maxLabel_fi}
                            onChange={(e) =>
                              lang === 'en'
                                ? updateQuestion(q.id, { maxLabel_en: e.target.value })
                                : updateQuestion(q.id, { maxLabel_fi: e.target.value })
                            }
                          />
                        </div>
                      </div>
                    )}

                    {q.type === 'number' && (
                      <div className={styles.row3}>
                        <div className={styles.field}>
                          <label>Min</label>
                          <input
                            type="number"
                            className="ema-input"
                            style={{
                              background: 'var(--surface)',
                              borderColor: q.min === '' ? 'var(--danger)' : undefined,
                            }}
                            value={q.min}
                            onChange={(e) =>
                              updateQuestion(q.id, {
                                min: e.target.value === '' ? '' : Number(e.target.value),
                              })
                            }
                          />
                        </div>
                        <div className={styles.field}>
                          <label>Max</label>
                          <input
                            type="number"
                            className="ema-input"
                            style={{
                              background: 'var(--surface)',
                              borderColor: q.max === '' ? 'var(--danger)' : undefined,
                            }}
                            value={q.max}
                            onChange={(e) =>
                              updateQuestion(q.id, {
                                max: e.target.value === '' ? '' : Number(e.target.value),
                              })
                            }
                          />
                        </div>
                        <div className={styles.field}>
                          <label>Unit (optional)</label>
                          <input
                            className="ema-input"
                            style={{ background: 'var(--surface)' }}
                            placeholder="e.g. h, min, steps"
                            value={q.unit}
                            onChange={(e) => updateQuestion(q.id, { unit: e.target.value })}
                          />
                        </div>
                      </div>
                    )}

                    {q.type === 'multiple_choice' && (
                      <div className={styles.choicesBox}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--foreground-muted)' }}>
                            Choices ({lang.toUpperCase()})
                          </span>
                          <label className={styles.inlineToggle}>
                            <input
                              type="checkbox"
                              checked={q.allowMultiple}
                              onChange={(e) =>
                                updateQuestion(q.id, { allowMultiple: e.target.checked })
                              }
                            />
                            <span>Allow selecting multiple</span>
                          </label>
                        </div>

                        {(lang === 'en' ? q.choices_en : q.choices_fi).map((choice, cIdx) => (
                          <div key={cIdx} style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
                            <input
                              className="ema-input"
                              style={{ background: 'var(--surface)', padding: 'var(--space-2) var(--space-3)' }}
                              placeholder={`Option ${cIdx + 1}`}
                              value={choice}
                              onChange={(e) => {
                                const list = [...(lang === 'en' ? q.choices_en : q.choices_fi)];
                                list[cIdx] = e.target.value;
                                updateQuestion(
                                  q.id,
                                  lang === 'en' ? { choices_en: list } : { choices_fi: list }
                                );
                              }}
                            />
                            <button
                              type="button"
                              className={styles.miniIconBtn}
                              aria-label="Remove option"
                              onClick={() => {
                                const list = (lang === 'en' ? q.choices_en : q.choices_fi).filter(
                                  (_, i) => i !== cIdx
                                );
                                updateQuestion(
                                  q.id,
                                  lang === 'en' ? { choices_en: list } : { choices_fi: list }
                                );
                              }}
                            >
                              <X size={14} />
                            </button>
                          </div>
                        ))}

                        <button
                          type="button"
                          className="btn"
                          style={{ alignSelf: 'flex-start', padding: 'var(--space-1) var(--space-3)', fontSize: 'var(--text-sm)' }}
                          onClick={() => {
                            const list = [...(lang === 'en' ? q.choices_en : q.choices_fi), ''];
                            updateQuestion(
                              q.id,
                              lang === 'en' ? { choices_en: list } : { choices_fi: list }
                            );
                          }}
                        >
                          <Plus size={13} /> Add Option
                        </button>
                      </div>
                    )}

                    {/* Clinical Safety Trigger (SI / Distress threshold) */}
                    {['slider', 'likert', 'rating', 'number'].includes(q.type) && (
                      <div className={styles.branchRow} style={{ marginTop: 'var(--space-2)' }}>
                        <label className={styles.inlineToggle}>
                          <input
                            type="checkbox"
                            checked={Boolean(q.safety_threshold)}
                            onChange={(e) =>
                              updateQuestion(q.id, {
                                safety_threshold: e.target.checked
                                  ? { operator: 'gte', value: q.type === 'slider' ? 80 : 5 }
                                  : null,
                              })
                            }
                          />
                          <span>Clinical safety trigger (crisis popup / alert)</span>
                        </label>
                        {q.safety_threshold && (
                          <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center', marginTop: 'var(--space-2)' }}>
                            <select
                              className="ema-select"
                              style={{ width: 'auto', paddingBlock: 'var(--space-1)', paddingInlineStart: 'var(--space-2)', fontSize: 'var(--text-sm)' }}
                              value={q.safety_threshold.operator}
                              onChange={(e) =>
                                updateQuestion(q.id, {
                                  safety_threshold: {
                                    operator: e.target.value as 'gte' | 'lte',
                                    value: q.safety_threshold?.value ?? 5,
                                  },
                                })
                              }
                            >
                              <option value="gte">is ≥</option>
                              <option value="lte">is ≤</option>
                            </select>
                            <input
                              type="number"
                              className="ema-input"
                              style={{
                                width: 90,
                                padding: 'var(--space-1) var(--space-2)',
                                fontSize: 'var(--text-sm)',
                                borderColor: q.safety_threshold.value === '' ? 'var(--danger)' : undefined,
                              }}
                              value={q.safety_threshold.value}
                              onChange={(e) =>
                                updateQuestion(q.id, {
                                  safety_threshold: {
                                    operator: q.safety_threshold?.operator ?? 'gte',
                                    value: e.target.value === '' ? '' : Number(e.target.value),
                                  },
                                })
                              }
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {/* Conditional Skip Logic (Show If) */}
                    {idx > 0 && (
                      <div className={styles.branchRow}>
                        <label className={styles.inlineToggle}>
                          <input
                            type="checkbox"
                            checked={Boolean(q.show_if)}
                            onChange={(e) =>
                              updateQuestion(q.id, {
                                show_if: e.target.checked
                                  ? { question_order: 0, operator: 'gte', value: 4 }
                                  : null,
                              })
                            }
                          />
                          <GitBranch size={13} />
                          <span>Conditional visibility (Show if...)</span>
                        </label>

                        {q.show_if && (
                          <div className={styles.branchControls}>
                            <span>Question</span>
                            <select
                              className="ema-select"
                              style={{ width: 'auto', paddingBlock: 'var(--space-1)', paddingInlineStart: 'var(--space-2)', fontSize: 'var(--text-sm)', backgroundColor: 'var(--surface)' }}
                              value={q.show_if.question_order}
                              onChange={(e) =>
                                updateQuestion(q.id, {
                                  show_if: { ...q.show_if!, question_order: Number(e.target.value) },
                                })
                              }
                            >
                              {questions.slice(0, idx).map((prevQ, pIdx) => (
                                <option key={prevQ.id} value={pIdx}>
                                  #{pIdx + 1} {(prevQ.text_en || prevQ.text_fi || 'Untitled').slice(0, 26)}
                                </option>
                              ))}
                            </select>
                            <select
                              className="ema-select"
                              style={{ width: 'auto', paddingBlock: 'var(--space-1)', paddingInlineStart: 'var(--space-2)', fontSize: 'var(--text-sm)', backgroundColor: 'var(--surface)' }}
                              value={q.show_if.operator}
                              onChange={(e) =>
                                updateQuestion(q.id, {
                                  show_if: { ...q.show_if!, operator: e.target.value as ShowIfRule['operator'] },
                                })
                              }
                            >
                              <option value="eq">equals (=)</option>
                              <option value="neq">not equal (≠)</option>
                              <option value="gte">at least (≥)</option>
                              <option value="lte">at most (≤)</option>
                            </select>
                            <input
                              className="ema-input"
                              style={{ width: '110px', padding: 'var(--space-1) var(--space-2)', fontSize: 'var(--text-sm)', background: 'var(--surface)' }}
                              placeholder="value"
                              value={q.show_if.value}
                              onChange={(e) => {
                                const raw = e.target.value;
                                const asNum = Number(raw);
                                updateQuestion(q.id, {
                                  show_if: {
                                    ...q.show_if!,
                                    value: raw !== '' && !isNaN(asNum) ? asNum : raw,
                                  },
                                });
                              }}
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Live Interactive Mobile Phone Preview */}
        <aside className={styles.previewCol} aria-label="Live mobile preview">
          <div className={styles.phoneFrame}>
            <div className={styles.phoneTopBar}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <Smartphone size={14} style={{ color: 'var(--accent-sage-deep)' }} />
                <span style={{ fontSize: 'var(--text-xs)', fontWeight: 700, letterSpacing: '0.04em' }}>
                  LIVE PREVIEW ({lang.toUpperCase()})
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                {existingSurveyId && (
                  <button
                    type="button"
                    onClick={handleTestOnMe}
                    style={{
                      background: 'var(--accent-sage-deep)',
                      color: 'var(--primitive-white)',
                      border: 'none',
                      borderRadius: 'var(--radius-full)',
                      padding: 'var(--space-1) var(--space-2)',
                      fontSize: 'var(--text-xs)',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Test on me
                  </button>
                )}
                {Object.keys(previewAnswers).length > 0 && (
                  <button
                    type="button"
                    onClick={() => setPreviewAnswers({})}
                    style={{
                      background: 'none',
                      border: 'none',
                      fontSize: 'var(--text-xs)',
                      color: 'var(--foreground-muted)',
                      cursor: 'pointer',
                      textDecoration: 'underline',
                    }}
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            <div className={styles.phoneCanvas}>
              <div className={styles.phoneSurveyTitle}>
                {(lang === 'fi' ? titleFi || titleEn : titleEn || titleFi) || 'Untitled Survey'}
              </div>
              {(lang === 'fi' ? descFi || descEn : descEn || descFi) && (
                <div className={styles.phoneDesc}>
                  {lang === 'fi' ? descFi || descEn : descEn || descFi}
                </div>
              )}

              {visiblePreviewQuestions.length === 0 ? (
                <div style={{ textAlign: 'center', padding: 'var(--space-8) var(--space-2)', color: 'var(--primitive-ink-muted)', fontSize: 'var(--text-sm)' }}>
                  Questions will appear here as you add them.
                </div>
              ) : (
                visiblePreviewQuestions.map((q, vIdx) => {
                  const prompt =
                    (lang === 'fi' ? q.text_fi || q.text_en : q.text_en || q.text_fi) ||
                    `Question ${vIdx + 1}`;
                  const minLbl = lang === 'fi' ? q.minLabel_fi || q.minLabel_en : q.minLabel_en || q.minLabel_fi;
                  const maxLbl = lang === 'fi' ? q.maxLabel_fi || q.maxLabel_en : q.maxLabel_en || q.maxLabel_fi;
                  const val = previewAnswers[q.id];

                  if (q.type === 'instruction') {
                    return (
                      <div key={q.id} style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--foreground-secondary)', padding: 'var(--space-1) 0' }}>
                        {prompt}
                      </div>
                    );
                  }

                  return (
                    <div key={q.id} className={styles.phoneQuestionCard}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 'var(--space-1)' }}>
                        <span style={{ fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--primitive-sage-700)', textTransform: 'uppercase' }}>
                          Q{vIdx + 1} {q.is_optional ? '· Optional' : ''}
                        </span>
                        {q.show_if && (
                          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--primitive-sage-700)', fontWeight: 700 }}>
                            Conditional
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: 'var(--text-md)', fontWeight: 600, color: 'var(--primitive-obsidian)', marginBottom: 'var(--space-3)' }}>
                        {resolvePreviewPiping(prompt, questions, previewAnswers)}
                      </div>

                      {q.type === 'slider' && (
                        <div>
                          <input
                            type="range"
                            min={q.min === '' ? 0 : q.min}
                            max={q.max === '' ? 100 : q.max}
                            value={val ?? Math.round(((q.min === '' ? 0 : q.min) + (q.max === '' ? 100 : q.max)) / 2)}
                            onChange={(e) =>
                              setPreviewAnswers((p) => ({ ...p, [q.id]: Number(e.target.value) }))
                            }
                            style={{ width: '100%', accentColor: 'var(--primitive-sage-500)' }}
                          />
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-xs)', color: 'var(--primitive-ink-muted)' }}>
                            <span>{minLbl || q.min}</span>
                            <strong style={{ color: 'var(--primitive-obsidian)' }}>{val ?? '—'}</strong>
                            <span>{maxLbl || q.max}</span>
                          </div>
                        </div>
                      )}

                      {(q.type === 'likert' || q.type === 'rating') && (
                        <div>
                          <div style={{ display: 'flex', gap: 'var(--space-1)' }}>
                            {Array.from({ length: q.scale || 5 }, (_, i) => i + 1).map((n) => (
                              <button
                                key={n}
                                type="button"
                                onClick={() => setPreviewAnswers((p) => ({ ...p, [q.id]: n }))}
                                style={{
                                  flex: 1,
                                  padding: 'var(--space-2) 0',
                                  borderRadius: '10px',
                                  border: '1px solid var(--primitive-line)',
                                  background: val === n ? 'var(--primitive-obsidian)' : 'var(--primitive-mist)',
                                  color: val === n ? 'var(--primitive-white)' : 'var(--primitive-obsidian)',
                                  fontWeight: 700,
                                  fontSize: 'var(--text-sm)',
                                  cursor: 'pointer',
                                }}
                              >
                                {n}
                              </button>
                            ))}
                          </div>
                          {(minLbl || maxLbl) && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-xs)', color: 'var(--primitive-ink-muted)', marginTop: 'var(--space-1)' }}>
                              <span>{minLbl}</span>
                              <span>{maxLbl}</span>
                            </div>
                          )}
                        </div>
                      )}

                      {q.type === 'number' && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                          <input
                            type="number"
                            min={q.min}
                            max={q.max}
                            placeholder={`${q.min}–${q.max}`}
                            value={val ?? ''}
                            onChange={(e) =>
                              setPreviewAnswers((p) => ({ ...p, [q.id]: Number(e.target.value) }))
                            }
                            style={{
                              flex: 1,
                              padding: 'var(--space-2) var(--space-3)',
                              borderRadius: '10px',
                              border: '1px solid var(--primitive-line)',
                              background: 'var(--primitive-mist)',
                              fontSize: 'var(--text-sm)',
                            }}
                          />
                          {q.unit && (
                            <span style={{ fontSize: 'var(--text-sm)', fontWeight: 700, color: 'var(--primitive-sage-700)' }}>
                              {q.unit}
                            </span>
                          )}
                        </div>
                      )}

                      {q.type === 'multiple_choice' && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
                          {(
                            (lang === 'fi' && q.choices_fi.some(Boolean)
                              ? q.choices_fi
                              : q.choices_en.some(Boolean)
                              ? q.choices_en
                              : q.choices_fi
                            ).filter(Boolean)
                          ).map((opt, oIdx) => {
                            const selected = val === opt;
                            return (
                              <button
                                key={oIdx}
                                type="button"
                                onClick={() => setPreviewAnswers((p) => ({ ...p, [q.id]: opt }))}
                                style={{
                                  textAlign: 'left',
                                  padding: 'var(--space-2) var(--space-3)',
                                  borderRadius: '10px',
                                  border: '1px solid var(--primitive-line)',
                                  background: selected ? 'var(--primitive-obsidian)' : 'var(--primitive-mist)',
                                  color: selected ? 'var(--primitive-white)' : 'var(--primitive-obsidian)',
                                  fontSize: 'var(--text-sm)',
                                  fontWeight: 500,
                                  cursor: 'pointer',
                                }}
                              >
                                {opt}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {q.type === 'open_text' && (
                        <textarea
                          rows={2}
                          placeholder={lang === 'fi' ? 'Kirjoita vastaus...' : 'Type response...'}
                          value={val ?? ''}
                          onChange={(e) =>
                            setPreviewAnswers((p) => ({ ...p, [q.id]: e.target.value }))
                          }
                          style={{
                            width: '100%',
                            padding: 'var(--space-2) var(--space-3)',
                            borderRadius: '10px',
                            border: '1px solid var(--primitive-line)',
                            background: 'var(--primitive-mist)',
                            fontSize: 'var(--text-sm)',
                            fontFamily: 'inherit',
                          }}
                        />
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </aside>
      </div>

      {/* Starter Templates Modal */}
      <Modal
        open={templatesOpen}
        onClose={() => setTemplatesOpen(false)}
        title="Universal EMA Starter Templates"
        subtitle="Load a ready-to-customize bilingual questionnaire in one click."
        maxWidth="640px"
      >
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: 'var(--space-4)' }}>
          {STARTER_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => applyTemplate(tpl)}
              className="bento-card"
              style={{
                textAlign: 'left',
                padding: 'var(--space-5)',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: 'var(--space-2)',
              }}
            >
              <span className="code-chip" style={{ alignSelf: 'flex-start', fontSize: 'var(--text-xs)' }}>
                {tpl.badge}
              </span>
              <div style={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: 'var(--text-base)', color: 'var(--foreground)' }}>
                {lang === 'fi' ? tpl.title_fi : tpl.title_en}
              </div>
              <div style={{ fontSize: 'var(--text-sm)', color: 'var(--foreground-muted)', lineHeight: 1.45 }}>
                {lang === 'fi' ? tpl.desc_fi : tpl.desc_en}
              </div>
              <span style={{ marginTop: 'auto', paddingTop: 'var(--space-2)', fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--accent-sage-deep)' }}>
                Use template ({tpl.questions.length} items) →
              </span>
            </button>
          ))}
        </div>
      </Modal>

      {/* JSON Import Modal */}
      <Modal
        open={jsonOpen}
        onClose={() => setJsonOpen(false)}
        title="Import Questionnaire JSON"
        subtitle="Paste an EMA Hub survey specification."
        maxWidth="560px"
      >
        <textarea
          className="ema-textarea"
          style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--text-sm)', minHeight: '220px', marginBottom: 'var(--space-4)' }}
          value={jsonInput}
          onChange={(e) => setJsonInput(e.target.value)}
        />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
          <button type="button" className="btn" onClick={() => setJsonOpen(false)}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={handleJsonImport}>
            Import JSON
          </button>
        </div>
      </Modal>
    </div>
  );
}
