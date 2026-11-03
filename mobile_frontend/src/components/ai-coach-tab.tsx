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

import { SectionCard, formatRelativeTime, socialStyles } from '@/components/social/social-ui';
import { resolveHoldColor } from '@/constants/holds';
import { BrandColors, Fonts } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api } from '@/services/api';
import type { AiCoachFeedback, LoggedSend } from '@/types';

interface AiCoachTabProps {
  /** Increments when the user logs a new send on the Wall tab so climb count updates. */
  sendsRefreshKey: number;
  onGoToWall: () => void;
}

function capitalize(str: string): string {
  if (!str) return '';
  return str.charAt(0).toUpperCase() + str.slice(1).toLowerCase();
}

export function AiCoachTab({ sendsRefreshKey, onGoToWall }: AiCoachTabProps) {
  const palette = useTheme();

  const [feedback, setFeedback] = useState<AiCoachFeedback | null>(null);
  const [sends, setSends] = useState<LoggedSend[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [generating, setGenerating] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const hasLoadedInitialRef = useRef<boolean>(false);

  const loadAll = useCallback(async (force = false) => {
    if (hasLoadedInitialRef.current && !force) return;
    try {
      const [feedbackRes, sendsRes] = await Promise.all([
        api.aiCoach.getFeedback(),
        api.sends.list(),
      ]);
      setFeedback(feedbackRes.ai_feedback ?? null);
      setSends(Array.isArray(sendsRes.sends) ? sendsRes.sends : []);
      setError(null);
      hasLoadedInitialRef.current = true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load AI Coach data.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Load once on initial mount and keep cached across tab switches
  useEffect(() => {
    loadAll(false);
  }, [loadAll]);

  // When the user logs a new send on the Wall tab, only refresh their sends list
  useEffect(() => {
    if (sendsRefreshKey === 0) return;
    let cancelled = false;
    (async () => {
      try {
        const sendsRes = await api.sends.list();
        if (!cancelled) {
          setSends(Array.isArray(sendsRes.sends) ? sendsRes.sends : []);
        }
      } catch {
        // best-effort sync after logging a send
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sendsRefreshKey]);

  const totalClimbs = sends.length;
  const requiredClimbs = feedback?.climbs_analyzed_count ?? 5;
  const remainingClimbs = Math.max(0, requiredClimbs - totalClimbs);
  const canGenerate = totalClimbs >= requiredClimbs;
  const progressRatio = requiredClimbs > 0 ? Math.min(1, totalClimbs / requiredClimbs) : 1;
  const recentClimbs = sends.slice(0, 10);

  const handleGenerate = async () => {
    if (!canGenerate || generating) return;
    setGenerating(true);
    setError(null);
    try {
      const res = await api.aiCoach.generateFeedback();
      if (res.ai_feedback) {
        setFeedback(res.ai_feedback);
      }
      if (Array.isArray(res.recent_climbs) && res.recent_climbs.length > 0 && sends.length === 0) {
        setSends(res.recent_climbs);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate AI coaching feedback.');
    } finally {
      setGenerating(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={BrandColors.maroon} />
        <Text style={[socialStyles.mutedText, { color: palette.textSecondary }]}>
          Loading your AI Coach...
        </Text>
      </View>
    );
  }

  return (
    <ScrollView
      contentContainerStyle={socialStyles.scrollContent}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            loadAll(true);
          }}
          tintColor={BrandColors.maroon}
        />
      }>
      {/* AI Coach Status & Generation Card */}
      <SectionCard eyebrow="HOKIE SEND COACHING" title="AI Bouldering Coach">
        <Text style={[socialStyles.mutedText, { color: palette.textSecondary }]}>
          Analyzes up to your 10 most recent climbs on the Venture Out wall to spot patterns and
          give you personalized beta to level up. Log 5 new climbs between sessions to unlock fresh
          feedback.
        </Text>

        {/* Unlock Progress Box */}
        <View
          style={[
            styles.progressBox,
            {
              backgroundColor: palette.backgroundElement,
              borderColor: canGenerate ? BrandColors.success : palette.border,
            },
          ]}>
          <View style={styles.progressHeaderRow}>
            <Text style={[styles.progressLabel, { color: palette.text }]}>
              {canGenerate
                ? 'Coaching Session Unlocked'
                : `${remainingClimbs} more climb${remainingClimbs === 1 ? '' : 's'} to unlock`}
            </Text>
            <Text
              style={[
                styles.progressCountBadge,
                { color: canGenerate ? BrandColors.success : BrandColors.orange },
              ]}>
              {totalClimbs} / {requiredClimbs} climbs
            </Text>
          </View>

          <View style={[styles.progressTrack, { backgroundColor: palette.border }]}>
            <View
              style={[
                styles.progressFill,
                {
                  width: `${Math.round(progressRatio * 100)}%`,
                  backgroundColor: canGenerate ? BrandColors.success : BrandColors.maroon,
                },
              ]}
            />
          </View>
        </View>

        {error && <Text style={socialStyles.errorText}>{error}</Text>}

        {canGenerate ? (
          <Pressable
            onPress={handleGenerate}
            disabled={generating}
            style={({ pressed }) => [
              styles.primaryButton,
              {
                backgroundColor: pressed ? BrandColors.maroonDark : BrandColors.maroon,
                opacity: generating ? 0.7 : 1,
              },
            ]}>
            {generating ? (
              <View style={styles.buttonLoadingRow}>
                <ActivityIndicator size="small" color="#FFFFFF" />
                <Text style={styles.primaryButtonText}>Analyzing your recent climbs...</Text>
              </View>
            ) : (
              <Text style={styles.primaryButtonText}>
                {feedback ? 'Generate New Coaching Feedback' : 'Get First AI Coach Feedback'}
              </Text>
            )}
          </Pressable>
        ) : (
          <Pressable
            onPress={onGoToWall}
            style={({ pressed }) => [
              styles.secondaryButton,
              {
                borderColor: BrandColors.maroon,
                backgroundColor: pressed ? BrandColors.maroonMuted : palette.surface,
              },
            ]}>
            <Text style={[styles.secondaryButtonText, { color: BrandColors.maroon }]}>
              Log {remainingClimbs} More Climb{remainingClimbs === 1 ? '' : 's'} on the Wall →
            </Text>
          </Pressable>
        )}
      </SectionCard>

      {/* Most Recent AI Feedback Card */}
      <SectionCard
        eyebrow="LATEST FEEDBACK"
        title={feedback ? 'Coach’s Assessment' : 'No coaching feedback yet'}>
        {feedback ? (
          <View style={styles.feedbackContainer}>
            <View style={[styles.metaRow, { borderBottomColor: palette.border }]}>
              <View style={styles.coachPill}>
                <Text style={styles.coachPillText}>GEMINI COACH</Text>
              </View>
              <Text style={[styles.timestampText, { color: palette.textSecondary }]}>
                Generated {formatRelativeTime(feedback.created_at)}
              </Text>
            </View>
            <Text style={[styles.feedbackBody, { color: palette.text }]}>
              {feedback.feedback_text}
            </Text>
          </View>
        ) : (
          <Text style={[socialStyles.mutedText, { color: palette.textSecondary }]}>
            {canGenerate
              ? 'You have enough climbs logged! Tap the button above to generate your first personalized coaching breakdown.'
              : `Log at least ${requiredClimbs} climbs on the Bouldering Wall to unlock your first AI coaching report.`}
          </Text>
        )}
      </SectionCard>

      {/* Up to 10 Most Recent Climbs Analyzed */}
      <SectionCard
        eyebrow="CLIMB LOG WINDOW"
        title={`Recent Climbs (${recentClimbs.length}/10)`}>
        {recentClimbs.length === 0 ? (
          <Text style={[socialStyles.mutedText, { color: palette.textSecondary }]}>
            You haven&apos;t logged any sends yet. Head to the Wall tab and tap a climb to log your
            first send!
          </Text>
        ) : (
          recentClimbs.map((send, index) => (
            <View
              key={send.send_id}
              style={[
                styles.sendRow,
                index > 0 && { borderTopWidth: 1, borderTopColor: palette.border },
              ]}>
              <View
                style={[
                  styles.holdDot,
                  { backgroundColor: resolveHoldColor(send.color) },
                ]}
              />
              <View style={styles.sendTextGroup}>
                <Text style={[styles.sendTitle, { color: palette.text }]}>
                  {capitalize(send.color)} Climb #{send.route_id} · {capitalize(send.difficulty)}
                </Text>
                <Text style={[styles.sendMeta, { color: palette.textSecondary }]}>
                  {send.wall_section ? `${send.wall_section} · ` : ''}
                  {send.v_scale_rating !== null ? `Felt V${send.v_scale_rating}` : 'Unrated'}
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
        )}
      </SectionCard>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 10,
  },
  progressBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    gap: 8,
  },
  progressHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  progressLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  progressCountBadge: {
    fontFamily: Fonts.mono,
    fontSize: 12,
    fontWeight: '800',
  },
  progressTrack: {
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 4,
  },
  primaryButton: {
    height: 46,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  buttonLoadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  secondaryButton: {
    height: 44,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  secondaryButtonText: {
    fontSize: 14,
    fontWeight: '700',
  },
  feedbackContainer: {
    gap: 12,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 10,
    borderBottomWidth: 1,
  },
  coachPill: {
    backgroundColor: BrandColors.orangeMuted,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 6,
  },
  coachPillText: {
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: '800',
    color: BrandColors.orange,
    letterSpacing: 0.8,
  },
  timestampText: {
    fontSize: 12,
  },
  feedbackBody: {
    fontSize: 14,
    lineHeight: 22,
  },
  sendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
  },
  holdDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
  },
  sendTextGroup: {
    flex: 1,
    gap: 2,
  },
  sendTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  sendMeta: {
    fontSize: 12,
  },
  sendDate: {
    fontFamily: Fonts.mono,
    fontSize: 11,
  },
});
