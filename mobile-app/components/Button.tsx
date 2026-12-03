import React, { useEffect } from 'react';
import { ActivityIndicator, Platform, Pressable } from 'react-native';
import type { PressableProps, StyleProp, ViewStyle } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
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

  const effectiveState: ButtonSubmitState =
    submitState !== 'idle' ? submitState : loading ? 'sending' : 'idle';

  useEffect(() => {
    labelTransition.set(0);
    labelTransition.set(withTiming(1, { duration: 160, easing: EASE_OUT }));
  }, [effectiveState, labelTransition]);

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

  const contentAnimStyle = useAnimatedStyle(() => {
    const t = labelTransition.get();
    return {
      opacity: 0.35 + 0.65 * t,
      transform: [{ scale: reduced ? 1 : 0.97 + 0.03 * t }],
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
        if (!inactive) press.set(withTiming(1, { duration: 90, easing: EASE_OUT }));
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        press.set(withTiming(0, { duration: 160, easing: EASE_OUT }));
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
      <Animated.View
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
          containerAnimStyle,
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
                <Animated.View style={arrowAnimStyle}>
                  <Text
                    style={{
                      color: c.fg,
                      fontSize: size === 'sm' ? BRAND.fontSize.md : BRAND.fontSize.base,
                      fontWeight: '600',
                    }}
                  >
                    →
                  </Text>
                </Animated.View>
              ) : (
                iconPosition === 'end' && effectiveState === 'idle' && iconEl
              )}
            </>
          )}
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
}
