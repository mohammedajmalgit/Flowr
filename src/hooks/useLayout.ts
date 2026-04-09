import { useWindowDimensions } from 'react-native';

const TABLET_BREAKPOINT = 600;
const MAX_CONTENT_WIDTH = 560;

export function useLayout() {
  const { width } = useWindowDimensions();
  const isTablet = width >= TABLET_BREAKPOINT;
  // Centered container width for tablets
  const contentWidth = isTablet ? Math.min(width - 48, MAX_CONTENT_WIDTH) : width;
  return { width, isTablet, contentWidth };
}
