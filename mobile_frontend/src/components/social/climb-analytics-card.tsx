import { requireOptionalNativeModule } from 'expo-modules-core';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  Vibration,
  View,
} from 'react-native';

import { SectionCard } from '@/components/social/social-ui';
import { BrandColors, Fonts } from '@/constants/theme';
import { useResponsive } from '@/hooks/use-responsive';
import { useTheme } from '@/hooks/use-theme';
import type { LoggedSend } from '@/types';

interface ExpoHapticsNativeModule {
  selectionAsync?: () => Promise<void>;
}

const ExpoHaptics =
  Platform.OS !== 'web'
    ? requireOptionalNativeModule<ExpoHapticsNativeModule>('ExpoHaptics')
    : null;

function triggerSubtleHaptic() {
  try {
    if (Platform.OS === 'web') {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(4);
      }
    } else if (ExpoHaptics?.selectionAsync) {
      void ExpoHaptics.selectionAsync();
    } else if (Platform.OS === 'android') {
      Vibration.vibrate(5);
    }
  } catch {
    // Ignore if device blocks haptics
  }
}

export type AnalyticsTimeframe = 'week' | 'month' | 'year';
type DifficultyTier = 'beginner' | 'intermediate' | 'advanced' | 'expert';

const DIFFICULTY_META: Record<
  DifficultyTier,
  { label: string; shortLabel: string; color: string; fallbackV: number }
> = {
  beginner: {
    label: 'Beginner',
    shortLabel: 'Beg',
    color: '#2E9E5B',
    fallbackV: 1,
  },
  intermediate: {
    label: 'Intermed.',
    shortLabel: 'Int',
    color: '#E5A11F',
    fallbackV: 3,
  },
  advanced: {
    label: 'Advanced',
    shortLabel: 'Adv',
    color: '#E5751F',
    fallbackV: 5,
  },
  expert: {
    label: 'Expert',
    shortLabel: 'Exp',
    color: '#861F41',
    fallbackV: 7,
  },
};

const TIER_ORDER: DifficultyTier[] = ['beginner', 'intermediate', 'advanced', 'expert'];

function normalizeDifficulty(raw: string | null | undefined): DifficultyTier {
  const cleaned = (raw ?? '').trim().toLowerCase();
  if (cleaned === 'intermediate') return 'intermediate';
  if (cleaned === 'advanced') return 'advanced';
  if (cleaned === 'expert') return 'expert';
  return 'beginner';
}

function getEffectiveVGrade(send: LoggedSend): number {
  if (typeof send.v_scale_rating === 'number' && !Number.isNaN(send.v_scale_rating)) {
    return send.v_scale_rating;
  }
  const tier = normalizeDifficulty(send.difficulty);
  return DIFFICULTY_META[tier].fallbackV;
}

interface TimeBucket {
  key: string;
  shortLabel: string;
  fullLabel: string;
  startMs: number;
  endMs: number;
  counts: Record<DifficultyTier, number>;
  total: number;
  avgV: number | null;
}

interface ClimbAnalyticsCardProps {
  sends: LoggedSend[] | null | undefined;
}

export function ClimbAnalyticsCard({ sends }: ClimbAnalyticsCardProps) {
  const palette = useTheme();
  const { isCompact } = useResponsive();
  const [timeframe, setTimeframe] = useState<AnalyticsTimeframe>('month');
  const [selectedBucketIdx, setSelectedBucketIdx] = useState<number | null>(null);
  const growAnim = useRef(new Animated.Value(0)).current;

  const safeSends = useMemo(() => (Array.isArray(sends) ? sends : []), [sends]);

  useEffect(() => {
    growAnim.setValue(0);
    Animated.timing(growAnim, {
      toValue: 1,
      duration: 420,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [timeframe, safeSends.length, growAnim]);

  const analytics = useMemo(() => {
    const now = new Date();
    const todayEnd = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      23,
      59,
      59,
      999
    ).getTime();
    const dayMs = 24 * 60 * 60 * 1000;

    const buckets: TimeBucket[] = [];
    let windowStartMs = 0;
    let prevWindowStartMs = 0;
    let prevWindowEndMs = 0;

    if (timeframe === 'week') {
      // 7 daily buckets ending today
      windowStartMs = todayEnd - 7 * dayMs + 1;
      prevWindowEndMs = windowStartMs - 1;
      prevWindowStartMs = prevWindowEndMs - 7 * dayMs + 1;

      const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      for (let i = 6; i >= 0; i--) {
        const bEnd = todayEnd - i * dayMs;
        const bStart = bEnd - dayMs + 1;
        const d = new Date(bStart);
        const shortLabel = i === 0 ? 'Today' : dayNames[d.getDay()];
        const fullLabel = d.toLocaleDateString(undefined, {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
        });
        buckets.push({
          key: `d-${i}`,
          shortLabel,
          fullLabel,
          startMs: bStart,
          endMs: bEnd,
          counts: { beginner: 0, intermediate: 0, advanced: 0, expert: 0 },
          total: 0,
          avgV: null,
        });
      }
    } else if (timeframe === 'month') {
      // 5 weekly buckets (35 days / ~5 weeks ending today)
      const numWeeks = 5;
      const weekMs = 7 * dayMs;
      windowStartMs = todayEnd - numWeeks * weekMs + 1;
      prevWindowEndMs = windowStartMs - 1;
      prevWindowStartMs = prevWindowEndMs - numWeeks * weekMs + 1;

      for (let i = numWeeks - 1; i >= 0; i--) {
        const bEnd = todayEnd - i * weekMs;
        const bStart = bEnd - weekMs + 1;
        const dStart = new Date(bStart);
        const dEnd = new Date(bEnd);
        const shortLabel =
          i === 0
            ? 'This wk'
            : `${dStart.getMonth() + 1}/${dStart.getDate()}`;
        const fullLabel = `${dStart.toLocaleDateString(undefined, {
          month: 'short',
          day: 'numeric',
        })} – ${dEnd.toLocaleDateString(undefined, {
          month: 'short',
          day: 'numeric',
        })}`;
        buckets.push({
          key: `w-${i}`,
          shortLabel,
          fullLabel,
          startMs: bStart,
          endMs: bEnd,
          counts: { beginner: 0, intermediate: 0, advanced: 0, expert: 0 },
          total: 0,
          avgV: null,
        });
      }
    } else {
      // 12 monthly buckets ending in current month
      const curYear = now.getFullYear();
      const curMonth = now.getMonth();
      const firstBucketDate = new Date(curYear, curMonth - 11, 1, 0, 0, 0, 0);
      windowStartMs = firstBucketDate.getTime();
      const prevYearStart = new Date(curYear, curMonth - 23, 1, 0, 0, 0, 0);
      prevWindowStartMs = prevYearStart.getTime();
      prevWindowEndMs = windowStartMs - 1;

      const monthNames = [
        'Jan',
        'Feb',
        'Mar',
        'Apr',
        'May',
        'Jun',
        'Jul',
        'Aug',
        'Sep',
        'Oct',
        'Nov',
        'Dec',
      ];
      for (let i = 11; i >= 0; i--) {
        const mStart = new Date(curYear, curMonth - i, 1, 0, 0, 0, 0);
        const mEnd = new Date(curYear, curMonth - i + 1, 0, 23, 59, 59, 999);
        const mIdx = mStart.getMonth();
        buckets.push({
          key: `m-${i}`,
          shortLabel: monthNames[mIdx],
          fullLabel: `${monthNames[mIdx]} ${mStart.getFullYear()}`,
          startMs: mStart.getTime(),
          endMs: mEnd.getTime(),
          counts: { beginner: 0, intermediate: 0, advanced: 0, expert: 0 },
          total: 0,
          avgV: null,
        });
      }
    }

    const bucketVSum = buckets.map(() => 0);
    const currentWindowSends: LoggedSend[] = [];
    const prevWindowSends: LoggedSend[] = [];

    for (const send of safeSends) {
      const ts = new Date(send.climbed_date).getTime();
      if (Number.isNaN(ts)) continue;

      if (ts >= windowStartMs && ts <= todayEnd) {
        currentWindowSends.push(send);
        for (let b = 0; b < buckets.length; b++) {
          if (ts >= buckets[b].startMs && ts <= buckets[b].endMs) {
            const tier = normalizeDifficulty(send.difficulty);
            buckets[b].counts[tier] += 1;
            buckets[b].total += 1;
            bucketVSum[b] += getEffectiveVGrade(send);
            break;
          }
        }
      } else if (ts >= prevWindowStartMs && ts <= prevWindowEndMs) {
        prevWindowSends.push(send);
      }
    }

    buckets.forEach((b, idx) => {
      if (b.total > 0) {
        b.avgV = Number((bucketVSum[idx] / b.total).toFixed(1));
      }
    });

    const totalCompleted = currentWindowSends.length;
    const prevTotal = prevWindowSends.length;
    const volumeDelta = totalCompleted - prevTotal;
    const volumeGrowthPct =
      prevTotal > 0 ? Math.round(((totalCompleted - prevTotal) / prevTotal) * 100) : null;

    // Difficulty breakdown across current window
    const tierTotals: Record<DifficultyTier, number> = {
      beginner: 0,
      intermediate: 0,
      advanced: 0,
      expert: 0,
    };
    let vSum = 0;
    let peakV = 0;
    let attemptsSum = 0;
    let attemptsCount = 0;
    let flashCount = 0;

    currentWindowSends.forEach((send) => {
      const tier = normalizeDifficulty(send.difficulty);
      tierTotals[tier] += 1;
      const v = getEffectiveVGrade(send);
      vSum += v;
      if (v > peakV) peakV = v;
      if (typeof send.attempts === 'number' && send.attempts > 0) {
        attemptsSum += send.attempts;
        attemptsCount += 1;
        if (send.attempts === 1) flashCount += 1;
      }
    });

    const avgV = totalCompleted > 0 ? Number((vSum / totalCompleted).toFixed(1)) : null;

    // Grade progression delta: compare vs prior window if available, else second half vs first half of current window
    let vProgressionDelta: number | null = null;
    if (prevWindowSends.length > 0 && avgV !== null) {
      const prevVAvg =
        prevWindowSends.reduce((acc, s) => acc + getEffectiveVGrade(s), 0) /
        prevWindowSends.length;
      vProgressionDelta = Number((avgV - prevVAvg).toFixed(1));
    } else if (currentWindowSends.length >= 2) {
      // Current window sends are sorted newest-first or by date; sort oldest-first to compare early vs recent
      const chronological = [...currentWindowSends].sort(
        (a, b) => new Date(a.climbed_date).getTime() - new Date(b.climbed_date).getTime()
      );
      const mid = Math.floor(chronological.length / 2);
      const firstHalf = chronological.slice(0, mid);
      const secondHalf = chronological.slice(mid);
      const firstAvg =
        firstHalf.reduce((acc, s) => acc + getEffectiveVGrade(s), 0) / firstHalf.length;
      const secondAvg =
        secondHalf.reduce((acc, s) => acc + getEffectiveVGrade(s), 0) / secondHalf.length;
      vProgressionDelta = Number((secondAvg - firstAvg).toFixed(1));
    }

    const avgAttempts =
      attemptsCount > 0 ? Number((attemptsSum / attemptsCount).toFixed(1)) : null;
    const flashRatePct =
      attemptsCount > 0 ? Math.round((flashCount / attemptsCount) * 100) : null;

    const maxBucketTotal = Math.max(1, ...buckets.map((b) => b.total));

    return {
      buckets,
      maxBucketTotal,
      totalCompleted,
      prevTotal,
      volumeDelta,
      volumeGrowthPct,
      tierTotals,
      avgV,
      peakV: totalCompleted > 0 ? peakV : null,
      vProgressionDelta,
      avgAttempts,
      flashRatePct,
    };
  }, [safeSends, timeframe]);

  const handleSelectTimeframe = (next: AnalyticsTimeframe) => {
    if (next === timeframe) return;
    triggerSubtleHaptic();
    setTimeframe(next);
    setSelectedBucketIdx(null);
  };

  const selectedBucket =
    selectedBucketIdx !== null ? (analytics.buckets[selectedBucketIdx] ?? null) : null;

  const periodLabel =
    timeframe === 'week' ? 'past week' : timeframe === 'month' ? 'past month' : 'past year';

  return (
    <SectionCard>
      {/* Header Row + Timeframe Segmented Switcher */}
      <View style={styles.headerRow}>
        <View style={styles.headerTitleCol}>
          <Text style={[styles.eyebrow, { color: BrandColors.orange }]}>
            PERFORMANCE ANALYTICS
          </Text>
          <Text style={[styles.title, { color: palette.text }]}>Activity & Progression</Text>
        </View>

        <View
          style={[
            styles.segmentedControl,
            { backgroundColor: palette.backgroundElement, borderColor: palette.border },
          ]}>
          {(['week', 'month', 'year'] as const).map((tf) => {
            const active = timeframe === tf;
            return (
              <Pressable
                key={tf}
                onPress={() => handleSelectTimeframe(tf)}
                style={[
                  styles.segmentButton,
                  active && { backgroundColor: BrandColors.maroon },
                ]}>
                <Text
                  style={[
                    styles.segmentText,
                    { color: active ? '#FFFFFF' : palette.textSecondary },
                  ]}>
                  {tf === 'week' ? 'Week' : tf === 'month' ? 'Month' : 'Year'}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* 3 Progression & Volume KPI Tiles */}
      <View style={[styles.kpiRow, isCompact && { gap: 6 }]}>
        {/* Tile 1: Total Climbs + Volume Growth */}
        <View
          style={[
            styles.kpiCard,
            isCompact && styles.kpiCardCompact,
            { backgroundColor: palette.backgroundElement, borderColor: palette.border },
          ]}>
          <Text style={[styles.kpiLabel, { color: palette.textSecondary }]} numberOfLines={1}>
            COMPLETED
          </Text>
          <Text
            style={[styles.kpiValue, isCompact && styles.kpiValueCompact, { color: palette.text }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}>
            {analytics.totalCompleted}{' '}
            <Text style={[styles.kpiUnit, { color: palette.textSecondary }]}>
              {analytics.totalCompleted === 1 ? 'send' : 'sends'}
            </Text>
          </Text>
          <Text
            style={[
              styles.kpiDelta,
              {
                color:
                  analytics.volumeDelta > 0
                    ? '#2E9E5B'
                    : analytics.volumeDelta < 0
                      ? BrandColors.orange
                      : palette.textSecondary,
              },
            ]}>
            {analytics.volumeGrowthPct !== null
              ? `${analytics.volumeDelta >= 0 ? '▲ +' : '▼ '}${analytics.volumeGrowthPct}% vs prior`
              : analytics.volumeDelta > 0
                ? `▲ +${analytics.volumeDelta} vs prior ${timeframe}`
                : `In ${periodLabel}`}
          </Text>
        </View>

        {/* Tile 2: Grade Progression Growth */}
        <View
          style={[
            styles.kpiCard,
            isCompact && styles.kpiCardCompact,
            { backgroundColor: palette.backgroundElement, borderColor: palette.border },
          ]}>
          <Text style={[styles.kpiLabel, { color: palette.textSecondary }]} numberOfLines={1}>
            PROGRESSION
          </Text>
          <Text
            style={[styles.kpiValue, isCompact && styles.kpiValueCompact, { color: palette.text }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}>
            {analytics.avgV !== null ? `V${analytics.avgV}` : '–'}
            {analytics.peakV !== null && (
              <Text style={[styles.kpiUnit, { color: palette.textSecondary }]}>
                {' '}
                (max V{analytics.peakV})
              </Text>
            )}
          </Text>
          <Text
            style={[
              styles.kpiDelta,
              {
                color:
                  analytics.vProgressionDelta !== null && analytics.vProgressionDelta > 0
                    ? '#2E9E5B'
                    : analytics.vProgressionDelta !== null && analytics.vProgressionDelta < 0
                      ? BrandColors.orange
                      : palette.textSecondary,
              },
            ]}>
            {analytics.vProgressionDelta !== null
              ? `${analytics.vProgressionDelta >= 0 ? '▲ +' : '▼ '}${analytics.vProgressionDelta}V grade growth`
              : 'Log sends to track'}
          </Text>
        </View>

        {/* Tile 3: Efficiency / Flash Rate */}
        <View
          style={[
            styles.kpiCard,
            isCompact && styles.kpiCardCompact,
            { backgroundColor: palette.backgroundElement, borderColor: palette.border },
          ]}>
          <Text style={[styles.kpiLabel, { color: palette.textSecondary }]} numberOfLines={1}>
            EFFICIENCY
          </Text>
          <Text
            style={[styles.kpiValue, isCompact && styles.kpiValueCompact, { color: palette.text }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}>
            {analytics.flashRatePct !== null ? `${analytics.flashRatePct}%` : '–'}
            <Text style={[styles.kpiUnit, { color: palette.textSecondary }]}> flash</Text>
          </Text>
          <Text style={[styles.kpiDelta, { color: palette.textSecondary }]}>
            {analytics.avgAttempts !== null
              ? `Avg ${analytics.avgAttempts} ${analytics.avgAttempts === 1 ? 'try' : 'tries'}/send`
              : '1st-try send rate'}
          </Text>
        </View>
      </View>

      {/* Stacked Bar Graph Section */}
      <View
        style={[
          styles.chartBox,
          { backgroundColor: palette.backgroundElement, borderColor: palette.border },
        ]}>
        <View style={styles.chartHeaderRow}>
          <Text style={[styles.chartTitle, { color: palette.text }]}>
            SENDS BY {timeframe === 'week' ? 'DAY' : timeframe === 'month' ? 'WEEK' : 'MONTH'}
          </Text>
          <Text style={[styles.chartHint, { color: palette.textSecondary }]}>
            {selectedBucket
              ? `${selectedBucket.fullLabel} · ${selectedBucket.total} ${
                  selectedBucket.total === 1 ? 'send' : 'sends'
                }${selectedBucket.avgV !== null ? ` · Avg V${selectedBucket.avgV}` : ''}`
              : 'Tap any bar to inspect'}
          </Text>
        </View>

        {/* Selected bucket breakdown pill */}
        {selectedBucket && selectedBucket.total > 0 && (
          <View style={[styles.bucketDetailPill, { borderColor: palette.border }]}>
            {TIER_ORDER.map((tier) => {
              const count = selectedBucket.counts[tier];
              if (count === 0) return null;
              return (
                <View key={tier} style={styles.bucketDetailItem}>
                  <View
                    style={[
                      styles.legendDot,
                      { backgroundColor: DIFFICULTY_META[tier].color },
                    ]}
                  />
                  <Text style={[styles.bucketDetailText, { color: palette.text }]}>
                    {count} {DIFFICULTY_META[tier].shortLabel}
                  </Text>
                </View>
              );
            })}
          </View>
        )}

        {/* Plot Area */}
        <View style={[styles.barsRow, timeframe === 'year' && { gap: 2 }]}>
          {analytics.buckets.map((bucket, idx) => {
            const isSelected = selectedBucketIdx === idx;
            const heightRatio = bucket.total / analytics.maxBucketTotal;
            const totalBarHeight = Math.max(bucket.total > 0 ? 14 : 4, Math.round(heightRatio * 112));

            return (
              <Pressable
                key={bucket.key}
                onPress={() => {
                  triggerSubtleHaptic();
                  setSelectedBucketIdx((prev) => (prev === idx ? null : idx));
                }}
                style={styles.barColumn}>
                {/* Count & Avg V label above bar */}
                <Text
                  style={[
                    styles.barTopCount,
                    {
                      color: isSelected
                        ? BrandColors.orange
                        : bucket.total > 0
                          ? palette.text
                          : 'transparent',
                    },
                  ]}>
                  {bucket.total > 0 ? bucket.total : '0'}
                </Text>

                {/* Stacked Bar Track */}
                <View style={styles.barTrack}>
                  {bucket.total > 0 ? (
                    <Animated.View
                      style={[
                        styles.stackedBar,
                        {
                          height: growAnim.interpolate({
                            inputRange: [0, 1],
                            outputRange: [0, totalBarHeight],
                          }),
                          opacity: growAnim.interpolate({
                            inputRange: [0, 0.25, 1],
                            outputRange: [0.3, 1, 1],
                          }),
                          borderColor: isSelected ? palette.text : 'transparent',
                          borderWidth: isSelected ? 1.5 : 0,
                        },
                      ]}>
                      {[...TIER_ORDER].reverse().map((tier) => {
                        const c = bucket.counts[tier];
                        if (c <= 0) return null;
                        return (
                          <View
                            key={tier}
                            style={{
                              flex: c,
                              width: '100%',
                              backgroundColor: DIFFICULTY_META[tier].color,
                            }}
                          />
                        );
                      })}
                    </Animated.View>
                  ) : (
                    <View
                      style={[
                        styles.emptyBarStub,
                        { backgroundColor: palette.border },
                      ]}
                    />
                  )}
                </View>

                {/* X-Axis Bucket Label */}
                <Text
                  numberOfLines={1}
                  style={[
                    styles.barAxisLabel,
                    {
                      color: isSelected ? BrandColors.orange : palette.textSecondary,
                      fontWeight: isSelected ? '800' : '600',
                    },
                  ]}>
                  {timeframe === 'year' && isCompact
                    ? bucket.shortLabel.charAt(0)
                    : bucket.shortLabel}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Difficulty Breakdown Bar + 2x2 Tier Grid */}
      <View style={styles.breakdownSection}>
        <View style={styles.breakdownHeaderRow}>
          <Text style={[styles.chartTitle, { color: palette.text }]}>
            DIFFICULTY BREAKDOWN
          </Text>
          <Text style={[styles.chartHint, { color: palette.textSecondary }]}>
            {analytics.totalCompleted} total in {periodLabel}
          </Text>
        </View>

        {/* Proportional Horizontal Distribution Bar */}
        <View
          style={[
            styles.distributionBar,
            { backgroundColor: palette.backgroundElement, borderColor: palette.border },
          ]}>
          {analytics.totalCompleted > 0 ? (
            <Animated.View
              style={{
                flexDirection: 'row',
                height: '100%',
                width: growAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: ['0%', '100%'],
                }),
              }}>
              {TIER_ORDER.map((tier) => {
                const count = analytics.tierTotals[tier];
                if (count <= 0) return null;
                return (
                  <View
                    key={tier}
                    style={{
                      flex: count,
                      height: '100%',
                      backgroundColor: DIFFICULTY_META[tier].color,
                    }}
                  />
                );
              })}
            </Animated.View>
          ) : (
            <View style={[styles.emptyDistFill, { backgroundColor: palette.border }]} />
          )}
        </View>

        {/* 2x2 Difficulty Stat Pills */}
        <View style={styles.tierGrid}>
          {TIER_ORDER.map((tier) => {
            const meta = DIFFICULTY_META[tier];
            const count = analytics.tierTotals[tier];
            const pct =
              analytics.totalCompleted > 0
                ? Math.round((count / analytics.totalCompleted) * 100)
                : 0;
            return (
              <View
                key={tier}
                style={[
                  styles.tierChip,
                  { backgroundColor: palette.backgroundElement, borderColor: palette.border },
                ]}>
                <View style={styles.tierChipLeft}>
                  <View style={[styles.legendDot, { backgroundColor: meta.color }]} />
                  <Text style={[styles.tierName, { color: palette.text }]}>{meta.label}</Text>
                </View>
                <Text style={[styles.tierStats, { color: palette.textSecondary }]}>
                  <Text style={[styles.tierCount, { color: palette.text }]}>{count}</Text> ({pct}%)
                </Text>
              </View>
            );
          })}
        </View>
      </View>
    </SectionCard>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerTitleCol: {
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 150,
    gap: 2,
  },
  eyebrow: {
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
  },
  segmentedControl: {
    flexDirection: 'row',
    flexShrink: 0,
    borderRadius: 8,
    borderWidth: 1,
    padding: 2,
    gap: 2,
  },
  segmentButton: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 6,
  },
  segmentText: {
    fontSize: 11,
    fontWeight: '700',
  },
  kpiRow: {
    flexDirection: 'row',
    gap: 8,
  },
  kpiCard: {
    flex: 1,
    minWidth: 0,
    borderRadius: 10,
    borderWidth: 1,
    paddingVertical: 9,
    paddingHorizontal: 9,
    gap: 3,
  },
  kpiCardCompact: {
    paddingVertical: 8,
    paddingHorizontal: 7,
  },
  kpiLabel: {
    fontFamily: Fonts.mono,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.7,
  },
  kpiValue: {
    fontSize: 16,
    fontWeight: '800',
  },
  kpiValueCompact: {
    fontSize: 14,
  },
  kpiUnit: {
    fontSize: 11,
    fontWeight: '600',
  },
  kpiDelta: {
    fontSize: 10,
    fontWeight: '700',
  },
  chartBox: {
    borderRadius: 10,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  chartHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  chartTitle: {
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  chartHint: {
    fontSize: 11,
    fontWeight: '600',
  },
  bucketDetailPill: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
    paddingBottom: 4,
    borderBottomWidth: 1,
  },
  bucketDetailItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  bucketDetailText: {
    fontSize: 11,
    fontWeight: '700',
  },
  barsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    height: 150,
    paddingTop: 8,
    gap: 4,
  },
  barColumn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
    height: '100%',
    gap: 4,
  },
  barTopCount: {
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: '700',
  },
  barTrack: {
    flex: 1,
    width: '100%',
    maxWidth: 26,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  stackedBar: {
    width: '100%',
    borderRadius: 5,
    overflow: 'hidden',
    flexDirection: 'column',
  },
  emptyBarStub: {
    width: '100%',
    height: 4,
    borderRadius: 2,
    opacity: 0.5,
  },
  barAxisLabel: {
    fontSize: 9,
    textAlign: 'center',
  },
  breakdownSection: {
    gap: 8,
  },
  breakdownHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  distributionBar: {
    height: 12,
    borderRadius: 6,
    borderWidth: 1,
    overflow: 'hidden',
    flexDirection: 'row',
  },
  emptyDistFill: {
    flex: 1,
    opacity: 0.3,
  },
  tierGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  tierChip: {
    flexBasis: '46%',
    minWidth: 120,
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 9,
    borderRadius: 8,
    borderWidth: 1,
  },
  tierChipLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  tierName: {
    fontSize: 12,
    fontWeight: '700',
  },
  tierStats: {
    fontSize: 12,
    fontWeight: '600',
  },
  tierCount: {
    fontWeight: '800',
  },
});
