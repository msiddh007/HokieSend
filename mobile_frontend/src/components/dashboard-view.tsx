import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  BoulderingWall3D,
  getWallSurfacePoint,
  type WallPlacementPoint,
} from '@/components/bouldering-wall-3d';
import { ChatThread } from '@/components/social/chat-thread';
import { FeedTab } from '@/components/social/feed-tab';
import { MessagesTab, type MessageBox } from '@/components/social/messages-tab';
import { PostDetailView } from '@/components/social/post-detail-view';
import { PostTab } from '@/components/social/post-tab';
import { ProfileTab } from '@/components/social/profile-tab';
import { BackHeader } from '@/components/social/social-ui';
import { UserProfileView } from '@/components/social/user-profile-view';
import { resolveHoldColor } from '@/constants/holds';
import { BrandColors, Colors, Fonts } from '@/constants/theme';
import { api } from '@/services/api';
import type {
  ClimbDifficulty,
  ClimbRoute,
  ConversationSummary,
  Post,
  User,
} from '@/types';

type DashboardTab = 'wall' | 'feed' | 'post' | 'ai_coach' | 'profile';

// Full-screen views layered over the tabs. Stacked so "Back" returns to the previous one.
type Overlay =
  | { type: 'user'; userId: string }
  | { type: 'chat'; conversationId: number }
  | { type: 'post'; postId: number }
  | { type: 'messages' };

const UNREAD_POLL_MS = 15000;
const MESSAGES_OPEN_POLL_MS = 10000;
type DifficultyFilter = 'all' | ClimbDifficulty;

const DIFFICULTY_FILTERS: { key: DifficultyFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'beginner', label: 'Beginner' },
  { key: 'intermediate', label: 'Intermediate' },
  { key: 'advanced', label: 'Advanced' },
  { key: 'expert', label: 'Expert' },
];

const CLIMB_DIFFICULTIES: ClimbDifficulty[] = [
  'beginner',
  'intermediate',
  'advanced',
  'expert',
];

const HOLD_COLOR_OPTIONS = [
  'green',
  'orange',
  'blue',
  'yellow',
  'red',
  'purple',
  'pink',
  'black',
] as const;

function capitalize(str: string): string {
  if (!str) return '';
  return str.charAt(0).toUpperCase() + str.slice(1).toLowerCase();
}

function difficultyToVGrade(difficulty: string): string {
  switch (difficulty.trim().toLowerCase()) {
    case 'beginner':
      return 'V0–V1';
    case 'intermediate':
      return 'V2–V3';
    case 'advanced':
      return 'V4–V5';
    case 'expert':
      return 'V6+';
    default:
      return capitalize(difficulty);
  }
}

interface DashboardViewProps {
  user: User;
  onLogout: () => Promise<void>;
}

export function DashboardView({ user, onLogout }: DashboardViewProps) {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';
  const palette = Colors[isDark ? 'dark' : 'light'];

  const isAdmin = user.role.trim().toLowerCase() === 'admin';

  const [activeTab, setActiveTab] = useState<DashboardTab>('wall');
  const [visitedTabs, setVisitedTabs] = useState<Record<DashboardTab, boolean>>({
    wall: true,
    feed: false,
    post: false,
    ai_coach: false,
    profile: false,
  });

  const switchTab = useCallback((tab: DashboardTab) => {
    setActiveTab(tab);
    setVisitedTabs((prev) => (prev[tab] ? prev : { ...prev, [tab]: true }));
  }, []);

  const [routes, setRoutes] = useState<ClimbRoute[]>([]);
  const [loadingRoutes, setLoadingRoutes] = useState<boolean>(true);
  const [routesError, setRoutesError] = useState<string | null>(null);
  const [selectedDifficulty, setSelectedDifficulty] = useState<DifficultyFilter>('all');
  const [selectedRouteId, setSelectedRouteId] = useState<number | null>(null);

  // Social: overlay stack (other profiles, chats) and cached messages / badge state
  const [overlays, setOverlays] = useState<Overlay[]>([]);
  const [unreadMessages, setUnreadMessages] = useState<number>(0);
  const [messageBox, setMessageBox] = useState<MessageBox>('inbox');
  const [inboxConversations, setInboxConversations] = useState<ConversationSummary[] | null>(null);
  const [requestsConversations, setRequestsConversations] = useState<ConversationSummary[] | null>(
    null
  );
  const [messageRequestCount, setMessageRequestCount] = useState<number>(0);
  const [feedRefreshKey, setFeedRefreshKey] = useState<number>(0);
  const [profileRefreshKey, setProfileRefreshKey] = useState<number>(0);
  const [updatedFeedPost, setUpdatedFeedPost] = useState<Post | null>(null);
  const [deletedFeedPostId, setDeletedFeedPostId] = useState<number | null>(null);
  const currentOverlay = overlays.length > 0 ? overlays[overlays.length - 1] : null;

  const pushOverlay = useCallback((overlay: Overlay) => {
    setOverlays((prev) => [...prev, overlay]);
  }, []);
  const popOverlay = useCallback(() => {
    setOverlays((prev) => prev.slice(0, -1));
  }, []);

  const refreshMessagesBox = useCallback(async (box: MessageBox = 'inbox') => {
    const res = await api.messages.list(box);
    setUnreadMessages(res.unread_total);
    setMessageRequestCount(res.request_count);
    if (box === 'inbox') {
      setInboxConversations(res.conversations);
    } else {
      setRequestsConversations(res.conversations);
    }
  }, []);

  const openDirectMessage = useCallback(
    async (userId: string) => {
      const res = await api.messages.open(userId);
      pushOverlay({ type: 'chat', conversationId: res.conversation.conversation_id });
    },
    [pushOverlay]
  );

  // Single unified polling loop for messages & unread badge (no duplicate timers)
  const isMessagesOverlayOpen = currentOverlay?.type === 'messages';
  const isChatOverlayOpen = currentOverlay?.type === 'chat';
  useEffect(() => {
    if (isChatOverlayOpen) return;
    let cancelled = false;
    const targetBox: MessageBox = isMessagesOverlayOpen ? messageBox : 'inbox';
    const pollMs = isMessagesOverlayOpen ? MESSAGES_OPEN_POLL_MS : UNREAD_POLL_MS;

    const poll = async () => {
      try {
        const res = await api.messages.list(targetBox);
        if (cancelled) return;
        setUnreadMessages(res.unread_total);
        setMessageRequestCount(res.request_count);
        if (targetBox === 'inbox') {
          setInboxConversations(res.conversations);
        } else {
          setRequestsConversations(res.conversations);
        }
      } catch {
        // background poll is best-effort
      }
    };

    // Only fire immediately if we haven't cached this box yet; otherwise wait for interval
    const hasCachedBox =
      targetBox === 'inbox' ? inboxConversations !== null : requestsConversations !== null;
    if (!hasCachedBox) {
      poll();
    }
    const timer = setInterval(poll, pollMs);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [
    isMessagesOverlayOpen,
    isChatOverlayOpen,
    messageBox,
    inboxConversations,
    requestsConversations,
  ]);

  // Admin 3D click-to-insert state
  const [adminPlacementMode, setAdminPlacementMode] = useState<boolean>(false);
  const [pendingPlacement, setPendingPlacement] = useState<WallPlacementPoint | null>(null);
  const [newClimbColor, setNewClimbColor] = useState<string>('green');
  const [newClimbDifficulty, setNewClimbDifficulty] = useState<ClimbDifficulty>('beginner');
  const [creatingClimb, setCreatingClimb] = useState<boolean>(false);
  const [adminFeedback, setAdminFeedback] = useState<string | null>(null);

  // Quick Log Send state for selected climb
  const [showLogSendBox, setShowLogSendBox] = useState<boolean>(false);
  const [sendAttempts, setSendAttempts] = useState<number>(1);
  const [sendVRating, setSendVRating] = useState<number>(2);
  const [loggingSend, setLoggingSend] = useState<boolean>(false);
  const [sendFeedback, setSendFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const fetchActiveClimbs = useCallback(async () => {
    setLoadingRoutes(true);
    setRoutesError(null);
    try {
      const response = await api.routes.getActive();
      const activeList = Array.isArray(response.routes) ? response.routes : [];
      setRoutes(activeList);
      if (activeList.length > 0) {
        setSelectedRouteId((prev) =>
          prev && activeList.some((r) => r.route_id === prev) ? prev : activeList[0].route_id
        );
      } else {
        setSelectedRouteId(null);
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Unable to load active climbs from server.';
      setRoutesError(message);
    } finally {
      setLoadingRoutes(false);
    }
  }, []);

  useEffect(() => {
    fetchActiveClimbs();
  }, [fetchActiveClimbs]);

  const filteredRoutes = useMemo(() => {
    if (selectedDifficulty === 'all') {
      return routes;
    }
    return routes.filter(
      (route) => route.difficulty.trim().toLowerCase() === selectedDifficulty
    );
  }, [routes, selectedDifficulty]);

  useEffect(() => {
    if (filteredRoutes.length === 0) {
      setSelectedRouteId(null);
      return;
    }
    if (!selectedRouteId || !filteredRoutes.some((r) => r.route_id === selectedRouteId)) {
      setSelectedRouteId(filteredRoutes[0].route_id);
    }
  }, [filteredRoutes, selectedRouteId]);

  const selectedRoute = useMemo(
    () => filteredRoutes.find((r) => r.route_id === selectedRouteId) ?? null,
    [filteredRoutes, selectedRouteId]
  );

  const handleSelectClimb = (routeId: number) => {
    setSelectedRouteId(routeId);
    setSendFeedback(null);
  };

  const handleWallTapForAdmin = (point: WallPlacementPoint) => {
    setPendingPlacement(point);
    setAdminFeedback(null);
  };

  const handleCreateAdminClimb = async () => {
    if (!pendingPlacement) return;
    setCreatingClimb(true);
    setAdminFeedback(null);
    try {
      const res = await api.routes.create({
        difficulty: newClimbDifficulty,
        color: newClimbColor,
        wall_x: pendingPlacement.wall_x,
        wall_y: pendingPlacement.wall_y,
        wall_section: pendingPlacement.wall_section,
      });

      await fetchActiveClimbs();
      if (res.route?.route_id) {
        setSelectedRouteId(res.route.route_id);
      }
      setPendingPlacement(null);
      setAdminPlacementMode(false);
      setAdminFeedback(
        `Added ${capitalize(newClimbColor)} (${capitalize(
          newClimbDifficulty
        )}) climb on ${pendingPlacement.wall_section}!`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to insert climb.';
      setAdminFeedback(msg);
    } finally {
      setCreatingClimb(false);
    }
  };

  const handleLogSend = async () => {
    if (!selectedRoute) return;
    setLoggingSend(true);
    setSendFeedback(null);
    try {
      await api.sends.create({
        route_id: selectedRoute.route_id,
        attempts: sendAttempts,
        v_scale_rating: sendVRating,
      });
      setSendFeedback({
        type: 'success',
        text: `Logged send for #${selectedRoute.route_id} (${capitalize(
          selectedRoute.color
        )})!`,
      });
      setShowLogSendBox(false);
      setProfileRefreshKey((key) => key + 1);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Could not log send.';
      setSendFeedback({ type: 'error', text: msg });
    } finally {
      setLoggingSend(false);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: palette.background }]}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
        {/* Top Header: Hokie Send & Bouldering Wall */}
        <View style={[styles.headerContainer, { borderBottomColor: palette.border }]}>
          <View style={styles.headerTextGroup}>
            <Text style={[styles.eyebrowTitle, { color: palette.textSecondary }]}>
              HOKIE SEND
            </Text>
            <Text style={[styles.wallTitle, { color: palette.text }]}>Bouldering Wall</Text>
          </View>

          <View style={styles.headerActions}>
          {activeTab === 'wall' && (
            <>
              {isAdmin && (
                <Pressable
                  onPress={() => {
                    setAdminPlacementMode((prev) => !prev);
                    setPendingPlacement(null);
                    setAdminFeedback(null);
                  }}
                  style={[
                    styles.adminModeButton,
                    {
                      backgroundColor: adminPlacementMode
                        ? BrandColors.orange
                        : BrandColors.maroonMuted,
                      borderColor: adminPlacementMode
                        ? BrandColors.orange
                        : BrandColors.maroon,
                    },
                  ]}>
                  <Text
                    style={[
                      styles.adminModeButtonText,
                      { color: adminPlacementMode ? '#FFFFFF' : BrandColors.maroon },
                    ]}>
                    {adminPlacementMode ? 'Cancel Place' : '+ Place Climb'}
                  </Text>
                </Pressable>
              )}

              <Pressable
                onPress={fetchActiveClimbs}
                hitSlop={8}
                style={({ pressed }) => [
                  styles.refreshBadge,
                  {
                    borderColor: palette.border,
                    backgroundColor: pressed ? palette.backgroundElement : palette.surface,
                  },
                ]}>
                <Text style={[styles.refreshBadgeText, { color: BrandColors.maroon }]}>
                  ↻ Sync
                </Text>
              </Pressable>
            </>
          )}

          <Pressable
            onPress={() => pushOverlay({ type: 'messages' })}
            hitSlop={8}
            accessibilityLabel="Messages"
            style={({ pressed }) => [
              styles.messagesButton,
              {
                borderColor: palette.border,
                backgroundColor: pressed ? palette.backgroundElement : palette.surface,
              },
            ]}>
            <View style={[styles.messagesIcon, { borderColor: BrandColors.maroon }]} />
            {unreadMessages > 0 && (
              <View style={styles.navBadge}>
                <Text style={styles.navBadgeText}>{unreadMessages > 9 ? '9+' : unreadMessages}</Text>
              </View>
            )}
          </Pressable>
          </View>
        </View>

        {/* Main Tab Content */}
        <View style={styles.mainContent}>
          <View style={[styles.tabPane, activeTab !== 'wall' && styles.hiddenTab]}>
            <ScrollView
              contentContainerStyle={styles.scrollContent}
              showsVerticalScrollIndicator={false}>
              {/* Status Callout Banner */}
              <View
                style={[
                  styles.statusBanner,
                  {
                    backgroundColor: isDark ? '#241318' : '#FDF8F9',
                    borderColor: isDark ? '#542132' : '#E8C5CF',
                  },
                ]}>
                <Text style={[styles.statusBannerText, { color: BrandColors.maroon }]}>
                  {loadingRoutes
                    ? 'Loading active climbs on the Venture Out wall...'
                    : adminFeedback ??
                      `Venture Out Wall · ${routes.length} active ${
                        routes.length === 1 ? 'climb' : 'climbs'
                      } mapped across Left Slab, Overhang & Right Slab`}
                </Text>
              </View>

              {/* 3D Bouldering Wall Container + Colored Climb Circles at Bottom */}
              <View
                style={[
                  styles.wallOuterBox,
                  {
                    backgroundColor: isDark ? '#181414' : '#F6F5F3',
                    borderColor: palette.text,
                  },
                ]}>
                {loadingRoutes && routes.length === 0 ? (
                  <View style={styles.loadingWallBox}>
                    <ActivityIndicator size="small" color={BrandColors.maroon} />
                    <Text style={[styles.loadingWallText, { color: palette.textSecondary }]}>
                      Building 3D wall & loading active climbs...
                    </Text>
                  </View>
                ) : (
                  <BoulderingWall3D
                    routes={filteredRoutes}
                    selectedRouteId={selectedRouteId}
                    onSelectRoute={handleSelectClimb}
                    adminPlacementMode={adminPlacementMode}
                    pendingPlacement={pendingPlacement}
                    onWallTapForAdmin={handleWallTapForAdmin}
                    resolveHoldColor={resolveHoldColor}
                    isDark={isDark}
                  />
                )}

                {/* Admin Click-to-Insert Drawer (appears when Admin clicks a point on the 3D wall) */}
                {adminPlacementMode && (
                  <View
                    style={[
                      styles.adminPlacementCard,
                      {
                        backgroundColor: palette.surface,
                        borderColor: BrandColors.orange,
                      },
                    ]}>
                    <Text style={[styles.adminCardTitle, { color: palette.text }]}>
                      {pendingPlacement
                        ? `Insert Climb on ${pendingPlacement.wall_section} (x: ${Math.round(
                            pendingPlacement.wall_x * 100
                          )}%, y: ${Math.round(pendingPlacement.wall_y * 100)}%)`
                        : 'Step 1: Tap anywhere on the 3D wall above to pick the climb location'}
                    </Text>

                    {pendingPlacement && (
                      <>
                        <Text
                          style={[styles.adminFieldLabel, { color: palette.textSecondary }]}>
                          HOLD COLOR
                        </Text>
                        <View style={styles.colorSwatchesRow}>
                          {HOLD_COLOR_OPTIONS.map((c) => {
                            const selected = newClimbColor === c;
                            return (
                              <Pressable
                                key={c}
                                onPress={() => setNewClimbColor(c)}
                                style={[
                                  styles.colorOptionCircle,
                                  {
                                    backgroundColor: resolveHoldColor(c),
                                    borderColor: selected ? palette.text : 'transparent',
                                    borderWidth: selected ? 3 : 1,
                                  },
                                ]}
                              />
                            );
                          })}
                        </View>

                        <Text
                          style={[styles.adminFieldLabel, { color: palette.textSecondary }]}>
                          DIFFICULTY
                        </Text>
                        <View style={styles.adminDiffRow}>
                          {CLIMB_DIFFICULTIES.map((diff) => {
                            const active = newClimbDifficulty === diff;
                            return (
                              <Pressable
                                key={diff}
                                onPress={() => setNewClimbDifficulty(diff)}
                                style={[
                                  styles.adminDiffChip,
                                  {
                                    backgroundColor: active
                                      ? BrandColors.maroon
                                      : palette.backgroundElement,
                                  },
                                ]}>
                                <Text
                                  style={[
                                    styles.adminDiffChipText,
                                    { color: active ? '#FFFFFF' : palette.text },
                                  ]}>
                                  {capitalize(diff)}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>

                        <Pressable
                          onPress={handleCreateAdminClimb}
                          disabled={creatingClimb}
                          style={styles.adminSubmitBtn}>
                          <Text style={styles.adminSubmitBtnText}>
                            {creatingClimb
                              ? 'Inserting Climb...'
                              : `Insert ${capitalize(newClimbColor)} Climb on ${
                                  pendingPlacement.wall_section
                                }`}
                          </Text>
                        </Pressable>
                      </>
                    )}
                  </View>
                )}

                {/* Selected Climb Quick Action Bar (for fast send logging from the colored circles) */}
                {selectedRoute && !adminPlacementMode && (
                  <View
                    style={[
                      styles.selectedClimbBar,
                      {
                        backgroundColor: palette.surface,
                        borderColor: palette.border,
                      },
                    ]}>
                    <View style={styles.selectedClimbTopRow}>
                      <View style={styles.selectedClimbIdentity}>
                        <View
                          style={[
                            styles.selectedClimbSwatch,
                            { backgroundColor: resolveHoldColor(selectedRoute.color) },
                          ]}
                        />
                        <View>
                          <Text style={[styles.selectedClimbName, { color: palette.text }]}>
                            {difficultyToVGrade(selectedRoute.difficulty)}{' '}
                            {capitalize(selectedRoute.color)} Climb #{selectedRoute.route_id}
                          </Text>
                          <Text
                            style={[
                              styles.selectedClimbMeta,
                              { color: palette.textSecondary },
                            ]}>
                            {selectedRoute.wall_section ??
                              getWallSurfacePoint(
                                selectedRoute.wall_x ?? 0.5,
                                selectedRoute.wall_y ?? 0.5
                              ).section}{' '}
                            · {capitalize(selectedRoute.difficulty)}
                          </Text>
                        </View>
                      </View>

                      <Pressable
                        onPress={() => {
                          setShowLogSendBox((prev) => !prev);
                          setSendFeedback(null);
                        }}
                        style={styles.logSendToggleBtn}>
                        <Text style={styles.logSendToggleText}>
                          {showLogSendBox ? 'Close' : 'Log Send'}
                        </Text>
                      </Pressable>
                    </View>

                    {sendFeedback && (
                      <Text
                        style={[
                          styles.sendFeedbackText,
                          {
                            color:
                              sendFeedback.type === 'success'
                                ? BrandColors.success
                                : BrandColors.error,
                          },
                        ]}>
                        {sendFeedback.text}
                      </Text>
                    )}

                    {showLogSendBox && (
                      <View
                        style={[styles.logSendDrawer, { borderTopColor: palette.border }]}>
                        <View style={styles.logControlsRow}>
                          <View style={styles.stepperGroup}>
                            <Text
                              style={[styles.stepperLabel, { color: palette.textSecondary }]}>
                              ATTEMPTS
                            </Text>
                            <View style={styles.stepperRow}>
                              <Pressable
                                onPress={() =>
                                  setSendAttempts((prev) => Math.max(1, prev - 1))
                                }
                                style={[
                                  styles.stepperBtn,
                                  { borderColor: palette.border },
                                ]}>
                                <Text style={{ color: palette.text, fontWeight: '800' }}>
                                  −
                                </Text>
                              </Pressable>
                              <Text style={[styles.stepperVal, { color: palette.text }]}>
                                {sendAttempts}
                              </Text>
                              <Pressable
                                onPress={() => setSendAttempts((prev) => prev + 1)}
                                style={[
                                  styles.stepperBtn,
                                  { borderColor: palette.border },
                                ]}>
                                <Text style={{ color: palette.text, fontWeight: '800' }}>
                                  +
                                </Text>
                              </Pressable>
                            </View>
                          </View>

                          <View style={styles.stepperGroup}>
                            <Text
                              style={[styles.stepperLabel, { color: palette.textSecondary }]}>
                              YOUR V-RATING
                            </Text>
                            <View style={styles.stepperRow}>
                              <Pressable
                                onPress={() =>
                                  setSendVRating((prev) => Math.max(0, prev - 1))
                                }
                                style={[
                                  styles.stepperBtn,
                                  { borderColor: palette.border },
                                ]}>
                                <Text style={{ color: palette.text, fontWeight: '800' }}>
                                  −
                                </Text>
                              </Pressable>
                              <Text style={[styles.stepperVal, { color: palette.text }]}>
                                V{sendVRating}
                              </Text>
                              <Pressable
                                onPress={() =>
                                  setSendVRating((prev) => Math.min(12, prev + 1))
                                }
                                style={[
                                  styles.stepperBtn,
                                  { borderColor: palette.border },
                                ]}>
                                <Text style={{ color: palette.text, fontWeight: '800' }}>
                                  +
                                </Text>
                              </Pressable>
                            </View>
                          </View>
                        </View>

                        <Pressable
                          onPress={handleLogSend}
                          disabled={loggingSend}
                          style={styles.confirmSendBtn}>
                          <Text style={styles.confirmSendBtnText}>
                            {loggingSend ? 'Saving Send...' : 'Submit Send'}
                          </Text>
                        </Pressable>
                      </View>
                    )}
                  </View>
                )}
              </View>

              {/* Error banner if fetching routes failed */}
              {routesError && (
                <View
                  style={[
                    styles.errorBanner,
                    {
                      backgroundColor: isDark
                        ? BrandColors.errorBgDark
                        : BrandColors.errorBgLight,
                    },
                  ]}>
                  <Text style={styles.errorBannerText}>{routesError}</Text>
                  <Pressable onPress={fetchActiveClimbs} style={styles.retryButton}>
                    <Text style={styles.retryButtonText}>Retry</Text>
                  </Pressable>
                </View>
              )}

              {/* Difficulty Filtering Section: ('beginner', 'intermediate', 'advanced', 'expert') */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.filterPillsRow}>
                {DIFFICULTY_FILTERS.map((filter) => {
                  const active = selectedDifficulty === filter.key;
                  return (
                    <Pressable
                      key={filter.key}
                      onPress={() => setSelectedDifficulty(filter.key)}
                      style={[
                        styles.filterPill,
                        {
                          backgroundColor: active ? palette.text : palette.surface,
                          borderColor: active ? palette.text : palette.border,
                        },
                      ]}>
                      <Text
                        style={[
                          styles.filterPillText,
                          {
                            color: active ? palette.background : palette.textSecondary,
                            fontWeight: active ? '700' : '500',
                          },
                        ]}>
                        {filter.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              {/* Climb List Section Below Filter */}
              <Text style={[styles.sectionHeading, { color: palette.text }]}>
                {selectedDifficulty === 'all'
                  ? 'All active climbs'
                  : `${capitalize(selectedDifficulty)} climbs`}
              </Text>

              {filteredRoutes.length > 0 ? (
                <View
                  style={[
                    styles.climbListCard,
                    {
                      backgroundColor: palette.surface,
                      borderColor: palette.border,
                    },
                  ]}>
                  {filteredRoutes.map((route, idx) => {
                    const isSelected = route.route_id === selectedRouteId;
                    const holdColor = resolveHoldColor(route.color);
                    const isLast = idx === filteredRoutes.length - 1;
                    const sectionLabel =
                      route.wall_section ??
                      getWallSurfacePoint(route.wall_x ?? 0.5, route.wall_y ?? 0.5).section;

                    return (
                      <Pressable
                        key={route.route_id}
                        onPress={() => handleSelectClimb(route.route_id)}
                        style={[
                          styles.climbListRow,
                          !isLast && {
                            borderBottomWidth: 1,
                            borderBottomColor: palette.border,
                          },
                          isSelected && {
                            backgroundColor: isDark
                              ? 'rgba(134, 31, 65, 0.16)'
                              : 'rgba(134, 31, 65, 0.06)',
                          },
                        ]}>
                        <View
                          style={[styles.climbRowColorIcon, { backgroundColor: holdColor }]}
                        />
                        <View style={styles.climbRowTextContent}>
                          <Text style={[styles.climbRowTitle, { color: palette.text }]}>
                            {difficultyToVGrade(route.difficulty)} {capitalize(route.color)}{' '}
                            Climb #{route.route_id}
                          </Text>
                          <Text
                            style={[styles.climbRowSubtitle, { color: palette.textSecondary }]}>
                            {sectionLabel} · {capitalize(route.difficulty)} · Set{' '}
                            {route.created_date}
                          </Text>
                        </View>
                        <Text style={[styles.climbRowChevron, { color: palette.textSecondary }]}>
                          ›
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : (
                !loadingRoutes && (
                  <View
                    style={[
                      styles.emptyListCard,
                      {
                        backgroundColor: palette.surface,
                        borderColor: palette.border,
                      },
                    ]}>
                    <Text style={[styles.emptyListText, { color: palette.textSecondary }]}>
                      No {selectedDifficulty === 'all' ? 'active' : selectedDifficulty} climbs on
                      the wall right now.
                    </Text>
                  </View>
                )
              )}
            </ScrollView>
          </View>

          {visitedTabs.feed && (
            <View style={[styles.tabPane, activeTab !== 'feed' && styles.hiddenTab]}>
              <FeedTab
                routes={routes}
                refreshKey={feedRefreshKey}
                updatedPost={updatedFeedPost}
                deletedPostId={deletedFeedPostId}
                onOpenPost={(postId) => pushOverlay({ type: 'post', postId })}
                onOpenUser={(userId) => pushOverlay({ type: 'user', userId })}
              />
            </View>
          )}

          {visitedTabs.ai_coach && (
            <View style={[styles.tabPane, activeTab !== 'ai_coach' && styles.hiddenTab]}>
              <View style={styles.placeholderSection}>
                <View
                  style={[
                    styles.placeholderCard,
                    { backgroundColor: palette.surface, borderColor: palette.border },
                  ]}>
                  <Text style={[styles.placeholderEyebrow, { color: BrandColors.orange }]}>
                    HOKIE SEND COACHING
                  </Text>
                  <Text style={[styles.placeholderTitle, { color: palette.text }]}>AI Coach</Text>
                  <Text style={[styles.placeholderBody, { color: palette.textSecondary }]}>
                    Get personalized technique tips, body-positioning beta, and training
                    recommendations tailored to your active climbs.
                  </Text>
                </View>
              </View>
            </View>
          )}

          {visitedTabs.post && (
            <View style={[styles.tabPane, activeTab !== 'post' && styles.hiddenTab]}>
              <PostTab
                routes={routes}
                onPosted={() => {
                  setFeedRefreshKey((key) => key + 1);
                  switchTab('feed');
                }}
              />
            </View>
          )}

          {visitedTabs.profile && (
            <View style={[styles.tabPane, activeTab !== 'profile' && styles.hiddenTab]}>
              <ProfileTab
                user={user}
                refreshKey={profileRefreshKey}
                onLogout={onLogout}
                onOpenUser={(userId) => pushOverlay({ type: 'user', userId })}
              />
            </View>
          )}
        </View>

        {/* Bottom Navigation Bar: Wall, Feed, AI Coach, Profile */}
        <View
          style={[
            styles.bottomNavBar,
            {
              backgroundColor: palette.surface,
              borderTopColor: palette.border,
            },
          ]}>
          <Pressable onPress={() => switchTab('wall')} style={styles.navTabItem}>
            <View
              style={[
                styles.navIconSquare,
                {
                  borderColor:
                    activeTab === 'wall' ? BrandColors.maroon : palette.textSecondary,
                },
              ]}
            />
            <Text
              style={[
                styles.navTabLabel,
                {
                  color: activeTab === 'wall' ? BrandColors.maroon : palette.textSecondary,
                  fontWeight: activeTab === 'wall' ? '700' : '500',
                },
              ]}>
              Wall
            </Text>
          </Pressable>

          <Pressable onPress={() => switchTab('feed')} style={styles.navTabItem}>
            <View
              style={[
                styles.navIconSquare,
                {
                  borderColor:
                    activeTab === 'feed' ? BrandColors.maroon : palette.textSecondary,
                },
              ]}
            />
            <Text
              style={[
                styles.navTabLabel,
                {
                  color: activeTab === 'feed' ? BrandColors.maroon : palette.textSecondary,
                  fontWeight: activeTab === 'feed' ? '700' : '500',
                },
              ]}>
              Feed
            </Text>
          </Pressable>

          <Pressable onPress={() => switchTab('post')} style={styles.navTabItem}>
            <View
              style={[
                styles.navIconSquare,
                styles.navIconPlus,
                {
                  borderColor: activeTab === 'post' ? BrandColors.maroon : palette.textSecondary,
                },
              ]}>
              <Text
                style={[
                  styles.navIconPlusText,
                  { color: activeTab === 'post' ? BrandColors.maroon : palette.textSecondary },
                ]}>
                +
              </Text>
            </View>
            <Text
              style={[
                styles.navTabLabel,
                {
                  color: activeTab === 'post' ? BrandColors.maroon : palette.textSecondary,
                  fontWeight: activeTab === 'post' ? '700' : '500',
                },
              ]}>
              Post
            </Text>
          </Pressable>

          <Pressable onPress={() => switchTab('ai_coach')} style={styles.navTabItem}>
            <View
              style={[
                styles.navIconCircle,
                {
                  borderColor:
                    activeTab === 'ai_coach' ? BrandColors.maroon : palette.textSecondary,
                },
              ]}
            />
            <Text
              style={[
                styles.navTabLabel,
                {
                  color: activeTab === 'ai_coach' ? BrandColors.maroon : palette.textSecondary,
                  fontWeight: activeTab === 'ai_coach' ? '700' : '500',
                },
              ]}>
              AI Coach
            </Text>
          </Pressable>

          <Pressable onPress={() => switchTab('profile')} style={styles.navTabItem}>
            <View
              style={[
                styles.navIconSquare,
                {
                  borderColor:
                    activeTab === 'profile' ? BrandColors.maroon : palette.textSecondary,
                },
              ]}
            />
            <Text
              style={[
                styles.navTabLabel,
                {
                  color: activeTab === 'profile' ? BrandColors.maroon : palette.textSecondary,
                  fontWeight: activeTab === 'profile' ? '700' : '500',
                },
              ]}>
              Profile
            </Text>
          </Pressable>
        </View>
      </SafeAreaView>

      {/* Full-screen overlays (other climbers' profiles, chats). The tabs stay mounted underneath. */}
      {currentOverlay && (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: palette.background }]}>
          <SafeAreaView style={styles.safeArea}>
            {currentOverlay.type === 'user' && (
              <UserProfileView
                key={`user-${currentOverlay.userId}`}
                userId={currentOverlay.userId}
                onBack={popOverlay}
                onMessage={openDirectMessage}
                onFollowChange={() => setProfileRefreshKey((key) => key + 1)}
              />
            )}
            {currentOverlay.type === 'chat' && (
              <ChatThread
                key={`chat-${currentOverlay.conversationId}`}
                conversationId={currentOverlay.conversationId}
                currentUser={user}
                onBack={() => {
                  popOverlay();
                  refreshMessagesBox(messageBox).catch(() => {});
                }}
                onOpenUser={(userId) => pushOverlay({ type: 'user', userId })}
              />
            )}
            {currentOverlay.type === 'post' && (
              <PostDetailView
                key={`post-${currentOverlay.postId}`}
                postId={currentOverlay.postId}
                onBack={popOverlay}
                onPostUpdated={setUpdatedFeedPost}
                onPostDeleted={setDeletedFeedPostId}
                onOpenUser={(userId) => pushOverlay({ type: 'user', userId })}
              />
            )}
            {currentOverlay.type === 'messages' && (
              <View style={styles.overlayFill}>
                <BackHeader onBack={popOverlay}>
                  <Text style={[styles.overlayTitle, { color: palette.text }]}>Messages</Text>
                </BackHeader>
                <MessagesTab
                  currentUser={user}
                  box={messageBox}
                  onChangeBox={setMessageBox}
                  inboxConversations={inboxConversations}
                  requestsConversations={requestsConversations}
                  requestCount={messageRequestCount}
                  onRefreshBox={refreshMessagesBox}
                  onOpenConversation={(conversationId) =>
                    pushOverlay({ type: 'chat', conversationId })
                  }
                />
              </View>
            )}
          </SafeAreaView>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
  },
  tabPane: {
    flex: 1,
  },
  hiddenTab: {
    display: 'none',
  },
  headerContainer: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 14,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTextGroup: {
    gap: 2,
  },
  eyebrowTitle: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.6,
  },
  wallTitle: {
    fontSize: 26,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  adminModeButton: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  adminModeButtonText: {
    fontSize: 12,
    fontWeight: '700',
  },
  refreshBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  refreshBadgeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  mainContent: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 28,
    gap: 16,
    maxWidth: 540,
    width: '100%',
    alignSelf: 'center',
  },
  statusBanner: {
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  statusBannerText: {
    fontSize: 13,
    fontWeight: '700',
  },
  wallOuterBox: {
    borderWidth: 2,
    borderRadius: 14,
    padding: 14,
    gap: 12,
  },
  loadingWallBox: {
    height: 235,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  loadingWallText: {
    fontSize: 13,
    fontWeight: '500',
  },
  adminPlacementCard: {
    borderWidth: 1.5,
    borderRadius: 10,
    padding: 12,
    gap: 10,
  },
  adminCardTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  adminFieldLabel: {
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.9,
  },
  colorSwatchesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  colorOptionCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
  },
  adminDiffRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  adminDiffChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
  },
  adminDiffChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  adminSubmitBtn: {
    backgroundColor: BrandColors.maroon,
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: 2,
  },
  adminSubmitBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  selectedClimbBar: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    gap: 10,
  },
  selectedClimbTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  selectedClimbIdentity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  selectedClimbSwatch: {
    width: 22,
    height: 22,
    borderRadius: 11,
  },
  selectedClimbName: {
    fontSize: 14,
    fontWeight: '800',
  },
  selectedClimbMeta: {
    fontSize: 12,
    fontWeight: '500',
  },
  logSendToggleBtn: {
    backgroundColor: BrandColors.maroon,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  logSendToggleText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  sendFeedbackText: {
    fontSize: 12,
    fontWeight: '700',
  },
  logSendDrawer: {
    borderTopWidth: 1,
    paddingTop: 10,
    gap: 10,
  },
  logControlsRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    gap: 12,
  },
  stepperGroup: {
    alignItems: 'center',
    gap: 4,
  },
  stepperLabel: {
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: '700',
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stepperBtn: {
    width: 28,
    height: 28,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperVal: {
    fontSize: 14,
    fontWeight: '800',
    minWidth: 26,
    textAlign: 'center',
  },
  confirmSendBtn: {
    backgroundColor: BrandColors.orange,
    paddingVertical: 9,
    borderRadius: 8,
    alignItems: 'center',
  },
  confirmSendBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  errorBanner: {
    borderLeftWidth: 3,
    borderLeftColor: BrandColors.error,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  errorBannerText: {
    color: BrandColors.error,
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  retryButton: {
    backgroundColor: BrandColors.maroon,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
  },
  retryButtonText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  filterPillsRow: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 2,
  },
  filterPill: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
  filterPillText: {
    fontSize: 13,
  },
  sectionHeading: {
    fontSize: 16,
    fontWeight: '800',
    marginTop: 2,
  },
  climbListCard: {
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
  },
  climbListRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 14,
    gap: 12,
  },
  climbRowColorIcon: {
    width: 18,
    height: 18,
    borderRadius: 9,
  },
  climbRowTextContent: {
    flex: 1,
    gap: 2,
  },
  climbRowTitle: {
    fontSize: 15,
    fontWeight: '800',
  },
  climbRowSubtitle: {
    fontSize: 12,
    fontWeight: '500',
  },
  climbRowChevron: {
    fontSize: 20,
    fontWeight: '600',
  },
  emptyListCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 20,
    alignItems: 'center',
  },
  emptyListText: {
    fontSize: 14,
    textAlign: 'center',
  },
  placeholderSection: {
    flex: 1,
    padding: 20,
    justifyContent: 'center',
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
  placeholderCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 22,
    gap: 12,
  },
  placeholderEyebrow: {
    fontFamily: Fonts.mono,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
  },
  placeholderTitle: {
    fontSize: 24,
    fontWeight: '800',
  },
  placeholderBody: {
    fontSize: 14,
    lineHeight: 21,
  },
  profileBadgeRow: {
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
  },
  profileEmail: {
    fontSize: 14,
    marginTop: -6,
  },
  profileDivider: {
    height: 1,
    width: '100%',
    marginVertical: 4,
  },
  signOutButton: {
    marginTop: 8,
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
  bottomNavBar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    paddingTop: 10,
    paddingBottom: 14,
    paddingHorizontal: 12,
    justifyContent: 'space-around',
    alignItems: 'center',
  },
  navTabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  navIconSquare: {
    width: 22,
    height: 22,
    borderRadius: 5,
    borderWidth: 2,
  },
  navIconCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
  },
  navIconPlus: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  navIconPlusText: {
    fontSize: 17,
    fontWeight: '800',
    lineHeight: 19,
  },
  messagesButton: {
    width: 36,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  messagesIcon: {
    width: 16,
    height: 14,
    borderRadius: 7,
    borderBottomLeftRadius: 2,
    borderWidth: 2,
  },
  overlayFill: {
    flex: 1,
  },
  overlayTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  navBadge: {
    position: 'absolute',
    top: -6,
    right: -6,
    minWidth: 16,
    height: 16,
    paddingHorizontal: 4,
    borderRadius: 8,
    backgroundColor: BrandColors.orange,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
  },
  navTabLabel: {
    fontSize: 12,
  },
});
