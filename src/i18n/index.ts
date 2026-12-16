import { enLocale, enStrings } from './locales/en';
import { ptBRLocale } from './locales/pt-BR';
import type {
  FlagCode,
  LocaleDefinition,
  TranslationDictionary,
  TranslationKey,
  TranslationSection,
} from './types';

/**
 * SINGLE REGISTRY FOR ALL ATLAS LANGUAGES.
 * To contribute a new language:
 *   1. Add `src/i18n/locales/<code>.ts` (you can export it directly from the in-app Translation Studio).
 *   2. Import it above and append it to `REGISTERED_LOCALES` below.
 */
export const REGISTERED_LOCALES: LocaleDefinition[] = [ptBRLocale, enLocale];

export const DEFAULT_LOCALE_CODE = 'pt-BR';
export const BASE_LOCALE_CODE = 'en';
export const LOCALE_STORAGE_KEY = 'atlas_locale_v1';

export const TRANSLATION_KEYS = Object.keys(enStrings) as TranslationKey[];

export function getTranslationKeySection(key: TranslationKey): TranslationSection {
  const prefix = key.split('.')[0] as TranslationSection;
  const valid: TranslationSection[] = [
    'nav',
    'sidebar',
    'hub',
    'dashboard',
    'game',
    'map',
    'accounts',
    'translations',
    'diagnostics',
  ];
  return valid.includes(prefix) ? prefix : 'nav';
}

export function findLocaleDefinition(code: string): LocaleDefinition {
  const exact = REGISTERED_LOCALES.find(
    (loc) => loc.code.toLowerCase() === code.toLowerCase()
  );
  if (exact) return exact;
  const baseLang = code.split('-')[0].toLowerCase();
  const partial = REGISTERED_LOCALES.find(
    (loc) => loc.code.split('-')[0].toLowerCase() === baseLang
  );
  return partial ?? ptBRLocale;
}

export function interpolateTemplate(
  template: string,
  params?: Record<string, string | number>
): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, token: string) => {
    if (token in params) return String(params[token]);
    return match;
  });
}

export function translate(
  localeCode: string,
  key: TranslationKey,
  params?: Record<string, string | number>,
  customOverrides?: Partial<Record<TranslationKey, string>> | null
): string {
  const overrideVal = customOverrides?.[key];
  if (overrideVal && overrideVal.trim().length > 0) {
    return interpolateTemplate(overrideVal, params);
  }
  const locale = findLocaleDefinition(localeCode);
  const localized = locale.strings[key];
  const resolved = localized && localized.trim().length > 0 ? localized : enStrings[key];
  return interpolateTemplate(resolved, params);
}

export function getLocaleCompletion(locale: LocaleDefinition): {
  translated: number;
  total: number;
  percent: number;
} {
  const total = TRANSLATION_KEYS.length;
  const translated = TRANSLATION_KEYS.filter((k) => {
    const val = locale.strings[k];
    return typeof val === 'string' && val.trim().length > 0;
  }).length;
  return {
    translated,
    total,
    percent: total === 0 ? 100 : Math.round((translated / total) * 100),
  };
}

export function generateLocaleFileSource(
  meta: {
    code: string;
    name: string;
    nativeName: string;
    flagCode?: FlagCode;
    author?: string;
  },
  draftStrings: Partial<Record<TranslationKey, string>>
): string {
  const cleanCode = (meta.code || 'custom').trim().replace(/[^a-zA-Z0-9_-]/g, '') || 'custom';
  const camelId = cleanCode
    .replace(/[-_]+([a-zA-Z0-9])/g, (_, ch: string) => ch.toUpperCase())
    .replace(/^[^a-zA-Z]+/, 'loc');
  const exportStringsName = `${camelId}Strings`;
  const exportLocaleName = `${camelId}Locale`;

  const lines: string[] = [
    `import type { LocaleDefinition, TranslationDictionary } from '../types';`,
    ``,
    `export const ${exportStringsName}: Partial<TranslationDictionary> = {`,
  ];

  for (const key of TRANSLATION_KEYS) {
    const val = (draftStrings[key] ?? enStrings[key] ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    lines.push(`  '${key}': '${val}',`);
  }

  lines.push(`};`);
  lines.push(``);
  lines.push(`export const ${exportLocaleName}: LocaleDefinition = {`);
  lines.push(`  code: '${cleanCode}',`);
  lines.push(`  name: '${(meta.name || cleanCode).replace(/'/g, "\\'")}',`);
  lines.push(`  nativeName: '${(meta.nativeName || meta.name || cleanCode).replace(/'/g, "\\'")}',`);
  lines.push(`  flagCode: '${meta.flagCode ?? 'globe'}',`);
  lines.push(`  author: '${(meta.author || 'Community Contributor').replace(/'/g, "\\'")}',`);
  lines.push(`  strings: ${exportStringsName},`);
  lines.push(`};`);
  lines.push(``);

  return lines.join('\n');
}

export { enLocale, enStrings, ptBRLocale };
export type {
  FlagCode,
  LocaleDefinition,
  TranslationDictionary,
  TranslationKey,
  TranslationSection,
};
