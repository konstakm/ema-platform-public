import React, { useState } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import * as Haptics from '../utils/haptics';
import { useTranslation } from 'react-i18next';
import { Text, TextInput } from './AppText';
import { Button } from './Button';
import { DraggableSheet } from './DraggableSheet';
import { ColorFadeText, PressableScale } from './PressableScale';
import { useToast } from './SwipeToast';
import { supabase } from '../utils/supabase';
import { clearParticipantDevice } from '../utils/clearLocalData';
import { syncOfflineQueue } from '../utils/offlineQueue';
import { BRAND } from '../constants/brand';
import { useTenantTheme, type ThemePreference } from '../constants/ThemeContext';

interface LeaveStudySheetProps {
  visible: boolean;
  onClose: () => void;
}

/**
 * Shared 1:1 Draggable Leave Study & Preferences Sheet:
 * - Quick Appearance (System / Light / Dark) & Language (FI / EN) controls
 * - Two optional survey-style withdrawal questions (single choice + free text)
 * - Withdraw from study or sign out on this device only
 */
export function LeaveStudySheet({ visible, onClose }: LeaveStudySheetProps) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const { colors, themePreference, setThemePreference } = useTenantTheme();
  const { showToast } = useToast();

  const [selectedReason, setSelectedReason] = useState<string | null>(null);
  const [customReason, setCustomReason] = useState('');
  const [withdrawing, setWithdrawing] = useState(false);

  const withdrawalReasons = [
    t('dashboard.reason_notifications'),
    t('dashboard.reason_schedule'),
    t('dashboard.reason_long'),
    t('dashboard.reason_other'),
  ];

  const performLocalSignOut = async (toastText: string) => {
    onClose();
    // Send answers still waiting for a connection before they are deleted.
    await syncOfflineQueue().catch(() => {});
    const pId = await AsyncStorage.getItem('participant_id').catch(() => null);
    await clearParticipantDevice(pId);
    showToast(toastText);
    router.replace('/login');
  };

  const handleSignOutOnly = async () => {
    if (Platform.OS !== 'web') {
      Haptics.selectionAsync();
    }
    await performLocalSignOut(t('dashboard.signed_out_toast'));
  };

  const handleWithdraw = async () => {
    setWithdrawing(true);
    if (Platform.OS !== 'web') {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    }
    // Answers given before withdrawing are sent first, so none arrive after it.
    await syncOfflineQueue().catch(() => {});
    const pId = await AsyncStorage.getItem('participant_id').catch(() => null);
    const reasonParts = [selectedReason, customReason.trim()].filter(Boolean);
    const reasonText = reasonParts.length > 0 ? reasonParts.join(' — ') : null;
    let failed = false;
    if (pId) {
      // supabase-js reports failures as `error`; it does not throw.
      const { error } = await supabase
        .from('participants')
        .update({
          status: 'withdrawn',
          withdrawal_reason: reasonText ? reasonText.slice(0, 1000) : null,
          withdrawn_at: new Date().toISOString(),
        })
        .eq('id', pId)
        .then((r) => r, (e) => ({ error: e }));
      failed = !!error;
    }
    setWithdrawing(false);
    if (failed) {
      // Do not wipe the device: the server would still treat them as active
      // and keep sending prompts.
      showToast(t('dashboard.withdraw_failed_toast'));
      return;
    }
    await performLocalSignOut(t('dashboard.withdrawn_toast'));
  };

  const themeOptions: { key: ThemePreference; label: string }[] = [
    { key: 'system', label: t('dashboard.theme_system') },
    { key: 'light', label: t('dashboard.theme_light') },
    { key: 'dark', label: t('dashboard.theme_dark') },
  ];

  return (
    <DraggableSheet
      visible={visible}
      onClose={onClose}
      accessibilityLabel={t('dashboard.leave_title')}
      // Keeps the top fifth of the screen behind the sheet visible
      maxHeight="80%"
    >
      <ScrollView
        bounces={false}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        style={styles.scroll}
      >
        {/* Quick Appearance & Language Row */}
        <View style={[styles.prefsCard, { backgroundColor: colors.surfaceMuted, borderColor: colors.border }]}>
          <View style={styles.prefRow}>
            <Text style={[styles.prefLabel, { color: colors.inkSecondary }]}>
              {t('dashboard.theme_label')}
            </Text>
            <View style={styles.prefPills}>
              {themeOptions.map((opt) => {
                const active = themePreference === opt.key;
                return (
                  <PressableScale
                    key={opt.key}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => {
                      Haptics.selectionAsync();
                      setThemePreference(opt.key);
                    }}
                    contentStyle={[
                      styles.miniPill,
                      {
                        backgroundColor: active ? colors.ink : colors.surface,
                        borderColor: active ? colors.ink : colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.miniPillText,
                        { color: active ? colors.onPrimary : colors.inkSecondary },
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </PressableScale>
                );
              })}
            </View>
          </View>

          <View style={[styles.prefDivider, { backgroundColor: colors.border }]} />

          <View style={styles.prefRow}>
            <Text style={[styles.prefLabel, { color: colors.inkSecondary }]}>
              {t('dashboard.language_label')}
            </Text>
            <View style={styles.prefPills}>
              {(['fi', 'en'] as const).map((lng) => {
                const active = (i18n.language === 'en' ? 'en' : 'fi') === lng;
                return (
                  <PressableScale
                    key={lng}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => {
                      Haptics.selectionAsync();
                      i18n.changeLanguage(lng);
                    }}
                    contentStyle={[
                      styles.miniPill,
                      {
                        backgroundColor: active ? colors.ink : colors.surface,
                        borderColor: active ? colors.ink : colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.miniPillText,
                        { color: active ? colors.onPrimary : colors.inkSecondary },
                      ]}
                    >
                      {lng.toUpperCase()}
                    </Text>
                  </PressableScale>
                );
              })}
            </View>
          </View>
        </View>

        <Text style={[styles.title, { color: colors.ink }]}>
          {t('dashboard.leave_title')}
        </Text>
        <Text style={[styles.desc, { color: colors.inkSecondary }]}>
          {t('dashboard.leave_body')}
        </Text>

        {/* Both questions follow the layout of the survey screen's questions */}
        <View style={styles.question}>
          <View style={styles.qHeaderRow}>
            <Text style={[styles.questionIndex, { color: colors.ink }]}>01</Text>
            <Text style={[styles.optionalTag, { color: colors.inkMuted }]}>
              {t('survey.optional')}
            </Text>
          </View>
          <Text style={[styles.questionText, { color: colors.ink }]}>
            {t('dashboard.reason_question')}
          </Text>
          <View style={styles.optionsList}>
            {withdrawalReasons.map((reason) => {
              const selected = selectedReason === reason;
              return (
                <PressableScale
                  key={reason}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  animateColors
                  onPress={() => {
                    Haptics.selectionAsync();
                    setSelectedReason(selected ? null : reason);
                  }}
                  contentStyle={[
                    styles.choiceBtn,
                    {
                      backgroundColor: selected ? colors.ink : colors.surfaceMuted,
                      borderColor: selected ? colors.ink : colors.border,
                    },
                  ]}
                >
                  <ColorFadeText
                    style={[
                      styles.choiceText,
                      {
                        color: selected ? colors.onPrimary : colors.ink,
                        fontWeight: '500',
                      },
                    ]}
                  >
                    {reason}
                  </ColorFadeText>
                  <ColorFadeText
                    style={[
                      styles.choiceTick,
                      { color: selected ? colors.onPrimary : 'transparent' },
                    ]}
                  >
                    ✓
                  </ColorFadeText>
                </PressableScale>
              );
            })}
          </View>
        </View>

        <View style={styles.question}>
          <View style={styles.qHeaderRow}>
            <Text style={[styles.questionIndex, { color: colors.ink }]}>02</Text>
            <Text style={[styles.optionalTag, { color: colors.inkMuted }]}>
              {t('survey.optional')}
            </Text>
          </View>
          <Text style={[styles.questionText, { color: colors.ink }]}>
            {t('dashboard.reason_note_question')}
          </Text>
          <TextInput
            maxLength={1000}
            value={customReason}
            onChangeText={setCustomReason}
            multiline
            accessibilityLabel={t('dashboard.reason_note_question')}
            placeholder={t('dashboard.reason_note')}
            placeholderTextColor={colors.inkMuted}
            style={[
              styles.noteInput,
              {
                backgroundColor: colors.surfaceMuted,
                borderColor: colors.borderControl,
                color: colors.ink,
              },
            ]}
          />
        </View>

        <View style={styles.actions}>
          <Button
            label={t('dashboard.withdraw')}
            variant="terracotta"
            loading={withdrawing}
            sendingLabel={t('survey.sending')}
            onPress={handleWithdraw}
          />
          <Button
            label={t('dashboard.signout_only')}
            variant="secondary"
            size="sm"
            onPress={handleSignOutOnly}
          />
          <Button
            label={t('dashboard.keep_going')}
            variant="ghost"
            size="sm"
            onPress={onClose}
          />
        </View>
      </ScrollView>
    </DraggableSheet>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flexShrink: 1,
    // Reaching the end of the list must not start scrolling the page behind the sheet
    ...(Platform.OS === 'web' ? ({ overscrollBehavior: 'contain' } as object) : null),
  },
  prefsCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 10,
    marginBottom: BRAND.space[4],
    gap: 8,
  },
  prefRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: BRAND.space[2],
    flexWrap: 'wrap',
  },
  prefLabel: {
    fontSize: BRAND.fontSize.sm,
    fontWeight: '600',
  },
  prefPills: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  prefDivider: {
    height: StyleSheet.hairlineWidth,
  },
  miniPill: {
    minHeight: 34,
    paddingHorizontal: 11,
    borderRadius: BRAND.radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniPillText: {
    fontSize: BRAND.fontSize.xs,
    fontWeight: '600',
  },
  title: {
    fontSize: BRAND.fontSize.xl,
    fontWeight: '700',
    letterSpacing: -0.45,
    marginBottom: 6,
    fontFamily: Platform.OS === 'web' ? BRAND.fonts.display : undefined,
  },
  desc: {
    fontSize: BRAND.fontSize.md,
    lineHeight: 19,
    marginBottom: BRAND.space[3],
  },
  question: {
    gap: 10,
    marginBottom: BRAND.space[4],
  },
  qHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  questionIndex: {
    fontSize: BRAND.fontSize.xs,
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
    fontFamily: Platform.OS === 'web' ? BRAND.fonts.display : undefined,
  },
  optionsList: {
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
  noteInput: {
    minHeight: 86,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: BRAND.fontSize.base,
    lineHeight: 22,
    textAlignVertical: 'top',
  },
  actions: {
    gap: 8,
  },
});
