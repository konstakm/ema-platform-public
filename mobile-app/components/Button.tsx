import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, View } from 'react-native';
import type { PressableProps, StyleProp, ViewStyle } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { Feather } from '@expo/vector-icons';
import { BRAND } from '../constants/brand';
import { useTenantTheme } from '../constants/ThemeContext';
import { EASE_OUT } from '../constants/motion';
import { Text } from './AppText';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'terracotta' | 'danger';
export type ButtonSize = 'md' | 'sm';
export type ButtonSubmitState = 'idle' | 'sending' | 'sent';

interface ButtonProps extends Omit<PressableProps, 'style' | 'children'> {
  label: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  submitState?: ButtonSubmitState;
  sendingLabel?: string;
  sentLabel?: string;
  showArrow?: boolean;
  icon?: keyof typeof Feather.glyphMap;
  /** Icon placement relative to the label. */
  iconPosition?: 'start' | 'end';
  style?: StyleProp<ViewStyle>;
}

/**
 * Flagship participant button:
 * - Pill-shaped, 54px (md) or 44px (sm) touch target
 * - 90ms press-in / 160ms EASE_OUT release with directional arrow nudge
 * - Zero-width-shift `idle -> sending -> sent` crossfade
 */
export function Button({
  label,
  variant = 'primary',
  size = 'md',
  loading = false,
  submitState = 'idle',
  sendingLabel = 'Sending…',
  sentLabel = 'Sent ✓',
  showArrow = false,
  icon,
  iconPosition = 'end',
  disabled,
  style,
  onPressIn,
  onPressOut,
  ...rest
}: ButtonProps) {
  const { colors } = useTenantTheme();
  const reduced = useReducedMotion();
  const press = useSharedValue(0);
  const labelTransition = useSharedValue(1);
  // Web: press feedback is a CSS transition (Reanimated runs on the web main thread).
  const [webPressed, setWebPressed] = useState(false);

  const effectiveState: ButtonSubmitState =
    submitState !== 'idle' ? submitState : loading ? 'sending' : 'idle';

  // Crossfade the label only when the submit state changes, never on mount: otherwise every
  // button on a new screen would fade in. Dip from the current value instead of jumping to it.
  const prevStateRef = useRef(effectiveState);
  useEffect(() => {
    if (prevStateRef.current === effectiveState) return;
    prevStateRef.current = effectiveState;
    if (reduced) return;
    labelTransition.set(
      withSequence(
        withTiming(0.6, { duration: 60, easing: EASE_OUT }),
        withTiming(1, { duration: 160, easing: EASE_OUT })
      )
    );
  }, [effectiveState, labelTransition, reduced]);

  const palette: Record<ButtonVariant, { bg: string; fg: string; border: string }> = {
    primary: { bg: colors.ink, fg: colors.onPrimary, border: colors.ink },
    secondary: { bg: colors.surface, fg: colors.ink, border: colors.border },
    ghost: { bg: 'transparent', fg: colors.inkSecondary, border: 'transparent' },
    terracotta: { bg: colors.warm, fg: colors.onWarm, border: colors.warm },
    danger: { bg: colors.dangerBg, fg: colors.danger, border: 'transparent' },
  };

  const c =
    effectiveState === 'sent'
      ? { bg: colors.sageDeep, fg: colors.checkboxTick, border: colors.sageDeep }
      : palette[variant];

  const inactive = Boolean(disabled || effectiveState !== 'idle');

  const containerAnimStyle = useAnimatedStyle(() => {
    const p = press.get();
    if (reduced) {
      return { opacity: disabled && effectiveState === 'idle' ? 0.38 : 1 - p * 0.12 };
    }
    return {
      opacity: disabled && effectiveState === 'idle' ? 0.38 : 1,
      transform: [
        { translateY: p * 1.5 },
        { scale: 1 - p * 0.03 },
      ],
    };
  });

  const arrowAnimStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: reduced ? 0 : press.get() * 3 }],
  }));

  const disabledOpacity = disabled && effectiveState === 'idle' ? 0.38 : 1;
  const webPressMs = `${webPressed ? 90 : 160}ms`;
  const webContainerStyle = {
    opacity: reduced && webPressed ? disabledOpacity * 0.88 : disabledOpacity,
    transform:
      reduced || !webPressed
        ? [{ translateY: 0 }, { scale: 1 }]
        : [{ translateY: 1.5 }, { scale: 0.97 }],
    // The 'sent' state turns the button blue: fade that color change too.
    transitionProperty: 'transform, opacity, background-color, border-color',
    transitionDuration: `${webPressMs}, ${webPressMs}, 150ms, 150ms`,
    transitionTimingFunction:
      'cubic-bezier(0.23, 1, 0.32, 1), cubic-bezier(0.23, 1, 0.32, 1), ease, ease',
  } as any;
  const nativeColorTransition = {
    transitionProperty: ['backgroundColor', 'borderColor'],
    transitionDuration: 150,
    transitionTimingFunction: 'ease',
  } as any;
  const webArrowStyle = {
    transform: [{ translateX: reduced || !webPressed ? 0 : 3 }],
    transitionProperty: 'transform',
    transitionDuration: webPressMs,
    transitionTimingFunction: 'cubic-bezier(0.23, 1, 0.32, 1)',
  } as any;
  const isWeb = Platform.OS === 'web';
  const Container: React.ElementType = isWeb ? View : Animated.View;
  const ArrowWrap: React.ElementType = isWeb ? View : Animated.View;

  const contentAnimStyle = useAnimatedStyle(() => {
    const t = labelTransition.get();
    return {
      opacity: t,
      transform: [{ scale: reduced ? 1 : 0.985 + 0.015 * t }],
    };
  });

  const iconEl = icon ? <Feather name={icon} size={size === 'sm' ? 15 : 17} color={c.fg} /> : null;
  const activeText =
    effectiveState === 'sending' ? sendingLabel : effectiveState === 'sent' ? sentLabel : label;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={activeText}
      accessibilityState={{ disabled: inactive, busy: effectiveState === 'sending' }}
      disabled={inactive}
      pressRetentionOffset={16}
      onPressIn={(e) => {
        if (!inactive) {
          if (isWeb) setWebPressed(true);
          else press.set(withTiming(1, { duration: 90, easing: EASE_OUT }));
        }
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        if (isWeb) setWebPressed(false);
        else press.set(withTiming(0, { duration: 160, easing: EASE_OUT }));
        onPressOut?.(e);
      }}
      style={[
        Platform.OS === 'web'
          ? ({ cursor: inactive ? 'not-allowed' : 'pointer' } as any)
          : null,
        style,
      ]}
      {...rest}
    >
      <Container
        style={[
          {
            backgroundColor: c.bg,
            borderColor: c.border,
            borderWidth: 1,
            borderRadius: BRAND.radius.pill,
            minHeight: size === 'sm' ? 44 : 54,
            paddingHorizontal: size === 'sm' ? BRAND.space[4] : BRAND.space[6],
            paddingVertical: BRAND.space[2],
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
          },
          isWeb ? webContainerStyle : [containerAnimStyle, nativeColorTransition],
        ]}
      >
        <Animated.View
          style={[
            {
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: BRAND.space[2],
            },
            contentAnimStyle,
          ]}
        >
          {effectiveState === 'sending' ? (
            <>
              <ActivityIndicator size="small" color={c.fg} />
              <Text
                style={{
                  color: c.fg,
                  fontSize: size === 'sm' ? BRAND.fontSize.md : BRAND.fontSize.base,
                  fontWeight: '600',
                }}
              >
                {activeText}
              </Text>
            </>
          ) : (
            <>
              {iconPosition === 'start' && effectiveState === 'idle' && iconEl}
              <Text
                style={{
                  color: c.fg,
                  fontSize: size === 'sm' ? BRAND.fontSize.md : BRAND.fontSize.base,
                  fontWeight: '600',
                }}
              >
                {activeText}
              </Text>
              {effectiveState === 'idle' && showArrow ? (
                <ArrowWrap style={isWeb ? webArrowStyle : arrowAnimStyle}>
                  <Text
                    style={{
                      color: c.fg,
                      fontSize: size === 'sm' ? BRAND.fontSize.md : BRAND.fontSize.base,
                      fontWeight: '600',
                    }}
                  >
                    →
                  </Text>
                </ArrowWrap>
              ) : (
                iconPosition === 'end' && effectiveState === 'idle' && iconEl
              )}
            </>
          )}
        </Animated.View>
      </Container>
    </Pressable>
  );
}
