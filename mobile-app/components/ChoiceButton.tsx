import React from 'react';
import { StyleSheet } from 'react-native';
import * as Haptics from '../utils/haptics';
import { ColorFadeText, PressableScale } from './PressableScale';
import { BRAND } from '../constants/brand';
import { useTenantTheme } from '../constants/ThemeContext';

interface ChoiceButtonProps {
  label: string;
  selected: boolean;
  onPress: () => void;
  /** Border when not selected. Defaults to the form-control border. */
  idleBorderColor?: string;
}

/** An answer option with a tick: survey multiple choice and the leave sheet's reasons. */
export function ChoiceButton({ label, selected, onPress, idleBorderColor }: ChoiceButtonProps) {
  const { colors } = useTenantTheme();

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityState={{ selected }}
      aria-pressed={selected}
      animateColors
      onPress={() => {
        Haptics.selectionAsync();
        onPress();
      }}
      contentStyle={[
        styles.button,
        {
          backgroundColor: selected ? colors.ink : colors.surfaceMuted,
          borderColor: selected ? colors.ink : (idleBorderColor ?? colors.borderControl),
        },
      ]}
    >
      {/* Weight stays constant: a bolder selected label would change width and jump. */}
      <ColorFadeText style={[styles.text, { color: selected ? colors.onPrimary : colors.ink }]}>
        {label}
      </ColorFadeText>
      {/* Decorative: the selected state is announced through aria-pressed. */}
      <ColorFadeText
        aria-hidden
        style={[styles.tick, { color: selected ? colors.onPrimary : 'transparent' }]}
      >
        ✓
      </ColorFadeText>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 46,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  text: {
    flex: 1,
    fontSize: BRAND.fontSize.callout,
    lineHeight: 20,
    fontWeight: '500',
  },
  tick: {
    fontSize: BRAND.fontSize.md,
    fontWeight: '700',
  },
});
