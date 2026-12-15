import { memo, useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  Crown,
  Globe2,
  LayoutDashboard,
  Moon,
  PanelLeftClose,
  Plus,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { computeProfileSummary } from '../lib/analytics';
import type { GameAdapter, LinkedAccount, PlayerProfileGroup } from '../lib/types';
import { AtlasLogo } from './AtlasLogo';
import { GameIcon } from './GameIcons';
import { LanguageFlag } from './LanguageFlag';

export type ActiveRoute =
  | { type: 'hub' }
  | { type: 'dashboard' }
  | { type: 'game'; gameId: string };

interface SidebarProps {
  route: ActiveRoute;
  onNavigate: (route: ActiveRoute) => void;
  games: GameAdapter[];
  accounts: LinkedAccount[];
  profiles: PlayerProfileGroup[];
  activeProfileId?: string;
  onSelectProfile: (profileId: string) => void;
  themeMode: 'dark' | 'light';
  onToggleThemeMode: () => void;
  onOpenAccountModal: () => void;
  onOpenTranslationModal: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  desktopCollapsed: boolean;
  onToggleDesktopCollapse: () => void;
  desktopWidth: number;
  onResizeDesktopWidth: (nextWidth: number) => void;
}

export const Sidebar = memo(function Sidebar({
  route,
  onNavigate,
  games,
  accounts,
  profiles,
  activeProfileId,
  onSelectProfile,
  themeMode,
  onToggleThemeMode,
  onOpenAccountModal,
  onOpenTranslationModal,
  mobileOpen,
  onCloseMobile,
  desktopCollapsed,
  onToggleDesktopCollapse,
  desktopWidth,
  onResizeDesktopWidth,
}: SidebarProps) {
  const { localeCode, locales, setLocaleCode, setPreviewCustomDraft, t } = useI18n();
  const [isDraggingResize, setIsDraggingResize] = useState(false);
  const [drawerRendered, setDrawerRendered] = useState(mobileOpen);
  const [drawerExiting, setDrawerExiting] = useState(false);

  useEffect(() => {
    if (mobileOpen) {
      setDrawerRendered(true);
      setDrawerExiting(false);
      return;
    }
    if (!drawerRendered) return;
    setDrawerExiting(true);
    const timer = window.setTimeout(() => {
      setDrawerRendered(false);
      setDrawerExiting(false);
    }, 175);
    return () => window.clearTimeout(timer);
  }, [mobileOpen, drawerRendered]);

  const profileSummaries = useMemo(
    () => profiles.map((p) => ({ group: p, stats: computeProfileSummary(p, games) })),
    [profiles, games]
  );

  const handleSelect = (next: ActiveRoute) => {
    onNavigate(next);
    onCloseMobile();
  };

  const handleStartResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingResize(true);
    const startX = e.clientX;
    const startWidth = desktopWidth;

    const onMove = (ev: PointerEvent) => {
      const delta = ev.clientX - startX;
      const clamped = Math.max(216, Math.min(340, startWidth + delta));
      onResizeDesktopWidth(clamped);
    };

    const onUp = () => {
      setIsDraggingResize(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const activeProfile = profiles.find((p) => p.id === activeProfileId) ?? profiles[0] ?? null;

  const content = (
    <div className="flex h-full flex-col justify-between p-4 gap-5 overflow-y-auto">
      <div className="space-y-6">
        {/* Top Row: Close on mobile / Collapse toggle on desktop */}
        <div className="flex items-center justify-between gap-2">
          <span className="lg:hidden">
            <AtlasLogo size="sm" />
          </span>
          <span className="hidden lg:inline text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {t('sidebar.navigation')}
          </span>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Fechar menu"
            className="lg:hidden p-1.5 rounded-md text-slate-500 hover:bg-slate-500/10"
          >
            <X className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onToggleDesktopCollapse}
            title={t('sidebar.collapse')}
            aria-label={t('sidebar.collapse')}
            className="hidden lg:flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-500/10 transition-colors"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        </div>

        {/* Section 1: Visão Geral */}
        <div className="space-y-1">
          <p className="px-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {t('sidebar.general')}
          </p>
          <button
            type="button"
            onClick={() => handleSelect({ type: 'hub' })}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium border-l-2 transition-all duration-150 ${
              route.type === 'hub'
                ? 'bg-[var(--game-accent-soft)] border-[var(--game-accent)] text-slate-900 dark:text-white font-semibold'
                : 'border-transparent text-slate-700 dark:text-slate-300 hover:bg-slate-500/10'
            }`}
          >
            <Compass
              className="h-4 w-4 shrink-0"
              style={route.type === 'hub' ? { color: 'var(--game-accent)' } : undefined}
              aria-hidden="true"
            />
            <span className="truncate">{t('nav.hub')}</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelect({ type: 'dashboard' })}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium border-l-2 transition-all duration-150 ${
              route.type === 'dashboard'
                ? 'bg-[var(--game-accent-soft)] border-[var(--game-accent)] text-slate-900 dark:text-white font-semibold'
                : 'border-transparent text-slate-700 dark:text-slate-300 hover:bg-slate-500/10'
            }`}
          >
            <LayoutDashboard
              className="h-4 w-4 shrink-0"
              style={route.type === 'dashboard' ? { color: 'var(--game-accent)' } : undefined}
              aria-hidden="true"
            />
            <span className="truncate">{t('nav.dashboard')}</span>
          </button>
        </div>

        {/* Section 2: Jogos */}
        <div className="space-y-1">
          <p className="px-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {t('sidebar.games')} ({games.length})
          </p>
          {games.map((g) => {
            const active = route.type === 'game' && route.gameId === g.id;
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => handleSelect({ type: 'game', gameId: g.id })}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-sm font-medium border-l-2 transition-all duration-150 ${
                  active
                    ? 'bg-[var(--game-accent-soft)] border-[var(--game-accent)] text-slate-900 dark:text-white font-semibold'
                    : 'border-transparent text-slate-700 dark:text-slate-300 hover:bg-slate-500/10'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <GameIcon
                    gameId={g.id}
                    shortName={g.shortName}
                    accentColor={g.theme.accent}
                    className="h-5 w-5"
                  />
                  <span className="truncate">{g.name}</span>
                </span>
                <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                  {g.patch}
                </span>
              </button>
            );
          })}
        </div>

        {/* Section 3: Perfis Salvos no Cookie (Principal + Amigos) with WR% & KDA */}
        <div className="space-y-2">
          <div className="px-2.5 flex items-center justify-between">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Users className="h-3 w-3" />
              <span>{t('sidebar.profiles')} ({profiles.length})</span>
            </p>
            <button
              type="button"
              onClick={() => {
                onOpenAccountModal();
                onCloseMobile();
              }}
              aria-label="Criar ou gerenciar perfis"
              title="Gerenciar perfis (Principal e Amigos)"
              className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white p-0.5 rounded"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          {profileSummaries.length === 0 ? (
            <button
              type="button"
              onClick={() => {
                onOpenAccountModal();
                onCloseMobile();
              }}
              className="w-full px-3 py-2.5 rounded-lg border border-dashed border-slate-400/50 dark:border-slate-700 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 text-left transition-colors"
            >
              {t('sidebar.createProfileCta')}
            </button>
          ) : (
            <div className="space-y-1.5">
              {profileSummaries.map(({ group, stats }) => {
                const isSelected = group.id === activeProfile?.id;
                const isMain = group.role === 'main';
                return (
                  <button
                    key={group.id}
                    type="button"
                    onClick={() => onSelectProfile(group.id)}
                    className={`w-full text-left px-2.5 py-2 rounded-lg border transition-colors ${
                      isSelected
                        ? 'border-[var(--game-accent)] bg-[var(--game-accent-soft)]'
                        : 'surface-alt border-[var(--theme-border)] hover:border-slate-400 dark:hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="flex items-center gap-1.5 min-w-0">
                        {isMain && (
                          <Crown
                            className="h-3 w-3 text-amber-500 shrink-0"
                            aria-label="Perfil Principal"
                          />
                        )}
                        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {group.name}
                        </span>
                      </span>
                      {isSelected ? (
                        <Check className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--game-accent)' }} />
                      ) : (
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 shrink-0">
                          {isMain ? 'Principal' : 'Amigo'}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2 text-[11px] font-mono-tabular">
                      {stats.accountsCount > 0 ? (
                        <>
                          <span
                            className={`font-semibold ${
                              stats.winRate >= 52
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : stats.winRate < 48
                                  ? 'text-rose-500'
                                  : 'text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            WR {stats.winRate.toFixed(1)}%
                          </span>
                          <span className="text-slate-500 dark:text-slate-400">
                            KDA {stats.avgKda.toFixed(2)}
                          </span>
                        </>
                      ) : (
                        <span className="text-slate-400 font-sans">Sem contas vinculadas</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Section 4: Contas do Perfil Ativo */}
        <div className="space-y-2">
          <div className="px-2.5 flex items-center justify-between">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 truncate">
              {t('sidebar.accounts')} ({accounts.length})
            </p>
            <button
              type="button"
              onClick={() => {
                onOpenAccountModal();
                onCloseMobile();
              }}
              aria-label="Vincular conta ao perfil ativo"
              className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white p-0.5 rounded"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          {accounts.length === 0 ? (
            <button
              type="button"
              onClick={() => {
                onOpenAccountModal();
                onCloseMobile();
              }}
              className="w-full px-3 py-2.5 rounded-lg border border-dashed border-slate-400/50 dark:border-slate-700 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 text-left transition-colors"
            >
              {activeProfile
                ? t('sidebar.linkAccountTo', { name: activeProfile.name })
                : t('sidebar.linkFirstAccountCta')}
            </button>
          ) : (
            <div className="space-y-1.5">
              {accounts.map((acc) => (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => handleSelect({ type: 'game', gameId: acc.gameId })}
                  className="surface-alt w-full text-left px-2.5 py-2 rounded-lg border hover:border-[var(--game-accent)] transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {acc.displayName || acc.identifier}
                    </span>
                    <span className="text-[10px] font-mono-tabular text-emerald-600 dark:text-emerald-400 shrink-0">
                      {acc.winRate.toFixed(0)}%
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    <span className="truncate">{acc.rankLabel}</span>
                    <span className="font-mono-tabular shrink-0">{acc.avgKda.toFixed(2)} KDA</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Language Flags + Translation Studio + Theme Toggle */}
      <div
        className="pt-4 border-t space-y-2"
        style={{ borderColor: 'var(--theme-border)' }}
      >
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1 flex-1" role="group" aria-label={t('sidebar.languageLabel')}>
            {locales.map((loc) => {
              const active = loc.code === localeCode;
              return (
                <button
                  key={loc.code}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setPreviewCustomDraft(false);
                    setLocaleCode(loc.code);
                  }}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg border text-[11px] font-medium transition-colors ${
                    active
                      ? 'border-[var(--game-accent)] bg-[var(--game-accent-soft)] text-slate-900 dark:text-white font-semibold'
                      : 'surface-alt border-[var(--theme-border)] text-slate-600 dark:text-slate-300 hover:border-slate-400 dark:hover:border-slate-600'
                  }`}
                >
                  <LanguageFlag flagCode={loc.flagCode} className="h-3 w-4.5" />
                  <span>{loc.code === 'pt-BR' ? 'PT-BR' : loc.code.toUpperCase()}</span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => {
              onOpenTranslationModal();
              onCloseMobile();
            }}
            title={t('sidebar.openTranslations')}
            aria-label={t('sidebar.openTranslations')}
            className="surface-alt p-1.5 rounded-lg border border-[var(--theme-border)] text-slate-500 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white hover:border-[var(--game-accent)] transition-colors shrink-0"
          >
            <Globe2 className="h-3.5 w-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleThemeMode}
          title="Alternar modo claro e escuro"
          className="surface-alt w-full flex items-center justify-between px-3 py-2 rounded-lg border text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[var(--game-accent)] transition-colors"
        >
          <span className="flex items-center gap-2">
            {themeMode === 'dark' ? (
              <Moon className="h-3.5 w-3.5 text-slate-400" />
            ) : (
              <Sun className="h-3.5 w-3.5 text-amber-500" />
            )}
            <span>{themeMode === 'dark' ? t('sidebar.darkMode') : t('sidebar.lightMode')}</span>
          </span>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">{t('sidebar.toggleTheme')}</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Collapsible & Resizable Rail */}
      <aside
        aria-label="Navegação lateral de jogos"
        style={{
          width: desktopCollapsed ? 0 : desktopWidth,
          backgroundColor: 'var(--theme-surface-alt)',
          borderColor: 'var(--theme-border)',
        }}
        className={`hidden lg:block relative shrink-0 sticky top-16 h-[calc(100vh-4rem)] transition-[width] duration-150 ${
          desktopCollapsed ? 'overflow-hidden border-r-0' : 'border-r'
        } ${isDraggingResize ? 'transition-none select-none' : ''}`}
      >
        {!desktopCollapsed && content}

        {/* Drag Resize Handle */}
        {!desktopCollapsed && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Redimensionar menu lateral"
            title="Arraste para redimensionar o menu lateral"
            onPointerDown={handleStartResize}
            className={`absolute top-0 right-0 h-full w-1.5 cursor-col-resize z-20 transition-colors ${
              isDraggingResize ? 'bg-[var(--game-accent)]' : 'hover:bg-[var(--game-accent)]/60'
            }`}
          />
        )}

        {/* Floating Collapse Pill Button on Edge */}
        {!desktopCollapsed && (
          <button
            type="button"
            onClick={onToggleDesktopCollapse}
            title="Esconder menu lateral"
            aria-label="Esconder menu lateral"
            className="surface-card absolute -right-3 top-6 z-30 flex h-6 w-6 items-center justify-center rounded-full border shadow-sm text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white transition-colors"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
        )}
      </aside>

      {/* Reopen button when collapsed on desktop */}
      {desktopCollapsed && (
        <button
          type="button"
          onClick={onToggleDesktopCollapse}
          title="Abrir menu lateral"
          aria-label="Abrir menu lateral"
          className="surface-card hidden lg:flex fixed left-2 top-20 z-30 h-8 w-8 items-center justify-center rounded-lg border shadow-md text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white hover:border-[var(--game-accent)] transition-colors"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      )}

      {/* Mobile Drawer */}
      {drawerRendered && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className={`fixed inset-0 bg-slate-950/60 backdrop-blur-xs ${
              drawerExiting ? 'animate-modal-backdrop-out pointer-events-none' : 'animate-modal-backdrop-in'
            }`}
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside
            className={`relative z-10 w-72 max-w-[82vw] h-full border-r shadow-2xl ${
              drawerExiting ? 'animate-drawer-out' : 'animate-drawer-in'
            }`}
            style={{
              backgroundColor: 'var(--theme-surface-alt)',
              borderColor: 'var(--theme-border)',
            }}
          >
            {content}
          </aside>
        </div>
      )}
    </>
  );
});
