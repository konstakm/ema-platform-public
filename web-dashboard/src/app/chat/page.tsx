'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ChevronLeft, MessageSquare, Send } from 'lucide-react';
import { supabase } from '@/utils/supabase';
import { formatShortDateTime } from '@/utils/format';
import { summarizeConversations, type ConversationMessage } from '@/utils/conversations';
import { notifyUnreadChanged } from '@/components/Messaging/useUnreadMessages';
import { useStudy } from '@/components/StudyContext/StudyContext';
import type { ParticipantRow } from '@/types/ema';
import { SkeletonBlock } from '@/components/UI/Skeleton';
import styles from './page.module.css';

interface ChatMessage extends ConversationMessage {
  id: string;
}

// Realtime delivers new messages at once; polling covers a dropped or unavailable socket.
const POLL_MS = 5000;

/** Runs `refresh` now, on an interval while visible, and on every matching realtime change. */
function useLiveRefresh(channelName: string | null, refresh: (isStale: () => boolean) => void) {
  useEffect(() => {
    if (!channelName) return;
    let stale = false;
    const run = () => refresh(() => stale);
    run();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') run();
    }, POLL_MS);
    const channel = supabase
      .channel(channelName)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_messages' }, run)
      .subscribe();
    return () => {
      stale = true;
      clearInterval(timer);
      supabase.removeChannel(channel);
    };
  }, [channelName, refresh]);
}

/** The same limit as the participant app and the database. */
const MAX_MESSAGE_LENGTH = 2000;

export default function ChatDashboard() {
  const { activeStudy } = useStudy();
  const studyId = activeStudy?.id ?? null;
  const [participants, setParticipants] = useState<ParticipantRow[]>([]);
  const [activeParticipant, setActiveParticipant] = useState<ParticipantRow | null>(null);
  const [recent, setRecent] = useState<ChatMessage[]>([]);
  // Which participant list `recent` was read for. The list is sorted by latest message, so
  // it is shown only once those have arrived: otherwise every row jumps when they land.
  const [recentFor, setRecentFor] = useState<string | null>(null);
  const [thread, setThread] = useState<{ participantId: string; messages: ChatMessage[] } | null>(null);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  // Why the last send failed, shown with the retry; null when it did not.
  const [sendFailed, setSendFailed] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);

  const activeId = activeParticipant?.id ?? null;
  // A participant who withdrew: the database refuses messages both ways.
  const activeClosed = activeParticipant?.status === 'withdrawn';
  const messages = useMemo(
    () => (thread && thread.participantId === activeId ? thread.messages : []),
    [thread, activeId]
  );
  const threadLoaded = thread?.participantId === activeId;

  // A draft belongs to one conversation: never carry it over to another participant.
  const openConversation = (participant: ParticipantRow | null) => {
    if (participant?.id === activeId) return;
    setActiveParticipant(participant);
    setInputText('');
    setSendFailed(null);
  };

  useEffect(() => {
    let cancelled = false;
    async function loadParticipants() {
      setActiveParticipant(null);
      setParticipants([]);
      setRecent([]);
      setInputText('');
      setSendFailed(null);
      if (!studyId) return;
      const { data, error } = await supabase
        .from('participants')
        .select('*')
        .eq('study_id', studyId)
        .order('created_at', { ascending: false });
      if (cancelled) return;
      setLoadFailed(Boolean(error));
      if (!data) return;
      setParticipants(data);
      // Deep link from Participants: /chat?participant=<id> opens that conversation.
      const wanted = new URLSearchParams(window.location.search).get('participant');
      const match = wanted ? data.find((p) => p.id === wanted) : null;
      if (match) setActiveParticipant(match);
    }
    loadParticipants();
    return () => {
      cancelled = true;
    };
  }, [studyId]);

  const participantIds = participants.map((p) => p.id).join(',');
  const refreshRecent = useCallback(
    async (isStale: () => boolean) => {
      if (!participantIds) return;
      const { data, error } = await supabase
        .from('chat_messages')
        .select('*')
        .in('participant_id', participantIds.split(','))
        .order('created_at', { ascending: false })
        .limit(1000);
      if (isStale()) return;
      setLoadFailed(Boolean(error));
      if (data) setRecent(data);
      setRecentFor(participantIds);
    },
    [participantIds]
  );
  useLiveRefresh(participantIds ? `chat_list_${studyId}` : null, refreshRecent);

  const refreshThread = useCallback(
    async (isStale: () => boolean) => {
      if (!activeId) return;
      const { data, error } = await supabase
        .from('chat_messages')
        .select('*')
        .eq('participant_id', activeId)
        .order('created_at', { ascending: true });
      if (isStale()) return;
      setLoadFailed(Boolean(error));
      if (!data) return;
      setThread({ participantId: activeId, messages: data });
      if (!data.some((m) => m.sender_type === 'participant' && m.is_read === false)) return;
      const { error: readError } = await supabase
        .from('chat_messages')
        .update({ is_read: true })
        .eq('participant_id', activeId)
        .eq('sender_type', 'participant')
        .eq('is_read', false);
      if (readError || isStale()) return;
      setRecent((prev) => prev.map((m) => (m.participant_id === activeId ? { ...m, is_read: true } : m)));
      notifyUnreadChanged();
    },
    [activeId]
  );
  useLiveRefresh(activeId ? `chat_thread_${activeId}` : null, refreshThread);

  useEffect(() => {
    // Scroll only the message log; scrollIntoView would move the whole page too.
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [activeId, messages.length]);

  const conversations = useMemo(() => summarizeConversations(participants, recent), [participants, recent]);
  const listReady = recentFor === participantIds || loadFailed;

  const sendMessage = async () => {
    const text = inputText.trim();
    if (!text || !activeId || sending) return;
    setSending(true);
    setSendFailed(null);
    const { data, error } = await supabase
      .from('chat_messages')
      .insert([{ participant_id: activeId, sender_type: 'researcher', text }])
      .select()
      .single();
    setSending(false);
    if (error || !data) {
      // The draft stays in the field so nothing has to be retyped.
      setSendFailed(
        error?.code === '23514'
          ? `Messages can be at most ${MAX_MESSAGE_LENGTH} characters.`
          : error?.code === 'P0001'
            ? error.message
            : 'Message not sent. Your text is still here.'
      );
      return;
    }
    setInputText('');
    setThread((prev) =>
      prev?.participantId === data.participant_id && !prev!.messages.some((m) => m.id === data.id)
        ? { participantId: data.participant_id, messages: [...prev!.messages, data] }
        : prev
    );
    setRecent((prev) => [data, ...prev.filter((m) => m.id !== data.id)]);
  };

  return (
    <div className={`page-enter ${styles.container} ${activeParticipant ? styles.hasActive : ''}`}>
      <div className={styles.participantsList}>
        <div className={styles.listHeader}>
          <h1>Messages</h1>
        </div>
        {loadFailed && (
          <p className={styles.notice} role="alert">
            Could not refresh messages. Trying again shortly.
          </p>
        )}
        <ul className={styles.listScroll} aria-label="Conversations" aria-busy={!listReady || undefined}>
          {!listReady && participants.map((p) => (
            <li key={p.id} aria-hidden="true">
              <div className={styles.participantItem}>
                <span className={styles.itemTop}>
                  <span className={styles.code}>{p.access_code}</span>
                </span>
                <div className={styles.preview}>
                  <SkeletonBlock width="70%" height="1em" />
                </div>
              </div>
            </li>
          ))}
          {listReady && conversations.map(({ participant, preview, lastAt, unread }, index) => {
            const isActive = activeId === participant.id;
            // summarizeConversations puts participants with no messages last.
            if (!lastAt) {
              return (
                <Fragment key={participant.id}>
                  {(index === 0 || conversations[index - 1].lastAt) && (
                    <li className={styles.sectionLabel} aria-hidden="true">
                      No messages yet
                    </li>
                  )}
                  <li>
                    <button
                      type="button"
                      className={`${styles.participantItem} ${styles.participantQuiet} ${isActive ? styles.participantActive : ''}`}
                      aria-current={isActive ? 'true' : undefined}
                      onClick={() => openConversation(participant)}
                    >
                      <span className={styles.itemTop}>
                        <span className={styles.code}>{participant.access_code}</span>
                        <span className="sr-only">, no messages yet</span>
                        {participant.status && participant.status !== 'active' && (
                          <span className={`${styles.statusText} ${styles.itemTime}`}>{participant.status}</span>
                        )}
                      </span>
                    </button>
                  </li>
                </Fragment>
              );
            }
            return (
              <li key={participant.id}>
                <button
                  type="button"
                  className={`${styles.participantItem} ${isActive ? styles.participantActive : ''}`}
                  aria-current={isActive ? 'true' : undefined}
                  onClick={() => openConversation(participant)}
                >
                  <span className={styles.itemTop}>
                    <span className={styles.code}>{participant.access_code}</span>
                    {unread > 0 && (
                      <span className={styles.unread}>
                        <span aria-hidden="true">{unread}</span>
                        <span className="sr-only">{`${unread} unread`}</span>
                      </span>
                    )}
                    <span className={styles.itemTime}>{lastAt ? formatShortDateTime(lastAt) : ''}</span>
                  </span>
                  <span className={`${styles.preview} ${unread > 0 ? styles.previewUnread : ''}`}>
                    {/* utils/conversations stays import-free for the unit tests, so its "You: " is translated here. */}
                    {preview.startsWith('You: ') ? 'You: ' + preview.slice(5) : preview || 'No messages yet'}
                  </span>
                  {participant.status && participant.status !== 'active' && (
                    <span className={styles.statusText}>{participant.status}</span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <div className={styles.chatArea}>
        {activeParticipant ? (
          <>
            <div className={styles.chatHeader}>
              <button
                type="button"
                className={styles.backBtn}
                onClick={() => openConversation(null)}
                aria-label="Back to conversations"
              >
                <ChevronLeft size={20} />
              </button>
              <h2>{activeParticipant.access_code}</h2>
            </div>

            <div ref={logRef} className={styles.messagesScroll} role="log" aria-label="Conversation">
              {threadLoaded && messages.length === 0 && (
                <p className={styles.threadEmpty}>
                  {activeClosed ? 'No messages.' : 'No messages yet. Send a greeting to start the conversation.'}
                </p>
              )}
              {messages.map((m, idx) => {
                const isResearcher = m.sender_type === 'researcher';
                const prevSame = idx > 0 && messages[idx - 1].sender_type === m.sender_type;
                const nextSame = idx < messages.length - 1 && messages[idx + 1].sender_type === m.sender_type;
                return (
                  <div
                    key={m.id}
                    className={`${styles.message} ${isResearcher ? styles.messageResearcher : styles.messageParticipant} ${prevSame ? styles.messageGrouped : ''}`}
                  >
                    <span className="sr-only">{isResearcher ? 'You: ' : 'Participant: '}</span>
                    <div>{m.text || m.content}</div>
                    {!nextSame && <span className={styles.messageTime}>{formatShortDateTime(m.created_at)}</span>}
                  </div>
                );
              })}
            </div>

            {sendFailed && (
              <div className={styles.sendError} role="alert">
                <AlertTriangle size={15} aria-hidden="true" />
                <span>{sendFailed}</span>
                <button type="button" className="btn btn-sm" onClick={sendMessage} disabled={sending}>
                  Try again
                </button>
              </div>
            )}

            {activeClosed ? (
              <p className={styles.threadClosed} role="status">
                {activeParticipant.access_code} has left the study, so the conversation is closed. Earlier messages stay here.
              </p>
            ) : (
            <form
              className={styles.inputArea}
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage();
              }}
            >
              <input
                className={styles.input}
                aria-label={`Message to ${activeParticipant.access_code}`}
                placeholder={`Message ${activeParticipant.access_code}...`}
                value={inputText}
                maxLength={MAX_MESSAGE_LENGTH}
                onChange={(e) => setInputText(e.target.value)}
              />
              <button
                type="submit"
                className={styles.sendBtn}
                aria-label="Send message"
                disabled={sending || !inputText.trim()}
              >
                <Send size={18} aria-hidden="true" />
              </button>
            </form>
            )}
          </>
        ) : (
          <div className={styles.emptyChat}>
            <MessageSquare size={28} aria-hidden="true" />
            <strong>Choose a participant</strong>
            <span>Pick someone from the list to read and reply to their messages.</span>
          </div>
        )}
      </div>
    </div>
  );
}
