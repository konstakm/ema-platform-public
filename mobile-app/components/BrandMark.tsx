import React from 'react';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

/**
 * EMA Survey Studio logo mark: a checked answer and an open one.
 * Source artwork: design-tokens/brand/logo-mark.svg. The colors are fixed brand
 * artwork and do not follow the theme.
 */
export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 36 36" fill="none">
      <Defs>
        <LinearGradient id="bmG" x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor="#23629D" /><Stop offset="1" stopColor="#5AAADA" /></LinearGradient>
        <LinearGradient id="bmO" x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor="#F59A2E" /><Stop offset="1" stopColor="#E0352B" /></LinearGradient>
        <LinearGradient id="bmGc" x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor="#23629D" /><Stop offset="1" stopColor="#44A4D6" /></LinearGradient>
        <LinearGradient id="bmOc" x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor="#E0352B" /><Stop offset="1" stopColor="#F59A2E" /></LinearGradient>
      </Defs>
      <Circle cx="6.5" cy="11" r="4.6" stroke="url(#bmGc)" strokeWidth="2.2" fill="none" />
      <Path d="M4.4 11.1l1.7 1.8 4.4-4.6" stroke="#23629D" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <Rect x="15" y="7.5" width="20" height="7" rx="3.5" fill="url(#bmG)" />
      <Circle cx="6.5" cy="25" r="4.6" stroke="url(#bmOc)" strokeWidth="2.2" fill="none" />
      <Rect x="15" y="21.5" width="20" height="7" rx="3.5" fill="url(#bmO)" />
    </Svg>
  );
}
