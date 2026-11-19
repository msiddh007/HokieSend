import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  Avatar,
  SectionCard,
  formatRelativeTime,
  socialStyles,
} from '@/components/social/social-ui';
import { BrandColors, Fonts } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  disableWebPush,
  enableWebPush,
  getWebPushStatus,
  type WebPushStatus,
} from '@/services/webpush';
import type { NotificationItem, NotificationType } from '@/types';

interface NotificationsViewProps {
  notifications: NotificationItem[] | null;
  unreadCount: number;
  onRefresh: () => Promise<void>;
  onMarkAllRead: () => Promise<void>;
  onSelectNotification: (item: NotificationItem) => void;
}

function typeBadgeLabel(type: NotificationType): string {
  switch (type) {
    case 'message':
      return 'MESSAGE';
    case 'follow':
      return 'FOLLOW';
    case 'follow_request':
      return 'REQUEST';
    case 'follow_accepted':
      return 'ACCEPTED';
    case 'comment':
      return 'COMMENT';
  }
}

export function NotificationsView({
  notifications,
  unreadCount,
  onRefresh,
  onMarkAllRead,
  onSelectNotification,
}: NotificationsViewProps) {
  const palette = useTheme();
  const [refreshing, setRefreshing] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const [pushStatus, setPushStatus] = useState<WebPushStatus>('unsupported');
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState<string | null>(null);

  useEffect(() => {
    void getWebPushStatus().then(setPushStatus);
  }, []);

  const loading = notifications === null;
  const items = notifications ?? [];

  const handleTogglePush = async () => {
    setPushBusy(true);
    setPushError(null);
    try {
      if (pushStatus === 'enabled') {
        await disableWebPush();
        setPushStatus('available');
      } else {
        const next = await enableWebPush();
        setPushStatus(next);
      }
    } catch (err) {
      setPushError(err instanceof Error ? err.message : 'Could not update push notifications.');
    } finally {
      setPushBusy(false);
    }
  };

  return (
    <ScrollView
      contentContainerStyle={socialStyles.scrollContent}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={async () => {
            setRefreshing(true);
            try {
              await onRefresh();
            } finally {
              setRefreshing(false);
            }
          }}
          tintColor={BrandColors.maroon}
        />
      }>
      {/* Phone Lock-Screen Push Notification Setup Card */}
      {pushStatus !== 'unsupported' && (
        <View
          style={[
            styles.pushCard,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}>
          <View style={styles.pushCardRow}>
            <View style={styles.pushCardText}>
              <Text style={[styles.pushTitle, { color: palette.text }]}>
                Lock-Screen Push Alerts
              </Text>
              <Text style={[styles.pushSubtitle, { color: palette.textSecondary }]}>
                {pushStatus === 'enabled'
                  ? 'Active on this device. Your phone will buzz for new messages, follows & comments even when closed.'
                  : pushStatus === 'ios-needs-install'
                    ? 'On iPhone, tap Share → Add to Home Screen, then open HokieSend from your Home Screen to enable lock-screen alerts.'
                    : pushStatus === 'denied'
                      ? 'Notifications are blocked for HokieSend. Re-enable them in your phone or browser settings.'
                      : 'Get buzzed on your lock screen when someone messages you, follows you, or comments on a post.'}
              </Text>
            </View>

            {(pushStatus === 'available' || pushStatus === 'enabled') && (
              <Pressable
                onPress={handleTogglePush}
                disabled={pushBusy}
                style={({ pressed }) => [
                  styles.pushBtn,
                  pushStatus === 'enabled'
                    ? {
                        borderColor: palette.border,
                        backgroundColor: pressed ? palette.backgroundElement : palette.surface,
                      }
                    : {
                        borderColor: BrandColors.maroon,
                        backgroundColor: pressed ? BrandColors.maroonDark : BrandColors.maroon,
                      },
                ]}>
                {pushBusy ? (
                  <ActivityIndicator
                    size="small"
                    color={pushStatus === 'enabled' ? BrandColors.maroon : '#FFFFFF'}
                  />
                ) : (
                  <Text
                    style={[
                      styles.pushBtnText,
                      { color: pushStatus === 'enabled' ? palette.text : '#FFFFFF' },
                    ]}>
                    {pushStatus === 'enabled' ? 'Disable' : 'Enable'}
                  </Text>
                )}
              </Pressable>
            )}
          </View>
          {pushError && <Text style={socialStyles.errorText}>{pushError}</Text>}
        </View>
      )}

      {unreadCount > 0 && (
        <View style={styles.topActionRow}>
          <Pressable
            disabled={markingAll}
            onPress={async () => {
              setMarkingAll(true);
              try {
                await onMarkAllRead();
              } finally {
                setMarkingAll(false);
              }
            }}
            style={({ pressed }) => [
              socialStyles.smallButton,
              {
                borderColor: palette.border,
                backgroundColor: pressed ? palette.backgroundElement : palette.surface,
              },
            ]}>
            <Text style={[socialStyles.smallButtonText, { color: BrandColors.maroon }]}>
              {markingAll ? 'Clearing...' : 'Mark all read'}
            </Text>
          </Pressable>
        </View>
      )}

      {loading ? (
        <ActivityIndicator color={BrandColors.maroon} style={styles.loader} />
      ) : items.length === 0 ? (
        <SectionCard eyebrow="ACTIVITY" title="You're all caught up">
          <Text style={[socialStyles.mutedText, { color: palette.textSecondary }]}>
            When someone messages you, follows you, or comments on one of your posts, it will show
            up here instantly.
          </Text>
        </SectionCard>
      ) : (
        <View
          style={[
            styles.listCard,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}>
          {items.map((item, idx) => {
            const unread = !item.is_read;
            return (
              <Pressable
                key={item.notification_id}
                onPress={() => onSelectNotification(item)}
                style={({ pressed }) => [
                  styles.row,
                  idx > 0 && { borderTopWidth: 1, borderTopColor: palette.border },
                  unread && { backgroundColor: BrandColors.maroonMuted },
                  pressed && { backgroundColor: palette.backgroundElement },
                ]}>
                <Avatar userId={item.actor.user_id} name={item.actor.name} size={40} />
                <View style={styles.rowText}>
                  <View style={styles.metaLine}>
                    <Text style={[styles.typeBadge, { color: BrandColors.orange }]}>
                      {typeBadgeLabel(item.type)}
                    </Text>
                    <Text style={[styles.timeText, { color: palette.textSecondary }]}>
                      {formatRelativeTime(item.created_at)}
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.titleText,
                      { color: palette.text, fontWeight: unread ? '800' : '600' },
                    ]}>
                    {item.title}
                  </Text>
                  {item.body ? (
                    <Text
                      style={[styles.bodyText, { color: palette.textSecondary }]}
                      numberOfLines={2}>
                      {item.body}
                    </Text>
                  ) : null}
                </View>
                {unread && <View style={styles.unreadDot} />}
              </Pressable>
            );
          })}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  pushCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 14,
    gap: 8,
  },
  pushCardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  pushCardText: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  pushTitle: {
    fontSize: 14,
    fontWeight: '800',
  },
  pushSubtitle: {
    fontSize: 12,
    lineHeight: 17,
  },
  pushBtn: {
    minWidth: 78,
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  pushBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  topActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  loader: {
    marginTop: 28,
  },
  listCard: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  rowText: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  metaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  typeBadge: {
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  timeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  titleText: {
    fontSize: 14,
    lineHeight: 19,
  },
  bodyText: {
    fontSize: 13,
    lineHeight: 18,
  },
  unreadDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: BrandColors.orange,
    flexShrink: 0,
  },
});
