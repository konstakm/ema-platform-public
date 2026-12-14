import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from '../../utils/haptics';
import { useTranslation } from 'react-i18next';
import { Text } from '../../components/AppText';
import { GradientFill } from '../../components/GradientFill';
import { LeaveStudySheet } from '../../components/LeaveStudySheet';
import { PressableScale } from '../../components/PressableScale';
import { useToast } from '../../components/SwipeToast';
import { TopScrollFade } from '../../components/TopScrollFade';
import { TrajectoryChart } from '../../components/TrajectoryChart';
import { buildMetrics, buildReportCsv, computeAdherence, type ReportRow } from '../../utils/reportData';
import { fetchAll } from '../../utils/fetchAll';
import { supabase } from '../../utils/supabase';
import { BRAND } from '../../constants/brand';
import { useTenantTheme } from '../../constants/ThemeContext';
import { DimmedContent, EASE_OUT } from '../../constants/motion';

export default function ReportScreen() {
  const [loading, setLoading] = useState(true);
  const [rawData, setRawData] = useState<ReportRow[]>([]);
  const [sessionDate, setSessionDate] = useState<Date | null>(null);
  const [participantCode, setParticipantCode] = useState<string | null>(null);
  const [adherence, setAdherence] = useState({ entries: 0, open: 0, rate: 100 });
  const [barWidth, setBarWidth] = useState(0);
  const [leaveSheetOpen, setLeaveSheetOpen] = useState(false);
  const latestLoad = useRef(0);

  const insets = useSafeAreaInsets();
  const { t, i18n } = useTranslation();
  const { colors } = useTenantTheme();
  const { showToast } = useToast();
  const reduced = useReducedMotion();

  // Fill is full-width and slides in with translateX (composite-only), not width.
  const adherenceX = useSharedValue(0);
  const adherencePrimed = useRef(false);
  // Read through a ref so a new toast or translate function does not reload the report.
  const notifyFailure = useRef(() => {});
  notifyFailure.current = () => showToast(t('report.load_failed'));

  const fetchReportData = useCallback(async () => {
    const load = ++latestLoad.current;
    setLoading(true);
    try {
      const [pId, pCode] = await Promise.all([
        AsyncStorage.getItem('participant_id'),
        AsyncStorage.getItem('participant_code'),
      ]);
      if (load !== latestLoad.current) return;
      setParticipantCode(pCode);
      if (!pId) return;

      // Both lists can pass 1000 rows in a long study, so they are read page by page.
      const [rows, schedules, pRes] = await Promise.all([
        fetchAll<ReportRow>((from, to) =>
          supabase
            .from('responses')
            .select('id, survey_id, schedule_id, created_at, answer_value, surveys(title, translations), questions(text, question_type, options, translations)')
            .eq('participant_id', pId)
            .order('created_at', { ascending: true })
            .order('id')
            .range(from, to)
        ),
        fetchAll<{ status: string; trigger_time: string }>((from, to) =>
          supabase.from('schedules').select('id, status, trigger_time').eq('participant_id', pId).order('id').range(from, to)
        ),
        supabase.from('participants').select('estimated_session_date, actual_session_date').eq('id', pId).single(),
      ]);
      if (load !== latestLoad.current) return;

      setRawData(rows);
      setAdherence(computeAdherence(schedules, rows));
      const d = pRes.data?.actual_session_date || pRes.data?.estimated_session_date;
      if (d) setSessionDate(new Date(d));
    } catch {
      // Keep what was shown before: a failed read must not look like an empty report.
      if (load === latestLoad.current) notifyFailure.current();
    } finally {
      if (load === latestLoad.current) setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      fetchReportData();
    }, [fetchReportData])
  );

  const adherenceRatio = Math.max(0, Math.min(1, adherence.rate / 100));

  useEffect(() => {
    if (barWidth <= 0) return;
    const targetX = -barWidth * (1 - adherenceRatio);
    if (!adherencePrimed.current) {
      // First measurement: start empty, like the old width animation from 0.
      adherenceX.set(-barWidth);
      adherencePrimed.current = true;
    }
    if (reduced) {
      adherenceX.set(targetX);
    } else {
      adherenceX.set(withTiming(targetX, { duration: 280, easing: EASE_OUT }));
    }
  }, [adherenceX, adherenceRatio, barWidth, reduced]);

  const adherenceFillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: adherenceX.get() }],
  }));

  const metrics = useMemo(() => buildMetrics(rawData, i18n.language), [rawData, i18n.language]);

  const downloadCSV = () => {
    if (Platform.OS !== 'web') {
      Haptics.selectionAsync();
      showToast(t('report.notice_msg'));
      return;
    }
    const blob = new Blob([buildReportCsv(rawData, i18n.language)], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `${participantCode || 'ema'}-report.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast(t('report.export_toast'));
  };

  const fmtNum = (n: number) =>
    new Intl.NumberFormat(i18n.language === 'fi' ? 'fi-FI' : 'en-US').format(n);

  return (
    <View style={[styles.root, { backgroundColor: colors.canvas }]}>
      <DimmedContent style={styles.root}>
        <TopScrollFade />

        <ScrollView
          contentContainerStyle={[
            styles.scroll,
            {
              paddingTop: Math.max(insets.top, 16) + 24,
              paddingBottom: Math.max(insets.bottom, 16) + 104,
            },
          ]}
        >
          {/* Editorial Header */}
          <View style={styles.edHeader}>
            <View style={styles.edHeaderLeft}>
              <Text style={[styles.participantKicker, { color: colors.ink }]}>
                {participantCode
                  ? t('dashboard.participant_kicker', { code: participantCode })
                  : t('dashboard.participant_anon')}
              </Text>
              <Text style={[styles.edGreeting, { color: colors.ink }]}>
                {t('report.title')}
              </Text>
              <Text style={[styles.edSub, { color: colors.inkMuted }]}>
                {t('report.subtitle')}
              </Text>
            </View>

            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={t('dashboard.account')}
              onPress={() => {
                Haptics.selectionAsync();
                setLeaveSheetOpen(true);
              }}
              contentStyle={[
                styles.leavePill,
                {
                  backgroundColor: colors.surface,
                  shadowColor: colors.shadow,
                  borderColor: colors.border,
                },
              ]}
            >
              <Text style={[styles.leavePillText, { color: colors.inkSecondary }]}>
                {t('dashboard.leave_pill')}
              </Text>
            </PressableScale>
          </View>

          {loading ? (
            <View style={styles.center}>
              <ActivityIndicator size="large" color={colors.sageDeep} />
            </View>
          ) : (
            <>
              {/* Adherence Summary Card */}
              <View
                style={[
                  styles.card,
                  {
                    backgroundColor: colors.surface,
                  shadowColor: colors.shadow,
                    borderColor: colors.border,
                  },
                ]}
              >
                <View style={styles.adherenceTop}>
                  <Text style={[styles.adherenceLabel, { color: colors.inkMuted }]}>
                    {t('report.entries_label')}
                  </Text>
                  <Text
                    style={[
                      styles.adherenceCount,
                      { color: colors.ink, fontVariant: ['tabular-nums'] },
                    ]}
                  >
                    {fmtNum(adherence.entries)}
                  </Text>
                </View>

                <View
                  onLayout={(e) => setBarWidth(e.nativeEvent.layout.width)}
                  style={[styles.progressTrack, { backgroundColor: colors.border }]}
                >
                  <Animated.View
                    style={[
                      styles.progressFill,
                      {
                        backgroundColor: colors.barStart,
                        overflow: 'hidden',
                        // Hidden until the track is measured, so a full bar never flashes.
                        opacity: barWidth > 0 ? 1 : 0,
                      },
                      adherenceFillStyle,
                    ]}
                  >
                    {/* The gradient spans only the filled part (its visible right end), as before. */}
                    <View
                      style={[
                        styles.adherenceGradient,
                        { width: barWidth * adherenceRatio },
                      ]}
                    >
                      <GradientFill
                        from={colors.barStart}
                        to={colors.barEnd}
                        direction="horizontal"
                        radius={BRAND.radius.pill}
                      />
                    </View>
                  </Animated.View>
                </View>

                <Text
                  style={[
                    styles.adherenceMeta,
                    { color: colors.inkMuted, fontVariant: ['tabular-nums'] },
                  ]}
                >
                  {t('report.adherence_meta', {
                    rate: adherence.rate,
                    open: fmtNum(adherence.open),
                  })}
                </Text>
              </View>

              {/* Weekly Trajectory Card */}
              {metrics.length === 0 ? (
                <View
                  style={[
                    styles.emptyCard,
                    {
                      backgroundColor: colors.surface,
                  shadowColor: colors.shadow,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <Text style={[styles.emptyText, { color: colors.inkMuted }]}>
                    {t('report.no_daily_data')}
                  </Text>
                </View>
              ) : (
                <TrajectoryChart
                  metrics={metrics}
                  weekdays={t('report.weekdays').split(',')}
                  levels={[t('report.level_low'), t('report.level_mid'), t('report.level_high')]}
                  eventDate={sessionDate}
                  eventLabel={t('report.intervention_date')}
                />
              )}

              {/* CSV Export Pill */}
              <PressableScale
                accessibilityRole="button"
                onPress={downloadCSV}
                contentStyle={[
                  styles.csvBtn,
                  {
                    backgroundColor: colors.surface,
                  shadowColor: colors.shadow,
                    borderColor: colors.border,
                  },
                ]}
              >
                <Text style={[styles.csvBtnText, { color: colors.inkSecondary }]}>
                  {t('report.export_csv')} →
                </Text>
              </PressableScale>
            </>
          )}
        </ScrollView>
      </DimmedContent>

      <LeaveStudySheet
        visible={leaveSheetOpen}
        onClose={() => setLeaveSheetOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  scroll: {
    paddingHorizontal: BRAND.space[5],
    gap: 14,
  },
  edHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
    paddingTop: 4,
    marginBottom: 2,
  },
  edHeaderLeft: {
    flex: 1,
    minWidth: 0,
  },
  participantKicker: {
    fontSize: BRAND.fontSize['2xs'],
    fontWeight: '700',
    letterSpacing: 0.9,
    textTransform: 'uppercase',
    marginBottom: 6,
    fontFamily: Platform.OS === 'web' ? BRAND.fonts.mono : undefined,
  },
  edGreeting: {
    fontSize: BRAND.fontSize.display,
    fontWeight: '700',
    letterSpacing: -0.9,
    lineHeight: 33,
    fontFamily: Platform.OS === 'web' ? BRAND.fonts.display : undefined,
  },
  edSub: {
    marginTop: 6,
    fontSize: BRAND.fontSize.md,
    lineHeight: 19,
  },
  leavePill: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 14,
    borderRadius: BRAND.radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  leavePillText: {
    fontSize: BRAND.fontSize.sm,
    fontWeight: '600',
  },
  center: {
    paddingVertical: 48,
    justifyContent: 'center',
    alignItems: 'center',
  },
  card: {
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.06,
    shadowRadius: 20,
    elevation: 1,
    borderRadius: 22,
    padding: 18,
    borderWidth: 1,
    gap: 10,
  },
  adherenceTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
  },
  adherenceLabel: {
    fontSize: BRAND.fontSize.sm,
    fontWeight: '600',
  },
  adherenceCount: {
    fontSize: BRAND.fontSize['3xl'],
    fontWeight: '700',
    letterSpacing: -0.8,
    fontFamily: Platform.OS === 'web' ? BRAND.fonts.display : undefined,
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
  adherenceGradient: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 0,
    borderRadius: BRAND.radius.pill,
    overflow: 'hidden',
  },
  adherenceMeta: {
    fontSize: BRAND.fontSize.sm,
  },
  emptyCard: {
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.06,
    shadowRadius: 20,
    elevation: 1,
    borderRadius: 22,
    borderWidth: 1,
    paddingVertical: 28,
    paddingHorizontal: 18,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: BRAND.fontSize.md,
    textAlign: 'center',
    lineHeight: 20,
  },
  csvBtn: {
    minHeight: 48,
    borderRadius: BRAND.radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  csvBtnText: {
    fontSize: BRAND.fontSize.md,
    fontWeight: '600',
  },
});