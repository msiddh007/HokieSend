import * as ImagePicker from 'expo-image-picker';
import React, { useEffect, useState } from 'react';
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
import { VideoPlayerBox } from '@/components/social/post-video';
import { SectionCard, socialStyles } from '@/components/social/social-ui';
import { BrandColors } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api } from '@/services/api';
import {
  MAX_VIDEO_SECONDS,
  readVideoFile,
  uploadVideo,
  videoContentType,
  videoDurationSeconds,
  videoProblem,
} from '@/services/video-upload';
import type { ClimbRoute, PostVisibility, VideoContentType } from '@/types';

interface PickedVideo {
  asset: ImagePicker.ImagePickerAsset;
  contentType: VideoContentType;
  durationSeconds: number | null;
  /** What the preview player loads. On web it's an object URL we have to release. */
  previewUri: string;
}

function formatDuration(seconds: number): string {
  const total = Math.round(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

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
  const [video, setVideo] = useState<PickedVideo | null>(null);
  const [picking, setPicking] = useState(false);
  // 0-1 while the video uploads, null otherwise
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);

  // release the web preview's object URL when the video is swapped out or the tab closes
  useEffect(() => {
    const uri = video?.previewUri;
    return () => {
      if (uri?.startsWith('blob:') && uri !== video?.asset.uri) URL.revokeObjectURL(uri);
    };
  }, [video]);

  const pickVideo = async () => {
    setError(null);
    setPicking(true);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['videos'],
        // iOS shows a trimmer capped at videoMaxDuration; Android and web ignore both
        allowsEditing: Platform.OS === 'ios',
        videoMaxDuration: MAX_VIDEO_SECONDS,
      });
      if (result.canceled || !result.assets?.length) return;

      const asset = result.assets[0];
      const contentType = videoContentType(asset);
      const sizeBytes = asset.fileSize ?? asset.file?.size ?? null;
      const durationSeconds = await videoDurationSeconds(asset);
      const problem = videoProblem(contentType, sizeBytes, durationSeconds);
      if (problem || contentType === null) {
        setError(problem ?? 'Videos must be MP4 or MOV files.');
        return;
      }

      const previewUri =
        Platform.OS === 'web' && asset.file ? URL.createObjectURL(asset.file) : asset.uri;
      setVideo({ asset, contentType, durationSeconds, previewUri });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't open your videos.");
    } finally {
      setPicking(false);
    }
  };

  // Uploads the picked video straight to storage and returns the key to attach to the post
  const uploadPickedVideo = async (picked: PickedVideo): Promise<string> => {
    const file = await readVideoFile(picked.asset);
    if (file.size === 0) {
      throw new Error("Couldn't read that video file. Try picking it again.");
    }
    const problem = videoProblem(picked.contentType, file.size, picked.durationSeconds);
    if (problem) throw new Error(problem);

    const ticket = await api.posts.videoUploadUrl({
      content_type: picked.contentType,
      size_bytes: file.size,
      // the server reads the real length from the file; this is only its early sanity check
      duration_seconds: picked.durationSeconds ?? 1,
    });
    setUploadProgress(0);
    await uploadVideo(ticket.upload_url, file, picked.contentType, setUploadProgress);
    return ticket.video_key;
  };

  const submit = async () => {
    if (routeId === null) {
      setError('Pick the climb you want to post about.');
      return;
    }
    setPosting(true);
    setError(null);
    try {
      const videoKey = video ? await uploadPickedVideo(video) : undefined;
      setUploadProgress(null);
      await api.posts.create({
        route_id: routeId,
        caption: caption.trim() || undefined,
        visibility,
        video_key: videoKey,
      });
      setCaption('');
      setRouteId(null);
      setVideo(null);
      onPosted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not post.');
    } finally {
      setPosting(false);
      setUploadProgress(null);
    }
  };

  const busy = posting || picking;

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

          <Text style={[styles.label, { color: palette.textSecondary }]}>VIDEO (OPTIONAL)</Text>
          {video ? (
            <View style={styles.videoBlock}>
              {/* keyed so picking a different video gets a fresh player */}
              <VideoPlayerBox key={video.previewUri} uri={video.previewUri} />
              <View style={styles.videoMetaRow}>
                <Text style={[socialStyles.mutedText, styles.videoMeta, { color: palette.textSecondary }]}>
                  {video.durationSeconds !== null ? formatDuration(video.durationSeconds) : 'Video'}
                  {' · '}
                  {video.contentType === 'video/quicktime' ? 'MOV' : 'MP4'}
                </Text>
                <Pressable onPress={pickVideo} disabled={busy} hitSlop={8}>
                  <Text style={[styles.videoAction, { color: BrandColors.maroon }]}>Change</Text>
                </Pressable>
                <Pressable onPress={() => setVideo(null)} disabled={busy} hitSlop={8}>
                  <Text style={[styles.videoAction, { color: palette.textSecondary }]}>Remove</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <Pressable
              onPress={pickVideo}
              disabled={busy}
              style={({ pressed }) => [
                styles.pickButton,
                {
                  borderColor: palette.border,
                  backgroundColor: pressed ? palette.backgroundElement : palette.inputBg,
                  opacity: busy ? 0.6 : 1,
                },
              ]}>
              {picking ? (
                <ActivityIndicator size="small" color={BrandColors.maroon} />
              ) : (
                <Text style={[styles.pickButtonText, { color: palette.text }]}>Add a video</Text>
              )}
            </Pressable>
          )}
          <Text style={[socialStyles.mutedText, { color: palette.textSecondary }]}>
            MP4 or MOV, up to {MAX_VIDEO_SECONDS} seconds and 100 MB.
          </Text>

          {error && <Text style={socialStyles.errorText}>{error}</Text>}

          <Pressable
            onPress={submit}
            disabled={busy || routes.length === 0}
            style={({ pressed }) => [
              styles.postButton,
              {
                backgroundColor: pressed ? BrandColors.maroonDark : BrandColors.maroon,
                opacity: busy || routes.length === 0 ? 0.6 : 1,
              },
            ]}>
            {posting ? (
              <View style={styles.postingRow}>
                <ActivityIndicator size="small" color="#FFFFFF" />
                {uploadProgress !== null && (
                  <Text style={styles.postButtonText}>
                    Uploading video… {Math.round(uploadProgress * 100)}%
                  </Text>
                )}
              </View>
            ) : (
              <Text style={styles.postButtonText}>Post</Text>
            )}
          </Pressable>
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
  postingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  pickButton: {
    height: 46,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickButtonText: {
    fontSize: 15,
    fontWeight: '600',
  },
  videoBlock: {
    gap: 8,
  },
  videoMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  videoMeta: {
    flex: 1,
  },
  videoAction: {
    fontSize: 13,
    fontWeight: '700',
  },
});
