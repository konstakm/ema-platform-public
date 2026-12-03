import React, { useState } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';
import { Text, TextInput } from './AppText';
import { Button } from './Button';
import { DraggableSheet } from './DraggableSheet';
import { PressableScale } from './PressableScale';
import { useToast } from './SwipeToast';
import { supabase } from '../utils/supabase';
import { BRAND } from '../constants/brand';
import { useTenantTheme, type ThemePreference } from '../constants/ThemeContext';

interface LeaveStudySheetProps {
  visible: boolean;
  onClose: () => void;
}

/**
 * Shared 1:1 Draggable Leave Study & Preferences Sheet:
 * - Quick Appearance (System / Light / Dark) & Language (FI / EN) controls
 * - Optional withdrawal reason chips + freeform note
 * - Withdraw from study or sign out on this device only
 */
export function LeaveStudySheet({ visible, onClose }: LeaveStudySheetProps) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const { colors, themePreference, setThemePreference, resetTheme } = useTenantTheme();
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
    await AsyncStorage.multiRemove([
      'participant_code',
      'participant_id',
      'ema_last_synced_tz',
    ]);
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      localStorage.removeItem('participant_id');
    }
    await resetTheme();
    await supabase.auth.signOut().catch(() => {});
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
    try {
      const pId = await AsyncStorage.getItem('participant_id');
      const reasonParts = [selectedReason, customReason.trim()].filter(Boolean);
      const reasonText = reasonParts.length > 0 ? reasonParts.join(' — ') : null;
      if (pId) {
        await supabase
          .from('participants')
          .update({
            status: 'withdrawn',
            withdrawal_reason: reasonText,
            withdrawn_at: new Date().toISOString(),
          })
          .eq('id', pId);
      }
    } catch {
      // Non-fatal: still let participant leave cleanly
    } finally {
      setWithdrawing(false);
      await performLocalSignOut(t('dashboard.withdrawn_toast'));
    }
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
    >
      <ScrollView
        bounces={false}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        style={styles.maxScroll}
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
                      if (Platform.OS !== 'web') Haptics.selectionAsync();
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
                      if (Platform.OS !== 'web') Haptics.selectionAsync();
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

        <View style={styles.chipsWrap}>
          {withdrawalReasons.map((reason) => {
            const selected = selectedReason === reason;
            return (
              <PressableScale
                key={reason}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => {
                  if (Platform.OS !== 'web') Haptics.selectionAsync();
                  setSelectedReason(selected ? null : reason);
                }}
                contentStyle={[
                  styles.reasonChip,
                  {
                    backgroundColor: selected ? colors.sageSubtle : colors.surfaceMuted,
                    borderColor: selected ? colors.sageDeep : colors.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.reasonChipText,
                    { color: selected ? colors.sageDeep : colors.ink },
                  ]}
                >
                  {reason}
                </Text>
              </PressableScale>
            );
          })}
        </View>

        <TextInput
          value={customReason}
          onChangeText={setCustomReason}
          placeholder={t('dashboard.reason_note')}
          placeholderTextColor={colors.inkMuted}
          style={[
            styles.noteInput,
            {
              backgroundColor: colors.surfaceMuted,
              borderColor: colors.border,
              color: colors.ink,
            },
          ]}
        />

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
  maxScroll: {
    maxHeight: 560,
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
    fontSize: 12.5,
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
    fontSize: 11.5,
    fontWeight: '600',
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.45,
    marginBottom: 6,
    fontFamily: Platform.OS === 'web' ? BRAND.fonts.display : undefined,
  },
  desc: {
    fontSize: 13.5,
    lineHeight: 19,
    marginBottom: BRAND.space[3],
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: BRAND.space[3],
  },
  reasonChip: {
    minHeight: 42,
    paddingHorizontal: 14,
    borderRadius: BRAND.radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reasonChipText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  noteInput: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 16,
    marginBottom: BRAND.space[4],
  },
  actions: {
    gap: 8,
  },
});
