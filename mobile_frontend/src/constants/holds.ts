import { BrandColors } from '@/constants/theme';

/** Display colors for the hold colors used on the wall. */
export const HOLD_COLOR_MAP: Record<string, string> = {
  blue: '#1E6BB8',
  orange: '#D9531E',
  green: '#23864C',
  yellow: '#E0A800',
  red: '#C92A2A',
  purple: '#6741D9',
  pink: '#D6336C',
  black: '#212529',
  white: '#ADB5BD',
  maroon: '#861F41',
};

export function resolveHoldColor(colorName: string): string {
  const normalized = colorName.trim().toLowerCase();
  return HOLD_COLOR_MAP[normalized] ?? BrandColors.orange;
}
