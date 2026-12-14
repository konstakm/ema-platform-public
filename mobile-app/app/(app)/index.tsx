import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  RefreshControl,
  StyleSheet,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from '../../utils/haptics';
import { Text } from '../../components/AppText';
import { GradientFill } from '../../components/GradientFill';
import { LeaveStudySheet } from '../../components/LeaveStudySheet';
import { PressableScale } from '../../components/PressableScale';
import { SegmentedControl } from '../../components/SegmentedControl';
import { TopScrollFade } from '../../components/TopScrollFade';
import { formatDate, formatTime } from '../../utils/format';
import { getLocalizedField } from '../../utils/i18n';
import { useHomeSurveys } from '../../hooks/useHomeSurveys';
import { useHomeWebSignals } from '../../hooks/useHomeWebSignals';
import { BRAND } from '../../constants/brand';
import { useTenantTheme } from '../../constants/ThemeContext';
import { DimmedContent } from '../../constants/motion';
import ReminderSetup from '../../components/ReminderSetup';

function TerracottaSelfCard({
  kicker,
  title,
  subtitle,
  slateStart,
  slateEnd,
  accent,
  textColor,
  shadowColor,
  onPress,
}: {
  kicker: string;
  title: string;
  subtitle: string;
  slateStart: string;
  slateEnd: string;
  accent: string;
  textColor: string;
  shadowColor: string;
  onPress: () => void;
}) {
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${kicker}: ${title}`}
      onPress={onPress}
      contentStyle={[
        styles.terracottaCard,
        {
          backgroundColor: slateStart,
          shadowColor,
        },
      ]}
    >
      <GradientFill from={slateStart} to={slateEnd} direction="diagonal" radius={24} />

      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={styles.terracottaKickerRow}>
          <View style={[styles.terracottaDot, { backgroundColor: accent }]} />
          <Text style={[styles.terracottaKicker, { color: textColor }]}>{kicker}</Text>
        </View>
        <Text style={[styles.terracottaTitle, { color: textColor }]}>{title}</Text>
        <Text style={[styles.terracottaSub, { color: textColor }]}>{subtitle}</Text>
      </View>

      <View style={styles.terracottaArrow}>
        <Text style={[styles.terracottaArrowText, { color: textColor }]}>→</Text>
      </View>
    </PressableScale>
  );
}

function Banner({
  title,
  body,
  danger,
  icon,
  link,
  action,
}: {
  title: string;
  body: string;
  danger?: boolean;
  icon?: React.ComponentProps<typeof Feather>['name'];
  link?: { label: string; onPress: () => void };
  action?: { icon: React.ComponentProps<typeof Feather>['name']; label?: string; onPress: () => void };
}) {
  const { colors } = useTenantTheme();
  const accent = colors.ink;
  const iconColor = danger ? colors.warmAlert : colors.inkSecondary;
  return (
    <View
      accessibilityRole={danger ? 'alert' : undefined}
      style={[
        styles.bannerCard,
        danger
          ? { backgroundColor: colors.noticeBg, borderColor: 'transparent' }
          : { backgroundColor: colors.sageSubtle, borderColor: colors.borderStrong },
      ]}
    >
      {icon ? <Feather name={icon} size={15} color={iconColor} /> : null}
      <View style={{ flex: 1 }}>
        <Text style={[styles.bannerTitle, { color: accent }]}>{title}</Text>
        <Text style={[styles.bannerBody, { color: colors.inkSecondary }]}>{body}</Text>
        {link ? (
          <PressableScale accessibilityRole="link" onPress={link.onPress} contentStyle={styles.bannerLink}>
            <Text style={[styles.bannerLinkText, { color: accent }]}>{link.label}</Text>
          </PressableScale>
        ) : null}
      </View>
      {action ? (
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={action.label}
          onPress={action.onPress}
          contentStyle={styles.bannerIconBtn}
        >
          <Feather name={action.icon} size={15} color={iconColor} />
        </PressableScale>
      ) : null}
    </View>
  );
}

export default function HomeDashboard() {
  const [activeTab, setActiveTab] = useState<'pending' | 'completed'>('pending');
  const [leaveSheetOpen, setLeaveSheetOpen] = useState(false);

  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, i18n } = useTranslation();
  const { colors } = useTenantTheme();
  const {
    fetchSurveys,
    pendingSurveys,
    completedSurveys,
    eventSurveys,
    loading,
    refreshing,
    participantCode,
    pendingSyncCount,
    nextUpcomingTime,
  } = useHomeSurveys();
  const { canInstall, showInstallTip, notificationsBlocked, installPlatform, dismissInstallTip, handleInstall } =
    useHomeWebSignals(fetchSurveys);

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
            shadowColor: colors.shadow,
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
              { backgroundColor: isCompleted ? colors.surfaceMuted : colors.chipTop },
            ]}
          >
            {!isCompleted ? (
              <GradientFill
                from={colors.chipTop}
                to={colors.chipBottom}
                direction="vertical"
                radius={BRAND.radius.pill}
              />
            ) : null}
            <Text
              style={[
                styles.statusBadgeText,
                { color: isCompleted ? colors.inkMuted : colors.ink },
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
              paddingTop: Math.max(insets.top, 16) + 24,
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
                  <Text style={[styles.participantKicker, { color: colors.ink }]}>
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
                    Haptics.selectionAsync();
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

              {pendingSyncCount > 0 ? (
                <Banner
                  title={t('dashboard.sync_waiting', { count: pendingSyncCount })}
                  body={t('dashboard.sync_body')}
                  action={{ icon: 'refresh-cw', onPress: () => fetchSurveys(true) }}
                />
              ) : null}

              {notificationsBlocked ? (
                <Banner
                  danger
                  icon="bell-off"
                  title={t('notifications_blocked.title')}
                  body={t(`notifications_blocked.body_${installPlatform}`)}
                />
              ) : null}

              <ReminderSetup />

              {/* Dismissible PWA install tip (web only). On iPhone and iPad ReminderSetup shows the steps. */}
              {showInstallTip && installPlatform !== 'ios' ? (
                <Banner
                  title={t('install.title')}
                  body={t(canInstall ? 'install.body_direct' : `install.body_${installPlatform}`)}
                  link={canInstall ? { label: t('install.action'), onPress: handleInstall } : undefined}
                  action={{ icon: 'x', label: t('install.dismiss'), onPress: dismissInstallTip }}
                />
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
                        slateStart={colors.slateStart}
                        slateEnd={colors.slateEnd}
                        accent={colors.warm}
                        textColor={colors.dockTextActive}
                        shadowColor={colors.slateEnd}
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
    fontSize: BRAND.fontSize.sm,
    fontWeight: '700',
    marginBottom: 2,
  },
  bannerBody: {
    fontSize: BRAND.fontSize.sm,
    lineHeight: 17,
  },
  bannerLink: {
    minHeight: 44,
    alignSelf: 'flex-start',
    justifyContent: 'center',
    marginBottom: -8,
  },
  bannerLinkText: {
    fontSize: BRAND.fontSize.md,
    fontWeight: '700',
    textDecorationLine: 'underline',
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
    shadowOpacity: 0.18,
    shadowRadius: 24,
    elevation: 5,
  },
  terracottaKicker: {
    fontSize: BRAND.fontSize['2xs'],
    fontWeight: '700',
    letterSpacing: 0.9,
    textTransform: 'uppercase',
    opacity: 0.8,
    fontFamily: Platform.OS === 'web' ? BRAND.fonts.mono : undefined,
  },
  terracottaTitle: {
    fontSize: BRAND.fontSize.lg,
    fontWeight: '700',
    letterSpacing: -0.35,
    lineHeight: 22,
    fontFamily: Platform.OS === 'web' ? BRAND.fonts.display : undefined,
  },
  terracottaSub: {
    fontSize: BRAND.fontSize.sm,
    lineHeight: 18,
    opacity: 0.92,
    marginTop: 4,
  },
  terracottaKickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginBottom: 4,
  },
  terracottaDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  terracottaArrow: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  terracottaArrowText: {
    fontSize: BRAND.fontSize.title,
    fontWeight: '600',
  },
  surveyCard: {
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.06,
    shadowRadius: 20,
    elevation: 1,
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
    fontSize: BRAND.fontSize.headline,
    fontWeight: '700',
    letterSpacing: -0.28,
    lineHeight: 21,
    fontFamily: Platform.OS === 'web' ? BRAND.fonts.display : undefined,
  },
  statusBadge: {
    overflow: 'hidden',
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: BRAND.radius.pill,
  },
  statusBadgeText: {
    fontSize: BRAND.fontSize.xs,
    fontWeight: '700',
  },
  cardDesc: {
    fontSize: BRAND.fontSize.md,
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
    fontSize: BRAND.fontSize.sm,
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
    fontSize: BRAND.fontSize.sm,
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
    fontSize: BRAND.fontSize.callout,
    fontWeight: '600',
    textAlign: 'center',
    lineHeight: 21,
  },
  emptySub: {
    fontSize: BRAND.fontSize.sm,
    textAlign: 'center',
    lineHeight: 18,
  },
});
