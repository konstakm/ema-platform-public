import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  FlatList,
  Platform,
  RefreshControl,
  StyleSheet,
  View,
} from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Feather } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { Text } from '../../components/AppText';
import ReminderSetup from '../../components/ReminderSetup';
import { LeaveStudySheet } from '../../components/LeaveStudySheet';
import { PressableScale } from '../../components/PressableScale';
import { SegmentedControl } from '../../components/SegmentedControl';
import { TopScrollFade } from '../../components/TopScrollFade';
import { formatDate, formatTime } from '../../utils/format';
import { getLocalizedField } from '../../utils/i18n';
import { supabase } from '../../utils/supabase';
import { registerWebPush } from '../../utils/webPush';
import { getOfflineQueueCount, syncOfflineQueue } from '../../utils/offlineQueue';
import { syncLocalNotificationsAndTimezone } from '../../hooks/usePushNotifications';
import { BRAND } from '../../constants/brand';
import { useTenantTheme } from '../../constants/ThemeContext';
import { DimmedContent } from '../../constants/motion';

function TerracottaSelfCard({
  kicker,
  title,
  subtitle,
  warmStart,
  warmEnd,
  onWarm,
  shadowColor,
  onPress,
}: {
  kicker: string;
  title: string;
  subtitle: string;
  warmStart: string;
  warmEnd: string;
  onWarm: string;
  shadowColor: string;
  onPress: () => void;
}) {
  const gradId = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${kicker}: ${title}`}
      onPress={onPress}
      contentStyle={[
        styles.terracottaCard,
        {
          backgroundColor: warmStart,
          shadowColor,
        },
        Platform.OS === 'web'
          ? ({
              backgroundImage: `linear-gradient(135deg, ${warmStart} 0%, ${warmEnd} 100%)`,
            } as any)
          : null,
      ]}
    >
      {Platform.OS !== 'web' ? (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Svg width="100%" height="100%">
            <Defs>
              <LinearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
                <Stop offset="0" stopColor={warmStart} />
                <Stop offset="1" stopColor={warmEnd} />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" rx={24} fill={`url(#${gradId})`} />
          </Svg>
        </View>
      ) : null}

      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.terracottaKicker, { color: onWarm }]}>{kicker}</Text>
        <Text style={[styles.terracottaTitle, { color: onWarm }]}>{title}</Text>
        <Text style={[styles.terracottaSub, { color: onWarm }]}>{subtitle}</Text>
      </View>

      <View style={styles.terracottaArrow}>
        <Text style={[styles.terracottaArrowText, { color: onWarm }]}>→</Text>
      </View>
    </PressableScale>
  );
}

export default function HomeDashboard() {
  const [pendingSurveys, setPendingSurveys] = useState<any[]>([]);
  const [completedSurveys, setCompletedSurveys] = useState<any[]>([]);
  const [eventSurveys, setEventSurveys] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<'pending' | 'completed'>('pending');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [participantCode, setParticipantCode] = useState<string | null>(null);
  const [showInstallTip, setShowInstallTip] = useState(false);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [nextUpcomingTime, setNextUpcomingTime] = useState<string | null>(null);
  const [leaveSheetOpen, setLeaveSheetOpen] = useState(false);

  const router = useRouter();
  const insets = useSafeAreaInsets();
  const appState = useRef(AppState.currentState);
  const fetchSurveysRef = useRef<(isRefresh?: boolean) => Promise<void>>(async () => {});
  const { t, i18n } = useTranslation();
  const { colors, applyStudyTheme } = useTenantTheme();

  useEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const isStandalone =
        window.matchMedia?.('(display-mode: standalone)').matches ||
        (window.navigator as any).standalone === true;
      const dismissed = localStorage.getItem('ema_pwa_tip_dismissed') === 'true';
      if (!isStandalone && !dismissed) {
        setShowInstallTip(true);
      }
    }
  }, []);

  const installPlatform: 'ios' | 'android' | 'other' = (() => {
    if (Platform.OS !== 'web' || typeof navigator === 'undefined') return 'other';
    const ua = navigator.userAgent || '';
    if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
    if (/Android/i.test(ua)) return 'android';
    return 'other';
  })();

  const dismissInstallTip = () => {
    setShowInstallTip(false);
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      localStorage.setItem('ema_pwa_tip_dismissed', 'true');
    }
  };

  useEffect(() => {
    if (Platform.OS === 'web') {
      registerWebPush();

      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.getRegistrations().then((registrations) => {
          for (const registration of registrations) {
            registration.update();
          }
        });
      }
    }

    const subscription = AppState.addEventListener('change', (nextAppState) => {
      if (appState.current.match(/inactive|background/) && nextAppState === 'active') {
        fetchSurveysRef.current();
      }
      appState.current = nextAppState;
    });

    let handleWebFocus: () => void;
    let handleSWMessage: (event: MessageEvent) => void;
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      handleWebFocus = () => {
        if (document.visibilityState === 'visible') fetchSurveysRef.current();
      };
      handleSWMessage = (event: MessageEvent) => {
        if (event.data && event.data.type === 'PUSH_RECEIVED') fetchSurveysRef.current();
      };
      document.addEventListener('visibilitychange', handleWebFocus);
      window.addEventListener('focus', handleWebFocus);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.addEventListener('message', handleSWMessage);
      }
    }

    return () => {
      subscription.remove();
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        if (handleWebFocus) {
          document.removeEventListener('visibilitychange', handleWebFocus);
          window.removeEventListener('focus', handleWebFocus);
        }
        if (handleSWMessage && 'serviceWorker' in navigator) {
          navigator.serviceWorker.removeEventListener('message', handleSWMessage);
        }
      }
    };
  }, []);

  const fetchSurveys = useCallback(
    async (isRefresh = false) => {
      if (!isRefresh) setLoading(true);
      else setRefreshing(true);

      const syncRes = await syncOfflineQueue();
      setPendingSyncCount(syncRes.remaining ?? (await getOfflineQueueCount()));

      const pId = await AsyncStorage.getItem('participant_id');
      const pCode = await AsyncStorage.getItem('participant_code');
      setParticipantCode(pCode);

      if (!pId) {
        setLoading(false);
        setRefreshing(false);
        return;
      }

      const { data: pRow } = await supabase
        .from('participants')
        .select('study_id, studies(schedule_mode, theme, safety_config)')
        .eq('id', pId)
        .maybeSingle();

      const studyId = pRow?.study_id;
      const studyRel = (pRow as any)?.studies;
      const scheduleMode = studyRel?.schedule_mode || 'enrollment';
      if (studyRel?.theme || studyRel?.safety_config) {
        applyStudyTheme(studyRel.theme, studyRel.safety_config);
      }

      let surveysQuery = supabase
        .from('surveys')
        .select('*')
        .eq('is_active', true)
        .order('created_at', { ascending: false });
      if (studyId) surveysQuery = surveysQuery.eq('study_id', studyId);

      const { data: activeSurveys } = await surveysQuery;

      const { data: responsesData } = await supabase
        .from('responses')
        .select('survey_id, created_at')
        .eq('participant_id', pId);

      const { data: scheduleData } = await supabase
        .from('schedules')
        .select('*, surveys(*)')
        .eq('participant_id', pId);

      if (scheduleData) {
        syncLocalNotificationsAndTimezone(scheduleData, pId);
      }

      const completedEventSet = new Set(responsesData?.map((r) => r.survey_id) || []);
      const events = activeSurveys?.filter((s) => s.trigger_type === 'event') || [];
      setEventSurveys(
        scheduleMode === 'anchor_event'
          ? events.filter((s) => !completedEventSet.has(s.id))
          : events
      );

      const now = new Date();
      const pendingSch: any[] = [];
      const completedSch: any[] = [];
      let earliestFutureMs: number | null = null;

      if (scheduleData) {
        for (const sch of scheduleData) {
          if (!sch.surveys || !sch.surveys.is_active) continue;

          if (
            (sch.status === 'pending' || sch.status === 'sent') &&
            sch.expires_at &&
            new Date(sch.expires_at) < now
          ) {
            await supabase.from('schedules').update({ status: 'missed' }).eq('id', sch.id);
            continue;
          }

          const schItem = {
            ...sch.surveys,
            schedule_id: sch.id,
            trigger_time: sch.trigger_time,
            expires_at: sch.expires_at || null,
            status: sch.status,
          };

          if (sch.status === 'completed') {
            completedSch.push(schItem);
          } else if (sch.status !== 'missed') {
            const bufferNow = new Date(now.getTime() + 5 * 60000);
            const triggerMs = new Date(sch.trigger_time).getTime();
            if (
              sch.status === 'sent' ||
              (sch.status === 'pending' && triggerMs <= bufferNow.getTime())
            ) {
              pendingSch.push(schItem);
            } else if (sch.status === 'pending' && triggerMs > bufferNow.getTime()) {
              if (earliestFutureMs === null || triggerMs < earliestFutureMs) {
                earliestFutureMs = triggerMs;
              }
            }
          }
        }
      }

      setNextUpcomingTime(earliestFutureMs ? new Date(earliestFutureMs).toISOString() : null);

      const uniquePendingSch = Object.values(
        pendingSch.reduce((acc, curr) => {
          if (!acc[curr.id] || new Date(curr.trigger_time) > new Date(acc[curr.id].trigger_time)) {
            acc[curr.id] = curr;
          }
          return acc;
        }, {} as Record<string, any>)
      );

      uniquePendingSch.sort(
        (a: any, b: any) => new Date(b.trigger_time).getTime() - new Date(a.trigger_time).getTime()
      );
      completedSch.sort(
        (a, b) => new Date(b.trigger_time).getTime() - new Date(a.trigger_time).getTime()
      );

      setPendingSurveys(uniquePendingSch);
      setCompletedSurveys(completedSch);

      if (!isRefresh) setLoading(false);
      else setRefreshing(false);
    },
    [applyStudyTheme]
  );

  useEffect(() => {
    fetchSurveysRef.current = fetchSurveys;
  }, [fetchSurveys]);

  useFocusEffect(
    useCallback(() => {
      fetchSurveys();
    }, [fetchSurveys])
  );

  const handleRefresh = useCallback(() => {
    fetchSurveys(true);
  }, [fetchSurveys]);

  const greetingText = useMemo(() => {
    const h = new Date().getHours();
    if (h < 12) return t('dashboard.greeting_morning');
    if (h < 18) return t('dashboard.greeting_afternoon');
    return t('dashboard.greeting_evening');
  }, [t]);

  const fmtCount = (n: number) =>
    new Intl.NumberFormat(i18n.language === 'fi' ? 'fi-FI' : 'en-US').format(n);

  const segmentOptions = useMemo(
    () =>
      [
        {
          key: 'pending',
          label: `${t('dashboard.tab_pending')} (${fmtCount(pendingSurveys.length)})`,
        },
        {
          key: 'completed',
          label: `${t('dashboard.tab_completed')} (${fmtCount(completedSurveys.length)})`,
        },
      ] as const,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t, i18n.language, pendingSurveys.length, completedSurveys.length]
  );

  const currentDataset = activeTab === 'pending' ? pendingSurveys : completedSurveys;

  const renderItem = ({ item }: { item: any }) => {
    const isCompleted = activeTab === 'completed';
    const timeLabel =
      !isCompleted && item.expires_at
        ? t('dashboard.open_until', {
            time: formatTime(item.expires_at, i18n.language),
          })
        : item.trigger_time
        ? `${formatDate(item.trigger_time, i18n.language)} · ${formatTime(
            item.trigger_time,
            i18n.language
          )}`
        : formatDate(item.created_at, i18n.language);

    const cardBody = (
      <View
        style={[
          styles.surveyCard,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
          },
          isCompleted && styles.surveyCardCompleted,
        ]}
      >
        <View style={styles.cardTop}>
          <Text style={[styles.cardTitle, { color: colors.ink }]}>
            {getLocalizedField(item, i18n.language, 'title')}
          </Text>
          <View
            style={[
              styles.statusBadge,
              {
                backgroundColor: isCompleted ? colors.surfaceMuted : colors.sageSubtle,
              },
            ]}
          >
            <Text
              style={[
                styles.statusBadgeText,
                { color: isCompleted ? colors.inkMuted : colors.sageDeep },
              ]}
            >
              {isCompleted ? t('dashboard.badge_completed') : t('dashboard.badge_pending')}
            </Text>
          </View>
        </View>

        {!isCompleted ? (
          <Text style={[styles.cardDesc, { color: colors.inkSecondary }]} numberOfLines={2}>
            {getLocalizedField(item, i18n.language, 'description') ||
              t('dashboard.no_description')}
          </Text>
        ) : null}

        <View
          style={[
            styles.cardFoot,
            !isCompleted && { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10 },
          ]}
        >
          <Text
            style={[
              styles.cardTime,
              { color: colors.inkMuted, fontVariant: ['tabular-nums'] },
            ]}
          >
            {timeLabel}
          </Text>

          {!isCompleted ? (
            <View style={[styles.openPill, { backgroundColor: colors.ink }]}>
              <Text style={[styles.openPillText, { color: colors.onPrimary }]}>
                {t('dashboard.start')} →
              </Text>
            </View>
          ) : null}
        </View>
      </View>
    );

    if (isCompleted) {
      return cardBody;
    }

    return (
      <PressableScale
        accessibilityRole="button"
        onPress={() => {
          if (Platform.OS !== 'web') {
            Haptics.selectionAsync();
          }
          router.push(
            item.schedule_id
              ? `/survey/${item.id}?scheduleId=${item.schedule_id}`
              : `/survey/${item.id}`
          );
        }}
      >
        {cardBody}
      </PressableScale>
    );
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.canvas }]}>
      <DimmedContent style={styles.dimmedWrap}>
        <TopScrollFade />

        <FlatList
          data={loading ? [] : currentDataset}
          keyExtractor={(item) => item.schedule_id || item.id}
          renderItem={renderItem}
          contentContainerStyle={[
            styles.listContent,
            {
              paddingTop: Math.max(insets.top, 16) + 12,
              paddingBottom: Math.max(insets.bottom, 16) + 104,
            },
          ]}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              colors={[colors.sageDeep]}
              tintColor={colors.sageDeep}
            />
          }
          ListHeaderComponent={
            <View style={styles.headerStack}>
              {/* Editorial Header */}
              <View style={styles.edHeader}>
                <View style={styles.edHeaderLeft}>
                  <Text style={[styles.participantKicker, { color: colors.sageDeep }]}>
                    {participantCode
                      ? t('dashboard.participant_kicker', { code: participantCode })
                      : t('dashboard.participant_anon')}
                  </Text>
                  <Text style={[styles.edGreeting, { color: colors.ink }]}>
                    {greetingText}
                  </Text>
                  <Text
                    style={[
                      styles.edSub,
                      { color: colors.inkMuted, fontVariant: ['tabular-nums'] },
                    ]}
                  >
                    {t('dashboard.progress', {
                      done: fmtCount(completedSurveys.length),
                      open: fmtCount(pendingSurveys.length),
                    })}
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

              {/* Offline Sync Status Banner */}
              {pendingSyncCount > 0 ? (
                <View
                  style={[
                    styles.bannerCard,
                    {
                      backgroundColor: colors.sageSubtle,
                      borderColor: colors.borderStrong,
                    },
                  ]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.bannerTitle, { color: colors.sageDeep }]}>
                      {t('dashboard.sync_waiting', { count: pendingSyncCount })}
                    </Text>
                    <Text style={[styles.bannerBody, { color: colors.inkSecondary }]}>
                      {t('dashboard.sync_body')}
                    </Text>
                  </View>
                  <PressableScale
                    accessibilityRole="button"
                    onPress={() => fetchSurveys(true)}
                    contentStyle={styles.bannerIconBtn}
                  >
                    <Feather name="refresh-cw" size={15} color={colors.sageDeep} />
                  </PressableScale>
                </View>
              ) : null}

              <ReminderSetup />

              {/* Dismissible PWA Install Coach Banner (Web Only).
                  On iPhone and iPad ReminderSetup shows the home screen steps. */}
              {showInstallTip && installPlatform !== 'ios' ? (
                <View
                  style={[
                    styles.bannerCard,
                    {
                      backgroundColor: colors.sageSubtle,
                      borderColor: colors.borderStrong,
                    },
                  ]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.bannerTitle, { color: colors.sageDeep }]}>
                      {t('install.title')}
                    </Text>
                    <Text style={[styles.bannerBody, { color: colors.inkSecondary }]}>
                      {t(`install.body_${installPlatform}`)}
                    </Text>
                  </View>
                  <PressableScale
                    accessibilityRole="button"
                    accessibilityLabel={t('install.dismiss')}
                    onPress={dismissInstallTip}
                    contentStyle={styles.bannerIconBtn}
                  >
                    <Feather name="x" size={15} color={colors.sageDeep} />
                  </PressableScale>
                </View>
              ) : null}

              {/* Warm Terracotta Self-Initiated Entry Cards */}
              {eventSurveys.length > 0 ? (
                <View style={styles.eventStack}>
                  {eventSurveys.map((s) => {
                    const label =
                      i18n.language === 'fi' &&
                      (s.translations?.fi?.event_label || s.translations?.fi?.title)
                        ? s.translations?.fi?.event_label || s.translations?.fi?.title
                        : s.event_label || s.title || t('dashboard.self_entry');
                    const sub =
                      getLocalizedField(s, i18n.language, 'description') ||
                      t('dashboard.self_sub');
                    return (
                      <TerracottaSelfCard
                        key={s.id}
                        kicker={t('dashboard.self_kicker')}
                        title={label}
                        subtitle={sub}
                        warmStart={colors.warm}
                        warmEnd={colors.warmAlert}
                        onWarm={colors.onWarm}
                        shadowColor={colors.warmAlert}
                        onPress={() => {
                          if (Platform.OS !== 'web') {
                            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                          }
                          router.push(`/survey/${s.id}`);
                        }}
                      />
                    );
                  })}
                </View>
              ) : null}

              {/* Smooth Sliding Pending / Completed Segmented Control */}
              <SegmentedControl
                options={segmentOptions}
                value={activeTab}
                onChange={setActiveTab}
              />
            </View>
          }
          ListEmptyComponent={
            loading ? (
              <View style={styles.center}>
                <ActivityIndicator size="large" color={colors.sageDeep} />
              </View>
            ) : (
              <View
                style={[
                  styles.emptyCard,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                ]}
              >
                <Text style={[styles.emptyTitle, { color: colors.ink }]}>
                  {activeTab === 'pending'
                    ? t('dashboard.empty_pending')
                    : t('dashboard.empty_completed')}
                </Text>
                {activeTab === 'pending' && nextUpcomingTime ? (
                  <Text
                    style={[
                      styles.emptySub,
                      { color: colors.inkMuted, fontVariant: ['tabular-nums'] },
                    ]}
                  >
                    {t('dashboard.next_survey', {
                      time: formatTime(nextUpcomingTime, i18n.language),
                    })}
                  </Text>
                ) : null}
              </View>
            )
          }
        />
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
  dimmedWrap: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: BRAND.space[5],
    gap: 12,
    flexGrow: 1,
  },
  headerStack: {
    gap: 16,
    marginBottom: 4,
  },
  edHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
    paddingTop: 4,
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
  bannerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: BRAND.space[3],
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  bannerTitle: {
    fontSize: 12.5,
    fontWeight: '700',
    marginBottom: 2,
  },
  bannerBody: {
    fontSize: 12.5,
    lineHeight: 17,
  },
  bannerIconBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eventStack: {
    gap: 10,
  },
  terracottaCard: {
    borderRadius: 24,
    paddingVertical: 18,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 14,
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.22,
    shadowRadius: 24,
    elevation: 5,
  },
  terracottaKicker: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.9,
    textTransform: 'uppercase',
    opacity: 0.92,
    marginBottom: 4,
    fontFamily: Platform.OS === 'web' ? BRAND.fonts.mono : undefined,
  },
  terracottaTitle: {
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: -0.35,
    lineHeight: 22,
    fontFamily: Platform.OS === 'web' ? BRAND.fonts.display : undefined,
  },
  terracottaSub: {
    fontSize: 13,
    lineHeight: 18,
    opacity: 0.92,
    marginTop: 4,
  },
  terracottaArrow: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  terracottaArrowText: {
    fontSize: 18,
    fontWeight: '600',
  },
  surveyCard: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 18,
    gap: 10,
  },
  surveyCardCompleted: {
    opacity: 0.78,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  cardTitle: {
    flex: 1,
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.28,
    lineHeight: 21,
    fontFamily: Platform.OS === 'web' ? BRAND.fonts.display : undefined,
  },
  statusBadge: {
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: BRAND.radius.pill,
  },
  statusBadgeText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  cardDesc: {
    fontSize: 13.5,
    lineHeight: 19.5,
  },
  cardFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  cardTime: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '500',
  },
  openPill: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: BRAND.radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  openPillText: {
    fontSize: 13,
    fontWeight: '600',
  },
  center: {
    paddingVertical: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyCard: {
    borderRadius: 22,
    borderWidth: 1,
    paddingVertical: 28,
    paddingHorizontal: 18,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'center',
    lineHeight: 21,
  },
  emptySub: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 18,
  },
});
