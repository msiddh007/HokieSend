import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { PostCard } from '@/components/social/post-card';
import { Avatar, BackHeader, formatRelativeTime, socialStyles } from '@/components/social/social-ui';
import { BrandColors } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api } from '@/services/api';
import type { Post, PostComment } from '@/types';

interface PostDetailViewProps {
  postId: number;
  onBack: () => void;
  onOpenUser: (userId: string) => void;
  onPostUpdated?: (post: Post) => void;
  onPostDeleted?: (postId: number) => void;
}

/** A single post with its comments and a box to add one. */
export function PostDetailView({
  postId,
  onBack,
  onOpenUser,
  onPostUpdated,
  onPostDeleted,
}: PostDetailViewProps) {
  const palette = useTheme();
  const [post, setPost] = useState<Post | null>(null);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.posts.comments(postId);
      setPost(res.post);
      setComments(res.comments);
      onPostUpdated?.(res.post);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load this post.');
    }
  }, [postId, onPostUpdated]);

  useEffect(() => {
    load();
  }, [load]);

  const handleSend = async () => {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      const res = await api.posts.addComment(postId, body);
      setComments((prev) => [...prev, res.comment]);
      setPost((prev) => {
        if (!prev) return prev;
        const updated = { ...prev, comment_count: prev.comment_count + 1 };
        onPostUpdated?.(updated);
        return updated;
      });
      setDraft('');
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not post your comment.');
    } finally {
      setSending(false);
    }
  };

  const handleDeleteComment = async (commentId: number) => {
    try {
      await api.posts.removeComment(postId, commentId);
      setComments((prev) => prev.filter((c) => c.comment_id !== commentId));
      setPost((prev) => {
        if (!prev) return prev;
        const updated = { ...prev, comment_count: Math.max(0, prev.comment_count - 1) };
        onPostUpdated?.(updated);
        return updated;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the comment.');
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <BackHeader onBack={onBack}>
        <Text style={[styles.headerTitle, { color: palette.text }]}>Post</Text>
      </BackHeader>

      {!post ? (
        <View style={styles.center}>
          {error ? (
            <Text style={socialStyles.errorText}>{error}</Text>
          ) : (
            <ActivityIndicator color={BrandColors.maroon} />
          )}
        </View>
      ) : (
        <>
          <ScrollView
            contentContainerStyle={socialStyles.scrollContent}
            keyboardShouldPersistTaps="handled">
            <PostCard
              post={post}
              onOpenPost={() => undefined}
              onOpenUser={onOpenUser}
              onDeleted={(deletedId) => {
                onPostDeleted?.(deletedId);
                onBack();
              }}
            />

            <Text style={[styles.sectionLabel, { color: palette.textSecondary }]}>
              COMMENTS ({comments.length})
            </Text>

            {comments.length === 0 ? (
              <Text style={[socialStyles.mutedText, { color: palette.textSecondary }]}>
                No comments yet. Say something nice about the send.
              </Text>
            ) : (
              comments.map((comment) => (
                <View key={comment.comment_id} style={styles.commentRow}>
                  <Pressable onPress={() => onOpenUser(comment.author.user_id)}>
                    <Avatar userId={comment.author.user_id} name={comment.author.name} size={32} />
                  </Pressable>
                  <View
                    style={[styles.commentBubble, { backgroundColor: palette.backgroundElement }]}>
                    <View style={styles.commentTopLine}>
                      <Pressable onPress={() => onOpenUser(comment.author.user_id)}>
                        <Text style={[styles.commentAuthor, { color: palette.text }]}>
                          {comment.author.name}
                        </Text>
                      </Pressable>
                      <Text style={[styles.commentTime, { color: palette.textSecondary }]}>
                        {formatRelativeTime(comment.created_at)}
                      </Text>
                    </View>
                    <Text style={[styles.commentBody, { color: palette.text }]}>{comment.body}</Text>
                    {comment.can_delete && (
                      <Pressable onPress={() => handleDeleteComment(comment.comment_id)} hitSlop={8}>
                        <Text style={[styles.commentDelete, { color: palette.textSecondary }]}>
                          Delete
                        </Text>
                      </Pressable>
                    )}
                  </View>
                </View>
              ))
            )}

            {error && <Text style={socialStyles.errorText}>{error}</Text>}
          </ScrollView>

          <View
            style={[
              styles.composer,
              { borderTopColor: palette.border, backgroundColor: palette.surface },
            ]}>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder="Add a comment"
              placeholderTextColor={palette.textSecondary}
              multiline
              maxLength={500}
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
              <Text style={styles.sendButtonText}>Post</Text>
            </Pressable>
          </View>
        </>
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.9,
  },
  commentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  commentBubble: {
    flex: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 3,
  },
  commentTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  commentAuthor: {
    fontSize: 13,
    fontWeight: '800',
  },
  commentTime: {
    fontSize: 11,
  },
  commentBody: {
    fontSize: 14,
    lineHeight: 20,
  },
  commentDelete: {
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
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
