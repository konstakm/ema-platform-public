import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { BRAND } from '../constants/brand';
import { EASE_OUT } from '../constants/motion';

interface ProgressBarProps {
  /** Filled share, 0 to 1. */
  ratio: number;
  trackColor: string;
  fillColor: string;
  /** Length of the fill animation in ms. */
  duration?: number;
  /** Drawn inside the fill, e.g. a gradient; receives the measured track width. */
  renderFill?: (trackWidth: number) => React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

/**
 * Thin pill-shaped progress bar. The fill is full-width and slides in with
 * translateX (composite-only), not width, starting empty on first layout.
 */
export function ProgressBar({
  ratio,
  trackColor,
  fillColor,
  duration = 200,
  renderFill,
  style,
}: ProgressBarProps) {
  const reduced = useReducedMotion();
  const [trackWidth, setTrackWidth] = useState(0);
  const x = useSharedValue(0);
  const primed = useRef(false);
  const clamped = Math.max(0, Math.min(1, ratio));

  useEffect(() => {
    if (trackWidth <= 0) return;
    const targetX = -trackWidth * (1 - clamped);
    if (!primed.current) {
      // First measurement: start empty, like the old width animation from 0.
      x.set(-trackWidth);
      primed.current = true;
    }
    if (reduced) {
      x.set(targetX);
    } else {
      x.set(withTiming(targetX, { duration, easing: EASE_OUT }));
    }
  }, [clamped, duration, reduced, trackWidth, x]);

  const fillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }],
  }));

  return (
    <View
      onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
      style={[styles.track, { backgroundColor: trackColor }, style]}
    >
      <Animated.View
        style={[
          styles.fill,
          // Hidden until the track is measured, so a full bar never flashes.
          { backgroundColor: fillColor, opacity: trackWidth > 0 ? 1 : 0 },
          fillStyle,
        ]}
      >
        {renderFill?.(trackWidth)}
      </Animated.View>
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
    right: 0,
    borderRadius: BRAND.radius.pill,
    overflow: 'hidden',
  },
});
