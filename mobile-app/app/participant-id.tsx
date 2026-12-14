import React, { useEffect, useState } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Feather } from '@expo/vector-icons';
import * as Haptics from '../utils/haptics';
import { useTranslation } from 'react-i18next';
import { Text } from '../components/AppText';
import { Button } from '../components/Button';
import { PressableScale } from '../components/PressableScale';
import { useToast } from '../components/SwipeToast';
import { supabase } from '../utils/supabase';
import { PENDING_CODE_KEY } from '../utils/clearLocalData';
import { registerWebPush } from '../utils/webPush';
import { errorCode } from '../utils/offlineQueue';
import { BRAND } from '../constants/brand';
import { useTenantTheme } from '../constants/ThemeContext';

export default function ParticipantIdScreen() {
  const [participantCode, setParticipantCode] = useState<string | null>(null);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  const { colors } = useTenantTheme();
  const { showToast } = useToast();

  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [needsAnchorDate, setNeedsAnchorDate] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(PENDING_CODE_KEY)
      .then((code) => setParticipantCode(code))
      .catch(() => setParticipantCode(null));
  }, []);

  useEffect(() => {
    async function checkMode() {
      if (!participantCode) return;
      const { data } = await supabase
        .from('participants')
        .select('study_id, studies(schedule_mode)')
        .eq('access_code', participantCode)
        .maybeSingle();
      const mode = (data as any)?.studies?.schedule_mode || 'enrollment';
      setNeedsAnchorDate(mode === 'anchor_event');
    }
    checkMode();
  }, [participantCode]);

  const handleCopy = () => {
    if (!participantCode) return;
    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard
        .writeText(participantCode)
        .then(() => {
          setCopied(true);
          showToast(t('participant_id.copied_toast', { code: participantCode }));
          setTimeout(() => setCopied(false), 3000);
        })
        .catch(() => {});
    } else {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setCopied(true);
      showToast(t('participant_id.copied_toast', { code: participantCode }));
      setTimeout(() => setCopied(false), 3000);
    }
  };

  const handleContinue = async () => {
    if (!participantCode) {
      setErrorText(t('participant_id.error_fetch_failed'));
      return;
    }
    setLoading(true);
    setErrorText(null);

    const { data, error } = await supabase
      .from('participants')
      .select('id, access_code, studies(schedule_mode)')
      .eq('access_code', participantCode)
      .single();

    if (error || !data) {
      setLoading(false);
      setErrorText(t('participant_id.error_fetch_failed'));
      return;
    }

    try {
      await AsyncStorage.setItem('participant_code', data.access_code);
      await AsyncStorage.setItem('participant_id', data.id);
      await AsyncStorage.removeItem(PENDING_CODE_KEY);

      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        localStorage.setItem('participant_id', data.id);
      }

      if (Platform.OS === 'web') {
        await registerWebPush();
      }

      if (Platform.OS !== 'web') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }

      const mode = (data as any)?.studies?.schedule_mode || 'enrollment';
      if (mode === 'anchor_event') {
        router.replace('/session-date');
      } else {
        if (mode === 'enrollment') {
          const { error: schedErr } = await supabase.rpc('schedule_from_enrollment', {
            p_participant_id: data.id,
          });
          if (schedErr) {
            // Without a schedule the participant would never get a prompt;
            // show the error so they can try again.
            console.error('Failed to schedule from enrollment:', errorCode(schedErr));
            throw schedErr;
          }
        }
        router.replace('/(app)');
      }
    } catch {
      setErrorText(t('participant_id.error_save_failed'));
      setLoading(false);
    }
  };

  const totalSteps = needsAnchorDate ? 4 : 3;

  return (
    <View style={[styles.container, { backgroundColor: colors.canvas }]}>
      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          {
            paddingTop: Math.max(insets.top, 20) + 8,
            paddingBottom: Math.max(insets.bottom, 24) + 16,
          },
        ]}
      >
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
            },
          ]}
        >
          <View style={styles.topRow}>
            <Text style={[styles.kicker, { color: colors.ink }]}>
              {t('participant_id.step_kicker', { step: 3, total: totalSteps })}
            </Text>
            <PressableScale
              accessibilityRole="button"
              onPress={() => router.back()}
              contentStyle={[
                styles.backPill,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
              ]}
            >
              <Text style={[styles.backPillText, { color: colors.inkSecondary }]}>
                ← {t('participant_id.back')}
              </Text>
            </PressableScale>
          </View>

          <Text style={[styles.title, { color: colors.ink }]}>{t('participant_id.title')}</Text>

          <View style={[styles.idBox, { backgroundColor: colors.sageSubtle }]}>
            <Text selectable style={[styles.idText, { color: colors.ink }]}>
              {participantCode}
            </Text>
          </View>

          <Text style={[styles.subtitle, { color: colors.inkSecondary }]}>
            {t('participant_id.subtitle')}
          </Text>

          <PressableScale
            accessibilityRole="button"
            onPress={handleCopy}
            contentStyle={[
              styles.copyPill,
              {
                backgroundColor: copied ? colors.sageSubtle : colors.surface,
                borderColor: copied ? colors.sageDeep : colors.border,
              },
            ]}
          >
            <Feather
              name={copied ? 'check' : 'copy'}
              size={15}
              color={copied ? colors.sageDeep : colors.inkSecondary}
            />
            <Text
              style={[
                styles.copyPillText,
                { color: colors.ink },
              ]}
            >
              {copied ? t('participant_id.copied') : t('participant_id.copy')}
            </Text>
          </PressableScale>

          <View style={[styles.warningBox, { backgroundColor: colors.warmAlertBg }]}>
            <Feather
              name="bookmark"
              size={15}
              color={colors.warmText}
              style={{ marginTop: 2 }}
            />
            <Text style={[styles.warningText, { color: colors.inkSecondary }]}>
              {t('participant_id.warning')}
            </Text>
          </View>

          {errorText ? (
            <Text style={[styles.errorText, { color: colors.danger }]}>{errorText}</Text>
          ) : null}

          <Button
            label={t('participant_id.continue')}
            showArrow
            loading={loading}
            sendingLabel={t('survey.sending')}
            onPress={handleContinue}
          />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: BRAND.space[5],
  },
  card: {
    padding: BRAND.space[6],
    borderRadius: BRAND.radius.card,
    borderWidth: 1,
    gap: BRAND.space[3],
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: BRAND.space[2],
  },
  kicker: {
    fontSize: BRAND.fontSize['2xs'],
    fontWeight: '700',
    letterSpacing: 0.9,
    textTransform: 'uppercase',
    fontFamily: Platform.OS === 'web' ? BRAND.fonts.mono : undefined,
  },
  backPill: {
    minHeight: 34,
    paddingHorizontal: 12,
    borderRadius: BRAND.radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backPillText: {
    fontSize: BRAND.fontSize.xs,
    fontWeight: '600',
  },
  title: {
    fontSize: BRAND.fontSize['2xl'],
    fontWeight: '700',
    letterSpacing: -0.6,
    lineHeight: 29,
    fontFamily: Platform.OS === 'web' ? BRAND.fonts.display : undefined,
  },
  idBox: {
    paddingVertical: 18,
    paddingHorizontal: BRAND.space[4],
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  idText: {
    fontSize: BRAND.fontSize['3xl'],
    fontWeight: '700',
    letterSpacing: 2.6,
    fontFamily: Platform.OS === 'web' ? BRAND.fonts.mono : undefined,
  },
  subtitle: {
    fontSize: BRAND.fontSize.md,
    lineHeight: 20,
  },
  copyPill: {
    minHeight: 48,
    borderRadius: BRAND.radius.pill,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: BRAND.space[2],
    paddingHorizontal: BRAND.space[4],
  },
  copyPillText: {
    fontSize: BRAND.fontSize.md,
    fontWeight: '600',
  },
  warningBox: {
    flexDirection: 'row',
    gap: BRAND.space[3],
    padding: BRAND.space[4],
    borderRadius: BRAND.radius.md,
  },
  warningText: {
    flex: 1,
    fontSize: BRAND.fontSize.sm,
    lineHeight: 18,
  },
  errorText: {
    fontSize: BRAND.fontSize.sm,
    fontWeight: '500',
  },
});
