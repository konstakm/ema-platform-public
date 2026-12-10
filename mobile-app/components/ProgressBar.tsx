import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { BRAND } from '../constants/brand';
import { useTenantTheme } from '../constants/ThemeContext';
import { EASE_OUT } from '../constants/motion';

/** Thin progress bar. `ratio` is 0–1; the fill eases to it unless motion is reduced. */
export function ProgressBar({ ratio, duration = 200 }: { ratio: number; duration?: number }) {
  const { colors } = useTenantTheme();
  const reduced = useReducedMotion();
  const [trackWidth, setTrackWidth] = useState(0);
  const fillWidth = useSharedValue(0);

  useEffect(() => {
    const target = trackWidth * Math.max(0, Math.min(1, ratio));
    fillWidth.set(reduced ? target : withTiming(target, { duration, easing: EASE_OUT }));
  }, [ratio, trackWidth, reduced, duration, fillWidth]);

  const fillStyle = useAnimatedStyle(() => ({ width: fillWidth.get() }));

  return (
    <View
      onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
      style={[styles.track, { backgroundColor: colors.border }]}
    >
      <Animated.View style={[styles.fill, { backgroundColor: colors.sageDeep }, fillStyle]} />
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    height: 4,
    borderRadius: BRAND.radius.pill,
    overflow: 'hidden',
    position: 'relative',
  },
  fill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    borderRadius: BRAND.radius.pill,
  },
});
