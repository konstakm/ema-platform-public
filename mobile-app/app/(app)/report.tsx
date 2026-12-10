import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { readParticipant } from '../../utils/participantStorage';
import { useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from '../../utils/haptics';
import { useTranslation } from 'react-i18next';
import { Text } from '../../components/AppText';
import { LeaveStudySheet } from '../../components/LeaveStudySheet';
import { TabScreenHeader } from '../../components/TabScreenHeader';
import { ProgressBar } from '../../components/ProgressBar';
import { PressableScale } from '../../components/PressableScale';
import { useToast } from '../../components/SwipeToast';
import { TopScrollFade } from '../../components/TopScrollFade';
import { TrajectoryChart } from '../../components/TrajectoryChart';
import { buildMetrics, buildReportCsv, computeAdherence, type ReportRow } from '../../utils/reportData';
import { fetchAll } from '../../utils/fetchAll';
import { supabase } from '../../utils/supabase';
import { formatCount } from '../../utils/format';
import { BRAND, FONT } from '../../constants/brand';
import { useTenantTheme } from '../../constants/ThemeContext';
import { DimmedContent } from '../../constants/motion';

export default function ReportScreen() {
  const [loading, setLoading] = useState(true);
  const [rawData, setRawData] = useState<ReportRow[]>([]);
  const [sessionDate, setSessionDate] = useState<Date | null>(null);
  const [participantCode, setParticipantCode] = useState<string | null>(null);
  const [adherence, setAdherence] = useState({ entries: 0, open: 0, rate: 100 });
  const [leaveSheetOpen, setLeaveSheetOpen] = useState(false);
  const latestLoad = useRef(0);

  const insets = useSafeAreaInsets();
  const { t, i18n } = useTranslation();
  const { colors } = useTenantTheme();
  const { showToast } = useToast();

  // Read through a ref so a new toast or translate function does not reload the report.
  const notifyFailure = useRef(() => {});
  notifyFailure.current = () => showToast(t('report.load_failed'));

  const fetchReportData = useCallback(async () => {
    const load = ++latestLoad.current;
    setLoading(true);
    try {
      const { id: pId, code: pCode } = await readParticipant();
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

  const fmtNum = (n: number) => formatCount(n, i18n.language);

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
          <TabScreenHeader
            participantCode={participantCode}
            title={t('report.title')}
            subtitle={t('report.subtitle')}
            onLeave={() => setLeaveSheetOpen(true)}
            style={{ marginBottom: 2 }}
          />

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

                <ProgressBar ratio={adherence.rate / 100} duration={280} />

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
  center: {
    paddingVertical: 48,
    justifyContent: 'center',
    alignItems: 'center',
  },
  card: {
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
    fontSize: 13,
    fontWeight: '600',
  },
  adherenceCount: {
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: -0.8,
    fontFamily: FONT.display,
  },
  adherenceMeta: {
    fontSize: 12.5,
  },
  emptyCard: {
    borderRadius: 22,
    borderWidth: 1,
    paddingVertical: 28,
    paddingHorizontal: 18,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 14,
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
    fontSize: 14,
    fontWeight: '600',
  },
});