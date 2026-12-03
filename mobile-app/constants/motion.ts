import React, { createContext, useContext, useMemo } from 'react';
import { Platform, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';

export const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
export const EASE_IN_OUT = Easing.bezier(0.77, 0, 0.175, 1);
export const EASE_SHEET = Easing.bezier(0.32, 0.72, 0, 1);

/**
 * Apple's exponential-decay momentum projection (animate-expo/RECIPES.md).
 * Predicts where a flick would come to rest given release velocity (px/s).
 */
export function project(velocity: number, decelerationRate = 0.998): number {
  'worklet';
  return ((velocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

/**
 * Asymptotic rubber-band resistance past a natural boundary.
 */
export function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  'worklet';
  const safeDim = Math.max(1, dimension);
  return (overshoot * safeDim * constant) / (safeDim + constant * Math.abs(overshoot));
}

interface SheetDimContextValue {
  /** 0 = no sheet open, 1 = sheet fully settled open. Driven on the UI thread. */
  sheetProgress: SharedValue<number>;
}

const SheetDimContext = createContext<SheetDimContextValue | null>(null);

export function SheetDimProvider({ children }: { children: React.ReactNode }) {
  const sheetProgress = useSharedValue(0);
  const value = useMemo(() => ({ sheetProgress }), [sheetProgress]);
  return React.createElement(SheetDimContext.Provider, { value }, children);
}

export function useSheetDim(): SharedValue<number> | null {
  return useContext(SheetDimContext)?.sheetProgress ?? null;
}

/**
 * Apple §12 Dim-to-Focus container:
 * Gently scales background content to 0.965 in 1:1 sync when a sibling DraggableSheet opens.
 */
export function DimmedContent({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const sheetDim = useSheetDim();
  const reduced = useReducedMotion();

  const animatedStyle = useAnimatedStyle(() => {
    const p = sheetDim ? sheetDim.get() : 0;
    if (reduced || p <= 0.001) {
      return {};
    }
    return {
      transform: [{ scale: interpolate(p, [0, 1], [1, 0.965]) }],
    };
  });

  return React.createElement(
    Animated.View,
    {
      style: [
        style,
        Platform.OS === 'web' ? ({ transformOrigin: 'center top' } as any) : null,
        animatedStyle,
      ],
    },
    children
  );
}
