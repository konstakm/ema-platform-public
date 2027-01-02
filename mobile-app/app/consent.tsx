import React, { useEffect, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import * as Haptics from '../utils/haptics';
import Svg, { Path } from 'react-native-svg';
import { useTranslation } from 'react-i18next';
import { Text } from '../components/AppText';
import { Button } from '../components/Button';
import { PressableScale } from '../components/PressableScale';
import { TopScrollFade } from '../components/TopScrollFade';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PENDING_CODE_KEY, REGISTRATION_KEY } from '../utils/clearLocalData';
import { supabase } from '../utils/supabase';
import { CONSENT_TEXTS } from '../constants/consentTexts';
import { studyText, textsForClinicCode } from '../utils/studyTexts';
import { BRAND, FONT } from '../constants/brand';
import { useTenantTheme } from '../constants/ThemeContext';
import { EASE_OUT } from '../constants/motion';

/** The study code as the database compares it. */
const normalizedCode = (code: string | undefined) => (code ?? '').trim().toUpperCase();

export default function ConsentScreen() {
  const { clinicCode, consentVersion } = useLocalSearchParams<{
    clinicCode: string;
    consentVersion?: string;
  }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, i18n } = useTranslation();
  const { brandName, orgName, primaryColor, colors } = useTenantTheme();
  const reduced = useReducedMotion();

  const [loading, setLoading] = useState(false);
  const inFlightRef = useRef(false);
  const [agreed, setAgreed] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const checkProgress = useSharedValue(0);
  const boxScale = useSharedValue(1);

  const activeLang: 'fi' | 'en' = i18n.language === 'en' ? 'en' : 'fi';
  const currentLangUpper = activeLang === 'en' ? 'EN' : 'FI';
  const builtIn =
    CONSENT_TEXTS[clinicCode?.toUpperCase() ?? '']?.[currentLangUpper] ||
    CONSENT_TEXTS.DEFAULT[currentLangUpper];

  const [studyTexts, setStudyTexts] = useState<Awaited<ReturnType<typeof textsForClinicCode>>>({});
  useEffect(() => {
    textsForClinicCode(clinicCode).then(setStudyTexts).catch(() => {});
  }, [clinicCode]);

  const consentT = {
    title: studyText(studyTexts, activeLang, 'consent_title', builtIn.title),
    body: studyText(studyTexts, activeLang, 'consent_body', builtIn.body),
    privacyButton: studyText(studyTexts, activeLang, 'privacy_button', builtIn.privacyButton),
    acceptButton: studyText(studyTexts, activeLang, 'accept_button', t('consent.accept_cta')),
  };

  const toggleAgree = () => {
    const next = !agreed;
    setAgreed(next);
    if (Platform.OS !== 'web') {
      Haptics.selectionAsync();
    }
    checkProgress.set(withTiming(next ? 1 : 0, { duration: 150, easing: EASE_OUT }));
  };

  const checkboxAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: reduced ? 1 : boxScale.get() }],
  }));

  const tickAnimStyle = useAnimatedStyle(() => {
    const p = checkProgress.get();
    return {
      opacity: p,
      transform: [{ scale: reduced ? 1 : 0.9 + 0.1 * p }],
    };
  });

  const handleAccept = async () => {
    // A second tap before the button shows it is busy must not join twice.
    if (!agreed || inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      await acceptConsent();
    } finally {
      inFlightRef.current = false;
    }
  };

  // This device's anonymous sign-in, when trying again for the same study code
  // (after going back from the code screen, or after a failed save): the
  // database then returns the participant it already created instead of a
  // second one. A sign-in that joined another study is not reused.
  const reusableSignIn = async () => {
    const { data: current } = await supabase.auth.getSession();
    const user = current.session?.user;
    if (!user?.is_anonymous) return null;
    const { data: own, error } = await supabase.from('participants').select('id').limit(1);
    if (error) return null;
    if (own.length === 0) return user;
    try {
      const reg = JSON.parse((await AsyncStorage.getItem(REGISTRATION_KEY)) ?? 'null');
      const sameCode = reg?.clinicCode === normalizedCode(clinicCode);
      return reg?.userId === user.id && sameCode ? user : null;
    } catch {
      return null;
    }
  };

  const acceptConsent = async () => {
    setLoading(true);
    setErrorText(null);

    const existingUser = await reusableSignIn();
    const { data: authData, error: authError } = existingUser
      ? { data: { user: existingUser }, error: null }
      : await supabase.auth.signInAnonymously();
    if (authError || !authData?.user) {
      setLoading(false);
      setErrorText(t('consent.error_auth_failed'));
      return;
    }

    const deviceTz =
      (typeof Intl !== 'undefined' && Intl.DateTimeFormat().resolvedOptions().timeZone) ||
      'Europe/Helsinki';

    const { data, error } = await supabase.rpc('register_anonymous_participant', {
      clinic_code: clinicCode,
      p_auth_id: authData.user.id,
      p_language: activeLang,
    });

    if (error || !data || !data.participant_code) {
      setLoading(false);
      setErrorText(t('consent.error_reg_failed'));
      return;
    }

    await AsyncStorage.setItem(
      REGISTRATION_KEY,
      JSON.stringify({ userId: authData.user.id, clinicCode: normalizedCode(clinicCode) })
    ).catch(() => {});

    let participantId: string | undefined = data.participant_id;
    if (!participantId) {
      const { data: pRow } = await supabase
        .from('participants')
        .select('id')
        .eq('access_code', data.participant_code)
        .maybeSingle();
      participantId = pRow?.id;
    }
    if (participantId && data.consented) {
      // Consent was recorded on the first try; only the time zone may be new.
      await supabase.from('participants').update({ timezone: deviceTz }).eq('id', participantId);
    } else if (participantId) {
      const consent = {
        consent_version: consentVersion || 'v1.0',
        consented_at: new Date().toISOString(),
      };
      let { error: consentError } = await supabase
        .from('participants')
        .update({ ...consent, timezone: deviceTz })
        .eq('id', participantId);
      // The database rejects timezone names it does not know; the consent
      // record matters more, so save it without the timezone.
      if (consentError) {
        ({ error: consentError } = await supabase
          .from('participants')
          .update(consent)
          .eq('id', participantId));
      }
      if (consentError) {
        setLoading(false);
        setErrorText(t('consent.error_reg_failed'));
        return;
      }
    }

    // The code is the participant's sign-in on a new phone: keep it out of the
    // URL (browser history) and hand it to the next screen through storage.
    await AsyncStorage.setItem(PENDING_CODE_KEY, data.participant_code).catch(() => {});
    setLoading(false);
    router.replace('/participant-id');
  };

  const highlights = [t('consent.point_1'), t('consent.point_2'), t('consent.point_3')];

  return (
    <View style={[styles.container, { backgroundColor: colors.canvas }]}>
      <TopScrollFade />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingTop: Math.max(insets.top, 18) + 8,
            paddingBottom: Math.max(insets.bottom, 24) + 16,
          },
        ]}
      >
        {/* Top Row: Back + Language Switcher */}
        <View style={styles.topRow}>
          <PressableScale
            accessibilityRole="button"
            onPress={() => router.back()}
            contentStyle={[
              styles.ghostPill,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
              },
            ]}
          >
            <Text style={[styles.ghostPillText, { color: colors.inkSecondary }]}>
              ← {t('consent.back')}
            </Text>
          </PressableScale>

          <View
            style={[
              styles.langPill,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
              },
            ]}
          >
            {(['fi', 'en'] as const).map((lng) => {
              const selected = activeLang === lng;
              return (
                <PressableScale
                  key={lng}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  aria-pressed={selected}
                  onPress={() => i18n.changeLanguage(lng)}
                  contentStyle={[
                    styles.langBtn,
                    selected && { backgroundColor: colors.ink },
                  ]}
                >
                  <Text
                    style={[
                      styles.langText,
                      { color: selected ? colors.onPrimary : colors.inkMuted },
                    ]}
                  >
                    {lng.toUpperCase()}
                  </Text>
                </PressableScale>
              );
            })}
          </View>
        </View>

        {/* Study Brand Pill */}
        <View style={[styles.brandBanner, { backgroundColor: primaryColor }]}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.brandBannerTitle, { color: colors.onPrimary }]}>{brandName}</Text>
            <Text style={[styles.brandBannerOrg, { color: colors.onPrimary }]}>{orgName}</Text>
          </View>
          <View style={styles.versionBadge}>
            <Text style={[styles.versionBadgeText, { color: colors.onPrimary }]}>
              {consentVersion || 'v1.0'}
            </Text>
          </View>
        </View>

        {/* Calm Consent Card */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
            },
          ]}
        >
          <Text style={[styles.kicker, { color: colors.ink }]}>
            {t('consent.step_kicker', { step: 2, total: 3 })}
          </Text>

          <Text style={[styles.title, { color: colors.ink }]}>{consentT.title}</Text>

          {/* GDPR at-a-glance bullets */}
          <View style={styles.highlightsWrap}>
            {highlights.map((pt, idx) => (
              <View
                key={idx}
                style={[styles.highlightRow, { backgroundColor: colors.surfaceMuted }]}
              >
                <Text style={[styles.highlightTick, { color: colors.ink }]}>✓</Text>
                <Text style={[styles.highlightText, { color: colors.inkSecondary }]}>{pt}</Text>
              </View>
            ))}
          </View>

          <Text style={[styles.body, { color: colors.inkSecondary }]}>{consentT.body}</Text>

          <PressableScale
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/privacy', params: { clinicCode } })}
            contentStyle={[
              styles.privacyButton,
              { backgroundColor: colors.sageSubtle },
            ]}
          >
            <Feather name="file-text" size={15} color={colors.sageDeep} />
            <Text style={[styles.privacyButtonText, { color: colors.ink }]}>
              {consentT.privacyButton}
            </Text>
          </PressableScale>

          {/* Locked Custom White Checkbox (#ob-agree) — crisp white when unchecked, high-contrast tick in light & dark */}
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: agreed }}
            aria-checked={agreed}
            onPress={toggleAgree}
            onPressIn={() => {
              boxScale.set(withTiming(0.95, { duration: 90, easing: EASE_OUT }));
            }}
            onPressOut={() => {
              boxScale.set(withTiming(1, { duration: 150, easing: EASE_OUT }));
            }}
            style={styles.agreeRow}
          >
            <Animated.View
              style={[
                styles.checkboxBox,
                {
                  backgroundColor: agreed ? colors.sageDeep : colors.checkboxSurface,
                  borderColor: agreed ? colors.sageDeep : colors.borderControl,
                },
                checkboxAnimStyle,
              ]}
            >
              <Animated.View style={tickAnimStyle}>
                <Svg width={13} height={13} viewBox="0 0 16 16" fill="none">
                  <Path
                    d="M3.2 8.4L6.4 11.6L12.8 4.4"
                    stroke={colors.checkboxTick}
                    strokeWidth={2.4}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </Svg>
              </Animated.View>
            </Animated.View>
            <Text style={[styles.agreeText, { color: colors.ink }]}>
              {t('consent.agree_label')}
            </Text>
          </Pressable>

          {errorText ? (
            <Text style={[styles.errorText, { color: colors.danger }]}>{errorText}</Text>
          ) : null}

          <Button
            label={consentT.acceptButton}
            showArrow
            loading={loading}
            sendingLabel={t('survey.sending')}
            disabled={!agreed}
            onPress={handleAccept}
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
  scrollContent: {
    paddingHorizontal: BRAND.space[5],
    gap: BRAND.space[3],
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: BRAND.space[2],
  },
  ghostPill: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: BRAND.radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ghostPillText: {
    fontSize: BRAND.fontSize.sm,
    fontWeight: '600',
  },
  langPill: {
    flexDirection: 'row',
    borderRadius: BRAND.radius.pill,
    padding: 3,
    borderWidth: 1,
  },
  langBtn: {
    minHeight: 34,
    minWidth: 40,
    paddingHorizontal: BRAND.space[2],
    borderRadius: BRAND.radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  langText: {
    fontSize: BRAND.fontSize.xs,
    fontWeight: '700',
  },
  brandBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: BRAND.space[3],
    paddingHorizontal: BRAND.space[4],
    paddingVertical: BRAND.space[3],
    borderRadius: 16,
  },
  brandBannerTitle: {
    fontWeight: '700',
    fontSize: BRAND.fontSize.md,
  },
  brandBannerOrg: {
    fontSize: BRAND.fontSize.xs,
    opacity: 0.88,
    marginTop: 1,
  },
  versionBadge: {
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    paddingHorizontal: BRAND.space[3],
    paddingVertical: 4,
    borderRadius: BRAND.radius.pill,
  },
  versionBadgeText: {
    fontSize: BRAND.fontSize.xs,
    fontWeight: '700',
  },
  card: {
    borderRadius: BRAND.radius.card,
    padding: BRAND.space[6],
    borderWidth: 1,
    gap: BRAND.space[3],
  },
  kicker: {
    fontSize: BRAND.fontSize['2xs'],
    fontWeight: '700',
    letterSpacing: 0.9,
    textTransform: 'uppercase',
    fontFamily: FONT.mono,
  },
  title: {
    fontSize: BRAND.fontSize['2xl'],
    fontWeight: '700',
    letterSpacing: -0.6,
    lineHeight: 29,
    fontFamily: FONT.display,
  },
  highlightsWrap: {
    gap: BRAND.space[2],
  },
  highlightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: BRAND.space[2],
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  highlightTick: {
    fontSize: BRAND.fontSize.md,
    fontWeight: '700',
  },
  highlightText: {
    flex: 1,
    fontSize: BRAND.fontSize.md,
    lineHeight: 19,
    fontWeight: '500',
  },
  body: {
    fontSize: BRAND.fontSize.callout,
    lineHeight: 22,
  },
  privacyButton: {
    minHeight: 44,
    paddingHorizontal: BRAND.space[4],
    borderRadius: BRAND.radius.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: BRAND.space[2],
  },
  privacyButtonText: {
    fontSize: BRAND.fontSize.md,
    fontWeight: '600',
  },
  agreeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 46,
    paddingVertical: BRAND.space[1],
  },
  checkboxBox: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  agreeText: {
    flex: 1,
    fontSize: BRAND.fontSize.md,
    fontWeight: '600',
    lineHeight: 20,
  },
  errorText: {
    fontSize: BRAND.fontSize.sm,
    fontWeight: '500',
  },
});
