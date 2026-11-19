import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AiCoachTab } from '@/components/ai-coach-tab';
import {
  BoulderingWall3D,
  getWallSurfacePoint,
  type WallPlacementPoint,
} from '@/components/bouldering-wall-3d';
import { ChatThread } from '@/components/social/chat-thread';
import { FeedTab } from '@/components/social/feed-tab';
import { MessagesTab, type MessageBox } from '@/components/social/messages-tab';
import { NotificationsView } from '@/components/social/notifications-view';
import { PostDetailView } from '@/components/social/post-detail-view';
import { PostTab } from '@/components/social/post-tab';
import { ProfileTab } from '@/components/social/profile-tab';
import { BackHeader } from '@/components/social/social-ui';
import { UserProfileView } from '@/components/social/user-profile-view';
import { resolveHoldColor } from '@/constants/holds';
import { BrandColors, Colors, Fonts } from '@/constants/theme';
import { useResponsive } from '@/hooks/use-responsive';
import { api } from '@/services/api';
import {
  connectRealtime,
  disconnectRealtime,
  showBrowserNotification,
  subscribeRealtime,
} from '@/services/realtime';
import { disableWebPush, syncExistingWebPushSubscription } from '@/services/webpush';
import type {
  ClimbDifficulty,
  ClimbRoute,
  ConversationSummary,
  NotificationItem,
  Post,
  User,
} from '@/types';

type DashboardTab = 'wall' | 'feed' | 'post' | 'ai_coach' | 'profile';

// Full-screen views layered over the tabs. Stacked so "Back" returns to the previous one.
type Overlay =
  | { type: 'user'; userId: string }
  | { type: 'chat'; conversationId: number }
  | { type: 'post'; postId: number }
  | { type: 'messages' }
  | { type: 'notifications' };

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
  const { isCompact, horizontalPadding } = useResponsive();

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
  const [notifications, setNotifications] = useState<NotificationItem[] | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState<number>(0);
  const [activeToast, setActiveToast] = useState<NotificationItem | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [feedRefreshKey, setFeedRefreshKey] = useState<number>(0);
  const [profileRefreshKey, setProfileRefreshKey] = useState<number>(0);
  const [updatedFeedPost, setUpdatedFeedPost] = useState<Post | null>(null);
  const [deletedFeedPostId, setDeletedFeedPostId] = useState<number | null>(null);
  const currentOverlay = overlays.length > 0 ? overlays[overlays.length - 1] : null;
  const currentOverlayRef = useRef<Overlay | null>(currentOverlay);
  currentOverlayRef.current = currentOverlay;
  const messageBoxRef = useRef<MessageBox>(messageBox);
  messageBoxRef.current = messageBox;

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

  const refreshNotifications = useCallback(async () => {
    const res = await api.notifications.list();
    setNotifications(res.notifications);
    setUnreadNotifications(res.unread_count);
  }, []);

  const handleMarkAllNotificationsRead = useCallback(async () => {
    await api.notifications.markAllRead();
    setNotifications((prev) => (prev ? prev.map((n) => ({ ...n, is_read: true })) : prev));
    setUnreadNotifications(0);
  }, []);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setActiveToast(null);
  }, []);

  const handleSelectNotification = useCallback(
    (item: NotificationItem) => {
      dismissToast();
      if (!item.is_read) {
        setNotifications((prev) =>
          prev
            ? prev.map((n) =>
                n.notification_id === item.notification_id ? { ...n, is_read: true } : n
              )
            : prev
        );
        setUnreadNotifications((prev) => Math.max(0, prev - 1));
        void api.notifications.markRead(item.notification_id).catch(() => {});
      }

      if (item.type === 'message' && item.conversation_id != null) {
        pushOverlay({ type: 'chat', conversationId: item.conversation_id });
      } else if (item.type === 'comment' && item.post_id != null) {
        pushOverlay({ type: 'post', postId: item.post_id });
      } else if (item.type === 'follow_request') {
        setOverlays([]);
        setProfileRefreshKey((k) => k + 1);
        switchTab('profile');
      } else {
        pushOverlay({ type: 'user', userId: item.actor.user_id });
      }
    },
    [dismissToast, pushOverlay, switchTab]
  );

  const handleLogoutWithCleanup = useCallback(async () => {
    disconnectRealtime();
    await disableWebPush();
    await onLogout();
  }, [onLogout]);

  const openDirectMessage = useCallback(
    async (userId: string) => {
      const res = await api.messages.open(userId);
      pushOverlay({ type: 'chat', conversationId: res.conversation.conversation_id });
    },
    [pushOverlay]
  );

  // Single persistent WebSocket connection for instant messages & notifications (no wasteful polling)
  useEffect(() => {
    let cancelled = false;
    let hasConnectedOnce = false;

    const syncInitial = async () => {
      await Promise.allSettled([
        refreshMessagesBox('inbox'),
        refreshNotifications(),
      ]);
    };

    void syncInitial();
    void syncExistingWebPushSubscription();
    connectRealtime();

    const unsubscribe = subscribeRealtime((event) => {
      if (cancelled) return;

      if (event.type === 'connected') {
        if (hasConnectedOnce) {
          // Re-sync once after a reconnect so nothing was missed while offline
          void refreshMessagesBox(messageBoxRef.current).catch(() => {});
          void refreshNotifications().catch(() => {});
        }
        hasConnectedOnce = true;
        return;
      }

      if (event.type === 'message.new' || event.type === 'conversation.updated') {
        void refreshMessagesBox('inbox').catch(() => {});
        if (messageBoxRef.current === 'requests' || (event.type === 'message.new' && event.is_request)) {
          void refreshMessagesBox('requests').catch(() => {});
        }
        return;
      }

      if (event.type === 'notification.new') {
        const incoming = event.notification;
        const overlay = currentOverlayRef.current;
        const viewingSameChat =
          incoming.type === 'message' &&
          overlay?.type === 'chat' &&
          overlay.conversationId === incoming.conversation_id;

        if (!viewingSameChat) {
          setNotifications((prev) => {
            if (!prev) return [incoming];
            if (prev.some((n) => n.notification_id === incoming.notification_id)) return prev;
            return [incoming, ...prev];
          });
          setUnreadNotifications((prev) => prev + 1);

          // Show sleek in-app toast banner
          setActiveToast(incoming);
          if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
          toastTimerRef.current = setTimeout(() => {
            toastTimerRef.current = null;
            setActiveToast(null);
          }, 4500);

          // If the web tab is in the background and permission was granted, pop a system alert
          showBrowserNotification(incoming.title, incoming.body);
        }

        if (
          incoming.type === 'follow' ||
          incoming.type === 'follow_request' ||
          incoming.type === 'follow_accepted'
        ) {
          setProfileRefreshKey((k) => k + 1);
        }
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
      disconnectRealtime();
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    };
  }, [refreshMessagesBox, refreshNotifications]);

  // Deep-link straight to the chat, post, or profile when the user taps a lock-screen push alert
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }
    const onSwMessage = (evt: MessageEvent) => {
      const payload = evt.data;
      if (!payload || payload.type !== 'hokiesend.notification_click') return;
      const d = payload.data || {};
      if (d.type === 'message' && d.conversation_id != null) {
        pushOverlay({ type: 'chat', conversationId: Number(d.conversation_id) });
      } else if (d.type === 'comment' && d.post_id != null) {
        pushOverlay({ type: 'post', postId: Number(d.post_id) });
      } else if (d.type === 'follow_request') {
        setOverlays([]);
        setProfileRefreshKey((k) => k + 1);
        switchTab('profile');
      } else if (d.actor_id) {
        pushOverlay({ type: 'user', userId: String(d.actor_id) });
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', onSwMessage);
    };
  }, [pushOverlay, switchTab]);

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
        text: `Successfully logged send!`,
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
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom', 'left', 'right']}>
        {/* Top Header: Hokie Send & Bouldering Wall */}
        <View style={[styles.headerOuter, { borderBottomColor: palette.border }]}>
          <View
            style={[
              styles.headerContainer,
              {
                paddingHorizontal: horizontalPadding,
                paddingTop: isCompact ? 10 : 12,
                paddingBottom: isCompact ? 10 : 14,
              },
            ]}>
            <View style={styles.headerTextGroup}>
              <Text style={[styles.eyebrowTitle, { color: palette.textSecondary }]}>
                HOKIE SEND
              </Text>
              <Text
                style={[
                  styles.wallTitle,
                  { color: palette.text, fontSize: isCompact ? 21 : 25 },
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.82}>
                Bouldering Wall
              </Text>

              {activeTab === 'wall' && isAdmin && (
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
            </View>

            <View style={styles.headerActions}>
              <Pressable
                onPress={() => {
                  pushOverlay({ type: 'notifications' });
                  void refreshNotifications().catch(() => {});
                }}
                hitSlop={8}
                accessibilityLabel="Notifications"
                style={({ pressed }) => [
                  styles.messagesButton,
                  {
                    borderColor: palette.border,
                    backgroundColor: pressed ? palette.backgroundElement : palette.surface,
                  },
                ]}>
                <View style={styles.bellIconWrap}>
                  <View style={[styles.bellBody, { borderColor: BrandColors.maroon }]} />
                  <View style={[styles.bellBase, { backgroundColor: BrandColors.maroon }]} />
                  <View style={[styles.bellClapper, { backgroundColor: BrandColors.maroon }]} />
                </View>
                {unreadNotifications > 0 && (
                  <View style={styles.navBadge}>
                    <Text style={styles.navBadgeText}>
                      {unreadNotifications > 9 ? '9+' : unreadNotifications}
                    </Text>
                  </View>
                )}
              </Pressable>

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
                    <Text style={styles.navBadgeText}>
                      {unreadMessages > 9 ? '9+' : unreadMessages}
                    </Text>
                  </View>
                )}
              </Pressable>
            </View>
          </View>
        </View>

        {/* Main Tab Content */}
        <View style={styles.mainContent}>
          <View style={[styles.tabPane, activeTab !== 'wall' && styles.hiddenTab]}>
            <ScrollView
              contentContainerStyle={[
                styles.scrollContent,
                { paddingHorizontal: horizontalPadding },
              ]}
              showsVerticalScrollIndicator={false}>

              {/* 3D Bouldering Wall Container + Colored Climb Circles at Bottom */}
              <View
                style={[
                  styles.wallOuterBox,
                  {
                    backgroundColor: isDark ? '#181414' : '#F6F5F3',
                    borderColor: palette.text,
                    padding: isCompact ? 10 : 14,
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
                        <View style={styles.selectedClimbTextCol}>
                          <Text
                            style={[styles.selectedClimbName, { color: palette.text }]}
                            numberOfLines={1}>
                            {difficultyToVGrade(selectedRoute.difficulty)}{' '}
                            {capitalize(selectedRoute.color)} 
                          </Text>
                          <Text
                            style={[
                              styles.selectedClimbMeta,
                              { color: palette.textSecondary },
                            ]}
                            numberOfLines={1}>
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
              <AiCoachTab
                sendsRefreshKey={profileRefreshKey}
                onGoToWall={() => switchTab('wall')}
              />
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
                onLogout={handleLogoutWithCleanup}
                onOpenUser={(userId) => pushOverlay({ type: 'user', userId })}
              />
            </View>
          )}
        </View>

        {/* Bottom Navigation Bar: Wall, Feed, AI Coach, Profile */}
        <View
          style={[
            styles.bottomNavOuter,
            {
              backgroundColor: palette.surface,
              borderTopColor: palette.border,
            },
          ]}>
          <View
            style={[
              styles.bottomNavBar,
              isCompact && { paddingHorizontal: 4 },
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
                numberOfLines={1}
                style={[
                  styles.navTabLabel,
                  isCompact && styles.navTabLabelCompact,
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
                numberOfLines={1}
                style={[
                  styles.navTabLabel,
                  isCompact && styles.navTabLabelCompact,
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
                <View
                  style={[
                    styles.navIconPlusH,
                    {
                      backgroundColor:
                        activeTab === 'post' ? BrandColors.maroon : palette.textSecondary,
                    },
                  ]}
                />
                <View
                  style={[
                    styles.navIconPlusV,
                    {
                      backgroundColor:
                        activeTab === 'post' ? BrandColors.maroon : palette.textSecondary,
                    },
                  ]}
                />
              </View>
              <Text
                numberOfLines={1}
                style={[
                  styles.navTabLabel,
                  isCompact && styles.navTabLabelCompact,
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
                numberOfLines={1}
                style={[
                  styles.navTabLabel,
                  isCompact && styles.navTabLabelCompact,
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
                numberOfLines={1}
                style={[
                  styles.navTabLabel,
                  isCompact && styles.navTabLabelCompact,
                  {
                    color: activeTab === 'profile' ? BrandColors.maroon : palette.textSecondary,
                    fontWeight: activeTab === 'profile' ? '700' : '500',
                  },
                ]}>
                Profile
              </Text>
            </Pressable>
          </View>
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
                  refreshNotifications().catch(() => {});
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
            {currentOverlay.type === 'notifications' && (
              <View style={styles.overlayFill}>
                <BackHeader onBack={popOverlay}>
                  <Text style={[styles.overlayTitle, { color: palette.text }]}>Notifications</Text>
                </BackHeader>
                <NotificationsView
                  notifications={notifications}
                  unreadCount={unreadNotifications}
                  onRefresh={refreshNotifications}
                  onMarkAllRead={handleMarkAllNotificationsRead}
                  onSelectNotification={handleSelectNotification}
                />
              </View>
            )}
          </SafeAreaView>
        </View>
      )}

      {/* Live real-time in-app notification toast */}
      {activeToast && (
        <View style={styles.toastAnchor} pointerEvents="box-none">
          <SafeAreaView edges={['top']} style={styles.toastSafeWrap} pointerEvents="box-none">
            <Pressable
              onPress={() => handleSelectNotification(activeToast)}
              style={[
                styles.toastCard,
                {
                  backgroundColor: palette.surface,
                  borderColor: BrandColors.orange,
                },
              ]}>
              <View style={styles.toastAccent} />
              <View style={styles.toastTextCol}>
                <Text style={[styles.toastTitle, { color: palette.text }]} numberOfLines={1}>
                  {activeToast.title}
                </Text>
                {activeToast.body ? (
                  <Text
                    style={[styles.toastBody, { color: palette.textSecondary }]}
                    numberOfLines={1}>
                    {activeToast.body}
                  </Text>
                ) : null}
              </View>
              <Pressable onPress={dismissToast} hitSlop={10} style={styles.toastDismissBtn}>
                <Text style={[styles.toastDismissText, { color: palette.textSecondary }]}>✕</Text>
              </Pressable>
            </Pressable>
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
  headerOuter: {
    borderBottomWidth: 1,
    width: '100%',
  },
  headerContainer: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 14,
    maxWidth: 540,
    width: '100%',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerTextGroup: {
    flex: 1,
    minWidth: 0,
    gap: 2,
    alignItems: 'flex-start',
  },
  eyebrowTitle: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.6,
  },
  wallTitle: {
    fontSize: 25,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
    gap: 8,
    paddingTop: 4,
  },
  adminModeButton: {
    marginTop: 6,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    alignSelf: 'flex-start',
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
  refreshBadgeCompact: {
    paddingHorizontal: 9,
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
    minWidth: 0,
  },
  selectedClimbTextCol: {
    flex: 1,
    minWidth: 0,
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
  bottomNavOuter: {
    borderTopWidth: 1,
    width: '100%',
  },
  bottomNavBar: {
    flexDirection: 'row',
    maxWidth: 540,
    width: '100%',
    alignSelf: 'center',
    paddingTop: 10,
    paddingBottom: 10,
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
    position: 'relative',
  },
  navIconPlusH: {
    position: 'absolute',
    width: 10,
    height: 2,
    borderRadius: 1,
  },
  navIconPlusV: {
    position: 'absolute',
    width: 2,
    height: 10,
    borderRadius: 1,
  },
  messagesButton: {
    width: 36,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellIconWrap: {
    width: 16,
    height: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellBody: {
    width: 11,
    height: 10,
    borderTopLeftRadius: 6,
    borderTopRightRadius: 6,
    borderWidth: 2,
    borderBottomWidth: 0,
  },
  bellBase: {
    width: 15,
    height: 2,
    borderRadius: 1,
  },
  bellClapper: {
    width: 4,
    height: 2.5,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
    marginTop: 1,
  },
  messagesIcon: {
    width: 16,
    height: 14,
    borderRadius: 7,
    borderBottomLeftRadius: 2,
    borderWidth: 2,
  },
  toastAnchor: {
    position: 'absolute',
    top: 8,
    left: 14,
    right: 14,
    zIndex: 50,
    alignItems: 'center',
  },
  toastSafeWrap: {
    width: '100%',
    maxWidth: 500,
  },
  toastCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1.5,
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 8,
    elevation: 6,
  },
  toastAccent: {
    width: 4,
    alignSelf: 'stretch',
    borderRadius: 2,
    backgroundColor: BrandColors.orange,
  },
  toastTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  toastTitle: {
    fontSize: 13,
    fontWeight: '800',
  },
  toastBody: {
    fontSize: 12,
    fontWeight: '500',
  },
  toastDismissBtn: {
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  toastDismissText: {
    fontSize: 13,
    fontWeight: '700',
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
  navTabLabelCompact: {
    fontSize: 11,
  },
});
