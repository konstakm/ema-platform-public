import { useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { useInstallPrompt } from '../utils/installPrompt';
import { registerWebPush } from '../utils/webPush';

const TIP_KEY = 'ema_pwa_tip_dismissed';
const isWeb = Platform.OS === 'web' && typeof window !== 'undefined';

function detectPlatform(): 'ios' | 'android' | 'other' {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined') return 'other';
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'other';
}

/**
 * Home-screen signals: reload when the app returns to the foreground or a push arrives,
 * warn when notifications are blocked, and offer the PWA install tip (web only).
 */
export function useHomeWebSignals(refetch: () => void) {
  const { canInstall, install } = useInstallPrompt();
  const [showInstallTip, setShowInstallTip] = useState(false);
  const [notificationsBlocked, setNotificationsBlocked] = useState(false);
  const refetchRef = useRef(refetch);
  refetchRef.current = refetch;

  useEffect(() => {
    if (!isWeb) return;
    const isStandalone =
      window.matchMedia?.('(display-mode: standalone)').matches || (window.navigator as any).standalone === true;
    if (!isStandalone && localStorage.getItem(TIP_KEY) !== 'true') setShowInstallTip(true);
  }, []);

  useEffect(() => {
    // A blocked permission is otherwise silent: reminders just never arrive.
    const checkPermission = () => {
      if (isWeb && 'Notification' in window) setNotificationsBlocked(window.Notification.permission === 'denied');
    };
    const reload = () => refetchRef.current();

    if (Platform.OS !== 'web' || typeof document === 'undefined') {
      let lastState = AppState.currentState;
      const appStateSub = AppState.addEventListener('change', (next) => {
        if (/inactive|background/.test(lastState) && next === 'active') reload();
        lastState = next;
      });
      return () => appStateSub.remove();
    }

    checkPermission();
    registerWebPush().then(checkPermission);
    const hasSW = 'serviceWorker' in navigator;
    if (hasSW) navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => r.update()));

    // On web AppState is built on visibilitychange, so it is not used here.
    // Returning to the tab fires visibilitychange and usually focus as well:
    // reload once for both.
    let lastResumeAt = 0;
    const onFocus = () => {
      if (document.visibilityState !== 'visible') return;
      checkPermission();
      const now = Date.now();
      if (now - lastResumeAt < 1000) return;
      lastResumeAt = now;
      reload();
    };
    const onSWMessage = (event: MessageEvent) => {
      if (event.data?.type === 'PUSH_RECEIVED') reload();
    };
    document.addEventListener('visibilitychange', onFocus);
    window.addEventListener('focus', onFocus);
    if (hasSW) navigator.serviceWorker.addEventListener('message', onSWMessage);

    return () => {
      document.removeEventListener('visibilitychange', onFocus);
      window.removeEventListener('focus', onFocus);
      if (hasSW) navigator.serviceWorker.removeEventListener('message', onSWMessage);
    };
  }, []);

  const dismissInstallTip = () => {
    setShowInstallTip(false);
    if (isWeb) localStorage.setItem(TIP_KEY, 'true');
  };

  return {
    canInstall,
    showInstallTip,
    notificationsBlocked,
    installPlatform: detectPlatform(),
    dismissInstallTip,
    handleInstall: async () => {
      if (await install()) dismissInstallTip();
    },
  };
}
