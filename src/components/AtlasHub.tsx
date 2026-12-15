import { memo, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Compass,
  Cookie,
  Layers,
  LayoutDashboard,
  Loader2,
  Search,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import {
  buildAccountScopedMatches,
  computeCrossGameComparison,
  getSupportedGamesSummary,
} from '../lib/analytics';
import { searchGamePlayers } from '../lib/gameRegistry';
import type {
  GameAdapter,
  LinkedAccount,
  PlayerProfileData,
  PlayerSearchHit,
} from '../lib/types';
import { useI18n } from '../i18n/I18nContext';
import { AtlasLogo } from './AtlasLogo';
import { RankEmblem } from './GameAssets';

interface AtlasHubProps {
  games: GameAdapter[];
  accounts: LinkedAccount[];
  livePlayerProfiles?: Record<string, PlayerProfileData>;
  onSelectGame: (gameId: string) => void;
  onInspectPlayer?: (gameId: string, hit: PlayerSearchHit) => void;
  onOpenUnifiedDashboard: () => void;
  onOpenAccountModal: () => void;
}

interface HubPlayerSearchEntry {
  gameId: string;
  gameShortName: string;
  hit: PlayerSearchHit;
}

export const AtlasHub = memo(function AtlasHub({
  games,
  accounts,
  livePlayerProfiles,
  onSelectGame,
  onInspectPlayer,
  onOpenUnifiedDashboard,
  onOpenAccountModal,
}: AtlasHubProps) {
  const { t } = useI18n();
  const [searchQuery, setSearchQuery] = useState('');
  const [livePlayerHits, setLivePlayerHits] = useState<HubPlayerSearchEntry[]>([]);
  const [searchingPlayers, setSearchingPlayers] = useState(false);

  const gamesSummary = useMemo(
    () => getSupportedGamesSummary(games, accounts),
    [games, accounts]
  );

  const unifiedSnapshot = useMemo(() => {
    const matchesByGame = buildAccountScopedMatches(
      games,
      accounts,
      undefined,
      undefined,
      livePlayerProfiles ?? {}
    );
    return computeCrossGameComparison(games, accounts, matchesByGame);
  }, [games, accounts, livePlayerProfiles]);

  // Debounced live multi-game player search (Riot ID / OP.GG URL for LoL + Steam ID/nick for Deadlock)
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setLivePlayerHits([]);
      setSearchingPlayers(false);
      return;
    }

    const looksLikeLolOnly = q.includes('#') || /op\.gg\/lol\/summoners/i.test(q);
    const looksLikeSteamNumericOnly = /^\d{4,12}$/.test(q);
    const targetGames = games.filter((g) => {
      if (looksLikeLolOnly) return g.id === 'lol';
      if (looksLikeSteamNumericOnly) return g.id === 'deadlock';
      return true;
    });

    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      setSearchingPlayers(true);
      Promise.allSettled(
        targetGames.map(async (g) => {
          const hits = await searchGamePlayers(g.id, q);
          return hits.slice(0, 4).map((hit) => ({
            gameId: g.id,
            gameShortName: g.shortName,
            hit,
          }));
        })
      )
        .then((settled) => {
          if (cancelled) return;
          const merged: HubPlayerSearchEntry[] = [];
          for (const res of settled) {
            if (res.status === 'fulfilled') {
              merged.push(...res.value);
            }
          }
          setLivePlayerHits(merged);
        })
        .finally(() => {
          if (!cancelled) setSearchingPlayers(false);
        });
    }, 320);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      setSearchingPlayers(false);
    };
  }, [searchQuery, games]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return null;

    const matchedGames = games.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        g.shortName.toLowerCase().includes(q) ||
        g.developer.toLowerCase().includes(q) ||
        g.genre.toLowerCase().includes(q)
    );

    const matchedAccounts = accounts.filter(
      (a) =>
        a.identifier.toLowerCase().includes(q) ||
        (a.displayName?.toLowerCase().includes(q) ?? false) ||
        a.gameName.toLowerCase().includes(q) ||
        a.platform.toLowerCase().includes(q) ||
        a.rankLabel.toLowerCase().includes(q)
    );

    return { matchedGames, matchedAccounts };
  }, [searchQuery, games, accounts]);

  const handleSelectPlayerHit = (entry: HubPlayerSearchEntry) => {
    if (onInspectPlayer) {
      onInspectPlayer(entry.gameId, entry.hit);
    } else {
      onSelectGame(entry.gameId);
    }
  };

  const handleHubSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (q.length < 2) return;

    if (livePlayerHits.length > 0) {
      handleSelectPlayerHit(livePlayerHits[0]);
      return;
    }

    if (searchResults?.matchedGames[0]) {
      onSelectGame(searchResults.matchedGames[0].id);
      return;
    }

    if ((q.includes('#') || /op\.gg\/lol\/summoners/i.test(q)) && onInspectPlayer) {
      onInspectPlayer('lol', {
        id: q,
        displayName: q,
        subtitle: 'Riot ID · OP.GG',
      });
      return;
    }

    if (/^\d{4,12}$/.test(q) && onInspectPlayer) {
      onInspectPlayer('deadlock', {
        id: q,
        displayName: `Steam #${q}`,
        subtitle: `Account ID ${q}`,
      });
    }
  };

  return (
    <div className="space-y-8">
      {/* Main Hero Banner */}
      <section className="surface-card rounded-xl border p-6 sm:p-8 lg:p-10 relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full opacity-20 blur-3xl"
          style={{ backgroundColor: 'var(--game-accent)' }}
        />

        <div className="relative flex flex-col lg:flex-row lg:items-end justify-between gap-8">
          <div className="max-w-2xl space-y-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <AtlasLogo size="lg" />
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {t('hub.kicker', {
                  games: gamesSummary.totalGames,
                  apis: gamesSummary.totalPublicApis,
                })}
              </span>
            </div>

            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight">
              {t('hub.headline')}
            </h1>

            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
              {t('hub.description')}
            </p>

            {/* Primary Hub Actions */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={onOpenUnifiedDashboard}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold transition-opacity hover:opacity-95 whitespace-nowrap"
                style={{
                  backgroundColor: 'var(--game-accent)',
                  color: 'var(--game-accent-fg)',
                }}
              >
                <LayoutDashboard className="h-4 w-4" />
                <span>{t('hub.openDashboard')}</span>
                <ArrowRight className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={onOpenAccountModal}
                className="surface-alt inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border text-sm font-medium text-slate-800 dark:text-slate-100 hover:border-[var(--game-accent)] transition-colors whitespace-nowrap"
              >
                <UserPlus className="h-4 w-4" />
                <span>
                  {accounts.length > 0
                    ? t('hub.manageAccountsBtn', { count: accounts.length })
                    : t('hub.linkAccountBtn')}
                </span>
              </button>
            </div>
          </div>

          {/* Global Search Box */}
          <form onSubmit={handleHubSearchSubmit} className="w-full lg:w-96 shrink-0 space-y-2">
            <label
              htmlFor="atlas-hub-search"
              className="block text-xs font-medium text-slate-500 dark:text-slate-400"
            >
              {t('hub.searchLabel')}
            </label>
            <div className="relative">
              {searchingPlayers ? (
                <Loader2 className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 animate-spin" />
              ) : (
                <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              )}
              <input
                id="atlas-hub-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('hub.searchPlaceholder')}
                className="surface-alt w-full h-11 pl-10 pr-4 rounded-lg border text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[var(--game-accent)]"
              />
            </div>

            {searchResults && (
              <div className="surface-alt rounded-lg border p-3 space-y-2.5">
                {searchingPlayers && livePlayerHits.length === 0 && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
                    <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                    <span>Buscando jogadores ao vivo em LoL (OP.GG) e Deadlock...</span>
                  </p>
                )}

                {!searchingPlayers &&
                searchResults.matchedGames.length === 0 &&
                searchResults.matchedAccounts.length === 0 &&
                livePlayerHits.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Nenhum jogo ou jogador encontrado para &ldquo;{searchQuery}&rdquo;. Para League of Legends, informe Nome#Tag (ex: frostty#last).
                  </p>
                ) : (
                  <>
                    {livePlayerHits.length > 0 && (
                      <div className="space-y-1">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          Jogadores encontrados
                        </p>
                        {livePlayerHits.map((entry) => (
                          <button
                            key={`${entry.gameId}:${entry.hit.id}:${entry.hit.region ?? ''}`}
                            type="button"
                            onClick={() => handleSelectPlayerHit(entry)}
                            className="w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-md text-left hover:bg-slate-500/10 transition-colors"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              {entry.hit.avatarUrl ? (
                                <img
                                  src={entry.hit.avatarUrl}
                                  alt={entry.hit.displayName}
                                  referrerPolicy="no-referrer"
                                  className="h-7 w-7 rounded-md object-cover border border-[var(--theme-border)] shrink-0"
                                />
                              ) : (
                                <div className="h-7 w-7 rounded-md surface-card border flex items-center justify-center text-[10px] font-bold text-slate-500 shrink-0">
                                  {entry.hit.displayName.slice(0, 2).toUpperCase()}
                                </div>
                              )}
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                  {entry.hit.displayName}{' '}
                                  <span className="font-normal text-[11px] text-slate-500 dark:text-slate-400">
                                    · {entry.gameShortName}
                                  </span>
                                </p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                  {entry.hit.subtitle}
                                </p>
                              </div>
                            </div>
                            <ArrowRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          </button>
                        ))}
                      </div>
                    )}

                    {searchResults.matchedGames.length > 0 && (
                      <div
                        className={`space-y-1 ${livePlayerHits.length > 0 ? 'pt-1 border-t border-[var(--theme-border)]' : ''}`}
                      >
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          Jogos suportados
                        </p>
                        {searchResults.matchedGames.map((g) => (
                          <button
                            key={g.id}
                            type="button"
                            onClick={() => onSelectGame(g.id)}
                            className="w-full flex items-center justify-between px-2.5 py-2 rounded-md text-left text-xs font-medium text-slate-900 dark:text-slate-100 hover:bg-slate-500/10 transition-colors"
                          >
                            <span>
                              {g.name}{' '}
                              <span className="text-slate-500 dark:text-slate-400 font-normal">
                                · Patch {g.patch}
                              </span>
                            </span>
                            <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                          </button>
                        ))}
                      </div>
                    )}

                    {searchResults.matchedAccounts.length > 0 && (
                      <div className="space-y-1 pt-1 border-t border-[var(--theme-border)]">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          Contas vinculadas no cookie
                        </p>
                        {searchResults.matchedAccounts.map((acc) => (
                          <button
                            key={acc.id}
                            type="button"
                            onClick={() => onSelectGame(acc.gameId)}
                            className="w-full flex items-center justify-between px-2.5 py-2 rounded-md text-left text-xs font-medium text-slate-900 dark:text-slate-100 hover:bg-slate-500/10 transition-colors"
                          >
                            <span className="truncate">
                              {acc.displayName || acc.identifier}{' '}
                              <span className="text-slate-500 dark:text-slate-400 font-normal">
                                · {acc.gameName} · {acc.rankLabel}
                              </span>
                            </span>
                            <ArrowRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </form>
        </div>
      </section>

      {/* Unified Profile Quick Bridge (Only if user has linked accounts) */}
      {accounts.length > 0 && unifiedSnapshot.perGame.length > 0 && (
        <section className="surface-card rounded-xl border p-5 sm:p-6">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="space-y-1.5 min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Resumo do seu Painel Unificado
              </p>
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                  Top {unifiedSnapshot.globalTopPercent.toFixed(1).replace('.', ',')}% Global
                </h2>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Melhor que{' '}
                  <strong className="font-mono-tabular text-slate-900 dark:text-slate-100">
                    {unifiedSnapshot.globalBetterThanPercent.toFixed(1).replace('.', ',')}%
                  </strong>{' '}
                  dos jogadores combinando {unifiedSnapshot.perGame.length}{' '}
                  {unifiedSnapshot.perGame.length === 1 ? 'jogo' : 'jogos'}
                </span>
              </div>
              {unifiedSnapshot.comparisons[0] && (
                <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                  Destaque comparativo: {unifiedSnapshot.comparisons[0].headline}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-6 shrink-0">
              <div className="flex items-center gap-5 text-xs">
                <div>
                  <p className="text-slate-500 dark:text-slate-400">Horas (30d)</p>
                  <p className="font-mono-tabular text-base font-bold text-slate-900 dark:text-white">
                    {unifiedSnapshot.totalHours30d.toFixed(1)}h
                  </p>
                </div>
                <div>
                  <p className="text-slate-500 dark:text-slate-400">Winrate</p>
                  <p className="font-mono-tabular text-base font-bold text-emerald-600 dark:text-emerald-400">
                    {unifiedSnapshot.weightedWinRate.toFixed(1)}%
                  </p>
                </div>
                <div>
                  <p className="text-slate-500 dark:text-slate-400">KDA Médio</p>
                  <p className="font-mono-tabular text-base font-bold text-slate-900 dark:text-white">
                    {unifiedSnapshot.weightedKda.toFixed(2)}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onOpenUnifiedDashboard}
                className="surface-alt inline-flex items-center gap-2 px-4 py-2 rounded-lg border text-xs font-semibold text-slate-900 dark:text-white hover:border-[var(--game-accent)] transition-colors whitespace-nowrap"
              >
                <span>Ver estatísticas completas</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Dynamic Supported Games Showcase (100% driven by GAME_REGISTRY) */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
              {t('hub.supportedGamesTitle')}
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              {t('hub.supportedGamesSubtitle')}
            </p>
          </div>
          <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400 whitespace-nowrap">
            {t('hub.activeTitlesCount', {
              games: gamesSummary.totalGames,
              apis: gamesSummary.totalPublicApis,
            })}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
          {games.map((game, idx) => {
            const gameAccounts = accounts.filter((a) => a.gameId === game.id);
            const primaryAcc = gameAccounts[0];
            return (
              <article
                key={game.id}
                className="surface-card rounded-xl border overflow-hidden flex flex-col h-full group hover:border-[var(--game-accent)] transition-colors"
              >
                {/* Official Game Art Header */}
                <div className="relative h-44 sm:h-48 overflow-hidden bg-slate-900">
                  <img
                    src={game.cardBannerPath}
                    alt={`Arte oficial de ${game.name}`}
                    width={616}
                    height={353}
                    loading={idx < 2 ? 'eager' : 'lazy'}
                    decoding="async"
                    fetchPriority={idx === 0 ? 'high' : 'auto'}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover object-center group-hover:scale-[1.03] transition-transform duration-500"
                  />
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-t from-[#0B0F17] via-[#0B0F17]/55 to-transparent"
                  />
                  <div className="absolute inset-x-5 bottom-4 flex items-end justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                        {game.developer} · {game.genre}
                      </p>
                      <h3 className="font-display text-2xl font-bold text-white truncate mt-0.5">
                        {game.name}
                      </h3>
                    </div>
                    <span
                      className="text-xs font-mono-tabular font-semibold px-2.5 py-1 rounded-md shrink-0"
                      style={{
                        backgroundColor: `${game.theme.accent}24`,
                        color: '#F8FAFC',
                        border: `1px solid ${game.theme.accent}66`,
                      }}
                    >
                      Patch {game.patch}
                    </span>
                  </div>
                </div>

                {/* Game Capabilities & Linked Account Summary */}
                <div className="p-5 flex-1 flex flex-col justify-between gap-5">
                  <div className="space-y-4">
                    <div className="grid grid-cols-3 gap-3 text-center">
                      <div className="surface-alt rounded-lg border px-3 py-2.5">
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">{t('hub.officialApis')}</p>
                        <p className="font-mono-tabular text-base font-bold text-slate-900 dark:text-white mt-0.5">
                          {game.apiProviders.length}
                        </p>
                      </div>
                      <div className="surface-alt rounded-lg border px-3 py-2.5">
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">{t('hub.itemSlots')}</p>
                        <p className="font-mono-tabular text-base font-bold text-slate-900 dark:text-white mt-0.5">
                          {game.itemSlotCount}
                        </p>
                      </div>
                      <div className="surface-alt rounded-lg border px-3 py-2.5">
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">{t('hub.format')}</p>
                        <p className="font-mono-tabular text-base font-bold text-slate-900 dark:text-white mt-0.5">
                          {game.teamSize}v{game.teamSize}
                        </p>
                      </div>
                    </div>

                    {primaryAcc ? (
                      <div className="surface-alt rounded-lg border px-3.5 py-3 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <RankEmblem
                            gameId={game.id}
                            rankLabel={primaryAcc.rankLabel}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                              {primaryAcc.displayName || primaryAcc.identifier}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {primaryAcc.rankLabel} · {primaryAcc.lpOrRating} ·{' '}
                              {primaryAcc.hoursPlayed30d.toFixed(1)}h (30d)
                            </p>
                          </div>
                        </div>
                        <span className="font-mono-tabular text-xs font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
                          {primaryAcc.winRate.toFixed(1)}% WR
                        </span>
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {t('hub.noLinkedInGame')}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-3 border-t border-[var(--theme-border)]">
                    <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {t('hub.dynamicTheme')}: {game.theme.paletteName}
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelectGame(game.id)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold transition-opacity hover:opacity-90 whitespace-nowrap shrink-0"
                      style={{
                        backgroundColor: game.theme.accent,
                        color: '#0B0F17',
                      }}
                    >
                      <span>{t('hub.openGame', { shortName: game.shortName })}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Why Link Your Account & How Atlas Works (3 Equal-Height Architectural Columns) */}
      <section className="space-y-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            {t('hub.whyLinkTitle')}
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {t('hub.whyLinkSubtitle')}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 items-stretch">
          <div className="surface-card rounded-xl border p-5 flex flex-col justify-between gap-3 h-full">
            <div className="space-y-2.5">
              <div className="flex items-center gap-2.5 text-slate-900 dark:text-white">
                <Cookie className="h-5 w-5 shrink-0" style={{ color: 'var(--game-accent)' }} />
                <h3 className="font-display text-base font-semibold">
                  {t('hub.benefit1Title')}
                </h3>
              </div>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {t('hub.benefit1Body')}
              </p>
            </div>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 pt-2 border-t border-[var(--theme-border)]">
              {t('hub.benefit1Footer')}
            </p>
          </div>

          <div className="surface-card rounded-xl border p-5 flex flex-col justify-between gap-3 h-full">
            <div className="space-y-2.5">
              <div className="flex items-center gap-2.5 text-slate-900 dark:text-white">
                <Layers className="h-5 w-5 shrink-0" style={{ color: 'var(--game-accent)' }} />
                <h3 className="font-display text-base font-semibold">
                  {t('hub.benefit2Title')}
                </h3>
              </div>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {t('hub.benefit2Body')}
              </p>
            </div>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 pt-2 border-t border-[var(--theme-border)]">
              {t('hub.benefit2Footer')}
            </p>
          </div>

          <div className="surface-card rounded-xl border p-5 flex flex-col justify-between gap-3 h-full">
            <div className="space-y-2.5">
              <div className="flex items-center gap-2.5 text-slate-900 dark:text-white">
                <Compass className="h-5 w-5 shrink-0" style={{ color: 'var(--game-accent)' }} />
                <h3 className="font-display text-base font-semibold">
                  {t('hub.benefit3Title')}
                </h3>
              </div>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {t('hub.benefit3Body')}
              </p>
            </div>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 pt-2 border-t border-[var(--theme-border)]">
              <span className="inline-flex items-center gap-1">
                <Sparkles className="h-3 w-3" />
                {t('hub.benefit3Footer')}
              </span>
            </p>
          </div>
        </div>
      </section>
    </div>
  );
});
