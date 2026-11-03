import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  Avatar,
  PrivateTag,
  SectionCard,
  UserRow,
  formatRelativeTime,
  socialStyles,
} from '@/components/social/social-ui';
import { useUserSearch } from '@/components/social/use-user-search';
import { BrandColors } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api } from '@/services/api';
import type { ConversationSummary, User } from '@/types';

export type MessageBox = 'inbox' | 'requests';

interface MessagesTabProps {
  currentUser: User;
  box: MessageBox;
  onChangeBox: (box: MessageBox) => void;
  inboxConversations: ConversationSummary[] | null;
  requestsConversations: ConversationSummary[] | null;
  requestCount: number;
  onRefreshBox: (box: MessageBox, force?: boolean) => Promise<void>;
  onOpenConversation: (conversationId: number) => void;
}

export function MessagesTab({
  currentUser,
  box,
  onChangeBox,
  inboxConversations,
  requestsConversations,
  requestCount,
  onRefreshBox,
  onOpenConversation,
}: MessagesTabProps) {
  const palette = useTheme();

  const activeList = box === 'inbox' ? inboxConversations : requestsConversations;
  const loading = activeList === null;
  const conversations = activeList ?? [];

  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [composing, setComposing] = useState(false);
  const [query, setQuery] = useState('');
  const { results, searching, error: searchError } = useUserSearch(composing ? query : '');
  const [startingChat, setStartingChat] = useState<string | null>(null);

  useEffect(() => {
    const needsLoad =
      (box === 'inbox' && inboxConversations === null) ||
      (box === 'requests' &&
        (requestsConversations === null || requestsConversations.length !== requestCount));
    if (!needsLoad) return;

    onRefreshBox(box, true).catch((err) => {
      setError(err instanceof Error ? err.message : 'Could not load messages.');
    });
  }, [box, inboxConversations, requestsConversations, requestCount, onRefreshBox]);

  const startChat = async (userId: string) => {
    setStartingChat(userId);
    try {
      const res = await api.messages.open(userId);
      setComposing(false);
      setQuery('');
      onOpenConversation(res.conversation.conversation_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start the chat.');
    } finally {
      setStartingChat(null);
    }
  };

  return (
    <ScrollView
      contentContainerStyle={socialStyles.scrollContent}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={async () => {
            setRefreshing(true);
            setError(null);
            try {
              await onRefreshBox(box, true);
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Could not load messages.');
            } finally {
              setRefreshing(false);
            }
          }}
          tintColor={BrandColors.maroon}
        />
      }>
      {/* Inbox / Requests toggle + new message */}
      <View style={styles.topRow}>
        <View style={[styles.segmentTrack, { backgroundColor: palette.backgroundElement }]}>
          {(['inbox', 'requests'] as MessageBox[]).map((key) => {
            const active = box === key;
            return (
              <Pressable
                key={key}
                onPress={() => onChangeBox(key)}
                style={[styles.segment, active && { backgroundColor: palette.surface }]}>
                <Text
                  style={[
                    styles.segmentText,
                    {
                      color: active ? palette.text : palette.textSecondary,
                      fontWeight: active ? '700' : '500',
                    },
                  ]}>
                  {key === 'inbox' ? 'Inbox' : 'Requests'}
                </Text>
                {key === 'requests' && requestCount > 0 && (
                  <View style={styles.countBadge}>
                    <Text style={styles.countBadgeText}>{requestCount}</Text>
                  </View>
                )}
              </Pressable>
            );
          })}
        </View>

        <Pressable
          onPress={() => setComposing((prev) => !prev)}
          style={[
            socialStyles.smallButton,
            composing
              ? { borderColor: palette.border }
              : { backgroundColor: BrandColors.maroon, borderColor: BrandColors.maroon },
          ]}>
          <Text
            style={[socialStyles.smallButtonText, { color: composing ? palette.text : '#FFFFFF' }]}>
            {composing ? 'Cancel' : '+ New'}
          </Text>
        </Pressable>
      </View>

      {composing && (
        <SectionCard eyebrow="NEW MESSAGE" title="Who do you want to message?">
          <TextInput
            value={query}
            onChangeText={setQuery}
            autoFocus
            placeholder="Search by name or email"
            placeholderTextColor={palette.textSecondary}
            autoCapitalize="none"
            autoCorrect={false}
            style={[
              socialStyles.input,
              { color: palette.text, backgroundColor: palette.inputBg, borderColor: BrandColors.orange },
            ]}
          />
          {searching && <ActivityIndicator color={BrandColors.maroon} />}
          {searchError && <Text style={socialStyles.errorText}>{searchError}</Text>}
          {!searching && query.trim() !== '' && results.length === 0 && !searchError && (
            <Text style={[socialStyles.mutedText, { color: palette.textSecondary }]}>
              No climbers found.
            </Text>
          )}
          {results.map((result) => (
            <UserRow
              key={result.user_id}
              user={result}
              onPress={() => startChat(result.user_id)}
              right={
                startingChat === result.user_id ? (
                  <ActivityIndicator color={BrandColors.maroon} />
                ) : undefined
              }
            />
          ))}
        </SectionCard>
      )}

      {error && <Text style={socialStyles.errorText}>{error}</Text>}

      {loading ? (
        <ActivityIndicator color={BrandColors.maroon} style={styles.loader} />
      ) : conversations.length === 0 ? (
        <SectionCard>
          <Text style={[styles.emptyTitle, { color: palette.text }]}>
            {box === 'inbox' ? 'No messages yet' : 'No message requests'}
          </Text>
          <Text style={[socialStyles.mutedText, { color: palette.textSecondary }]}>
            {box === 'inbox'
              ? 'Tap + New to message a climber, or find someone in your Profile tab.'
              : 'When someone you don’t follow messages your private account, it shows up here.'}
          </Text>
        </SectionCard>
      ) : (
        <View style={[styles.list, { backgroundColor: palette.surface, borderColor: palette.border }]}>
          {conversations.map((conv, index) => {
            const unread = conv.unread_count > 0;
            const preview = conv.last_message
              ? `${conv.last_message.sender_id === currentUser.user_id ? 'You: ' : ''}${conv.last_message.body}`
              : '';
            return (
              <Pressable
                key={conv.conversation_id}
                onPress={() => onOpenConversation(conv.conversation_id)}
                style={({ pressed }) => [
                  styles.convRow,
                  index > 0 && { borderTopWidth: 1, borderTopColor: palette.border },
                  pressed && { backgroundColor: palette.backgroundElement },
                ]}>
                <Avatar userId={conv.other_user.user_id} name={conv.other_user.name} size={44} />
                <View style={styles.convText}>
                  <View style={styles.convTopLine}>
                    <View style={styles.convNameGroup}>
                      <Text
                        style={[
                          styles.convName,
                          { color: palette.text, fontWeight: unread ? '800' : '700' },
                        ]}
                        numberOfLines={1}>
                        {conv.other_user.name}
                      </Text>
                      {conv.other_user.is_private && <PrivateTag />}
                    </View>
                    <Text style={[styles.convTime, { color: palette.textSecondary }]}>
                      {formatRelativeTime(conv.last_message_at)}
                    </Text>
                  </View>
                  <View style={styles.convBottomLine}>
                    <Text
                      style={[
                        styles.convPreview,
                        {
                          color: unread ? palette.text : palette.textSecondary,
                          fontWeight: unread ? '600' : '400',
                        },
                      ]}
                      numberOfLines={1}>
                      {preview}
                    </Text>
                    {unread && (
                      <View style={styles.unreadBadge}>
                        <Text style={styles.unreadBadgeText}>{conv.unread_count}</Text>
                      </View>
                    )}
                  </View>
                </View>
              </Pressable>
            );
          })}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  segmentTrack: {
    flex: 1,
    flexDirection: 'row',
    borderRadius: 10,
    padding: 4,
    gap: 4,
  },
  segment: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 7,
  },
  segmentText: {
    fontSize: 14,
  },
  countBadge: {
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: 9,
    backgroundColor: BrandColors.orange,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  loader: {
    marginTop: 24,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '800',
  },
  list: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  convRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  convText: {
    flex: 1,
    gap: 3,
  },
  convTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  convNameGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  convName: {
    fontSize: 15,
    flexShrink: 1,
  },
  convTime: {
    fontSize: 12,
  },
  convBottomLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  convPreview: {
    flex: 1,
    fontSize: 13,
  },
  unreadBadge: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: 10,
    backgroundColor: BrandColors.maroon,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
});
