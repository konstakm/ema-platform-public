import { useState, useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { supabase } from '../utils/supabase';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter, type Href } from 'expo-router';
import { isSurveyPath, takePendingTarget } from '../utils/pendingTarget';
import { LAST_SYNCED_TZ_KEY, getParticipantId } from '../utils/participantStorage';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true, shouldShowBanner: true, shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

export function usePushNotifications() {
  const [expoPushToken, setExpoPushToken] = useState('');
  const [notification, setNotification] = useState<any>(false);
  const notificationListener = useRef<any>(null);
  const responseListener = useRef<any>(null);

  const router = useRouter();
  useEffect(() => {
    if (Platform.OS !== 'web') {
      Notifications.getLastNotificationResponseAsync()
        .then((response) => {
          if (
            response &&
            response.notification.request.content.data?.surveyId &&
            response.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER
          ) {
            const surveyId = response.notification.request.content.data.surveyId;
            const scheduleId = response.notification.request.content.data.scheduleId;

            if (surveyId) {
              if (scheduleId) {
                router.push(`/survey/${surveyId}?scheduleId=${scheduleId}`);
              } else {
                router.push(`/survey/${surveyId}`);
              }
            }
          }
        })
        .catch(() => {});
    }
  }, [router]);

  useEffect(() => {
    if (Platform.OS !== 'web' || !('serviceWorker' in navigator)) return;

    let last = { url: '', at: 0 };
    const open = async (messageUrl?: string) => {
      const stored = await takePendingTarget();
      const url = stored ?? (isSurveyPath(messageUrl) ? messageUrl : null);
      if (!url || url === window.location.pathname + window.location.search) return;
      // The message and the resume event can both report the same tap.
      if (url === last.url && Date.now() - last.at < 3000) return;
      last = { url, at: Date.now() };
      router.push(url as Href);
    };

    let retry: ReturnType<typeof setTimeout> | undefined;
    const handleResume = () => {
      if (document.visibilityState !== 'visible') return;
      open();
      // The app can resume before the service worker has stored the target.
      clearTimeout(retry);
      retry = setTimeout(open, 1000);
    };
    const handleMessage = (event: MessageEvent) => {
      if (event.data?.type === 'EXPO_ROUTER_PUSH') open(event.data.url);
    };

    handleResume();
    navigator.serviceWorker.addEventListener('message', handleMessage);
    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('focus', handleResume);
    window.addEventListener('pageshow', handleResume);
    return () => {
      clearTimeout(retry);
      navigator.serviceWorker.removeEventListener('message', handleMessage);
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('focus', handleResume);
      window.removeEventListener('pageshow', handleResume);
    };
  }, [router]);

  useEffect(() => {
    if (Platform.OS === 'web') return;

    registerForPushNotificationsAsync()
      .then((token) => {
        if (token) {
          setExpoPushToken(token);
          saveTokenToSupabase(token);
        }
      })
      .catch(() => {});

    notificationListener.current = Notifications.addNotificationReceivedListener((notification) => {
      setNotification(notification);
    });

    responseListener.current = Notifications.addNotificationResponseReceivedListener((response) => {
      const surveyId = response.notification.request.content.data?.surveyId;
      const scheduleId = response.notification.request.content.data?.scheduleId;
      if (surveyId) {
        if (scheduleId) {
          router.push(`/survey/${surveyId}?scheduleId=${scheduleId}`);
        } else {
          router.push(`/survey/${surveyId}`);
        }
      }
    });

    return () => {
      if (notificationListener.current) {
        notificationListener.current.remove();
      }
      if (responseListener.current) {
        responseListener.current.remove();
      }
    };
  }, [router]);

  async function saveTokenToSupabase(token: string) {
    try {
      const pId = await getParticipantId();
      if (!pId) return;

      const { error } = await supabase
        .from('participants')
        .update({ push_token: token })
        .eq('id', pId);
      if (error) console.error('Failed to save push token to Supabase', error);
    } catch (e) {
      console.error('Failed to save push token to Supabase', e);
    }
  }

  async function registerForPushNotificationsAsync() {
    let token;

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'default',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#FF231F7C',
      });
    }

    if (Device.isDevice) {
      const { status: existingStatus } = await Notifications.getPermissionsAsync();
      let finalStatus = existingStatus;
      if (existingStatus !== 'granted') {
        const { status } = await Notifications.requestPermissionsAsync();
        finalStatus = status;
      }
      if (finalStatus !== 'granted') {
        // Did not get push permissions
        return;
      }
      try {
        const projectId = Constants?.expoConfig?.extra?.eas?.projectId ?? Constants?.easConfig?.projectId;
        token = (
          await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : { projectId: '00000000-0000-0000-0000-000000000000' })
        ).data;
      } catch {
        // Skipped in local development without EAS projectId
      }
    }

    return token;
  }

  return { expoPushToken, notification };
}

/**
 * Schedules upcoming pending EMA prompts into the native OS notification queue (7-day horizon)
 * so prompts fire reliably even when the phone is offline, and keeps participant IANA timezone in sync.
 */
export async function syncLocalNotificationsAndTimezone(
  schedules: { id: string; survey_id: string; trigger_time: string; status: string; surveys?: { title?: string } | null }[],
  participantId: string | null
) {
  try {
    const tz =
      (typeof Intl !== 'undefined' && Intl.DateTimeFormat().resolvedOptions().timeZone) ||
      'Europe/Helsinki';
    if (participantId) {
      const lastTz = await AsyncStorage.getItem(LAST_SYNCED_TZ_KEY);
      if (lastTz !== tz) {
        const { error } = await supabase.from('participants').update({ timezone: tz }).eq('id', participantId);
        if (!error) {
          await AsyncStorage.setItem(LAST_SYNCED_TZ_KEY, tz);
        }
      }
    }

    if (Platform.OS === 'web') return;

    await Notifications.cancelAllScheduledNotificationsAsync();
    const now = Date.now();
    const horizon = now + 7 * 24 * 3600 * 1000;
    const upcoming = schedules
      .filter((s) => s.status === 'pending')
      .filter((s) => {
        const ts = new Date(s.trigger_time).getTime();
        return ts > now + 10_000 && ts <= horizon;
      })
      .sort((a, b) => new Date(a.trigger_time).getTime() - new Date(b.trigger_time).getTime())
      .slice(0, 32);

    for (const s of upcoming) {
      const title = s.surveys?.title || 'New Survey Available';
      await Notifications.scheduleNotificationAsync({
        content: {
          title: 'EMA Check-in',
          body: title,
          sound: 'default',
          data: { surveyId: s.survey_id, scheduleId: s.id },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: new Date(s.trigger_time),
        },
      });
    }
  } catch (e) {
    console.warn('Local notification sync skipped:', e);
  }
}
