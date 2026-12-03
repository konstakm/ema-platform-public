import React, { useEffect, useRef, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  View,
} from 'react-native';
import Animated, { FadeInDown, useReducedMotion } from 'react-native-reanimated';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';
import { Text, TextInput } from '../../components/AppText';
import { LeaveStudySheet } from '../../components/LeaveStudySheet';
import { PressableScale } from '../../components/PressableScale';
import { useToast } from '../../components/SwipeToast';
import { TopScrollFade } from '../../components/TopScrollFade';
import { supabase } from '../../utils/supabase';
import { formatTime, localeFor } from '../../utils/format';
import { BRAND } from '../../constants/brand';
import { useTenantTheme } from '../../constants/ThemeContext';
import { DimmedContent } from '../../constants/motion';

export default function ChatScreen() {
  const [messages, setMessages] = useState<any[]>([]);
  const [inputText, setInputText] = useState('');
  const [focused, setFocused] = useState(false);
  const [participantId, setParticipantId] = useState<string | null>(null);
  const [participantCode, setParticipantCode] = useState<string | null>(null);
  const [leaveSheetOpen, setLeaveSheetOpen] = useState(false);

  const flatListRef = useRef<FlatList>(null);
  const inputRef = useRef<any>(null);
  const initialIdsRef = useRef<Set<string>>(new Set());

  const { t, i18n } = useTranslation();
  const insets = useSafeAreaInsets();
  const { colors } = useTenantTheme();
  const { showToast } = useToast();
  const reduced = useReducedMotion();

  useEffect(() => {
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    async function loadChat() {
      const [pId, pCode] = await Promise.all([
        AsyncStorage.getItem('participant_id'),
        AsyncStorage.getItem('participant_code'),
      ]);
      if (!active) return;
      setParticipantId(pId);
      setParticipantCode(pCode);
      if (!pId) return;

      const { data } = await supabase
        .from('chat_messages')
        .select('*')
        .eq('participant_id', pId)
        .order('created_at', { ascending: true });

      if (active && data) {
        initialIdsRef.current = new Set(data.map((m: any) => m.id));
        setMessages(data);
      }

      channel = supabase
        .channel(`mobile_chat_${pId}`)
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'chat_messages',
            filter: `participant_id=eq.${pId}`,
          },
          (payload) => {
            setMessages((prev) =>
              prev.some((m) => m.id === payload.new.id) ? prev : [...prev, payload.new]
            );
          }
        )
        .subscribe();
    }
    loadChat();

    return () => {
      active = false;
      if (channel) supabase.removeChannel(channel);
    };
  }, []);

  const sendMessage = async () => {
    const trimmed = inputText.trim();
    if (!trimmed || !participantId) return;

    setInputText('');
    if (Platform.OS !== 'web') {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }

    const { data, error } = await supabase
      .from('chat_messages')
      .insert([
        {
          participant_id: participantId,
          sender_type: 'participant',
          text: trimmed,
        },
      ])
      .select()
      .single();

    if (error) {
      setInputText(trimmed);
      console.error('Failed to send chat message:', error);
      return;
    }

    if (data) {
      setMessages((prev) => (prev.some((m) => m.id === data.id) ? prev : [...prev, data]));
      showToast(t('chat.sent_toast'));
      inputRef.current?.focus?.();
    }
  };

  const renderMessage = ({ item }: { item: any }) => {
    const isMe = item.sender_type === 'participant';
    const isNew = !initialIdsRef.current.has(item.id);
    const date = new Date(item.created_at);
    const today = new Date();
    const isToday =
      date.getDate() === today.getDate() &&
      date.getMonth() === today.getMonth() &&
      date.getFullYear() === today.getFullYear();

    const formattedTime = isToday
      ? formatTime(date, i18n.language)
      : date.toLocaleString(localeFor(i18n.language), {
          day: 'numeric',
          month: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        });

    return (
      <Animated.View
        entering={isNew && !reduced ? FadeInDown.duration(200) : undefined}
        style={[styles.msgWrapper, isMe ? styles.msgRight : styles.msgLeft]}
      >
        <View
          style={[
            styles.msgBubble,
            isMe
              ? [styles.msgBubbleMe, { backgroundColor: colors.ink }]
              : [
                  styles.msgBubbleThem,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ],
          ]}
        >
          <Text
            style={[
              styles.msgText,
              { color: isMe ? colors.onPrimary : colors.ink },
            ]}
          >
            {item.text}
          </Text>
        </View>
        <Text
          style={[
            styles.timeText,
            {
              color: colors.inkMuted,
              alignSelf: isMe ? 'flex-end' : 'flex-start',
              fontVariant: ['tabular-nums'],
            },
          ]}
        >
          {formattedTime}
        </Text>
      </Animated.View>
    );
  };

  const canSend = Boolean(inputText.trim());

  return (
    <View style={[styles.root, { backgroundColor: colors.canvas }]}>
      <DimmedContent style={styles.root}>
        <TopScrollFade />

        <KeyboardAvoidingView
          style={styles.root}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <FlatList
            ref={flatListRef}
            data={messages}
            keyExtractor={(item) => item.id}
            renderItem={renderMessage}
            contentContainerStyle={[
              styles.list,
              {
                paddingTop: Math.max(insets.top, 16) + 12,
                paddingBottom: BRAND.space[4],
              },
            ]}
            onContentSizeChange={() => flatListRef.current?.scrollToEnd({ animated: true })}
            onLayout={() => flatListRef.current?.scrollToEnd({ animated: false })}
            keyboardDismissMode="on-drag"
            keyboardShouldPersistTaps="handled"
            ListHeaderComponent={
              <View style={styles.edHeader}>
                <View style={styles.edHeaderLeft}>
                  <Text style={[styles.participantKicker, { color: colors.sageDeep }]}>
                    {participantCode
                      ? t('dashboard.participant_kicker', { code: participantCode })
                      : t('dashboard.participant_anon')}
                  </Text>
                  <Text style={[styles.edGreeting, { color: colors.ink }]}>
                    {t('chat.title')}
                  </Text>
                  <Text style={[styles.edSub, { color: colors.inkMuted }]}>
                    {t('chat.subtitle')}
                  </Text>
                </View>

                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel={t('dashboard.account')}
                  onPress={() => {
                    if (Platform.OS !== 'web') Haptics.selectionAsync();
                    setLeaveSheetOpen(true);
                  }}
                  contentStyle={[
                    styles.leavePill,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <Text style={[styles.leavePillText, { color: colors.inkSecondary }]}>
                    {t('dashboard.leave_pill')}
                  </Text>
                </PressableScale>
              </View>
            }
            ListEmptyComponent={
              <View
                style={[
                  styles.emptyCard,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                ]}
              >
                <Text style={[styles.emptyText, { color: colors.inkMuted }]}>
                  {t('chat.empty')}
                </Text>
              </View>
            }
          />

          <View
            style={[
              styles.composerRow,
              {
                marginBottom: Math.max(insets.bottom, 16) + 68,
              },
            ]}
          >
            <TextInput
              ref={inputRef}
              style={[
                styles.chatInput,
                {
                  backgroundColor: colors.surface,
                  borderColor: focused ? colors.sageDeep : colors.border,
                  color: colors.ink,
                },
              ]}
              placeholder={t('chat.placeholder')}
              placeholderTextColor={colors.inkMuted}
              value={inputText}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              onChangeText={setInputText}
              returnKeyType="send"
              blurOnSubmit={false}
              onSubmitEditing={sendMessage}
            />

            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={t('chat.send')}
              disabled={!canSend}
              onPress={sendMessage}
              contentStyle={[
                styles.sendPill,
                {
                  backgroundColor: colors.ink,
                  opacity: canSend ? 1 : 0.38,
                },
              ]}
            >
              <Text style={[styles.sendPillText, { color: colors.onPrimary }]}>
                {t('chat.send')} →
              </Text>
            </PressableScale>
          </View>
        </KeyboardAvoidingView>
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
  list: {
    paddingHorizontal: BRAND.space[5],
    flexGrow: 1,
  },
  edHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
    paddingTop: 4,
    marginBottom: 18,
  },
  edHeaderLeft: {
    flex: 1,
    minWidth: 0,
  },
  participantKicker: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.9,
    textTransform: 'uppercase',
    marginBottom: 6,
    fontFamily: Platform.OS === 'web' ? BRAND.fonts.mono : undefined,
  },
  edGreeting: {
    fontSize: 30,
    fontWeight: '700',
    letterSpacing: -0.9,
    lineHeight: 33,
    fontFamily: Platform.OS === 'web' ? BRAND.fonts.display : undefined,
  },
  edSub: {
    marginTop: 6,
    fontSize: 13.5,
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
    fontSize: 12.5,
    fontWeight: '600',
  },
  emptyCard: {
    marginTop: 24,
    borderRadius: 22,
    borderWidth: 1,
    paddingVertical: 28,
    paddingHorizontal: 20,
    alignItems: 'center',
  },
  emptyText: {
    textAlign: 'center',
    fontSize: 14,
    lineHeight: 21,
  },
  msgWrapper: {
    marginBottom: 12,
    maxWidth: '82%',
  },
  msgLeft: {
    alignSelf: 'flex-start',
  },
  msgRight: {
    alignSelf: 'flex-end',
  },
  msgBubble: {
    paddingVertical: 12,
    paddingHorizontal: 15,
    borderRadius: 18,
  },
  msgBubbleMe: {
    borderBottomRightRadius: 5,
  },
  msgBubbleThem: {
    borderWidth: 1,
    borderBottomLeftRadius: 5,
  },
  msgText: {
    fontSize: 14.5,
    lineHeight: 20.5,
  },
  timeText: {
    fontSize: 11,
    marginTop: 4,
    paddingHorizontal: 2,
  },
  composerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: BRAND.space[5],
    paddingTop: 8,
  },
  chatInput: {
    flex: 1,
    minHeight: 46,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: BRAND.radius.pill,
    borderWidth: 1,
    fontSize: 16,
  },
  sendPill: {
    minHeight: 46,
    paddingHorizontal: 16,
    borderRadius: BRAND.radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendPillText: {
    fontSize: 13.5,
    fontWeight: '600',
  },
});
