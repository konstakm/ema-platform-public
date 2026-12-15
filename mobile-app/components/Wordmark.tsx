import React from 'react';
import { View } from 'react-native';
import { Text } from './AppText';
import { BRAND, FONT } from '../constants/brand';

const DEFAULT_NAME = 'EMA Survey Studio';
const fontFamily = FONT.display;

/**
 * The product name as lettered in the logo: a heavy "EMA" with a spaced
 * "Survey Studio" beneath it. A custom EXPO_PUBLIC_BRAND_NAME is shown as plain text.
 */
export function Wordmark({ color, size = 24 }: { color: string; size?: number }) {
  if (BRAND.appName !== DEFAULT_NAME) {
    return (
      <Text style={{ color, fontFamily, fontSize: BRAND.fontSize.xl, fontWeight: '700', letterSpacing: -0.4 }}>
        {BRAND.appName}
      </Text>
    );
  }
  return (
    <View accessible accessibilityLabel={DEFAULT_NAME}>
      <Text style={{ color, fontFamily, fontSize: size, fontWeight: '800', lineHeight: size * 0.95, letterSpacing: size * 0.04 }}>
        EMA
      </Text>
      <Text style={{ color, fontFamily, fontSize: size * 0.375, fontWeight: '500', lineHeight: size * 0.47, letterSpacing: size * 0.375 * 0.02, marginTop: size * 0.08 }}>
        Survey Studio
      </Text>
    </View>
  );
}
