/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://unistyl.es/), etc.
 */

import '@/global.css';

import { Platform } from 'react-native';

export const BrandColors = {
  maroon: '#861F41',
  maroonDark: '#63152F',
  crimson: '#A61C3C',
  orange: '#E5751F',
  orangePressed: '#C85E12',
  orangeMuted: 'rgba(229, 117, 31, 0.14)',
  maroonMuted: 'rgba(134, 31, 65, 0.10)',
  error: '#C92A2A',
  errorBgLight: '#FFF5F5',
  errorBgDark: '#2A1215',
  success: '#2B8A3E',
} as const;

export const Colors = {
  light: {
    text: '#181313',
    background: '#FAF7F4',
    backgroundElement: '#F1ECE6',
    backgroundSelected: '#E5DDD5',
    textSecondary: '#6E635F',
    surface: '#FFFFFF',
    border: '#E4DCD5',
    inputBg: '#FCFBF9',
  },
  dark: {
    text: '#F7F3EF',
    background: '#110E0E',
    backgroundElement: '#1B1616',
    backgroundSelected: '#282020',
    textSecondary: '#A39691',
    surface: '#181313',
    border: '#2D2424',
    inputBg: '#141010',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
