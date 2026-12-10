import React from 'react';
import { StyleSheet } from 'react-native';
import * as Haptics from '../utils/haptics';
import { Text } from './AppText';
import { PressableScale } from './PressableScale';
import { useTenantTheme } from '../constants/ThemeContext';

/** One answer option in a question: a full-width row that turns dark with a tick when selected. */
export function ChoiceButton({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const { colors } = useTenantTheme();

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={() => {
        Haptics.selectionAsync();
        onPress();
      }}
      contentStyle={[
        styles.button,
        {
          backgroundColor: selected ? colors.ink : colors.surfaceMuted,
          borderColor: selected ? colors.ink : colors.border,
        },
      ]}
    >
      <Text
        style={[
          styles.text,
          { color: selected ? colors.onPrimary : colors.ink, fontWeight: selected ? '600' : '500' },
        ]}
      >
        {label}
      </Text>
      <Text style={[styles.tick, { color: selected ? colors.onPrimary : 'transparent' }]}>✓</Text>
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
    fontSize: 14.5,
    lineHeight: 20,
  },
  tick: {
    fontSize: 14,
    fontWeight: '700',
  },
});
