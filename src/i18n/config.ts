import * as obsidian from 'obsidian';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './locales/en/index.json';
import zh from './locales/zh/index.json';

const resources = {
  en: { translation: en },
  zh: { translation: zh },
};

// Initialize i18n with default settings
i18n
  .use(initReactI18next)
  .init({
    resources,
    lng: 'en', // Will be updated dynamically in plugin onload
    interpolation: {
      escapeValue: false, // React already escapes values
    },
    fallbackLng: 'en',
  });

// Function to detect and set the appropriate language
export const detectAndSetLanguage = (app: any) => {
  // Preserve an explicit plugin override. Otherwise use the Obsidian interface language.
  if (typeof localStorage !== 'undefined') {
    const saved = localStorage.getItem('obsidian-zotero-lang');
    if (saved && (saved === 'en' || saved === 'zh')) {
      i18n.changeLanguage(saved);
      return;
    }
  }

  // A vault locale can differ from the language selected in the app.
  const api = obsidian as typeof obsidian & { getLanguage?: () => string };
  const locale =
    api.getLanguage?.() ||
    (typeof localStorage !== 'undefined' && localStorage.getItem('language')) ||
    app.vault?.config?.locale ||
    (typeof navigator !== 'undefined' ? navigator.language : 'en');
  void i18n.changeLanguage(locale.toLowerCase().startsWith('zh') ? 'zh' : 'en');
};

export const setLanguagePreference = (lang: string) => {
  if (lang === 'en' || lang === 'zh') {
    localStorage.setItem('obsidian-zotero-lang', lang);
    i18n.changeLanguage(lang);
  }
};

export default i18n;