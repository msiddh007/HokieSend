import { useEvent } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

// Climbing clips are usually filmed upright, so leave room for portrait without letterboxing landscape too badly
const VIDEO_ASPECT_RATIO = 4 / 5;

/** Plays one video with the platform's own controls. */
export function VideoPlayerBox({ uri, autoPlay = false }: { uri: string; autoPlay?: boolean }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = false;
    if (autoPlay) p.play();
  });
  const { status } = useEvent(player, 'statusChange', { status: player.status });

  return (
    <View style={styles.frame}>
      <VideoView
        player={player}
        style={StyleSheet.absoluteFill}
        contentFit="contain"
        nativeControls
        playsInline
        fullscreenOptions={{ enable: true }}
      />
      {status === 'error' && (
        <View style={[StyleSheet.absoluteFill, styles.overlay]} pointerEvents="none">
          <Text style={styles.overlayText}>This video couldn&apos;t load. Refresh the feed and try again.</Text>
        </View>
      )}
    </View>
  );
}

/**
 * A post's video. Nothing is downloaded until it's tapped, so a feed of videos stays light.
 */
export function PostVideo({ uri }: { uri: string }) {
  const [started, setStarted] = useState(false);

  if (started) {
    return <VideoPlayerBox uri={uri} autoPlay />;
  }

  return (
    <Pressable
      onPress={() => setStarted(true)}
      accessibilityRole="button"
      accessibilityLabel="Play video"
      style={({ pressed }) => [styles.frame, styles.overlay, pressed && { opacity: 0.85 }]}>
      <View style={styles.playButton}>
        <View style={styles.playTriangle} />
      </View>
      <Text style={styles.overlayText}>Play video</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  frame: {
    width: '100%',
    aspectRatio: VIDEO_ASPECT_RATIO,
    maxHeight: 520,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#000000',
  },
  overlay: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    padding: 16,
  },
  overlayText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  playButton: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  playTriangle: {
    marginLeft: 4,
    width: 0,
    height: 0,
    borderTopWidth: 11,
    borderBottomWidth: 11,
    borderLeftWidth: 18,
    borderTopColor: 'transparent',
    borderBottomColor: 'transparent',
    borderLeftColor: '#FFFFFF',
  },
});
