import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import Slider from '@react-native-community/slider';
import * as Haptics from '../utils/haptics';
import { BRAND } from '../constants/brand';
import { useTenantTheme } from '../constants/ThemeContext';
import { Text } from './AppText';

interface VasSliderProps {
  min?: number;
  max?: number;
  minLabel?: string;
  maxLabel?: string;
  hintText?: string;
  value: number | null | undefined;
  accessibilityLabel?: string;
  onChange: (val: number) => void;
}

/**
 * Unanchored Clinical VAS Slider:
 * - Displays "—" and a hollow (unfilled) midpoint thumb before first interaction to eliminate anchoring bias
 * - Filled sageDeep progress track + scale(1.12) active thumb on Web + native UISlider/SeekBar on iOS/Android
 * - touch-action: pan-y on Web so vertical scroll never fights horizontal dragging
 */
export function VasSlider({
  min = 0,
  max = 100,
  minLabel,
  maxLabel,
  hintText,
  value,
  accessibilityLabel,
  onChange,
}: VasSliderProps) {
  const { colors } = useTenantTheme();
  const touched = value !== undefined && value !== null && !Number.isNaN(Number(value));
  const defaultVal = Math.floor((min + max) / 2);
  const currentVal = touched ? Number(value) : defaultVal;
  const pct = max > min ? Math.max(0, Math.min(100, ((currentVal - min) / (max - min)) * 100)) : 0;

  const handleStepChange = (raw: number) => {
    const rounded = Math.round(raw);
    if (!touched) {
      Haptics.selectionAsync();
    } else if ((rounded === min || rounded === max) && rounded !== value) {
      Haptics.selectionAsync();
    }
    onChange(rounded);
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.topRow}>
        <Text style={[styles.anchorText, { color: colors.inkMuted }]}>
          {minLabel ?? String(min)}
        </Text>
        <View
          style={[
            styles.valuePill,
            {
              backgroundColor: touched ? colors.ink : colors.surfaceMuted,
            },
          ]}
        >
          <Text
            style={[
              styles.valuePillText,
              {
                color: touched ? colors.onPrimary : colors.inkMuted,
                fontVariant: ['tabular-nums'],
                fontFamily: Platform.OS === 'web' ? BRAND.fonts.display : undefined,
              },
            ]}
          >
            {touched ? String(currentVal) : '—'}
          </Text>
        </View>
        <Text style={[styles.anchorText, { color: colors.inkMuted }]}>
          {maxLabel ?? String(max)}
        </Text>
      </View>

      {Platform.OS === 'web' ? (
        <input
          type="range"
          min={min}
          max={max}
          step={1}
          value={currentVal}
          aria-label={accessibilityLabel}
          className="ema-vas-slider"
          onChange={(e) => handleStepChange(Number(e.target.value))}
          onMouseDown={() => {
            if (!touched) handleStepChange(currentVal);
          }}
          style={
            {
              '--ema-track-bg': touched
                ? `linear-gradient(to right, ${colors.sageDeep} 0%, ${colors.sageDeep} ${pct}%, ${colors.borderControl} ${pct}%, ${colors.borderControl} 100%)`
                : colors.borderControl,
              // Untouched: a hollow ring — visible, but it doesn't read as a chosen value.
              '--ema-thumb-bg': touched ? colors.ink : colors.surface,
              '--ema-thumb-border': touched ? colors.surface : colors.borderControl,
            } as React.CSSProperties
          }
        />
      ) : (
        <Slider
          accessibilityLabel={accessibilityLabel}
          style={styles.nativeSlider}
          minimumValue={min}
          maximumValue={max}
          step={1}
          value={currentVal}
          tapToSeek
          onValueChange={handleStepChange}
          minimumTrackTintColor={touched ? colors.sageDeep : colors.borderControl}
          maximumTrackTintColor={colors.borderControl}
          thumbTintColor={touched ? colors.ink : colors.borderControl}
        />
      )}

      {!touched && hintText ? (
        <Text style={[styles.hint, { color: colors.inkMuted }]}>{hintText}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingTop: BRAND.space[1],
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: BRAND.space[2],
    gap: BRAND.space[2],
  },
  anchorText: {
    fontSize: BRAND.fontSize.xs,
    fontWeight: '500',
    flexShrink: 1,
  },
  valuePill: {
    minWidth: 52,
    paddingVertical: 3,
    paddingHorizontal: BRAND.space[3],
    borderRadius: BRAND.radius.pill,
    alignItems: 'center',
  },
  valuePillText: {
    fontSize: BRAND.fontSize.base,
    fontWeight: '700',
  },
  nativeSlider: {
    width: '100%',
    height: 42,
  },
  hint: {
    textAlign: 'center',
    fontSize: BRAND.fontSize.xs,
    fontWeight: '500',
    marginTop: BRAND.space[1],
  },
});
