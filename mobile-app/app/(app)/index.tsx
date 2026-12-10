import React, { useCallback, useId, useState } from 'react';
import {
  ActivityIndicator,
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
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from '../../utils/haptics';
import { Text } from '../../components/AppText';
import { LeaveStudySheet } from '../../components/LeaveStudySheet';
import { TabScreenHeader } from '../../components/TabScreenHeader';
import { PressableScale } from '../../components/PressableScale';
import { SegmentedControl } from '../../components/SegmentedControl';
import { TopScrollFade } from '../../components/TopScrollFade';
import { formatCount, formatDate, formatTime } from '../../utils/format';
import { getLocalizedField } from '../../utils/i18n';
import { useHomeSurveys } from '../../hooks/useHomeSurveys';
import { useHomeWebSignals } from '../../hooks/useHomeWebSignals';
import { BRAND, FONT } from '../../constants/brand';
import { useTenantTheme } from '../../constants/ThemeContext';
import { DimmedContent } from '../../constants/motion';
import ReminderSetup from '../../components/ReminderSetup';

function TerracottaSelfCard({
  kicker,
  title,
  subtitle,
  onPress,
}: {
  kicker: string;
  title: string;
  subtitle: string;
  onPress: () => void;
}) {
  const { colors } = useTenantTheme();
  const { warm: warmStart, warmAlert: warmEnd, onWarm } = colors;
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
          shadowColor: warmEnd,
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
  const accent = danger ? colors.danger : colors.sageDeep;
  return (
    <View
      accessibilityRole={danger ? 'alert' : undefined}
      style={[
        styles.bannerCard,
        danger
          ? { backgroundColor: colors.surface, borderColor: colors.danger }
          : { backgroundColor: colors.sageSubtle, borderColor: colors.borderStrong },
      ]}
    >
      {icon ? <Feather name={icon} size={15} color={accent} /> : null}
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
          <Feather name={action.icon} size={15} color={accent} />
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

  const hour = new Date().getHours();
  const greetingText = t(
    hour < 12 ? 'dashboard.greeting_morning' : hour < 18 ? 'dashboard.greeting_afternoon' : 'dashboard.greeting_evening'
  );

  const fmtCount = (n: number) => formatCount(n, i18n.language);

  const segmentOptions = [
    {
      key: 'pending',
      label: `${t('dashboard.tab_pending')} (${fmtCount(pendingSurveys.length)})`,
    },
    {
      key: 'completed',
      label: `${t('dashboard.tab_completed')} (${fmtCount(completedSurveys.length)})`,
    },
  ] as const;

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
              <TabScreenHeader
                participantCode={participantCode}
                title={greetingText}
                subtitle={t('dashboard.progress', {
                  done: fmtCount(completedSurveys.length),
                  open: fmtCount(pendingSurveys.length),
                })}
                onLeave={() => setLeaveSheetOpen(true)}
                subtitleStyle={{ fontVariant: ['tabular-nums'] }}
              />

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
                    const fiLabel =
                      i18n.language === 'fi'
                        ? s.translations?.fi?.event_label || s.translations?.fi?.title
                        : undefined;
                    const label = fiLabel || s.event_label || s.title || t('dashboard.self_entry');
                    const sub =
                      getLocalizedField(s, i18n.language, 'description') ||
                      t('dashboard.self_sub');
                    return (
                      <TerracottaSelfCard
                        key={s.id}
                        kicker={t('dashboard.self_kicker')}
                        title={label}
                        subtitle={sub}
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
  bannerLink: {
    minHeight: 44,
    alignSelf: 'flex-start',
    justifyContent: 'center',
    marginBottom: -8,
  },
  bannerLinkText: {
    fontSize: 13.5,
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
    fontFamily: FONT.mono,
  },
  terracottaTitle: {
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: -0.35,
    lineHeight: 22,
    fontFamily: FONT.display,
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
    fontFamily: FONT.display,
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
