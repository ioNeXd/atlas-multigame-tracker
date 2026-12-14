import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coins,
  Crown,
  Flame,
  HelpCircle,
  Plus,
  RefreshCw,
  Shield,
  TrendingUp,
  Trophy,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  buildAccountScopedMatches,
  buildCatalogItemMap,
  calculateKda,
  comparePrincipalWithFriends,
  computeCrossGameComparison,
  computeRealWinrateTrend,
  estimateRankPercentile,
  filterMatchesByDaysWindow,
  formatDuration,
  getDefaultProviderIdForGame,
} from '../lib/analytics';
import type {
  CatalogItem,
  GameAdapter,
  LinkedAccount,
  LiveGameCatalog,
  MatchRecord,
  PlayerProfileData,
  PlayerProfileGroup,
} from '../lib/types';
import { useI18n } from '../i18n/I18nContext';
import { HeroPortrait, ItemBuildRow, RankEmblem } from './GameAssets';

interface CentralDashboardProps {
  games: GameAdapter[];
  accounts: LinkedAccount[];
  profiles: PlayerProfileGroup[];
  activeProfile: PlayerProfileGroup | null;
  onSelectProfile: (profileId: string) => void;
  liveCatalogs?: Record<string, LiveGameCatalog>;
  livePlayerProfiles?: Record<string, PlayerProfileData>;
  syncingAccountIds?: Record<string, boolean>;
  preferredApis?: Record<string, string>;
  onRefreshAccounts?: () => Promise<void>;
  themeMode: 'dark' | 'light';
  onSelectGame: (gameId: string) => void;
  onOpenAccountModal: () => void;
}

const RECENT_PER_PAGE = 5;

const AVATAR_STYLES = [
  {
    id: 'vanguard',
    label: 'Vanguarda',
    bgFrom: '#1E3A5F',
    bgTo: '#0B1220',
    accent: '#38BDF8',
    secondary: '#D69E36',
  },
  {
    id: 'amber',
    label: 'Estrategista',
    bgFrom: '#3B2814',
    bgTo: '#14100C',
    accent: '#F5B942',
    secondary: '#FB923C',
  },
  {
    id: 'emerald',
    label: 'Tático',
    bgFrom: '#12382B',
    bgTo: '#0B1613',
    accent: '#34D399',
    secondary: '#38BDF8',
  },
  {
    id: 'crimson',
    label: 'Duelista',
    bgFrom: '#3D1726',
    bgTo: '#140B12',
    accent: '#FB7185',
    secondary: '#A78BFA',
  },
];

function MetricInfoTooltip({
  title,
  description,
  formula,
  align = 'left',
}: {
  title: string;
  description: string;
  formula: string;
  align?: 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);

  return (
    <span
      className="relative inline-flex items-center"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        aria-label={`Explicação da métrica: ${title}`}
        className="inline-flex h-4 w-4 items-center justify-center rounded-full text-slate-400 hover:text-slate-800 dark:hover:text-white focus:outline-none focus:text-[var(--game-accent)] transition-colors"
      >
        <HelpCircle className="h-3.5 w-3.5" />
      </button>

      {open && (
        <div
          role="tooltip"
          className={`absolute top-6 z-40 w-64 sm:w-72 rounded-xl border border-[var(--theme-border)] surface-card p-3 shadow-xl text-left pointer-events-none ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          <p className="text-xs font-bold text-slate-900 dark:text-white">{title}</p>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
            {description}
          </p>
          <p className="mt-2 pt-1.5 border-t border-[var(--theme-border)] text-[10px] font-mono-tabular text-slate-500 dark:text-slate-400">
            <strong className="font-sans text-slate-700 dark:text-slate-200">Cálculo: </strong>
            {formula}
          </p>
        </div>
      )}
    </span>
  );
}

function GenericProfileAvatar({ styleIndex }: { styleIndex: number }) {
  const palette = AVATAR_STYLES[styleIndex % AVATAR_STYLES.length];
  return (
    <div
      className="relative h-16 w-16 sm:h-20 sm:w-20 rounded-xl overflow-hidden border border-[var(--theme-border)] shrink-0 shadow-sm select-none"
      aria-label={`Avatar genérico de perfil (${palette.label})`}
    >
      <svg
        viewBox="0 0 80 80"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="h-full w-full"
      >
        <defs>
          <linearGradient
            id={`avatar-bg-${palette.id}`}
            x1="0"
            y1="0"
            x2="80"
            y2="80"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor={palette.bgFrom} />
            <stop offset="100%" stopColor={palette.bgTo} />
          </linearGradient>
        </defs>
        <rect width="80" height="80" fill={`url(#avatar-bg-${palette.id})`} />
        <circle cx="40" cy="40" r="32" stroke={palette.accent} strokeOpacity="0.18" strokeWidth="1.2" />
        <circle
          cx="40"
          cy="40"
          r="24"
          stroke={palette.secondary}
          strokeOpacity="0.22"
          strokeWidth="1"
          strokeDasharray="4 3"
        />
        <circle
          cx="40"
          cy="29"
          r="12"
          fill={palette.accent}
          fillOpacity="0.22"
          stroke={palette.accent}
          strokeWidth="1.6"
        />
        <path
          d="M17 69C19.5 54 28.5 47 40 47C51.5 47 60.5 54 63 69"
          fill={palette.accent}
          fillOpacity="0.18"
          stroke={palette.accent}
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <path
          d="M36 55L40 59L44 55"
          stroke={palette.secondary}
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

const MULTI_GAME_CHART_COLORS = ['#E5B043', '#38BDF8', '#34D399', '#F472B6', '#A78BFA'];

function formatCompactNumber(n: number): string {
  if (n >= 1000) {
    return `${(n / 1000).toFixed(1).replace('.', ',')}k`;
  }
  return n.toLocaleString('pt-BR');
}

function formatSigned(val: number, suffix: string): string {
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(1).replace('.', ',')}${suffix}`;
}

export function CentralDashboard({
  games,
  accounts,
  profiles,
  activeProfile,
  onSelectProfile,
  liveCatalogs,
  livePlayerProfiles,
  syncingAccountIds,
  preferredApis,
  onRefreshAccounts,
  themeMode,
  onSelectGame,
  onOpenAccountModal,
}: CentralDashboardProps) {
  const { t } = useI18n();
  const [refreshingDashboard, setRefreshingDashboard] = useState(false);
  const [range, setRange] = useState<'7d' | '30d'>('30d');
  const [compareChartType, setCompareChartType] = useState<'radar' | 'bar'>('radar');
  const [matchGameFilter, setMatchGameFilter] = useState<string>('all');
  const [matchWindowDays, setMatchWindowDays] = useState<7 | 14 | 30>(30);
  const [matchPage, setMatchPage] = useState<number>(1);
  const [selectedFriendId, setSelectedFriendId] = useState<string>('');
  const [avatarIdx, setAvatarIdx] = useState<number>(() => {
    try {
      const saved = window.localStorage.getItem('atlas_avatar_style_idx');
      const parsed = saved ? Number(saved) : 0;
      return Number.isFinite(parsed) && parsed >= 0 ? parsed % AVATAR_STYLES.length : 0;
    } catch {
      return 0;
    }
  });

  const handleCycleAvatar = () => {
    setAvatarIdx((prev) => {
      const next = (prev + 1) % AVATAR_STYLES.length;
      try {
        window.localStorage.setItem('atlas_avatar_style_idx', String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  // Reset pagination whenever timeframe or game filter changes
  useEffect(() => {
    setMatchPage(1);
  }, [matchGameFilter, matchWindowDays, activeProfile?.id]);

  const catalogItemMapsByGame = useMemo(() => {
    const maps: Record<string, Map<string, CatalogItem>> = {};
    for (const game of games) {
      maps[game.id] = buildCatalogItemMap(liveCatalogs?.[game.id]?.items);
    }
    return maps;
  }, [games, liveCatalogs]);

  const heroPortraitByGame = useMemo(() => {
    const maps: Record<string, Map<string, string>> = {};
    for (const game of games) {
      const m = new Map<string, string>();
      for (const h of liveCatalogs?.[game.id]?.heroes ?? []) {
        if (h.portraitUrl) {
          m.set(h.name.toLowerCase(), h.portraitUrl);
          m.set(h.id.toLowerCase(), h.portraitUrl);
          if (h.assetKey) m.set(h.assetKey.toLowerCase(), h.portraitUrl);
        }
      }
      maps[game.id] = m;
    }
    return maps;
  }, [games, liveCatalogs]);

  const matchesByGame = useMemo(
    () =>
      buildAccountScopedMatches(
        games,
        accounts,
        liveCatalogs,
        activeProfile?.id,
        livePlayerProfiles ?? {}
      ),
    [games, accounts, liveCatalogs, activeProfile?.id, livePlayerProfiles]
  );

  const gameById = useMemo(() => {
    const map = new Map<string, GameAdapter>();
    for (const g of games) map.set(g.id, g);
    return map;
  }, [games]);

  const crossGame = useMemo(() => {
    const base = computeCrossGameComparison(games, accounts, matchesByGame);
    return {
      ...base,
      perGame: base.perGame.map((g, idx) => ({
        ...g,
        accentColor: MULTI_GAME_CHART_COLORS[idx % MULTI_GAME_CHART_COLORS.length],
      })),
    };
  }, [games, accounts, matchesByGame]);

  const friendsComparison = useMemo(
    () => comparePrincipalWithFriends(profiles, games, livePlayerProfiles),
    [profiles, games, livePlayerProfiles]
  );

  const anyAccountSyncing = useMemo(
    () => accounts.some((a) => Boolean(syncingAccountIds?.[a.id])) || refreshingDashboard,
    [accounts, syncingAccountIds, refreshingDashboard]
  );

  const handleRefreshDashboardApi = async () => {
    if (!onRefreshAccounts || refreshingDashboard) return;
    setRefreshingDashboard(true);
    try {
      await onRefreshAccounts();
    } finally {
      setRefreshingDashboard(false);
    }
  };

  const activeFriendComparison = useMemo(() => {
    if (friendsComparison.friends.length === 0) return null;
    return (
      friendsComparison.friends.find((f) => f.friend.profileId === selectedFriendId) ??
      friendsComparison.friends[0]
    );
  }, [friendsComparison.friends, selectedFriendId]);

  // Recent matches strictly scoped to the active profile's linked accounts
  const linkedAllMatches = useMemo(() => {
    const linkedGameIds = new Set(accounts.map((a) => a.gameId));
    return games
      .filter((g) => linkedGameIds.has(g.id))
      .flatMap((g) => matchesByGame[g.id] ?? [])
      .sort((a, b) => b.timestampMs - a.timestampMs);
  }, [games, accounts, matchesByGame]);

  // Filtered + Paginated Recent Matches (1 semana / 2 semanas / 1 mês)
  const filteredRecentMatches = useMemo(() => {
    const byWindow = filterMatchesByDaysWindow(linkedAllMatches, matchWindowDays);
    if (matchGameFilter === 'all') return byWindow;
    return byWindow.filter((m) => m.gameId === matchGameFilter);
  }, [linkedAllMatches, matchWindowDays, matchGameFilter]);

  const totalMatchPages = Math.max(1, Math.ceil(filteredRecentMatches.length / RECENT_PER_PAGE));
  const safeMatchPage = Math.min(matchPage, totalMatchPages);
  const paginatedMatches = useMemo(() => {
    const start = (safeMatchPage - 1) * RECENT_PER_PAGE;
    return filteredRecentMatches.slice(start, start + RECENT_PER_PAGE);
  }, [filteredRecentMatches, safeMatchPage]);

  const comparisonAxisData = useMemo(() => {
    const axes: Array<{
      axis: string;
      key: keyof (typeof crossGame.perGame)[number]['normalizedScores'];
    }> = [
      { axis: 'Ranking', key: 'ranking' },
      { axis: 'Winrate', key: 'winRate' },
      { axis: 'KDA', key: 'kda' },
      { axis: 'Dano/min', key: 'damage' },
      { axis: 'Giro/Econ.', key: 'economy' },
    ];
    return axes.map((a) => {
      const row: Record<string, string | number> = { metric: a.axis };
      for (const g of crossGame.perGame) {
        row[g.gameId] = g.normalizedScores[a.key];
      }
      return row;
    });
  }, [crossGame.perGame]);

  // STRICT REAL-API WINRATE TREND: aggregated solely from actual fetched API match timestamps & results (zero synthetic waves!)
  const performanceTrend = useMemo(
    () =>
      computeRealWinrateTrend(
        matchesByGame,
        crossGame.perGame.map((g) => g.gameId),
        range
      ),
    [matchesByGame, crossGame.perGame, range]
  );

  const hoursPieData = useMemo(
    () =>
      crossGame.perGame.map((g) => ({
        name: g.gameName,
        shortName: g.shortName,
        value: g.hours30d,
        sharePct: g.hoursSharePct,
        matches: g.matchesCount,
        color: g.accentColor,
      })),
    [crossGame.perGame]
  );

  const axisColor = themeMode === 'dark' ? '#94A3B8' : '#64748B';
  const gridColor = themeMode === 'dark' ? '#1E293B' : '#E2E8F0';
  const tooltipStyle = {
    backgroundColor: themeMode === 'dark' ? '#0F172A' : '#FFFFFF',
    border: `1px solid ${themeMode === 'dark' ? '#1E293B' : '#E2E8F0'}`,
    borderRadius: '8px',
    fontSize: '12px',
    color: themeMode === 'dark' ? '#F8FAFC' : '#0F172A',
  };

  // Empty State when active profile has no accounts linked yet
  if (accounts.length === 0) {
    return (
      <div className="space-y-6">
        <section className="surface-card rounded-xl border p-8 sm:p-10 text-center max-w-2xl mx-auto space-y-5">
          <div className="flex justify-center">
            <GenericProfileAvatar styleIndex={avatarIdx} />
          </div>
          <div className="space-y-2">
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              {activeProfile ? `${t('dashboard.title')} · ${activeProfile.name}` : t('dashboard.title')}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {t('dashboard.emptyDescription')}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onOpenAccountModal}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold transition-opacity hover:opacity-90"
              style={{
                backgroundColor: 'var(--game-accent)',
                color: 'var(--game-accent-fg)',
              }}
            >
              <UserPlus className="h-4 w-4" />
              <span>{activeProfile ? t('dashboard.linkToProfile') : t('dashboard.linkMyAccount')}</span>
            </button>
            {profiles.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  const other = profiles.find((p) => p.linkedAccounts.length > 0);
                  if (other) onSelectProfile(other.id);
                }}
                className="surface-alt px-4 py-2.5 rounded-lg border text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-[var(--game-accent)]"
              >
                {t('dashboard.backToProfileWithAccounts')}
              </button>
            )}
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 1. Unified Player Profile Header with Generic Avatar + Global Ranking */}
      <section className="surface-card rounded-xl border p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="flex items-start sm:items-center gap-4 min-w-0">
            <div className="relative shrink-0">
              <GenericProfileAvatar styleIndex={avatarIdx} />
              <button
                type="button"
                onClick={handleCycleAvatar}
                title="Alternar estilo do avatar genérico"
                aria-label="Alternar estilo do avatar genérico"
                className="surface-card absolute -bottom-1.5 -right-1.5 flex h-7 w-7 items-center justify-center rounded-full border text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white shadow-xs transition-colors"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white truncate">
                  {activeProfile ? activeProfile.name : 'Painel Unificado'}
                </h1>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400">
                  {activeProfile?.role === 'main' && <Crown className="h-3.5 w-3.5" />}
                  <span>{activeProfile?.role === 'main' ? 'Principal' : 'Perfil Amigo'}</span>
                </span>
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  · {accounts.length} {accounts.length === 1 ? 'conta' : 'contas'} em{' '}
                  {crossGame.perGame.length}{' '}
                  {crossGame.perGame.length === 1 ? 'jogo' : 'jogos'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                {crossGame.perGame.map((g, i) => (
                  <span key={g.gameId} className="inline-flex items-center gap-1.5">
                    {i > 0 && (
                      <span className="text-slate-400 dark:text-slate-600" aria-hidden="true">
                        ·
                      </span>
                    )}
                    <span
                      className="h-2 w-2 rounded-xs shrink-0"
                      style={{ backgroundColor: g.accentColor }}
                      aria-hidden="true"
                    />
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      {g.primaryIdentifier}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">
                      ({g.shortName} · {g.hours30d.toFixed(1)}h)
                    </span>
                  </span>
                ))}
              </div>

              {crossGame.recentForm.length > 0 && (
                <div className="flex items-center gap-2 pt-0.5">
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Sequência recente:
                  </span>
                  <div className="flex items-center gap-1" aria-label="Sequência recente do perfil ativo">
                    {crossGame.recentForm.map((res, idx) => {
                      const m = linkedAllMatches[idx];
                      const gName = m ? (gameById.get(m.gameId)?.shortName ?? m.gameId) : '';
                      const tip = m
                        ? `${res === 'win' ? 'Vitória' : 'Derrota'} · ${gName} (${m.playerCharacter} ${m.kills}/${m.deaths}/${m.assists}) · ${m.playedAtLabel}`
                        : res === 'win'
                          ? 'Vitória'
                          : 'Derrota';
                      return (
                        <span
                          key={`${activeProfile?.id ?? 'p'}-${m?.id ?? idx}`}
                          title={tip}
                          className={`inline-flex h-5 w-5 items-center justify-center rounded text-[10px] font-mono-tabular font-bold ${
                            res === 'win'
                              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                              : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {res === 'win' ? 'V' : 'D'}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center justify-between lg:justify-end gap-5 pt-4 lg:pt-0 border-t lg:border-t-0 border-[var(--theme-border)] shrink-0">
            <div className="text-left lg:text-right">
              <div className="flex items-center lg:justify-end gap-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Posição Global Combinada
                </p>
                <MetricInfoTooltip
                  title="Posição Global Combinada"
                  description="Estimativa do seu percentil competitivo unificando todas as filas ranqueadas dos jogos vinculados neste perfil."
                  formula="Média ponderada por partidas do Top % oficial de cada elo (Riot Ladder + Valve Deadlock Tiers)."
                  align="right"
                />
              </div>
              <p className="font-display text-2xl sm:text-3xl font-bold font-mono-tabular text-slate-900 dark:text-white leading-tight mt-0.5">
                Top {crossGame.globalTopPercent.toFixed(1).replace('.', ',')}%
              </p>
              <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                Melhor que {crossGame.globalBetterThanPercent.toFixed(1).replace('.', ',')}% ·{' '}
                {crossGame.globalLadderBand}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {onRefreshAccounts && (
                <button
                  type="button"
                  onClick={handleRefreshDashboardApi}
                  disabled={anyAccountSyncing}
                  title="Sincronizar todas as contas vinculadas com a API escolhida"
                  className="surface-alt inline-flex items-center gap-1.5 px-3 py-2.5 rounded-lg border text-xs font-semibold text-slate-800 dark:text-slate-100 hover:border-[var(--game-accent)] transition-colors whitespace-nowrap disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${anyAccountSyncing ? 'animate-spin' : ''}`} />
                  <span>{anyAccountSyncing ? 'Sincronizando...' : 'Sincronizar API'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onOpenAccountModal}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold transition-opacity hover:opacity-90 whitespace-nowrap shrink-0"
                style={{
                  backgroundColor: 'var(--game-accent)',
                  color: 'var(--game-accent-fg)',
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Perfis &amp; Contas</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Mixed API Telemetry KPI Strip with ? Metric Explanation Tooltips */}
      <section
        aria-label="Métricas globais combinadas"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 items-stretch"
      >
        {/* KPI 1: Winrate & KDA */}
        <div className="surface-card rounded-xl border p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <span>Winrate &amp; KDA Global</span>
              <MetricInfoTooltip
                title="Winrate & KDA Global"
                description="Reflete sua consistência geral de vitórias e eficiência em combate (abates + assistências por morte) somando todos os jogos vinculados."
                formula="Winrate = Σ(WR × Partidas) ÷ Total Partidas · KDA = (Abates + Assist.) ÷ max(1, Mortes)"
              />
            </span>
            <Trophy className="h-4 w-4 text-emerald-500 shrink-0" />
          </div>
          <div>
            <div className="flex items-baseline gap-2.5">
              <span className="font-display text-2xl font-bold font-mono-tabular text-slate-900 dark:text-white">
                {crossGame.weightedWinRate.toFixed(1)}%
              </span>
              <span className="font-mono-tabular text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                KDA {crossGame.weightedKda.toFixed(2)}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Ponderado em{' '}
              <span className="font-mono-tabular font-medium text-slate-700 dark:text-slate-200">
                {crossGame.totalMatches}
              </span>{' '}
              partidas oficiais
            </p>
          </div>
        </div>

        {/* KPI 2: Tempo Jogado */}
        <div className="surface-card rounded-xl border p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <span>Tempo Jogado (API)</span>
              <MetricInfoTooltip
                title="Tempo Jogado (Escopo da API)"
                description="Soma o tempo ativo em partidas oficiais retornadas pela API escolhida em cada jogo para as contas do perfil selecionado, junto da duração média de cada partida."
                formula="Σ Horas por conta (API ativa) · Duração média = Σ(Duração das partidas) ÷ Nº partidas"
              />
            </span>
            <Clock className="h-4 w-4 text-sky-500 shrink-0" />
          </div>
          <div>
            <div className="flex items-baseline gap-2">
              <span className="font-display text-2xl font-bold font-mono-tabular text-slate-900 dark:text-white">
                {crossGame.totalHours30d.toFixed(1)}h
              </span>
              <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                ~{crossGame.avgMatchDurationMin}min/partida
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
              {crossGame.perGame
                .map((g) => `${g.shortName} ${g.hours30d.toFixed(1)}h`)
                .join(' · ')}
            </p>
          </div>
        </div>

        {/* KPI 3: Dano Médio */}
        <div className="surface-card rounded-xl border p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <span>Dano Médio (APIs)</span>
              <MetricInfoTooltip
                title="Dano Médio por Minuto"
                description="Mede sua pressão ofensiva real causada a campeões/heróis adversários por minuto, além do dano médio recebido em combate."
                formula="Dano/min = Dano total a heróis ÷ (Duração da partida em minutos), ponderado pelos jogos."
              />
            </span>
            <Flame className="h-4 w-4 text-orange-500 shrink-0" />
          </div>
          <div>
            <div className="flex items-baseline gap-2">
              <span className="font-display text-2xl font-bold font-mono-tabular text-slate-900 dark:text-white">
                {crossGame.avgDamagePerMin.toLocaleString('pt-BR')}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">dano/min</span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Média {formatCompactNumber(crossGame.avgDamagePerMatch)}/partida · Recebido{' '}
              {crossGame.avgDamageTakenPerMin}/min
            </p>
          </div>
        </div>

        {/* KPI 4: Giro Médio / Economia */}
        <div className="surface-card rounded-xl border p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <span>Giro Médio (Economia)</span>
              <MetricInfoTooltip
                title="Giro Médio (Economia / Recursos)"
                description="Indica a velocidade de geração de recursos (Ouro/min no LoL e Almas/min no Deadlock), refletindo ritmo de farm, objetivos e abates."
                formula="Recurso/min = (Ouro ou Almas totais da partida) ÷ Duração em minutos."
                align="right"
              />
            </span>
            <Coins className="h-4 w-4 text-amber-500 shrink-0" />
          </div>
          <div>
            <div className="flex items-baseline gap-2">
              <span className="font-display text-2xl font-bold font-mono-tabular text-slate-900 dark:text-white">
                {crossGame.avgEconomyPerMin.toLocaleString('pt-BR')}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">recurso/min</span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {crossGame.perGame
                .map((g) => `${g.shortName} ${g.avgEconomyPerMin} ${g.economyName}/m`)
                .join(' · ')}
            </p>
          </div>
        </div>
      </section>

      {/* 2B. MULTI-PROFILE SWITCHER & PRINCIPAL vs AMIGOS COMPARISON */}
      <section
        aria-label="Perfis no cookie e comparativo Principal versus Amigos"
        className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch"
      >
        {/* Left: Saved Cookie Profiles (with WR% & KDA Médio) */}
        <div className="surface-card xl:col-span-5 rounded-xl border p-5 sm:p-6 flex flex-col justify-between gap-4 h-full">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5">
                  <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                    Perfis no Cookie ({profiles.length})
                  </h2>
                  <MetricInfoTooltip
                    title="Perfis Salvos no Cookie"
                    description="Cada perfil agrupa suas próprias contas (Riot ID / Steam) separadamente para que as contas dos seus amigos não se misturem com as suas."
                    formula="Armazenado localmente no navegador (Cookie + Backup local), sem login."
                  />
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Alterne entre seu perfil Principal e perfis de Amigos com Winrate e KDA médio
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenAccountModal}
                className="text-xs font-semibold text-slate-700 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white whitespace-nowrap"
              >
                + Novo Perfil
              </button>
            </div>

            <div className="space-y-2.5">
              {friendsComparison.allSummaries.map((summary) => {
                const isSelected = summary.profileId === activeProfile?.id;
                const isMain = summary.role === 'main';
                return (
                  <button
                    key={summary.profileId}
                    type="button"
                    onClick={() => onSelectProfile(summary.profileId)}
                    className={`w-full text-left rounded-xl border p-3.5 transition-colors space-y-2 ${
                      isSelected
                        ? 'border-[var(--game-accent)] bg-[var(--game-accent-soft)]'
                        : 'surface-alt border-[var(--theme-border)] hover:border-slate-400 dark:hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {isMain ? (
                          <Crown className="h-4 w-4 text-amber-500 shrink-0" />
                        ) : (
                          <Users className="h-4 w-4 text-slate-400 shrink-0" />
                        )}
                        <span className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                          {summary.profileName}
                        </span>
                      </div>
                      <span
                        className={`text-[11px] font-semibold shrink-0 ${
                          isMain
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {isMain ? 'Principal' : 'Amigo'}
                        {isSelected ? ' · Ativo' : ''}
                      </span>
                    </div>

                    <div className="grid grid-cols-4 gap-2 pt-2 border-t border-[var(--theme-border)]/70 text-xs font-mono-tabular">
                      <div>
                        <p className="font-sans text-[10px] text-slate-500 dark:text-slate-400">
                          Winrate
                        </p>
                        <p
                          className={`font-bold ${
                            summary.winRate >= 52
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : summary.winRate > 0 && summary.winRate < 48
                                ? 'text-rose-500'
                                : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {summary.accountsCount > 0 ? `${summary.winRate.toFixed(1)}%` : '—'}
                        </p>
                      </div>
                      <div>
                        <p className="font-sans text-[10px] text-slate-500 dark:text-slate-400">
                          KDA Médio
                        </p>
                        <p className="font-bold text-slate-900 dark:text-white">
                          {summary.accountsCount > 0 ? summary.avgKda.toFixed(2) : '—'}
                        </p>
                      </div>
                      <div>
                        <p className="font-sans text-[10px] text-slate-500 dark:text-slate-400">
                          Ranking
                        </p>
                        <p className="font-bold text-slate-900 dark:text-white">
                          {summary.accountsCount > 0
                            ? `Top ${summary.globalTopPercent.toFixed(1)}%`
                            : '—'}
                        </p>
                      </div>
                      <div>
                        <p className="font-sans text-[10px] text-slate-500 dark:text-slate-400">
                          Contas
                        </p>
                        <p className="font-bold text-slate-900 dark:text-white">
                          {summary.accountsCount} ({summary.gamesCount}j)
                        </p>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-3 border-t border-[var(--theme-border)] flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Salvo automaticamente no cookie do navegador</span>
            <button
              type="button"
              onClick={onOpenAccountModal}
              className="font-semibold text-slate-900 dark:text-white hover:underline"
            >
              Editar Perfis
            </button>
          </div>
        </div>

        {/* Right: Principal vs Amigos Direct Comparison Card */}
        <div className="surface-card xl:col-span-7 rounded-xl border p-5 sm:p-6 flex flex-col justify-between gap-4 h-full">
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5">
                  <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                    Comparativo: Principal vs Amigos
                  </h2>
                  <MetricInfoTooltip
                    title="Comparativo Principal vs Amigos"
                    description="Calcula em porcentagem o quanto seu perfil Principal está acima ou abaixo dos perfis marcados como Amigos em Ranking, Winrate, KDA, Dano/min e Giro."
                    formula="Índice Geral = 45% Ranking + 30% Winrate + 25% KDA · Delta% = (Principal - Amigo) ÷ Amigo × 100"
                    align="right"
                  />
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Veja exatamente em quantos % você está melhor ou atrás dos seus amigos
                </p>
              </div>

              {friendsComparison.friends.length > 1 && (
                <select
                  aria-label="Escolher amigo para comparar"
                  value={activeFriendComparison?.friend.profileId ?? ''}
                  onChange={(e) => setSelectedFriendId(e.target.value)}
                  className="surface-alt h-8 px-2.5 rounded-lg border text-xs font-medium text-slate-800 dark:text-slate-100"
                >
                  {friendsComparison.friends.map((cmp) => (
                    <option key={cmp.friend.profileId} value={cmp.friend.profileId}>
                      vs {cmp.friend.profileName}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {friendsComparison.principal && activeFriendComparison ? (
              <div className="space-y-4">
                {/* Headline Verdict Banner */}
                <div className="surface-alt rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {friendsComparison.principal.profileName}
                      </span>{' '}
                      (Principal) vs{' '}
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {activeFriendComparison.friend.profileName}
                      </span>{' '}
                      (Amigo)
                    </p>
                    <p
                      className={`font-display text-base sm:text-lg font-bold ${
                        activeFriendComparison.principalAhead
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-500'
                      }`}
                    >
                      {activeFriendComparison.verdictLabel}
                    </p>
                  </div>
                  <div className="text-left sm:text-right shrink-0">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Diferença Composta
                    </p>
                    <p
                      className={`font-mono-tabular text-2xl font-bold ${
                        activeFriendComparison.overallDeltaPct >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-500'
                      }`}
                    >
                      {formatSigned(activeFriendComparison.overallDeltaPct, '%')}
                    </p>
                  </div>
                </div>

                {/* 5-Metric Head-to-Head Breakdown */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
                  {(
                    [
                      {
                        label: 'Ranking',
                        mine: `Top ${friendsComparison.principal.globalTopPercent.toFixed(1)}%`,
                        theirs: `Top ${activeFriendComparison.friend.globalTopPercent.toFixed(1)}%`,
                        delta: formatSigned(activeFriendComparison.rankingBetterByPct, '%'),
                        positive: activeFriendComparison.rankingBetterByPct >= 0,
                      },
                      {
                        label: 'Winrate',
                        mine: `${friendsComparison.principal.winRate.toFixed(1)}%`,
                        theirs: `${activeFriendComparison.friend.winRate.toFixed(1)}%`,
                        delta: formatSigned(activeFriendComparison.winrateDeltaPp, ' pp'),
                        positive: activeFriendComparison.winrateDeltaPp >= 0,
                      },
                      {
                        label: 'KDA Médio',
                        mine: friendsComparison.principal.avgKda.toFixed(2),
                        theirs: activeFriendComparison.friend.avgKda.toFixed(2),
                        delta: formatSigned(activeFriendComparison.kdaDeltaPct, '%'),
                        positive: activeFriendComparison.kdaDeltaPct >= 0,
                      },
                      {
                        label: 'Dano/min',
                        mine: String(friendsComparison.principal.avgDamagePerMin),
                        theirs: String(activeFriendComparison.friend.avgDamagePerMin),
                        delta: formatSigned(activeFriendComparison.damageDeltaPct, '%'),
                        positive: activeFriendComparison.damageDeltaPct >= 0,
                      },
                      {
                        label: 'Giro/min',
                        mine: String(friendsComparison.principal.avgEconomyPerMin),
                        theirs: String(activeFriendComparison.friend.avgEconomyPerMin),
                        delta: formatSigned(activeFriendComparison.economyDeltaPct, '%'),
                        positive: activeFriendComparison.economyDeltaPct >= 0,
                      },
                    ] as const
                  ).map((row) => (
                    <div key={row.label} className="surface-alt rounded-lg border p-3 space-y-1">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">{row.label}</p>
                      <p
                        className={`font-mono-tabular text-sm font-bold ${
                          row.positive
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-500'
                        }`}
                      >
                        {row.delta}
                      </p>
                      <p className="font-mono-tabular text-[10px] text-slate-500 dark:text-slate-400">
                        Você {row.mine} · {row.theirs}
                      </p>
                    </div>
                  ))}
                </div>

                {/* Squad Mini Ranking Table */}
                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Ranking do Grupo (Principal + Amigos)
                  </p>
                  <div className="divide-y divide-[var(--theme-border)] rounded-lg border border-[var(--theme-border)] overflow-hidden">
                    {[...friendsComparison.allSummaries]
                      .sort((a, b) => b.compositeScore - a.compositeScore)
                      .map((entry, idx) => (
                        <div
                          key={entry.profileId}
                          className="surface-alt px-3.5 py-2 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="font-mono-tabular font-bold text-slate-500 dark:text-slate-400 w-4">
                              #{idx + 1}
                            </span>
                            {entry.role === 'main' && (
                              <Crown className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                            )}
                            <span className="font-semibold text-slate-900 dark:text-white truncate">
                              {entry.profileName}
                            </span>
                          </div>
                          <div className="flex items-center gap-4 font-mono-tabular shrink-0 text-[11px]">
                            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                              WR {entry.winRate.toFixed(1)}%
                            </span>
                            <span className="text-slate-700 dark:text-slate-200">
                              KDA {entry.avgKda.toFixed(2)}
                            </span>
                            <span className="font-bold text-slate-900 dark:text-white">
                              {entry.compositeScore.toFixed(1)} pts
                            </span>
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="surface-alt rounded-xl border border-dashed p-6 text-center space-y-2">
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  Adicione o perfil de um amigo para comparar seu desempenho
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Crie perfis separados para seus amigos no cookie e veja em porcentagem quem está
                  melhor em Ranking, Winrate, KDA e Economia.
                </p>
                <button
                  type="button"
                  onClick={onOpenAccountModal}
                  className="mt-2 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold"
                  style={{
                    backgroundColor: 'var(--game-accent)',
                    color: 'var(--game-accent-fg)',
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Adicionar Perfil de Amigo</span>
                </button>
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-[var(--theme-border)] flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Contas de amigos ficam isoladas sem alterar suas estatísticas</span>
            <button
              type="button"
              onClick={onOpenAccountModal}
              className="font-semibold text-slate-900 dark:text-white hover:underline whitespace-nowrap"
            >
              + Adicionar Amigo
            </button>
          </div>
        </div>
      </section>

      {/* 3. Cross-Game Ranking & % Advantage Comparison Row */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        <div className="surface-card xl:col-span-6 rounded-xl border p-5 sm:p-6 flex flex-col justify-between gap-5 h-full">
          <div className="space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5">
                  <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                    Posição no Ranking &amp; Vantagem entre Jogos
                  </h2>
                  <MetricInfoTooltip
                    title="Posição no Ranking entre Jogos"
                    description="Compara o percentil de cada jogo vinculado para mostrar em qual título você está mais alto no ranking competitivo."
                    formula="Diferença = Percentil(Jogo A) − Percentil(Jogo B) em pontos percentuais."
                  />
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Percentil estimado na fila ranqueada oficial de cada jogo e diferença direta de
                  desempenho
                </p>
              </div>
              <TrendingUp className="h-4 w-4 text-slate-400 shrink-0 mt-1" />
            </div>

            <div className="space-y-4">
              {crossGame.perGame.map((g) => {
                const isBestRank = crossGame.bestRankGameId === g.gameId;
                return (
                  <div key={g.gameId} className="surface-alt rounded-lg border p-4 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <RankEmblem gameId={g.gameId} rankLabel={g.rankLabel} size="sm" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-sm text-slate-900 dark:text-white">
                              {g.gameName}
                            </span>
                            {isBestRank && crossGame.perGame.length > 1 && (
                              <span
                                className="text-[11px] font-semibold"
                                style={{ color: g.accentColor }}
                              >
                                · Melhor Ranking
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {g.rankLabel} · {g.lpOrRating} · {g.region}
                          </p>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <p className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-white">
                          Top {g.topPercent.toFixed(1).replace('.', ',')}%
                        </p>
                        <p className="text-[11px] font-mono-tabular text-emerald-600 dark:text-emerald-400">
                          Melhor que {g.betterThanPercent.toFixed(1).replace('.', ',')}%
                        </p>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{
                            width: `${Math.min(100, Math.max(4, g.betterThanPercent))}%`,
                            backgroundColor: g.accentColor,
                          }}
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 font-mono-tabular">
                        <span>
                          WR {g.winRate.toFixed(1)}% · KDA {g.avgKda.toFixed(2)}
                        </span>
                        <span>
                          Dano {g.avgDamagePerMin}/min · Giro {g.avgEconomyPerMin} {g.economyUnit}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {crossGame.comparisons.length > 0 ? (
            <div className="space-y-2.5 pt-4 border-t border-[var(--theme-border)]">
              {crossGame.comparisons.map((cmp) => (
                <div
                  key={`${cmp.leaderGameId}-${cmp.otherGameId}`}
                  className="surface-alt rounded-lg border p-3.5 space-y-2.5"
                >
                  <p className="text-xs font-semibold text-slate-900 dark:text-white">
                    {cmp.headline}
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">Ranking</p>
                      <p className="font-mono-tabular font-bold text-emerald-600 dark:text-emerald-400">
                        {formatSigned(cmp.rankingBetterByPct, '%')}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">Winrate</p>
                      <p
                        className={`font-mono-tabular font-bold ${
                          cmp.winrateDeltaPp >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-500'
                        }`}
                      >
                        {formatSigned(cmp.winrateDeltaPp, ' pp')}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">KDA</p>
                      <p
                        className={`font-mono-tabular font-bold ${
                          cmp.kdaBetterByPct >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-500'
                        }`}
                      >
                        {formatSigned(cmp.kdaBetterByPct, '%')}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">Giro / Econ.</p>
                      <p
                        className={`font-mono-tabular font-bold ${
                          cmp.economyEfficiencyDeltaPct >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-500'
                        }`}
                      >
                        {formatSigned(cmp.economyEfficiencyDeltaPct, ' pts')}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="pt-4 border-t border-[var(--theme-border)] flex items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
              <span>
                Vincule um segundo jogo para comparar em qual deles você performa melhor em
                porcentagem.
              </span>
              <button
                type="button"
                onClick={onOpenAccountModal}
                className="font-semibold text-slate-900 dark:text-white underline underline-offset-2 shrink-0"
              >
                Vincular
              </button>
            </div>
          )}
        </div>

        {/* Right: Multi-Axis Normalized Comparison Chart */}
        <div className="surface-card xl:col-span-6 rounded-xl border p-5 sm:p-6 flex flex-col justify-between gap-4 h-full">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-1.5">
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  Comparativo Direto Entre Jogos
                </h2>
                <MetricInfoTooltip
                  title="Escala Normalizada (0–100)"
                  description="Coloca jogos com economias diferentes (Ouro vs Almas) na mesma escala de 0 a 100 para comparar seu perfil competitivo lado a lado."
                  formula="Cada eixo é normalizado pela média competitiva do respectivo jogo (Baseline LoL vs Deadlock)."
                  align="right"
                />
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Escala normalizada (0–100) cruzando Ranking, Winrate, KDA, Dano/min e Giro Econômico
              </p>
            </div>

            <div className="surface-alt inline-flex rounded-lg border p-0.5 text-xs shrink-0">
              <button
                type="button"
                onClick={() => setCompareChartType('radar')}
                className={`px-3 py-1.5 rounded-md font-medium transition-colors ${
                  compareChartType === 'radar'
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Radar
              </button>
              <button
                type="button"
                onClick={() => setCompareChartType('bar')}
                className={`px-3 py-1.5 rounded-md font-medium transition-colors ${
                  compareChartType === 'bar'
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Barras
              </button>
            </div>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              {compareChartType === 'radar' ? (
                <RadarChart data={comparisonAxisData} outerRadius="74%">
                  <PolarGrid stroke={gridColor} />
                  <PolarAngleAxis dataKey="metric" tick={{ fill: axisColor, fontSize: 12 }} />
                  <PolarRadiusAxis
                    angle={90}
                    domain={[0, 100]}
                    tick={{ fill: axisColor, fontSize: 10 }}
                  />
                  <Tooltip contentStyle={tooltipStyle} />
                  {crossGame.perGame.map((g) => (
                    <Radar
                      key={g.gameId}
                      name={g.gameName}
                      dataKey={g.gameId}
                      stroke={g.accentColor}
                      fill={g.accentColor}
                      fillOpacity={0.22}
                      strokeWidth={2}
                    />
                  ))}
                </RadarChart>
              ) : (
                <BarChart
                  data={comparisonAxisData}
                  margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                  <XAxis
                    dataKey="metric"
                    tick={{ fill: axisColor, fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, 100]}
                    tick={{ fill: axisColor, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip contentStyle={tooltipStyle} />
                  {crossGame.perGame.map((g) => (
                    <Bar
                      key={g.gameId}
                      name={g.gameName}
                      dataKey={g.gameId}
                      fill={g.accentColor}
                      radius={[4, 4, 0, 0]}
                    />
                  ))}
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--theme-border)] text-xs">
            <div className="flex flex-wrap items-center gap-4">
              {crossGame.perGame.map((g) => (
                <span
                  key={g.gameId}
                  className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200"
                >
                  <span
                    className="h-2.5 w-2.5 rounded-xs shrink-0"
                    style={{ backgroundColor: g.accentColor }}
                    aria-hidden="true"
                  />
                  <span>{g.gameName}</span>
                </span>
              ))}
            </div>
            <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400 font-mono-tabular">
              <Shield className="h-3.5 w-3.5" />
              <span>Cura média: {formatCompactNumber(crossGame.avgHealingPerMatch)}/partida</span>
            </span>
          </div>
        </div>
      </section>

      {/* 4. Hours Distribution per Game + Multi-Game Winrate Evolution */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        <div className="surface-card xl:col-span-5 rounded-xl border p-5 sm:p-6 flex flex-col justify-between gap-4 h-full">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Horas por Jogo (30 dias)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Divisão do tempo ativo e volume de partidas em cada título vinculado
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 items-center gap-4 flex-1">
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={hoursPieData}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={52}
                    outerRadius={78}
                    paddingAngle={3}
                    stroke="none"
                  >
                    {hoursPieData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={tooltipStyle}
                    formatter={(value) => [`${Number(value).toFixed(1)}h`, 'Tempo jogado']}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>

            <div className="space-y-3">
              {crossGame.perGame.map((g) => (
                <div key={g.gameId} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-2 font-semibold text-slate-900 dark:text-white truncate">
                      <span
                        className="h-2.5 w-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: g.accentColor }}
                        aria-hidden="true"
                      />
                      <span className="truncate">{g.gameName}</span>
                    </span>
                    <span className="font-mono-tabular font-bold text-slate-900 dark:text-white shrink-0">
                      {g.hours30d.toFixed(1)}h
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
                    <span>{g.hoursSharePct.toFixed(1)}% do total</span>
                    <span>{g.matchesCount} partidas</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-3 border-t border-[var(--theme-border)] flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Total combinado no período</span>
            <span className="font-mono-tabular font-semibold text-slate-900 dark:text-white">
              {crossGame.totalHours30d.toFixed(1)}h · {crossGame.totalMatches} partidas
            </span>
          </div>
        </div>

        <div className="surface-card xl:col-span-7 rounded-xl border p-5 sm:p-6 flex flex-col justify-between gap-4 h-full">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Evolução de Winrate Multi-Jogo
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Tendência recente de taxa de vitórias comparando todas as contas do perfil ativo
              </p>
            </div>

            <div className="surface-alt inline-flex rounded-lg border p-0.5 text-xs shrink-0">
              {(['7d', '30d'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRange(r)}
                  className={`px-3 py-1.5 rounded-md font-medium transition-colors ${
                    range === r
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {r === '7d' ? '7 dias' : '30 dias'}
                </button>
              ))}
            </div>
          </div>

          <div className="h-56 w-full flex-1">
            {performanceTrend.hasData ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={performanceTrend.rows}
                  margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                >
                  <defs>
                    {crossGame.perGame.map((g) => (
                      <linearGradient
                        key={g.gameId}
                        id={`wr-grad-${g.gameId}`}
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop offset="5%" stopColor={g.accentColor} stopOpacity={0.28} />
                        <stop offset="95%" stopColor={g.accentColor} stopOpacity={0.0} />
                      </linearGradient>
                    ))}
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                  <XAxis
                    dataKey="periodo"
                    tick={{ fill: axisColor, fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, 100]}
                    tick={{ fill: axisColor, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    unit="%"
                  />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    formatter={(value, name) => [
                      value === null || value === undefined ? 'Sem partidas' : `${value}%`,
                      String(name),
                    ]}
                  />
                  {crossGame.perGame.map((g) => (
                    <Area
                      key={g.gameId}
                      type="monotone"
                      dataKey={g.gameId}
                      name={g.gameName}
                      stroke={g.accentColor}
                      strokeWidth={2}
                      connectNulls
                      fill={`url(#wr-grad-${g.gameId})`}
                    />
                  ))}
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full w-full rounded-lg border border-dashed border-[var(--theme-border)] flex flex-col items-center justify-center text-center px-4 gap-1.5">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {anyAccountSyncing
                    ? 'Sincronizando partidas reais das APIs...'
                    : `Nenhuma partida real encontrada nos últimos ${range === '7d' ? '7 dias' : '30 dias'}`}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-sm">
                  Este gráfico usa somente partidas reais retornadas pela API escolhida (sem curvas simuladas).
                </p>
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-[var(--theme-border)] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <div className="flex flex-wrap items-center gap-4">
              {crossGame.perGame.map((g) => {
                const gameAdapter = gameById.get(g.gameId);
                const activeApiId =
                  preferredApis?.[g.gameId] || getDefaultProviderIdForGame(g.gameId);
                const apiShort =
                  gameAdapter?.apiProviders.find((p) => p.id === activeApiId)?.shortName ??
                  activeApiId;
                return (
                  <span
                    key={g.gameId}
                    className="inline-flex items-center gap-1.5 font-mono-tabular"
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: g.accentColor }}
                      aria-hidden="true"
                    />
                    <span className="text-slate-700 dark:text-slate-200 font-medium">
                      {g.shortName}:
                    </span>
                    <span>{g.winRate.toFixed(1)}%</span>
                    <span className="text-[10px] opacity-75">({apiShort})</span>
                  </span>
                );
              })}
            </div>
            <span>
              {performanceTrend.totalSampledMatches > 0
                ? `${performanceTrend.totalSampledMatches} partidas reais na janela`
                : '100% dados reais das APIs'}
            </span>
          </div>
        </div>
      </section>

      {/* 5. Contas Vinculadas + Partidas Recentes (with 1 sem / 2 sem / 1 mês Filter & Pagination) */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        {/* Left: Contas Vinculadas Cards */}
        <div className="surface-card xl:col-span-5 rounded-xl border p-5 sm:p-6 flex flex-col justify-between gap-4 h-full">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  Contas Vinculadas
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Perfil: {activeProfile?.name ?? 'Ativo'} · Clique para abrir o painel do jogo
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenAccountModal}
                className="text-xs font-semibold text-slate-700 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white transition-colors whitespace-nowrap"
              >
                + Adicionar
              </button>
            </div>

            <div className="space-y-3">
              {accounts.map((acc) => {
                const game = gameById.get(acc.gameId);
                const rankEst = estimateRankPercentile(acc.gameId, acc.rankLabel);
                const gameSummary = crossGame.perGame.find((g) => g.gameId === acc.gameId);
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => onSelectGame(acc.gameId)}
                    className="surface-alt w-full text-left rounded-xl border p-4 hover:border-[var(--game-accent)] transition-colors space-y-3 group"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <RankEmblem gameId={acc.gameId} rankLabel={acc.rankLabel} size="md" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                              {acc.displayName || acc.identifier}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {acc.gameName} · {acc.platform} · {acc.region}
                          </p>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <p className="text-xs font-semibold text-slate-900 dark:text-white">
                          {acc.rankLabel}
                        </p>
                        <p className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
                          {acc.lpOrRating}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-4 gap-2 pt-2.5 border-t border-[var(--theme-border)] text-xs">
                      <div>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400">Ranking</p>
                        <p className="font-mono-tabular font-semibold text-slate-900 dark:text-white">
                          Top {rankEst.topPercent.toFixed(1).replace('.', ',')}%
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400">Winrate</p>
                        <p className="font-mono-tabular font-semibold text-emerald-600 dark:text-emerald-400">
                          {acc.winRate.toFixed(1)}%
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400">KDA</p>
                        <p className="font-mono-tabular font-semibold text-slate-900 dark:text-white">
                          {acc.avgKda.toFixed(2)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400">Horas 30d</p>
                        <p className="font-mono-tabular font-semibold text-slate-900 dark:text-white">
                          {acc.hoursPlayed30d.toFixed(1)}h
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-mono-tabular">
                        {gameSummary
                          ? `Dano ${gameSummary.avgDamagePerMin}/min · Giro ${gameSummary.avgEconomyPerMin} ${gameSummary.economyUnit}`
                          : `${acc.recentMatchesCount} partidas recentes`}
                      </span>
                      <span
                        className="inline-flex items-center gap-1 font-semibold group-hover:translate-x-0.5 transition-transform"
                        style={{ color: game?.theme.accent ?? 'var(--game-accent)' }}
                      >
                        <span>Abrir</span>
                        <ArrowRight className="h-3 w-3" />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-3 border-t border-[var(--theme-border)] flex items-center justify-between gap-3">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Sincronize todos os perfis entre PC e celular sem senha
            </span>
            <button
              type="button"
              onClick={onOpenAccountModal}
              className="text-xs font-semibold text-slate-900 dark:text-white hover:underline underline-offset-2 whitespace-nowrap"
            >
              Gerenciar &amp; Sincronizar
            </button>
          </div>
        </div>

        {/* Right: Partidas Recentes with 1 semana / 2 semanas / 1 mês Filter + Pagination */}
        <div className="surface-card xl:col-span-7 rounded-xl border p-5 sm:p-6 flex flex-col justify-between gap-4 h-full">
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  Partidas Recentes (Todos os Jogos)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Filtre por período e navegue pelas páginas · Itens, dano e giro econômico
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {/* Timeframe Filter: 1 semana | 2 semanas | 1 mês */}
                <div
                  role="group"
                  aria-label="Filtrar partidas recentes por período"
                  className="surface-alt inline-flex rounded-lg border p-0.5 text-xs"
                >
                  {(
                    [
                      { days: 7 as const, label: '1 semana' },
                      { days: 14 as const, label: '2 semanas' },
                      { days: 30 as const, label: '1 mês' },
                    ]
                  ).map((opt) => (
                    <button
                      key={opt.days}
                      type="button"
                      onClick={() => setMatchWindowDays(opt.days)}
                      className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                        matchWindowDays === opt.days
                          ? 'bg-[var(--game-accent)] text-[var(--game-accent-fg)] font-semibold'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {/* Dynamic Game Filter Tabs */}
                <div className="surface-alt inline-flex rounded-lg border p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setMatchGameFilter('all')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                      matchGameFilter === 'all'
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Todos
                  </button>
                  {games.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setMatchGameFilter(g.id)}
                      className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                        matchGameFilter === g.id
                          ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {g.shortName}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {paginatedMatches.length === 0 ? (
              <div className="surface-alt rounded-xl border p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Nenhuma partida registrada neste período ({matchWindowDays} dias). Tente expandir o
                filtro para 2 semanas ou 1 mês.
              </div>
            ) : (
              <div className="space-y-2.5">
                {paginatedMatches.map((m) => {
                  const game = gameById.get(m.gameId);
                  const kda = calculateKda(m.kills, m.deaths, m.assists);
                  const isWin = m.result === 'win';
                  const me = m.participants.find((p) => p.isCurrentUser) ?? m.participants[0];
                  const totalDamage =
                    me?.damageToHeroes ?? Math.round((m.damagePerMin * m.durationSeconds) / 60);
                  const totalEconomy =
                    me?.resourceTotal ?? Math.round((m.resourcePerMin * m.durationSeconds) / 60);
                  const economyLabel = (game?.resourceShort ?? 'Ouro')
                    .replace(/\/min$/i, '')
                    .trim();
                  const liveDdragon = liveCatalogs?.[m.gameId]?.fullVersion || game?.ddragonVersion;
                  const resolvedPortrait =
                    m.playerPortraitUrl ||
                    me?.portraitUrl ||
                    heroPortraitByGame[m.gameId]?.get(m.playerCharacter.toLowerCase()) ||
                    heroPortraitByGame[m.gameId]?.get((m.playerAssetKey || '').toLowerCase());

                  return (
                    <div
                      key={m.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => onSelectGame(m.gameId)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectGame(m.gameId);
                        }
                      }}
                      className="surface-alt w-full text-left rounded-xl border p-3.5 hover:border-[var(--game-accent)] transition-colors cursor-pointer"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <HeroPortrait
                            gameId={m.gameId}
                            assetKey={m.playerAssetKey}
                            name={m.playerCharacter}
                            portraitUrl={resolvedPortrait}
                            ddragonVersion={liveDdragon}
                            size="md"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                                {m.playerCharacter}
                              </span>
                              <span
                                className={`text-xs font-semibold ${
                                  isWin
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {isWin ? 'Vitória' : 'Derrota'}
                              </span>
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              {game?.shortName ?? m.gameId} · {m.queueName} ·{' '}
                              {formatDuration(m.durationSeconds)} · {m.playedAtLabel}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-4 sm:gap-5 shrink-0">
                          <div className="text-left sm:text-right">
                            <p className="font-mono-tabular text-xs font-bold text-slate-900 dark:text-white">
                              {m.kills}/{m.deaths}/{m.assists}
                            </p>
                            <p className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                              {kda.toFixed(2)} KDA
                            </p>
                          </div>

                          <div className="text-left sm:text-right">
                            <p className="font-mono-tabular text-xs font-semibold text-slate-900 dark:text-white">
                              {formatCompactNumber(totalDamage)} dano
                            </p>
                            <p className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                              {m.damagePerMin}/min
                            </p>
                          </div>

                          <div className="text-left sm:text-right">
                            <p className="font-mono-tabular text-xs font-semibold text-slate-900 dark:text-white">
                              {formatCompactNumber(totalEconomy)} {economyLabel}
                            </p>
                            <p className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                              {m.resourcePerMin}/min
                            </p>
                          </div>
                        </div>
                      </div>

                      {me && me.items.length > 0 && (
                        <div
                          className="mt-2.5 pt-2.5 border-t border-[var(--theme-border)] flex flex-wrap items-center justify-between gap-2"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <ItemBuildRow
                            gameId={m.gameId}
                            items={me.items}
                            trinket={me.trinket}
                            ddragonVersion={liveDdragon}
                            size="xs"
                            slotCount={game?.itemSlotCount}
                            catalogItemMap={catalogItemMapsByGame[m.gameId]}
                          />
                          <span className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
                            {m.playerRole} · Patch {m.patch}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Pagination Footer */}
          <div className="pt-3 border-t border-[var(--theme-border)] flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono-tabular">
              Mostrando {paginatedMatches.length} de {filteredRecentMatches.length} partidas (
              {matchWindowDays === 7 ? '1 semana' : matchWindowDays === 14 ? '2 semanas' : '1 mês'})
            </span>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safeMatchPage <= 1}
                onClick={() => setMatchPage((p) => Math.max(1, p - 1))}
                className="surface-alt inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[var(--game-accent)] disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>Anterior</span>
              </button>
              <span className="px-2 font-mono-tabular text-slate-700 dark:text-slate-200 font-semibold">
                {safeMatchPage} / {totalMatchPages}
              </span>
              <button
                type="button"
                disabled={safeMatchPage >= totalMatchPages}
                onClick={() => setMatchPage((p) => Math.min(totalMatchPages, p + 1))}
                className="surface-alt inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[var(--game-accent)] disabled:opacity-40"
              >
                <span>Próxima</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
