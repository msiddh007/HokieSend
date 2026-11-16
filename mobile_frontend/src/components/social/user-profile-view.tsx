import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ClimbAnalyticsCard } from '@/components/social/climb-analytics-card';
import {
  Avatar,
  BackHeader,
  FollowButton,
  PrivateTag,
  SectionCard,
  socialStyles,
} from '@/components/social/social-ui';
import { BrandColors, Fonts } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api } from '@/services/api';
import type { UserProfile } from '@/types';

interface UserProfileViewProps {
  userId: string;
  onBack: () => void;
  onMessage: (userId: string) => Promise<void>;
  onFollowChange?: () => void;
}

/** Another climber's profile: follow / message actions, and their sends if visible. */
export function UserProfileView({
  userId,
  onBack,
  onMessage,
  onFollowChange,
}: UserProfileViewProps) {
  const palette = useTheme();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openingChat, setOpeningChat] = useState(false);

  const loadProfile = useCallback(async () => {
    try {
      setProfile(await api.users.profile(userId));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load this profile.');
    }
  }, [userId]);

  useEffect(() => {
    setProfile(null);
    loadProfile();
  }, [loadProfile]);

  const handleMessage = async () => {
    setOpeningChat(true);
    try {
      await onMessage(userId);
    } finally {
      setOpeningChat(false);
    }
  };

  return (
    <View style={styles.root}>
      <BackHeader onBack={onBack}>
        <Text style={[styles.headerName, { color: palette.text }]} numberOfLines={1}>
          {profile?.name ?? ''}
        </Text>
      </BackHeader>

      {!profile ? (
        <View style={styles.center}>
          {error ? (
            <Text style={socialStyles.errorText}>{error}</Text>
          ) : (
            <ActivityIndicator color={BrandColors.maroon} />
          )}
        </View>
      ) : (
        <ScrollView contentContainerStyle={socialStyles.scrollContent}>
          <SectionCard>
            <View style={styles.identityRow}>
              <Avatar userId={profile.user_id} name={profile.name} size={64} />
              <View style={styles.identityText}>
                <View style={styles.nameLine}>
                  <Text style={[styles.name, { color: palette.text }]}>{profile.name}</Text>
                  {profile.is_private && <PrivateTag />}
                </View>
                <View style={styles.badges}>
                  {profile.is_mutual ? (
                    <Text style={[styles.badge, styles.friendsBadge]}>FRIENDS</Text>
                  ) : profile.follows_you ? (
                    <Text
                      style={[
                        styles.badge,
                        { color: palette.textSecondary, backgroundColor: palette.backgroundElement },
                      ]}>
                      FOLLOWS YOU
                    </Text>
                  ) : null}
                </View>
              </View>
            </View>

            <View style={[styles.countsRow, { borderColor: palette.border }]}>
              <View style={styles.countItem}>
                <Text style={[styles.countValue, { color: palette.text }]}>
                  {profile.can_view ? (profile.sends?.length ?? 0) : '–'}
                </Text>
                <Text style={[styles.countLabel, { color: palette.textSecondary }]}>Sends</Text>
              </View>
              <View style={styles.countItem}>
                <Text style={[styles.countValue, { color: palette.text }]}>
                  {profile.follower_count}
                </Text>
                <Text style={[styles.countLabel, { color: palette.textSecondary }]}>Followers</Text>
              </View>
              <View style={styles.countItem}>
                <Text style={[styles.countValue, { color: palette.text }]}>
                  {profile.following_count}
                </Text>
                <Text style={[styles.countLabel, { color: palette.textSecondary }]}>Following</Text>
              </View>
            </View>

            {!profile.is_self && (
              <View style={styles.actions}>
                <View style={styles.actionFlex}>
                  <FollowButton
                    userId={profile.user_id}
                    status={profile.follow_status}
                    followsYou={profile.follows_you}
                    onChange={() => {
                      loadProfile();
                      onFollowChange?.();
                    }}
                  />
                </View>
                <Pressable
                  onPress={handleMessage}
                  disabled={openingChat}
                  style={({ pressed }) => [
                    styles.messageButton,
                    {
                      borderColor: palette.border,
                      backgroundColor: pressed ? palette.backgroundElement : palette.surface,
                    },
                  ]}>
                  <Text style={[styles.messageButtonText, { color: palette.text }]}>Message</Text>
                </Pressable>
              </View>
            )}
          </SectionCard>

          {profile.can_view ? (
            <>
              <ClimbAnalyticsCard sends={profile.sends} />
              <SectionCard eyebrow="LOGGED SENDS" title="Recent sends">
              {profile.sends && profile.sends.length > 0 ? (
                profile.sends.map((send) => (
                  <View key={send.send_id} style={[styles.sendRow, { borderColor: palette.border }]}>
                    <View style={[styles.holdDot, { backgroundColor: send.color }]} />
                    <View style={styles.sendText}>
                      <Text style={[styles.sendTitle, { color: palette.text }]}>
                        {send.color.charAt(0).toUpperCase() + send.color.slice(1)} ·{' '}
                        {send.difficulty}
                      </Text>
                      <Text style={[styles.sendMeta, { color: palette.textSecondary }]}>
                        {send.v_scale_rating !== null ? `Rated V${send.v_scale_rating}` : 'Unrated'}
                        {send.attempts !== null
                          ? ` · ${send.attempts} attempt${send.attempts === 1 ? '' : 's'}`
                          : ''}
                      </Text>
                    </View>
                    <Text style={[styles.sendDate, { color: palette.textSecondary }]}>
                      {new Date(send.climbed_date).toLocaleDateString(undefined, {
                        month: 'short',
                        day: 'numeric',
                      })}
                    </Text>
                  </View>
                ))
              ) : (
                <Text style={[socialStyles.mutedText, { color: palette.textSecondary }]}>
                  No sends logged yet.
                </Text>
              )}
              </SectionCard>
            </>
          ) : (
            <SectionCard>
              <View style={styles.lockedBlock}>
                <View style={[styles.lockIcon, { borderColor: palette.textSecondary }]} />
                <Text style={[styles.lockedTitle, { color: palette.text }]}>
                  This account is private
                </Text>
                <Text
                  style={[
                    socialStyles.mutedText,
                    { color: palette.textSecondary, textAlign: 'center' },
                  ]}>
                  {profile.follow_status === 'pending'
                    ? 'Your follow request is waiting for approval.'
                    : `Follow ${profile.name} to see their sends.`}
                </Text>
              </View>
            </SectionCard>
          )}
        </ScrollView>
      )}
    </View>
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
  headerName: {
    fontSize: 16,
    fontWeight: '700',
    flexShrink: 1,
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  identityText: {
    flex: 1,
    gap: 6,
  },
  nameLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  name: {
    fontSize: 22,
    fontWeight: '800',
  },
  badges: {
    flexDirection: 'row',
  },
  badge: {
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 5,
    overflow: 'hidden',
  },
  friendsBadge: {
    color: BrandColors.orange,
    backgroundColor: BrandColors.orangeMuted,
  },
  countsRow: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    paddingVertical: 12,
  },
  countItem: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  countValue: {
    fontSize: 18,
    fontWeight: '800',
  },
  countLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
  },
  actionFlex: {
    flex: 1,
  },
  messageButton: {
    flex: 1,
    height: 36,
    borderRadius: 8,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  messageButtonText: {
    fontSize: 13,
    fontWeight: '700',
  },
  sendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
    borderTopWidth: 1,
  },
  holdDot: {
    width: 14,
    height: 14,
    borderRadius: 4,
    transform: [{ rotate: '12deg' }],
  },
  sendText: {
    flex: 1,
    gap: 2,
  },
  sendTitle: {
    fontSize: 14,
    fontWeight: '700',
    textTransform: 'capitalize',
  },
  sendMeta: {
    fontSize: 12,
  },
  sendDate: {
    fontFamily: Fonts.mono,
    fontSize: 11,
  },
  lockedBlock: {
    alignItems: 'center',
    gap: 8,
    paddingVertical: 12,
  },
  lockIcon: {
    width: 26,
    height: 22,
    borderWidth: 2,
    borderRadius: 5,
    marginBottom: 4,
  },
  lockedTitle: {
    fontSize: 17,
    fontWeight: '800',
  },
});
