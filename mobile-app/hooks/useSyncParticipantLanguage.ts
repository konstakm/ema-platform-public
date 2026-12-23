import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { getParticipantId } from '../utils/participantStorage';
import { supabase } from '../utils/supabase';

const SUPPORTED = ['en', 'fi'];

/**
 * Keeps the participant's language on the server in step with the app's.
 * The choice was stored only on the device, so signing in again, the
 * dashboard and push reminders kept the language chosen when joining.
 * Runs once on entering the app and on every change, from any language switch.
 */
export function useSyncParticipantLanguage() {
  const { i18n } = useTranslation();

  useEffect(() => {
    const save = async (lng: string) => {
      const language = lng.slice(0, 2).toLowerCase();
      if (!SUPPORTED.includes(language)) return;
      const participantId = await getParticipantId().catch(() => null);
      if (!participantId) return;
      const { error } = await supabase
        .from('participants')
        .update({ language })
        .eq('id', participantId)
        .neq('language', language);
      // Best effort: the next change or app start tries again.
      if (error) console.warn('Could not save the language choice', error.code ?? 'unknown');
    };

    save(i18n.language);
    i18n.on('languageChanged', save);
    return () => {
      i18n.off('languageChanged', save);
    };
  }, [i18n]);
}
