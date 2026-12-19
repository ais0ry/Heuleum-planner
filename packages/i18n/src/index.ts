import i18next, { type i18n as I18n } from 'i18next';
import { initReactI18next } from 'react-i18next';
import { enUS, ko as koLocale, ru as ruLocale, type Locale } from 'date-fns/locale';
import en from './locales/en.json';
import ru from './locales/ru.json';
import ko from './locales/ko.json';

export type Lang = 'en' | 'ru' | 'ko';
export const LANGUAGES: { code: Lang; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'ru', label: 'Русский' },
  { code: 'ko', label: '한국어' },
];

export const resources = {
  en: { translation: en },
  ru: { translation: ru },
  ko: { translation: ko },
} as const;

/** Pick the UI language from the OS/browser preferences. */
export function detectLanguage(
  prefs: readonly string[] = typeof navigator !== 'undefined' ? navigator.languages : [],
): Lang {
  for (const p of prefs) {
    const base = p.toLowerCase().split('-')[0];
    if (base === 'ru' || base === 'ko' || base === 'en') return base;
    if (base === 'uk' || base === 'be' || base === 'kk') return 'ru';
  }
  return 'en';
}

export function resolveLanguage(setting: Lang | 'auto'): Lang {
  return setting === 'auto' ? detectLanguage() : setting;
}

export function initI18n(lang: Lang): I18n {
  if (!i18next.isInitialized) {
    void i18next.use(initReactI18next).init({
      resources,
      lng: lang,
      fallbackLng: 'en',
      interpolation: { escapeValue: false },
      returnNull: false,
    });
  } else if (i18next.language !== lang) {
    void i18next.changeLanguage(lang);
  }
  if (typeof document !== 'undefined') document.documentElement.lang = lang;
  return i18next;
}

export const dateLocales: Record<Lang, Locale> = { en: enUS, ru: ruLocale, ko: koLocale };

export function greetingKey(d = new Date()): 'morning' | 'afternoon' | 'evening' | 'night' {
  const h = d.getHours();
  if (h >= 5 && h < 12) return 'morning';
  if (h >= 12 && h < 18) return 'afternoon';
  if (h >= 18 && h < 23) return 'evening';
  return 'night';
}

export { i18next };
export { useTranslation, Trans } from 'react-i18next';
