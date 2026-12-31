import React, { useEffect, useState } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { getParticipantId } from '../utils/participantStorage';
import { Feather } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { Text, TextInput } from '../components/AppText';
import { Button } from '../components/Button';
import { supabase } from '../utils/supabase';
import { ownStudyInfo, studyText } from '../utils/studyTexts';
import { BRAND, FONT } from '../constants/brand';
import { useTenantTheme } from '../constants/ThemeContext';

export default function SessionDateScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, i18n } = useTranslation();
  const { colors } = useTenantTheme();

  const [loading, setLoading] = useState(false);
  const [dateStr, setDateStr] = useState('');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [studyTexts, setStudyTexts] = useState<Awaited<ReturnType<typeof ownStudyInfo>>['texts']>({});
  // The event the schedule runs around, named as in the dashboard ("Lab Visit").
  const [anchorLabel, setAnchorLabel] = useState<string | null>(null);

  useEffect(() => {
    ownStudyInfo()
      .then(({ texts, anchorLabel: label }) => {
        setStudyTexts(texts);
        setAnchorLabel(label);
      })
      .catch(() => {});
  }, []);

  const isWeb = Platform.OS === 'web';

  const handleContinue = async () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())) {
      setErrorText(t('session_date.missing_date_msg'));
      return;
    }

    setLoading(true);
    setErrorText(null);

    try {
      const pId = await getParticipantId();
      if (!pId) throw new Error('No participant ID found');

      const { error } = await supabase.rpc('schedule_pre_intervention', {
        p_participant_id: pId,
        p_estimated_date: dateStr.trim(),
      });

      if (error) throw error;
      router.replace('/(app)');
    } catch {
      // Server error text is not for participants; the generic message is.
      setErrorText(t('session_date.error_save_failed'));
      setLoading(false);
    }
  };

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
          <Text style={[styles.kicker, { color: colors.ink }]}>
            {t('session_date.step_kicker')}
          </Text>

          <Text style={[styles.title, { color: colors.ink }]}>
            {anchorLabel ? t('session_date.title_named', { event: anchorLabel }) : t('session_date.title')}
          </Text>
          <Text style={[styles.subtitle, { color: colors.inkSecondary }]}>
            {studyText(
              studyTexts,
              i18n.language,
              'session_date_subtitle',
              t('session_date.subtitle')
            )}
          </Text>

          <View style={styles.inputContainer}>
            {isWeb ? (
              <input
                type="date"
                style={
                  {
                    width: '100%',
                    padding: 14,
                    borderRadius: BRAND.radius.md,
                    border: `1.5px solid ${colors.borderStrong}`,
                    fontSize: BRAND.fontSize.base,
                    color: colors.ink,
                    backgroundColor: colors.surfaceMuted,
                    fontFamily: 'inherit',
                    boxSizing: 'border-box',
                  } as React.CSSProperties
                }
                value={dateStr}
                onChange={(e) => {
                  setDateStr(e.target.value);
                  setErrorText(null);
                }}
                min={new Date().toISOString().split('T')[0]}
              />
            ) : (
              <TextInput
                value={dateStr}
                onChangeText={(v) => {
                  setDateStr(v);
                  setErrorText(null);
                }}
                placeholder={t('session_date.date_placeholder')}
                placeholderTextColor={colors.inkMuted}
                keyboardType="numbers-and-punctuation"
                style={[
                  styles.nativeInput,
                  {
                    backgroundColor: colors.surfaceMuted,
                    borderColor: colors.borderControl,
                    color: colors.ink,
                  },
                ]}
              />
            )}
          </View>

          <View style={[styles.infoBox, { backgroundColor: colors.sageSubtle }]}>
            <Feather
              name="info"
              size={15}
              color={colors.sageDeep}
              style={{ marginTop: 2 }}
            />
            <Text style={[styles.infoText, { color: colors.ink }]}>
              {t('session_date.info')}
            </Text>
          </View>

          {errorText ? (
            <Text style={[styles.errorText, { color: colors.danger }]}>{errorText}</Text>
          ) : null}

          <Button
            label={t('session_date.continue')}
            showArrow
            loading={loading}
            sendingLabel={t('survey.sending')}
            disabled={!dateStr.trim()}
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
  subtitle: {
    fontSize: BRAND.fontSize.md,
    lineHeight: 20,
  },
  inputContainer: {
    width: '100%',
    marginVertical: BRAND.space[1],
  },
  nativeInput: {
    borderWidth: 1.5,
    borderRadius: BRAND.radius.md,
    padding: 14,
    fontSize: BRAND.fontSize.base,
    fontWeight: '600',
  },
  infoBox: {
    flexDirection: 'row',
    padding: BRAND.space[4],
    borderRadius: BRAND.radius.md,
    gap: BRAND.space[3],
  },
  infoText: {
    fontSize: BRAND.fontSize.sm,
    lineHeight: 19,
    fontWeight: '500',
    flex: 1,
  },
  errorText: {
    fontSize: BRAND.fontSize.sm,
    fontWeight: '500',
  },
});
