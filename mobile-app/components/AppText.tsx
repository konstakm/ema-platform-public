import React from 'react';
import {
  Platform,
  Text as RNText,
  TextInput as RNTextInput,
  type TextProps,
  type TextInputProps,
} from 'react-native';
import { BRAND } from '../constants/brand';
import { useTenantTheme } from '../constants/ThemeContext';

/**
 * Drop-in replacements for react-native's Text / TextInput that default to the
 * brand body font (Red Hat Text) on web.
 *
 * react-native-web gives every Text/TextInput its own `font: 14px System`, which
 * beats the `body { font-family }` rule — so without this, body copy, buttons and
 * tabs rendered in the system font and only explicitly styled titles used Red Hat.
 * An explicit `fontFamily` in a component's own style still wins (it comes later).
 */
const webBase = Platform.OS === 'web' ? { fontFamily: BRAND.fonts.body } : null;

export const Text = React.forwardRef<RNText, TextProps>(function AppText(props, ref) {
  return <RNText ref={ref} {...props} style={[webBase, props.style]} />;
});

export const TextInput = React.forwardRef<RNTextInput, TextInputProps>(function AppTextInput(
  props,
  ref
) {
  // Match the iOS keyboard to the app's theme, which can differ from the OS setting.
  const { isDark } = useTenantTheme();
  return (
    <RNTextInput
      ref={ref}
      keyboardAppearance={isDark ? 'dark' : 'light'}
      {...props}
      style={[webBase, props.style]}
    />
  );
});
