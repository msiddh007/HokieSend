import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import { ClimbAnalyticsCard } from '@/components/social/climb-analytics-card';
import {
  Avatar,
  FollowButton,
  SectionCard,
  UserRow,
  socialStyles,
} from '@/components/social/social-ui';
import { useUserSearch } from '@/components/social/use-user-search';
import { BrandColors, Fonts } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api } from '@/services/api';
import type { User, UserProfile, UserSummary } from '@/types';

interface ProfileTabProps {
  user: User;
  refreshKey?: number;
  onLogout: () => Promise<void>;
  onOpenUser: (userId: string) => void;
}

export function ProfileTab({ user, refreshKey = 0, onLogout, onOpenUser }: ProfileTabProps) {
  const palette = useTheme();

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [requests, setRequests] = useState<UserSummary[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savingPrivacy, setSavingPrivacy] = useState(false);
  const [privacyNote, setPrivacyNote] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const { results, setResults, searching, error: searchError } = useUserSearch(query);

  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const searchSectionYRef = useRef<number>(0);

  const scrollToSearchSection = useCallback(() => {
    setTimeout(() => {
      scrollRef.current?.scrollTo({
        y: Math.max(0, searchSectionYRef.current - 12),
        animated: true,
      });
    }, 100);
  }, []);

  useEffect(() => {
    if (searchFocused && (results.length > 0 || searching || query.trim() !== '')) {
      scrollToSearchSection();
    }
  }, [searchFocused, results.length, searching, query, scrollToSearchSection]);

  const loadProfile = useCallback(async () => {
    try {
      const [profileRes, requestsRes] = await Promise.all([
        api.users.profile(user.user_id),
        api.follows.requests(),
      ]);
      setProfile(profileRes);
      setRequests(requestsRes.requests);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not load your profile.');
    } finally {
      setRefreshing(false);
    }
  }, [user.user_id]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile, refreshKey]);

  const togglePrivacy = async (isPrivate: boolean) => {
    if (!profile) return;
    setSavingPrivacy(true);
    setPrivacyNote(null);
    try {
      const res = await api.users.setPrivacy(isPrivate);
      setPrivacyNote(res.message);
      // going public approves pending requests, so refresh counts and the request list
      await loadProfile();
    } catch (err) {
      setPrivacyNote(err instanceof Error ? err.message : 'Could not update privacy.');
    } finally {
      setSavingPrivacy(false);
    }
  };

  const respondToRequest = async (followerId: string, accept: boolean) => {
    setRequests((prev) => prev.filter((r) => r.user_id !== followerId));
    try {
      if (accept) {
        await api.follows.accept(followerId);
      } else {
        await api.follows.decline(followerId);
      }
    } catch {
      // the reload below restores the request if it failed
    } finally {
      loadProfile();
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[
          socialStyles.scrollContent,
          searchFocused && styles.scrollContentKeyboardOpen,
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadProfile();
            }}
            tintColor={BrandColors.maroon}
          />
        }>
      {/* Identity + counts + privacy */}
      <SectionCard>
        <View style={styles.badgeRow}>
          <View style={styles.signedInPill}>
            <View style={styles.signedInDot} />
            <Text style={styles.signedInPillText}>SIGNED IN</Text>
          </View>
          <Text style={styles.roleText}>{user.role.toUpperCase()}</Text>
        </View>

        <View style={styles.identityRow}>
          <Avatar userId={user.user_id} name={user.name} size={56} />
          <View style={styles.identityText}>
            <Text style={[styles.name, { color: palette.text }]}>{user.name}</Text>
            <Text style={[styles.email, { color: palette.textSecondary }]}>{user.email}</Text>
          </View>
        </View>

        <View style={[styles.countsRow, { borderColor: palette.border }]}>
          <View style={styles.countItem}>
            <Text style={[styles.countValue, { color: palette.text }]}>
              {profile?.sends?.length ?? '–'}
            </Text>
            <Text style={[styles.countLabel, { color: palette.textSecondary }]}>Sends</Text>
          </View>
          <View style={styles.countItem}>
            <Text style={[styles.countValue, { color: palette.text }]}>
              {profile?.follower_count ?? '–'}
            </Text>
            <Text style={[styles.countLabel, { color: palette.textSecondary }]}>Followers</Text>
          </View>
          <View style={styles.countItem}>
            <Text style={[styles.countValue, { color: palette.text }]}>
              {profile?.following_count ?? '–'}
            </Text>
            <Text style={[styles.countLabel, { color: palette.textSecondary }]}>Following</Text>
          </View>
        </View>

        <View style={styles.privacyRow}>
          <View style={styles.privacyText}>
            <Text style={[styles.privacyTitle, { color: palette.text }]}>Private account</Text>
            <Text style={[socialStyles.mutedText, { color: palette.textSecondary }]}>
              {profile?.is_private
                ? 'Only followers you approve can see your sends. Messages from others go to Requests.'
                : 'Anyone can follow you and see your sends.'}
            </Text>
          </View>
          {savingPrivacy ? (
            <ActivityIndicator color={BrandColors.maroon} />
          ) : (
            <Switch
              value={profile?.is_private ?? false}
              onValueChange={togglePrivacy}
              disabled={!profile}
              trackColor={{ true: BrandColors.maroon, false: palette.backgroundSelected }}
              thumbColor="#FFFFFF"
            />
          )}
        </View>
        {privacyNote && (
          <Text style={[socialStyles.mutedText, { color: palette.textSecondary }]}>
            {privacyNote}
          </Text>
        )}
        {loadError && <Text style={socialStyles.errorText}>{loadError}</Text>}
      </SectionCard>

      {/* Climb Activity, Difficulty Breakdown & Progression Analytics */}
      <ClimbAnalyticsCard sends={profile?.sends} />

      {/* Pending follow requests (private accounts) */}
      {requests.length > 0 && (
        <SectionCard eyebrow="FOLLOW REQUESTS" title={`${requests.length} waiting`}>
          {requests.map((req) => (
            <UserRow
              key={req.user_id}
              user={req}
              onPress={() => onOpenUser(req.user_id)}
              subtitle="wants to follow you"
              right={
                <View style={socialStyles.rowActions}>
                  <Pressable
                    onPress={() => respondToRequest(req.user_id, true)}
                    style={[
                      socialStyles.smallButton,
                      { backgroundColor: BrandColors.maroon, borderColor: BrandColors.maroon },
                    ]}>
                    <Text style={[socialStyles.smallButtonText, { color: '#FFFFFF' }]}>
                      Accept
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => respondToRequest(req.user_id, false)}
                    style={[socialStyles.smallButton, { borderColor: palette.border }]}>
                    <Text style={[socialStyles.smallButtonText, { color: palette.text }]}>
                      Decline
                    </Text>
                  </Pressable>
                </View>
              }
            />
          ))}
        </SectionCard>
      )}

      {/* Find climbers */}
      <View
        onLayout={(e) => {
          searchSectionYRef.current = e.nativeEvent.layout.y;
        }}>
        <SectionCard eyebrow="COMMUNITY" title="Find climbers">
          <TextInput
            value={query}
            onChangeText={setQuery}
            onFocus={() => {
              setSearchFocused(true);
              scrollToSearchSection();
            }}
            onBlur={() => setSearchFocused(false)}
            placeholder="Search by name or email"
            placeholderTextColor={palette.textSecondary}
            autoCapitalize="none"
            autoCorrect={false}
            style={[
              socialStyles.input,
              {
                color: palette.text,
                backgroundColor: palette.inputBg,
                borderColor: searchFocused ? BrandColors.orange : palette.border,
              },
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
              onPress={() => onOpenUser(result.user_id)}
              right={
                <FollowButton
                  compact
                  userId={result.user_id}
                  status={result.follow_status ?? 'none'}
                  onChange={(next) => {
                    setResults((prev) =>
                      prev.map((u) =>
                        u.user_id === result.user_id ? { ...u, follow_status: next } : u
                      )
                    );
                    loadProfile();
                  }}
                />
              }
            />
          ))}
        </SectionCard>
      </View>

      <Pressable
        onPress={onLogout}
        style={({ pressed }) => [
          styles.signOutButton,
          {
            borderColor: palette.border,
            backgroundColor: pressed ? palette.backgroundElement : 'transparent',
          },
        ]}>
        <Text style={[styles.signOutButtonText, { color: palette.text }]}>Sign Out</Text>
      </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  scrollContentKeyboardOpen: {
    paddingBottom: 260,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  signedInPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: BrandColors.maroonMuted,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  signedInDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: BrandColors.maroon,
  },
  signedInPillText: {
    fontFamily: Fonts.mono,
    fontSize: 11,
    fontWeight: '700',
    color: BrandColors.maroon,
    letterSpacing: 0.8,
  },
  roleText: {
    fontFamily: Fonts.mono,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
    color: BrandColors.orange,
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  identityText: {
    flex: 1,
    gap: 2,
  },
  name: {
    fontSize: 22,
    fontWeight: '800',
  },
  email: {
    fontSize: 14,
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
  privacyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  privacyText: {
    flex: 1,
    gap: 2,
  },
  privacyTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  signOutButton: {
    height: 46,
    borderRadius: 9,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  signOutButtonText: {
    fontSize: 14,
    fontWeight: '700',
  },
});
