import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useLayout } from '../hooks/useLayout';

interface ContainerProps {
  children: React.ReactNode;
  style?: object;
}

/**
 * Centers content to a max width on tablets/iPads.
 * On phones renders children without modification.
 */
export function Container({ children, style }: ContainerProps) {
  const { isTablet, contentWidth } = useLayout();

  if (!isTablet) {
    return <View style={[{ flex: 1 }, style]}>{children}</View>;
  }

  return (
    <View style={[styles.outer, style]}>
      <View style={[styles.inner, { width: contentWidth }]}>
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    flex: 1,
    alignItems: 'center',
  },
  inner: {
    flex: 1,
  },
});
