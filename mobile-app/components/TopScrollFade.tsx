import React, { useId } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTenantTheme } from '../constants/ThemeContext';

/**
 * Apple Scroll Edge Effect:
 * Soft progressive top fade + subtle frost (on Web) so scrolling content never
 * clips with a harsh horizontal razor edge under the status bar.
 */
export function TopScrollFade() {
  const { colors } = useTenantTheme();
  const insets = useSafeAreaInsets();
  const gradId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const height = Math.max(insets.top, 14) + 28;

  if (Platform.OS === 'web') {
    return (
      <View
        pointerEvents="none"
        {...({ className: 'ema-top-scroll-fade' } as any)}
        style={[
          styles.fade,
          {
            height,
            backgroundImage: `linear-gradient(to bottom, ${colors.canvas} 0%, ${colors.chromeBg} 56%, transparent 100%)`,
          } as any,
        ]}
      />
    );
  }

  return (
    <View pointerEvents="none" style={[styles.fade, { height }]}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={colors.canvas} stopOpacity="1" />
            <Stop offset="0.58" stopColor={colors.canvas} stopOpacity="0.86" />
            <Stop offset="1" stopColor={colors.canvas} stopOpacity="0" />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${gradId})`} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  fade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
  },
});
