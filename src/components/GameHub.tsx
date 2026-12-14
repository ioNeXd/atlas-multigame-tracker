import { useEffect, useMemo, useState } from 'react';
import { Check, Clock, Database, RefreshCw } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { rankApiProviders } from '../lib/analytics';
import { fetchLiveGameCatalog, syncLiveGameMetadata } from '../lib/gameRegistry';
import type {
  GameAdapter,
  LinkedAccount,
  LiveGameCatalog,
  LiveSyncResult,
  PlayerProfileData,
  TierEntry,
} from '../lib/types';
import { DraftSimulatorView } from './DraftSimulatorView';
import { HeroDetailView } from './HeroDetailView';
import { ItemsCatalogView } from './ItemsCatalogView';
import { PatchNotesView } from './PatchNotesView';
import { PlayerProfileView } from './PlayerProfileView';
import { RankingLiveView } from './RankingLiveView';
import { TacticalMapView } from './TacticalMapView';
import { TierListView } from './TierListView';

type GameSubTab = 'profile' | 'tierlist' | 'ranking' | 'items' | 'draft' | 'map' | 'patches';

interface GameHubProps {
  game: GameAdapter;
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

export function GameHub({
  game,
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
  const [liveCatalog, setLiveCatalog] = useState<LiveGameCatalog | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedIso, setLastSyncedIso] = useState<string>(() => new Date().toISOString());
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

  const activeProvider =
    rankedProviders.find((p) => p.id === preferredApiId) ?? rankedProviders[0];

  useEffect(() => {
    setSelectedHeroState(null);
    setActiveTab('profile');
    setLogoFailed(false);
    setExternalInspectTarget(initialInspectTarget ?? null);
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
    setSyncing(true);

    Promise.all([
      syncLiveGameMetadata(game, activeProvider?.id ?? 'default'),
      fetchLiveGameCatalog(game.id, false, activeProvider?.id),
    ])
      .then(([syncRes, catalogRes]) => {
        if (!cancelled) {
          setLiveSync(syncRes);
          setLiveCatalog(catalogRes);
          setLastSyncedIso(catalogRes?.syncedAt || syncRes?.syncedAt || new Date().toISOString());
        }
      })
      .finally(() => {
        if (!cancelled) setSyncing(false);
      });

    return () => {
      cancelled = true;
    };
  }, [game, activeProvider?.id]);

  const handleManualRefresh = () => {
    setSyncing(true);
    Promise.all([
      syncLiveGameMetadata(game, activeProvider?.id ?? 'default'),
      fetchLiveGameCatalog(game.id, true, activeProvider?.id),
      ...(onRefreshAccountLive
        ? linkedAccounts.map((acc) => onRefreshAccountLive(acc, true))
        : []),
    ])
      .then(([syncRes, catalogRes]) => {
        setLiveSync(syncRes);
        setLiveCatalog(catalogRes);
        setLastSyncedIso(new Date().toISOString());
      })
      .finally(() => setSyncing(false));
  };

  const currentCatalog = liveCatalog?.gameId === game.id ? liveCatalog : null;
  const currentSync = liveSync?.gameId === game.id ? liveSync : null;

  const allHeroes = currentCatalog?.heroes?.length ? currentCatalog.heroes : game.tierList;

  const handleInspectHeroByName = (heroName: string) => {
    const found =
      allHeroes.find((h) => h.name.toLowerCase() === heroName.toLowerCase()) ??
      allHeroes.find((h) => h.assetKey.toLowerCase() === heroName.toLowerCase());
    if (found) {
      setSelectedHeroState({ gameId: game.id, hero: found });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleSelectHero = (hero: TierEntry) => {
    setSelectedHeroState({ gameId: game.id, hero });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const ddragonVersion =
    game.id === 'lol' && (currentCatalog?.fullVersion || currentSync?.fullVersion)
      ? currentCatalog?.fullVersion || currentSync?.fullVersion
      : game.ddragonVersion;

  const officialLogoUrl = currentCatalog?.logoUrl || game.logoUrl;
  const patchText = currentCatalog?.patch ?? currentSync?.patch ?? game.patch;
  const formattedPatch = /^(patch|build|ao vivo)/i.test(patchText)
    ? patchText
    : `Patch ${patchText}`;

  const entityCount = currentCatalog?.heroes?.length ?? currentSync?.entityCount ?? game.tierList.length;
  const itemCount = currentCatalog?.items?.length ?? 0;

  return (
    <div className="space-y-6">
      {/* When inspecting a specific Hero, render the dedicated Hero Detail Page with Builds & Path */}
      {selectedHero ? (
        <HeroDetailView
          key={`${game.id}:${selectedHero.id}`}
          game={game}
          hero={selectedHero}
          allHeroes={allHeroes}
          catalogItems={currentCatalog?.items}
          runeTrees={currentCatalog?.runeTrees}
          ddragonVersion={ddragonVersion}
          onBack={() => setSelectedHeroState(null)}
          onSelectHero={handleSelectHero}
        />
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
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                        isSelected
                          ? 'bg-[var(--game-accent)] text-[var(--game-accent-fg)] font-semibold'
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
                    onClick={() => setActiveTab(tab.id)}
                    className={`px-4 py-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'text-slate-900 dark:text-white border-[var(--game-accent)]'
                        : 'text-slate-500 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </nav>

          {/* Sub-View Content */}
          <div>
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
                ddragonVersion={ddragonVersion}
                onSelectHero={handleSelectHero}
              />
            )}
            {activeTab === 'ranking' && (
              <RankingLiveView
                game={game}
                liveCatalog={currentCatalog}
                ddragonVersion={ddragonVersion}
                onInspectPlayer={(target) => {
                  setExternalInspectTarget({ ...target, ts: Date.now() });
                  setActiveTab('profile');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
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
              <PatchNotesView game={game} liveCatalog={currentCatalog} liveSync={currentSync} />
            )}
          </div>
        </>
      )}
    </div>
  );
}
