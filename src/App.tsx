import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Globe2, Menu, PanelLeftOpen } from 'lucide-react';
import { AccountModal } from './components/AccountModal';
import { AtlasHub } from './components/AtlasHub';
import { AtlasLogo } from './components/AtlasLogo';
import { CentralDashboard } from './components/CentralDashboard';
import { GameHub } from './components/GameHub';
import { LanguageFlag } from './components/LanguageFlag';
import { Sidebar, type ActiveRoute } from './components/Sidebar';
import { TranslationPanelModal } from './components/TranslationPanelModal';
import { useI18n } from './i18n/I18nContext';
import { resolveAccessibleThemeColors } from './lib/analytics';
import {
  loadPersistedProfile,
  normalizeCookieProfile,
  savePersistedProfile,
} from './lib/cookieStore';
import {
  BUILTIN_GAMES,
  fetchGamePlayerProfile,
  fetchLiveGameCatalog,
  searchGamePlayers,
} from './lib/gameRegistry';
import type {
  CookieProfile,
  GameAdapter,
  LinkedAccount,
  LiveGameCatalog,
  PlayerProfileRole,
} from './lib/types';

const DEFAULT_DASHBOARD_PALETTE = {
  accent: '#3B82F6',
  secondary: '#10B981',
  dark: {
    canvas: '#0B0F17',
    surface: '#111722',
    surfaceAlt: '#0E131D',
    border: '#1E293B',
  },
  light: {
    canvas: '#E6EEF8',
    surface: '#F4F8FD',
    surfaceAlt: '#DAE6F5',
    border: '#B9CCE4',
  },
};

export default function App() {
  const { localeCode, locales, setLocaleCode, setPreviewCustomDraft, t } = useI18n();
  const [profile, setProfile] = useState<CookieProfile>(() => loadPersistedProfile());
  const [route, setRoute] = useState<ActiveRoute>({ type: 'hub' });
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [translationModalOpen, setTranslationModalOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [desktopSidebarCollapsed, setDesktopSidebarCollapsed] = useState(false);
  const [desktopSidebarWidth, setDesktopSidebarWidth] = useState(256);
  const [isSyncingProfileApi, setIsSyncingProfileApi] = useState(false);

  const normalizedProfile = useMemo(() => normalizeCookieProfile(profile), [profile]);
  const latestProfileRef = useRef<CookieProfile>(normalizedProfile);
  latestProfileRef.current = normalizedProfile;
  const profiles = normalizedProfile.profiles ?? [];
  const activeProfile = useMemo(
    () =>
      profiles.find((p) => p.id === normalizedProfile.activeProfileId) ??
      profiles[0] ??
      null,
    [profiles, normalizedProfile.activeProfileId]
  );
  const activeAccounts = activeProfile?.linkedAccounts ?? normalizedProfile.linkedAccounts;

  // Persist profile changes to cookie + localStorage automatically
  useEffect(() => {
    savePersistedProfile(normalizedProfile);
  }, [normalizedProfile]);

  // Sync dark/light class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (normalizedProfile.themeMode === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [normalizedProfile.themeMode]);

  const games: GameAdapter[] = useMemo(() => Object.values(BUILTIN_GAMES), []);
  const [liveCatalogs, setLiveCatalogs] = useState<Record<string, LiveGameCatalog>>({});

  // Preload official live catalogs for all registered games so item icons & portraits resolve globally
  useEffect(() => {
    let cancelled = false;
    Promise.all(
      games.map(async (g) => {
        const cat = await fetchLiveGameCatalog(g.id);
        return [g.id, cat] as const;
      })
    ).then((entries) => {
      if (cancelled) return;
      const next: Record<string, LiveGameCatalog> = {};
      for (const [id, cat] of entries) {
        if (cat) next[id] = cat;
      }
      setLiveCatalogs(next);
    });
    return () => {
      cancelled = true;
    };
  }, [games]);

  const activeGame = useMemo(() => {
    if (route.type !== 'game') return null;
    return games.find((g) => g.id === route.gameId) ?? games[0] ?? null;
  }, [route, games]);

  // Dynamically transform the ENTIRE interface palette (canvas, surfaces, borders, accents) per active game
  useEffect(() => {
    const root = document.documentElement;
    const isDark = normalizedProfile.themeMode === 'dark';
    const modeKey = isDark ? 'dark' : 'light';
    const surfaceSet = activeGame
      ? activeGame.theme[modeKey]
      : DEFAULT_DASHBOARD_PALETTE[modeKey];
    const targetAccent = activeGame?.theme.accent ?? DEFAULT_DASHBOARD_PALETTE.accent;
    const targetSecondary = activeGame?.theme.secondary ?? DEFAULT_DASHBOARD_PALETTE.secondary;

    const resolved = resolveAccessibleThemeColors(targetAccent, isDark, surfaceSet.canvas);

    root.style.setProperty('--theme-canvas', surfaceSet.canvas);
    root.style.setProperty('--theme-surface', surfaceSet.surface);
    root.style.setProperty('--theme-surface-alt', surfaceSet.surfaceAlt);
    root.style.setProperty('--theme-border', surfaceSet.border);

    root.style.setProperty('--game-accent', resolved.accent);
    root.style.setProperty('--game-accent-soft', resolved.accentSoft);
    root.style.setProperty('--game-accent-fg', resolved.accentFg);
    root.style.setProperty('--game-surface-tint', resolved.surfaceTint);
    root.style.setProperty('--game-secondary', targetSecondary);
  }, [activeGame, normalizedProfile.themeMode]);

  const handleToggleThemeMode = () => {
    setProfile((prev) =>
      normalizeCookieProfile({
        ...prev,
        themeMode: prev.themeMode === 'dark' ? 'light' : 'dark',
      })
    );
  };

  const handleSelectProfile = (profileId: string) => {
    setProfile((prev) => {
      const norm = normalizeCookieProfile(prev);
      const exists = (norm.profiles ?? []).some((p) => p.id === profileId);
      if (!exists) return norm;
      return normalizeCookieProfile({
        ...norm,
        activeProfileId: profileId,
      });
    });
  };

  const handleCreateProfile = (name: string, role: PlayerProfileRole) => {
    const cleanName = name.trim();
    if (!cleanName) return;
    setProfile((prev) => {
      const norm = normalizeCookieProfile(prev);
      const existing = norm.profiles ?? [];
      const newId = `profile-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const updatedExisting =
        role === 'main'
          ? existing.map((p) => ({ ...p, role: 'friend' as PlayerProfileRole }))
          : existing;
      const nextProfiles = [
        ...updatedExisting,
        {
          id: newId,
          name: cleanName.slice(0, 32),
          role,
          linkedAccounts: [],
          createdAt: new Date().toISOString(),
        },
      ];
      return normalizeCookieProfile({
        ...norm,
        profiles: nextProfiles,
        activeProfileId: newId,
      });
    });
  };

  const handleSetMainProfile = (profileId: string) => {
    setProfile((prev) => {
      const norm = normalizeCookieProfile(prev);
      const nextProfiles = (norm.profiles ?? []).map((p) => ({
        ...p,
        role: (p.id === profileId ? 'main' : 'friend') as PlayerProfileRole,
      }));
      return normalizeCookieProfile({
        ...norm,
        profiles: nextProfiles,
      });
    });
  };

  const handleRenameProfile = (profileId: string, newName: string) => {
    const clean = newName.trim();
    if (!clean) return;
    setProfile((prev) => {
      const norm = normalizeCookieProfile(prev);
      const nextProfiles = (norm.profiles ?? []).map((p) =>
        p.id === profileId ? { ...p, name: clean.slice(0, 32) } : p
      );
      return normalizeCookieProfile({
        ...norm,
        profiles: nextProfiles,
      });
    });
  };

  const handleDeleteProfile = (profileId: string) => {
    setProfile((prev) => {
      const norm = normalizeCookieProfile(prev);
      const current = norm.profiles ?? [];
      if (current.length === 0) return norm;
      const filtered = current.filter((p) => p.id !== profileId);
      const nextActive =
        norm.activeProfileId === profileId ? filtered[0]?.id : norm.activeProfileId;
      return normalizeCookieProfile({
        ...norm,
        profiles: filtered,
        activeProfileId: nextActive,
      });
    });
  };

  const handleAddAccount = (account: LinkedAccount) => {
    setProfile((prev) => {
      const norm = normalizeCookieProfile(prev);
      const existingProfiles = norm.profiles ?? [];
      if (existingProfiles.length === 0) {
        const inferredName =
          account.identifier.replace(/^steam:/i, '').split('#')[0].trim() || 'Meu Perfil';
        const newId = `profile-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        return normalizeCookieProfile({
          ...norm,
          profiles: [
            {
              id: newId,
              name: inferredName.slice(0, 32),
              role: 'main',
              linkedAccounts: [account],
              createdAt: new Date().toISOString(),
            },
          ],
          activeProfileId: newId,
        });
      }
      const targetId = norm.activeProfileId ?? existingProfiles[0].id;
      const nextProfiles = existingProfiles.map((p) =>
        p.id === targetId
          ? { ...p, linkedAccounts: [account, ...p.linkedAccounts] }
          : p
      );
      return normalizeCookieProfile({
        ...norm,
        profiles: nextProfiles,
      });
    });
  };

  const handleRemoveAccount = (accountId: string) => {
    setProfile((prev) => {
      const norm = normalizeCookieProfile(prev);
      const targetId = norm.activeProfileId;
      const nextProfiles = (norm.profiles ?? []).map((p) =>
        p.id === targetId
          ? { ...p, linkedAccounts: p.linkedAccounts.filter((a) => a.id !== accountId) }
          : p
      );
      return normalizeCookieProfile({
        ...norm,
        profiles: nextProfiles,
      });
    });
  };

  const handleChangePreferredApi = (gameId: string, providerId: string) => {
    setProfile((prev) =>
      normalizeCookieProfile({
        ...prev,
        preferredApis: { ...prev.preferredApis, [gameId]: providerId },
      })
    );
  };

  /**
   * Re-runs live public APIs for every linked account in the active profile (plus catalog refresh)
   * right after the user finishes configuring accounts/profiles in AccountModal.
   */
  const handleFinishAndSyncAccounts = useCallback(async () => {
    const current = normalizeCookieProfile(latestProfileRef.current);
    const currentProfiles = current.profiles ?? [];
    const target =
      currentProfiles.find((p) => p.id === current.activeProfileId) ?? currentProfiles[0] ?? null;

    setIsSyncingProfileApi(true);
    try {
      // 1. Refresh game catalogs in parallel
      const refreshedCatalogsPromise = Promise.all(
        games.map(async (g) => {
          const cat = await fetchLiveGameCatalog(g.id, true);
          return [g.id, cat] as const;
        })
      );

      // 2. Fetch live API stats (real rank, WR%, KDA, matches, playtime) for every linked account
      if (target && target.linkedAccounts.length > 0) {
        const updatedMap = new Map<string, Partial<LinkedAccount>>();

        await Promise.all(
          target.linkedAccounts.map(async (acc) => {
            try {
              let lookupId = acc.identifier.replace(/^steam:/i, '').trim();
              if (acc.gameId === 'deadlock' && !/^\d+$/.test(lookupId)) {
                const hits = await searchGamePlayers('deadlock', lookupId);
                if (hits[0]?.id) {
                  lookupId = hits[0].id;
                }
              }

              const livePlayer = await fetchGamePlayerProfile(acc.gameId, lookupId, {
                name: acc.identifier,
              });

              if (livePlayer) {
                const hours =
                  livePlayer.totalPlaytimeSeconds > 0
                    ? Number((livePlayer.totalPlaytimeSeconds / 3600).toFixed(1))
                    : acc.hoursPlayed30d;
                updatedMap.set(acc.id, {
                  region: livePlayer.region || acc.region,
                  rankLabel: livePlayer.rankLabel || 'Unranked',
                  lpOrRating: livePlayer.lpOrRating || 'API',
                  winRate:
                    Number.isFinite(livePlayer.winRate) && livePlayer.totalMatches > 0
                      ? Number(livePlayer.winRate.toFixed(1))
                      : acc.winRate,
                  avgKda:
                    Number.isFinite(livePlayer.avgKda) && livePlayer.totalMatches > 0
                      ? Number(livePlayer.avgKda.toFixed(2))
                      : acc.avgKda,
                  recentMatchesCount:
                    livePlayer.totalMatches > 0
                      ? livePlayer.totalMatches
                      : acc.recentMatchesCount,
                  hoursPlayed30d: hours,
                });
              } else if (
                acc.rankLabel.includes('Sincronizando') ||
                acc.rankLabel.includes('Syncing')
              ) {
                updatedMap.set(acc.id, {
                  rankLabel: acc.gameId === 'lol' ? 'Unranked (API)' : 'Unranked (API)',
                  lpOrRating: 'API',
                });
              }
            } catch {
              if (
                acc.rankLabel.includes('Sincronizando') ||
                acc.rankLabel.includes('Syncing')
              ) {
                updatedMap.set(acc.id, {
                  rankLabel: 'API Ready',
                  lpOrRating: 'API',
                });
              }
            }
          })
        );

        if (updatedMap.size > 0) {
          setProfile((prev) => {
            const norm = normalizeCookieProfile(prev);
            const nextProfiles = (norm.profiles ?? []).map((p) => {
              if (p.id !== target.id) return p;
              return {
                ...p,
                linkedAccounts: p.linkedAccounts.map((acc) => {
                  const patch = updatedMap.get(acc.id);
                  return patch ? { ...acc, ...patch } : acc;
                }),
              };
            });
            return normalizeCookieProfile({ ...norm, profiles: nextProfiles });
          });
        }
      }

      const refreshedEntries = await refreshedCatalogsPromise;
      setLiveCatalogs((prev) => {
        const next = { ...prev };
        for (const [id, cat] of refreshedEntries) {
          if (cat) next[id] = cat;
        }
        return next;
      });
    } finally {
      setIsSyncingProfileApi(false);
    }
  }, [games]);

  const handleExportProfileJson = () => {
    const blob = new Blob([JSON.stringify(normalizedProfile, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'atlas-cookie-profile.json';
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleImportProfileJson = (raw: string): { ok: boolean; message: string } => {
    try {
      const parsed = JSON.parse(raw) as Partial<CookieProfile>;
      if (!parsed || (!Array.isArray(parsed.linkedAccounts) && !Array.isArray(parsed.profiles))) {
        return { ok: false, message: 'Arquivo JSON inválido para perfil Atlas.' };
      }
      setProfile((prev) =>
        normalizeCookieProfile({
          ...prev,
          ...parsed,
          preferredApis: { ...prev.preferredApis, ...(parsed.preferredApis ?? {}) },
        })
      );
      return { ok: true, message: 'Perfis restaurados e salvos no cookie com sucesso.' };
    } catch {
      return { ok: false, message: 'Não foi possível ler o arquivo JSON selecionado.' };
    }
  };

  const topNavItems: Array<{ id: string; label: string; target: ActiveRoute; active: boolean }> = [
    { id: 'hub', label: t('nav.hub'), target: { type: 'hub' }, active: route.type === 'hub' },
    {
      id: 'dashboard',
      label: t('nav.dashboard'),
      target: { type: 'dashboard' },
      active: route.type === 'dashboard',
    },
    ...games.map((g) => ({
      id: g.id,
      label: g.name,
      target: { type: 'game', gameId: g.id } as ActiveRoute,
      active: route.type === 'game' && route.gameId === g.id,
    })),
  ];

  return (
    <div
      className="relative min-h-screen flex flex-col text-slate-900 dark:text-slate-100 transition-colors duration-200"
      style={{ backgroundColor: 'var(--theme-canvas)' }}
    >
      {/* Full-Viewport Official Game Atmospheric Background (Active when viewing a Game tab) */}
      {route.type === 'game' && activeGame && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
        >
          <img
            src={activeGame.heroBannerPath}
            alt=""
            referrerPolicy="no-referrer"
            className={`h-full w-full object-cover object-top transition-opacity duration-500 ${
              profile.themeMode === 'dark' ? 'opacity-25' : 'opacity-15'
            }`}
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                profile.themeMode === 'dark'
                  ? `linear-gradient(180deg, ${activeGame.theme.dark.canvas}8C 0%, ${activeGame.theme.dark.canvas}CC 38%, ${activeGame.theme.dark.canvas}F5 78%, ${activeGame.theme.dark.canvas} 100%)`
                  : `linear-gradient(180deg, ${activeGame.theme.light.canvas}A6 0%, ${activeGame.theme.light.canvas}D9 38%, ${activeGame.theme.light.canvas}F5 78%, ${activeGame.theme.light.canvas} 100%)`,
            }}
          />
        </div>
      )}

      {/* Strict 3-Zone Top Bar Contract */}
      <header
        className="sticky top-0 z-40 h-14 lg:h-16 backdrop-blur-sm border-b transition-colors duration-200"
        style={{
          backgroundColor: 'var(--theme-surface-alt)',
          borderColor: 'var(--theme-border)',
        }}
      >
        <div className="h-full max-w-[1600px] mx-auto px-4 lg:px-6 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark (+ Mobile Drawer & Desktop Sidebar Reopen Trigger) */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label={t('nav.openMenu')}
              className="lg:hidden flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-500/10 dark:text-slate-300"
            >
              <Menu className="h-5 w-5" />
            </button>
            {desktopSidebarCollapsed && (
              <button
                type="button"
                onClick={() => setDesktopSidebarCollapsed(false)}
                aria-label={t('nav.expandSidebar')}
                title={t('nav.expandSidebar')}
                className="hidden lg:flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-500/10 dark:text-slate-300 transition-colors"
              >
                <PanelLeftOpen className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setRoute({ type: 'hub' })}
              aria-label="Atlas — Hub"
              className="whitespace-nowrap shrink-0 hover:opacity-90 transition-opacity"
            >
              <AtlasLogo size="sm" />
            </button>
          </div>

          {/* Zone 2: Clean Single-Line Nav Links */}
          <nav
            aria-label="Navegação principal"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
            {topNavItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setRoute(item.target)}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  item.active
                    ? 'text-slate-900 dark:text-white border-[var(--game-accent)]'
                    : 'text-slate-600 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Language Flags + Translation Studio + Primary CTA */}
          <div className="flex items-center gap-2 shrink-0">
            <div
              className="hidden sm:inline-flex items-center gap-0.5 p-0.5 rounded-lg border border-[var(--theme-border)] surface-card"
              role="group"
              aria-label={t('nav.language')}
            >
              {locales.map((loc) => {
                const active = loc.code === localeCode;
                return (
                  <button
                    key={loc.code}
                    type="button"
                    aria-pressed={active}
                    title={`${loc.nativeName} (${loc.code})`}
                    aria-label={`Switch language to ${loc.nativeName}`}
                    onClick={() => {
                      setPreviewCustomDraft(false);
                      setLocaleCode(loc.code);
                    }}
                    className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                      active
                        ? 'bg-[var(--game-accent-soft)] text-slate-900 dark:text-white font-semibold'
                        : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white opacity-75 hover:opacity-100'
                    }`}
                  >
                    <LanguageFlag flagCode={loc.flagCode} className="h-3.5 w-5" />
                    <span className="hidden xl:inline">{loc.code === 'pt-BR' ? 'PT' : loc.code.toUpperCase()}</span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setTranslationModalOpen(true)}
                title={t('translations.title')}
                aria-label={t('nav.translations')}
                className="inline-flex items-center justify-center p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-500/10 transition-colors border-l border-[var(--theme-border)] ml-0.5 pl-2"
              >
                <Globe2 className="h-3.5 w-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setAccountModalOpen(true)}
              className="px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              style={{
                backgroundColor: 'var(--game-accent)',
                color: 'var(--game-accent-fg)',
              }}
            >
              {t('nav.linkAccount')}
            </button>
          </div>
        </div>
      </header>

      {/* Main Workspace Container (Collapsible/Resizable Sidebar + Content) */}
      <div className="relative z-10 flex-1 flex max-w-[1600px] w-full mx-auto">
        <Sidebar
          route={route}
          onNavigate={setRoute}
          games={games}
          accounts={activeAccounts}
          profiles={profiles}
          activeProfileId={activeProfile?.id}
          onSelectProfile={handleSelectProfile}
          themeMode={normalizedProfile.themeMode}
          onToggleThemeMode={handleToggleThemeMode}
          onOpenAccountModal={() => setAccountModalOpen(true)}
          onOpenTranslationModal={() => setTranslationModalOpen(true)}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
          desktopCollapsed={desktopSidebarCollapsed}
          onToggleDesktopCollapse={() => setDesktopSidebarCollapsed((prev) => !prev)}
          desktopWidth={desktopSidebarWidth}
          onResizeDesktopWidth={setDesktopSidebarWidth}
        />

        <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-8 py-6 lg:py-8">
          {route.type === 'hub' && (
            <AtlasHub
              games={games}
              accounts={activeAccounts}
              onSelectGame={(gameId) => setRoute({ type: 'game', gameId })}
              onOpenUnifiedDashboard={() => setRoute({ type: 'dashboard' })}
              onOpenAccountModal={() => setAccountModalOpen(true)}
            />
          )}

          {route.type === 'dashboard' && (
            <CentralDashboard
              games={games}
              accounts={activeAccounts}
              profiles={profiles}
              activeProfile={activeProfile}
              onSelectProfile={handleSelectProfile}
              liveCatalogs={liveCatalogs}
              themeMode={normalizedProfile.themeMode}
              onSelectGame={(gameId) => setRoute({ type: 'game', gameId })}
              onOpenAccountModal={() => setAccountModalOpen(true)}
            />
          )}

          {route.type === 'game' && activeGame && (
            <GameHub
              game={activeGame}
              preferredApiId={normalizedProfile.preferredApis[activeGame.id]}
              onChangePreferredApi={handleChangePreferredApi}
              linkedAccounts={activeAccounts.filter((a) => a.gameId === activeGame.id)}
              themeMode={normalizedProfile.themeMode}
              onOpenAccountModal={() => setAccountModalOpen(true)}
              onAddAccount={handleAddAccount}
            />
          )}
        </main>
      </div>

      {/* Quiet Footer */}
      <footer
        className="relative z-10 border-t py-5 px-6 text-xs text-slate-500 dark:text-slate-400"
        style={{ borderColor: 'var(--theme-border)' }}
      >
        <div className="max-w-[1600px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
          <p>{t('nav.footerCopy')}</p>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setTranslationModalOpen(true)}
              className="hover:text-slate-900 dark:hover:text-slate-200 transition-colors"
            >
              {t('nav.translations')}
            </button>
            <button
              type="button"
              onClick={() => setAccountModalOpen(true)}
              className="hover:text-slate-900 dark:hover:text-slate-200 transition-colors"
            >
              {t('nav.footerSync')}
            </button>
          </div>
        </div>
      </footer>

      <TranslationPanelModal
        open={translationModalOpen}
        onClose={() => setTranslationModalOpen(false)}
      />

      <AccountModal
        open={accountModalOpen}
        onClose={() => setAccountModalOpen(false)}
        onFinishAndSync={handleFinishAndSyncAccounts}
        isSyncingApi={isSyncingProfileApi}
        profile={normalizedProfile}
        games={games}
        accounts={activeAccounts}
        profiles={profiles}
        activeProfile={activeProfile}
        onSelectProfile={handleSelectProfile}
        onCreateProfile={handleCreateProfile}
        onSetMainProfile={handleSetMainProfile}
        onRenameProfile={handleRenameProfile}
        onDeleteProfile={handleDeleteProfile}
        onAddAccount={handleAddAccount}
        onRemoveAccount={handleRemoveAccount}
        onExportJson={handleExportProfileJson}
        onImportJson={handleImportProfileJson}
      />
    </div>
  );
}
