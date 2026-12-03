import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import Animated, {
  FadeInDown,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import { useLocalSearchParams, useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';
import { Text, TextInput } from '../../../components/AppText';
import { Button, type ButtonSubmitState } from '../../../components/Button';
import { DraggableSheet } from '../../../components/DraggableSheet';
import { PressableScale } from '../../../components/PressableScale';
import { useToast } from '../../../components/SwipeToast';
import { VasSlider } from '../../../components/VasSlider';
import { supabase } from '../../../utils/supabase';
import {
  cacheSurveyData,
  enqueueJob,
  getCachedSurveyData,
} from '../../../utils/offlineQueue';
import { getLocalizedField } from '../../../utils/i18n';
import { BRAND } from '../../../constants/brand';
import { useTenantTheme } from '../../../constants/ThemeContext';
import {
  DimmedContent,
  EASE_OUT,
  EASE_SHEET,
  project,
  rubberband,
} from '../../../constants/motion';

function evalCondition(
  rule: { question_order: number; operator: string; value: any },
  allQuestions: any[],
  answers: Record<string, any>
): boolean {
  const depQ = allQuestions[rule.question_order];
  if (!depQ) return true;
  const actual = answers[depQ.id];
  if (actual === null || actual === undefined || actual === '') return false;

  const actualNum = Number(actual);
  const targetNum = Number(rule.value);

  switch (rule.operator) {
    case 'eq':
      return String(actual).toLowerCase() === String(rule.value).toLowerCase();
    case 'neq':
      return String(actual).toLowerCase() !== String(rule.value).toLowerCase();
    case 'gt':
      return !isNaN(actualNum) && !isNaN(targetNum) && actualNum > targetNum;
    case 'lt':
      return !isNaN(actualNum) && !isNaN(targetNum) && actualNum < targetNum;
    case 'gte':
      return !isNaN(actualNum) && !isNaN(targetNum) && actualNum >= targetNum;
    case 'lte':
      return !isNaN(actualNum) && !isNaN(targetNum) && actualNum <= targetNum;
    default:
      return true;
  }
}

function checkShowIf(
  showIf: any,
  allQuestions: any[],
  answers: Record<string, any>
): boolean {
  if (!showIf) return true;
  if (Array.isArray(showIf.all)) {
    return showIf.all.every((r: any) => evalCondition(r, allQuestions, answers));
  }
  if (Array.isArray(showIf.any)) {
    return showIf.any.some((r: any) => evalCondition(r, allQuestions, answers));
  }
  return evalCondition(showIf, allQuestions, answers);
}

/** Replaces {{q1}}, {{q2}}, ... tokens with prior answers (1-based question index). */
function resolvePiping(
  text: string,
  allQuestions: any[],
  answers: Record<string, any>
): string {
  if (!text || !text.includes('{{')) return text;
  return text.replace(/\{\{\s*q(\d+)\s*\}\}/gi, (_match, numStr) => {
    const idx = Number(numStr) - 1;
    const q = allQuestions[idx];
    if (!q) return '';
    const val = answers[q.id];
    if (val === null || val === undefined || val === '') return '—';
    return Array.isArray(val) ? val.join(', ') : String(val);
  });
}

function checkSafetyThreshold(
  threshold: { operator?: string; value: number } | null | undefined,
  value: any
): boolean {
  if (!threshold || value === null || value === undefined || value === '') return false;
  const num = Number(value);
  const target = Number(threshold.value);
  if (isNaN(num) || isNaN(target)) return false;
  const op = threshold.operator || 'gte';
  if (op === 'gt') return num > target;
  if (op === 'lte') return num <= target;
  if (op === 'lt') return num < target;
  if (op === 'eq') return num === target;
  return num >= target;
}

export default function SurveyScreen() {
  const { id, scheduleId } = useLocalSearchParams();
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, primaryColor, safetyConfig, applyStudyTheme } = useTenantTheme();
  const { showToast } = useToast();
  const reduced = useReducedMotion();

  const [questions, setQuestions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitState, setSubmitState] = useState<ButtonSubmitState>('idle');
  const [answers, setAnswers] = useState<Record<string, any>>({});
  const [focusedInputId, setFocusedInputId] = useState<string | null>(null);
  const [trackWidth, setTrackWidth] = useState(0);

  const [surveyTitle, setSurveyTitle] = useState('');
  const [surveyDescription, setSurveyDescription] = useState('');
  const [surveyVersion, setSurveyVersion] = useState(1);
  const [studyId, setStudyId] = useState<string | null>(null);
  const [triggersAnchorPost, setTriggersAnchorPost] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lockedOut, setLockedOut] = useState(false);
  const [crisisModal, setCrisisModal] = useState<{
    visible: boolean;
    questionId: string;
    value: any;
  } | null>(null);

  const openedAtRef = useRef<string>(new Date().toISOString());
  const firstTouchRef = useRef<Record<string, number>>({});
  const editHistoryRef = useRef<
    Record<string, { value: any; at: string; afterPopup?: boolean }[]>
  >({});
  const popupShownForRef = useRef<Set<string>>(new Set());
  const initialVisibleIdsRef = useRef<Set<string>>(new Set());
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  // Sheet Stack vertical entrance & 1:1 top-chrome pull-down dismiss
  const sheetY = useSharedValue(reduced ? 0 : 48);
  const sheetOpacity = useSharedValue(0);
  const dragStartY = useSharedValue(0);
  const progressFillW = useSharedValue(0);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((tm) => clearTimeout(tm));
    timersRef.current = [];
  }, []);

  useEffect(() => {
    return () => clearTimers();
  }, [clearTimers]);

  const handleCloseSurvey = useCallback(() => {
    clearTimers();
    router.replace('/(app)');
  }, [clearTimers, router]);

  // Entrance transition when survey opens
  useEffect(() => {
    sheetOpacity.set(withTiming(1, { duration: 200, easing: EASE_OUT }));
    if (!reduced) {
      sheetY.set(48);
      sheetY.set(withTiming(0, { duration: 260, easing: EASE_SHEET }));
    } else {
      sheetY.set(0);
    }
  }, [id, reduced, sheetOpacity, sheetY]);

  // Escape key closes survey on Web when crisis sheet isn't open
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !crisisModal?.visible) {
        handleCloseSurvey();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [crisisModal?.visible, handleCloseSurvey]);

  useEffect(() => {
    setErrorMsg((prev) => (prev ? null : prev));
  }, [answers]);

  useEffect(() => {
    clearTimers();
    setErrorMsg(null);
    setSubmitState('idle');
    setLockedOut(false);
    setCrisisModal(null);
    openedAtRef.current = new Date().toISOString();
    firstTouchRef.current = {};
    editHistoryRef.current = {};
    popupShownForRef.current = new Set();
    initialVisibleIdsRef.current = new Set();

    async function fetchQuestions() {
      setLoading(true);

      if (scheduleId) {
        try {
          const { data: scheduleData } = await supabase
            .from('schedules')
            .select('status, expires_at')
            .eq('id', scheduleId)
            .single();
          if (scheduleData?.status === 'completed') {
            router.replace('/(app)');
            return;
          }
          if (
            scheduleData?.status === 'missed' ||
            (scheduleData?.expires_at &&
              new Date(scheduleData.expires_at).getTime() < Date.now())
          ) {
            setLockedOut(true);
            setLoading(false);
            return;
          }
        } catch {
          // Offline: proceed to cached survey data
        }
      }

      let surveyData: any = null;
      let qData: any[] | null = null;
      let qError: any = null;

      try {
        const sRes = await supabase
          .from('surveys')
          .select(
            'title, description, version, study_id, translations, trigger_type, studies(schedule_mode, theme, safety_config)'
          )
          .eq('id', id)
          .single();
        surveyData = sRes.data;

        const qRes = await supabase
          .from('questions')
          .select('*')
          .eq('survey_id', id)
          .order('order_index', { ascending: true });
        qData = qRes.data;
        qError = qRes.error;

        if (surveyData && qData) {
          await cacheSurveyData(String(id), { surveyData, questions: qData });
        }
      } catch {
        const cached = await getCachedSurveyData(String(id));
        if (cached) {
          surveyData = cached.surveyData;
          qData = cached.questions;
        }
      }

      if (surveyData) {
        setSurveyTitle(getLocalizedField(surveyData, i18n.language, 'title'));
        setSurveyDescription(getLocalizedField(surveyData, i18n.language, 'description'));
        setSurveyVersion(surveyData.version || 1);
        setStudyId(surveyData.study_id || null);
        const studyRel = (surveyData as any)?.studies;
        const mode = studyRel?.schedule_mode || 'enrollment';
        setTriggersAnchorPost(mode === 'anchor_event' && surveyData.trigger_type === 'event');
        if (studyRel?.theme || studyRel?.safety_config) {
          applyStudyTheme(studyRel.theme, studyRel.safety_config);
        }
      }

      if (!qError && qData) {
        const lang = i18n.language;
        const localizedQuestions = qData.map((q: any) => {
          const baseOpts = q.options;
          const transOpts = getLocalizedField(q, lang, 'options');
          let mergedOptions: any;
          if (Array.isArray(transOpts)) {
            mergedOptions = transOpts;
          } else if (Array.isArray(baseOpts)) {
            mergedOptions = baseOpts;
          } else {
            const baseObj =
              baseOpts && typeof baseOpts === 'object'
                ? (baseOpts as Record<string, unknown>)
                : {};
            const transObj =
              transOpts && typeof transOpts === 'object'
                ? (transOpts as Record<string, unknown>)
                : {};
            mergedOptions = { ...baseObj, ...transObj };
          }
          return {
            ...q,
            text: getLocalizedField(q, lang, 'text') || q.text,
            options: mergedOptions,
          };
        });

        const initialAnswers: Record<string, any> = {};
        localizedQuestions.forEach((q: any) => {
          if (q.options?.is_instruction) return;
          if (q.question_type === 'multiple_choice' && q.options?.allowMultiple)
            initialAnswers[q.id] = [];
          else initialAnswers[q.id] = null;
        });

        // Mark initially visible questions so only newly unlocked show_if items animate in
        const initialVis = new Set<string>();
        localizedQuestions.forEach((q: any) => {
          if (checkShowIf(q.options?.show_if, localizedQuestions, initialAnswers)) {
            initialVis.add(q.id);
          }
        });
        initialVisibleIdsRef.current = initialVis;

        setQuestions(localizedQuestions);
        setAnswers(initialAnswers);
      } else {
        setErrorMsg(t('survey.load_error'));
      }
      setLoading(false);
    }

    if (id) fetchQuestions();
  }, [id, scheduleId, i18n.language, applyStudyTheme, clearTimers, router, t]);

  const setAnswer = (questionId: string, value: any) => {
    const nowMs = Date.now();
    if (!firstTouchRef.current[questionId]) {
      firstTouchRef.current[questionId] = nowMs;
    }
    const prevHistory = editHistoryRef.current[questionId] || [];
    const seenPopup = popupShownForRef.current.has(questionId);
    editHistoryRef.current[questionId] = [
      ...prevHistory,
      { value, at: new Date(nowMs).toISOString(), ...(seenPopup ? { afterPopup: true } : {}) },
    ];

    setAnswers((prev) => ({ ...prev, [questionId]: value }));

    const q = questions.find((item) => item.id === questionId);
    if (
      q?.options?.safety_threshold &&
      checkSafetyThreshold(q.options.safety_threshold, value) &&
      !popupShownForRef.current.has(questionId)
    ) {
      popupShownForRef.current.add(questionId);
      const cooldownHours = Number((safetyConfig as any)?.cooldownHours ?? 12);
      const cooldownKey = `ema_crisis_cooldown_${studyId || 'default'}`;
      AsyncStorage.getItem(cooldownKey)
        .then((lastStr) => {
          const lastMs = lastStr ? Number(lastStr) : 0;
          if (!lastMs || nowMs - lastMs >= cooldownHours * 3600_000) {
            AsyncStorage.setItem(cooldownKey, String(nowMs)).catch(() => {});
            setCrisisModal({ visible: true, questionId, value });
          }
        })
        .catch(() => {
          setCrisisModal({ visible: true, questionId, value });
        });
    }
  };

  const visibleQuestions = useMemo(
    () => questions.filter((q) => checkShowIf(q.options?.show_if, questions, answers)),
    [questions, answers]
  );

  const progress = useMemo(() => {
    const answerable = visibleQuestions.filter((q) => !q.options?.is_instruction);
    const total = answerable.length;
    const done = answerable.filter((q) => {
      const v = answers[q.id];
      if (Array.isArray(v)) return v.length > 0;
      return v !== null && v !== '' && v !== undefined;
    }).length;
    return { done, total, ratio: total > 0 ? done / total : 0 };
  }, [visibleQuestions, answers]);

  useEffect(() => {
    const targetW = trackWidth * progress.ratio;
    if (reduced) {
      progressFillW.set(targetW);
    } else {
      progressFillW.set(withTiming(targetW, { duration: 200, easing: EASE_OUT }));
    }
  }, [progress.ratio, progressFillW, reduced, trackWidth]);

  // 1:1 Pull-down dismiss on top frosted chrome
  const chromePan = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetY([-10, 10])
        .maxPointers(1)
        .onStart(() => {
          cancelAnimation(sheetY);
          dragStartY.set(sheetY.get());
        })
        .onUpdate((e) => {
          const raw = dragStartY.get() + e.translationY;
          sheetY.set(raw < 0 ? rubberband(raw, 640, 0.35) : raw);
        })
        .onEnd((e) => {
          const y = sheetY.get();
          const proj = y + project(e.velocityY, 0.996);
          if ((y > 32 && e.velocityY > 420) || proj > 220) {
            sheetOpacity.set(withTiming(0, { duration: 180, easing: EASE_OUT }));
            sheetY.set(
              withSpring(
                640,
                { duration: 260, dampingRatio: 1, velocity: e.velocityY, overshootClamping: true },
                (finished) => {
                  if (finished) scheduleOnRN(handleCloseSurvey);
                }
              )
            );
          } else {
            sheetY.set(withSpring(0, { duration: 280, dampingRatio: 0.84, velocity: e.velocityY }));
          }
        }),
    [dragStartY, handleCloseSurvey, sheetOpacity, sheetY]
  );

  const sheetAnimStyle = useAnimatedStyle(() => ({
    opacity: sheetOpacity.get(),
    transform: [{ translateY: reduced ? 0 : sheetY.get() }],
  }));

  const progressFillStyle = useAnimatedStyle(() => ({
    width: progressFillW.get(),
  }));

  const submitSurvey = async () => {
    if (submitState !== 'idle') return;

    const missing = visibleQuestions
      .filter((q) => !q.options?.is_instruction && !q.options?.is_optional)
      .some((q) => {
        const v = answers[q.id];
        if (Array.isArray(v)) return v.length === 0;
        return v === null || v === '' || v === undefined;
      });
    if (missing) {
      if (Platform.OS !== 'web') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      }
      setErrorMsg(t('survey.incomplete'));
      showToast(t('survey.incomplete'));
      return;
    }

    clearTimers();
    setSubmitState('sending');
    setErrorMsg(null);

    const visibleIds = new Set(visibleQuestions.map((q) => q.id));
    const submittedAt = new Date().toISOString();
    const submittedMs = Date.now();
    const tzOffsetMin = -new Date().getTimezoneOffset();

    const buildPayload = (participantId: string | null) =>
      Object.keys(answers)
        .filter(
          (qId) =>
            visibleIds.has(qId) &&
            answers[qId] !== undefined &&
            answers[qId] !== null &&
            answers[qId] !== ''
        )
        .map((qId) => {
          const history = editHistoryRef.current[qId] || [];
          const firstTouch = firstTouchRef.current[qId];
          const sawPopup = popupShownForRef.current.has(qId);
          const loweredAfterPopup =
            sawPopup &&
            history.length >= 2 &&
            history.some((h) => h.afterPopup) &&
            Number(answers[qId]) < Number(history[0]?.value);
          return {
            participant_id: participantId,
            survey_id: id,
            schedule_id: scheduleId || null,
            question_id: qId,
            answer_value: { value: answers[qId] },
            paradata: {
              opened_at: openedAtRef.current,
              submitted_at: submittedAt,
              duration_ms: firstTouch ? Math.max(0, submittedMs - firstTouch) : null,
              tz_offset_minutes: tzOffsetMin,
              survey_version: surveyVersion,
              edit_count: Math.max(0, history.length - 1),
              safety_popup_triggered: sawPopup,
              lowered_after_popup: loweredAfterPopup,
              edit_history: history.slice(-10),
            },
          };
        });

    const buildSafetyAlerts = (participantId: string | null) => {
      if (safetyConfig.mode !== 'clinical_alert' || !studyId || !participantId) return [];
      const triggered = visibleQuestions.filter(
        (q) =>
          q.options?.safety_threshold &&
          (checkSafetyThreshold(q.options.safety_threshold, answers[q.id]) ||
            popupShownForRef.current.has(q.id))
      );
      return triggered.map((q) => ({
        study_id: studyId,
        participant_id: participantId,
        survey_id: id,
        question_id: q.id,
        trigger_value: String(answers[q.id]),
        threshold_label: `${q.options.safety_threshold.operator || 'gte'} ${
          q.options.safety_threshold.value
        }`,
        status: 'open',
      }));
    };

    let savedOffline = false;

    try {
      const participantId = await AsyncStorage.getItem('participant_id');
      const payload = buildPayload(participantId);

      if (scheduleId) {
        const { error: insertError } = await supabase
          .from('responses')
          .upsert(payload, { onConflict: 'schedule_id, question_id' });
        if (insertError) throw insertError;
        const { error: schedError } = await supabase
          .from('schedules')
          .update({ status: 'completed' })
          .eq('id', scheduleId);
        if (schedError) throw schedError;
      } else {
        const { error: insertError } = await supabase.from('responses').insert(payload);
        if (insertError) throw insertError;
      }

      const alertsPayload = buildSafetyAlerts(participantId);
      if (alertsPayload.length > 0) {
        const { error: alertError } = await supabase
          .from('safety_alerts')
          .insert(alertsPayload);
        if (alertError) throw alertError;
      }

      if (triggersAnchorPost) {
        const { error: rpcError } = await supabase.rpc('schedule_post_intervention', {
          p_participant_id: participantId,
          p_session_date: new Date().toISOString(),
        });
        if (rpcError) console.error('Failed to trigger post-intervention schedule:', rpcError);
      }
    } catch {
      savedOffline = true;
      const participantId = await AsyncStorage.getItem('participant_id');
      await enqueueJob({
        payload: buildPayload(participantId),
        scheduleId: scheduleId ? scheduleId.toString() : null,
        participantId: participantId || '',
        isAcuteExperience: triggersAnchorPost,
        safetyAlerts: buildSafetyAlerts(participantId),
      });
    }

    if (Platform.OS !== 'web') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }
    setSubmitState('sent');

    // Choreographed handoff: Sent ✓ -> close sheet -> +160ms confirmation toast
    const closeTimer = setTimeout(() => {
      router.replace('/(app)');
      setTimeout(() => {
        showToast(
          savedOffline ? t('survey.saved_offline_toast') : t('survey.saved_toast')
        );
      }, 160);
    }, 420);
    timersRef.current.push(closeTimer);
  };

  const renderQuestionInput = (q: any, questionLabel: string) => {
    switch (q.question_type) {
      case 'open_text': {
        const isFocused = focusedInputId === q.id;
        return (
          <TextInput
            style={[
              styles.noteInput,
              {
                backgroundColor: isFocused ? colors.surface : colors.surfaceMuted,
                borderColor: isFocused ? colors.sageDeep : colors.border,
                color: colors.ink,
              },
            ]}
            multiline
            placeholder={t('survey.type_answer')}
            placeholderTextColor={colors.inkMuted}
            value={answers[q.id] || ''}
            onFocus={() => setFocusedInputId(q.id)}
            onBlur={() => setFocusedInputId((prev) => (prev === q.id ? null : prev))}
            onChangeText={(text) => setAnswer(q.id, text)}
          />
        );
      }

      case 'number': {
        const min = q.options?.min ?? 0;
        const max = q.options?.max ?? 1000;
        const unit = q.options?.unit || '';
        const isFocused = focusedInputId === q.id;
        return (
          <View style={styles.numberRow}>
            <TextInput
              style={[
                styles.numberInput,
                {
                  backgroundColor: isFocused ? colors.surface : colors.surfaceMuted,
                  borderColor: isFocused ? colors.sageDeep : colors.border,
                  color: colors.ink,
                  fontVariant: ['tabular-nums'],
                },
              ]}
              keyboardType="numeric"
              placeholder={`${min} – ${max}`}
              placeholderTextColor={colors.inkMuted}
              value={
                answers[q.id] !== null && answers[q.id] !== undefined
                  ? String(answers[q.id])
                  : ''
              }
              onFocus={() => setFocusedInputId(q.id)}
              onBlur={() => setFocusedInputId((prev) => (prev === q.id ? null : prev))}
              onChangeText={(txt) => {
                const normalized = txt.replace(',', '.');
                if (normalized.trim() === '') {
                  setAnswer(q.id, null);
                  return;
                }
                if (/^-?\d*\.?\d*$/.test(normalized)) {
                  if (
                    normalized === '-' ||
                    normalized === '.' ||
                    normalized === '-.' ||
                    normalized.endsWith('.')
                  ) {
                    setAnswer(q.id, normalized);
                  } else {
                    const n = Number(normalized);
                    if (!isNaN(n)) setAnswer(q.id, n);
                  }
                }
              }}
            />
            {unit ? (
              <View style={[styles.unitBadge, { backgroundColor: colors.sageSubtle }]}>
                <Text style={[styles.unitBadgeText, { color: colors.sageDeep }]}>{unit}</Text>
              </View>
            ) : null}
          </View>
        );
      }

      case 'likert':
      case 'rating': {
        const scale = Number(q.options?.scale || 5);
        const minLabel = q.options?.minLabel || '';
        const maxLabel = q.options?.maxLabel || '';
        const current = answers[q.id];
        return (
          <View>
            <View style={styles.likertRow}>
              {Array.from({ length: scale }, (_, idx) => idx + 1).map((num) => {
                const selected = current === num;
                return (
                  <PressableScale
                    key={num}
                    style={{ flex: 1 }}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => {
                      if (Platform.OS !== 'web') Haptics.selectionAsync();
                      setAnswer(q.id, num);
                    }}
                    contentStyle={[
                      styles.likertBtn,
                      {
                        backgroundColor: selected ? colors.ink : colors.surfaceMuted,
                        borderColor: selected ? colors.ink : colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.likertBtnText,
                        {
                          color: selected ? colors.onPrimary : colors.ink,
                          fontVariant: ['tabular-nums'],
                        },
                      ]}
                    >
                      {num}
                    </Text>
                  </PressableScale>
                );
              })}
            </View>
            {minLabel || maxLabel ? (
              <View style={styles.anchorLabelsRow}>
                <Text style={[styles.helperText, { color: colors.inkMuted }]}>{minLabel}</Text>
                <Text style={[styles.helperText, { color: colors.inkMuted }]}>{maxLabel}</Text>
              </View>
            ) : null}
          </View>
        );
      }

      case 'multiple_choice': {
        const opts = Array.isArray(q.options) ? q.options : q.options?.choices || [];
        const isMulti = q.options?.allowMultiple === true;
        return (
          <View style={styles.optionsGrid}>
            {opts.map((opt: string, idx: number) => {
              const currentAnswers = Array.isArray(answers[q.id]) ? answers[q.id] : [];
              const isSelected = isMulti ? currentAnswers.includes(opt) : answers[q.id] === opt;
              return (
                <PressableScale
                  key={idx}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  onPress={() => {
                    if (Platform.OS !== 'web') Haptics.selectionAsync();
                    if (isMulti) {
                      if (isSelected) {
                        setAnswer(
                          q.id,
                          currentAnswers.filter((v: string) => v !== opt)
                        );
                      } else {
                        setAnswer(q.id, [...currentAnswers, opt]);
                      }
                    } else {
                      setAnswer(q.id, opt);
                    }
                  }}
                  contentStyle={[
                    styles.choiceBtn,
                    {
                      backgroundColor: isSelected ? colors.ink : colors.surfaceMuted,
                      borderColor: isSelected ? colors.ink : colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.choiceText,
                      {
                        color: isSelected ? colors.onPrimary : colors.ink,
                        fontWeight: isSelected ? '600' : '500',
                      },
                    ]}
                  >
                    {opt}
                  </Text>
                  <Text
                    style={[
                      styles.choiceTick,
                      { color: isSelected ? colors.onPrimary : 'transparent' },
                    ]}
                  >
                    ✓
                  </Text>
                </PressableScale>
              );
            })}
          </View>
        );
      }

      case 'slider': {
        return (
          <VasSlider
            min={Number(q.options?.min ?? 0)}
            max={Number(q.options?.max ?? 100)}
            minLabel={q.options?.minLabel}
            maxLabel={q.options?.maxLabel}
            hintText={t('survey.slider_hint')}
            value={answers[q.id]}
            accessibilityLabel={questionLabel}
            onChange={(val) => setAnswer(q.id, val)}
          />
        );
      }

      default:
        return <Text style={{ color: colors.danger }}>{t('survey.unsupported')}</Text>;
    }
  };

  if (loading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.canvas }]}>
        <ActivityIndicator size="large" color={primaryColor} />
      </View>
    );
  }

  if (lockedOut) {
    return (
      <View style={[styles.center, { backgroundColor: colors.canvas, padding: BRAND.space[7] }]}>
        <Feather name="clock" size={38} color={colors.warmText} />
        <Text style={[styles.lockedTitle, { color: colors.ink }]}>
          {t('survey.window_closed_title')}
        </Text>
        <Text style={[styles.lockedBody, { color: colors.inkSecondary }]}>
          {t('survey.window_closed_body')}
        </Text>
        <Button
          label={t('survey.back_to_dashboard')}
          onPress={handleCloseSurvey}
          style={{ marginTop: BRAND.space[5] }}
        />
      </View>
    );
  }

  const dialablePhone = safetyConfig.crisisPhone
    ? safetyConfig.crisisPhone.split('/')[0]?.replace(/[^\d+]/g, '')
    : '';

  return (
    <View style={[styles.root, { backgroundColor: colors.canvas }]}>
      <DimmedContent style={styles.root}>
        <Animated.View style={[styles.root, sheetAnimStyle]}>
          <KeyboardAvoidingView
            style={styles.root}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            {/* Frosted Top Chrome with 1:1 Pull-Down Dismiss */}
            <GestureDetector gesture={chromePan}>
              <View
                {...(Platform.OS === 'web'
                  ? ({ className: 'ema-checkin-chrome' } as any)
                  : null)}
                style={[
                  styles.chrome,
                  {
                    paddingTop: Math.max(insets.top, 14) + 4,
                    backgroundColor: colors.chromeBg,
                    borderBottomColor: colors.border,
                  },
                  Platform.OS === 'web'
                    ? ({
                        backdropFilter: 'blur(18px) saturate(170%)',
                        WebkitBackdropFilter: 'blur(18px) saturate(170%)',
                      } as any)
                    : null,
                ]}
              >
                <View style={styles.chromeTop}>
                  <PressableScale
                    accessibilityRole="button"
                    accessibilityLabel={t('survey.back')}
                    onPress={handleCloseSurvey}
                    contentStyle={[
                      styles.backPill,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <Text style={[styles.backPillText, { color: colors.inkSecondary }]}>
                      {t('survey.back')}
                    </Text>
                  </PressableScale>

                  <View style={styles.chromeCenter}>
                    <Text
                      style={[styles.chromeTitle, { color: colors.ink }]}
                      numberOfLines={1}
                    >
                      {surveyTitle}
                    </Text>
                    <Text
                      style={[
                        styles.chromeMeta,
                        { color: colors.inkMuted, fontVariant: ['tabular-nums'] },
                      ]}
                    >
                      {t('survey.answered_meta', {
                        done: progress.done,
                        total: progress.total,
                      })}
                    </Text>
                  </View>

                  <View style={styles.chromeSpacer} />
                </View>

                <View
                  onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
                  style={[styles.progressTrack, { backgroundColor: colors.border }]}
                >
                  <Animated.View
                    style={[
                      styles.progressFill,
                      { backgroundColor: colors.sageDeep },
                      progressFillStyle,
                    ]}
                  />
                </View>
              </View>
            </GestureDetector>

            {/* Sheet Stack Scroll Body */}
            <ScrollView
              contentContainerStyle={[
                styles.scroll,
                { paddingBottom: Math.max(insets.bottom, 24) + 28 },
              ]}
              keyboardShouldPersistTaps="handled"
            >
              {surveyDescription ? (
                <View
                  style={[
                    styles.surveyDescription,
                    { backgroundColor: colors.sageSubtle },
                  ]}
                >
                  <Text
                    style={[styles.surveyDescriptionText, { color: colors.sageDeep }]}
                  >
                    {surveyDescription}
                  </Text>
                </View>
              ) : null}

              {visibleQuestions.length === 0 ? (
                <Text style={[styles.emptyText, { color: colors.inkMuted }]}>
                  {t('survey.empty')}
                </Text>
              ) : (
                visibleQuestions.map((q, idx) => {
                  if (q.options?.is_instruction) {
                    return (
                      <View key={q.id} style={styles.instructionBanner}>
                        <Text
                          style={[
                            styles.instructionText,
                            { color: colors.inkSecondary },
                          ]}
                        >
                          {q.text}
                        </Text>
                      </View>
                    );
                  }

                  const qNum = visibleQuestions
                    .slice(0, idx + 1)
                    .filter((prevQ) => !prevQ.options?.is_instruction).length;
                  const numBadge = String(qNum).padStart(2, '0');
                  const resolvedQuestion = resolvePiping(q.text, questions, answers);
                  const isNewlyRevealed =
                    Boolean(q.options?.show_if) &&
                    !initialVisibleIdsRef.current.has(q.id);

                  return (
                    <Animated.View
                      key={q.id}
                      entering={
                        isNewlyRevealed && !reduced
                          ? FadeInDown.duration(220)
                          : undefined
                      }
                      style={[
                        styles.card,
                        {
                          backgroundColor: colors.surface,
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <View style={styles.qHeaderRow}>
                        <Text
                          style={[
                            styles.questionIndex,
                            {
                              color: isNewlyRevealed
                                ? colors.warmText
                                : colors.sageDeep,
                              fontVariant: ['tabular-nums'],
                            },
                          ]}
                        >
                          {numBadge}
                        </Text>
                        {q.options?.is_optional ? (
                          <Text
                            style={[styles.optionalTag, { color: colors.inkMuted }]}
                          >
                            {t('survey.optional')}
                          </Text>
                        ) : null}
                      </View>

                      <Text style={[styles.questionText, { color: colors.ink }]}>
                        {resolvedQuestion}
                      </Text>

                      {renderQuestionInput(q, resolvedQuestion)}
                    </Animated.View>
                  );
                })
              )}

              {visibleQuestions.length > 0 ? (
                <>
                  {errorMsg ? (
                    <View
                      style={[
                        styles.errorBanner,
                        { backgroundColor: colors.dangerBg },
                      ]}
                    >
                      <Feather name="alert-circle" size={16} color={colors.danger} />
                      <Text style={[styles.errorText, { color: colors.danger }]}>
                        {errorMsg}
                      </Text>
                    </View>
                  ) : null}

                  <Button
                    label={t('survey.submit')}
                    sendingLabel={t('survey.sending')}
                    sentLabel={t('survey.sent')}
                    submitState={submitState}
                    showArrow
                    onPress={submitSurvey}
                    style={{ marginTop: BRAND.space[1] }}
                  />
                </>
              ) : null}
            </ScrollView>
          </KeyboardAvoidingView>
        </Animated.View>
      </DimmedContent>

      {/* 1:1 Draggable Crisis Support Bottom Sheet */}
      <DraggableSheet
        visible={Boolean(crisisModal?.visible)}
        onClose={() => setCrisisModal(null)}
        accessibilityLabel={
          i18n.language === 'fi'
            ? safetyConfig.crisisTitle_fi || 'Välitöntä tukea on saatavilla'
            : safetyConfig.crisisTitle_en || 'Immediate Support Available'
        }
      >
        <Text style={[styles.crisisTitle, { color: colors.warmText }]}>
          {i18n.language === 'fi'
            ? safetyConfig.crisisTitle_fi || 'Välitöntä tukea on saatavilla'
            : safetyConfig.crisisTitle_en || 'Immediate Support Available'}
        </Text>

        <Text style={[styles.crisisBody, { color: colors.inkSecondary }]}>
          {i18n.language === 'fi'
            ? safetyConfig.crisisBody_fi
            : safetyConfig.crisisBody_en}
        </Text>

        {safetyConfig.crisisPhone ? (
          <PressableScale
            accessibilityRole="button"
            onPress={() => {
              if (dialablePhone) {
                Linking.openURL(`tel:${dialablePhone}`).catch(() => {});
              }
            }}
            contentStyle={[
              styles.crisisPhoneBox,
              { backgroundColor: colors.warmAlertBg },
            ]}
          >
            <Text style={[styles.crisisPhoneText, { color: colors.warmText }]}>
              {t('survey.call_crisis')} · {safetyConfig.crisisPhone}
            </Text>
          </PressableScale>
        ) : null}

        <Text style={[styles.crisisNotice, { color: colors.inkMuted }]}>
          {safetyConfig.mode === 'clinical_alert'
            ? t('survey.crisis_clinical_notice')
            : t('survey.crisis_anonymous_notice')}
        </Text>

        <Button
          label={t('survey.crisis_continue')}
          onPress={() => setCrisisModal(null)}
        />
      </DraggableSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  lockedTitle: {
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: -0.5,
    marginTop: BRAND.space[4],
    textAlign: 'center',
    fontFamily: Platform.OS === 'web' ? BRAND.fonts.display : undefined,
  },
  lockedBody: {
    fontSize: 14,
    lineHeight: 20,
    marginTop: BRAND.space[2],
    textAlign: 'center',
    maxWidth: 310,
  },
  chrome: {
    paddingHorizontal: 18,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  chromeTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 10,
  },
  backPill: {
    minHeight: 40,
    minWidth: 64,
    paddingHorizontal: 13,
    borderRadius: BRAND.radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backPillText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  chromeCenter: {
    flex: 1,
    alignItems: 'center',
    minWidth: 0,
  },
  chromeTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    letterSpacing: -0.25,
    fontFamily: Platform.OS === 'web' ? BRAND.fonts.display : undefined,
  },
  chromeMeta: {
    fontSize: 12,
    marginTop: 2,
  },
  chromeSpacer: {
    width: 64,
  },
  progressTrack: {
    height: 4,
    borderRadius: BRAND.radius.pill,
    overflow: 'hidden',
    position: 'relative',
  },
  progressFill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    borderRadius: BRAND.radius.pill,
  },
  scroll: {
    paddingHorizontal: 18,
    paddingTop: 16,
    gap: 14,
  },
  surveyDescription: {
    padding: BRAND.space[4],
    borderRadius: 18,
  },
  surveyDescriptionText: {
    fontSize: 13.5,
    lineHeight: 19.5,
    fontWeight: '500',
  },
  instructionBanner: {
    paddingHorizontal: BRAND.space[2],
    paddingVertical: BRAND.space[1],
  },
  instructionText: {
    fontSize: 14.5,
    fontWeight: '600',
    lineHeight: 21,
  },
  card: {
    borderRadius: 22,
    padding: 18,
    borderWidth: 1,
    gap: 10,
  },
  qHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  questionIndex: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
    fontFamily: Platform.OS === 'web' ? BRAND.fonts.mono : undefined,
  },
  optionalTag: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  questionText: {
    fontSize: 16.5,
    fontWeight: '700',
    letterSpacing: -0.25,
    lineHeight: 22,
    marginBottom: 2,
    fontFamily: Platform.OS === 'web' ? BRAND.fonts.display : undefined,
  },
  noteInput: {
    minHeight: 86,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    lineHeight: 22,
    textAlignVertical: 'top',
  },
  numberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: BRAND.space[3],
  },
  numberInput: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 18,
    fontWeight: '600',
  },
  unitBadge: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
  },
  unitBadgeText: {
    fontSize: 15,
    fontWeight: '700',
  },
  likertRow: {
    flexDirection: 'row',
    gap: 8,
  },
  likertBtn: {
    minHeight: 46,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  likertBtnText: {
    fontSize: 15,
    fontWeight: '700',
  },
  anchorLabelsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  helperText: {
    fontSize: 12,
    fontWeight: '500',
  },
  optionsGrid: {
    gap: 8,
  },
  choiceBtn: {
    minHeight: 46,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  choiceText: {
    flex: 1,
    fontSize: 14.5,
    lineHeight: 20,
  },
  choiceTick: {
    fontSize: 14,
    fontWeight: '700',
  },
  emptyText: {
    textAlign: 'center',
    marginTop: BRAND.space[6],
    fontSize: 14.5,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: BRAND.space[2],
    padding: 14,
    borderRadius: 14,
  },
  errorText: {
    fontWeight: '600',
    fontSize: 13.5,
  },
  crisisTitle: {
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.4,
    marginBottom: 6,
    fontFamily: Platform.OS === 'web' ? BRAND.fonts.display : undefined,
  },
  crisisBody: {
    fontSize: 13.5,
    lineHeight: 20,
    marginBottom: 12,
  },
  crisisPhoneBox: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
    marginBottom: 12,
  },
  crisisPhoneText: {
    fontWeight: '700',
    fontSize: 14,
  },
  crisisNotice: {
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 14,
  },
});
