import { useColorScheme } from 'react-native';
import { Colors } from './colors';

export { Colors };

export function useTheme() {
  const scheme = useColorScheme() ?? 'light';
  const isDark = scheme === 'dark';
  return {
    ...(isDark ? Colors.dark : Colors.light),
    isDark,
    colors: Colors,
  };
}
