import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { BrandColors, Fonts } from '@/constants/theme';
import { useResponsive } from '@/hooks/use-responsive';
import { useTheme } from '@/hooks/use-theme';
import { api } from '@/services/api';
import type { FollowStatus, UserSummary } from '@/types';

const AVATAR_COLORS = [BrandColors.maroon, BrandColors.orange, '#1E6BB8', '#23864C', '#6741D9'];

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

/** Short relative timestamp for message lists: "now", "5m", "3h", "2d", or a date. */
export function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/** Initials in a colored circle; the color is stable per user id. */
export function Avatar({ userId, name, size = 40 }: { userId: string; name: string; size?: number }) {
  let hash = 0;
  for (let i = 0; i < userId.length; i++) hash = (hash * 31 + userId.charCodeAt(i)) >>> 0;
  const color = AVATAR_COLORS[hash % AVATAR_COLORS.length];

  return (
    <View
      style={[
        styles.avatar,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: color },
      ]}>
      <Text style={[styles.avatarText, { fontSize: size * 0.38 }]}>{initials(name)}</Text>
    </View>
  );
}

/** Small "PRIVATE" tag shown next to private account names. */
export function PrivateTag() {
  const palette = useTheme();
  return (
    <View style={[styles.tag, { borderColor: palette.border }]}>
      <Text style={[styles.tagText, { color: palette.textSecondary }]}>PRIVATE</Text>
    </View>
  );
}

interface FollowButtonProps {
  userId: string;
  status: FollowStatus;
  followsYou?: boolean;
  onChange: (status: FollowStatus) => void;
  compact?: boolean;
}

/** Follow / Requested / Following toggle. Tapping Requested or Following undoes it. */
export function FollowButton({ userId, status, followsYou, onChange, compact }: FollowButtonProps) {
  const palette = useTheme();
  const [busy, setBusy] = useState(false);
  const isFilled = status === 'none';

  const label =
    status === 'following'
      ? 'Following'
      : status === 'pending'
        ? 'Requested'
        : followsYou
          ? 'Follow Back'
          : 'Follow';

  const handlePress = async () => {
    setBusy(true);
    try {
      const res =
        status === 'none' ? await api.follows.follow(userId) : await api.follows.unfollow(userId);
      onChange(res.follow_status);
    } catch {
      // leave the button as-is; the next refresh will show the real state
    } finally {
      setBusy(false);
    }
  };

  return (
    <Pressable
      onPress={handlePress}
      disabled={busy}
      style={({ pressed }) => [
        styles.followButton,
        compact && styles.followButtonCompact,
        isFilled
          ? { backgroundColor: pressed ? BrandColors.maroonDark : BrandColors.maroon, borderColor: BrandColors.maroon }
          : { backgroundColor: pressed ? palette.backgroundElement : palette.surface, borderColor: palette.border },
      ]}>
      {busy ? (
        <ActivityIndicator size="small" color={isFilled ? '#FFFFFF' : BrandColors.maroon} />
      ) : (
        <Text style={[styles.followButtonText, { color: isFilled ? '#FFFFFF' : palette.text }]}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

interface UserRowProps {
  user: UserSummary;
  onPress?: () => void;
  subtitle?: string;
  right?: React.ReactNode;
}

/** Avatar + name row used in search results, request lists, etc. */
export function UserRow({ user, onPress, subtitle, right }: UserRowProps) {
  const palette = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => [
        styles.userRow,
        pressed && onPress && { backgroundColor: palette.backgroundElement },
      ]}>
      <Avatar userId={user.user_id} name={user.name} />
      <View style={styles.userRowText}>
        <View style={styles.userRowNameLine}>
          <Text style={[styles.userRowName, { color: palette.text }]} numberOfLines={1}>
            {user.name}
          </Text>
          {user.is_private && <PrivateTag />}
        </View>
        {subtitle ? (
          <Text style={[styles.userRowSubtitle, { color: palette.textSecondary }]} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right}
    </Pressable>
  );
}

/** Rounded bordered card matching the dashboard's cards. */
export function SectionCard({
  eyebrow,
  title,
  children,
}: {
  eyebrow?: string;
  title?: string;
  children: React.ReactNode;
}) {
  const palette = useTheme();
  const { cardPadding } = useResponsive();
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: palette.surface, borderColor: palette.border, padding: cardPadding },
      ]}>
      {eyebrow ? <Text style={styles.cardEyebrow}>{eyebrow}</Text> : null}
      {title ? <Text style={[styles.cardTitle, { color: palette.text }]}>{title}</Text> : null}
      {children}
    </View>
  );
}

/** "‹ Back" header row used by overlay screens (other profiles, chat threads). */
export function BackHeader({
  onBack,
  children,
}: {
  onBack: () => void;
  children?: React.ReactNode;
}) {
  const palette = useTheme();
  const { horizontalPadding } = useResponsive();
  return (
    <View style={[styles.backHeaderOuter, { borderBottomColor: palette.border }]}>
      <View style={[styles.backHeader, { paddingHorizontal: horizontalPadding }]}>
        <Pressable onPress={onBack} hitSlop={10} style={styles.backButton}>
          <Text style={[styles.backButtonText, { color: BrandColors.maroon }]}>‹ Back</Text>
        </Pressable>
        <View style={styles.backHeaderContent}>{children}</View>
      </View>
    </View>
  );
}

export const socialStyles = StyleSheet.create({
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 28,
    gap: 16,
    maxWidth: 540,
    width: '100%',
    alignSelf: 'center',
  },
  mutedText: {
    fontSize: 14,
    lineHeight: 20,
  },
  errorText: {
    color: BrandColors.error,
    fontSize: 13,
    fontWeight: '600',
  },
  input: {
    height: 44,
    borderWidth: 1.5,
    borderRadius: 9,
    paddingHorizontal: 14,
    fontSize: 16,
    fontWeight: '500',
  },
  smallButton: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallButtonText: {
    fontSize: 13,
    fontWeight: '700',
  },
  rowActions: {
    flexDirection: 'row',
    gap: 8,
  },
});

const styles = StyleSheet.create({
  avatar: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  tag: {
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  tagText: {
    fontFamily: Fonts.mono,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  followButton: {
    minWidth: 104,
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 8,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  followButtonCompact: {
    minWidth: 92,
    height: 32,
  },
  followButtonText: {
    fontSize: 13,
    fontWeight: '700',
  },
  userRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderRadius: 8,
  },
  userRowText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  userRowNameLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  userRowName: {
    fontSize: 15,
    fontWeight: '700',
    flexShrink: 1,
  },
  userRowSubtitle: {
    fontSize: 13,
  },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 18,
    gap: 12,
  },
  cardEyebrow: {
    fontFamily: Fonts.mono,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
    color: BrandColors.orange,
  },
  cardTitle: {
    fontSize: 20,
    fontWeight: '800',
  },
  backHeaderOuter: {
    borderBottomWidth: 1,
    width: '100%',
  },
  backHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    maxWidth: 540,
    width: '100%',
    alignSelf: 'center',
  },
  backButton: {
    paddingVertical: 4,
    flexShrink: 0,
  },
  backButtonText: {
    fontSize: 15,
    fontWeight: '700',
  },
  backHeaderContent: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
});
