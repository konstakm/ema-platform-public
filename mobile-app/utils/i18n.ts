import { createInstance } from 'i18next';
import { initReactI18next } from 'react-i18next';
import AsyncStorage from '@react-native-async-storage/async-storage';

import en from '../locales/en.json';
import fi from '../locales/fi.json';

const STORE_LANGUAGE_KEY = 'settings.lang';

const deviceLanguage = (): 'fi' | 'en' => {
  try {
    const nav = typeof navigator !== 'undefined' ? navigator.language : '';
    const loc = nav || Intl.DateTimeFormat().resolvedOptions().locale || 'en';
    return loc.toLowerCase().startsWith('fi') ? 'fi' : 'en';
  } catch {
    return 'en';
  }
};

const languageDetectorPlugin = {
  type: 'languageDetector' as const,
  async: true,
  init: () => {},
  detect: async function (callback: (lang: string) => void) {
    try {
      const language = await AsyncStorage.getItem(STORE_LANGUAGE_KEY);
      callback(language || deviceLanguage());
    } catch {
      callback(deviceLanguage());
    }
  },
  cacheUserLanguage: async function (language: string) {
    try {
      await AsyncStorage.setItem(STORE_LANGUAGE_KEY, language);
    } catch {
      // ignore storage errors
    }
  },
};

const resources = {
  en: {
    translation: en,
  },
  fi: {
    translation: fi,
  },
};

const i18n = createInstance();

// Keep <html lang> in step with the UI language on web, so screen readers
// pick the right voice. +html.tsx only sets the initial value.
const syncDocumentLang = (lng: string | undefined) => {
  if (typeof document === 'undefined' || !lng) return;
  document.documentElement.lang = lng.startsWith('fi') ? 'fi' : 'en';
};
i18n.on('initialized', () => syncDocumentLang(i18n.language));
i18n.on('languageChanged', syncDocumentLang);

i18n
  .use(initReactI18next)
  .use(languageDetectorPlugin)
  .init({
    resources,
    compatibilityJSON: 'v4',
    fallbackLng: 'en',
    interpolation: {
      escapeValue: false, // react already safes from xss
    },
  });

export const getLocalizedField = (
  item: Record<string, unknown> | null | undefined,
  lang: string,
  field: string
): string => {
  if (!item) return '';
  const translations = item.translations as Record<string, Record<string, string>> | undefined;
  if (lang === 'en' || !translations?.[lang]?.[field]) {
    const val = item[field];
    return typeof val === 'string' ? val : '';
  }
  return translations[lang][field];
};

export default i18n;
