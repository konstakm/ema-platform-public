import React from 'react';
import {
  Platform,
  Pressable,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { EASE_OUT } from '../constants/motion';

export interface PressableScaleProps extends Omit<PressableProps, 'style'> {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
}

/**
 * Tactile physical press wrapper (emil-design-eng + animate-expo):
 * - 90ms press-in, 160ms release on EASE_OUT
 * - Subtle 0.97 scale + 1.5px press-down depth
 * - Respects system reduced-motion setting
 */
export function PressableScale({
  children,
  style,
  contentStyle,
  disabled,
  onPressIn,
  onPressOut,
  hitSlop = 6,
  pressRetentionOffset = 16,
  ...rest
}: PressableScaleProps) {
  const reduced = useReducedMotion();
  const pressed = useSharedValue(0);

  const animatedStyle = useAnimatedStyle(() => {
    const p = pressed.get();
    if (reduced) {
      return {
        opacity: 1 - p * 0.14,
      };
    }
    return {
      transform: [
        { translateY: p * 1.5 },
        { scale: 1 - p * 0.03 },
      ],
    };
  });

  return (
    <Pressable
      disabled={disabled}
      hitSlop={hitSlop}
      pressRetentionOffset={pressRetentionOffset}
      onPressIn={(e) => {
        pressed.set(withTiming(1, { duration: 90, easing: EASE_OUT }));
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        pressed.set(withTiming(0, { duration: 160, easing: EASE_OUT }));
        onPressOut?.(e);
      }}
      style={[
        Platform.OS === 'web' ? ({ cursor: disabled ? 'not-allowed' : 'pointer' } as any) : null,
        style,
      ]}
      {...rest}
    >
      <Animated.View style={[contentStyle, animatedStyle]}>{children}</Animated.View>
    </Pressable>
  );
}
