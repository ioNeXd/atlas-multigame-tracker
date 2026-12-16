import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  Globe2,
  RotateCcw,
  Search,
  Upload,
  X,
} from 'lucide-react';
import {
  TRANSLATION_KEYS,
  enStrings,
  generateLocaleFileSource,
  getLocaleCompletion,
  getTranslationKeySection,
  ptBRLocale,
  type TranslationKey,
  type TranslationSection,
} from '../i18n';
import { useI18n } from '../i18n/I18nContext';
import { LanguageFlag } from './LanguageFlag';

interface TranslationPanelModalProps {
  open: boolean;
  onClose: () => void;
}

const SECTION_LABELS: Record<TranslationSection, { en: string; pt: string }> = {
  nav: { en: 'Navigation & Header', pt: 'Navegação & Topo' },
  sidebar: { en: 'Sidebar', pt: 'Menu Lateral' },
  hub: { en: 'Atlas Hub', pt: 'Hub Atlas' },
  dashboard: { en: 'Unified Dashboard', pt: 'Painel Unificado' },
  game: { en: 'Game Tabs', pt: 'Abas do Jogo' },
  map: { en: 'Tactical Board & HUD', pt: 'Quadro Tático & HUD' },
  accounts: { en: 'Accounts & Profiles', pt: 'Contas & Perfis' },
  translations: { en: 'Translation Studio', pt: 'Painel de Traduções' },
  diagnostics: { en: 'API Diagnostics', pt: 'Diagnóstico de APIs' },
};

export const TranslationPanelModal = memo(function TranslationPanelModal({ open, onClose }: TranslationPanelModalProps) {
  const {
    localeCode,
    locales,
    setLocaleCode,
    t,
    customDraft,
    setCustomDraft,
    previewCustomDraft,
    setPreviewCustomDraft,
  } = useI18n();

  const [search, setSearch] = useState('');
  const [sectionFilter, setSectionFilter] = useState<'all' | TranslationSection>('all');
  const [newCode, setNewCode] = useState('es');
  const [newName, setNewName] = useState('Spanish');
  const [newNative, setNewNative] = useState('Español');
  const [contributor, setContributor] = useState('');
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const [rendered, setRendered] = useState(open);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    if (open) {
      setRendered(true);
      setExiting(false);
      return;
    }
    if (!rendered) return;
    setExiting(true);
    const timer = window.setTimeout(() => {
      setRendered(false);
      setExiting(false);
    }, 160);
    return () => window.clearTimeout(timer);
  }, [open, rendered]);

  const deferredSearch = useDeferredValue(search);

  const filteredKeys = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return TRANSLATION_KEYS.filter((key) => {
      if (sectionFilter !== 'all' && getTranslationKeySection(key) !== sectionFilter) {
        return false;
      }
      if (!q) return true;
      const enVal = enStrings[key].toLowerCase();
      const ptVal = (ptBRLocale.strings[key] ?? '').toLowerCase();
      const draftVal = (customDraft[key] ?? '').toLowerCase();
      return (
        key.toLowerCase().includes(q) ||
        enVal.includes(q) ||
        ptVal.includes(q) ||
        draftVal.includes(q)
      );
    });
  }, [deferredSearch, sectionFilter, customDraft]);

  const customizedCount = useMemo(
    () =>
      TRANSLATION_KEYS.filter((k) => {
        const val = customDraft[k];
        return typeof val === 'string' && val.trim().length > 0;
      }).length,
    [customDraft]
  );

  if (!rendered) return null;

  const handleCopyTs = async () => {
    const source = generateLocaleFileSource(
      {
        code: newCode,
        name: newName,
        nativeName: newNative,
        author: contributor || 'Community Contributor',
      },
      customDraft
    );
    try {
      await navigator.clipboard.writeText(source);
      setCopied(true);
      setNotice(
        localeCode === 'en'
          ? `Copied ${newCode || 'custom'}.ts to clipboard!`
          : `Arquivo ${newCode || 'custom'}.ts copiado para a área de transferência!`
      );
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setNotice(
        localeCode === 'en'
          ? 'Could not copy automatically — use Download .ts instead.'
          : 'Não foi possível copiar automaticamente — use o botão Baixar .ts.'
      );
    }
  };

  const handleDownloadTs = () => {
    const cleanCode = newCode.trim().replace(/[^a-zA-Z0-9_-]/g, '') || 'custom';
    const source = generateLocaleFileSource(
      {
        code: cleanCode,
        name: newName,
        nativeName: newNative,
        author: contributor || 'Community Contributor',
      },
      customDraft
    );
    const blob = new Blob([source], { type: 'text/typescript;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${cleanCode}.ts`;
    a.click();
    URL.revokeObjectURL(url);
    setNotice(
      localeCode === 'en'
        ? `Downloaded ${cleanCode}.ts! Place it in src/i18n/locales/${cleanCode}.ts and register it in src/i18n/index.ts.`
        : `Baixado ${cleanCode}.ts! Coloque em src/i18n/locales/${cleanCode}.ts e registre em src/i18n/index.ts.`
    );
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}')) as Record<string, string>;
        const next: Partial<Record<TranslationKey, string>> = {};
        let count = 0;
        for (const key of TRANSLATION_KEYS) {
          if (typeof parsed[key] === 'string' && parsed[key].trim().length > 0) {
            next[key] = parsed[key];
            count += 1;
          }
        }
        setCustomDraft(next);
        setNotice(
          localeCode === 'en'
            ? `Imported ${count} translated phrases from JSON.`
            : `${count} frases traduzidas importadas do JSON.`
        );
      } catch {
        setNotice(
          localeCode === 'en'
            ? 'Invalid JSON file for translations.'
            : 'Arquivo JSON inválido para traduções.'
        );
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const isEn = localeCode === 'en';

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/75 backdrop-blur-xs ${
        exiting ? 'animate-modal-backdrop-out pointer-events-none' : 'animate-modal-backdrop-in'
      }`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="translation-studio-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !exiting) {
          onClose();
        }
      }}
    >
      <div
        className={`surface-card w-full max-w-6xl rounded-2xl border shadow-2xl overflow-hidden max-h-[92vh] flex flex-col ${
          exiting ? 'animate-modal-panel-out' : 'animate-modal-panel-in'
        }`}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--theme-border)] flex items-start justify-between gap-4 shrink-0">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <Globe2 className="h-4 w-4 shrink-0" style={{ color: 'var(--game-accent)' }} />
              <h2
                id="translation-studio-title"
                className="font-display text-lg font-bold text-slate-900 dark:text-white"
              >
                {t('translations.title')}
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t('translations.subtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isEn ? 'Close translation studio' : 'Fechar painel de traduções'}
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-500/10 hover:text-slate-900 dark:hover:text-white shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Registered Locales Bar + New Language Metadata */}
        <div className="px-5 py-3.5 border-b border-[var(--theme-border)] surface-alt space-y-3 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {t('translations.registeredLocales')}:
              </span>
              {locales.map((loc) => {
                const stats = getLocaleCompletion(loc);
                const active = loc.code === localeCode && !previewCustomDraft;
                return (
                  <button
                    key={loc.code}
                    type="button"
                    onClick={() => {
                      setPreviewCustomDraft(false);
                      setLocaleCode(loc.code);
                    }}
                    className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                      active
                        ? 'border-[var(--game-accent)] bg-[var(--game-accent-soft)] text-slate-900 dark:text-white font-semibold'
                        : 'surface-card text-slate-600 dark:text-slate-300 hover:border-slate-400 dark:hover:border-slate-500'
                    }`}
                  >
                    <LanguageFlag flagCode={loc.flagCode} />
                    <span>{loc.nativeName}</span>
                    <span className="font-mono-tabular text-[10px] text-emerald-600 dark:text-emerald-400">
                      {stats.percent}%
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setPreviewCustomDraft(!previewCustomDraft)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  previewCustomDraft
                    ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'surface-card text-slate-700 dark:text-slate-200 hover:border-[var(--game-accent)]'
                }`}
              >
                {previewCustomDraft ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                <span>
                  {previewCustomDraft ? t('translations.stopPreview') : t('translations.previewLive')}
                </span>
              </button>
              <button
                type="button"
                onClick={handleCopyTs}
                className="surface-card inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-[var(--game-accent)] transition-colors"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? t('translations.copied') : t('translations.copyTs')}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadTs}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: 'var(--game-accent)',
                  color: 'var(--game-accent-fg)',
                }}
              >
                <Download className="h-3.5 w-3.5" />
                <span>{t('translations.downloadTs')}</span>
              </button>
            </div>
          </div>

          {/* Target New Language Metadata + Search/Filter */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
            <input
              type="text"
              value={newCode}
              onChange={(e) => setNewCode(e.target.value)}
              placeholder={t('translations.newLocaleCode')}
              aria-label={t('translations.newLocaleCode')}
              className="surface-card px-2.5 py-1.5 rounded-lg border text-xs text-slate-900 dark:text-white font-mono-tabular focus:outline-none focus:border-[var(--game-accent)]"
            />
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={t('translations.newLocaleName')}
              aria-label={t('translations.newLocaleName')}
              className="surface-card px-2.5 py-1.5 rounded-lg border text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[var(--game-accent)]"
            />
            <input
              type="text"
              value={newNative}
              onChange={(e) => setNewNative(e.target.value)}
              placeholder={t('translations.newLocaleNative')}
              aria-label={t('translations.newLocaleNative')}
              className="surface-card px-2.5 py-1.5 rounded-lg border text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[var(--game-accent)]"
            />
            <input
              type="text"
              value={contributor}
              onChange={(e) => setContributor(e.target.value)}
              placeholder={t('translations.contributorName')}
              aria-label={t('translations.contributorName')}
              className="surface-card px-2.5 py-1.5 rounded-lg border text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[var(--game-accent)]"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('translations.searchPlaceholder')}
                className="surface-card w-full pl-8 pr-3 py-1.5 rounded-lg border text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[var(--game-accent)]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <select
                value={sectionFilter}
                onChange={(e) => setSectionFilter(e.target.value as 'all' | TranslationSection)}
                aria-label={t('translations.allSections')}
                className="surface-card px-2.5 py-1.5 rounded-lg border text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[var(--game-accent)]"
              >
                <option value="all">{t('translations.allSections')} ({TRANSLATION_KEYS.length})</option>
                {(Object.keys(SECTION_LABELS) as TranslationSection[]).map((sec) => (
                  <option key={sec} value={sec}>
                    {isEn ? SECTION_LABELS[sec].en : SECTION_LABELS[sec].pt}
                  </option>
                ))}
              </select>

              <input
                ref={fileInputRef}
                type="file"
                accept="application/json"
                className="hidden"
                onChange={handleImportJson}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="surface-card inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs text-slate-600 dark:text-slate-300 hover:border-[var(--game-accent)]"
              >
                <Upload className="h-3 w-3" />
                <span>{t('translations.importJson')}</span>
              </button>

              {customizedCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setCustomDraft({});
                    setPreviewCustomDraft(false);
                  }}
                  className="surface-card inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs text-rose-500 hover:border-rose-500/60"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>{t('translations.resetDraft')}</span>
                </button>
              )}
            </div>
          </div>

          {notice && (
            <div className="rounded-lg px-3 py-2 text-xs font-medium border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
              {notice}
            </div>
          )}
        </div>

        {/* Editable Phrases Matrix */}
        <div className="flex-1 overflow-y-auto">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-10 surface-alt border-b border-[var(--theme-border)] text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-2.5 px-4 w-[18%]">{t('translations.colKey')}</th>
                <th className="py-2.5 px-3 w-[26%]">{t('translations.colEnglish')}</th>
                <th className="py-2.5 px-3 w-[26%]">{t('translations.colPortuguese')}</th>
                <th className="py-2.5 px-4 w-[30%]">{t('translations.colDraft')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--theme-border)]/70 text-xs">
              {filteredKeys.map((key) => {
                const draftVal = customDraft[key] ?? '';
                return (
                  <tr key={key} className="cv-row hover:bg-slate-500/5 align-top">
                    <td className="py-2.5 px-4 font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400 break-all">
                      {key}
                    </td>
                    <td className="py-2.5 px-3 text-slate-800 dark:text-slate-200 leading-relaxed">
                      {enStrings[key]}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 leading-relaxed">
                      {ptBRLocale.strings[key]}
                    </td>
                    <td className="py-2 px-4">
                      <input
                        type="text"
                        value={draftVal}
                        onChange={(e) => {
                          const val = e.target.value;
                          setCustomDraft((prev) => ({ ...prev, [key]: val }));
                        }}
                        placeholder={enStrings[key]}
                        aria-label={`Translation for ${key}`}
                        className="surface-alt w-full px-2.5 py-1.5 rounded-md border text-xs text-slate-900 dark:text-white placeholder:text-slate-400/70 focus:outline-none focus:border-[var(--game-accent)]"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[var(--theme-border)] surface-alt flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
          <span>{t('translations.howToHelp')}</span>
          <span className="font-mono-tabular font-semibold text-slate-700 dark:text-slate-200">
            {t('translations.translatedProgress', {
              done: customizedCount,
              total: TRANSLATION_KEYS.length,
            })}
          </span>
        </div>
      </div>
    </div>
  );
});
