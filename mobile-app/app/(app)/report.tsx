import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import Svg, {
  Circle,
  Defs,
  Line,
  LinearGradient,
  Path,
  Polygon,
  Rect,
  Stop,
  Text as SvgText,
} from 'react-native-svg';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';
import { Text } from '../../components/AppText';
import { LeaveStudySheet } from '../../components/LeaveStudySheet';
import { PressableScale } from '../../components/PressableScale';
import { useToast } from '../../components/SwipeToast';
import { TopScrollFade } from '../../components/TopScrollFade';
import { supabase } from '../../utils/supabase';
import { getLocalizedField } from '../../utils/i18n';
import { formatChartStamp } from '../../utils/format';
import { BRAND } from '../../constants/brand';
import { useTenantTheme } from '../../constants/ThemeContext';
import { DimmedContent, EASE_OUT } from '../../constants/motion';

// Colour is never the only cue: every series also gets its own dash pattern and
// marker shape (WCAG 1.4.1 Use of Color).
const SERIES_DASH: (string | undefined)[] = [undefined, '9 4', '2 4', '10 3 2 3', '5 3'];
const SERIES_MARKERS = ['circle', 'square', 'diamond', 'triangle', 'circle'] as const;

function SeriesMarker({
  shape,
  cx,
  cy,
  r,
  color,
  surfaceColor,
}: {
  shape: (typeof SERIES_MARKERS)[number];
  cx: number;
  cy: number;
  r: number;
  color: string;
  surfaceColor: string;
}) {
  const common = {
    fill: surfaceColor,
    stroke: color,
    strokeWidth: 2.5,
    strokeLinejoin: 'round' as const,
  };
  if (shape === 'square') {
    return <Rect x={cx - r} y={cy - r} width={r * 2} height={r * 2} rx={1.5} {...common} />;
  }
  if (shape === 'diamond') {
    const d = r * 1.3;
    return (
      <Polygon
        points={`${cx},${cy - d} ${cx + d},${cy} ${cx},${cy + d} ${cx - d},${cy}`}
        {...common}
      />
    );
  }
  if (shape === 'triangle') {
    const d = r * 1.3;
    return (
      <Polygon
        points={`${cx},${cy - d} ${cx + d},${cy + d * 0.8} ${cx - d},${cy + d * 0.8}`}
        {...common}
      />
    );
  }
  return <Circle cx={cx} cy={cy} r={r} {...common} />;
}

function buildLinearSvgPath(pts: { x: number; y: number }[]) {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length; i++) {
    d += ` L ${pts[i].x} ${pts[i].y}`;
  }
  return d;
}

export default function ReportScreen() {
  const { width: windowWidth } = useWindowDimensions();
  const [loading, setLoading] = useState(true);
  const [rawData, setRawData] = useState<any[]>([]);
  const [hiddenQuestions, setHiddenQuestions] = useState<Set<string>>(new Set());
  const [sessionDate, setSessionDate] = useState<Date | null>(null);
  const [participantCode, setParticipantCode] = useState<string | null>(null);
  const [completedEntriesCount, setCompletedEntriesCount] = useState(0);
  const [openCount, setOpenCount] = useState(0);
  const [adherenceRate, setAdherenceRate] = useState(100);
  const [barWidth, setBarWidth] = useState(0);
  const [leaveSheetOpen, setLeaveSheetOpen] = useState(false);

  const insets = useSafeAreaInsets();
  const { t, i18n } = useTranslation();
  const { colors, chartColors } = useTenantTheme();
  const { showToast } = useToast();
  const reduced = useReducedMotion();
  const plotGradId = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  const adherenceFillW = useSharedValue(0);

  const fetchReportData = useCallback(async () => {
    setLoading(true);
    const [pId, pCode] = await Promise.all([
      AsyncStorage.getItem('participant_id'),
      AsyncStorage.getItem('participant_code'),
    ]);
    setParticipantCode(pCode);

    if (!pId) {
      setLoading(false);
      return;
    }

    const [respRes, schedRes, pRes] = await Promise.all([
      supabase
        .from('responses')
        .select(
          'survey_id, schedule_id, created_at, answer_value, surveys(title, translations), questions(text, question_type, options, translations)'
        )
        .eq('participant_id', pId)
        .order('created_at', { ascending: true }),
      supabase
        .from('schedules')
        .select('id, status, trigger_time')
        .eq('participant_id', pId),
      supabase
        .from('participants')
        .select('estimated_session_date, actual_session_date')
        .eq('id', pId)
        .single(),
    ]);

    const rows = respRes.data || [];
    setRawData(rows);

    // Distinct check-in sessions completed
    const distinctCheckins = new Set(
      rows.map((r: any) =>
        r.schedule_id ? `sch_${r.schedule_id}` : `ev_${r.survey_id}_${r.created_at?.slice(0, 16)}`
      )
    );

    const schedules = schedRes.data || [];
    const nowMs = Date.now() + 5 * 60000;
    let completedSch = 0;
    let missedSch = 0;
    let openSch = 0;
    schedules.forEach((s: any) => {
      if (s.status === 'completed') completedSch++;
      else if (s.status === 'missed') missedSch++;
      else if (s.status === 'sent' || new Date(s.trigger_time).getTime() <= nowMs) openSch++;
    });

    const totalDue = completedSch + missedSch + openSch;
    const rate = totalDue > 0 ? Math.round((completedSch / totalDue) * 100) : distinctCheckins.size > 0 ? 100 : 0;

    setCompletedEntriesCount(Math.max(completedSch, distinctCheckins.size));
    setOpenCount(openSch);
    setAdherenceRate(rate);

    if (pRes.data) {
      const d = pRes.data.actual_session_date || pRes.data.estimated_session_date;
      if (d) setSessionDate(new Date(d));
    }

    setLoading(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      fetchReportData();
    }, [fetchReportData])
  );

  useEffect(() => {
    const target = barWidth * Math.max(0, Math.min(1, adherenceRate / 100));
    if (reduced) {
      adherenceFillW.set(target);
    } else {
      adherenceFillW.set(withTiming(target, { duration: 280, easing: EASE_OUT }));
    }
  }, [adherenceFillW, adherenceRate, barWidth, reduced]);

  const adherenceFillStyle = useAnimatedStyle(() => ({
    width: adherenceFillW.get(),
  }));

  const toggleQuestion = (qText: string) => {
    if (Platform.OS !== 'web') Haptics.selectionAsync();
    setHiddenQuestions((prev) => {
      const next = new Set(prev);
      if (next.has(qText)) next.delete(qText);
      else next.add(qText);
      return next;
    });
  };

  const chartData = useMemo(() => {
    if (!rawData || rawData.length === 0) return null;

    const dailyResponses = rawData.filter((r) => {
      let val = r.answer_value;
      if (val && typeof val === 'object' && val.value !== undefined) val = val.value;
      return val !== null && val !== '' && !isNaN(Number(val));
    });

    if (dailyResponses.length === 0) return null;

    const dateMap = new Map<string, { label: string; time: number }>();
    dailyResponses.forEach((r) => {
      const d = new Date(r.created_at);
      const sessionKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
        2,
        '0'
      )}-${String(d.getDate()).padStart(2, '0')} ${d.getHours()}h`;
      if (!dateMap.has(sessionKey)) {
        dateMap.set(sessionKey, {
          label: formatChartStamp(d, i18n.language),
          time: d.getTime(),
        });
      }
    });

    const uniqueSessions = Array.from(dateMap.keys()).sort(
      (a, b) => dateMap.get(a)!.time - dateMap.get(b)!.time
    );
    const labels = uniqueSessions.map((k) => dateMap.get(k)!.label);

    const questionsMap = new Map<string, Map<string, number>>();
    dailyResponses.forEach((r) => {
      const q = r.questions as any;
      if (!q) return;
      const qText = getLocalizedField(q, i18n.language, 'text');
      if (!qText) return;

      let val = r.answer_value;
      if (val && typeof val === 'object' && val.value !== undefined) {
        val = val.value;
      }

      const numVal = parseFloat(val);
      if (isNaN(numVal)) return;

      const maxScale = Number(q.options?.scale || q.options?.max || 100);
      const minScale = Number(q.options?.min ?? (q.options?.scale ? 1 : 0));
      const normalized =
        maxScale > minScale && maxScale !== 100
          ? Math.round(((numVal - minScale) / (maxScale - minScale)) * 100)
          : numVal;

      if (!questionsMap.has(qText)) {
        questionsMap.set(qText, new Map());
      }

      const d = new Date(r.created_at);
      const sessionKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
        2,
        '0'
      )}-${String(d.getDate()).padStart(2, '0')} ${d.getHours()}h`;

      questionsMap.get(qText)!.set(sessionKey, normalized);
    });

    const series: {
      text: string;
      color: string;
      index: number;
      values: (number | null)[];
    }[] = [];
    const legendItems: { text: string; color: string }[] = [];
    let colorIndex = 0;

    Array.from(questionsMap.keys()).forEach((qText) => {
      const dataMap = questionsMap.get(qText)!;
      const color = chartColors[colorIndex % chartColors.length];
      colorIndex++;

      legendItems.push({ text: qText, color });
      if (hiddenQuestions.has(qText)) return;

      series.push({
        text: qText,
        color,
        index: colorIndex - 1,
        values: uniqueSessions.map((k) => (dataMap.has(k) ? dataMap.get(k)! : null)),
      });
    });

    let interventionIndex = -1;
    if (sessionDate && uniqueSessions.length > 0) {
      const sTime = sessionDate.getTime();
      let closestDiff = Infinity;
      uniqueSessions.forEach((key, idx) => {
        const diff = Math.abs(dateMap.get(key)!.time - sTime);
        if (diff < closestDiff) {
          closestDiff = diff;
          interventionIndex = idx;
        }
      });
    }

    return { labels, series, legendItems, interventionIndex };
  }, [rawData, hiddenQuestions, i18n.language, sessionDate, chartColors]);

  const downloadCSV = () => {
    if (Platform.OS === 'web') {
      const escapeCsvCell = (val: unknown) => {
        let s = String(val ?? '');
        if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
        return `"${s.replace(/"/g, '""')}"`;
      };
      let csv = 'Date,Survey,Question,Answer\n';
      rawData.forEach((r) => {
        const date = new Date(r.created_at).toISOString();
        const survey = getLocalizedField(r.surveys, i18n.language, 'title') || 'Unknown';
        const question = getLocalizedField(r.questions, i18n.language, 'text') || 'Unknown';

        let answer = r.answer_value;
        if (answer && typeof answer === 'object' && answer.value !== undefined) {
          answer = answer.value;
        } else if (typeof answer === 'object') {
          answer = JSON.stringify(answer);
        }

        csv += `${date},${escapeCsvCell(survey)},${escapeCsvCell(question)},${escapeCsvCell(
          answer
        )}\n`;
      });

      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute(
        'download',
        `${participantCode || 'ema'}-report.csv`
      );
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      showToast(t('report.export_toast'));
    } else {
      Haptics.selectionAsync();
      showToast(t('report.notice_msg'));
    }
  };

  const fmtNum = (n: number) =>
    new Intl.NumberFormat(i18n.language === 'fi' ? 'fi-FI' : 'en-US').format(n);

  // SVG Chart Geometry
  const svgHeight = 216;
  const padLeft = 34;
  const padRight = 36;
  const padTop = 18;
  const padBottom = 32;
  const plotH = svgHeight - padTop - padBottom;
  const labelCount = chartData?.labels.length || 1;
  const minChartWidth = Math.max(240, Math.min(windowWidth, 420) - 78);
  const svgWidth = Math.max(
    minChartWidth,
    padLeft + padRight + Math.max(1, labelCount - 1) * 82
  );
  const plotW = svgWidth - padLeft - padRight;

  const getX = (idx: number) =>
    labelCount <= 1 ? padLeft + plotW / 2 : padLeft + (idx / (labelCount - 1)) * plotW;
  const getY = (val: number) =>
    padTop + plotH - (Math.max(0, Math.min(100, val)) / 100) * plotH;

  return (
    <View style={[styles.root, { backgroundColor: colors.canvas }]}>
      <DimmedContent style={styles.root}>
        <TopScrollFade />

        <ScrollView
          contentContainerStyle={[
            styles.scroll,
            {
              paddingTop: Math.max(insets.top, 16) + 12,
              paddingBottom: Math.max(insets.bottom, 16) + 104,
            },
          ]}
        >
          {/* Editorial Header */}
          <View style={styles.edHeader}>
            <View style={styles.edHeaderLeft}>
              <Text style={[styles.participantKicker, { color: colors.sageDeep }]}>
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
                if (Platform.OS !== 'web') Haptics.selectionAsync();
                setLeaveSheetOpen(true);
              }}
              contentStyle={[
                styles.leavePill,
                {
                  backgroundColor: colors.surface,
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
                    {fmtNum(completedEntriesCount)}
                  </Text>
                </View>

                <View
                  onLayout={(e) => setBarWidth(e.nativeEvent.layout.width)}
                  style={[styles.progressTrack, { backgroundColor: colors.border }]}
                >
                  <Animated.View
                    style={[
                      styles.progressFill,
                      { backgroundColor: colors.sageDeep },
                      adherenceFillStyle,
                    ]}
                  />
                </View>

                <Text
                  style={[
                    styles.adherenceMeta,
                    { color: colors.inkMuted, fontVariant: ['tabular-nums'] },
                  ]}
                >
                  {t('report.adherence_meta', {
                    rate: adherenceRate,
                    open: fmtNum(openCount),
                  })}
                </Text>
              </View>

              {/* Multi-Series Trajectory Card */}
              {chartData === null ? (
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
                <>
                  <View
                    style={[
                      styles.card,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <View style={styles.chartCardHeader}>
                      <Text style={[styles.subtitle, { color: colors.ink }]}>
                        {t('report.daily_progression')}
                      </Text>
                      <View
                        style={[
                          styles.scaleBadge,
                          { backgroundColor: colors.sageSubtle },
                        ]}
                      >
                        <Text
                          style={[styles.scaleBadgeText, { color: colors.sageDeep }]}
                        >
                          {t('report.scale_badge')}
                        </Text>
                      </View>
                    </View>

                    {chartData.series.length > 0 ? (
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        accessible
                        accessibilityRole="image"
                        accessibilityLabel={`${t('report.daily_progression')}: ${chartData.series
                          .map((s) => {
                            const vals = s.values.filter(
                              (v): v is number => v !== null
                            );
                            return vals.length
                              ? `${s.text} ${vals[0]} → ${vals[vals.length - 1]}`
                              : s.text;
                          })
                          .join('; ')}`}
                      >
                        <Svg width={svgWidth} height={svgHeight}>
                          <Defs>
                            <LinearGradient
                              id={plotGradId}
                              x1="0"
                              y1="0"
                              x2="0"
                              y2="1"
                            >
                              <Stop
                                offset="0"
                                stopColor={colors.plotTint}
                                stopOpacity="0.88"
                              />
                              <Stop
                                offset="1"
                                stopColor={colors.surface}
                                stopOpacity="0.18"
                              />
                            </LinearGradient>
                          </Defs>

                          <Rect
                            x={padLeft}
                            y={padTop}
                            width={plotW}
                            height={plotH}
                            rx={12}
                            fill={`url(#${plotGradId})`}
                          />

                          {[100, 75, 50, 25, 0].map((tick) => {
                            const y = getY(tick);
                            return (
                              <React.Fragment key={tick}>
                                <Line
                                  x1={padLeft}
                                  y1={y}
                                  x2={padLeft + plotW}
                                  y2={y}
                                  stroke={colors.border}
                                  strokeWidth="1"
                                  strokeDasharray="3 4"
                                />
                                <SvgText
                                  x={padLeft - 8}
                                  y={y + 4}
                                  fontSize="10"
                                  fill={colors.inkMuted}
                                  textAnchor="end"
                                >
                                  {tick}
                                </SvgText>
                              </React.Fragment>
                            );
                          })}

                          {chartData.interventionIndex !== -1 ? (
                            <Line
                              x1={getX(chartData.interventionIndex)}
                              y1={padTop}
                              x2={getX(chartData.interventionIndex)}
                              y2={padTop + plotH}
                              stroke={colors.warmText}
                              strokeWidth="1.75"
                              strokeDasharray="4 4"
                            />
                          ) : null}

                          {chartData.series.map((s, sIdx) => {
                            const pts = s.values
                              .map((v, idx) =>
                                v === null ? null : { x: getX(idx), y: getY(v), v }
                              )
                              .filter(Boolean) as {
                              x: number;
                              y: number;
                              v: number;
                            }[];
                            return (
                              <React.Fragment key={sIdx}>
                                <Path
                                  d={buildLinearSvgPath(pts)}
                                  fill="none"
                                  stroke={s.color}
                                  strokeWidth="2.6"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeDasharray={
                                    SERIES_DASH[s.index % SERIES_DASH.length]
                                  }
                                />
                                {pts.map((pt, pIdx) => (
                                  <SeriesMarker
                                    key={pIdx}
                                    shape={
                                      SERIES_MARKERS[
                                        s.index % SERIES_MARKERS.length
                                      ]
                                    }
                                    cx={pt.x}
                                    cy={pt.y}
                                    r={4.2}
                                    color={s.color}
                                    surfaceColor={colors.surface}
                                  />
                                ))}
                              </React.Fragment>
                            );
                          })}

                          {chartData.labels.map((lbl, idx) => (
                            <SvgText
                              key={idx}
                              x={getX(idx)}
                              y={svgHeight - 8}
                              fontSize="10"
                              fill={colors.inkMuted}
                              textAnchor="middle"
                            >
                              {lbl}
                            </SvgText>
                          ))}
                        </Svg>
                      </ScrollView>
                    ) : (
                      <View style={styles.centerBox}>
                        <Text style={{ color: colors.inkMuted }}>
                          {t('report.select_question')}
                        </Text>
                      </View>
                    )}
                  </View>

                  {/* Interactive Metric Toggle Card */}
                  <View
                    style={[
                      styles.card,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <Text style={[styles.legendTitle, { color: colors.inkMuted }]}>
                      {t('report.toggle_questions')}
                    </Text>

                    {chartData.interventionIndex !== -1 ? (
                      <View
                        style={[
                          styles.interventionRow,
                          { borderBottomColor: colors.border },
                        ]}
                      >
                        <View
                          style={[
                            styles.interventionDash,
                            { backgroundColor: colors.warmText },
                          ]}
                        />
                        <Text
                          style={[
                            styles.interventionLabel,
                            { color: colors.warmText },
                          ]}
                        >
                          {t('report.intervention_date')}
                        </Text>
                      </View>
                    ) : null}

                    {chartData.legendItems.map((item, idx) => {
                      const isHidden = hiddenQuestions.has(item.text);
                      return (
                        <PressableScale
                          key={idx}
                          accessibilityRole="button"
                          accessibilityLabel={item.text}
                          accessibilityState={{ selected: !isHidden }}
                          onPress={() => toggleQuestion(item.text)}
                          contentStyle={[
                            styles.legendItem,
                            idx < chartData.legendItems.length - 1 && {
                              borderBottomWidth: 1,
                              borderBottomColor: colors.border,
                            },
                            isHidden && { opacity: 0.52 },
                          ]}
                        >
                          <Svg width={28} height={14} accessible={false}>
                            <Line
                              x1={0}
                              y1={7}
                              x2={28}
                              y2={7}
                              stroke={isHidden ? colors.borderStrong : item.color}
                              strokeWidth="2.5"
                              strokeDasharray={SERIES_DASH[idx % SERIES_DASH.length]}
                            />
                            <SeriesMarker
                              shape={SERIES_MARKERS[idx % SERIES_MARKERS.length]}
                              cx={14}
                              cy={7}
                              r={4}
                              color={isHidden ? colors.borderStrong : item.color}
                              surfaceColor={colors.surface}
                            />
                          </Svg>
                          <Text
                            style={[
                              styles.legendText,
                              { color: isHidden ? colors.inkMuted : colors.ink },
                              isHidden && styles.legendTextHidden,
                            ]}
                            numberOfLines={2}
                          >
                            {item.text}
                          </Text>
                          <Feather
                            name={isHidden ? 'eye-off' : 'eye'}
                            size={16}
                            color={isHidden ? colors.inkMuted : item.color}
                          />
                        </PressableScale>
                      );
                    })}
                  </View>
                </>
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
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.9,
    textTransform: 'uppercase',
    marginBottom: 6,
    fontFamily: Platform.OS === 'web' ? BRAND.fonts.mono : undefined,
  },
  edGreeting: {
    fontSize: 30,
    fontWeight: '700',
    letterSpacing: -0.9,
    lineHeight: 33,
    fontFamily: Platform.OS === 'web' ? BRAND.fonts.display : undefined,
  },
  edSub: {
    marginTop: 6,
    fontSize: 13.5,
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
    fontSize: 12.5,
    fontWeight: '600',
  },
  center: {
    paddingVertical: 48,
    justifyContent: 'center',
    alignItems: 'center',
  },
  centerBox: {
    height: 160,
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
    borderRadius: BRAND.radius.pill,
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
  chartCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  subtitle: {
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: -0.25,
    fontFamily: Platform.OS === 'web' ? BRAND.fonts.display : undefined,
  },
  scaleBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: BRAND.radius.pill,
  },
  scaleBadgeText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  legendTitle: {
    fontSize: 12.5,
    fontWeight: '700',
    marginBottom: 2,
  },
  interventionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
  },
  interventionDash: {
    width: 14,
    height: 3,
    borderRadius: 2,
  },
  interventionLabel: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
  },
  legendText: {
    fontSize: 14,
    flex: 1,
    fontWeight: '500',
  },
  legendTextHidden: {
    textDecorationLine: 'line-through',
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
