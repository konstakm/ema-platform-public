import React, { useEffect, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import * as Haptics from '../utils/haptics';
import { BRAND } from '../constants/brand';
import { useTenantTheme } from '../constants/ThemeContext';
import { EASE_OUT } from '../constants/motion';
import { Text } from './AppText';
import { PressableScale } from './PressableScale';

interface SegmentOption<T extends string> {
  key: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  options: readonly [SegmentOption<T>, SegmentOption<T>];
  value: T;
  onChange: (next: T) => void;
}

/**
 * Smooth 2-option GPU-sliding Segmented Pill (240ms EASE_OUT):
 * Updates only the list state without unmounting headers or hero cards.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
}: SegmentedControlProps<T>) {
  const { colors } = useTenantTheme();
  const reduced = useReducedMotion();
  const [trackWidth, setTrackWidth] = useState(0);

  const activeIdx = options[1].key === value ? 1 : 0;
  const halfWidth = trackWidth > 0 ? trackWidth / 2 : 0;
  const pillX = useSharedValue(0);

  useEffect(() => {
    if (halfWidth <= 0) return;
    const nextX = activeIdx * halfWidth;
    if (reduced) {
      pillX.set(nextX);
    } else {
      pillX.set(withTiming(nextX, { duration: 200, easing: EASE_OUT }));
    }
  }, [activeIdx, halfWidth, pillX, reduced]);

  const pillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: pillX.get() }],
  }));

  return (
    <View
      accessibilityRole="tablist"
      style={[
        styles.outer,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
        },
      ]}
    >
      <View
        style={styles.track}
        onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
      >
        {halfWidth > 0 ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.pill,
              {
                width: halfWidth,
                backgroundColor: colors.ink,
              },
              pillStyle,
            ]}
          />
        ) : null}

        {options.map((opt) => {
          const selected = opt.key === value;
          return (
            <PressableScale
              key={opt.key}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              aria-selected={selected}
              hitSlop={0}
              scaleTo={0.96}
              translateYTo={0}
              contentStyle={{ maxWidth: '100%' }}
              onPress={() => {
                if (!selected) {
                  if (Platform.OS !== 'web') {
                    Haptics.selectionAsync();
                  }
                  onChange(opt.key);
                }
              }}
              style={styles.btn}
            >
              <Text
                numberOfLines={1}
                style={[
                  styles.label,
                  {
                    color: selected ? colors.onPrimary : colors.inkMuted,
                    fontVariant: ['tabular-nums'],
                  },
                ]}
              >
                {opt.label}
              </Text>
            </PressableScale>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    borderRadius: BRAND.radius.pill,
    borderWidth: 1,
    padding: 4,
  },
  track: {
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
  },
  pill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    borderRadius: BRAND.radius.pill,
  },
  btn: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: BRAND.space[3],
    borderRadius: BRAND.radius.pill,
  },
  label: {
    fontSize: BRAND.fontSize.md,
    fontWeight: '600',
  },
});
