import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { PostVideo } from '@/components/social/post-video';
import { Avatar, PrivateTag, formatRelativeTime } from '@/components/social/social-ui';
import { resolveHoldColor } from '@/constants/holds';
import { BrandColors, Fonts } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api } from '@/services/api';
import type { Post } from '@/types';

function capitalize(str: string): string {
  return str ? str.charAt(0).toUpperCase() + str.slice(1).toLowerCase() : '';
}

/** "Green · Beginner" style label for a climb. */
export function climbLabel(route: { color: string; difficulty: string }): string {
  return `${capitalize(route.color)} · ${capitalize(route.difficulty)}`;
}

/** Colored hold marker + climb name, e.g. a green square then "Green · Beginner · Left Slab". */
export function ClimbPill({ route }: { route: NonNullable<Post['route']> }) {
  const palette = useTheme();
  return (
    <View style={[styles.climbPill, { backgroundColor: palette.backgroundElement }]}>
      <View style={[styles.holdDot, { backgroundColor: resolveHoldColor(route.color) }]} />
      <Text style={[styles.climbPillText, { color: palette.text }]} numberOfLines={1}>
        {climbLabel(route)}
        {route.wall_section ? ` · ${route.wall_section}` : ''}
      </Text>
    </View>
  );
}

interface PostCardProps {
  post: Post;
  onOpenPost: (postId: number) => void;
  onOpenUser: (userId: string) => void;
  onDeleted?: (postId: number) => void;
}

export function PostCard({ post, onOpenPost, onOpenUser, onDeleted }: PostCardProps) {
  const palette = useTheme();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const handleDelete = async () => {
    // two taps instead of a modal, since Alert doesn't work on web
    if (!confirmingDelete) {
      setConfirmingDelete(true);
      return;
    }
    setDeleting(true);
    try {
      await api.posts.remove(post.post_id);
      onDeleted?.(post.post_id);
    } catch {
      setDeleting(false);
      setConfirmingDelete(false);
    }
  };

  return (
    <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
      <View style={styles.headerRow}>
        <Pressable style={styles.author} onPress={() => onOpenUser(post.author.user_id)}>
          <Avatar userId={post.author.user_id} name={post.author.name} size={38} />
          <View style={styles.authorText}>
            <View style={styles.nameLine}>
              <Text style={[styles.authorName, { color: palette.text }]} numberOfLines={1}>
                {post.is_mine ? 'You' : post.author.name}
              </Text>
              {post.author.is_private && <PrivateTag />}
            </View>
            <Text style={[styles.meta, { color: palette.textSecondary }]}>
              {formatRelativeTime(post.created_at)}
              {post.visibility === 'friends' ? ' · Friends only' : ''}
            </Text>
          </View>
        </Pressable>

        {post.is_mine && (
          <Pressable onPress={handleDelete} disabled={deleting} hitSlop={8}>
            <Text
              style={[
                styles.deleteText,
                { color: confirmingDelete ? BrandColors.error : palette.textSecondary },
              ]}>
              {deleting ? 'Deleting…' : confirmingDelete ? 'Tap again to delete' : 'Delete'}
            </Text>
          </Pressable>
        )}
      </View>

      {post.route && <ClimbPill route={post.route} />}

      {post.caption ? (
        <Text style={[styles.caption, { color: palette.text }]}>{post.caption}</Text>
      ) : null}

      {post.video_url ? <PostVideo uri={post.video_url} /> : null}

      <View style={[styles.footerRow, { borderTopColor: palette.border }]}>
        <Pressable onPress={() => onOpenPost(post.post_id)} hitSlop={8}>
          <Text style={[styles.commentLink, { color: BrandColors.maroon }]}>
            {post.comment_count === 0
              ? 'Add a comment'
              : `${post.comment_count} comment${post.comment_count === 1 ? '' : 's'}`}
          </Text>
        </Pressable>
        {post.visibility === 'friends' && (
          <View style={styles.friendsTag}>
            <Text style={styles.friendsTagText}>FRIENDS</Text>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  author: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  authorText: {
    flex: 1,
    gap: 1,
  },
  nameLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  authorName: {
    fontSize: 15,
    fontWeight: '700',
    flexShrink: 1,
  },
  meta: {
    fontSize: 12,
  },
  deleteText: {
    fontSize: 12,
    fontWeight: '600',
  },
  climbPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    maxWidth: '100%',
  },
  holdDot: {
    width: 12,
    height: 12,
    borderRadius: 3,
    transform: [{ rotate: '12deg' }],
  },
  climbPillText: {
    fontSize: 13,
    fontWeight: '700',
    flexShrink: 1,
  },
  caption: {
    fontSize: 15,
    lineHeight: 21,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    paddingTop: 10,
  },
  commentLink: {
    fontSize: 13,
    fontWeight: '700',
  },
  friendsTag: {
    backgroundColor: BrandColors.orangeMuted,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 5,
  },
  friendsTagText: {
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
    color: BrandColors.orange,
  },
});
