import { useWindowDimensions } from 'react-native';

export interface ResponsiveMetrics {
  width: number;
  height: number;
  /** Narrow phones such as iPhone SE, iPhone mini, or 360px Android devices */
  isCompact: boolean;
  /** Shorter viewports such as iPhone SE or mobile browser with toolbars visible */
  isShort: boolean;
  /** Tablets and desktop browsers */
  isWide: boolean;
  horizontalPadding: number;
  cardPadding: number;
}

export function useResponsive(): ResponsiveMetrics {
  const { width, height } = useWindowDimensions();
  const isCompact = width < 380;
  const isShort = height < 700;
  const isWide = width >= 540;

  return {
    width,
    height,
    isCompact,
    isShort,
    isWide,
    horizontalPadding: isCompact ? 14 : 20,
    cardPadding: isCompact ? 14 : 18,
  };
}
