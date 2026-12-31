import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { supabase } from './supabase';
import { PENDING_CACHE } from './pendingTarget';
import { LAST_SYNCED_TZ_KEY, PARTICIPANT_CODE_KEY, PARTICIPANT_ID_KEY } from './participantStorage';

/** Set by the consent screen, read and removed by the participant code screen. */
export const PENDING_CODE_KEY = 'ema_pending_participant_code';
/**
 * Which sign-in joined which study code on the consent screen, so trying again
 * reuses that sign-in (and the participant it already has) for the same code only.
 */
export const REGISTRATION_KEY = 'ema_registration';

// Everything this app keeps on the device about the participant and their
// answers. Theme and language are device settings and reset separately.
// Older versions also stored the study's theme and a crisis message cooldown
// per study: removed here too, so updated devices keep no trace of them.
const EXACT_KEYS = [PARTICIPANT_CODE_KEY, PARTICIPANT_ID_KEY, LAST_SYNCED_TZ_KEY, PENDING_CODE_KEY, REGISTRATION_KEY, 'ema_dynamic_theme'];
const KEY_PREFIXES = ['ema_offline_queue', 'ema_survey_cache_', 'ema_crisis_cooldown_'];

/**
 * Leaves no trace of the participant on this device and stops notifications
 * to it: unsubscribes web push, removes the push addresses from the server,
 * deletes stored answers, cached surveys and codes, then ends the session.
 * Every step is best effort: leaving must always work, even offline.
 */
export async function clearParticipantDevice(participantId: string | null): Promise<void> {
  if (Platform.OS === 'web' && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = await registration?.pushManager?.getSubscription();
      await subscription?.unsubscribe();
    } catch {
      // No push on this browser.
    }
  }

  if (participantId) {
    try {
      await supabase
        .from('participants')
        .update({ web_push_subscription: null, push_token: null })
        .eq('id', participantId);
    } catch {
      // Offline: the scheduler also stops once the subscription expires.
    }
  }

  try {
    const keys = await AsyncStorage.getAllKeys();
    const toRemove = keys.filter((key) => EXACT_KEYS.includes(key) || KEY_PREFIXES.some((p) => key.startsWith(p)));
    if (toRemove.length > 0) await AsyncStorage.multiRemove(toRemove);
  } catch {
    // Storage unavailable.
  }

  if (Platform.OS === 'web' && typeof window !== 'undefined' && 'caches' in window) {
    try {
      await window.caches.delete(PENDING_CACHE);
    } catch {
      // Storage blocked.
    }
  }

  await supabase.auth.signOut().catch(() => {});
}
