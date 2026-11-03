import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { ClimbChips } from '@/components/social/climb-chips';
import { PostCard } from '@/components/social/post-card';
import { SectionCard, socialStyles } from '@/components/social/social-ui';
import { BrandColors } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api } from '@/services/api';
import type { ClimbRoute, Post } from '@/types';

type Scope = 'all' | 'friends';

const PAGE_SIZE = 30;

interface CachedFeed {
  posts: Post[];
  hasMore: boolean;
}

function makeCacheKey(scope: Scope, routeFilter: number | null): string {
  return `${scope}:${routeFilter ?? 'all'}`;
}

interface FeedTabProps {
  routes: ClimbRoute[];
  /** Changes whenever a new post is created, to reset filters and reload. */
  refreshKey: number;
  updatedPost?: Post | null;
  deletedPostId?: number | null;
  onOpenPost: (postId: number) => void;
  onOpenUser: (userId: string) => void;
}

export function FeedTab({
  routes,
  refreshKey,
  updatedPost,
  deletedPostId,
  onOpenPost,
  onOpenUser,
}: FeedTabProps) {
  const palette = useTheme();

  const [scope, setScope] = useState<Scope>('all');
  const [routeFilter, setRouteFilter] = useState<number | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cacheRef = useRef<Map<string, CachedFeed>>(new Map());

  const loadFirstPage = useCallback(
    async (
      targetScope: Scope = scope,
      targetRoute: number | null = routeFilter,
      forceRefresh = false
    ) => {
      const key = makeCacheKey(targetScope, targetRoute);
      if (!forceRefresh) {
        const cached = cacheRef.current.get(key);
        if (cached) {
          setPosts(cached.posts);
          setHasMore(cached.hasMore);
          setLoading(false);
          setRefreshing(false);
          setError(null);
          return;
        }
      }

      try {
        const res = await api.posts.feed({ scope: targetScope, routeId: targetRoute });
        const nextHasMore = res.posts.length === PAGE_SIZE;
        cacheRef.current.set(key, { posts: res.posts, hasMore: nextHasMore });
        setPosts(res.posts);
        setHasMore(nextHasMore);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load the feed.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [scope, routeFilter]
  );

  useEffect(() => {
    const key = makeCacheKey(scope, routeFilter);
    if (!cacheRef.current.has(key)) {
      setLoading(true);
    }
    loadFirstPage(scope, routeFilter, false);
  }, [scope, routeFilter, loadFirstPage]);

  // after posting, clear the cache and filters so the new post is visible
  useEffect(() => {
    if (refreshKey === 0) return;
    cacheRef.current.clear();
    setScope('all');
    setRouteFilter(null);
    loadFirstPage('all', null, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  // Sync updated post (e.g. comment count changes from PostDetailView) in-place across cache
  useEffect(() => {
    if (!updatedPost) return;
    setPosts((prev) =>
      prev.map((p) => (p.post_id === updatedPost.post_id ? updatedPost : p))
    );
    cacheRef.current.forEach((entry, key) => {
      cacheRef.current.set(key, {
        ...entry,
        posts: entry.posts.map((p) =>
          p.post_id === updatedPost.post_id ? updatedPost : p
        ),
      });
    });
  }, [updatedPost]);

  const removePostFromStateAndCache = useCallback((postId: number) => {
    setPosts((prev) => prev.filter((p) => p.post_id !== postId));
    cacheRef.current.forEach((entry, key) => {
      cacheRef.current.set(key, {
        ...entry,
        posts: entry.posts.filter((p) => p.post_id !== postId),
      });
    });
  }, []);

  useEffect(() => {
    if (deletedPostId == null) return;
    removePostFromStateAndCache(deletedPostId);
  }, [deletedPostId, removePostFromStateAndCache]);

  const loadMore = async () => {
    if (loadingMore || posts.length === 0) return;
    setLoadingMore(true);
    const key = makeCacheKey(scope, routeFilter);
    try {
      const res = await api.posts.feed({
        scope,
        routeId: routeFilter,
        before: posts[posts.length - 1].post_id,
      });
      const nextHasMore = res.posts.length === PAGE_SIZE;
      setPosts((prev) => {
        const merged = [...prev, ...res.posts];
        cacheRef.current.set(key, { posts: merged, hasMore: nextHasMore });
        return merged;
      });
      setHasMore(nextHasMore);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load more posts.');
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <ScrollView
      contentContainerStyle={socialStyles.scrollContent}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            loadFirstPage(scope, routeFilter, true);
          }}
          tintColor={BrandColors.maroon}
        />
      }>
      {/* Everyone / Friends */}
      <View style={[styles.segmentTrack, { backgroundColor: palette.backgroundElement }]}>
        {(['all', 'friends'] as Scope[]).map((key) => {
          const active = scope === key;
          return (
            <Pressable
              key={key}
              onPress={() => setScope(key)}
              style={[styles.segment, active && { backgroundColor: palette.surface }]}>
              <Text
                style={[
                  styles.segmentText,
                  {
                    color: active ? palette.text : palette.textSecondary,
                    fontWeight: active ? '700' : '500',
                  },
                ]}>
                {key === 'all' ? 'Everyone' : 'Friends'}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Climb filter */}
      {routes.length > 0 && (
        <ClimbChips
          routes={routes}
          selected={routeFilter}
          onSelect={setRouteFilter}
          allowAll
          allLabel="All climbs"
        />
      )}

      {error && <Text style={socialStyles.errorText}>{error}</Text>}

      {loading ? (
        <ActivityIndicator color={BrandColors.maroon} style={styles.loader} />
      ) : posts.length === 0 ? (
        <SectionCard>
          <Text style={[styles.emptyTitle, { color: palette.text }]}>No posts yet</Text>
          <Text style={[socialStyles.mutedText, { color: palette.textSecondary }]}>
            {scope === 'friends'
              ? 'Posts from you and your friends will show up here. Friends are people you follow who follow you back.'
              : routeFilter !== null
                ? 'Nobody has posted about this climb yet. Be the first!'
                : 'Be the first to share a climb. Tap Post below.'}
          </Text>
        </SectionCard>
      ) : (
        <>
          {posts.map((post) => (
            <PostCard
              key={post.post_id}
              post={post}
              onOpenPost={onOpenPost}
              onOpenUser={onOpenUser}
              onDeleted={removePostFromStateAndCache}
            />
          ))}
          {hasMore && (
            <Pressable
              onPress={loadMore}
              disabled={loadingMore}
              style={[styles.loadMore, { borderColor: palette.border }]}>
              {loadingMore ? (
                <ActivityIndicator size="small" color={BrandColors.maroon} />
              ) : (
                <Text style={[socialStyles.smallButtonText, { color: palette.text }]}>
                  Load older posts
                </Text>
              )}
            </Pressable>
          )}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  segmentTrack: {
    flexDirection: 'row',
    borderRadius: 10,
    padding: 4,
    gap: 4,
  },
  segment: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: 7,
  },
  segmentText: {
    fontSize: 14,
  },
  loader: {
    marginTop: 24,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '800',
  },
  loadMore: {
    height: 42,
    borderRadius: 9,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
