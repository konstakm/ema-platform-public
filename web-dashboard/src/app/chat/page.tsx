'use client';

import { useCallback, useEffect, useState, useRef } from 'react';
import { Send, MessageSquare } from 'lucide-react';
import { supabase } from '@/utils/supabase';
import { formatShortDateTime } from '@/utils/format';
import { useStudy } from '@/components/StudyContext/StudyContext';
import type { ParticipantRow } from '@/types/ema';
import styles from './page.module.css';

interface ChatMessage {
  id: string;
  participant_id: string;
  sender_type: string;
  text?: string;
  content?: string;
  is_read?: boolean;
  created_at: string;
}

export default function ChatDashboard() {
  const { activeStudy } = useStudy();
  const [participants, setParticipants] = useState<ParticipantRow[]>([]);
  const [activeParticipant, setActiveParticipant] = useState<ParticipantRow | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [unreadMap, setUnreadMap] = useState<Record<string, boolean>>({});
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  // 1. Fetch participants & unread state
  useEffect(() => {
    async function loadData() {
      setActiveParticipant(null);
      setMessages([]);
      if (!activeStudy) {
        setParticipants([]);
        setUnreadMap({});
        return;
      }
      
      const { data: pData } = await supabase
        .from('participants')
        .select('*')
        .eq('study_id', activeStudy.id)
        .order('created_at', { ascending: false });
      if (pData) setParticipants(pData);

      const { data: unreadData } = await supabase
        .from('chat_messages')
        .select('participant_id')
        .eq('sender_type', 'participant')
        .eq('is_read', false);
        
      if (unreadData) {
        const map: Record<string, boolean> = {};
        unreadData.forEach(msg => map[msg.participant_id] = true);
        setUnreadMap(map);
      }
    }
    loadData();

    // Subscribe to new messages globally to update unread map
    const channel = supabase
      .channel('chat_unread_map')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'chat_messages', filter: "sender_type=eq.participant" },
        (payload) => {
          if (!payload.new.is_read) {
            setUnreadMap(prev => ({ ...prev, [payload.new.participant_id]: true }));
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [activeStudy]);

  // 2. Fetch messages & subscribe to realtime
  useEffect(() => {
    if (!activeParticipant) return;
    const participantId = activeParticipant.id;

    // mark as read
    async function markAsRead() {
      await supabase
        .from('chat_messages')
        .update({ is_read: true })
        .eq('participant_id', participantId)
        .eq('sender_type', 'participant')
        .eq('is_read', false);
      
      setUnreadMap(prev => ({ ...prev, [participantId]: false }));
    }

    // fetch history
    async function fetchHistory() {
      const { data } = await supabase
        .from('chat_messages')
        .select('*')
        .eq('participant_id', participantId)
        .order('created_at', { ascending: true });
        
      if (data) setMessages(data);
      scrollToBottom();
      await markAsRead();
    }
    fetchHistory();

    // subscribe
    const channel = supabase
      .channel(`chat_${participantId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'chat_messages',
          filter: `participant_id=eq.${participantId}`,
        },
        (payload) => {
          const incoming = payload.new as ChatMessage;
          setMessages((prev) =>
            prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]
          );
          setTimeout(scrollToBottom, 50);
          // If a new message comes while chatting, mark it immediately
          if (incoming.sender_type === 'participant' && !incoming.is_read) {
             markAsRead();
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [activeParticipant, scrollToBottom]);

  const sendMessage = async () => {
    if (!inputText.trim() || !activeParticipant) return;
    
    const text = inputText;
    setInputText(''); // optimistic clear
    
    const { data, error } = await supabase
      .from('chat_messages')
      .insert([{
        participant_id: activeParticipant.id,
        sender_type: 'researcher',
        text: text
      }])
      .select()
      .single();

    if (error) {
      setInputText(text);
      console.error('Failed to send message:', error);
      return;
    }

    if (data) {
      setMessages((prev) => (prev.some((m) => m.id === data.id) ? prev : [...prev, data]));
      setTimeout(scrollToBottom, 50);
    }
  };

  return (
    <div className={`fade-in ${styles.container}`}>
      {/* Sidebar: Participants */}
      <div className={styles.participantsList}>
        <div className={styles.listHeader}>
          <h2>Subjects</h2>
        </div>
        <div className={styles.listScroll}>
          {participants.map((p) => {
            const isActive = activeParticipant?.id === p.id;
            const hasUnread = unreadMap[p.id];
            
            return (
              <div 
                key={p.id} 
                className={`${styles.participantItem} ${isActive ? styles.participantActive : ''}`}
                role="button"
                tabIndex={0}
                aria-pressed={isActive}
                onClick={() => setActiveParticipant(p)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setActiveParticipant(p);
                  }
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 600 }}>
                    {p.access_code}
                  </span>
                  {hasUnread && (
                    <div style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--danger)' }} />
                  )}
                </div>
                <div className={styles.statusText}>{p.status}</div>
              </div>
            )
          })}
        </div>
      </div>

      {/* Main: Chat View */}
      <div className={styles.chatArea}>
        {activeParticipant ? (
          <>
            <div className={styles.chatHeader}>
              <h3>Chatting with {activeParticipant.access_code}</h3>
            </div>
            
            <div className={styles.messagesScroll}>
              {messages.length === 0 ? (
                <div style={{ textAlign: 'center', opacity: 0.5, marginTop: 'var(--space-8)' }}>
                  No messages yet. Send a greeting to start the conversation!
                </div>
              ) : (
                messages.map((m) => {
                  const isResearcher = m.sender_type === 'researcher';
                  return (
                    <div 
                      key={m.id} 
                      className={`${styles.message} ${isResearcher ? styles.messageResearcher : styles.messageParticipant}`}
                    >
                      <div>{m.text}</div>
                      <span className={styles.messageTime}>
                        {formatShortDateTime(m.created_at)}
                      </span>
                    </div>
                  )
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            <div className={styles.inputArea}>
              <input 
                className={styles.input}
                placeholder={`Message ${activeParticipant.access_code}...`}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && sendMessage()}
              />
              <button className={styles.sendBtn} onClick={sendMessage}>
                <Send size={18} />
              </button>
            </div>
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
