import React, { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from '../utils/haptics';
import { BRAND } from '../constants/brand';
import { useTenantTheme } from '../constants/ThemeContext';
import { EASE_OUT, useSheetDim } from '../constants/motion';
import { Text } from './AppText';

const VISIBLE_TABS = ['index', 'chat', 'report'] as const;

/**
 * Apple Dark Liquid Glass Bottom Dock:
 * - Strictly text-only (`Kyselyt / Viestit / Edistyminen` · `Surveys / Chat / Progress`) — zero icons, zero emojis
 * - 180ms EASE_OUT GPU-sliding glass lens
 * - Linked to SheetDimContext so the dock slides away while a bottom sheet is open
 */
export function DarkLiquidGlassDock({ state, descriptors, navigation }: BottomTabBarProps) {
  const { colors } = useTenantTheme();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const sheetDim = useSheetDim();
  const [innerWidth, setInnerWidth] = useState(0);

  const currentRoute = state.routes[state.index];
  const isHiddenRoute = currentRoute?.name === 'survey/[id]';

  const visibleRoutes = state.routes.filter((r) =>
    (VISIBLE_TABS as readonly string[]).includes(r.name)
  );
  const activeIdx = Math.max(
    0,
    visibleRoutes.findIndex((r) => r.key === currentRoute?.key)
  );

  const tabCount = Math.max(1, visibleRoutes.length);
  const tabWidth = innerWidth > 0 ? innerWidth / tabCount : 0;

  const pillX = useSharedValue(0);

  useEffect(() => {
    if (tabWidth <= 0) return;
    const target = activeIdx * tabWidth;
    if (reduced) {
      pillX.set(target);
    } else {
      pillX.set(withTiming(target, { duration: 180, easing: EASE_OUT }));
    }
  }, [activeIdx, pillX, reduced, tabWidth]);

  // The dock is drawn above every tab screen, so it must get out of the way of
  // bottom sheets: otherwise it covers their lowest actions and steals taps.
  const [sheetOpen, setSheetOpen] = useState(false);

  useAnimatedReaction(
    () => (sheetDim ? sheetDim.get() > 0.001 : false),
    (open, previous) => {
      if (open !== previous) scheduleOnRN(setSheetOpen, open);
    },
    [sheetDim]
  );

  const dockDimStyle = useAnimatedStyle(() => {
    const p = sheetDim ? sheetDim.get() : 0;
    const opacity = interpolate(p, [0, 0.6], [1, 0], Extrapolation.CLAMP);
    if (reduced) {
      return { opacity };
    }
    return {
      opacity,
      transform: [{ translateY: interpolate(p, [0, 1], [0, 80]) }],
    };
  });

  const lensStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: pillX.get() }],
  }));

  if (isHiddenRoute) return null;

  return (
    <Animated.View
      accessibilityRole="tablist"
      pointerEvents={sheetOpen ? 'none' : 'auto'}
      aria-hidden={sheetOpen}
      {...(Platform.OS === 'web' ? ({ className: 'ema-dark-dock' } as any) : null)}
      style={[
        styles.dockOuter,
        {
          bottom: Math.max(insets.bottom, 16),
          backgroundColor: Platform.OS === 'web' ? colors.dockBgTop : colors.dockSolid,
          borderColor: colors.dockBorder,
          shadowColor: colors.shadow,
        },
        Platform.OS === 'web'
          ? ({
              backgroundImage: `linear-gradient(180deg, ${colors.dockBgTop} 0%, ${colors.dockBgBottom} 100%)`,
              backdropFilter: 'blur(18px) saturate(190%) brightness(1.06)',
              WebkitBackdropFilter: 'blur(18px) saturate(190%) brightness(1.06)',
            } as any)
          : null,
        dockDimStyle,
      ]}
    >
      {/* Top 1px specular rim */}
      <View
        pointerEvents="none"
        style={[
          styles.specularRim,
          { backgroundColor: colors.dockBorder },
        ]}
      />

      <View
        style={styles.track}
        onLayout={(e) => setInnerWidth(e.nativeEvent.layout.width)}
      >
        {tabWidth > 0 ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.lens,
              {
                width: tabWidth,
                backgroundColor: colors.dockPill,
                borderColor: colors.dockBorder,
              },
              lensStyle,
            ]}
          />
        ) : null}

        {visibleRoutes.map((route) => {
          const { options } = descriptors[route.key];
          const isFocused = currentRoute?.key === route.key;
          const label =
            typeof options.title === 'string' ? options.title : route.name;

          const onPress = () => {
            const event = navigation.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });

            if (!isFocused && !event.defaultPrevented) {
              if (Platform.OS !== 'web') {
                Haptics.selectionAsync();
              }
              navigation.navigate(route.name, route.params);
            }
          };

          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: isFocused }}
              accessibilityLabel={label}
              onPress={onPress}
              style={styles.tabBtn}
            >
              <Text
                numberOfLines={1}
                style={[
                  styles.tabLabel,
                  {
                    color: isFocused ? colors.dockTextActive : colors.dockText,
                    fontWeight: isFocused ? '700' : '600',
                  },
                ]}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  dockOuter: {
    position: 'absolute',
    left: 20,
    right: 20,
    padding: 5,
    borderRadius: BRAND.radius.pill,
    borderWidth: 1,
    zIndex: 35,
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.28,
    shadowRadius: 28,
    elevation: 12,
  },
  specularRim: {
    position: 'absolute',
    top: 0,
    left: 20,
    right: 20,
    height: 1,
    opacity: 0.85,
  },
  track: {
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
  },
  lens: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    borderRadius: BRAND.radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tabBtn: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: BRAND.space[2],
    borderRadius: BRAND.radius.pill,
  },
  tabLabel: {
    fontSize: 13.5,
    letterSpacing: 0.1,
  },
});
