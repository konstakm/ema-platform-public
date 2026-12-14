import React, { useCallback, useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Feather } from '@expo/vector-icons';
import * as Haptics from '../utils/haptics';
import Svg, { Path } from 'react-native-svg';
import { Text, TextInput } from '../components/AppText';
import { Button } from '../components/Button';
import { PressableScale } from '../components/PressableScale';
import { LangSwitch } from '../components/LangSwitch';
import { SubtleReveal } from '../components/SubtleReveal';
import { BrandMark } from '../components/BrandMark';
import { Wordmark } from '../components/Wordmark';
import { useToast } from '../components/SwipeToast';
import { supabase, anonymousUserForCodeEntry } from '../utils/supabase';
import { registerWebPush } from '../utils/webPush';
import { extractStudyCode, isPlausibleCode } from '../utils/studyCode';
import { BRAND } from '../constants/brand';
import { useTenantTheme } from '../constants/ThemeContext';
import { EASE_OUT } from '../constants/motion';

export default function LoginScreen() {
  const params = useLocalSearchParams<{ code?: string }>();
  const [code, setCode] = useState('');
  const [matchedStudyName, setMatchedStudyName] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, i18n } = useTranslation();
  const { colors, isDark } = useTenantTheme();
  const { showToast } = useToast();
  const reduced = useReducedMotion();

  const shakeX = useSharedValue(0);

  const triggerShake = useCallback(() => {
    if (Platform.OS !== 'web') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    }
    if (reduced) return;
    shakeX.set(
      withSequence(
        withTiming(-6, { duration: 55, easing: EASE_OUT }),
        withTiming(5, { duration: 65, easing: EASE_OUT }),
        withTiming(-3, { duration: 65, easing: EASE_OUT }),
        withTiming(2, { duration: 55, easing: EASE_OUT }),
        withTiming(0, { duration: 60, easing: EASE_OUT })
      )
    );
  }, [reduced, shakeX]);

  const shakeStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: shakeX.get() }],
  }));

  // Pre-fill study or participant code from Magic Join Link (?code=ABC-1234)
  useEffect(() => {
    let incoming = typeof params.code === 'string' ? params.code : '';
    if (!incoming && Platform.OS === 'web' && typeof window !== 'undefined') {
      const qs = new URLSearchParams(window.location.search);
      incoming = qs.get('code') || '';
    }
    if (incoming.trim()) {
      setCode(extractStudyCode(incoming));
    }
  }, [params.code]);

  // Debounced live study verification preview when code format looks valid
  useEffect(() => {
    const trimmed = code.trim().toUpperCase();
    if (!isPlausibleCode(trimmed)) {
      setMatchedStudyName(null);
      return;
    }
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const { data: rows } = await supabase.rpc('study_join_info', { p_code: trimmed });
        if (!active) return;
        const row = Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
        if (row) {
          const studyLabel =
            row.name || row.title || trimmed;
          setMatchedStudyName(String(studyLabel));
        } else {
          setMatchedStudyName(null);
        }
      } catch {
        if (active) setMatchedStudyName(null);
      }
    }, 260);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [code]);

  const handleCodeChange = (rawVal: string) => {
    if (errorText) setErrorText(null);
    // Smart extraction if user pastes a full SMS / email sentence directly into the input
    if (/\s/.test(rawVal.trim()) && rawVal.trim().length > 8) {
      const extracted = extractStudyCode(rawVal);
      if (extracted && isPlausibleCode(extracted)) {
        setCode(extracted);
        showToast(t('login.code_extracted', { code: extracted }));
        return;
      }
    }
    setCode(rawVal.toUpperCase());
  };

  const handlePasteButton = async () => {
    let rawClip = '';
    try {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
        rawClip = await navigator.clipboard.readText();
      }
    } catch {
      rawClip = '';
    }
    const extracted = extractStudyCode(rawClip);
    if (extracted && extracted.length >= 4) {
      setCode(extracted);
      setErrorText(null);
      if (Platform.OS !== 'web') {
        Haptics.selectionAsync();
      }
      showToast(t('login.code_extracted', { code: extracted }));
    } else {
      showToast(t('login.clipboard_empty'));
    }
  };

  const handleLogin = async () => {
    setErrorText(null);
    const upperCode = extractStudyCode(code);
    if (!isPlausibleCode(upperCode)) {
      triggerShake();
      setErrorText(t('login.error_invalid_code_short'));
      return;
    }
    const fail = (msg: string) => {
      triggerShake();
      setErrorText(t(msg));
    };

    setLoading(true);
    try {
      const { data: studyRows } = await supabase.rpc('study_join_info', { p_code: upperCode });
      const studyData = Array.isArray(studyRows) && studyRows.length > 0 ? studyRows[0] : null;
      if (studyData) {
        router.push({
          pathname: '/consent',
          params: { clinicCode: upperCode, studyId: studyData.id, consentVersion: studyData.consent_version || 'v1.0' },
        });
        return;
      }

      const { user: anonUser, error: authError } = await anonymousUserForCodeEntry();
      if (authError || !anonUser) return fail('login.error_auth_failed');

      const { data, error } = await supabase.rpc('link_anonymous_participant', {
        p_access_code: upperCode,
        p_auth_id: anonUser.id,
      });
      if (data?.error === 'too_many_attempts') return fail('login.error_too_many_attempts');
      if (error || !data || !data.participant_id) return fail('login.error_invalid_code_long');

      if (data.language) await i18n.changeLanguage(data.language);

      try {
        await AsyncStorage.setItem('participant_code', data.participant_code ?? upperCode);
        await AsyncStorage.setItem('participant_id', data.participant_id);
        if (Platform.OS === 'web') localStorage.setItem('participant_id', data.participant_id);
      } catch {
        setErrorText(t('login.error_save_failed'));
        return;
      }
      // Push is optional: a refused permission must not block joining.
      if (Platform.OS === 'web') await registerWebPush().catch(() => {});
      else Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.replace('/(app)');
    } catch {
      fail('login.error_auth_failed');
    } finally {
      setLoading(false);
    }
  };

  const valid = isPlausibleCode(code);

  return (
    <KeyboardAvoidingView
      style={[styles.root, { backgroundColor: colors.canvas }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          {
            paddingTop: Math.max(insets.top, 20) + 8,
            paddingBottom: Math.max(insets.bottom, 24) + 16,
          },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        {/* Top Bar: Brand Mark + FI/EN Switcher */}
        <View style={styles.header}>
          <View style={styles.brandRow}>
            <BrandMark />
            <Wordmark color={colors.ink} />
          </View>

          <LangSwitch />
        </View>

        {/* Calm Onboarding Card */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              shadowColor: colors.shadow,
            },
          ]}
        >
          <View style={styles.cardHeader}>
            <Text style={[styles.title, { color: colors.ink }]}>{t('login.welcome')}</Text>
            <Text style={[styles.subtitle, { color: colors.inkSecondary }]}>
              {t('login.subtitle')}
            </Text>
          </View>

          <View style={styles.fieldGroup}>
            <Text style={[styles.inputLabel, { color: colors.ink }]} nativeID="login-code-label">
              {t('login.label')}
            </Text>

            <Animated.View
              style={[
                styles.codeFieldWrap,
                {
                  backgroundColor: focused ? colors.surface : colors.surfaceMuted,
                  borderColor: errorText
                    ? colors.danger
                    : focused
                    ? colors.sageDeep
                    : colors.borderControl,
                },
                Platform.OS === 'web'
                  ? ({
                      transition:
                        'border-color 150ms ease, background-color 150ms ease, box-shadow 150ms ease',
                      boxShadow: errorText
                        ? '0 0 0 3px rgba(197, 48, 48, 0.12)'
                        : focused
                        ? isDark
                          ? '0 0 0 3px rgba(242, 245, 238, 0.12)'
                          : '0 0 0 3px rgba(15, 15, 15, 0.06)'
                        : '0 0 0 0 rgba(0, 0, 0, 0)',
                    } as any)
                  : null,
                shakeStyle,
              ]}
            >
              <TextInput
                style={[
                  styles.codeInput,
                  { color: colors.ink },
                  Platform.OS === 'web' ? ({ outlineStyle: 'none', outlineWidth: 0 } as any) : null,
                ]}
                accessibilityLabel={t('login.label')}
                placeholder={t('login.placeholder')}
                placeholderTextColor={colors.inkMuted}
                autoCapitalize="characters"
                autoCorrect={false}
                spellCheck={false}
                textContentType="oneTimeCode"
                autoComplete="one-time-code"
                value={code}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                onChangeText={handleCodeChange}
                editable={!loading}
                returnKeyType="go"
                onSubmitEditing={handleLogin}
                blurOnSubmit
              />

              <View style={styles.codeActions}>
                {valid && !errorText ? (
                  <SubtleReveal
                    style={[styles.validCheck, { backgroundColor: colors.sageSubtle }]}
                  >
                    <Svg width={14} height={14} viewBox="0 0 16 16" fill="none">
                      <Path
                        d="M3.5 8.5L6.5 11.5L12.5 4.5"
                        stroke={colors.sageDeep}
                        strokeWidth={2.2}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </Svg>
                  </SubtleReveal>
                ) : null}

                {Platform.OS === 'web' && !code ? (
                  <PressableScale
                    accessibilityRole="button"
                    accessibilityLabel={t('login.paste')}
                    onPress={handlePasteButton}
                    contentStyle={[
                      styles.pasteChip,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <Text style={[styles.pasteChipText, { color: colors.inkSecondary }]}>
                      {t('login.paste')}
                    </Text>
                  </PressableScale>
                ) : null}
              </View>
            </Animated.View>
          </View>

          {valid && !errorText ? (
            <SubtleReveal
              style={[styles.matchPill, { backgroundColor: colors.sageSubtle }]}
            >
              <Text style={[styles.matchPillText, { color: colors.ink }]} numberOfLines={2}>
                {matchedStudyName
                  ? t('login.study_matched', { name: matchedStudyName })
                  : t('login.format_ready')}
              </Text>
              <Text style={[styles.matchPillCheck, { color: colors.ink }]}>✓</Text>
            </SubtleReveal>
          ) : null}

          {errorText ? (
            <View style={[styles.errorBanner, { backgroundColor: colors.dangerBg }]}>
              <Feather name="alert-circle" size={15} color={colors.danger} />
              <Text style={[styles.errorText, { color: colors.danger }]}>{errorText}</Text>
            </View>
          ) : null}

          <Button
            label={t('login.button')}
            showArrow
            loading={loading}
            sendingLabel={t('survey.sending')}
            disabled={code.trim().length < 4}
            onPress={handleLogin}
            style={{ marginTop: BRAND.space[2] }}
          />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  scroll: {
    flexGrow: 1,
    paddingHorizontal: BRAND.space[5],
    justifyContent: 'space-between',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: BRAND.space[6],
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: BRAND.space[3],
  },
  card: {
    padding: BRAND.space[6],
    borderRadius: BRAND.radius.card,
    borderWidth: 1,
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.06,
    shadowRadius: 28,
    elevation: 3,
    marginBottom: 'auto' as any,
    marginTop: BRAND.space[4],
    gap: BRAND.space[5],
  },
  cardHeader: {
    gap: 6,
  },
  title: {
    fontSize: BRAND.fontSize.display,
    fontWeight: '700',
    letterSpacing: -0.9,
    lineHeight: 34,
    fontFamily: Platform.OS === 'web' ? BRAND.fonts.display : undefined,
  },
  subtitle: {
    fontSize: BRAND.fontSize.callout,
    lineHeight: 22,
    letterSpacing: -0.1,
  },
  fieldGroup: {
    gap: 8,
  },
  inputLabel: {
    fontSize: BRAND.fontSize.sm,
    fontWeight: '600',
    letterSpacing: 0.1,
  },
  codeFieldWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    paddingRight: BRAND.space[2],
  },
  codeInput: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 14,
    paddingLeft: BRAND.space[4],
    paddingRight: BRAND.space[2],
    fontSize: BRAND.fontSize.base,
    fontWeight: '700',
    letterSpacing: 1.3,
    fontFamily: Platform.OS === 'web' ? BRAND.fonts.mono : undefined,
  },
  codeActions: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  validCheck: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pasteChip: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: BRAND.radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pasteChipText: {
    fontSize: BRAND.fontSize.xs,
    fontWeight: '600',
  },
  matchPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: BRAND.space[2],
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  matchPillText: {
    flex: 1,
    fontSize: BRAND.fontSize.sm,
    fontWeight: '600',
  },
  matchPillCheck: {
    fontSize: BRAND.fontSize.sm,
    fontWeight: '700',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: BRAND.space[2],
    padding: BRAND.space[3],
    borderRadius: 12,
  },
  errorText: {
    fontSize: BRAND.fontSize.sm,
    fontWeight: '500',
    flex: 1,
  },
});