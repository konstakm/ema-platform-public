import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Platform, StyleSheet } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { BRAND } from '../constants/brand';
import { useTenantTheme } from '../constants/ThemeContext';
import { EASE_OUT, rubberband } from '../constants/motion';
import { Text } from './AppText';

interface ToastContextValue {
  showToast: (message: string) => void;
}

const ToastContext = createContext<ToastContextValue>({
  showToast: () => {},
});

export const useToast = () => useContext(ToastContext);

export function SwipeToastProvider({ children }: { children: React.ReactNode }) {
  const { colors } = useTenantTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();

  const [message, setMessage] = useState<string | null>(null);
  const [visible, setVisible] = useState(false);

  const translateY = useSharedValue(-120);
  const opacity = useSharedValue(0);
  const startY = useSharedValue(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const hideNow = useCallback(() => {
    clearTimer();
    setVisible(false);
    opacity.set(withTiming(0, { duration: 180, easing: EASE_OUT }));
    if (!reduced) {
      translateY.set(withTiming(-120, { duration: 200, easing: EASE_OUT }));
    }
  }, [clearTimer, opacity, reduced, translateY]);

  const scheduleHide = useCallback(
    (ms = 3400) => {
      clearTimer();
      timerRef.current = setTimeout(() => {
        hideNow();
      }, ms);
    },
    [clearTimer, hideNow]
  );

  const showToast = useCallback(
    (msg: string) => {
      setMessage(msg);
      setVisible(true);
      if (reduced) {
        translateY.set(0);
        opacity.set(withTiming(1, { duration: 160, easing: EASE_OUT }));
      } else {
        translateY.set(-110);
        opacity.set(withTiming(1, { duration: 200, easing: EASE_OUT }));
        translateY.set(withTiming(0, { duration: 260, easing: EASE_OUT }));
      }
      scheduleHide(3400);
    },
    [opacity, reduced, scheduleHide, translateY]
  );

  useEffect(() => {
    return () => clearTimer();
  }, [clearTimer]);

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetY([-6, 6])
        .maxPointers(1)
        .onStart(() => {
          cancelAnimation(translateY);
          startY.set(translateY.get());
          scheduleOnRN(clearTimer);
        })
        .onUpdate((e) => {
          const raw = startY.get() + e.translationY;
          translateY.set(raw > 0 ? rubberband(raw, 48, 0.55) : raw);
        })
        .onEnd((e) => {
          const dy = translateY.get();
          if (dy < -24 || (dy < -8 && e.velocityY < -240)) {
            opacity.set(withTiming(0, { duration: 160, easing: EASE_OUT }));
            translateY.set(
              withTiming(-130, { duration: 200, easing: EASE_OUT }, (finished) => {
                if (finished) scheduleOnRN(setVisible, false);
              })
            );
          } else {
            translateY.set(
              withSpring(0, { duration: 260, dampingRatio: 1, velocity: e.velocityY })
            );
            scheduleOnRN(scheduleHide, 2200);
          }
        }),
    [clearTimer, opacity, scheduleHide, startY, translateY]
  );

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ translateY: reduced ? 0 : translateY.get() }],
  }));

  const ctxValue = useMemo(() => ({ showToast }), [showToast]);

  return (
    <ToastContext.Provider value={ctxValue}>
      {children}
      {message ? (
        <GestureDetector gesture={pan}>
          <Animated.View
            accessibilityLiveRegion="polite"
            pointerEvents={visible ? 'auto' : 'none'}
            {...(Platform.OS === 'web'
              ? ({
                  onMouseEnter: clearTimer,
                  onMouseLeave: () => {
                    if (visible) scheduleHide(1600);
                  },
                } as any)
              : null)}
            style={[
              styles.toast,
              {
                top: Math.max(insets.top, 12) + 8,
                backgroundColor: colors.ink,
                shadowColor: colors.shadow,
              },
              animatedStyle,
            ]}
          >
            <Text style={[styles.msg, { color: colors.onPrimary }]} numberOfLines={2}>
              {message}
            </Text>
            <Text style={[styles.hint, { color: colors.onPrimary }]}>
              {t('common.swipe')}
            </Text>
          </Animated.View>
        </GestureDetector>
      ) : null}
    </ToastContext.Provider>
  );
}

const styles = StyleSheet.create({
  toast: {
    position: 'absolute',
    left: 18,
    right: 18,
    zIndex: 90,
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: BRAND.space[3],
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.24,
    shadowRadius: 24,
    elevation: 14,
  },
  msg: {
    flex: 1,
    fontSize: BRAND.fontSize.sm,
    fontWeight: '600',
    lineHeight: 18,
  },
  hint: {
    fontSize: BRAND.fontSize['2xs'],
    fontWeight: '600',
    opacity: 0.65,
  },
});
