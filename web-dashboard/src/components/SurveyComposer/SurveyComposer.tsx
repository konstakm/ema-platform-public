'use client';

import { logAudit } from '@/utils/audit';
import { answerMatches, ruleProblem, sourceChoices, type ShowIfRule } from '@/utils/showIf';
import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Copy,
  Trash2,
  Plus,
  FileJson,
  Sparkles,
  GitBranch,
  Smartphone,
  X,
  GripVertical,
} from 'lucide-react';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
  arrayMove,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { supabase } from '@/utils/supabase';
import { useFeedback, Modal } from '@/components/UI/FeedbackProvider';
import { InfoGuide } from '@/components/UI/InfoGuide';
import { PublishBar } from './PublishBar';
import { StudyPath, StudyPathView } from '@/components/Scheduling/StudyPath';
import { useStudy } from '@/components/StudyContext/StudyContext';
import { SegmentedControl } from '@/components/UI/SegmentedControl';
import { Switch } from '@/components/UI/Switch';
import { SelectField } from '@/components/UI/SelectField';
import { STARTER_TEMPLATES, type StarterTemplate } from './starterTemplates';
import styles from './SurveyComposer.module.css';

export type BuilderQuestionType =
  | 'slider'
  | 'likert'
  | 'multiple_choice'
  | 'number'
  | 'rating'
  | 'open_text'
  | 'instruction';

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


const uid = () => Math.random().toString(36).slice(2, 10);

type Lang = 'en' | 'fi';
type LangField = 'text' | 'minLabel' | 'maxLabel';

/** Text input bound to the `<field>_<lang>` property of a question. */
function LangInput({ q, field, lang, onPatch, ...rest }: {
  q: BuilderQuestion;
  field: LangField;
  lang: Lang;
  onPatch: (patch: Partial<BuilderQuestion>) => void;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const key = `${field}_${lang}` as const;
  return (
    <input
      className="ema-input"
      style={{ background: 'var(--surface)' }}
      value={q[key]}
      onChange={(e) => onPatch({ [key]: e.target.value })}
      {...rest}
    />
  );
}

/** Numeric min/max input; empty string is allowed and flagged. */
function NumInput({ q, field, onPatch, id }: {
  q: BuilderQuestion;
  field: 'min' | 'max';
  onPatch: (patch: Partial<BuilderQuestion>) => void;
  id: string;
}) {
  return (
    <input
      id={id}
      type="number"
      className="ema-input"
      style={{ background: 'var(--surface)', borderColor: q[field] === '' ? 'var(--danger)' : undefined }}
      value={q[field]}
      onChange={(e) => onPatch({ [field]: e.target.value === '' ? '' : Number(e.target.value) })}
    />
  );
}

/** The choice list the preview shows in one language, falling back to the other. */
function shownChoices(q: BuilderQuestion, lang: 'en' | 'fi'): string[] {
  const [first, second] = lang === 'fi' ? [q.choices_fi, q.choices_en] : [q.choices_en, q.choices_fi];
  return first.some(Boolean) ? first : second;
}

/** A new condition that can actually be met by the source question's kind of answer. */
function defaultRule(source: BuilderQuestion, questionOrder: number): ShowIfRule {
  const rule = (operator: ShowIfRule['operator'], value: ShowIfRule['value']) => ({ question_order: questionOrder, operator, value });
  if (source.type === 'multiple_choice') return rule('eq', sourceChoices(source)[0] ?? '');
  if (source.type === 'likert' || source.type === 'rating') return rule('gte', Math.min(4, Number(source.scale) || 5));
  if (source.type === 'slider' || source.type === 'number') {
    return rule('gte', Math.round((Number(source.min) + Number(source.max)) / 2));
  }
  return rule('neq', ''); // text: shown once anything is written
}

function evaluateShowIf(
  rule: ShowIfRule | null | undefined,
  questions: BuilderQuestion[],
  previewAnswers: Record<string, PreviewAnswerValue>,
  lang: 'en' | 'fi'
): boolean {
  if (!rule) return true;
  const source = questions[rule.question_order];
  if (!source) return true;
  return answerMatches(rule, previewAnswers[source.id], shownChoices(source, lang), shownChoices(source, 'en'));
}

/** What the answer is compared with: one of the choices, a number, or text. */
function ConditionValue({ source, value, onChange }: { source?: BuilderQuestion; value: string | number; onChange: (value: string | number) => void }) {
  if (source?.type === 'multiple_choice') {
    const choices = [...new Set(sourceChoices(source))];
    const current = choices.find((c) => c.toLowerCase() === String(value).toLowerCase()) ?? '';
    return (
      <div style={{ minWidth: '150px' }}>
        {/* Remounted when the choices change: otherwise the select resets a renamed value to the first one it had. */}
        <SelectField
          key={choices.join('\n')}
          ariaLabel="Condition value"
          placeholder="Choose answer"
          value={current}
          onValueChange={onChange}
          options={choices.map((c) => ({ value: c, label: c }))}
        />
      </div>
    );
  }
  const numeric = source?.type !== 'open_text';
  return (
    <input
      className="ema-input"
      style={{ width: '110px', padding: 'var(--space-1) var(--space-2)', fontSize: 'var(--text-sm)', background: 'var(--surface)' }}
      aria-label="Condition value"
      placeholder="value"
      type={numeric ? 'number' : 'text'}
      value={value}
      onChange={(e) => {
        const raw = e.target.value;
        onChange(numeric && raw !== '' && !isNaN(Number(raw)) ? Number(raw) : raw);
      }}
    />
  );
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
  };
}

function SortableQuestionWrapper({
  id,
  children,
}: {
  id: string;
  children: (dragProps: {
    attributes: ReturnType<typeof useSortable>['attributes'];
    listeners: ReturnType<typeof useSortable>['listeners'];
    isDragging: boolean;
    isLifted: boolean;
    holdPointerDown: (e: React.PointerEvent) => void;
  }) => React.ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging, active } = useSortable({ id });
  const reduceMotion = useReducedMotion();
  const [holding, setHolding] = useState(false);

  // Release the "lifted" state whenever the pointer goes up anywhere.
  useEffect(() => {
    if (!holding) return;
    const release = () => setHolding(false);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    return () => {
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
    };
  }, [holding]);

  const isLifted = holding || isDragging;

  // Press feedback fires on pointer-down (Apple §1), then hands off to dnd-kit's drag.
  const holdPointerDown = (e: React.PointerEvent) => {
    setHolding(true);
    const handler = (listeners as Record<string, ((ev: React.PointerEvent) => void) | undefined> | undefined)?.onPointerDown;
    handler?.(e);
  };

  return (
    // Two layers, because Motion and dnd-kit both write `transform` and only one can own it:
    // the outer div is dnd-kit's (drag position), the inner card is Motion's (lift, enter/exit,
    // and the slide when a question is moved with the arrow buttons).
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Translate.toString(transform),
        transition,
        position: 'relative',
        // Above its neighbours while lifted; the outer div is the one that forms the stacking context.
        zIndex: isLifted ? 20 : undefined,
      }}
    >
      <motion.div
        // Off while any card is dragged: dnd-kit is already moving the cards, and a layout
        // animation would fight it every frame.
        layout={active ? false : 'position'}
        initial={{ opacity: 0, scale: 0.97 }}
        animate={{ opacity: 1, scale: isLifted && !reduceMotion ? 1.02 : 1 }}
        exit={{ opacity: 0, scale: 0.96 }}
        transition={{ type: 'spring', bounce: 0, duration: 0.22 }}
        className={`${styles.qCard} ${isLifted ? styles.qCardLifted : ''} ${isDragging ? styles.qCardDragging : ''}`}
      >
        {children({ attributes, listeners, isDragging, isLifted, holdPointerDown })}
      </motion.div>
    </div>
  );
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
  const { activeStudy, loading: studyLoading } = useStudy();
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
  const [previewTheme, setPreviewTheme] = useState<'light' | 'dark'>('light');

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  // Screen readers hear the question's position, not its internal id.
  const questionNumber = (id: string | number) => questions.findIndex((q) => q.id === id) + 1;

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setQuestions((prev) => {
      const oldIdx = prev.findIndex((q) => q.id === active.id);
      const newIdx = prev.findIndex((q) => q.id === over.id);
      if (oldIdx === -1 || newIdx === -1) return prev;
      const next = arrayMove(prev, oldIdx, newIdx);
      return remapShowIfAfterReorder(prev, next);
    });
  };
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

  /** Saves one language's choice list; a condition on a renamed choice follows the new name. */
  const setChoices = (id: string, list: string[], renamed?: number) => {
    setQuestions((prev) => {
      const at = prev.findIndex((q) => q.id === id);
      const before = prev[at];
      const old = lang === 'en' ? before.choices_en : before.choices_fi;
      // Conditions are written in English, or in Finnish when there is no English.
      const isBase = lang === 'en' || !before.choices_en.some((c) => c.trim());
      const from = renamed === undefined || !isBase ? null : old[renamed].trim();
      const unique = from !== null && old.every((c, i) => i === renamed || c.trim() !== from);
      return prev.map((q, i) => {
        if (i === at) return { ...q, ...(lang === 'en' ? { choices_en: list } : { choices_fi: list }) };
        if (!unique || q.show_if?.question_order !== at || String(q.show_if.value) !== from) return q;
        return { ...q, show_if: { ...q.show_if, value: list[renamed!].trim() } };
      });
    });
  };

  const updateQuestion = (id: string, patch: Partial<BuilderQuestion>) => {
    setQuestions((prev) => prev.map((q) => (q.id === id ? { ...q, ...patch } : q)));
  };

  const patch = (id: string) => (p: Partial<BuilderQuestion>) => updateQuestion(id, p);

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
        return toast(`Question #${i + 1} needs question text.`, 'error');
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
      if (q.show_if) {
        const source = questions[q.show_if.question_order];
        const problem = source && ruleProblem(q.show_if, source);
        if (problem) return toast(`Question #${i + 1}: ${problem}`, 'error');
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
      // One transaction: archives the old version and moves its schedule rules
      // and waiting prompts to the new one. It refuses if the old version was
      // already replaced (another tab), so only one version stays active.
      const { error: revErr } = await supabase.rpc('publish_survey_revision', {
        p_old_survey_id: existingSurveyId,
        p_new_survey_id: surveyRow.id,
      });
      if (revErr) {
        await supabase.from('surveys').delete().eq('id', surveyRow.id);
        toast(`Could not publish the revision: ${revErr.message}`, 'error');
        setSaving(false);
        return;
      }
    }

    setSaving(false);
    void logAudit(studyId, mode === 'edit' ? 'Survey revised (new version)' : 'Survey published', resolvedTitleEn);
    toast(
      mode === 'edit'
        ? 'Published new survey revision and archived prior version.'
        : `Published survey "${resolvedTitleEn}".`,
      'success'
    );
    // A new survey needs a schedule next; a revision keeps the ones it had.
    router.push(`/surveys/${surveyRow.id}?tab=${mode === 'edit' ? 'questions' : 'schedule'}`);
  };

  const visiblePreviewQuestions = useMemo(
    () => questions.filter((q) => evaluateShowIf(q.show_if, questions, previewAnswers, lang)),
    [questions, previewAnswers, lang]
  );

  const handleTestOnMe = async () => {
    if (!studyId || !existingSurveyId) {
      toast('Publish the survey first to send yourself a test copy.', 'info');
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
      void logAudit(studyId, 'Test send queued', 'For a test participant');
      toast(`Test send queued for ${tester.access_code}! Open the participant app to answer now.`, 'success');
    }
  };

  return (
    <div className="page-enter">
      {/* Top Action Bar */}
      <header className={styles.topHeader}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--space-3)' }}>
          <Link
            href={mode === 'edit' && existingSurveyId ? `/surveys/${existingSurveyId}` : '/surveys'}
            className="btn"
            aria-label="Back"
          >
            <ArrowLeft size={17} />
          </Link>
          <div>
            <h1 style={{ margin: 0, fontSize: 'var(--text-2xl)' }}>
              {mode === 'edit' ? 'Edit survey' : 'New survey'}
            </h1>
            <span style={{ fontSize: 'var(--text-sm)', color: 'var(--foreground-muted)' }}>
              Write in Finnish, English or both. The phone preview updates as you build.
            </span>
          </div>
        </div>

        {STARTER_TEMPLATES.length > 0 && (
          <button type="button" className="btn" onClick={() => setTemplatesOpen(true)}>
            <span>Templates</span>
          </button>
        )}
      </header>

      {(studyId || studyLoading) && (
        <div style={{ marginBottom: 'var(--space-4)' }}>
          {studyId ? (
            <StudyPath studyId={studyId} scheduleMode={activeStudy?.schedule_mode} surveyId={existingSurveyId} stepsOnly />
          ) : (
            <StudyPathView path={null} stepsOnly />
          )}
        </div>
      )}

      {/* Two-Column Studio Workspace: Left Editor + Right Sticky Phone Preview */}
      <div className={styles.studioGrid}>
        {/* Left Column: Builder */}
        <div className={styles.editorCol}>
          {/* Metadata Card */}
          <InfoGuide
            storageKey="survey_composer"
            title={'Question types and "Show only if"'}
            summary="Keep EMA check-ins short (under 90 seconds) so participants stay engaged over multi-week studies. Use the live phone preview on the right to test your questions as you build."
            examples={[
              {
                label: 'Slider (0–100)',
                text: 'Best for continuous states like mood, energy, pain, or fatigue. Gives fine-grained numeric data ideal for longitudinal graphs and multilevel modeling.',
              },
              {
                label: 'Likert (1–5 / 1–7)',
                text: 'Best for agreement or validated short-form scales (e.g., "Right now I feel stressed: 1 Strongly disagree → 5 Strongly agree").',
              },
              {
                label: '"Show only if"',
                text: 'Keep surveys short by showing follow-ups only when relevant — e.g. only ask "What caused your stress?" if Stress ≥ 4.',
              },
            ]}
          />

          <section className={`bento-card ${styles.card}`}>
            <div className={styles.cardHead}>
              <h2 className={styles.cardTitle}>Survey Details</h2>
              <SegmentedControl
                ariaLabel="Editing and preview language"
                size="sm"
                value={lang}
                onChange={setLang}
                options={[
                  { value: 'fi', label: 'Suomi' },
                  { value: 'en', label: 'English' },
                ]}
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="surveycomposer-title">Title</label>
              <input
                id="surveycomposer-title"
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
              <label htmlFor="surveycomposer-description-participant-instructions-optional">Description / Participant Instructions (optional)</label>
              <textarea
                id="surveycomposer-description-participant-instructions-optional"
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
                <label htmlFor="surveycomposer-trigger">How is this survey started?</label>
                <SelectField
                  id="surveycomposer-trigger"
                  ariaLabel="How is this survey started?"
                  value={triggerType}
                  onValueChange={(val) => setTriggerType(val as 'scheduled' | 'event')}
                  options={[
                    { value: 'scheduled', label: 'On a schedule, or when you send it' },
                    { value: 'event', label: 'By the participant, from a home screen button' },
                  ]}
                />
              </div>

              {triggerType === 'event' && (
                <div className={styles.field}>
                  <label htmlFor="surveycomposer-event-label">Home Screen Button Text ({lang.toUpperCase()})</label>
                  <input
                    id="surveycomposer-event-label"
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
                  <Plus size={14} />{' '}Slider (0–100)
                </button>
                <button type="button" className="btn" onClick={() => addQuestion('likert')}>
                  <Plus size={14} />{' '}Likert (1–5 / 1–7)
                </button>
                <button type="button" className="btn" onClick={() => addQuestion('multiple_choice')}>
                  <Plus size={14} />{' '}Choice
                </button>
                <button type="button" className="btn" onClick={() => addQuestion('number')}>
                  <Plus size={14} />{' '}Number + Unit
                </button>
                <button type="button" className="btn" onClick={() => addQuestion('rating')}>
                  <Plus size={14} />{' '}Quick Rating
                </button>
                <button type="button" className="btn" onClick={() => addQuestion('open_text')}>
                  <Plus size={14} />{' '}Open Text
                </button>
                <button type="button" className="btn" onClick={() => addQuestion('instruction')}>
                  <Plus size={14} />{' '}Info text
                </button>
              </div>
            </div>

            {questions.length === 0 ? (
              <div className={styles.emptyBox}>
                <p style={{ margin: '0 0 var(--space-3)' }}>
                  {STARTER_TEMPLATES.length > 0
                    ? 'Start from scratch using the question types above, or pick a ready-made template.'
                    : 'Start by adding a question with the question types above.'}
                </p>
                {STARTER_TEMPLATES.length > 0 && (
                  <button type="button" className="btn btn-primary" onClick={() => setTemplatesOpen(true)}>
                    <Sparkles size={15} />{' '}Browse templates
                  </button>
                )}
              </div>
            ) : (
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={handleDragEnd}
                accessibility={{
                  screenReaderInstructions: {
                    draggable: 'To move a question, press the space bar, then use the arrow keys. Press the space bar again to drop it, or Escape to cancel.',
                  },
                  announcements: {
                    onDragStart: ({ active }) => `Picked up question ${questionNumber(active.id)}.`,
                    onDragOver: ({ active, over }) =>
                      over ? `Question ${questionNumber(active.id)} is over position ${questionNumber(over.id)}.` : undefined,
                    onDragEnd: ({ active, over }) =>
                      over ? `Question ${questionNumber(active.id)} dropped at position ${questionNumber(over.id)}.` : `Question ${questionNumber(active.id)} dropped.`,
                    onDragCancel: ({ active }) => `Moving cancelled. Question ${questionNumber(active.id)} stays where it was.`,
                  },
                }}
              >
                <SortableContext items={questions.map((q) => q.id)} strategy={verticalListSortingStrategy}>
                  <div className={styles.qList}>
                    <AnimatePresence mode="popLayout">
                      {questions.map((q, idx) => (
                        <SortableQuestionWrapper key={q.id} id={q.id}>
                          {({ attributes, listeners, isLifted, holdPointerDown }) => (
                            <>
                              {/* Question Toolbar */}
                              <div className={styles.qToolbar}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                                  <button
                                    type="button"
                                    className={styles.dragHandle}
                                    aria-label={`Drag to reorder question ${idx + 1}`}
                                    title="Hold and drag to reorder"
                                    {...attributes}
                                    {...listeners}
                                    onPointerDown={holdPointerDown}
                                  >
                                    <GripVertical size={15} />
                                  </button>
                                  <span className="count-circle">{idx + 1}</span>
                                  {isLifted && <span className={styles.moveHint}>Drag up or down</span>}
                                  <div style={{ minWidth: '190px' }}>
                                    <SelectField
                                      ariaLabel={`Question ${idx + 1} type`}
                                      value={q.type}
                                      onValueChange={(val) =>
                                        updateQuestion(q.id, {
                                          type: val as BuilderQuestionType,
                                          // A choice question needs at least two options to start from.
                                          ...(val === 'multiple_choice' && q.choices_en.length < 2 && q.choices_fi.length < 2
                                            ? { choices_en: ['Option 1', 'Option 2'], choices_fi: ['Vaihtoehto 1', 'Vaihtoehto 2'] }
                                            : {}),
                                        })
                                      }
                                      options={[
                                        { value: 'slider', label: 'Slider (0–100)' },
                                        { value: 'likert', label: 'Likert Scale' },
                                        { value: 'multiple_choice', label: 'Multiple Choice' },
                                        { value: 'number', label: 'Numeric Input' },
                                        { value: 'rating', label: 'Quick 1–5 Rating' },
                                        { value: 'open_text', label: 'Open Text' },
                                        { value: 'instruction', label: 'Info text (no answer)' },
                                      ]}
                                    />
                                  </div>

                                  {q.type !== 'instruction' && (
                                    <div className={styles.inlineToggle}>
                                      <Switch
                                        ariaLabel={`Question ${idx + 1} required`}
                                        checked={!q.is_optional}
                                        onCheckedChange={(checked) =>
                                          updateQuestion(q.id, { is_optional: !checked })
                                        }
                                      />
                                      <span>Required</span>
                                    </div>
                                  )}
                                </div>

                                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-1)' }}>
                                  <button
                                    type="button"
                                    className={styles.miniIconBtn}
                                    onClick={() => moveQuestion(idx, -1)}
                                    onPointerDown={holdPointerDown}
                                    disabled={idx === 0}
                                    title="Click to move up, or hold and drag"
                                    aria-label="Move question up"
                                  >
                                    <ArrowUp size={15} />
                                  </button>
                                  <button
                                    type="button"
                                    className={styles.miniIconBtn}
                                    onClick={() => moveQuestion(idx, 1)}
                                    onPointerDown={holdPointerDown}
                                    disabled={idx === questions.length - 1}
                                    title="Click to move down, or hold and drag"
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
                    <LangInput
                      q={q}
                      field="text"
                      lang={lang}
                      onPatch={patch(q.id)}
                      aria-label={`Question ${idx + 1} text (${lang.toUpperCase()})`}
                      placeholder={lang === 'fi' ? 'Kirjoita kysymys suomeksi...' : 'Enter the question...'}
                    />

                    {/* Type-Specific Settings */}
                    {q.type === 'slider' && (
                      <div className={styles.row4}>
                        <div className={styles.field}>
                          <label htmlFor={`surveycomposer-min-${q.id}`}>Min</label>
                          <NumInput q={q} field="min" id={`surveycomposer-min-${q.id}`} onPatch={patch(q.id)} />
                        </div>
                        <div className={styles.field}>
                          <label htmlFor={`surveycomposer-max-${q.id}`}>Max</label>
                          <NumInput q={q} field="max" id={`surveycomposer-max-${q.id}`} onPatch={patch(q.id)} />
                        </div>
                        <div className={styles.field}>
                          <label htmlFor={`surveycomposer-left-${q.id}`}>Left Anchor ({lang.toUpperCase()})</label>
                          <LangInput q={q} field="minLabel" lang={lang} onPatch={patch(q.id)} id={`surveycomposer-left-${q.id}`} placeholder={lang === 'fi' ? 'esim. Ei lainkaan' : 'e.g. Not at all'} />
                        </div>
                        <div className={styles.field}>
                          <label htmlFor={`surveycomposer-right-${q.id}`}>Right Anchor ({lang.toUpperCase()})</label>
                          <LangInput q={q} field="maxLabel" lang={lang} onPatch={patch(q.id)} id={`surveycomposer-right-${q.id}`} placeholder={lang === 'fi' ? 'esim. Erittäin paljon' : 'e.g. Extremely'} />
                        </div>
                      </div>
                    )}

                    {(q.type === 'likert' || q.type === 'rating') && (
                      <div className={styles.row3}>
                        <div className={styles.field}>
                          <label htmlFor={`surveycomposer-points-${q.id}`}>Points</label>
                          <SelectField
                            id={`surveycomposer-points-${q.id}`}
                            ariaLabel="Scale points"
                            value={String(q.scale)}
                            onValueChange={(val) => updateQuestion(q.id, { scale: Number(val) })}
                            options={[
                              { value: '5', label: '1 – 5 Scale' },
                              { value: '7', label: '1 – 7 Scale' },
                              { value: '4', label: '1 – 4 Scale' },
                              { value: '10', label: '1 – 10 Scale' },
                            ]}
                          />
                        </div>
                        <div className={styles.field}>
                          <label htmlFor={`surveycomposer-low-${q.id}`}>Low Label ({lang.toUpperCase()})</label>
                          <LangInput q={q} field="minLabel" lang={lang} onPatch={patch(q.id)} id={`surveycomposer-low-${q.id}`} placeholder={lang === 'fi' ? 'Täysin eri mieltä' : 'Strongly disagree'} />
                        </div>
                        <div className={styles.field}>
                          <label htmlFor={`surveycomposer-high-${q.id}`}>High Label ({lang.toUpperCase()})</label>
                          <LangInput q={q} field="maxLabel" lang={lang} onPatch={patch(q.id)} id={`surveycomposer-high-${q.id}`} placeholder={lang === 'fi' ? 'Täysin samaa mieltä' : 'Strongly agree'} />
                        </div>
                      </div>
                    )}

                    {q.type === 'number' && (
                      <div className={styles.row3}>
                        <div className={styles.field}>
                          <label htmlFor={`surveycomposer-min-2-${q.id}`}>Min</label>
                          <NumInput q={q} field="min" id={`surveycomposer-min-2-${q.id}`} onPatch={patch(q.id)} />
                        </div>
                        <div className={styles.field}>
                          <label htmlFor={`surveycomposer-max-2-${q.id}`}>Max</label>
                          <NumInput q={q} field="max" id={`surveycomposer-max-2-${q.id}`} onPatch={patch(q.id)} />
                        </div>
                        <div className={styles.field}>
                          <label htmlFor={`surveycomposer-unit-optional-${q.id}`}>Unit (optional)</label>
                          <input
                            id={`surveycomposer-unit-optional-${q.id}`}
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
                              aria-label={`Option ${cIdx + 1}`}
                              placeholder={`Option ${cIdx + 1}`}
                              value={choice}
                              onChange={(e) => {
                                const list = [...(lang === 'en' ? q.choices_en : q.choices_fi)];
                                list[cIdx] = e.target.value;
                                setChoices(q.id, list, cIdx);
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
                          <Plus size={13} />{' '}Add Option
                        </button>
                      </div>
                    )}

                    {/* Conditional Skip Logic (Show If) */}
                    {idx > 0 && (
                      <div className={styles.branchRow}>
                        <label className={styles.inlineToggle}>
                          <input
                            type="checkbox"
                            checked={Boolean(q.show_if)}
                            onChange={(e) => {
                              const first = questions.slice(0, idx).findIndex((p) => p.type !== 'instruction');
                              if (e.target.checked && first < 0) {
                                toast('Add a question that is answered above this one first.', 'info');
                                return;
                              }
                              updateQuestion(q.id, {
                                show_if: e.target.checked ? defaultRule(questions[first], first) : null,
                              });
                            }}
                          />
                          <GitBranch size={13} />
                          <span>Show only if…</span>
                        </label>

                        {q.show_if && (
                          <div className={styles.branchControls}>
                            <span>Question</span>
                            <div style={{ minWidth: '190px' }}>
                              <SelectField
                                ariaLabel="Based on question"
                                value={String(q.show_if.question_order)}
                                onValueChange={(val) =>
                                  // Another source can answer differently: start its rule afresh.
                                  updateQuestion(q.id, { show_if: defaultRule(questions[Number(val)], Number(val)) })
                                }
                                options={questions.slice(0, idx).flatMap((prevQ, pIdx) =>
                                  prevQ.type === 'instruction'
                                    ? []
                                    : [{ value: String(pIdx), label: `#${pIdx + 1} ${(prevQ.text_en || prevQ.text_fi || 'Untitled').slice(0, 26)}` }]
                                )}
                              />
                            </div>
                            <div style={{ minWidth: '150px' }}>
                              <SelectField
                                ariaLabel="Rule"
                                value={q.show_if.operator}
                                onValueChange={(val) =>
                                  updateQuestion(q.id, {
                                    show_if: { ...q.show_if!, operator: val as ShowIfRule['operator'] },
                                  })
                                }
                                options={[
                                  { value: 'eq', label: 'equals (=)' },
                                  { value: 'neq', label: 'not equal (≠)' },
                                  // Only numbers have an order.
                                  ...(['multiple_choice', 'open_text'].includes(questions[q.show_if.question_order]?.type)
                                    ? []
                                    : [
                                        { value: 'gte', label: 'at least (≥)' },
                                        { value: 'lte', label: 'at most (≤)' },
                                      ]),
                                ]}
                              />
                            </div>
                            <ConditionValue
                              source={questions[q.show_if.question_order]}
                              value={q.show_if.value}
                              onChange={(value) => updateQuestion(q.id, { show_if: { ...q.show_if!, value } })}
                            />
                          </div>
                        )}
                      </div>
                    )}
                            </>
                          )}
                        </SortableQuestionWrapper>
                      ))}
                    </AnimatePresence>
                  </div>
                </SortableContext>
              </DndContext>
            )}
          </section>
        </div>

        {/* Right Column: Live Interactive Mobile Phone Preview */}
        <aside className={styles.previewCol} aria-label="Live mobile preview">
          <div className={styles.phoneFrame} data-theme={previewTheme}>
            <div className={styles.phoneTopBar}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <Smartphone size={14} style={{ color: 'var(--foreground)' }} />
                <span style={{ fontSize: 'var(--text-xs)', fontWeight: 700, letterSpacing: '0.04em' }}>
                  LIVE PREVIEW ({lang.toUpperCase()})
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <SegmentedControl
                  ariaLabel="Preview phone theme"
                  size="sm"
                  value={previewTheme}
                  onChange={setPreviewTheme}
                  options={[
                    { value: 'light', label: 'Light' },
                    { value: 'dark', label: 'Dark' },
                  ]}
                />
                {existingSurveyId && (
                  <button
                    type="button"
                    onClick={handleTestOnMe}
                    style={{
                      background: 'var(--primary)',
                      color: 'var(--primary-foreground)',
                      border: 'none',
                      borderRadius: 'var(--radius-full)',
                      padding: 'var(--space-1) var(--space-2)',
                      fontSize: 'var(--text-xs)',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Send me a test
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

            <div className={`${styles.phoneCanvas}`}>
              <div className={styles.dynamicIsland} aria-hidden="true" />
              <div className={styles.phoneSurveyTitle}>
                {(lang === 'fi' ? titleFi || titleEn : titleEn || titleFi) || 'Untitled Survey'}
              </div>
              {(lang === 'fi' ? descFi || descEn : descEn || descFi) && (
                <div className={styles.phoneDesc}>
                  {lang === 'fi' ? descFi || descEn : descEn || descFi}
                </div>
              )}

              {visiblePreviewQuestions.length === 0 ? (
                <div style={{ textAlign: 'center', padding: 'var(--space-8) var(--space-2)', color: 'var(--foreground-muted)', fontSize: 'var(--text-sm)' }}>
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
                        <span style={{ fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--foreground)', textTransform: 'uppercase' }}>
                          Q{vIdx + 1} {q.is_optional ? '· Optional' : ''}
                        </span>
                        {q.show_if && (
                          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--foreground)', fontWeight: 700 }}>
                            Conditional
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: 'var(--text-md)', fontWeight: 600, color: 'var(--foreground)', marginBottom: 'var(--space-3)' }}>
                        {resolvePreviewPiping(prompt, questions, previewAnswers)}
                      </div>

                      {q.type === 'slider' && (
                        <div>
                          <input
                            aria-label={prompt}
                            type="range"
                            min={q.min === '' ? 0 : q.min}
                            max={q.max === '' ? 100 : q.max}
                            value={val ?? Math.round(((q.min === '' ? 0 : q.min) + (q.max === '' ? 100 : q.max)) / 2)}
                            onChange={(e) =>
                              setPreviewAnswers((p) => ({ ...p, [q.id]: Number(e.target.value) }))
                            }
                            style={{ width: '100%', accentColor: 'var(--accent-sage)' }}
                          />
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-xs)', color: 'var(--foreground-muted)' }}>
                            <span>{minLbl || q.min}</span>
                            <strong style={{ color: 'var(--foreground)' }}>{val ?? '—'}</strong>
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
                                  border: '1px solid var(--surface-border)',
                                  background: val === n ? 'var(--primary)' : 'var(--surface-muted)',
                                  color: val === n ? 'var(--primary-foreground)' : 'var(--foreground)',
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
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-xs)', color: 'var(--foreground-muted)', marginTop: 'var(--space-1)' }}>
                              <span>{minLbl}</span>
                              <span>{maxLbl}</span>
                            </div>
                          )}
                        </div>
                      )}

                      {q.type === 'number' && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                          <input
                            aria-label={prompt}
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
                              border: '1px solid var(--surface-border)',
                              background: 'var(--surface-muted)',
                              color: 'var(--foreground)',
                              fontSize: 'var(--text-sm)',
                            }}
                          />
                          {q.unit && (
                            <span style={{ fontSize: 'var(--text-sm)', fontWeight: 700, color: 'var(--foreground)' }}>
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
                                  border: '1px solid var(--surface-border)',
                                  background: selected ? 'var(--primary)' : 'var(--surface-muted)',
                                  color: selected ? 'var(--primary-foreground)' : 'var(--foreground)',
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
                          aria-label={prompt}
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
                            border: '1px solid var(--surface-border)',
                            background: 'var(--surface-muted)',
                            color: 'var(--foreground)',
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

      <PublishBar
        isRevision={mode === 'edit'}
        manualStudy={activeStudy?.id === studyId && activeStudy?.schedule_mode === 'manual'}
        hasTitle={Boolean(titleEn.trim() || titleFi.trim())}
        questionCount={questions.length}
        untitledQuestion={questions.findIndex((q) => !q.text_en.trim() && !q.text_fi.trim()) + 1}
        saving={saving}
        onPublish={handlePublish}
      />

      {/* Starter Templates Modal */}
      <Modal
        open={templatesOpen}
        onClose={() => setTemplatesOpen(false)}
        title="Survey templates"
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
              <span style={{ marginTop: 'auto', paddingTop: 'var(--space-2)', fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--foreground)' }}>
                Use template ({tpl.questions.length}{' '}items) →
              </span>
            </button>
          ))}
        </div>
        <button
          type="button"
          className="btn"
          style={{ marginTop: 'var(--space-4)' }}
          onClick={() => {
            setTemplatesOpen(false);
            setJsonOpen(true);
          }}
        >
          <FileJson size={16} />
          <span>Import from JSON</span>
        </button>
      </Modal>

      {/* JSON Import Modal */}
      <Modal
        open={jsonOpen}
        onClose={() => setJsonOpen(false)}
        title="Import Questionnaire JSON"
        subtitle="Paste an EMA Survey Studio survey specification."
        maxWidth="560px"
      >
        <textarea
          className="ema-textarea"
          aria-label="Survey specification JSON"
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
