import React, { useEffect, useState } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Text } from '../components/AppText';
import { PressableScale } from '../components/PressableScale';
import { TopScrollFade } from '../components/TopScrollFade';
import { PRIVACY_TEXTS } from '../constants/privacyTexts';
import { studyText, textsForClinicCode, textsForOwnStudy } from '../utils/studyTexts';
import { BRAND } from '../constants/brand';
import { useTenantTheme } from '../constants/ThemeContext';

export default function PrivacyScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, i18n } = useTranslation();
  const { colors } = useTenantTheme();

  const { clinicCode } = useLocalSearchParams<{ clinicCode?: string }>();
  const currentLang = i18n.language === 'en' ? 'EN' : 'FI';
  const builtIn = PRIVACY_TEXTS[currentLang];
  const [studyTexts, setStudyTexts] = useState<Awaited<ReturnType<typeof textsForOwnStudy>>>({});

  useEffect(() => {
    (clinicCode ? textsForClinicCode(clinicCode) : textsForOwnStudy())
      .then(setStudyTexts)
      .catch(() => {});
  }, [clinicCode]);

  const lang = currentLang.toLowerCase();
  const copy = {
    title: studyText(studyTexts, lang, 'privacy_title', builtIn.title),
    body: studyText(studyTexts, lang, 'privacy_body', builtIn.body),
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.canvas }]}>
      <TopScrollFade />
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingTop: Math.max(insets.top, 20) + 12,
            paddingBottom: Math.max(insets.bottom, 24) + 20,
          },
        ]}
      >
        <View style={styles.header}>
          <Text style={[styles.headerTitle, { color: colors.ink }]}>{copy.title}</Text>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={t('survey.close')}
            onPress={() => router.back()}
            contentStyle={[
              styles.closePill,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
              },
            ]}
          >
            <Text style={[styles.closePillText, { color: colors.inkSecondary }]}>
              {t('survey.close')}
            </Text>
          </PressableScale>
        </View>

        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
            },
          ]}
        >
          <Text style={[styles.body, { color: colors.inkSecondary }]}>{copy.body}</Text>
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
    gap: BRAND.space[4],
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: BRAND.space[3],
  },
  headerTitle: {
    flex: 1,
    fontSize: BRAND.fontSize['2xl'],
    fontWeight: '700',
    letterSpacing: -0.6,
    fontFamily: Platform.OS === 'web' ? BRAND.fonts.display : undefined,
  },
  closePill: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: BRAND.radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closePillText: {
    fontSize: BRAND.fontSize.sm,
    fontWeight: '600',
  },
  card: {
    borderRadius: BRAND.radius.card,
    padding: BRAND.space[6],
    borderWidth: 1,
  },
  body: {
    fontSize: BRAND.fontSize.callout,
    lineHeight: 23,
  },
});
