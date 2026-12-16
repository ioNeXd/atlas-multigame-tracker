import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Clock, Database, RefreshCw } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { normalizeProviderId, rankApiProviders } from '../lib/analytics';
import { fetchLiveGameCatalog, syncLiveGameMetadata } from '../lib/gameRegistry';
import type {
  GameAdapter,
  LinkedAccount,
  LiveGameCatalog,
  LiveSyncResult,
  PlayerProfileData,
  TierEntry,
} from '../lib/types';

type GameSubTab = 'profile' | 'tierlist' | 'ranking' | 'items' | 'draft' | 'map' | 'patches';

const subViewLoaders = {
  profile: () => import('./PlayerProfileView').then((m) => ({ default: m.PlayerProfileView })),
  tierlist: () => import('./TierListView').then((m) => ({ default: m.TierListView })),
  ranking: () => import('./RankingLiveView').then((m) => ({ default: m.RankingLiveView })),
  items: () => import('./ItemsCatalogView').then((m) => ({ default: m.ItemsCatalogView })),
  draft: () => import('./DraftSimulatorView').then((m) => ({ default: m.DraftSimulatorView })),
  map: () => import('./TacticalMapView').then((m) => ({ default: m.TacticalMapView })),
  patches: () => import('./PatchNotesView').then((m) => ({ default: m.PatchNotesView })),
  heroDetail: () => import('./HeroDetailView').then((m) => ({ default: m.HeroDetailView })),
};

const PlayerProfileView = lazy(subViewLoaders.profile);
const TierListView = lazy(subViewLoaders.tierlist);
const RankingLiveView = lazy(subViewLoaders.ranking);
const ItemsCatalogView = lazy(subViewLoaders.items);
const DraftSimulatorView = lazy(subViewLoaders.draft);
const TacticalMapView = lazy(subViewLoaders.map);
const PatchNotesView = lazy(subViewLoaders.patches);
const HeroDetailView = lazy(subViewLoaders.heroDetail);

function SubViewFallback() {
  return (
    <div
      className="min-h-[300px] flex items-center justify-center rounded-xl border surface-card"
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center gap-2.5 text-xs font-medium text-slate-500 dark:text-slate-400">
        <span
          className="h-4 w-4 rounded-full border-2 border-t-transparent animate-spin"
          style={{ borderColor: 'var(--game-accent)', borderTopColor: 'transparent' }}
        />
        <span>Carregando visualização...</span>
      </div>
    </div>
  );
}

interface GameHubProps {
  game: GameAdapter;
  initialCatalog?: LiveGameCatalog | null;
  preferredApiId: string | undefined;
  onChangePreferredApi: (gameId: string, providerId: string) => void;
  linkedAccounts: LinkedAccount[];
  livePlayerProfiles?: Record<string, PlayerProfileData>;
  syncingAccountIds?: Record<string, boolean>;
  accountSyncErrors?: Record<string, string>;
  onRefreshAccountLive?: (account: LinkedAccount, forceRefresh?: boolean) => Promise<unknown>;
  onCacheLiveProfile?: (account: LinkedAccount, profile: PlayerProfileData) => void;
  themeMode: 'dark' | 'light';
  initialInspectTarget?: {
    id: string;
    name: string;
    region?: string;
    avatarUrl?: string;
    ts: number;
  } | null;
  onOpenAccountModal: () => void;
  onAddAccount: (account: LinkedAccount) => void;
}

function formatApiTimestamp(isoString?: string): string {
  const date = isoString ? new Date(isoString) : new Date();
  if (Number.isNaN(date.getTime())) return 'Agora';
  return date.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export const GameHub = memo(function GameHub({
  game,
  initialCatalog,
  preferredApiId,
  onChangePreferredApi,
  linkedAccounts,
  livePlayerProfiles,
  syncingAccountIds,
  accountSyncErrors,
  onRefreshAccountLive,
  onCacheLiveProfile,
  themeMode,
  initialInspectTarget,
  onOpenAccountModal,
  onAddAccount,
}: GameHubProps) {
  const { t } = useI18n();
  // Default tab is the user's Profile & Matches tab ("aba dele do usuario que vem padrão")
  const [activeTab, setActiveTab] = useState<GameSubTab>('profile');
  const [selectedHeroState, setSelectedHeroState] = useState<{
    gameId: string;
    hero: TierEntry;
  } | null>(null);
  const selectedHero =
    selectedHeroState && selectedHeroState.gameId === game.id ? selectedHeroState.hero : null;
  const [liveSync, setLiveSync] = useState<LiveSyncResult | null>(null);
  const [liveCatalog, setLiveCatalog] = useState<LiveGameCatalog | null>(
    () => (initialCatalog?.gameId === game.id ? initialCatalog : null)
  );
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedIso, setLastSyncedIso] = useState<string>(
    () => initialCatalog?.syncedAt || new Date().toISOString()
  );
  const [logoFailed, setLogoFailed] = useState(false);
  const [externalInspectTarget, setExternalInspectTarget] = useState<{
    id: string;
    name: string;
    region?: string;
    avatarUrl?: string;
    ts: number;
  } | null>(() => initialInspectTarget ?? null);

  const rankedProviders = useMemo(
    () => rankApiProviders(game.apiProviders).slice(0, 5),
    [game.apiProviders]
  );

  const normalizedPreferredApi = normalizeProviderId(preferredApiId, game.id);
  const activeProvider =
    rankedProviders.find((p) => normalizeProviderId(p.id, game.id) === normalizedPreferredApi) ??
    rankedProviders[0];

  useEffect(() => {
    setSelectedHeroState(null);
    setActiveTab('profile');
    setLogoFailed(false);
    setExternalInspectTarget(initialInspectTarget ?? null);
    if (initialCatalog?.gameId === game.id) {
      setLiveCatalog(initialCatalog);
      if (initialCatalog.syncedAt) setLastSyncedIso(initialCatalog.syncedAt);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.id]);

  useEffect(() => {
    if (!initialInspectTarget) return;
    setSelectedHeroState(null);
    setActiveTab('profile');
    setExternalInspectTarget(initialInspectTarget);
  }, [initialInspectTarget?.id, initialInspectTarget?.ts]);

  useEffect(() => {
    let cancelled = false;
    const providerId = activeProvider?.id ?? 'default';
    setSyncing(true);

    // Fetch catalog once (single-flight + client cached) and derive LiveSyncResult from it,
    // only falling back to syncLiveGameMetadata if catalog fails — avoids doubling HTTP requests!
    fetchLiveGameCatalog(game.id, false, providerId)
      .then(async (catalogRes) => {
        if (cancelled) return;
        if (catalogRes) {
          setLiveCatalog(catalogRes);
          setLiveSync({
            gameId: game.id,
            provider: providerId,
            sourceMode: catalogRes.sourceMode,
            patch: catalogRes.patch,
            fullVersion: catalogRes.fullVersion,
            entityCount: catalogRes.heroes.length,
            endpoint: catalogRes.endpoint,
            officialNews: catalogRes.news,
            syncedAt: catalogRes.syncedAt,
            fromCache: catalogRes.fromCache,
          });
          setLastSyncedIso(catalogRes.syncedAt || new Date().toISOString());
        } else {
          const syncRes = await syncLiveGameMetadata(game, providerId);
          if (!cancelled) {
            setLiveSync(syncRes);
            setLastSyncedIso(syncRes?.syncedAt || new Date().toISOString());
          }
        }
      })
      .finally(() => {
        if (!cancelled) setSyncing(false);
      });

    return () => {
      cancelled = true;
    };
  }, [game, activeProvider?.id]);

  const handleManualRefresh = useCallback(() => {
    const providerId = activeProvider?.id ?? 'default';
    setSyncing(true);
    Promise.all([
      fetchLiveGameCatalog(game.id, true, providerId),
      ...(onRefreshAccountLive
        ? linkedAccounts.map((acc) => onRefreshAccountLive(acc, true))
        : []),
    ])
      .then(async ([catalogRes]) => {
        if (catalogRes) {
          setLiveCatalog(catalogRes);
          setLiveSync({
            gameId: game.id,
            provider: providerId,
            sourceMode: catalogRes.sourceMode,
            patch: catalogRes.patch,
            fullVersion: catalogRes.fullVersion,
            entityCount: catalogRes.heroes.length,
            endpoint: catalogRes.endpoint,
            officialNews: catalogRes.news,
            syncedAt: catalogRes.syncedAt,
            fromCache: false,
          });
        } else {
          const syncRes = await syncLiveGameMetadata(game, providerId);
          setLiveSync(syncRes);
        }
        setLastSyncedIso(new Date().toISOString());
      })
      .finally(() => setSyncing(false));
  }, [activeProvider?.id, game, linkedAccounts, onRefreshAccountLive]);

  const currentCatalog =
    liveCatalog?.gameId === game.id
      ? liveCatalog
      : initialCatalog?.gameId === game.id
        ? initialCatalog
        : null;
  const currentSync = liveSync?.gameId === game.id ? liveSync : null;

  const allHeroes = useMemo(
    () => currentCatalog?.heroes ?? [],
    [currentCatalog?.heroes]
  );

  const liveSelectedHero = useMemo(() => {
    if (!selectedHero) return null;
    return allHeroes.find((h) => h.id === selectedHero.id) ?? selectedHero;
  }, [selectedHero, allHeroes]);

  const handleInspectHeroByName = useCallback(
    (heroName: string) => {
      const lower = heroName.toLowerCase();
      const found =
        allHeroes.find((h) => h.name.toLowerCase() === lower) ??
        allHeroes.find((h) => h.assetKey.toLowerCase() === lower);
      if (found) {
        setSelectedHeroState({ gameId: game.id, hero: found });
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [allHeroes, game.id]
  );

  const handleSelectHero = useCallback(
    (hero: TierEntry) => {
      setSelectedHeroState({ gameId: game.id, hero });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [game.id]
  );

  const handleBackFromHero = useCallback(() => {
    setSelectedHeroState(null);
  }, []);

  const handleInspectPlayerFromRanking = useCallback(
    (target: { id: string; name: string; region?: string; avatarUrl?: string }) => {
      setExternalInspectTarget({ ...target, ts: Date.now() });
      setActiveTab('profile');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    []
  );

  const ddragonVersion =
    game.id === 'lol' && (currentCatalog?.fullVersion || currentSync?.fullVersion)
      ? currentCatalog?.fullVersion || currentSync?.fullVersion
      : game.ddragonVersion;

  const officialLogoUrl = currentCatalog?.logoUrl || game.logoUrl;
  const patchText = currentCatalog?.patch ?? currentSync?.patch ?? game.patch;
  const formattedPatch = /^(patch|build|ao vivo)/i.test(patchText)
    ? patchText
    : `Patch ${patchText}`;

  const entityCount = currentCatalog?.heroes?.length ?? currentSync?.entityCount ?? 0;
  const itemCount = currentCatalog?.items?.length ?? 0;

  return (
    <div className="space-y-6">
      {/* When inspecting a specific Hero, render the dedicated Hero Detail Page with Builds & Path */}
      {liveSelectedHero ? (
        <div key={`${game.id}:hero:${liveSelectedHero.id}`} className="animate-tab-panel-in">
          <Suspense fallback={<SubViewFallback />}>
            <HeroDetailView
              key={`${game.id}:${liveSelectedHero.id}`}
              game={game}
              hero={liveSelectedHero}
              allHeroes={allHeroes}
              activeProvider={activeProvider}
              catalogItems={currentCatalog?.items}
              runeTrees={currentCatalog?.runeTrees}
              ddragonVersion={ddragonVersion}
              onBack={handleBackFromHero}
              onSelectHero={handleSelectHero}
            />
          </Suspense>
        </div>
      ) : (
        <>
          {/* Centered Official Game Logo Header + Subtitle + Compact API Strip (up to 5 APIs) + Timestamp + Sync */}
          <section
            aria-label={`Cabeçalho de ${game.name}`}
            className="pt-2 pb-2 flex flex-col items-center text-center space-y-3"
          >
            {/* Centered Official Logo from API, or clean written title fallback */}
            <div className="flex flex-col items-center justify-center">
              {officialLogoUrl && !logoFailed ? (
                <>
                  <img
                    src={officialLogoUrl}
                    alt={`Logo oficial de ${game.name}`}
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={() => setLogoFailed(true)}
                    className="h-16 sm:h-20 md:h-24 w-auto max-w-[300px] sm:max-w-[380px] object-contain drop-shadow-[0_6px_24px_rgba(0,0,0,0.65)]"
                  />
                  <h1 className="sr-only">{game.name}</h1>
                </>
              ) : (
                <h1
                  className="font-display text-3xl sm:text-4xl md:text-5xl font-extrabold tracking-tight text-slate-900 dark:text-white drop-shadow-[0_2px_16px_rgba(0,0,0,0.45)]"
                  style={{ textWrap: 'balance' }}
                >
                  {game.name}
                </h1>
              )}
            </div>

            {/* Clean Subtitle directly below logo (No palette rationale!) */}
            <p className="text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300 flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5">
              <span>{game.developer}</span>
              <span aria-hidden="true">·</span>
              <span>{game.genre}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular text-slate-900 dark:text-white">
                {formattedPatch}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular">
                {entityCount} {game.id === 'lol' ? 'Campeões' : 'Heróis'}
              </span>
              {itemCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">{itemCount} Itens</span>
                </>
              )}
            </p>

            {/* Compact Selectable API Strip (up to 5 APIs) + Exact API Pull Date/Time + Sync Button */}
            <div
              aria-label="Seleção de API, data de sincronização e atualização"
              className="flex flex-wrap items-center justify-center gap-2 pt-1 max-w-full"
            >
              <div
                className="surface-card inline-flex flex-wrap items-center justify-center gap-1 p-1 rounded-lg border"
                role="group"
                aria-label="Fontes de API disponíveis"
              >
                <span className="inline-flex items-center gap-1 pl-2 pr-1.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 border-r border-[var(--theme-border)] mr-0.5 select-none whitespace-nowrap">
                  <Database className="h-3 w-3 shrink-0" style={{ color: 'var(--game-accent)' }} aria-hidden="true" />
                  <span>{t('game.apisLabel')}</span>
                </span>
                {rankedProviders.map((provider) => {
                  const isSelected = provider.id === activeProvider?.id;
                  return (
                    <button
                      key={provider.id}
                      type="button"
                      aria-pressed={isSelected}
                      title={`${provider.name} (${provider.rankScore}/100) — ${provider.perspectiveSummary}`}
                      onClick={() => onChangePreferredApi(game.id, provider.id)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium transition-all duration-150 active:scale-[0.98] whitespace-nowrap ${
                        isSelected
                          ? 'bg-[var(--game-accent)] text-[var(--game-accent-fg)] font-semibold shadow-xs'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-500/10 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {isSelected && <Check className="h-3 w-3 shrink-0" aria-hidden="true" />}
                      <span>{provider.shortName}</span>
                      <span className="font-mono-tabular opacity-80">{provider.rankScore}</span>
                    </button>
                  );
                })}
              </div>

              {/* API Pull Date & Time right beside API choices */}
              <span
                className="inline-flex items-center gap-1.5 text-[11px] font-mono-tabular text-slate-600 dark:text-slate-300 px-2.5 py-1.5 rounded-lg surface-card border whitespace-nowrap"
                title={`Endpoint ativo: ${liveCatalog?.endpoint ?? liveSync?.endpoint ?? activeProvider?.endpointLabel}`}
              >
                <Clock className="h-3 w-3 shrink-0" style={{ color: 'var(--game-accent)' }} aria-hidden="true" />
                <span>API: {formatApiTimestamp(lastSyncedIso)}</span>
              </span>

              {/* Compact Sync Button */}
              <button
                type="button"
                onClick={handleManualRefresh}
                disabled={syncing}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold surface-card border text-slate-800 dark:text-slate-100 hover:border-[var(--game-accent)] transition-colors whitespace-nowrap disabled:opacity-60"
              >
                <RefreshCw className={`h-3 w-3 ${syncing ? 'animate-spin' : ''}`} />
                <span>{syncing ? t('game.syncing') : t('game.syncNow')}</span>
              </button>
            </div>
          </section>

          {/* Primary Game Analytical Tabs — Default is Player Profile & Matches, followed by Tier List, Items, Draft, Map, Patches */}
          <nav
            aria-label={`Seções de ${game.name}`}
            className="border-b border-[var(--theme-border)]"
          >
            <div className="flex items-center gap-1 overflow-x-auto pb-px">
              {(
                [
                  { id: 'profile', label: t('game.tab.profile') },
                  { id: 'tierlist', label: t('game.tab.tierlist') },
                  { id: 'ranking', label: t('game.tab.ranking') },
                  { id: 'items', label: `${t('game.tab.items')}${itemCount ? ` (${itemCount})` : ''}` },
                  { id: 'draft', label: t('game.tab.draft') },
                  { id: 'map', label: t('game.tab.map') },
                  { id: 'patches', label: t('game.tab.patches') },
                ] as const
              ).map((tab) => {
                const active = activeTab === tab.id;
                return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onMouseEnter={() => void subViewLoaders[tab.id]()}
                      onFocus={() => void subViewLoaders[tab.id]()}
                      onClick={() => setActiveTab(tab.id)}
                      className={`px-4 py-3 text-sm font-medium border-b-2 transition-all duration-150 whitespace-nowrap shrink-0 ${
                        active
                          ? 'text-slate-900 dark:text-white border-[var(--game-accent)] font-semibold'
                          : 'text-slate-500 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-slate-200 hover:border-slate-400/40'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </nav>

            {/* Sub-View Content */}
            <div key={`${game.id}:${activeTab}`} className="animate-tab-panel-in">
              <Suspense fallback={<SubViewFallback />}>
                {activeTab === 'profile' && activeProvider && (
                  <PlayerProfileView
                    game={game}
                    liveCatalog={currentCatalog}
                    activeProvider={activeProvider}
                    linkedAccounts={linkedAccounts}
                    livePlayerProfiles={livePlayerProfiles}
                    syncingAccountIds={syncingAccountIds}
                    accountSyncErrors={accountSyncErrors}
                    onRefreshAccountLive={onRefreshAccountLive}
                    onCacheLiveProfile={onCacheLiveProfile}
                    themeMode={themeMode}
                    ddragonVersion={ddragonVersion}
                    externalInspectTarget={externalInspectTarget}
                    onOpenAccountModal={onOpenAccountModal}
                    onAddAccount={onAddAccount}
                    onInspectHeroByName={handleInspectHeroByName}
                  />
                )}
                {activeTab === 'tierlist' && activeProvider && (
                  <TierListView
                    game={game}
                    liveCatalog={currentCatalog}
                    activeProvider={activeProvider}
                    isSyncing={syncing}
                    ddragonVersion={ddragonVersion}
                    onSelectHero={handleSelectHero}
                  />
                )}
                {activeTab === 'ranking' && (
                  <RankingLiveView
                    game={game}
                    liveCatalog={currentCatalog}
                    ddragonVersion={ddragonVersion}
                    onInspectPlayer={handleInspectPlayerFromRanking}
                    onInspectHeroByName={handleInspectHeroByName}
                  />
                )}
                {activeTab === 'items' && (
                  <ItemsCatalogView
                    game={game}
                    liveCatalog={currentCatalog}
                    ddragonVersion={ddragonVersion}
                  />
                )}
                {activeTab === 'draft' && activeProvider && (
                  <DraftSimulatorView
                    game={game}
                    liveHeroes={allHeroes}
                    activeProvider={activeProvider}
                    isSyncing={syncing}
                    ddragonVersion={ddragonVersion}
                    onSelectHero={handleSelectHero}
                  />
                )}
                {activeTab === 'map' && (
                  <TacticalMapView
                    key={game.id}
                    game={game}
                    liveMapData={currentCatalog?.mapData}
                    allHeroes={allHeroes}
                    ddragonVersion={ddragonVersion}
                  />
                )}
                {activeTab === 'patches' && (
                  <PatchNotesView
                    game={game}
                    liveCatalog={currentCatalog}
                    liveSync={currentSync}
                    isSyncing={syncing}
                  />
                )}
              </Suspense>
            </div>
          </>
        )}
    </div>
  );
});
