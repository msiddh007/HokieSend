import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { climbLabel } from '@/components/social/post-card';
import { resolveHoldColor } from '@/constants/holds';
import { BrandColors } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { ClimbRoute } from '@/types';

interface ClimbChipsProps {
  routes: ClimbRoute[];
  selected: number | null;
  onSelect: (routeId: number | null) => void;
  /** Adds a leading chip that clears the selection. */
  allowAll?: boolean;
  allLabel?: string;
}

/** Horizontally scrolling climb picker, used for the feed's climb filter and the post composer. */
export function ClimbChips({ routes, selected, onSelect, allowAll, allLabel }: ClimbChipsProps) {
  const palette = useTheme();

  const chipStyle = (active: boolean) =>
    active
      ? { backgroundColor: BrandColors.maroon, borderColor: BrandColors.maroon }
      : { backgroundColor: palette.surface, borderColor: palette.border };

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
      {allowAll && (
        <Pressable onPress={() => onSelect(null)} style={[styles.chip, chipStyle(selected === null)]}>
          <Text style={[styles.chipText, { color: selected === null ? '#FFFFFF' : palette.text }]}>
            {allLabel ?? 'All'}
          </Text>
        </Pressable>
      )}
      {routes.map((route) => {
        const active = selected === route.route_id;
        return (
          <Pressable
            key={route.route_id}
            onPress={() => onSelect(route.route_id)}
            style={[styles.chip, chipStyle(active)]}>
            <View style={[styles.chipDot, { backgroundColor: resolveHoldColor(route.color) }]} />
            <Text style={[styles.chipText, { color: active ? '#FFFFFF' : palette.text }]}>
              {climbLabel(route)}
              {route.wall_section ? ` · ${route.wall_section}` : ''}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  chips: {
    gap: 8,
    paddingVertical: 2,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 18,
    borderWidth: 1,
  },
  chipDot: {
    width: 10,
    height: 10,
    borderRadius: 3,
    transform: [{ rotate: '12deg' }],
  },
  chipText: {
    fontSize: 13,
    fontWeight: '700',
  },
});
