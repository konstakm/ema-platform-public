import { useEffect } from 'react';
import { Platform } from 'react-native';
import { useTranslation } from 'react-i18next';

const SCREEN_KEYS: Record<string, string> = {
  login: 'login',
  consent: 'consent',
  'participant-id': 'participant_id',
  'session-date': 'session_date',
  privacy: 'privacy',
  index: 'home',
  chat: 'chat',
  report: 'report',
  survey: 'survey',
};

/**
 * Sets the browser tab title from the current route, so screen readers and
 * tab lists can tell the screens apart (WCAG 2.4.2). Web only.
 */
export function useDocumentTitle(segments: string[]) {
  const { t, i18n } = useTranslation();
  const screen = segments[0] === '(app)' ? segments[1] ?? 'index' : segments[0] ?? 'login';
  const key = SCREEN_KEYS[screen];

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const app = t('titles.app');
    document.title = key ? `${t(`titles.${key}`)} – ${app}` : app;
  }, [key, t, i18n.language]);
}
