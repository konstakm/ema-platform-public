import React, { useId } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

type Direction = 'vertical' | 'horizontal' | 'diagonal';

/**
 * Absolute-fill linear gradient that works on web (CSS) and native (SVG).
 * Put it as the first child of a container that has `overflow: 'hidden'` and a
 * border radius; it never takes pointer events.
 */
export function GradientFill({
  from,
  to,
  direction = 'diagonal',
  radius = 0,
  style,
}: {
  from: string;
  to: string;
  direction?: Direction;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  if (Platform.OS === 'web') {
    const css =
      direction === 'vertical' ? '180deg' : direction === 'horizontal' ? '90deg' : '135deg';
    return (
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          { borderRadius: radius },
          { backgroundImage: `linear-gradient(${css}, ${from} 0%, ${to} 100%)` } as any,
          style,
        ]}
      />
    );
  }

  const x2 = direction === 'vertical' ? '0' : '1';
  const y2 = direction === 'horizontal' ? '0' : '1';
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, style]}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2={x2} y2={y2}>
            <Stop offset="0" stopColor={from} />
            <Stop offset="1" stopColor={to} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" rx={radius} fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}
