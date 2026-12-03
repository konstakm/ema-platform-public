import React, { useEffect, useState } from 'react';
import { Platform, StyleSheet, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useTenantTheme } from '../constants/ThemeContext';
import { registerWebPush } from '../utils/webPush';
import { Text } from './AppText';

// Reminders are the backbone of an EMA study, and on the web they need two
// things from the participant:
// - on an iPhone or iPad, the app must be opened from the home screen
//   (Safari only allows notifications for apps added there);
// - the browser's permission, which iOS only asks for after a tap.
// This card shows whichever step is missing, and nothing once both are done.

type Step = 'add-to-home-screen' | 'allow' | 'blocked' | null;

const SNOOZE_KEY = 'reminder_setup_snoozed_until';

function isAppleMobile() {
  const ua = navigator.userAgent;
  // iPadOS reports itself as a Mac with a touch screen.
  return /iPhone|iPad|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
}

function isStandalone() {
  return (navigator as any).standalone === true || window.matchMedia('(display-mode: standalone)').matches;
}

function currentStep(): Step {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  if (isAppleMobile() && !isStandalone()) return 'add-to-home-screen';
  if (!('Notification' in window)) return null;
  if (Notification.permission === 'default') return 'allow';
  if (Notification.permission === 'denied') return 'blocked';
  return null;
}

export default function ReminderSetup() {
  const { t } = useTranslation();
  const { colors } = useTenantTheme();
  const ink = { color: colors.ink };
  const body = { color: colors.inkSecondary };
  const link = { color: colors.sageDeep };
  const [step, setStep] = useState<Step>(null);

  useEffect(() => {
    let snoozedUntil = 0;
    try {
      snoozedUntil = Number(localStorage.getItem(SNOOZE_KEY) || 0);
    } catch {}
    const s = currentStep();
    // The home-screen step cannot be snoozed: without it no reminder arrives.
    setStep(s === 'add-to-home-screen' || Date.now() > snoozedUntil ? s : null);
  }, []);

  if (!step) return null;

  const allow = async () => {
    await registerWebPush(); // asks for permission inside this tap
    setStep(currentStep());
  };

  const later = () => {
    try {
      localStorage.setItem(SNOOZE_KEY, String(Date.now() + 3 * 86400000));
    } catch {}
    setStep(null);
  };

  return (
    <View style={[styles.card, { backgroundColor: colors.sageSubtle, borderColor: colors.borderStrong }]}>
      <Text style={[styles.title, ink]}>{t(`reminders.${step}.title`)}</Text>
      <Text style={[styles.body, body]}>{t(`reminders.${step}.body`)}</Text>
      {step === 'add-to-home-screen' && (
        <View style={styles.steps}>
          <Text style={[styles.stepText, ink]}>1. {t('reminders.add-to-home-screen.step1')}</Text>
          <Text style={[styles.stepText, ink]}>2. {t('reminders.add-to-home-screen.step2')}</Text>
          <Text style={[styles.stepText, ink]}>3. {t('reminders.add-to-home-screen.step3')}</Text>
        </View>
      )}
      {step === 'allow' && (
        <View style={styles.row}>
          <TouchableOpacity style={[styles.primary, { backgroundColor: colors.ink }]} onPress={allow}>
            <Text style={[styles.primaryText, { color: colors.surface }]}>{t('reminders.allow.button')}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.secondary} onPress={later}>
            <Text style={[styles.secondaryText, link]}>{t('reminders.later')}</Text>
          </TouchableOpacity>
        </View>
      )}
      {step === 'blocked' && (
        <TouchableOpacity style={styles.secondary} onPress={later}>
          <Text style={[styles.secondaryText, link]}>{t('reminders.later')}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 16, padding: 16 },
  title: { fontSize: 16, fontWeight: '700', marginBottom: 6 },
  body: { fontSize: 14, lineHeight: 20 },
  steps: { marginTop: 10, gap: 4 },
  stepText: { fontSize: 14, lineHeight: 20 },
  row: { flexDirection: 'row', gap: 8, marginTop: 12 },
  primary: { borderRadius: 10, paddingVertical: 10, paddingHorizontal: 16, minHeight: 44, justifyContent: 'center' },
  primaryText: { fontWeight: '600' },
  secondary: { borderRadius: 10, paddingVertical: 10, paddingHorizontal: 12, marginTop: 4, minHeight: 44, justifyContent: 'center' },
  secondaryText: { fontWeight: '600' },
});
