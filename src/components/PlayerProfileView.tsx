import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowLeft,
  Clock,
  ExternalLink,
  Loader2,
  Plus,
  Search,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  buildLocalPlayerProfile,
  formatPlaytimeHours,
  steamAccountIdToProfileUrl,
} from '../lib/analytics';
import {
  fetchGamePlayerProfile,
  searchGamePlayers,
} from '../lib/gameRegistry';
import type {
  ApiProviderConfig,
  GameAdapter,
  LinkedAccount,
  LiveGameCatalog,
  MatchParticipant,
  PlayerProfileData,
  PlayerSearchHit,
} from '../lib/types';
import { HeroPortrait, RankEmblem } from './GameAssets';
import { MatchHistoryView } from './MatchHistoryView';

interface PlayerProfileViewProps {
  game: GameAdapter;
  liveCatalog: LiveGameCatalog | null;
  activeProvider: ApiProviderConfig;
  linkedAccounts: LinkedAccount[];
  themeMode: 'dark' | 'light';
  ddragonVersion?: string;
  externalInspectTarget?: { id: string; name: string; ts: number } | null;
  onOpenAccountModal: () => void;
  onAddAccount: (account: LinkedAccount) => void;
  onInspectHeroByName: (heroName: string) => void;
}

type PlayerChartMetric = 'all' | 'kda' | 'winRateCum' | 'damagePerMin' | 'resourcePerMin';

const ALL_METRICS_COLORS = {
  kda: '#F59E0B',
  winRateCum: '#10B981',
  damagePerMin: '#F43F5E',
  resourcePerMin: '#38BDF8',
};

export function PlayerProfileView({
  game,
  liveCatalog,
  activeProvider,
  linkedAccounts,
  themeMode,
  ddragonVersion,
  externalInspectTarget,
  onOpenAccountModal,
  onAddAccount,
  onInspectHeroByName,
}: PlayerProfileViewProps) {
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(
    linkedAccounts[0]?.id ?? null
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [searchHits, setSearchHits] = useState<PlayerSearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [inspectedProfile, setInspectedProfile] = useState<PlayerProfileData | null>(null);
  const [chartMetric, setChartMetric] = useState<PlayerChartMetric>('all');
  const [heroFilter, setHeroFilter] = useState<string>('all');
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [linkedSteamMeta, setLinkedSteamMeta] = useState<{
    avatarUrl?: string;
    steamProfileUrl?: string;
  } | null>(null);

  // Reset inspected player when switching games
  useEffect(() => {
    setInspectedProfile(null);
    setSearchQuery('');
    setSearchHits([]);
    setSearchOpen(false);
    setSearchError(null);
    setSelectedAccountId(linkedAccounts[0]?.id ?? null);
    setHeroFilter('all');
    setAvatarFailed(false);
    setLinkedSteamMeta(null);
  }, [game.id, linkedAccounts]);

  // Debounced live player search inside this game's tab
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchHits([]);
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(() => {
      searchGamePlayers(game.id, q)
        .then((hits) => {
          if (!cancelled) {
            setSearchHits(hits);
            setSearchOpen(true);
          }
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 280);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [game.id, searchQuery]);

  const activeLinkedAccount = useMemo(
    () => linkedAccounts.find((a) => a.id === selectedAccountId) ?? linkedAccounts[0] ?? null,
    [linkedAccounts, selectedAccountId]
  );

  // Automatically enrich linked Deadlock account with real Steam avatar + Steam64 profile URL
  useEffect(() => {
    if (game.id !== 'deadlock' || !activeLinkedAccount || inspectedProfile) {
      setLinkedSteamMeta(null);
      return;
    }
    const cleanId = activeLinkedAccount.identifier.replace(/^steam:/i, '').trim();
    if (cleanId.length < 2) return;

    let cancelled = false;
    searchGamePlayers('deadlock', cleanId)
      .then((hits) => {
        if (cancelled || hits.length === 0) return;
        const exact =
          hits.find(
            (h) =>
              h.id === cleanId ||
              h.displayName.toLowerCase() === cleanId.toLowerCase()
          ) ?? hits[0];
        if (!exact) return;
        setLinkedSteamMeta({
          avatarUrl: exact.avatarUrl,
          steamProfileUrl: steamAccountIdToProfileUrl(exact.id) ?? undefined,
        });
      })
      .catch(() => {
        // Keep graceful local fallback when offline
      });

    return () => {
      cancelled = true;
    };
  }, [game.id, activeLinkedAccount, inspectedProfile]);

  const localProfile = useMemo(() => {
    if (!activeLinkedAccount) return null;
    const base = buildLocalPlayerProfile(activeLinkedAccount, game, liveCatalog, activeProvider);
    if (game.id === 'deadlock' && linkedSteamMeta) {
      return {
        ...base,
        avatarUrl: linkedSteamMeta.avatarUrl || base.avatarUrl,
        steamProfileUrl: linkedSteamMeta.steamProfileUrl || base.steamProfileUrl,
      };
    }
    return base;
  }, [activeLinkedAccount, game, liveCatalog, activeProvider, linkedSteamMeta]);

  const displayedProfile: PlayerProfileData | null = inspectedProfile ?? localProfile;
  const resolvedSteamUrl =
    game.id === 'deadlock' && displayedProfile
      ? displayedProfile.steamProfileUrl ||
        steamAccountIdToProfileUrl(displayedProfile.identifier) ||
        undefined
      : undefined;

  useEffect(() => {
    setAvatarFailed(false);
  }, [displayedProfile?.identifier, displayedProfile?.avatarUrl]);

  const leftPaneRef = useRef<HTMLElement>(null);
  const rightPaneRef = useRef<HTMLDivElement>(null);

  const handleLoadPlayer = async (hit: PlayerSearchHit) => {
    setSearchOpen(false);
    setSearchError(null);
    setLoadingProfile(true);
    try {
      const data = await fetchGamePlayerProfile(game.id, hit.id, {
        name: hit.displayName,
        avatar: hit.avatarUrl,
      });
      if (data) {
        setInspectedProfile(data);
        leftPaneRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
        rightPaneRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        setSearchError(`Não foi possível carregar o perfil de "${hit.displayName}" na API.`);
      }
    } finally {
      setLoadingProfile(false);
    }
  };

  const handleInspectParticipantPlayer = async (participant: MatchParticipant) => {
    if (participant.isCurrentUser && inspectedProfile && localProfile) {
      setInspectedProfile(null);
      leftPaneRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      rightPaneRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const rawTag = (participant.tagOrId || '').trim();
    if (game.id === 'deadlock') {
      const numericMatch = rawTag.match(/\d{4,12}/);
      if (numericMatch) {
        await handleLoadPlayer({
          id: numericMatch[0],
          displayName: participant.playerName,
          subtitle: `Steam #${numericMatch[0]}`,
        });
        return;
      }
      setLoadingProfile(true);
      try {
        const hits = await searchGamePlayers('deadlock', participant.playerName);
        if (hits.length > 0) {
          await handleLoadPlayer(hits[0]);
          return;
        }
      } finally {
        setLoadingProfile(false);
      }
      await handleLoadPlayer({
        id: rawTag || participant.playerName,
        displayName: participant.playerName,
        subtitle: rawTag || participant.playerName,
      });
      return;
    }

    const riotId = rawTag.includes('#')
      ? rawTag
      : participant.playerName.includes('#')
        ? participant.playerName
        : `${participant.playerName}#BR1`;
    await handleLoadPlayer({
      id: riotId,
      displayName: riotId,
      subtitle: 'Riot ID',
    });
  };

  // Auto-load player when clicked from Deadlock Global Leaderboard
  useEffect(() => {
    if (!externalInspectTarget) return;
    void handleLoadPlayer({
      id: externalInspectTarget.id,
      displayName: externalInspectTarget.name,
      subtitle: `Steam #${externalInspectTarget.id}`,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalInspectTarget?.id, externalInspectTarget?.ts]);

  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (q.length < 2) return;

    if (searchHits.length > 0) {
      await handleLoadPlayer(searchHits[0]);
      return;
    }

    setSearching(true);
    setSearchError(null);
    try {
      const hits = await searchGamePlayers(game.id, q);
      if (hits.length > 0) {
        await handleLoadPlayer(hits[0]);
      } else if (game.id === 'deadlock' && /^\d{4,12}$/.test(q)) {
        await handleLoadPlayer({ id: q, displayName: `Steam #${q}`, subtitle: `Account ID ${q}` });
      } else if (game.id === 'lol') {
        await handleLoadPlayer({
          id: q.includes('#') ? q : `${q}#BR1`,
          displayName: q.includes('#') ? q : `${q}#BR1`,
          subtitle: 'Riot ID',
        });
      } else {
        setSearchError(
          `Nenhum jogador encontrado para "${q}". Tente outro nome ou ID Steam.`
        );
      }
    } finally {
      setSearching(false);
    }
  };

  const handleQuickLinkInspected = () => {
    if (!inspectedProfile) return;
    const newAcc: LinkedAccount = {
      id: `acc-${Date.now()}`,
      gameId: game.id,
      gameName: game.name,
      platform: game.id === 'lol' ? 'Riot ID' : 'Steam',
      identifier:
        game.id === 'deadlock' && /^\d+$/.test(inspectedProfile.identifier)
          ? inspectedProfile.identifier
          : inspectedProfile.displayName,
      region: inspectedProfile.region || (game.id === 'lol' ? 'BR1' : 'Global'),
      rankLabel: inspectedProfile.rankLabel,
      lpOrRating: inspectedProfile.lpOrRating,
      winRate: inspectedProfile.winRate,
      avgKda: inspectedProfile.avgKda,
      recentMatchesCount: Math.min(200, Math.max(10, inspectedProfile.totalMatches)),
      hoursPlayed30d: Number((inspectedProfile.totalPlaytimeSeconds / 3600).toFixed(1)),
      addedAt: new Date().toISOString(),
    };
    onAddAccount(newAcc);
    setSelectedAccountId(newAcc.id);
    setInspectedProfile(null);
  };

  const axisColor = themeMode === 'dark' ? '#94A3B8' : '#475569';
  const gridColor = themeMode === 'dark' ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.08)';
  const tooltipStyle = {
    backgroundColor: 'var(--theme-surface)',
    borderColor: 'var(--theme-border)',
    borderRadius: '8px',
    fontSize: '12px',
    color: themeMode === 'dark' ? '#F8FAFC' : '#0F172A',
  };

  useEffect(() => {
    setHeroFilter('all');
  }, [displayedProfile?.identifier]);

  const chartMetricMeta: Record<
    Exclude<PlayerChartMetric, 'all'>,
    { label: string; unit: string; color: string }
  > = {
    kda: { label: 'KDA', unit: '', color: ALL_METRICS_COLORS.kda },
    winRateCum: { label: 'Winrate', unit: '%', color: ALL_METRICS_COLORS.winRateCum },
    damagePerMin: { label: 'Dano/min', unit: '', color: ALL_METRICS_COLORS.damagePerMin },
    resourcePerMin: {
      label: game.resourceShort,
      unit: '',
      color: ALL_METRICS_COLORS.resourcePerMin,
    },
  };

  // Unique heroes played in recent performance series (for Hero Filter dropdown)
  const playedHeroOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const pt of displayedProfile?.performanceSeries ?? []) {
      if (pt.heroName) {
        counts.set(pt.heroName, (counts.get(pt.heroName) ?? 0) + 1);
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([name, count]) => ({ name, count }));
  }, [displayedProfile?.performanceSeries]);

  const filteredPerformanceSeries = useMemo(() => {
    const raw = displayedProfile?.performanceSeries ?? [];
    const subset =
      heroFilter === 'all' ? raw : raw.filter((pt) => pt.heroName === heroFilter);
    if (subset.length === 0) return [];

    // Recompute cumulative winrate within filtered subset & normalize all 4 series to 0..100
    const maxKda = Math.max(1, ...subset.map((p) => p.kda));
    const maxDmg = Math.max(1, ...subset.map((p) => p.damagePerMin));
    const maxRes = Math.max(1, ...subset.map((p) => p.resourcePerMin));
    let winsSoFar = 0;

    return subset.map((pt, idx) => {
      if (pt.result === 'win') winsSoFar += 1;
      const localWr =
        heroFilter === 'all'
          ? pt.winRateCum
          : Number(((winsSoFar / (idx + 1)) * 100).toFixed(1));
      return {
        ...pt,
        winRateCum: localWr,
        normKda: Number(Math.min(100, (pt.kda / Math.max(4, maxKda)) * 100).toFixed(1)),
        normWinRate: Number(Math.min(100, Math.max(0, localWr)).toFixed(1)),
        normDamage: Number(Math.min(100, (pt.damagePerMin / maxDmg) * 100).toFixed(1)),
        normResource: Number(Math.min(100, (pt.resourcePerMin / maxRes) * 100).toFixed(1)),
      };
    });
  }, [displayedProfile?.performanceSeries, heroFilter]);

  const filteredHeroSummary = useMemo(() => {
    if (heroFilter === 'all' || filteredPerformanceSeries.length === 0) return null;
    const wins = filteredPerformanceSeries.filter((p) => p.result === 'win').length;
    const avgKda =
      filteredPerformanceSeries.reduce((s, p) => s + p.kda, 0) /
      filteredPerformanceSeries.length;
    return {
      matches: filteredPerformanceSeries.length,
      winRate: Math.round((wins / filteredPerformanceSeries.length) * 100),
      avgKda: Number(avgKda.toFixed(2)),
    };
  }, [heroFilter, filteredPerformanceSeries]);

  const peakBucketIndex = useMemo(() => {
    if (!displayedProfile?.activityBuckets.length) return -1;
    let bestIdx = 0;
    displayedProfile.activityBuckets.forEach((b, idx) => {
      if (b.sharePct > displayedProfile.activityBuckets[bestIdx].sharePct) bestIdx = idx;
    });
    return bestIdx;
  }, [displayedProfile]);

  const searchInputBlock = (
    <form
      onSubmit={handleSearchSubmit}
      className="relative flex items-center gap-2 w-full sm:w-auto sm:min-w-[300px] lg:min-w-[340px]"
    >
      <div className="relative flex-1">
        <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => {
            setSearchQuery(e.target.value);
            setSearchError(null);
          }}
          onFocus={() => {
            if (searchHits.length > 0) setSearchOpen(true);
          }}
          placeholder={
            game.id === 'deadlock'
              ? 'Buscar Steam ID ou nick...'
              : 'Buscar Riot ID (ex: Faker#KR1)'
          }
          aria-label={`Pesquisar outro jogador de ${game.name}`}
          className="surface-alt w-full h-9 pl-8 pr-8 rounded-lg border text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[var(--game-accent)]"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setSearchHits([]);
              setSearchOpen(false);
              setSearchError(null);
            }}
            aria-label="Limpar busca"
            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}

        {/* Live Search Suggestions Dropdown */}
        {searchOpen && searchHits.length > 0 && (
          <ul
            role="listbox"
            className="absolute left-0 right-0 top-10 z-30 surface-card rounded-xl border shadow-xl divide-y divide-[var(--theme-border)] max-h-72 overflow-y-auto"
          >
            {searchHits.map((hit) => (
              <li key={hit.id}>
                <button
                  type="button"
                  onClick={() => handleLoadPlayer(hit)}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-500/10 transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {hit.avatarUrl ? (
                      <img
                        src={hit.avatarUrl}
                        alt={hit.displayName}
                        referrerPolicy="no-referrer"
                        className="h-7 w-7 rounded-md object-cover border border-[var(--theme-border)] shrink-0"
                      />
                    ) : (
                      <div className="h-7 w-7 rounded-md surface-alt border flex items-center justify-center text-[11px] font-bold text-slate-500 shrink-0">
                        {hit.displayName.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {hit.displayName}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {hit.subtitle}
                      </p>
                    </div>
                  </div>
                  <span
                    className="text-[11px] font-semibold shrink-0"
                    style={{ color: 'var(--game-accent)' }}
                  >
                    Abrir
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <button
        type="submit"
        disabled={searching || loadingProfile || searchQuery.trim().length < 2}
        className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-opacity disabled:opacity-50"
        style={{
          backgroundColor: 'var(--game-accent)',
          color: 'var(--game-accent-fg)',
        }}
      >
        {searching || loadingProfile ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Search className="h-3.5 w-3.5" />
        )}
        <span>Buscar</span>
      </button>
    </form>
  );

  return (
    <div className="space-y-5">
      {/* Loading Indicator for Searched Player */}
      {loadingProfile && (
        <div className="surface-card rounded-xl border p-8 flex items-center justify-center gap-3 text-sm text-slate-500 dark:text-slate-400">
          <Loader2 className="h-5 w-5 animate-spin" style={{ color: 'var(--game-accent)' }} />
          <span>Consultando estatísticas e histórico do jogador na API de {game.name}...</span>
        </div>
      )}

      {/* STRICT CONDITIONAL VISIBILITY: If user has NO linked account AND didn't search another player */}
      {!loadingProfile && !displayedProfile && (
        <section className="surface-card rounded-xl border p-8 sm:p-10 text-center space-y-5">
          <div className="max-w-lg mx-auto space-y-2">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Nenhuma conta de {game.name} vinculada ainda
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Vincule sua conta ({game.platformHint}) para acompanhar seu histórico, winrate, campeões favoritos e horários de jogo — ou pesquise qualquer jogador abaixo.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 max-w-xl mx-auto">
            {searchInputBlock}
            <button
              type="button"
              onClick={onOpenAccountModal}
              className="inline-flex items-center gap-2 h-9 px-4 rounded-lg border border-[var(--theme-border)] surface-alt text-xs font-semibold text-slate-800 dark:text-slate-100 hover:border-[var(--game-accent)] whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Vincular minha conta</span>
            </button>
          </div>
          {searchError && (
            <p className="text-xs text-rose-500 dark:text-rose-400">{searchError}</p>
          )}
        </section>
      )}

      {/* PROVEN OP.GG / U.GG / STATLOCKER 2-COLUMN PLAYER PROFILE ARCHITECTURE */}
      {!loadingProfile && displayedProfile && (
        <>
          {/* 1. UNIFIED TOP PROFILE HEADER BANNER (Identity + Search + Account Actions) */}
          <section
            aria-label="Cabeçalho do perfil do jogador"
            className="surface-card rounded-xl border p-4 sm:p-5 space-y-3"
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              {/* Left: Avatar + Direct Steam Profile Icon Badge + Player Name + Rank Emblem + Region */}
              <div className="flex items-center gap-4 min-w-0">
                <div className="relative shrink-0">
                  {displayedProfile.avatarUrl && !avatarFailed ? (
                    <img
                      src={displayedProfile.avatarUrl}
                      alt={
                        game.id === 'deadlock'
                          ? `Foto de perfil Steam de ${displayedProfile.displayName}`
                          : `Foto do jogador ${displayedProfile.displayName}`
                      }
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarFailed(true)}
                      className="h-16 w-16 rounded-xl object-cover border-2 bg-slate-900"
                      style={{ borderColor: 'var(--game-accent)' }}
                    />
                  ) : (
                    <div
                      className="h-16 w-16 rounded-xl flex items-center justify-center font-display text-lg font-bold border-2"
                      style={{
                        backgroundColor: 'var(--game-surface-tint)',
                        borderColor: 'var(--game-accent)',
                        color: 'var(--game-accent)',
                      }}
                    >
                      {displayedProfile.displayName.slice(0, 2).toUpperCase()}
                    </div>
                  )}

                  {/* Direct Steam Profile Icon Badge attached right onto the Deadlock avatar */}
                  {resolvedSteamUrl && (
                    <a
                      href={resolvedSteamUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Abrir perfil vinculado na Steam"
                      aria-label={`Abrir perfil Steam de ${displayedProfile.displayName}`}
                      className="absolute -bottom-1.5 -right-1.5 h-6 w-6 rounded-full bg-[#171A21] text-white border-2 border-[var(--theme-surface)] shadow-md flex items-center justify-center hover:scale-110 hover:bg-[#1b2838] transition-transform"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        className="h-3.5 w-3.5 fill-current"
                        aria-hidden="true"
                      >
                        <path d="M11.979 0C5.678 0 .511 4.86.022 11.037l6.432 2.658a3.387 3.387 0 0 1 1.912-.59c.064 0 .127.003.19.008l2.861-4.142V8.91a4.528 4.528 0 0 1 4.524-4.524 4.528 4.528 0 0 1 4.524 4.524 4.528 4.528 0 0 1-4.524 4.524h-.105l-4.076 2.911c0 .052.004.105.004.159 0 1.875-1.515 3.396-3.39 3.396-1.635 0-3.016-1.173-3.331-2.727L.436 15.27C1.862 20.307 6.486 24 11.979 24c6.627 0 11.999-5.373 11.999-12S18.606 0 11.979 0zM7.54 18.21l-1.473-.61c.262.543.714.999 1.314 1.25 1.297.539 2.793-.076 3.332-1.375.263-.63.264-1.319.005-1.949s-.75-1.121-1.377-1.383c-.624-.26-1.29-.249-1.878-.03l1.523.63c.956.4 1.409 1.5 1.009 2.455-.397.957-1.497 1.41-2.454 1.012H7.54zm11.415-9.303a3.015 3.015 0 0 0-3.015-3.015 3.015 3.015 0 0 0-3.015 3.015 3.015 3.015 0 0 0 3.015 3.015 3.015 3.015 0 0 0 3.015-3.015zm-5.273-.005c0-1.252 1.013-2.266 2.265-2.266 1.249 0 2.266 1.014 2.266 2.266 0 1.251-1.017 2.265-2.266 2.265-1.253 0-2.265-1.014-2.265-2.265z" />
                      </svg>
                    </a>
                  )}
                </div>

                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white leading-snug break-words">
                      {displayedProfile.displayName}
                    </h2>
                    {resolvedSteamUrl && (
                      <a
                        href={resolvedSteamUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Abrir perfil oficial na Steam"
                        className="surface-alt inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-[var(--game-accent)] hover:text-[var(--game-accent)] transition-colors whitespace-nowrap"
                      >
                        <svg
                          viewBox="0 0 24 24"
                          className="h-3.5 w-3.5 fill-current shrink-0"
                          aria-hidden="true"
                        >
                          <path d="M11.979 0C5.678 0 .511 4.86.022 11.037l6.432 2.658a3.387 3.387 0 0 1 1.912-.59c.064 0 .127.003.19.008l2.861-4.142V8.91a4.528 4.528 0 0 1 4.524-4.524 4.528 4.528 0 0 1 4.524 4.524 4.528 4.528 0 0 1-4.524 4.524h-.105l-4.076 2.911c0 .052.004.105.004.159 0 1.875-1.515 3.396-3.39 3.396-1.635 0-3.016-1.173-3.331-2.727L.436 15.27C1.862 20.307 6.486 24 11.979 24c6.627 0 11.999-5.373 11.999-12S18.606 0 11.979 0zM7.54 18.21l-1.473-.61c.262.543.714.999 1.314 1.25 1.297.539 2.793-.076 3.332-1.375.263-.63.264-1.319.005-1.949s-.75-1.121-1.377-1.383c-.624-.26-1.29-.249-1.878-.03l1.523.63c.956.4 1.409 1.5 1.009 2.455-.397.957-1.497 1.41-2.454 1.012H7.54zm11.415-9.303a3.015 3.015 0 0 0-3.015-3.015 3.015 3.015 0 0 0-3.015 3.015 3.015 3.015 0 0 0 3.015 3.015 3.015 3.015 0 0 0 3.015-3.015zm-5.273-.005c0-1.252 1.013-2.266 2.265-2.266 1.249 0 2.266 1.014 2.266 2.266 0 1.251-1.017 2.265-2.266 2.265-1.253 0-2.265-1.014-2.265-2.265z" />
                        </svg>
                        <span>Steam</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    {!inspectedProfile && linkedAccounts.length > 1 && (
                      <select
                        aria-label="Trocar conta vinculada"
                        value={activeLinkedAccount?.id ?? ''}
                        onChange={(e) => setSelectedAccountId(e.target.value)}
                        className="surface-alt h-7 px-2 rounded-md border text-xs text-slate-700 dark:text-slate-200"
                      >
                        {linkedAccounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.identifier}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <RankEmblem
                      gameId={game.id}
                      rankLabel={displayedProfile.rankLabel}
                      explicitUrl={displayedProfile.rankImageUrl}
                      size="xs"
                    />
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {displayedProfile.rankLabel}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular">{displayedProfile.lpOrRating}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {displayedProfile.region}
                      {displayedProfile.datacenter ? ` (${displayedProfile.datacenter})` : ''}
                    </span>
                  </div>
                </div>
              </div>

              {/* Right: Integrated Player Search + Manage Account */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                {searchInputBlock}
                {!inspectedProfile && (
                  <button
                    type="button"
                    onClick={onOpenAccountModal}
                    className="h-9 px-3 rounded-lg border border-[var(--theme-border)] surface-alt text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[var(--game-accent)] transition-colors whitespace-nowrap shrink-0"
                  >
                    Gerenciar
                  </button>
                )}
              </div>
            </div>

            {searchError && (
              <p className="text-xs text-rose-500 dark:text-rose-400">{searchError}</p>
            )}

            {/* Inspected External Player Banner */}
            {inspectedProfile && (
              <div className="pt-3 border-t border-[var(--theme-border)] flex flex-wrap items-center justify-between gap-3 text-xs">
                <span className="text-slate-500 dark:text-slate-400">
                  Visualizando perfil pesquisado ·{' '}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {inspectedProfile.sourceLabel}
                  </strong>
                </span>
                <div className="flex items-center gap-2">
                  {!linkedAccounts.some(
                    (a) => a.identifier.toLowerCase() === inspectedProfile.displayName.toLowerCase()
                  ) && (
                    <button
                      type="button"
                      onClick={handleQuickLinkInspected}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--theme-border)] surface-alt text-slate-700 dark:text-slate-200 hover:border-[var(--game-accent)] font-medium whitespace-nowrap"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      <span>Definir como minha conta</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setInspectedProfile(null)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--theme-border)] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white font-medium whitespace-nowrap"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>{localProfile ? 'Voltar para minha conta' : 'Fechar perfil'}</span>
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* 2. NATURAL WINDOW SCROLL WITH STICKY LEFT RAIL ON DESKTOP (OP.GG / U.GG PATTERN) */}
          <div className="grid grid-cols-1 xl:grid-cols-[340px_minmax(0,1fr)] gap-5 items-start">
            {/* LEFT RAIL (340px, Sticky with natural scroll chaining): Rank Summary · Most Played Champions · Schedule · Combat Summary · Duos/Rivals */}
            <aside
              ref={leftPaneRef}
              aria-label="Resumo lateral do jogador"
              className="space-y-4 xl:sticky xl:top-20 xl:self-start xl:max-h-[calc(100vh-6rem)] xl:overflow-y-auto xl:pr-1.5"
            >
              {/* Card A: Ranked Summary & Official Rank Emblem */}
              <section className="surface-card rounded-xl border p-4 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <RankEmblem
                      gameId={game.id}
                      rankLabel={displayedProfile.rankLabel}
                      explicitUrl={displayedProfile.rankImageUrl}
                      size="lg"
                    />
                    <div className="min-w-0">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Patente Atual
                      </p>
                      <p className="font-display text-base font-bold text-slate-900 dark:text-white leading-snug break-words">
                        {displayedProfile.rankLabel}
                      </p>
                      <p className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
                        {displayedProfile.lpOrRating}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p
                      className={`font-mono-tabular text-xl font-bold ${
                        displayedProfile.winRate >= 52
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : displayedProfile.winRate < 48
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {displayedProfile.winRate.toFixed(1)}%
                    </p>
                    <p className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                      {displayedProfile.wins}V · {displayedProfile.losses}D
                    </p>
                  </div>
                </div>

                {/* Clean Winrate Bar */}
                <div className="h-2 w-full rounded-full bg-rose-500/30 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all"
                    style={{ width: `${Math.max(4, Math.min(100, displayedProfile.winRate))}%` }}
                  />
                </div>

                {/* Compact 2x2 Key Account Stats */}
                <div className="grid grid-cols-2 gap-2.5 pt-1 text-xs">
                  <div className="surface-alt rounded-lg border px-3 py-2">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">KDA Médio</p>
                    <p className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                      {displayedProfile.avgKda.toFixed(2)}
                    </p>
                    <p className="font-mono-tabular text-[10px] text-slate-500 dark:text-slate-400">
                      {displayedProfile.avgKills}/{displayedProfile.avgDeaths}/{displayedProfile.avgAssists}
                    </p>
                  </div>
                  <div className="surface-alt rounded-lg border px-3 py-2">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Tempo Jogado</p>
                    <p className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                      {formatPlaytimeHours(displayedProfile.totalPlaytimeSeconds)}
                    </p>
                    <p className="font-mono-tabular text-[10px] text-slate-500 dark:text-slate-400">
                      {displayedProfile.totalMatches.toLocaleString('pt-BR')} partidas
                    </p>
                  </div>
                  <div className="surface-alt rounded-lg border px-3 py-2">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {game.id === 'lol' ? 'Rota Principal' : 'Função Principal'}
                    </p>
                    <p className="font-display text-sm font-bold text-slate-900 dark:text-white mt-0.5 leading-snug break-words">
                      {displayedProfile.preferredRole || 'Versátil'}
                    </p>
                    <p className="font-mono-tabular text-[10px] text-slate-500 dark:text-slate-400">
                      {displayedProfile.preferredRoleSharePct
                        ? `${displayedProfile.preferredRoleSharePct}% das partidas`
                        : 'Multifunção'}
                    </p>
                  </div>
                  <div className="surface-alt rounded-lg border px-3 py-2">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Sessão Média</p>
                    <p className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                      {formatPlaytimeHours(displayedProfile.avgActiveSessionMinutes * 60)}
                    </p>
                    <p className="font-mono-tabular text-[10px] text-slate-500 dark:text-slate-400">
                      ~{displayedProfile.activeDaysPerWeek} dias/sem
                    </p>
                  </div>
                </div>
              </section>

              {/* Card B: Most Played Champions / Heroes (Compact OP.GG Sidebar List) */}
              {displayedProfile.topHeroes.length > 0 && (
                <section
                  aria-label="Personagens mais jogados"
                  className="surface-card rounded-xl border overflow-hidden"
                >
                  <div className="px-4 py-3 border-b border-[var(--theme-border)] flex items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                      {game.id === 'lol' ? 'Campeões Mais Jogados' : 'Heróis Mais Jogados'}
                    </h3>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Clique p/ builds
                    </span>
                  </div>
                  <ul className="divide-y divide-[var(--theme-border)]">
                    {displayedProfile.topHeroes.map((hero) => (
                      <li key={hero.heroId}>
                        <button
                          type="button"
                          onClick={() => onInspectHeroByName(hero.name)}
                          className="w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-500/5 transition-colors group"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <HeroPortrait
                              gameId={game.id}
                              assetKey={hero.assetKey}
                              portraitUrl={hero.portraitUrl}
                              name={hero.name}
                              ddragonVersion={ddragonVersion}
                              size="sm"
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-slate-900 dark:text-slate-100 leading-snug group-hover:underline">
                                {hero.name}
                              </p>
                              <p className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400 leading-snug">
                                {formatPlaytimeHours(hero.timePlayedSeconds)} · {hero.role}
                              </p>
                            </div>
                          </div>

                          <div className="text-right shrink-0 font-mono-tabular">
                            <p
                              className={`text-xs font-bold ${
                                hero.winRate >= 53
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : hero.winRate < 48
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-slate-900 dark:text-white'
                              }`}
                            >
                              {hero.winRate.toFixed(0)}%{' '}
                              <span className="font-normal text-[11px] text-slate-500 dark:text-slate-400">
                                ({hero.matches}j)
                              </span>
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              KDA {hero.kda.toFixed(2)}
                            </p>
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {/* Card C: Typical Playing Schedule (Compact Sidebar Widget) */}
              <section className="surface-card rounded-xl border p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                    Horário de Atividade
                  </h3>
                  <span className="inline-flex items-center gap-1 text-[11px] font-mono-tabular text-slate-500 dark:text-slate-300">
                    <Clock className="h-3 w-3" style={{ color: 'var(--game-accent)' }} />
                    {displayedProfile.peakHoursLabel}
                  </span>
                </div>
                <div className="h-28 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={displayedProfile.activityBuckets}
                      margin={{ top: 4, right: 4, left: -24, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                      <XAxis
                        dataKey="label"
                        tick={{ fill: axisColor, fontSize: 10 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fill: axisColor, fontSize: 10 }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(v) => `${v}%`}
                      />
                      <Tooltip
                        contentStyle={tooltipStyle}
                        formatter={(val, _name, item) => {
                          const row = item?.payload as { rangeLabel?: string; matches?: number } | undefined;
                          return [
                            `${val}% (${row?.matches ?? 0} partidas · ${row?.rangeLabel ?? ''})`,
                            'Atividade',
                          ];
                        }}
                      />
                      <Bar dataKey="sharePct" radius={[4, 4, 0, 0]} maxBarSize={32}>
                        {displayedProfile.activityBuckets.map((entry, idx) => (
                          <Cell
                            key={entry.label}
                            fill={
                              idx === peakBucketIndex
                                ? game.theme.accent
                                : themeMode === 'dark'
                                  ? 'rgba(148,163,184,0.32)'
                                  : 'rgba(100,116,139,0.28)'
                            }
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>

              {/* Card C2: Compact Combat Efficiency Summary */}
              {displayedProfile.performanceSeries.length > 0 && (
                <section className="surface-card rounded-xl border p-4 space-y-2.5">
                  <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                    Eficiência Recente
                  </h3>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="surface-alt rounded-lg border px-3 py-2">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">Dano / Min</p>
                      <p className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                        {Math.round(
                          displayedProfile.performanceSeries.reduce((s, p) => s + p.damagePerMin, 0) /
                            displayedProfile.performanceSeries.length
                        ).toLocaleString('pt-BR')}
                      </p>
                    </div>
                    <div className="surface-alt rounded-lg border px-3 py-2">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {game.resourceShort}
                      </p>
                      <p className="font-mono-tabular text-sm font-bold text-amber-600 dark:text-amber-400 mt-0.5">
                        {Math.round(
                          displayedProfile.performanceSeries.reduce((s, p) => s + p.resourcePerMin, 0) /
                            displayedProfile.performanceSeries.length
                        ).toLocaleString('pt-BR')}
                      </p>
                    </div>
                  </div>
                </section>
              )}

              {/* Card D: Frequent Duos & Rivals (Real Deadlock API /mate-stats & /enemy-stats) */}
              {((displayedProfile.frequentMates?.length ?? 0) > 0 ||
                (displayedProfile.frequentEnemies?.length ?? 0) > 0) && (
                <section
                  aria-label="Companheiros e rivais frequentes"
                  className="surface-card rounded-xl border overflow-hidden"
                >
                  <div className="px-4 py-3 border-b border-[var(--theme-border)] flex items-center gap-2">
                    <Users className="h-3.5 w-3.5" style={{ color: 'var(--game-accent)' }} />
                    <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                      Jogou Recentemente Com / Contra
                    </h3>
                  </div>

                  {displayedProfile.frequentMates && displayedProfile.frequentMates.length > 0 && (
                    <div className="divide-y divide-[var(--theme-border)]">
                      <p className="px-4 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 surface-alt">
                        Aliados (Duos)
                      </p>
                      {displayedProfile.frequentMates.slice(0, 5).map((m) => (
                        <button
                          key={`mate-${m.accountId}`}
                          type="button"
                          onClick={() =>
                            handleLoadPlayer({
                              id: m.accountId,
                              displayName: `Jogador #${m.accountId}`,
                              subtitle: `Steam #${m.accountId}`,
                            })
                          }
                          className="w-full px-4 py-2 flex items-center justify-between gap-2 text-xs hover:bg-slate-500/5 transition-colors text-left"
                        >
                          <span className="font-mono-tabular font-medium text-slate-900 dark:text-slate-100">
                            Steam #{m.accountId}
                          </span>
                          <span className="font-mono-tabular text-[11px]">
                            <span className="text-slate-500 dark:text-slate-400 mr-2">
                              {m.matches}j
                            </span>
                            <strong
                              className={
                                m.winRate >= 52
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : m.winRate < 48
                                    ? 'text-rose-500'
                                    : 'text-slate-800 dark:text-slate-200'
                              }
                            >
                              {m.winRate.toFixed(0)}%
                            </strong>
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  {displayedProfile.frequentEnemies && displayedProfile.frequentEnemies.length > 0 && (
                    <div className="divide-y divide-[var(--theme-border)] border-t border-[var(--theme-border)]">
                      <p className="px-4 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 surface-alt">
                        Rivais Frequentes
                      </p>
                      {displayedProfile.frequentEnemies.slice(0, 5).map((en) => (
                        <button
                          key={`enemy-${en.accountId}`}
                          type="button"
                          onClick={() =>
                            handleLoadPlayer({
                              id: en.accountId,
                              displayName: `Jogador #${en.accountId}`,
                              subtitle: `Steam #${en.accountId}`,
                            })
                          }
                          className="w-full px-4 py-2 flex items-center justify-between gap-2 text-xs hover:bg-slate-500/5 transition-colors text-left"
                        >
                          <span className="font-mono-tabular font-medium text-slate-900 dark:text-slate-100">
                            Steam #{en.accountId}
                          </span>
                          <span className="font-mono-tabular text-[11px]">
                            <span className="text-slate-500 dark:text-slate-400 mr-2">
                              {en.matches}j
                            </span>
                            <strong
                              className={
                                en.winRate >= 52
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : en.winRate < 48
                                    ? 'text-rose-500'
                                    : 'text-slate-800 dark:text-slate-200'
                              }
                            >
                              {en.winRate.toFixed(0)}%
                            </strong>
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </section>
              )}
            </aside>

            {/* RIGHT MAIN FEED (Natural Document Scroll): Performance Trend + Match History Feed */}
            <div
              ref={rightPaneRef}
              aria-label="Feed de tendência e histórico de partidas"
              className="space-y-5 min-w-0"
            >
              {/* Compact Recent Form & Performance Trend Card (ALL Metrics Combined + Hero Filter) */}
              {displayedProfile.performanceSeries.length > 0 && (
                <section className="surface-card rounded-xl border p-4 sm:p-5 space-y-3">
                  <div className="flex flex-col gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h3 className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                          Tendência Recente ({filteredPerformanceSeries.length} partidas)
                        </h3>

                        {/* Hero / Champion Filter Dropdown */}
                        {playedHeroOptions.length > 1 && (
                          <select
                            aria-label={`Filtrar tendência por ${game.id === 'lol' ? 'campeão' : 'herói'}`}
                            value={heroFilter}
                            onChange={(e) => setHeroFilter(e.target.value)}
                            className="surface-alt h-7 px-2.5 rounded-md border text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[var(--game-accent)]"
                          >
                            <option value="all">
                              {game.id === 'lol' ? 'Todos os campeões' : 'Todos os heróis'} (
                              {displayedProfile.performanceSeries.length})
                            </option>
                            {playedHeroOptions.map((opt) => (
                              <option key={opt.name} value={opt.name}>
                                {opt.name} ({opt.count})
                              </option>
                            ))}
                          </select>
                        )}

                        {filteredHeroSummary && (
                          <span className="text-[11px] font-mono-tabular font-semibold text-emerald-600 dark:text-emerald-400">
                            {filteredHeroSummary.winRate}% WR · KDA {filteredHeroSummary.avgKda}
                          </span>
                        )}
                      </div>

                      {/* Metric Mode Switcher (Default: Todos = All 4 metrics together) */}
                      <div
                        className="surface-alt inline-flex flex-wrap items-center gap-0.5 p-1 rounded-lg border"
                        role="group"
                        aria-label="Métrica do gráfico do jogador"
                      >
                        {(
                          [
                            { id: 'all', label: 'Todos' },
                            { id: 'kda', label: 'KDA' },
                            { id: 'winRateCum', label: 'Winrate' },
                            { id: 'damagePerMin', label: 'Dano/min' },
                            { id: 'resourcePerMin', label: game.resourceShort },
                          ] as const
                        ).map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => setChartMetric(m.id)}
                            className={`px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                              chartMetric === m.id
                                ? 'bg-[var(--game-accent)] text-[var(--game-accent-fg)] font-semibold'
                                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                            }`}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Quick W/L Recent Form Sequence + All-Metrics Legend */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div
                        className="flex items-center gap-1"
                        aria-label="Sequência recente de vitórias e derrotas"
                      >
                        {filteredPerformanceSeries.slice(-10).map((pt, i) => (
                          <span
                            key={`form-${i}`}
                            title={`${pt.heroName} · ${pt.result === 'win' ? 'Vitória' : 'Derrota'} (KDA ${pt.kda})`}
                            className={`inline-flex h-5 w-5 items-center justify-center rounded text-[10px] font-mono-tabular font-bold ${
                              pt.result === 'win'
                                ? 'bg-emerald-500/18 text-emerald-600 dark:text-emerald-400'
                                : 'bg-rose-500/18 text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {pt.result === 'win' ? 'V' : 'D'}
                          </span>
                        ))}
                      </div>

                      {chartMetric === 'all' && (
                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
                          {(
                            [
                              { label: 'KDA', color: ALL_METRICS_COLORS.kda },
                              { label: 'Winrate', color: ALL_METRICS_COLORS.winRateCum },
                              { label: 'Dano/min', color: ALL_METRICS_COLORS.damagePerMin },
                              { label: game.resourceShort, color: ALL_METRICS_COLORS.resourcePerMin },
                            ] as const
                          ).map((item) => (
                            <span key={item.label} className="inline-flex items-center gap-1.5">
                              <span
                                className="h-2 w-2 rounded-full shrink-0"
                                style={{ backgroundColor: item.color }}
                              />
                              <span>{item.label}</span>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="h-48 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      {chartMetric === 'all' ? (
                        <LineChart
                          data={filteredPerformanceSeries}
                          margin={{ top: 6, right: 10, left: -18, bottom: 0 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                          <XAxis
                            dataKey="label"
                            tick={{ fill: axisColor, fontSize: 11 }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <YAxis
                            domain={[0, 100]}
                            tick={{ fill: axisColor, fontSize: 10 }}
                            axisLine={false}
                            tickLine={false}
                            tickFormatter={(v) => `${v}`}
                          />
                          <Tooltip
                            content={({ active, payload, label }) => {
                              if (!active || !payload?.length) return null;
                              const pt = payload[0]?.payload as
                                | {
                                    heroName: string;
                                    result: 'win' | 'loss';
                                    kda: number;
                                    winRateCum: number;
                                    damagePerMin: number;
                                    resourcePerMin: number;
                                  }
                                | undefined;
                              if (!pt) return null;
                              return (
                                <div
                                  className="rounded-lg border p-2.5 shadow-xl text-xs space-y-1.5"
                                  style={tooltipStyle}
                                >
                                  <p className="font-semibold">
                                    {label} · {pt.heroName}{' '}
                                    <span
                                      className={
                                        pt.result === 'win' ? 'text-emerald-500' : 'text-rose-500'
                                      }
                                    >
                                      ({pt.result === 'win' ? 'Vitória' : 'Derrota'})
                                    </span>
                                  </p>
                                  <div className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono-tabular text-[11px]">
                                    <span style={{ color: ALL_METRICS_COLORS.kda }}>
                                      KDA: <strong>{pt.kda.toFixed(2)}</strong>
                                    </span>
                                    <span style={{ color: ALL_METRICS_COLORS.winRateCum }}>
                                      WR: <strong>{pt.winRateCum.toFixed(1)}%</strong>
                                    </span>
                                    <span style={{ color: ALL_METRICS_COLORS.damagePerMin }}>
                                      Dano/m:{' '}
                                      <strong>{pt.damagePerMin.toLocaleString('pt-BR')}</strong>
                                    </span>
                                    <span style={{ color: ALL_METRICS_COLORS.resourcePerMin }}>
                                      {game.resourceShort}:{' '}
                                      <strong>{pt.resourcePerMin.toLocaleString('pt-BR')}</strong>
                                    </span>
                                  </div>
                                </div>
                              );
                            }}
                          />
                          <Line
                            type="monotone"
                            dataKey="normKda"
                            name="KDA"
                            stroke={ALL_METRICS_COLORS.kda}
                            strokeWidth={2}
                            dot={{ r: 2.5, fill: ALL_METRICS_COLORS.kda, strokeWidth: 0 }}
                            activeDot={{ r: 4.5 }}
                          />
                          <Line
                            type="monotone"
                            dataKey="normWinRate"
                            name="Winrate"
                            stroke={ALL_METRICS_COLORS.winRateCum}
                            strokeWidth={2}
                            dot={{ r: 2.5, fill: ALL_METRICS_COLORS.winRateCum, strokeWidth: 0 }}
                            activeDot={{ r: 4.5 }}
                          />
                          <Line
                            type="monotone"
                            dataKey="normDamage"
                            name="Dano/min"
                            stroke={ALL_METRICS_COLORS.damagePerMin}
                            strokeWidth={2}
                            dot={{ r: 2.5, fill: ALL_METRICS_COLORS.damagePerMin, strokeWidth: 0 }}
                            activeDot={{ r: 4.5 }}
                          />
                          <Line
                            type="monotone"
                            dataKey="normResource"
                            name={game.resourceShort}
                            stroke={ALL_METRICS_COLORS.resourcePerMin}
                            strokeWidth={2}
                            dot={{ r: 2.5, fill: ALL_METRICS_COLORS.resourcePerMin, strokeWidth: 0 }}
                            activeDot={{ r: 4.5 }}
                          />
                        </LineChart>
                      ) : (
                        <AreaChart
                          data={filteredPerformanceSeries}
                          margin={{ top: 6, right: 10, left: -14, bottom: 0 }}
                        >
                          <defs>
                            <linearGradient id="playerPerfGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop
                                offset="5%"
                                stopColor={chartMetricMeta[chartMetric].color}
                                stopOpacity={0.32}
                              />
                              <stop
                                offset="95%"
                                stopColor={chartMetricMeta[chartMetric].color}
                                stopOpacity={0.02}
                              />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                          <XAxis
                            dataKey="label"
                            tick={{ fill: axisColor, fontSize: 11 }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <YAxis
                            tick={{ fill: axisColor, fontSize: 11 }}
                            axisLine={false}
                            tickLine={false}
                            tickFormatter={(v) => `${v}${chartMetricMeta[chartMetric].unit}`}
                          />
                          <Tooltip
                            contentStyle={tooltipStyle}
                            labelFormatter={(lbl, payload) => {
                              const pt = payload?.[0]?.payload as
                                | { heroName?: string; result?: string }
                                | undefined;
                              if (!pt) return String(lbl);
                              return `${lbl} · ${pt.heroName} (${pt.result === 'win' ? 'Vitória' : 'Derrota'})`;
                            }}
                            formatter={(val) => [
                              `${Number(val).toLocaleString('pt-BR')}${chartMetricMeta[chartMetric].unit}`,
                              chartMetricMeta[chartMetric].label,
                            ]}
                          />
                          <Area
                            type="monotone"
                            dataKey={chartMetric}
                            stroke={chartMetricMeta[chartMetric].color}
                            strokeWidth={2.2}
                            fill="url(#playerPerfGrad)"
                            dot={{ r: 3, fill: chartMetricMeta[chartMetric].color, strokeWidth: 0 }}
                            activeDot={{ r: 5 }}
                          />
                        </AreaChart>
                      )}
                    </ResponsiveContainer>
                  </div>
                </section>
              )}

              {/* Primary Match History Feed (Directly Visible Right Next to Sidebar!) */}
              <section aria-label="Partidas recentes do jogador" className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    Histórico de Partidas
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Passe o mouse nos itens para ver atributos e passivas · Clique na partida para gráficos
                  </p>
                </div>

                {displayedProfile.noPublicMatchHistoryNote &&
                displayedProfile.matches.length === 0 ? (
                  <div className="surface-card rounded-xl border p-6 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    <p className="font-semibold text-slate-900 dark:text-white mb-1">
                      Histórico individual bloqueado pela Riot sem API Key privada
                    </p>
                    <p>{displayedProfile.noPublicMatchHistoryNote}</p>
                  </div>
                ) : (
                  <MatchHistoryView
                    game={game}
                    liveMatches={
                      displayedProfile.matches.length > 0
                        ? displayedProfile.matches
                        : liveCatalog?.liveMatches
                    }
                    overrideMatches={
                      inspectedProfile && inspectedProfile.matches.length > 0
                        ? inspectedProfile.matches
                        : undefined
                    }
                    catalogItems={liveCatalog?.items}
                    hideAccountHeader
                    activeProvider={activeProvider}
                    linkedAccounts={linkedAccounts}
                    themeMode={themeMode}
                    ddragonVersion={ddragonVersion}
                    onOpenAccountModal={onOpenAccountModal}
                    onInspectHeroByName={onInspectHeroByName}
                    onInspectPlayer={handleInspectParticipantPlayer}
                  />
                )}
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
