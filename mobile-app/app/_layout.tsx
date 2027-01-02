import { Stack, useRouter, useSegments } from 'expo-router';
import '../utils/i18n';
import React, { useEffect, useState } from 'react';
import { Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useReducedMotion } from 'react-native-reanimated';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../utils/supabase';
import { StatusBar } from 'expo-status-bar';
import { BRAND, SCREEN_RADIUS } from '../constants/brand';
import { ThemeProvider, useTenantTheme } from '../constants/ThemeContext';
import { SheetDimProvider } from '../constants/motion';
import { SwipeToastProvider } from '../components/SwipeToast';
// Side effect: captures the browser's install prompt before any screen mounts
import '../utils/installPrompt';
import { PARTICIPANT_CODE_KEY } from '../utils/participantStorage';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

function AppShell() {
  const [isReady, setIsReady] = useState(false);
  const segments = useSegments();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { colors, isDark } = useTenantTheme();
  const reduced = useReducedMotion();
  useDocumentTitle(segments);

  useEffect(() => {
    async function checkAuth() {
      try {
        const storedCode = await AsyncStorage.getItem(PARTICIPANT_CODE_KEY);
        // A stored code without a session (expired or removed) is not signed in.
        const { data: sessionData } = await supabase.auth.getSession();
        const code = storedCode && sessionData.session ? storedCode : null;
        const inAppGroup = segments[0] === '(app)';
        const isSessionDate = segments[0] === 'session-date';
        const isPrivacy = segments[0] === 'privacy';

        if (!code && (inAppGroup || isSessionDate)) {
          const incomingCode =
            Platform.OS === 'web' && typeof window !== 'undefined'
              ? new URLSearchParams(window.location.search).get('code')
              : null;
          if (incomingCode && incomingCode.trim()) {
            router.replace({
              pathname: '/login',
              params: { code: incomingCode.trim() },
            });
          } else {
            router.replace('/login');
          }
        } else if (code && !inAppGroup && !isSessionDate && !isPrivacy) {
          router.replace('/(app)');
        }
      } catch (e) {
        console.error('Failed to read auth state', e);
      } finally {
        setIsReady(true);
      }
    }

    checkAuth();
  }, [segments, router]);

  if (!isReady) return null;

  // Full-bleed edge-to-edge on real phones (< 480px); framed phone stage on wide desktop web
  const isWideWeb = Platform.OS === 'web' && width > 480;

  return (
    <View
      style={[
        styles.outerBackdrop,
        { backgroundColor: isWideWeb ? colors.frame : colors.canvas },
        isWideWeb && styles.outerBackdropWide,
      ]}
    >
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <View
        style={[
          styles.appViewport,
          { backgroundColor: colors.canvas },
          isWideWeb && [
            styles.appViewportWide,
            {
              borderColor: colors.borderStrong,
              shadowColor: colors.shadow,
            },
          ],
        ]}
      >
        <SwipeToastProvider>
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: colors.canvas },
              animation: reduced ? 'fade' : 'default',
            }}
          >
            <Stack.Screen name="(app)" options={{ animation: 'fade' }} />
            <Stack.Screen
              name="login"
              options={{
                animation: reduced ? 'fade' : 'slide_from_left',
              }}
            />
            <Stack.Screen
              name="consent"
              options={{
                animation: reduced ? 'fade' : 'slide_from_right',
                animationMatchesGesture: true,
              }}
            />
            <Stack.Screen
              name="participant-id"
              options={{
                animation: reduced ? 'fade' : 'slide_from_right',
                animationMatchesGesture: true,
              }}
            />
            <Stack.Screen
              name="session-date"
              options={{
                animation: reduced ? 'fade' : 'slide_from_right',
                animationMatchesGesture: true,
              }}
            />
            <Stack.Screen
              name="privacy"
              options={{
                presentation: 'modal',
                animation: reduced ? 'fade' : 'slide_from_bottom',
              }}
            />
          </Stack>
        </SwipeToastProvider>
      </View>
    </View>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={styles.root}>
      <ThemeProvider>
        <SheetDimProvider>
          <AppShell />
        </SheetDimProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  outerBackdrop: {
    flex: 1,
  },
  outerBackdropWide: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: BRAND.space[5],
    paddingHorizontal: BRAND.space[4],
  },
  appViewport: {
    flex: 1,
    width: '100%',
    overflow: 'hidden',
  },
  appViewportWide: {
    maxWidth: 420,
    maxHeight: 860,
    borderRadius: SCREEN_RADIUS,
    borderWidth: 1,
    shadowOffset: { width: 0, height: 24 },
    shadowOpacity: 0.24,
    shadowRadius: 48,
    elevation: 14,
  },
});
