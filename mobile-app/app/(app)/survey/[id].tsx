import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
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
import { getParticipantId } from '../../../utils/participantStorage';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from '../../../utils/haptics';
import { useTranslation } from 'react-i18next';
import { Text, TextInput } from '../../../components/AppText';
import { Button, type ButtonSubmitState } from '../../../components/Button';
import { ColorFadeText, PressableScale } from '../../../components/PressableScale';
import { useToast } from '../../../components/SwipeToast';
import { VasSlider } from '../../../components/VasSlider';
import { supabase } from '../../../utils/supabase';
import {
  cacheSurveyData,
  enqueueJob,
  runJob,
  getCachedSurveyData,
} from '../../../utils/offlineQueue';
import { getLocalizedField } from '../../../utils/i18n';
import {
  checkShowIf,
  isBlank,
  resolvePiping,
} from '../../../utils/surveyLogic';
import { BRAND } from '../../../constants/brand';
import { useTenantTheme } from '../../../constants/ThemeContext';
import {
  DimmedContent,
  EASE_OUT,
  EASE_SHEET,
  project,
  rubberband,
} from '../../../constants/motion';

export default function SurveyScreen() {
  const { id, scheduleId } = useLocalSearchParams();
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, primaryColor } = useTenantTheme();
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
  const [triggersAnchorPost, setTriggersAnchorPost] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lockedOut, setLockedOut] = useState(false);

  const openedAtRef = useRef<string>(new Date().toISOString());
  const firstTouchRef = useRef<Record<string, number>>({});
  // Per question: how many times it was set, and the last 10 values.
  const editHistoryRef = useRef<
    Record<string, { count: number; last: ({ value: any; at: string } | { length: number; at: string })[] }>
  >({});
  const initialVisibleIdsRef = useRef<Set<string>>(new Set());
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  // Sheet Stack vertical entrance & 1:1 top-chrome pull-down dismiss
  const sheetY = useSharedValue(reduced ? 0 : 48);
  const sheetOpacity = useSharedValue(0);
  const dragStartY = useSharedValue(0);
  // Progress fill is full-width and slides in with translateX (composite-only), not width.
  const progressX = useSharedValue(0);
  const progressPrimed = useRef(false);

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

  // Escape key closes survey on Web
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleCloseSurvey();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [handleCloseSurvey]);

  useEffect(() => {
    clearTimers();
    setErrorMsg(null);
    setSubmitState('idle');
    setLockedOut(false);
    openedAtRef.current = new Date().toISOString();
    firstTouchRef.current = {};
    editHistoryRef.current = {};
    initialVisibleIdsRef.current = new Set();

    async function fetchQuestions() {
      setLoading(true);

      // Start loading the survey while the schedule status is checked.
      const networkLoad = Promise.all([
        supabase
          .from('surveys')
          .select(
            'title, description, version, study_id, translations, trigger_type, studies(schedule_mode)'
          )
          .eq('id', id)
          .single(),
        supabase
          .from('questions')
          .select('*')
          .eq('survey_id', id)
          .order('order_index', { ascending: true }),
      ]);
      // Awaited below; this only keeps an early return from leaving it unhandled.
      networkLoad.catch(() => {});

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
        const [sRes, qRes] = await networkLoad;
        // supabase-js returns network failures as `error` instead of throwing.
        if (sRes.error || qRes.error || !sRes.data || !qRes.data) {
          qError = qRes.error ?? sRes.error ?? new Error('Survey not found');
        } else {
          surveyData = sRes.data;
          qData = qRes.data;
          void cacheSurveyData(String(id), { surveyData, questions: qData }).catch(() => {});
        }
      } catch (e) {
        qError = e;
      }

      // Offline or the server failed: fall back to the copy saved last time.
      if (qError) {
        const cached = await getCachedSurveyData(String(id));
        if (cached) {
          surveyData = cached.surveyData;
          qData = cached.questions;
          qError = null;
        }
      }

      if (surveyData) {
        setSurveyTitle(getLocalizedField(surveyData, i18n.language, 'title'));
        setSurveyDescription(getLocalizedField(surveyData, i18n.language, 'description'));
        setSurveyVersion(surveyData.version || 1);
        const studyRel = (surveyData as any)?.studies;
        const mode = studyRel?.schedule_mode || 'enrollment';
        setTriggersAnchorPost(mode === 'anchor_event' && surveyData.trigger_type === 'event');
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
            baseChoices: Array.isArray(baseOpts) ? baseOpts : baseOpts?.choices,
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
        setQuestions([]);
        setErrorMsg(t('survey.load_error'));
      }
      setLoading(false);
    }

    if (id) fetchQuestions();
  }, [id, scheduleId, i18n.language, clearTimers, router, t]);

  const setAnswer = (questionId: string, value: any) => {
    const nowMs = Date.now();
    if (!firstTouchRef.current[questionId]) {
      firstTouchRef.current[questionId] = nowMs;
    }
    const history = (editHistoryRef.current[questionId] ??= { count: 0, last: [] });
    history.count += 1;
    // Free text is logged on every keystroke. Keeping full copies would push
    // the paradata past the database's size limit, so a long answer could
    // never be saved. For text, record only its length.
    const at = new Date(nowMs).toISOString();
    history.last.push(typeof value === 'string' ? { length: value.length, at } : { value, at });
    if (history.last.length > 10) history.last.shift();

    setErrorMsg(null);
    setAnswers((prev) => ({ ...prev, [questionId]: value }));
  };

  const visibleQuestions = useMemo(
    () => questions.filter((q) => checkShowIf(q.options?.show_if, questions, answers)),
    [questions, answers]
  );

  const progress = useMemo(() => {
    const answerable = visibleQuestions.filter((q) => !q.options?.is_instruction);
    const total = answerable.length;
    const done = answerable.filter((q) => !isBlank(answers[q.id])).length;
    return { done, total, ratio: total > 0 ? done / total : 0 };
  }, [visibleQuestions, answers]);

  useEffect(() => {
    if (trackWidth <= 0) return;
    const targetX = -trackWidth * (1 - progress.ratio);
    if (!progressPrimed.current) {
      // First measurement: start empty, like the old width animation from 0.
      progressX.set(-trackWidth);
      progressPrimed.current = true;
    }
    if (reduced) {
      progressX.set(targetX);
    } else {
      progressX.set(withTiming(targetX, { duration: 200, easing: EASE_OUT }));
    }
  }, [progress.ratio, progressX, reduced, trackWidth]);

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
    transform: [{ translateX: progressX.get() }],
  }));

  const submitSurvey = async () => {
    if (submitState !== 'idle') return;

    const missing = visibleQuestions
      .filter((q) => !q.options?.is_instruction && !q.options?.is_optional)
      .some((q) => isBlank(answers[q.id]));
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
        .filter((qId) => visibleIds.has(qId) && answers[qId] !== undefined && answers[qId] !== null && answers[qId] !== '')
        .map((qId) => {
          const history = editHistoryRef.current[qId] ?? { count: 0, last: [] };
          const firstTouch = firstTouchRef.current[qId];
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
              edit_count: Math.max(0, history.count - 1),
              edit_history: [...history.last],
            },
          };
        });


    let savedOffline = false;
    const participantId = await getParticipantId().catch(() => null);
    const job = {
      payload: buildPayload(participantId),
      scheduleId: scheduleId ? scheduleId.toString() : null,
      participantId: participantId || '',
      isAcuteExperience: triggersAnchorPost,
      done: {} as { responses?: boolean },
    };

    try {
      await runJob(job, submittedAt);
    } catch {
      // Keep what already reached the server in `done` so the retry doesn't duplicate it.
      savedOffline = true;
      await enqueueJob(job);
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
            maxLength={5000}
            style={[
              styles.noteInput,
              {
                backgroundColor: isFocused ? colors.surface : colors.surfaceMuted,
                borderColor: isFocused ? colors.sageDeep : colors.borderControl,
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
              maxLength={20}
              style={[
                styles.numberInput,
                {
                  backgroundColor: isFocused ? colors.surface : colors.surfaceMuted,
                  borderColor: isFocused ? colors.sageDeep : colors.borderControl,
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
                <Text style={[styles.unitBadgeText, { color: colors.ink }]}>{unit}</Text>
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
                    animateColors
                    onPress={() => {
                      Haptics.selectionAsync();
                      setAnswer(q.id, num);
                    }}
                    contentStyle={[
                      styles.likertBtn,
                      {
                        backgroundColor: selected ? colors.ink : colors.surfaceMuted,
                        borderColor: selected ? colors.ink : colors.borderControl,
                      },
                    ]}
                  >
                    <ColorFadeText
                      style={[
                        styles.likertBtnText,
                        {
                          color: selected ? colors.onPrimary : colors.ink,
                          fontVariant: ['tabular-nums'],
                        },
                      ]}
                    >
                      {num}
                    </ColorFadeText>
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
                  animateColors
                  onPress={() => {
                    Haptics.selectionAsync();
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
                      borderColor: isSelected ? colors.ink : colors.borderControl,
                    },
                  ]}
                >
                  {/* Weight stays constant: a bolder selected label would change width and jump. */}
                  <ColorFadeText
                    style={[
                      styles.choiceText,
                      {
                        color: isSelected ? colors.onPrimary : colors.ink,
                        fontWeight: '500',
                      },
                    ]}
                  >
                    {opt}
                  </ColorFadeText>
                  <ColorFadeText
                    style={[
                      styles.choiceTick,
                      { color: isSelected ? colors.onPrimary : 'transparent' },
                    ]}
                  >
                    ✓
                  </ColorFadeText>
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
                      // Hidden until the track is measured, so a full bar never flashes.
                      { backgroundColor: colors.sageDeep, opacity: trackWidth > 0 ? 1 : 0 },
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
                    style={[styles.surveyDescriptionText, { color: colors.ink }]}
                  >
                    {surveyDescription}
                  </Text>
                </View>
              ) : null}

              {visibleQuestions.length === 0 ? (
                <Text style={[styles.emptyText, { color: colors.inkMuted }]}>
                  {errorMsg ?? t('survey.empty')}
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
                          ? FadeInDown.duration(220).easing(EASE_OUT)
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
                                : colors.ink,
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
    fontSize: BRAND.fontSize.title,
    fontWeight: '700',
    letterSpacing: -0.5,
    marginTop: BRAND.space[4],
    textAlign: 'center',
    fontFamily: Platform.OS === 'web' ? BRAND.fonts.display : undefined,
  },
  lockedBody: {
    fontSize: BRAND.fontSize.md,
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
    fontSize: BRAND.fontSize.sm,
    fontWeight: '600',
  },
  chromeCenter: {
    flex: 1,
    alignItems: 'center',
    minWidth: 0,
  },
  chromeTitle: {
    fontSize: BRAND.fontSize.base,
    fontWeight: '700',
    letterSpacing: -0.25,
    fontFamily: Platform.OS === 'web' ? BRAND.fonts.display : undefined,
  },
  chromeMeta: {
    fontSize: BRAND.fontSize.xs,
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
    right: 0,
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
    fontSize: BRAND.fontSize.md,
    lineHeight: 19.5,
    fontWeight: '500',
  },
  instructionBanner: {
    paddingHorizontal: BRAND.space[2],
    paddingVertical: BRAND.space[1],
  },
  instructionText: {
    fontSize: BRAND.fontSize.callout,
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
    fontSize: BRAND.fontSize['2xs'],
    fontWeight: '700',
    letterSpacing: 0.7,
    fontFamily: Platform.OS === 'web' ? BRAND.fonts.mono : undefined,
  },
  optionalTag: {
    fontSize: BRAND.fontSize.xs,
    fontWeight: '600',
  },
  questionText: {
    fontSize: BRAND.fontSize.headline,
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
    fontSize: BRAND.fontSize.base,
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
    fontSize: BRAND.fontSize.lg,
    fontWeight: '600',
  },
  unitBadge: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
  },
  unitBadgeText: {
    fontSize: BRAND.fontSize.callout,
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
    fontSize: BRAND.fontSize.callout,
    fontWeight: '700',
  },
  anchorLabelsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  helperText: {
    fontSize: BRAND.fontSize.xs,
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
    fontSize: BRAND.fontSize.callout,
    lineHeight: 20,
  },
  choiceTick: {
    fontSize: BRAND.fontSize.md,
    fontWeight: '700',
  },
  emptyText: {
    textAlign: 'center',
    marginTop: BRAND.space[6],
    fontSize: BRAND.fontSize.callout,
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
    fontSize: BRAND.fontSize.md,
  },
});
