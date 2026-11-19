import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { Avatar, BackHeader, PrivateTag, socialStyles } from '@/components/social/social-ui';
import { BrandColors } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api } from '@/services/api';
import { subscribeRealtime } from '@/services/realtime';
import type { ConversationSummary, DirectMessage, User } from '@/types';

function formatMessageDayHeader(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

function formatMessageDayAndTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const dayPart = date.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
  const timePart = date.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
  return `${dayPart} · ${timePart}`;
}

function isSameCalendarDay(isoA: string, isoB: string): boolean {
  const a = new Date(isoA);
  const b = new Date(isoB);
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

interface ChatThreadProps {
  conversationId: number;
  currentUser: User;
  onBack: () => void;
  onOpenUser: (userId: string) => void;
}

export function ChatThread({ conversationId, currentUser, onBack, onOpenUser }: ChatThreadProps) {
  const palette = useTheme();
  const listRef = useRef<FlatList<DirectMessage>>(null);

  const [conversation, setConversation] = useState<ConversationSummary | null>(null);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // the newest message id we've shown, so polling only fetches what's new
  const lastIdRef = useRef<number | undefined>(undefined);

  const mergeMessages = useCallback((incoming: DirectMessage[]) => {
    if (incoming.length === 0) return;
    setMessages((prev) => {
      const seen = new Set(prev.map((m) => m.message_id));
      const fresh = incoming.filter((m) => !seen.has(m.message_id));
      if (fresh.length === 0) return prev;
      // a live message can arrive before the history fetch resolves, so keep the list in id order
      return [...prev, ...fresh].sort((a, b) => a.message_id - b.message_id);
    });
    const newestIncoming = Math.max(...incoming.map((m) => m.message_id));
    lastIdRef.current = Math.max(lastIdRef.current ?? newestIncoming, newestIncoming);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let initialLoaded = false;
    lastIdRef.current = undefined;
    setMessages([]);
    setConversation(null);

    const load = async (afterId?: number) => {
      try {
        const res = await api.messages.thread(conversationId, afterId);
        if (cancelled) return;
        setConversation(res.conversation);
        mergeMessages(res.messages);
        setError(null);
        initialLoaded = true;
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load messages.');
      }
    };

    // Fetch conversation history once on mount
    void load();

    // Receive new messages instantaneously over WebSocket (no polling)
    const unsubscribe = subscribeRealtime((event) => {
      if (cancelled) return;
      if (event.type === 'message.new' && event.conversation_id === conversationId) {
        mergeMessages([event.message]);
        if (event.message.sender_id !== currentUser.user_id) {
          void api.messages.markRead(conversationId).catch(() => {});
        }
      } else if (
        event.type === 'conversation.updated' &&
        event.conversation_id === conversationId
      ) {
        void load(lastIdRef.current);
      } else if (event.type === 'connected') {
        // After a reconnect, catch up missed messages; if the first fetch failed, retry the full history
        void load(initialLoaded ? lastIdRef.current : undefined);
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [conversationId, currentUser.user_id, mergeMessages]);

  const handleSend = async () => {
    const body = draft.trim();
    if (!body || sending) return;

    setSending(true);
    try {
      const res = await api.messages.send(conversationId, body);
      mergeMessages([res.message]);
      setDraft('');
      setError(null);
      // replying to a request accepts it
      setConversation((prev) => (prev ? { ...prev, is_request: false } : prev));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Message failed to send.');
    } finally {
      setSending(false);
    }
  };

  const handleAccept = async () => {
    try {
      await api.messages.accept(conversationId);
      setConversation((prev) => (prev ? { ...prev, is_request: false } : prev));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not accept request.');
    }
  };

  const handleDelete = async () => {
    try {
      await api.messages.remove(conversationId);
      onBack();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete request.');
    }
  };

  const other = conversation?.other_user;

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <BackHeader onBack={onBack}>
        {other ? (
          <Pressable style={styles.headerUser} onPress={() => onOpenUser(other.user_id)}>
            <Avatar userId={other.user_id} name={other.name} size={32} />
            <Text style={[styles.headerName, { color: palette.text }]} numberOfLines={1}>
              {other.name}
            </Text>
            {other.is_private && <PrivateTag />}
          </Pressable>
        ) : (
          <ActivityIndicator color={BrandColors.maroon} />
        )}
      </BackHeader>

      {/* Message request banner, shown to the recipient until they accept or delete */}
      {conversation?.is_request && (
        <View
          style={[
            styles.requestBanner,
            { backgroundColor: BrandColors.orangeMuted, borderColor: BrandColors.orange },
          ]}>
          <Text style={[styles.requestText, { color: palette.text }]}>
            {other?.name} isn&apos;t someone you follow. Accept to move this chat to your inbox.
          </Text>
          <View style={socialStyles.rowActions}>
            <Pressable
              onPress={handleAccept}
              style={[
                socialStyles.smallButton,
                { backgroundColor: BrandColors.maroon, borderColor: BrandColors.maroon },
              ]}>
              <Text style={[socialStyles.smallButtonText, { color: '#FFFFFF' }]}>Accept</Text>
            </Pressable>
            <Pressable
              onPress={handleDelete}
              style={[socialStyles.smallButton, { borderColor: palette.border }]}>
              <Text style={[socialStyles.smallButtonText, { color: palette.text }]}>Delete</Text>
            </Pressable>
          </View>
        </View>
      )}

      {conversation?.awaiting_acceptance && (
        <Text style={[styles.pendingNote, { color: palette.textSecondary }]}>
          {other?.name} has a private account. They&apos;ll see this as a message request.
        </Text>
      )}

      <FlatList
        ref={listRef}
        data={messages}
        keyExtractor={(item) => String(item.message_id)}
        contentContainerStyle={styles.listContent}
        onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
        ListEmptyComponent={
          conversation ? (
            <Text style={[styles.emptyText, { color: palette.textSecondary }]}>
              Say hi to {other?.name}.
            </Text>
          ) : undefined
        }
        renderItem={({ item, index }) => {
          const mine = item.sender_id === currentUser.user_id;
          const prev = index > 0 ? messages[index - 1] : null;
          const showDayDivider = !prev || !isSameCalendarDay(prev.created_at, item.created_at);

          return (
            <View style={styles.messageGroup}>
              {showDayDivider && (
                <View style={styles.dayDividerRow}>
                  <Text
                    style={[
                      styles.dayDividerText,
                      {
                        color: palette.textSecondary,
                        backgroundColor: palette.backgroundElement,
                      },
                    ]}>
                    {formatMessageDayHeader(item.created_at)}
                  </Text>
                </View>
              )}
              <View style={[styles.bubbleRow, mine ? styles.bubbleRowMine : styles.bubbleRowTheirs]}>
                <View
                  style={[
                    styles.bubbleColumn,
                    mine ? styles.bubbleColumnMine : styles.bubbleColumnTheirs,
                  ]}>
                  <View
                    style={[
                      styles.bubble,
                      mine
                        ? { backgroundColor: BrandColors.maroon }
                        : { backgroundColor: palette.backgroundElement },
                    ]}>
                    <Text style={[styles.bubbleText, { color: mine ? '#FFFFFF' : palette.text }]}>
                      {item.body}
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.timestampText,
                      { color: palette.textSecondary },
                      mine ? styles.timestampMine : styles.timestampTheirs,
                    ]}>
                    {formatMessageDayAndTime(item.created_at)}
                  </Text>
                </View>
              </View>
            </View>
          );
        }}
      />

      {error && <Text style={[socialStyles.errorText, styles.errorLine]}>{error}</Text>}

      <View style={[styles.composer, { borderTopColor: palette.border, backgroundColor: palette.surface }]}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          placeholder="Message"
          placeholderTextColor={palette.textSecondary}
          multiline
          maxLength={2000}
          style={[
            styles.composerInput,
            { color: palette.text, backgroundColor: palette.inputBg, borderColor: palette.border },
          ]}
        />
        <Pressable
          onPress={handleSend}
          disabled={sending || draft.trim() === ''}
          style={({ pressed }) => [
            styles.sendButton,
            {
              backgroundColor: pressed ? BrandColors.maroonDark : BrandColors.maroon,
              opacity: sending || draft.trim() === '' ? 0.5 : 1,
            },
          ]}>
          <Text style={styles.sendButtonText}>Send</Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  headerUser: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexShrink: 1,
  },
  headerName: {
    fontSize: 16,
    fontWeight: '700',
    flexShrink: 1,
  },
  requestBanner: {
    margin: 12,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    gap: 10,
  },
  requestText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  pendingNote: {
    fontSize: 12,
    textAlign: 'center',
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  listContent: {
    flexGrow: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 6,
    maxWidth: 540,
    width: '100%',
    alignSelf: 'center',
  },
  emptyText: {
    textAlign: 'center',
    marginTop: 24,
    fontSize: 14,
  },
  bubbleRow: {
    flexDirection: 'row',
  },
  bubbleRowMine: {
    justifyContent: 'flex-end',
  },
  bubbleRowTheirs: {
    justifyContent: 'flex-start',
  },
  messageGroup: {
    gap: 6,
  },
  dayDividerRow: {
    alignItems: 'center',
    marginVertical: 6,
  },
  dayDividerText: {
    fontSize: 11,
    fontWeight: '700',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
    overflow: 'hidden',
  },
  bubbleColumn: {
    maxWidth: '80%',
    gap: 3,
  },
  bubbleColumnMine: {
    alignItems: 'flex-end',
  },
  bubbleColumnTheirs: {
    alignItems: 'flex-start',
  },
  bubble: {
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 16,
  },
  bubbleText: {
    fontSize: 15,
    lineHeight: 20,
  },
  timestampText: {
    fontSize: 11,
    paddingHorizontal: 4,
  },
  timestampMine: {
    textAlign: 'right',
  },
  timestampTheirs: {
    textAlign: 'left',
  },
  errorLine: {
    paddingHorizontal: 16,
    paddingBottom: 6,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderTopWidth: 1,
  },
  composerInput: {
    flex: 1,
    minHeight: 40,
    maxHeight: 110,
    borderWidth: 1.5,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingTop: 9,
    paddingBottom: 9,
    fontSize: 16,
  },
  sendButton: {
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
});
