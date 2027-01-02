import React, { useEffect } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import * as Haptics from '../utils/haptics';
import { Text } from './AppText';
import { PressableScale } from './PressableScale';
import { useTenantTheme } from '../constants/ThemeContext';
import { BRAND } from '../constants/brand';

/** FI/EN pill with a sliding thumb. */
export function LangSwitch() {
  const { i18n } = useTranslation();
  const { colors } = useTenantTheme();
  const reduced = useReducedMotion();
  const langIndex = useSharedValue(i18n.language === 'en' ? 1 : 0);

  useEffect(() => {
    const target = i18n.language === 'en' ? 1 : 0;
    if (reduced) {
      langIndex.set(target);
    } else {
      // Apple §4 critically damped spring (no overshoot, interruptible)
      langIndex.set(withSpring(target, { damping: 34, stiffness: 360, mass: 0.9 }));
    }
  }, [i18n.language, reduced, langIndex]);

  const langThumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: langIndex.get() * 44 }],
  }));

  return (
  <View
    style={[
      styles.langPill,
      {
        backgroundColor: colors.surface,
        borderColor: colors.border,
      },
    ]}
          >
    <Animated.View
      pointerEvents="none"
      style={[
        styles.langThumb,
        { backgroundColor: colors.ink },
        langThumbStyle,
      ]}
    />
    {(['fi', 'en'] as const).map((lng) => {
      const active = i18n.language === lng;
      return (
        <PressableScale
          key={lng}
          accessibilityRole="button"
          accessibilityState={{ selected: active }}
          aria-pressed={active}
          onPress={() => {
            if (Platform.OS !== 'web') {
              Haptics.selectionAsync();
            }
            i18n.changeLanguage(lng);
          }}
          contentStyle={styles.langBtn}
        >
          <Text
            style={[
              styles.langText,
              { color: active ? colors.onPrimary : colors.inkMuted },
            ]}
          >
            {lng.toUpperCase()}
          </Text>
        </PressableScale>
      );
    })}
          </View>
  );
}

const styles = StyleSheet.create({
  langPill: {
    position: 'relative',
    flexDirection: 'row',
    borderRadius: BRAND.radius.pill,
    padding: 3,
    borderWidth: 1,
  },
  langThumb: {
    position: 'absolute',
    top: 3,
    left: 3,
    width: 44,
    height: 36,
    borderRadius: BRAND.radius.pill,
  },
  langBtn: {
    height: 36,
    width: 44,
    borderRadius: BRAND.radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  langText: {
    fontSize: BRAND.fontSize.xs,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
});
