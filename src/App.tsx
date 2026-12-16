import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Globe2, Menu, PanelLeftOpen } from 'lucide-react';
import { AtlasHub } from './components/AtlasHub';
import { AtlasLogo } from './components/AtlasLogo';
import { LanguageFlag } from './components/LanguageFlag';
import { Sidebar, type ActiveRoute } from './components/Sidebar';
import { useI18n } from './i18n/I18nContext';

const loadCentralDashboard = () =>
  import('./components/CentralDashboard').then((m) => ({ default: m.CentralDashboard }));
const loadGameHub = () =>
  import('./components/GameHub').then((m) => ({ default: m.GameHub }));
const loadAccountModal = () =>
  import('./components/AccountModal').then((m) => ({ default: m.AccountModal }));
const loadTranslationModal = () =>
  import('./components/TranslationPanelModal').then((m) => ({
    default: m.TranslationPanelModal,
  }));
const loadApiDiagnosticsModal = () =>
  import('./components/ApiDiagnosticsModal').then((m) => ({
    default: m.ApiDiagnosticsModal,
  }));

const CentralDashboard = lazy(loadCentralDashboard);
const GameHub = lazy(loadGameHub);
const AccountModal = lazy(loadAccountModal);
const TranslationPanelModal = lazy(loadTranslationModal);
const ApiDiagnosticsModal = lazy(loadApiDiagnosticsModal);

function RouteLoadingFallback() {
  return (
    <div
      className="min-h-[360px] flex items-center justify-center rounded-xl border surface-card animate-pulse"
      role="status"
      aria-live="polite"
    >
      <div className="flex flex-col items-center gap-3">
        <div
          className="h-7 w-7 rounded-full border-2 border-t-transparent animate-spin"
          style={{ borderColor: 'var(--game-accent)', borderTopColor: 'transparent' }}
        />
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
          Carregando módulo...
        </span>
      </div>
    </div>
  );
}
import {
  getDefaultProviderIdForGame,
  getProfileSyncCacheKey,
  isProfileSyncedWithProvider,
  isSyntheticSteamDisplayName,
  normalizeDeadlockAccountId,
  resolveAccessibleThemeColors,
  selectBestSteamSearchHit,
} from './lib/analytics';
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
  PlayerProfileData,
  PlayerProfileRole,
  PlayerSearchHit,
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
  const [accountModalMounted, setAccountModalMounted] = useState(false);
  const [translationModalOpen, setTranslationModalOpen] = useState(false);
  const [translationModalMounted, setTranslationModalMounted] = useState(false);
  const [diagnosticsModalOpen, setDiagnosticsModalOpen] = useState(false);
  const [diagnosticsModalMounted, setDiagnosticsModalMounted] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [desktopSidebarCollapsed, setDesktopSidebarCollapsed] = useState(false);
  const [desktopSidebarWidth, setDesktopSidebarWidth] = useState(256);
  const [isSyncingProfileApi, setIsSyncingProfileApi] = useState(false);

  const handleOpenAccountModal = useCallback(() => {
    setAccountModalMounted(true);
    setAccountModalOpen(true);
  }, []);
  const handleCloseAccountModal = useCallback(() => setAccountModalOpen(false), []);
  const handleOpenTranslationModal = useCallback(() => {
    setTranslationModalMounted(true);
    setTranslationModalOpen(true);
  }, []);
  const handleCloseTranslationModal = useCallback(() => setTranslationModalOpen(false), []);
  const handleOpenDiagnosticsModal = useCallback(() => {
    setDiagnosticsModalMounted(true);
    setDiagnosticsModalOpen(true);
  }, []);
  const handleCloseDiagnosticsModal = useCallback(() => setDiagnosticsModalOpen(false), []);
  const handleCloseMobileMenu = useCallback(() => setMobileMenuOpen(false), []);
  const handleToggleDesktopCollapse = useCallback(
    () => setDesktopSidebarCollapsed((prev) => !prev),
    []
  );
  const [pendingInspectPlayer, setPendingInspectPlayer] = useState<{
    gameId: string;
    id: string;
    name: string;
    region?: string;
    avatarUrl?: string;
    ts: number;
  } | null>(null);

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
  const [livePlayerProfiles, setLivePlayerProfiles] = useState<Record<string, PlayerProfileData>>(
    {}
  );
  const [syncingAccountIds, setSyncingAccountIds] = useState<Record<string, boolean>>({});
  const [accountSyncErrors, setAccountSyncErrors] = useState<Record<string, string>>({});
  const inFlightSyncKeysRef = useRef<Set<string>>(new Set());
  const livePlayerProfilesRef = useRef<Record<string, PlayerProfileData>>({});
  livePlayerProfilesRef.current = livePlayerProfiles;

  const preferredApisSignature = useMemo(
    () =>
      games
        .map((g) => `${g.id}:${normalizedProfile.preferredApis[g.id] || getDefaultProviderIdForGame(g.id)}`)
        .join('|'),
    [games, normalizedProfile.preferredApis]
  );

  // Warm official live catalogs in the background after first paint on Hub (idle callback),
  // or immediately when the user is on Dashboard / a Game route.
  const routeNeedsImmediateCatalogs = route.type !== 'hub';
  useEffect(() => {
    let cancelled = false;
    let idleId: number | null = null;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    const runLoad = () => {
      Promise.all(
        games.map(async (g) => {
          const providerId =
            normalizedProfile.preferredApis[g.id] || getDefaultProviderIdForGame(g.id);
          const cat = await fetchLiveGameCatalog(g.id, false, providerId);
          return [g.id, cat] as const;
        })
      ).then((entries) => {
        if (cancelled) return;
        setLiveCatalogs((prev) => {
          const next: Record<string, LiveGameCatalog> = { ...prev };
          for (const [id, cat] of entries) {
            if (cat) next[id] = cat;
          }
          return next;
        });
      });
    };

    const idleWin =
      typeof window !== 'undefined'
        ? (window as Window & {
            requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
            cancelIdleCallback?: (id: number) => void;
          })
        : null;

    if (routeNeedsImmediateCatalogs) {
      runLoad();
    } else if (idleWin && typeof idleWin.requestIdleCallback === 'function') {
      idleId = idleWin.requestIdleCallback(runLoad, { timeout: 1400 });
    } else {
      timeoutId = globalThis.setTimeout(runLoad, 700);
    }

    return () => {
      cancelled = true;
      if (idleId !== null && idleWin && typeof idleWin.cancelIdleCallback === 'function') {
        idleWin.cancelIdleCallback(idleId);
      }
      if (timeoutId !== null) {
        globalThis.clearTimeout(timeoutId);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [games, preferredApisSignature, routeNeedsImmediateCatalogs]);

  const activeGame = useMemo(() => {
    if (route.type !== 'game') return null;
    return games.find((g) => g.id === route.gameId) ?? games[0] ?? null;
  }, [route, games]);

  const activeGameAccounts = useMemo(() => {
    if (!activeGame) return [];
    return activeAccounts.filter((a) => a.gameId === activeGame.id);
  }, [activeAccounts, activeGame]);

  const handleSelectGame = useCallback((gameId: string) => {
    setPendingInspectPlayer(null);
    setRoute({ type: 'game', gameId });
  }, []);

  const handleInspectPlayerFromHub = useCallback((gameId: string, hit: PlayerSearchHit) => {
    setPendingInspectPlayer({
      gameId,
      id: hit.id,
      name: hit.displayName,
      region: hit.region,
      avatarUrl: hit.avatarUrl,
      ts: Date.now(),
    });
    setRoute({ type: 'game', gameId });
  }, []);

  const handleOpenDashboard = useCallback(() => {
    setRoute({ type: 'dashboard' });
  }, []);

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

  const handleToggleThemeMode = useCallback(() => {
    setProfile((prev) =>
      normalizeCookieProfile({
        ...prev,
        themeMode: prev.themeMode === 'dark' ? 'light' : 'dark',
      })
    );
  }, []);

  const handleSelectProfile = useCallback((profileId: string) => {
    setProfile((prev) => {
      const norm = normalizeCookieProfile(prev);
      const exists = (norm.profiles ?? []).some((p) => p.id === profileId);
      if (!exists) return norm;
      return normalizeCookieProfile({
        ...norm,
        activeProfileId: profileId,
      });
    });
  }, []);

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

  const handleAddAccount = useCallback((account: LinkedAccount) => {
    setProfile((prev) => {
      const norm = normalizeCookieProfile(prev);
      const existingProfiles = norm.profiles ?? [];
      if (existingProfiles.length === 0) {
        const inferredName =
          (account.displayName || account.identifier)
            .replace(/^steam:/i, '')
            .split('#')[0]
            .trim() || 'Meu Perfil';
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
  }, []);

  const handleRemoveAccount = useCallback((accountId: string) => {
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
  }, []);

  const handleChangePreferredApi = useCallback((gameId: string, providerId: string) => {
    setProfile((prev) =>
      normalizeCookieProfile({
        ...prev,
        preferredApis: { ...prev.preferredApis, [gameId]: providerId },
      })
    );
  }, []);

  const handleCacheLiveProfile = useCallback(
    (account: LinkedAccount, profileData: PlayerProfileData) => {
      const chosenProvider =
        profileData.providerId ||
        latestProfileRef.current.preferredApis[account.gameId] ||
        getDefaultProviderIdForGame(account.gameId);
      const idKey = `${account.gameId}:${account.identifier.toLowerCase()}`;
      const scopedKey = getProfileSyncCacheKey(account.gameId, account.identifier, chosenProvider);
      const stamped: PlayerProfileData = {
        ...profileData,
        providerId: chosenProvider,
        syncedAt: profileData.syncedAt || new Date().toISOString(),
      };
      setLivePlayerProfiles((prev) => ({
        ...prev,
        [account.id]: stamped,
        [idKey]: stamped,
        [scopedKey]: stamped,
      }));
      setAccountSyncErrors((prev) => {
        if (!prev[account.id]) return prev;
        const next = { ...prev };
        delete next[account.id];
        return next;
      });
    },
    []
  );

  const syncSingleAccountLive = useCallback(
    async (
      acc: LinkedAccount,
      forceRefresh = false,
      providerOverride?: string
    ): Promise<PlayerProfileData | null> => {
      const chosenProvider =
        providerOverride ||
        latestProfileRef.current.preferredApis[acc.gameId] ||
        getDefaultProviderIdForGame(acc.gameId);
      const idKey = `${acc.gameId}:${acc.identifier.toLowerCase()}`;
      const scopedKey = getProfileSyncCacheKey(acc.gameId, acc.identifier, chosenProvider);
      const flightKey = `${acc.id}:${idKey}:${chosenProvider}`;
      if (!forceRefresh && inFlightSyncKeysRef.current.has(flightKey)) {
        const existing = livePlayerProfilesRef.current[acc.id] ?? livePlayerProfilesRef.current[scopedKey];
        return isProfileSyncedWithProvider(existing, acc.gameId, chosenProvider) ? existing : null;
      }

      inFlightSyncKeysRef.current.add(flightKey);
      setSyncingAccountIds((prev) => ({ ...prev, [acc.id]: true }));
      setAccountSyncErrors((prev) => {
        if (!prev[acc.id]) return prev;
        const next = { ...prev };
        delete next[acc.id];
        return next;
      });

      try {
        let lookupId = acc.identifier.trim();
        let resolvedAvatar: string | undefined;

        if (acc.gameId === 'deadlock') {
          const normalizedId = normalizeDeadlockAccountId(lookupId);
          if (normalizedId) {
            lookupId = normalizedId;
          } else {
            const cleanQuery = lookupId.replace(/^steam:/i, '').trim();
            const hits = await searchGamePlayers('deadlock', cleanQuery);
            const matched = selectBestSteamSearchHit(hits, cleanQuery);
            if (!matched) {
              setAccountSyncErrors((prev) => ({
                ...prev,
                [acc.id]: `Não encontramos uma conta Steam exata para "${acc.identifier}". Informe o Steam ID numérico (Steam3 ou Steam64).`,
              }));
              setProfile((prev) => {
                const norm = normalizeCookieProfile(prev);
                const nextProfiles = (norm.profiles ?? []).map((p) => ({
                  ...p,
                  linkedAccounts: p.linkedAccounts.map((item) =>
                    item.id === acc.id &&
                    (item.rankLabel.includes('Sincronizando') || item.rankLabel.includes('Syncing'))
                      ? { ...item, rankLabel: 'Conta não encontrada', lpOrRating: 'API' }
                      : item
                  ),
                }));
                return normalizeCookieProfile({ ...norm, profiles: nextProfiles });
              });
              return null;
            }
            lookupId = matched.id;
            resolvedAvatar = matched.avatarUrl;
          }
        }

        const preferredNameHint =
          acc.gameId === 'deadlock'
            ? acc.displayName && !isSyntheticSteamDisplayName(acc.displayName)
              ? acc.displayName
              : !isSyntheticSteamDisplayName(acc.identifier)
                ? acc.identifier
                : undefined
            : acc.displayName || acc.identifier;

        const livePlayer = await fetchGamePlayerProfile(acc.gameId, lookupId, {
          name: preferredNameHint,
          avatar: resolvedAvatar,
          region: acc.region,
          provider: chosenProvider,
          forceRefresh,
        });

        // Guard against stale responses if the user switched API provider while this request was in flight
        const currentProviderNow =
          latestProfileRef.current.preferredApis[acc.gameId] ||
          getDefaultProviderIdForGame(acc.gameId);
        if (currentProviderNow !== chosenProvider) {
          return null;
        }

        if (livePlayer) {
          const stamped: PlayerProfileData = {
            ...livePlayer,
            providerId: livePlayer.providerId || chosenProvider,
            syncedAt: livePlayer.syncedAt || new Date().toISOString(),
          };
          const updatedIdKey = `${acc.gameId}:${acc.identifier.toLowerCase()}`;
          const canonicalKey = getProfileSyncCacheKey(
            acc.gameId,
            stamped.displayName,
            chosenProvider
          );
          setLivePlayerProfiles((prev) => ({
            ...prev,
            [acc.id]: stamped,
            [updatedIdKey]: stamped,
            [scopedKey]: stamped,
            [canonicalKey]: stamped,
          }));

          const hours =
            stamped.totalPlaytimeSeconds > 0
              ? Number((stamped.totalPlaytimeSeconds / 3600).toFixed(1))
              : 0;

          const patch: Partial<LinkedAccount> = {
            displayName: stamped.displayName || acc.displayName,
            region: stamped.region || acc.region,
            rankLabel: stamped.rankLabel || 'Unranked',
            lpOrRating: stamped.lpOrRating || 'API',
            winRate:
              Number.isFinite(stamped.winRate) && stamped.totalMatches > 0
                ? Number(stamped.winRate.toFixed(1))
                : 0,
            avgKda:
              Number.isFinite(stamped.avgKda) && stamped.totalMatches > 0
                ? Number(stamped.avgKda.toFixed(2))
                : 0,
            recentMatchesCount: stamped.totalMatches,
            hoursPlayed30d: hours,
          };

          setProfile((prev) => {
            const norm = normalizeCookieProfile(prev);
            const resolvedCleanName =
              stamped.displayName && !isSyntheticSteamDisplayName(stamped.displayName)
                ? stamped.displayName.split('#')[0].trim()
                : '';
            const nextProfiles = (norm.profiles ?? []).map((p) => {
              const hasAccount = p.linkedAccounts.some((item) => item.id === acc.id);
              const shouldUpgradeProfileName =
                hasAccount &&
                Boolean(resolvedCleanName) &&
                (p.name.trim() === acc.identifier.trim() ||
                  p.name.trim() === acc.identifier.replace(/^steam:/i, '').trim() ||
                  isSyntheticSteamDisplayName(p.name));
              return {
                ...p,
                name: shouldUpgradeProfileName ? resolvedCleanName : p.name,
                linkedAccounts: p.linkedAccounts.map((item) =>
                  item.id === acc.id ? { ...item, ...patch } : item
                ),
              };
            });
            return normalizeCookieProfile({ ...norm, profiles: nextProfiles });
          });

          return stamped;
        }

        // Clear any stale profile from a previous provider so mismatched API data is never retained
        setLivePlayerProfiles((prev) => {
          const existing = prev[acc.id];
          if (!existing || isProfileSyncedWithProvider(existing, acc.gameId, chosenProvider)) {
            return prev;
          }
          const next = { ...prev };
          delete next[acc.id];
          return next;
        });

        setAccountSyncErrors((prev) => ({
          ...prev,
          [acc.id]:
            acc.gameId === 'lol'
              ? `Não foi possível encontrar "${acc.identifier}" no OP.GG (${acc.region || 'Auto'}). Verifique o Nome#Tag e a região.`
              : `Não foi possível carregar os dados públicos de "${acc.identifier}" na Deadlock API.`,
        }));

        setProfile((prev) => {
          const norm = normalizeCookieProfile(prev);
          const nextProfiles = (norm.profiles ?? []).map((p) => ({
            ...p,
            linkedAccounts: p.linkedAccounts.map((item) =>
              item.id === acc.id &&
              (item.rankLabel.includes('Sincronizando') || item.rankLabel.includes('Syncing'))
                ? { ...item, rankLabel: 'Não encontrado na API', lpOrRating: 'API' }
                : item
            ),
          }));
          return normalizeCookieProfile({ ...norm, profiles: nextProfiles });
        });

        return null;
      } catch {
        setAccountSyncErrors((prev) => ({
          ...prev,
          [acc.id]: `Falha temporária ao consultar os dados reais de "${acc.identifier}". Clique em Atualizar para tentar novamente.`,
        }));
        return null;
      } finally {
        inFlightSyncKeysRef.current.delete(flightKey);
        setSyncingAccountIds((prev) => {
          const next = { ...prev };
          delete next[acc.id];
          return next;
        });
      }
    },
    []
  );

  // Automatically fetch live API profiles for ALL linked accounts across saved profiles (active + friends)
  // and immediately re-sync whenever the user switches the chosen API provider for any game!
  const allSavedAccounts = useMemo(() => {
    const seen = new Set<string>();
    const list: LinkedAccount[] = [];
    for (const acc of activeAccounts) {
      if (!seen.has(acc.id)) {
        seen.add(acc.id);
        list.push(acc);
      }
    }
    for (const p of profiles) {
      for (const acc of p.linkedAccounts) {
        if (!seen.has(acc.id)) {
          seen.add(acc.id);
          list.push(acc);
        }
      }
    }
    return list;
  }, [activeAccounts, profiles]);

  const allAccountsSyncSignature = useMemo(
    () =>
      allSavedAccounts
        .map((a) => `${a.id}:${a.gameId}:${a.identifier}:${a.region}`)
        .join('|'),
    [allSavedAccounts]
  );

  useEffect(() => {
    if (allSavedAccounts.length === 0) return;
    for (const acc of allSavedAccounts) {
      const chosenProvider =
        normalizedProfile.preferredApis[acc.gameId] || getDefaultProviderIdForGame(acc.gameId);
      const cachedForAccount = livePlayerProfilesRef.current[acc.id];
      const alreadySyncedWithChosenApi = isProfileSyncedWithProvider(
        cachedForAccount,
        acc.gameId,
        chosenProvider
      );
      if (!alreadySyncedWithChosenApi) {
        void syncSingleAccountLive(acc, false, chosenProvider);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allAccountsSyncSignature, preferredApisSignature, syncSingleAccountLive]);

  /**
   * Re-runs live public APIs for every linked account in the active profile right after
   * the user finishes configuring accounts/profiles in AccountModal (without blocking on full catalog reloads).
   */
  const handleFinishAndSyncAccounts = useCallback(async () => {
    const current = normalizeCookieProfile(latestProfileRef.current);
    const currentProfiles = current.profiles ?? [];
    const target =
      currentProfiles.find((p) => p.id === current.activeProfileId) ?? currentProfiles[0] ?? null;

    if (!target || target.linkedAccounts.length === 0) return;

    setIsSyncingProfileApi(true);
    try {
      await Promise.all(target.linkedAccounts.map((acc) => syncSingleAccountLive(acc, true)));
    } finally {
      setIsSyncingProfileApi(false);
    }
  }, [syncSingleAccountLive]);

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
              title="Atlas — Hub"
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
                onMouseEnter={() => {
                  if (item.target.type === 'dashboard') void loadCentralDashboard();
                  else if (item.target.type === 'game') void loadGameHub();
                }}
                onFocus={() => {
                  if (item.target.type === 'dashboard') void loadCentralDashboard();
                  else if (item.target.type === 'game') void loadGameHub();
                }}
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
                    onClick={() => {
                      setPreviewCustomDraft(false);
                      setLocaleCode(loc.code);
                    }}
                    className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[11px] font-medium transition-all duration-150 ${
                      active
                        ? 'bg-[var(--game-accent-soft)] text-slate-900 dark:text-white font-semibold'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white hover:bg-slate-500/10'
                    }`}
                  >
                    <LanguageFlag flagCode={loc.flagCode} className="h-3.5 w-5" />
                    <span className="hidden xl:inline">{loc.code === 'pt-BR' ? 'PT' : loc.code.toUpperCase()}</span>
                  </button>
                );
              })}
              <button
                type="button"
                onMouseEnter={() => void loadTranslationModal()}
                onClick={handleOpenTranslationModal}
                title={t('translations.title')}
                aria-label={t('nav.translations')}
                className="inline-flex items-center justify-center p-1.5 rounded-md text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white hover:bg-slate-500/10 transition-colors border-l border-[var(--theme-border)] ml-0.5 pl-2"
              >
                <Globe2 className="h-3.5 w-3.5" />
              </button>
            </div>

            <button
              type="button"
              data-testid="open-api-diagnostics-btn"
              onMouseEnter={() => void loadApiDiagnosticsModal()}
              onClick={handleOpenDiagnosticsModal}
              title={t('diagnostics.title')}
              className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg border border-[var(--theme-border)] surface-card text-xs font-medium text-slate-700 hover:text-slate-900 dark:text-slate-200 dark:hover:text-white hover:border-[var(--game-accent)] transition-colors whitespace-nowrap shrink-0"
            >
              <Activity className="h-3.5 w-3.5 text-[var(--game-accent)]" />
              <span className="hidden lg:inline">{t('nav.apiStatus')}</span>
            </button>

            <button
              type="button"
              onMouseEnter={() => void loadAccountModal()}
              onClick={handleOpenAccountModal}
              className="px-4 py-2 rounded-lg text-xs font-semibold transition-all duration-150 hover:opacity-95 active:scale-[0.98] whitespace-nowrap shrink-0"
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
          onOpenAccountModal={handleOpenAccountModal}
          onOpenTranslationModal={handleOpenTranslationModal}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={handleCloseMobileMenu}
          desktopCollapsed={desktopSidebarCollapsed}
          onToggleDesktopCollapse={handleToggleDesktopCollapse}
          desktopWidth={desktopSidebarWidth}
          onResizeDesktopWidth={setDesktopSidebarWidth}
        />

        <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-8 py-6 lg:py-8">
          <div
            key={route.type === 'game' ? `game:${route.gameId}` : route.type}
            className="animate-tab-panel-in"
          >
            {route.type === 'hub' && (
              <AtlasHub
                games={games}
                accounts={activeAccounts}
                livePlayerProfiles={livePlayerProfiles}
                onSelectGame={handleSelectGame}
                onInspectPlayer={handleInspectPlayerFromHub}
                onOpenUnifiedDashboard={handleOpenDashboard}
                onOpenAccountModal={handleOpenAccountModal}
              />
            )}

            {route.type === 'dashboard' && (
              <Suspense fallback={<RouteLoadingFallback />}>
                <CentralDashboard
                  games={games}
                  accounts={activeAccounts}
                  profiles={profiles}
                  activeProfile={activeProfile}
                  onSelectProfile={handleSelectProfile}
                  liveCatalogs={liveCatalogs}
                  livePlayerProfiles={livePlayerProfiles}
                  syncingAccountIds={syncingAccountIds}
                  preferredApis={normalizedProfile.preferredApis}
                  onRefreshAccounts={handleFinishAndSyncAccounts}
                  themeMode={normalizedProfile.themeMode}
                  onSelectGame={handleSelectGame}
                  onOpenAccountModal={handleOpenAccountModal}
                />
              </Suspense>
            )}

            {route.type === 'game' && activeGame && (
              <Suspense fallback={<RouteLoadingFallback />}>
                <GameHub
                  game={activeGame}
                  initialCatalog={liveCatalogs[activeGame.id] ?? null}
                  preferredApiId={normalizedProfile.preferredApis[activeGame.id]}
                  onChangePreferredApi={handleChangePreferredApi}
                  linkedAccounts={activeGameAccounts}
                  livePlayerProfiles={livePlayerProfiles}
                  syncingAccountIds={syncingAccountIds}
                  accountSyncErrors={accountSyncErrors}
                  onRefreshAccountLive={syncSingleAccountLive}
                  onCacheLiveProfile={handleCacheLiveProfile}
                  themeMode={normalizedProfile.themeMode}
                  initialInspectTarget={
                    pendingInspectPlayer && pendingInspectPlayer.gameId === activeGame.id
                      ? pendingInspectPlayer
                      : null
                  }
                  onOpenAccountModal={handleOpenAccountModal}
                  onAddAccount={handleAddAccount}
                />
              </Suspense>
            )}
          </div>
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
              onClick={handleOpenDiagnosticsModal}
              className="hover:text-slate-900 dark:hover:text-slate-200 transition-colors"
            >
              {t('nav.apiStatus')}
            </button>
            <button
              type="button"
              onClick={handleOpenTranslationModal}
              className="hover:text-slate-900 dark:hover:text-slate-200 transition-colors"
            >
              {t('nav.translations')}
            </button>
            <button
              type="button"
              onClick={handleOpenAccountModal}
              className="hover:text-slate-900 dark:hover:text-slate-200 transition-colors"
            >
              {t('nav.footerSync')}
            </button>
          </div>
        </div>
      </footer>

      {diagnosticsModalMounted && (
        <Suspense fallback={null}>
          <ApiDiagnosticsModal
            open={diagnosticsModalOpen}
            onClose={handleCloseDiagnosticsModal}
          />
        </Suspense>
      )}

      {translationModalMounted && (
        <Suspense fallback={null}>
          <TranslationPanelModal
            open={translationModalOpen}
            onClose={handleCloseTranslationModal}
          />
        </Suspense>
      )}

      {accountModalMounted && (
        <Suspense fallback={null}>
          <AccountModal
            open={accountModalOpen}
            onClose={handleCloseAccountModal}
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
        </Suspense>
      )}
    </div>
  );
}
