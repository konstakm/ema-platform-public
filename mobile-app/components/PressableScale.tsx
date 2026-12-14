import React, { useState } from 'react';
import {
  Platform,
  Pressable,
  View,
  type PressableProps,
  type StyleProp,
  type TextProps,
  type ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { EASE_OUT } from '../constants/motion';
import { Text } from './AppText';

const IS_WEB = Platform.OS === 'web';
const PRESS_IN_MS = 90;
const PRESS_OUT_MS = 160;
const COLOR_MS = 150;
const EASE_OUT_CSS = 'cubic-bezier(0.23, 1, 0.32, 1)';

export interface PressableScaleProps extends Omit<PressableProps, 'style'> {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  scaleTo?: number;
  translateYTo?: number;
  /** Fade background and border colors (150ms `ease`) when they change, e.g. on selection. */
  animateColors?: boolean;
}

/**
 * Tactile physical press wrapper (emil-design-eng + animate-expo):
 * - 90ms press-in, 160ms release on EASE_OUT: feedback lands on touch-down, release settles
 * - Subtle 0.97 scale + 1.5px press-down depth
 * - Native: Reanimated on the UI thread. Web: a CSS transition on a plain View, because
 *   Reanimated runs on the web main thread and a press often starts a navigation.
 * - Respects system reduced-motion setting (opacity dip instead of movement)
 */
export function PressableScale({
  children,
  style,
  contentStyle,
  scaleTo = 0.97,
  translateYTo = 1.5,
  animateColors = false,
  disabled,
  onPressIn,
  onPressOut,
  hitSlop = 6,
  pressRetentionOffset = 16,
  ...rest
}: PressableScaleProps) {
  const reduced = useReducedMotion();
  const pressed = useSharedValue(0);
  const [webPressed, setWebPressed] = useState(false);

  const animatedStyle = useAnimatedStyle(() => {
    const p = pressed.get();
    if (reduced) {
      return {
        opacity: 1 - p * 0.14,
      };
    }
    return {
      transform: [
        { translateY: p * translateYTo },
        { scale: 1 - p * (1 - scaleTo) },
      ],
    };
  });

  let motionStyle: any;
  if (IS_WEB) {
    const pressMs = `${webPressed ? PRESS_IN_MS : PRESS_OUT_MS}ms`;
    motionStyle = {
      // Always the same transform list, so the browser interpolates between the two states.
      transform:
        reduced || !webPressed
          ? [{ translateY: 0 }, { scale: 1 }]
          : [{ translateY: translateYTo }, { scale: scaleTo }],
      opacity: reduced && webPressed ? 0.86 : 1,
      transitionProperty: animateColors
        ? 'transform, opacity, background-color, border-color'
        : 'transform, opacity',
      transitionDuration: animateColors
        ? `${pressMs}, ${pressMs}, ${COLOR_MS}ms, ${COLOR_MS}ms`
        : `${pressMs}, ${pressMs}`,
      transitionTimingFunction: animateColors
        ? `${EASE_OUT_CSS}, ${EASE_OUT_CSS}, ease, ease`
        : `${EASE_OUT_CSS}, ${EASE_OUT_CSS}`,
    };
  } else {
    motionStyle = [
      animatedStyle,
      // Reanimated 4 CSS transition: only colors, so it never touches the animated transform.
      animateColors
        ? {
            transitionProperty: ['backgroundColor', 'borderColor'],
            transitionDuration: COLOR_MS,
            transitionTimingFunction: 'ease',
          }
        : null,
    ];
  }

  const Content: React.ElementType = IS_WEB ? View : Animated.View;

  return (
    <Pressable
      disabled={disabled}
      hitSlop={hitSlop}
      pressRetentionOffset={pressRetentionOffset}
      onPressIn={(e) => {
        if (IS_WEB) setWebPressed(true);
        else pressed.set(withTiming(1, { duration: PRESS_IN_MS, easing: EASE_OUT }));
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        if (IS_WEB) setWebPressed(false);
        else pressed.set(withTiming(0, { duration: PRESS_OUT_MS, easing: EASE_OUT }));
        onPressOut?.(e);
      }}
      style={[
        IS_WEB ? ({ cursor: disabled ? 'not-allowed' : 'pointer' } as any) : null,
        style,
      ]}
      {...rest}
    >
      <Content style={[contentStyle, motionStyle]}>{children}</Content>
    </Pressable>
  );
}

/**
 * Text whose color fades (150ms `ease`) with a PressableScale using `animateColors`, so a
 * label never flips to white while its background is still fading to dark.
 */
export function ColorFadeText({ style, ...rest }: TextProps) {
  if (IS_WEB) {
    return (
      <Text
        {...rest}
        style={[
          style,
          {
            transitionProperty: 'color',
            transitionDuration: `${COLOR_MS}ms`,
            transitionTimingFunction: 'ease',
          } as any,
        ]}
      />
    );
  }
  return (
    <Animated.Text
      {...rest}
      style={[
        style,
        {
          transitionProperty: 'color',
          transitionDuration: COLOR_MS,
          transitionTimingFunction: 'ease',
        } as any,
      ]}
    />
  );
}
