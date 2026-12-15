import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import Animated, {
  Extrapolation,
  cancelAnimation,
  interpolate,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from '../utils/haptics';
import { BRAND, SCREEN_RADIUS } from '../constants/brand';
import { useTenantTheme } from '../constants/ThemeContext';
import { EASE_OUT, project, rubberband, useSheetDim } from '../constants/motion';

interface DraggableSheetProps {
  visible: boolean;
  onClose: () => void;
  children: React.ReactNode;
  accessibilityLabel?: string;
  /** Caps the sheet at this share of the screen; the children must be able to scroll. */
  maxHeight?: `${number}%`;
}

const DEFAULT_SHEET_HEIGHT = 420;

/**
 * 1:1 Pointer-Following Bottom Sheet (animate-expo + gestures + apple-design):
 * - Drags only from the 44pt grabber zone, so the content below scrolls natively
 *   (a whole-sheet pan blocks touch scrolling on phone browsers)
 * - A skirt under the card keeps it attached to the bottom edge when pulled up
 * - Captures live translateY on grab (mid-animation interruptible, zero jump)
 * - Drives shared SheetDimContext progress on UI thread for live background scale(0.965)
 * - Rubber-band resistance above top edge + exponential-decay momentum projection
 * - Escape-to-close on Web + backdrop tap-to-dismiss
 */
export function DraggableSheet({
  visible,
  onClose,
  children,
  accessibilityLabel = 'Bottom sheet',
  maxHeight,
}: DraggableSheetProps) {
  const { colors } = useTenantTheme();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const sheetDim = useSheetDim();

  const [rendered, setRendered] = useState(visible);
  const sheetHeight = useSharedValue(DEFAULT_SHEET_HEIGHT);
  const translateY = useSharedValue(DEFAULT_SHEET_HEIGHT);
  const startContextY = useSharedValue(0);
  const backdropFade = useSharedValue(0);

  const finishUnmount = useCallback(() => {
    setRendered(false);
  }, []);

  useEffect(() => {
    if (visible) {
      setRendered(true);
      const h = sheetHeight.get() || DEFAULT_SHEET_HEIGHT;
      if (reduced) {
        translateY.set(0);
        backdropFade.set(withTiming(1, { duration: 160, easing: EASE_OUT }));
      } else {
        translateY.set(h);
        backdropFade.set(1);
        translateY.set(
          withSpring(0, {
            duration: 300,
            dampingRatio: 0.86,
          })
        );
      }
    } else if (rendered) {
      const h = sheetHeight.get() || DEFAULT_SHEET_HEIGHT;
      if (reduced) {
        backdropFade.set(
          withTiming(0, { duration: 140, easing: EASE_OUT }, (finished) => {
            if (finished) scheduleOnRN(finishUnmount);
          })
        );
      } else {
        translateY.set(
          withSpring(
            h + 40,
            {
              duration: 260,
              dampingRatio: 1,
              overshootClamping: true,
            },
            (finished) => {
              if (finished) scheduleOnRN(finishUnmount);
            }
          )
        );
      }
    }
  }, [visible, rendered, reduced, sheetHeight, translateY, backdropFade, finishUnmount]);

  // Sync live 0..1 progress to SheetDimContext on the UI thread (zero React re-renders)
  useAnimatedReaction(
    () => {
      if (!rendered) return 0;
      if (reduced) return backdropFade.get();
      const h = Math.max(1, sheetHeight.get());
      return interpolate(translateY.get(), [0, h], [1, 0], Extrapolation.CLAMP);
    },
    (progress) => {
      if (sheetDim) {
        sheetDim.set(progress);
      }
    },
    [rendered, reduced]
  );

  // Clean up dim progress if unmounted abruptly
  useEffect(() => {
    return () => {
      if (sheetDim) sheetDim.set(0);
    };
  }, [sheetDim]);

  // Escape key closes sheet on Web
  useEffect(() => {
    if (!visible || Platform.OS !== 'web' || typeof document === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [visible, onClose]);

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetY([-10, 10])
        .maxPointers(1)
        .onStart(() => {
          cancelAnimation(translateY);
          startContextY.set(translateY.get());
        })
        .onUpdate((e) => {
          const h = sheetHeight.get() || DEFAULT_SHEET_HEIGHT;
          const next = startContextY.get() + e.translationY;
          translateY.set(next >= 0 ? next : rubberband(next, h, 0.55));
        })
        .onEnd((e) => {
          const h = sheetHeight.get() || DEFAULT_SHEET_HEIGHT;
          const currentY = translateY.get();
          const projected = currentY + project(e.velocityY, 0.996);
          if ((currentY > 24 && e.velocityY > 450) || projected > h * 0.35) {
            translateY.set(
              withSpring(
                h + 40,
                {
                  duration: 280,
                  dampingRatio: 1,
                  velocity: e.velocityY,
                  overshootClamping: true,
                },
                (finished) => {
                  if (finished) {
                    scheduleOnRN(finishUnmount);
                    scheduleOnRN(onClose);
                  }
                }
              )
            );
          } else {
            translateY.set(
              withSpring(0, {
                duration: 300,
                dampingRatio: 0.82,
                velocity: e.velocityY,
              })
            );
            if (Platform.OS !== 'web') {
              scheduleOnRN(Haptics.impactAsync, Haptics.ImpactFeedbackStyle.Light);
            }
          }
        }),
    [translateY, startContextY, sheetHeight, finishUnmount, onClose]
  );

  const backdropStyle = useAnimatedStyle(() => {
    if (reduced) {
      return { opacity: backdropFade.get() };
    }
    const h = Math.max(1, sheetHeight.get());
    return {
      opacity: interpolate(translateY.get(), [0, h], [1, 0], Extrapolation.CLAMP),
    };
  });

  const sheetStyle = useAnimatedStyle(() => {
    if (reduced) {
      return { opacity: backdropFade.get() };
    }
    return {
      transform: [{ translateY: translateY.get() }],
    };
  });

  if (!rendered) return null;

  return (
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents={visible ? 'auto' : 'none'}
      accessibilityViewIsModal
      accessibilityLabel={accessibilityLabel}
    >
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: colors.sheetScrim },
          backdropStyle,
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss sheet"
          style={StyleSheet.absoluteFill}
          onPress={onClose}
        />
      </Animated.View>

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.sheetHost}
        pointerEvents="box-none"
      >
        <Animated.View
          onLayout={(e) => {
            const measured = e.nativeEvent.layout.height;
            if (measured > 40) {
              sheetHeight.set(measured);
            }
          }}
          style={[
            styles.sheetCard,
            {
              maxHeight,
              backgroundColor: colors.surface,
              borderColor: colors.border,
              paddingBottom: Math.max(insets.bottom, 20) + 8,
              shadowColor: colors.shadow,
            },
            sheetStyle,
          ]}
        >
          <GestureDetector gesture={pan}>
            <View style={styles.handleZone} collapsable={false}>
              <View style={[styles.grabber, { backgroundColor: colors.borderStrong }]} />
            </View>
          </GestureDetector>
          {children}
          <View pointerEvents="none" style={[styles.skirt, { backgroundColor: colors.surface }]} />
        </Animated.View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  sheetHost: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheetCard: {
    width: '100%',
    borderTopLeftRadius: SCREEN_RADIUS,
    borderTopRightRadius: SCREEN_RADIUS,
    borderTopWidth: 1,
    paddingHorizontal: BRAND.space[5],
    paddingTop: BRAND.space[2],
    shadowOffset: { width: 0, height: -12 },
    shadowOpacity: 0.2,
    shadowRadius: 28,
    elevation: 16,
  },
  handleZone: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -6,
    marginBottom: 2,
    // The whole width of the sheet's top edge is grabbable
    marginHorizontal: -BRAND.space[5],
    ...(Platform.OS === 'web' ? ({ cursor: 'grab' } as object) : null),
  },
  skirt: {
    position: 'absolute',
    top: '100%',
    // Overlap by a pixel so no hairline shows between the card and the skirt
    marginTop: -1,
    left: 0,
    right: 0,
    height: 600,
  },
  grabber: {
    width: 40,
    height: 5,
    borderRadius: BRAND.radius.pill,
  },
});
