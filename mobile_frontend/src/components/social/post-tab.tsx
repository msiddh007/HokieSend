import React, { useState } from 'react';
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

import { ClimbChips } from '@/components/social/climb-chips';
import { SectionCard, socialStyles } from '@/components/social/social-ui';
import { BrandColors } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api } from '@/services/api';
import type { ClimbRoute, PostVisibility } from '@/types';

interface PostTabProps {
  routes: ClimbRoute[];
  /** Called after a post is created so the app can jump to the feed. */
  onPosted: () => void;
}

export function PostTab({ routes, onPosted }: PostTabProps) {
  const palette = useTheme();

  const [routeId, setRouteId] = useState<number | null>(null);
  const [caption, setCaption] = useState('');
  const [visibility, setVisibility] = useState<PostVisibility>('public');
  const [captionFocused, setCaptionFocused] = useState(false);
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (routeId === null) {
      setError('Pick the climb you want to post about.');
      return;
    }
    setPosting(true);
    setError(null);
    try {
      await api.posts.create({
        route_id: routeId,
        caption: caption.trim() || undefined,
        visibility,
      });
      setCaption('');
      setRouteId(null);
      onPosted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not post.');
    } finally {
      setPosting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        contentContainerStyle={socialStyles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        <SectionCard eyebrow="NEW POST" title="Share a climb">
          <Text style={[styles.label, { color: palette.textSecondary }]}>CLIMB</Text>
          {routes.length === 0 ? (
            <Text style={[socialStyles.mutedText, { color: palette.textSecondary }]}>
              No active climbs to post about yet.
            </Text>
          ) : (
            <ClimbChips routes={routes} selected={routeId} onSelect={setRouteId} />
          )}

          <Text style={[styles.label, { color: palette.textSecondary }]}>CAPTION (OPTIONAL)</Text>
          <TextInput
            value={caption}
            onChangeText={setCaption}
            onFocus={() => setCaptionFocused(true)}
            onBlur={() => setCaptionFocused(false)}
            placeholder="How did it go? Any beta?"
            placeholderTextColor={palette.textSecondary}
            multiline
            maxLength={1000}
            style={[
              socialStyles.input,
              styles.captionInput,
              {
                color: palette.text,
                backgroundColor: palette.inputBg,
                borderColor: captionFocused ? BrandColors.orange : palette.border,
              },
            ]}
          />

          <Text style={[styles.label, { color: palette.textSecondary }]}>WHO CAN SEE IT</Text>
          <View style={[styles.segmentTrack, { backgroundColor: palette.backgroundElement }]}>
            {(['public', 'friends'] as PostVisibility[]).map((key) => {
              const active = visibility === key;
              return (
                <Pressable
                  key={key}
                  onPress={() => setVisibility(key)}
                  style={[styles.segment, active && { backgroundColor: palette.surface }]}>
                  <Text
                    style={[
                      styles.segmentText,
                      {
                        color: active ? palette.text : palette.textSecondary,
                        fontWeight: active ? '700' : '500',
                      },
                    ]}>
                    {key === 'public' ? 'Public' : 'Friends only'}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={[socialStyles.mutedText, { color: palette.textSecondary }]}>
            {visibility === 'public'
              ? 'Shows on the general feed for this climb. If your account is private, only your approved followers see it.'
              : 'Only friends see it: people you follow who also follow you back.'}
          </Text>

          {error && <Text style={socialStyles.errorText}>{error}</Text>}

          <Pressable
            onPress={submit}
            disabled={posting || routes.length === 0}
            style={({ pressed }) => [
              styles.postButton,
              {
                backgroundColor: pressed ? BrandColors.maroonDark : BrandColors.maroon,
                opacity: posting || routes.length === 0 ? 0.6 : 1,
              },
            ]}>
            {posting ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text style={styles.postButtonText}>Post</Text>
            )}
          </Pressable>
          <Text style={[styles.hint, { color: palette.textSecondary }]}>
            Video uploads are coming soon.
          </Text>
        </SectionCard>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  label: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.9,
  },
  captionInput: {
    height: undefined,
    minHeight: 90,
    paddingTop: 12,
    textAlignVertical: 'top',
  },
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
  postButton: {
    height: 46,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  postButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  hint: {
    fontSize: 12,
    textAlign: 'center',
  },
});
