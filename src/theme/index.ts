import { useColorScheme } from 'react-native';
import { useContext } from 'react';
import { Colors } from './colors';
import { SettingsContext } from '../context/SettingsContext';

export { Colors };

export function useTheme() {
  const scheme = useColorScheme() ?? 'light';
  const { theme } = useContext(SettingsContext);
  const isDark = theme === 'system' ? scheme === 'dark' : theme === 'dark';
  return {
    ...(isDark ? Colors.dark : Colors.light),
    isDark,
    colors: Colors,
  };
}
