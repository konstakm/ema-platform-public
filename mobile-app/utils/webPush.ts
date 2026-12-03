import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../utils/supabase';

// The public half of the web push key pair; the push scheduler holds the
// private half. Set at build time (netlify.toml / .env).
const VAPID_PUBLIC_KEY = process.env.EXPO_PUBLIC_VAPID_PUBLIC_KEY || '';

function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function registerWebPush() {
  if (Platform.OS !== 'web') return;
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('Notification' in window)) return;
  if (!VAPID_PUBLIC_KEY) {
    console.warn('Web push is not configured: EXPO_PUBLIC_VAPID_PUBLIC_KEY is not set.');
    return;
  }

  try {
    // Request notification permission IMMEDIATELY to retain iOS user gesture context
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      return;
    }

    // Register service worker
    const registration = await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;

    // Subscribe to push
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    });

    const subscriptionJSON = subscription.toJSON();

    const pId = (await AsyncStorage.getItem('participant_id')) || localStorage.getItem('participant_id');
    if (!pId) {
      return;
    }

    // Save to Supabase using the RPC to ensure uniqueness across participants
    const { error } = await supabase.rpc('set_web_push_subscription', {
      p_participant_id: pId,
      p_subscription: subscriptionJSON,
    });
    if (error) {
      console.error('Failed to save web push subscription:', error);
    }
  } catch (err) {
    console.error('Failed to register web push:', err);
  }
}
