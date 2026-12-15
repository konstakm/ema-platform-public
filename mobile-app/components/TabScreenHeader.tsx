import React from 'react';
import { StyleSheet, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { useTranslation } from 'react-i18next';
import * as Haptics from '../utils/haptics';
import { Text } from './AppText';
import { PressableScale } from './PressableScale';
import { BRAND, FONT } from '../constants/brand';
import { useTenantTheme } from '../constants/ThemeContext';

interface TabScreenHeaderProps {
  participantCode: string | null;
  title: string;
  subtitle: string;
  /** Opens the leave-study sheet. The screen mounts the sheet at its root so it covers the whole screen. */
  onLeave: () => void;
  style?: StyleProp<ViewStyle>;
  subtitleStyle?: StyleProp<TextStyle>;
}

/** Header of the Home, Chat and Progress tabs: participant code, title, subtitle and the Leave pill. */
export function TabScreenHeader({
  participantCode,
  title,
  subtitle,
  onLeave,
  style,
  subtitleStyle,
}: TabScreenHeaderProps) {
  const { t } = useTranslation();
  const { colors } = useTenantTheme();

  return (
    <View style={[styles.header, style]}>
      <View style={styles.headerLeft}>
        <Text style={[styles.kicker, { color: colors.ink }]}>
          {participantCode
            ? t('dashboard.participant_kicker', { code: participantCode })
            : t('dashboard.participant_anon')}
        </Text>
        <Text style={[styles.title, { color: colors.ink }]}>{title}</Text>
        <Text style={[styles.subtitle, { color: colors.inkMuted }, subtitleStyle]}>{subtitle}</Text>
      </View>

      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={t('dashboard.account')}
        onPress={() => {
          Haptics.selectionAsync();
          onLeave();
        }}
        contentStyle={[styles.leavePill, { backgroundColor: colors.surface, borderColor: colors.border }]}
      >
        <Text style={[styles.leavePillText, { color: colors.inkSecondary }]}>
          {t('dashboard.leave_pill')}
        </Text>
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
    paddingTop: 4,
  },
  headerLeft: {
    flex: 1,
    minWidth: 0,
  },
  kicker: {
    fontSize: BRAND.fontSize['2xs'],
    fontWeight: '700',
    letterSpacing: 0.9,
    textTransform: 'uppercase',
    marginBottom: 6,
    fontFamily: FONT.mono,
  },
  title: {
    fontSize: BRAND.fontSize.display,
    fontWeight: '700',
    letterSpacing: -0.9,
    lineHeight: 33,
    fontFamily: FONT.display,
  },
  subtitle: {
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
});
