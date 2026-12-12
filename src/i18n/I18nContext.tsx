import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  DEFAULT_LOCALE_CODE,
  LOCALE_STORAGE_KEY,
  REGISTERED_LOCALES,
  findLocaleDefinition,
  translate,
  type LocaleDefinition,
  type TranslationKey,
} from './index';

interface I18nContextValue {
  localeCode: string;
  activeLocale: LocaleDefinition;
  locales: LocaleDefinition[];
  setLocaleCode: (code: string) => void;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
  customDraft: Partial<Record<TranslationKey, string>>;
  setCustomDraft: React.Dispatch<React.SetStateAction<Partial<Record<TranslationKey, string>>>>;
  previewCustomDraft: boolean;
  setPreviewCustomDraft: (enabled: boolean) => void;
}

const I18nContext = createContext<I18nContextValue | null>(null);

function loadInitialLocale(): string {
  if (typeof window === 'undefined') return DEFAULT_LOCALE_CODE;
  try {
    const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved) return findLocaleDefinition(saved).code;
  } catch {
    // ignore storage errors
  }
  return DEFAULT_LOCALE_CODE;
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [localeCode, setLocaleCodeState] = useState<string>(loadInitialLocale);
  const [customDraft, setCustomDraft] = useState<Partial<Record<TranslationKey, string>>>({});
  const [previewCustomDraft, setPreviewCustomDraft] = useState(false);

  const activeLocale = useMemo(() => findLocaleDefinition(localeCode), [localeCode]);

  const setLocaleCode = useCallback((code: string) => {
    const resolved = findLocaleDefinition(code).code;
    setLocaleCodeState(resolved);
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, resolved);
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = activeLocale.code;
    }
  }, [activeLocale.code]);

  const t = useCallback(
    (key: TranslationKey, params?: Record<string, string | number>) =>
      translate(activeLocale.code, key, params, previewCustomDraft ? customDraft : null),
    [activeLocale.code, previewCustomDraft, customDraft]
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      localeCode: activeLocale.code,
      activeLocale,
      locales: REGISTERED_LOCALES,
      setLocaleCode,
      t,
      customDraft,
      setCustomDraft,
      previewCustomDraft,
      setPreviewCustomDraft,
    }),
    [activeLocale, setLocaleCode, t, customDraft, previewCustomDraft]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used within an I18nProvider');
  }
  return ctx;
}
