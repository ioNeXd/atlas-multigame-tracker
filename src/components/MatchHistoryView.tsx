import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BarChart3,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Loader2,
  PieChart as PieChartIcon,
  Plus,
  TrendingUp,
  Users,
  Zap,
} from 'lucide-react';
import {
  buildCatalogItemMap,
  buildMatchMultiSeriesTimeline,
  calculateKda,
  computeMatchComparativeStats,
  detectTurningPoints,
  formatDuration,
  paginateItems,
  partitionMatchParticipants,
  type MatchStatMetricKey,
} from '../lib/analytics';
import type {
  ApiProviderConfig,
  CatalogItem,
  GameAdapter,
  LinkedAccount,
  MatchParticipant,
  MatchRecord,
} from '../lib/types';
import { HeroPortrait, ItemBuildRow } from './GameAssets';

interface MatchHistoryViewProps {
  game: GameAdapter;
  liveMatches?: MatchRecord[];
  overrideMatches?: MatchRecord[];
  catalogItems?: CatalogItem[];
  hideAccountHeader?: boolean;
  activeProvider: ApiProviderConfig;
  linkedAccounts: LinkedAccount[];
  themeMode: 'dark' | 'light';
  ddragonVersion?: string;
  onOpenAccountModal: () => void;
  onInspectHeroByName?: (heroName: string) => void;
  onInspectPlayer?: (participant: MatchParticipant) => void;
  onExpandMatch?: (match: MatchRecord) => Promise<void> | void;
  expandingMatchId?: string | null;
  onVisibleMatchesChange?: (visibleMatches: MatchRecord[]) => void;
  loadingMatchIds?: Record<string, boolean>;
  hasMoreMatches?: boolean;
  loadingMoreMatches?: boolean;
  onLoadMoreMatches?: () => void;
}

const MATCHES_PER_PAGE = 5;

type ChartKind = 'pie' | 'area' | 'bar';
type ComparisonScope = 'individual' | 'team' | 'match';
type SeriesMode = 'all' | 'average';

const SERIES_PALETTE = [
  '#E2A23B',
  '#2DD4BF',
  '#38BDF8',
  '#A78BFA',
  '#FB923C',
  '#34D399',
  '#F472B6',
  '#FACC15',
  '#60A5FA',
  '#F87171',
  '#C084FC',
  '#4ADE80',
];

const RESULT_FILTER_OPTIONS = [
  { id: 'all', label: 'Todas as partidas' },
  { id: 'win', label: 'Vitórias' },
  { id: 'loss', label: 'Derrotas' },
] as const;

const SCOPE_OPTIONS = [
  { id: 'individual', label: 'Individual' },
  { id: 'team', label: 'Meu Time' },
  { id: 'match', label: 'Ambos os Times' },
] as const;

const CHART_KIND_OPTIONS = [
  { id: 'area', label: 'Curva', Icon: TrendingUp },
  { id: 'bar', label: 'Barras', Icon: BarChart3 },
  { id: 'pie', label: 'Pizza', Icon: PieChartIcon },
] as const;

interface MatchTeamTableProps {
  game: GameAdapter;
  teamTitle: string;
  teamKills: number;
  participants: MatchParticipant[];
  maxDamage: number;
  ddragonVersion?: string;
  catalogItemMap: Map<string, CatalogItem>;
  onInspectHeroByName?: (heroName: string) => void;
  onInspectPlayer?: (participant: MatchParticipant) => void;
}

const MatchTeamTable = memo(function MatchTeamTable({
  game,
  teamTitle,
  teamKills,
  participants,
  maxDamage,
  ddragonVersion,
  catalogItemMap,
  onInspectHeroByName,
  onInspectPlayer,
}: MatchTeamTableProps) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold text-slate-900 dark:text-slate-100">{teamTitle}</span>
        <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
          {teamKills} abates totais
        </span>
      </div>
      <div className="overflow-x-auto border rounded-lg border-[var(--theme-border)]">
        <table className="w-full text-left text-xs">
          <thead className="surface-alt text-slate-500 dark:text-slate-400 border-b border-[var(--theme-border)]">
            <tr>
              <th className="px-2.5 py-2 font-medium">Herói / Jogador</th>
              <th className="px-2 py-2 font-medium text-right">KDA</th>
              <th className="px-2 py-2 font-medium text-right">Dano</th>
              <th className="px-2 py-2 font-medium text-right hidden xl:table-cell">
                Recebido / Cura
              </th>
              <th className="px-2 py-2 font-medium text-right hidden sm:table-cell">
                {game.resourceUnit}
              </th>
              <th className="px-2.5 py-2 font-medium whitespace-nowrap">
                Itens ({game.itemSlotCount} slots)
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--theme-border)]">
            {participants.map((p) => {
              const kda = calculateKda(p.kills, p.deaths, p.assists);
              const dmgPct = maxDamage > 0 ? Math.round((p.damageToHeroes / maxDamage) * 100) : 0;
              return (
                <tr
                  key={`${p.team}-${p.playerName}-${p.character}`}
                  className={
                    p.isCurrentUser
                      ? 'bg-[var(--game-surface-tint)]'
                      : 'hover:bg-slate-500/5 transition-colors'
                  }
                >
                  <td className="px-2.5 py-2">
                    <div className="flex items-center gap-2 text-left min-w-0">
                      <button
                        type="button"
                        onClick={() => onInspectHeroByName?.(p.character)}
                        title={`Abrir página do herói ${p.character}`}
                        className="shrink-0 rounded-md hover:opacity-85 transition-opacity focus:outline-none focus:ring-2 focus:ring-[var(--game-accent)]"
                      >
                        <HeroPortrait
                          gameId={game.id}
                          assetKey={p.characterAssetKey}
                          name={p.character}
                          portraitUrl={p.portraitUrl}
                          ddragonVersion={ddragonVersion}
                          size="sm"
                        />
                      </button>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1 min-w-0 flex-wrap">
                          <button
                            type="button"
                            onClick={() => onInspectHeroByName?.(p.character)}
                            title={`Abrir página do herói ${p.character}`}
                            className="font-semibold text-slate-900 dark:text-slate-100 hover:underline hover:text-[var(--game-accent)] transition-colors truncate"
                          >
                            {p.character}
                          </button>
                          <span className="text-slate-400" aria-hidden="true">
                            ·
                          </span>
                          {onInspectPlayer ? (
                            <button
                              type="button"
                              onClick={() => onInspectPlayer(p)}
                              title={`Abrir perfil do jogador ${p.playerName}`}
                              className="font-medium text-slate-600 dark:text-slate-300 hover:underline hover:text-[var(--game-accent)] transition-colors truncate max-w-[155px]"
                            >
                              {p.playerName}
                              {p.isCurrentUser ? ' (Você)' : ''}
                            </button>
                          ) : (
                            <span className="font-normal text-slate-500 dark:text-slate-400 truncate max-w-[155px]">
                              {p.playerName}
                              {p.isCurrentUser ? ' (Você)' : ''}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {p.role} · {p.farmOrDenies}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-2 py-2 text-right font-mono-tabular whitespace-nowrap">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      {p.kills}/{p.deaths}/{p.assists}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {kda.toFixed(2)}
                    </p>
                  </td>
                  <td className="px-2 py-2 text-right">
                    <p className="font-mono-tabular font-medium text-slate-900 dark:text-slate-100">
                      {p.damageToHeroes.toLocaleString('pt-BR')}
                    </p>
                    <div className="mt-1 h-1.5 w-16 ml-auto rounded-full bg-slate-500/20 overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${dmgPct}%`,
                          backgroundColor: p.isCurrentUser
                            ? 'var(--game-accent)'
                            : 'var(--game-secondary)',
                        }}
                      />
                    </div>
                  </td>
                  <td className="px-2 py-2 text-right font-mono-tabular hidden xl:table-cell whitespace-nowrap">
                    <p className="text-slate-800 dark:text-slate-200">
                      {p.damageTaken.toLocaleString('pt-BR')}
                    </p>
                    <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                      +{p.healingDone.toLocaleString('pt-BR')} cura
                    </p>
                  </td>
                  <td className="px-2 py-2 text-right font-mono-tabular text-slate-800 dark:text-slate-200 hidden sm:table-cell whitespace-nowrap">
                    {p.resourceTotal.toLocaleString('pt-BR')}
                  </td>
                  <td className="px-2.5 py-2 whitespace-nowrap">
                    <ItemBuildRow
                      gameId={game.id}
                      items={p.items}
                      trinket={p.trinket}
                      ddragonVersion={ddragonVersion}
                      size="xs"
                      slotCount={game.itemSlotCount}
                      catalogItemMap={catalogItemMap}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
});

interface MatchAnalyticsStudioProps {
  game: GameAdapter;
  match: MatchRecord;
  themeMode: 'dark' | 'light';
}

/**
 * Isolated analytics studio per expanded match so toggling metrics, chart type,
 * scope, or hidden player series ONLY re-renders this section — never the match list or team scoreboards.
 */
const MatchAnalyticsStudio = memo(function MatchAnalyticsStudio({
  game,
  match,
  themeMode,
}: MatchAnalyticsStudioProps) {
  const [selectedMetric, setSelectedMetric] = useState<MatchStatMetricKey>('damageToHeroes');
  const [chartKind, setChartKind] = useState<ChartKind>('area');
  const [scope, setScope] = useState<ComparisonScope>('match');
  const [seriesMode, setSeriesMode] = useState<SeriesMode>('all');
  const [hiddenSeriesKeys, setHiddenSeriesKeys] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    setHiddenSeriesKeys(new Set());
  }, [scope, match.id]);

  const metricOptions = useMemo<Array<{ key: MatchStatMetricKey; label: string }>>(
    () => [
      { key: 'resourceTotal', label: game.resourceUnit },
      { key: 'damageToHeroes', label: 'Dano Causado' },
      { key: 'damageTaken', label: 'Dano Recebido' },
      { key: 'healingDone', label: 'Cura' },
      { key: 'objectiveDamage', label: 'Objetivos' },
    ],
    [game.resourceUnit]
  );

  const activeMetricLabel =
    metricOptions.find((m) => m.key === selectedMetric)?.label ?? 'Dano Causado';
  const chartKindLabel =
    chartKind === 'pie' ? 'Pizza' : chartKind === 'area' ? 'Curva' : 'Barras';
  const scopeLabel =
    scope === 'individual'
      ? 'Individual'
      : scope === 'team'
        ? 'Meu Time'
        : 'Ambos os Times';

  const axisColor = themeMode === 'dark' ? '#94A3B8' : '#475569';
  const gridColor = themeMode === 'dark' ? 'rgba(148,163,184,0.14)' : 'rgba(15,23,42,0.09)';
  const tooltipStyle = useMemo(
    () => ({
      backgroundColor: 'var(--theme-surface)',
      borderColor: 'var(--theme-border)',
      borderRadius: '8px',
      fontSize: '12px',
      color: themeMode === 'dark' ? '#F8FAFC' : '#0F172A',
    }),
    [themeMode]
  );

  const player = useMemo(
    () => match.participants.find((p) => p.isCurrentUser) ?? match.participants[0],
    [match.participants]
  );

  const allies = useMemo(
    () => match.participants.filter((p) => p.team === player?.team),
    [match.participants, player?.team]
  );

  const compStats = useMemo(
    () => computeMatchComparativeStats(match.participants, selectedMetric),
    [match.participants, selectedMetric]
  );

  const multiSeries = useMemo(
    () =>
      chartKind === 'area'
        ? buildMatchMultiSeriesTimeline(match, selectedMetric, scope)
        : null,
    [chartKind, match, selectedMetric, scope]
  );

  const pieData = useMemo(() => {
    if (chartKind !== 'pie') return [];
    if (scope === 'individual') {
      return [
        { name: `${player?.character ?? 'Você'} (Você)`, value: compStats.playerValue, isPlayer: true },
        {
          name: 'Restante do seu Time',
          value: Math.max(0, compStats.teamTotal - compStats.playerValue),
          isPlayer: false,
        },
        { name: 'Time Adversário', value: compStats.enemyTotal, isPlayer: false },
      ];
    }
    const source = scope === 'team' ? allies : match.participants;
    return source.map((p) => ({
      name: p.isCurrentUser ? `${p.character} (Você)` : p.character,
      value: p[selectedMetric],
      isPlayer: Boolean(p.isCurrentUser),
    }));
  }, [chartKind, scope, player?.character, compStats, allies, match.participants, selectedMetric]);

  const barData = useMemo(() => {
    if (chartKind !== 'bar') return [];
    if (scope === 'individual') {
      return [
        { name: 'Você', valor: compStats.playerValue, role: 'player' },
        { name: 'Média Time', valor: compStats.teamAvg, role: 'ally' },
        { name: 'Média Inimiga', valor: compStats.enemyAvg, role: 'enemy' },
      ];
    }
    return (scope === 'team' ? allies : match.participants)
      .slice()
      .sort((a, b) => b[selectedMetric] - a[selectedMetric])
      .map((p) => ({
        name: p.isCurrentUser ? `${p.character}*` : p.character,
        valor: p[selectedMetric],
        role: p.isCurrentUser ? 'player' : p.team === player?.team ? 'ally' : 'enemy',
      }));
  }, [chartKind, scope, compStats, allies, match.participants, selectedMetric, player?.team]);

  const isTimelineChart = chartKind === 'area';
  const seriesCount =
    scope === 'individual'
      ? 1
      : scope === 'team'
        ? allies.length
        : match.participants.length;

  const toggleSeriesKey = useCallback((key: string) => {
    setHiddenSeriesKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const showAllPlayers = scope !== 'individual' && seriesMode === 'all';
  const playerTeam = player?.team ?? 'teamA';
  const visiblePlayerSeries = useMemo(
    () =>
      multiSeries
        ? multiSeries.playerSeries.filter((s) => !hiddenSeriesKeys.has(s.key))
        : [],
    [multiSeries, hiddenSeriesKeys]
  );

  return (
    <section
      aria-label="Estúdio de gráficos comparativos da partida"
      className="surface-alt rounded-xl border p-4 sm:p-5 space-y-5"
    >
      {/* Clean Header Echoing Active Selection */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 pb-3 border-b border-[var(--theme-border)]">
        <div>
          <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
            {activeMetricLabel} · Gráfico de {chartKindLabel} · {scopeLabel}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isTimelineChart && scope !== 'individual'
              ? seriesMode === 'all'
                ? `Exibindo curvas individuais de todos os ${seriesCount} jogadores ao longo da partida`
                : 'Exibindo comparativo de médias entre seu time e o time adversário'
              : `Comparativo detalhado em tempo real (${match.teamAName} vs ${match.teamBName})`}
          </p>
        </div>

        {/* Series Mode Toggle: Todos os Jogadores vs Média dos Times */}
        {isTimelineChart && scope !== 'individual' && (
          <div
            className="inline-flex items-center gap-1 p-1 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] self-start md:self-auto"
            role="group"
            aria-label="Modo de exibição de séries"
          >
            <button
              type="button"
              aria-pressed={seriesMode === 'all'}
              onClick={() => setSeriesMode('all')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                seriesMode === 'all'
                  ? 'bg-[var(--game-accent)] text-[var(--game-accent-fg)] font-semibold'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              <span>Todos os Jogadores ({seriesCount})</span>
            </button>
            <button
              type="button"
              aria-pressed={seriesMode === 'average'}
              onClick={() => setSeriesMode('average')}
              className={`px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                seriesMode === 'average'
                  ? 'bg-[var(--game-accent)] text-[var(--game-accent-fg)] font-semibold'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Média dos Times
            </button>
          </div>
        )}
      </div>

      {/* Structured 3-Group Controls Bar */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Group 1: Metric */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-1">
              Métrica:
            </span>
            {metricOptions.map((m) => (
              <button
                key={m.key}
                type="button"
                aria-pressed={selectedMetric === m.key}
                onClick={() => setSelectedMetric(m.key)}
                className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  selectedMetric === m.key
                    ? 'bg-[var(--game-accent)] text-[var(--game-accent-fg)] font-semibold'
                    : 'bg-[var(--theme-surface)] border border-[var(--theme-border)] text-slate-600 dark:text-slate-300 hover:border-slate-400'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {/* Group 3: Comparison Scope */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Escopo:
            </span>
            <div
              className="inline-flex items-center gap-1 p-1 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)]"
              role="group"
              aria-label="Escopo comparativo"
            >
              {SCOPE_OPTIONS.map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  aria-pressed={scope === sc.id}
                  onClick={() => setScope(sc.id)}
                  className={`px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                    scope === sc.id
                      ? 'bg-[var(--game-accent)] text-[var(--game-accent-fg)] font-semibold'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {sc.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Group 2: Chart Type */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Gráfico:
          </span>
          <div
            className="inline-flex items-center gap-1 p-1 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)]"
            role="group"
            aria-label="Tipo de gráfico"
          >
            {CHART_KIND_OPTIONS.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                aria-pressed={chartKind === id}
                onClick={() => setChartKind(id)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                  chartKind === id
                    ? 'bg-[var(--game-accent-soft)] text-slate-900 dark:text-white font-semibold'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)]">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Você ({activeMetricLabel})
          </p>
          <p className="mt-1 font-mono-tabular text-lg font-bold text-slate-900 dark:text-white">
            {compStats.playerValue.toLocaleString('pt-BR')}
          </p>
          <p className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
            Rank #{compStats.rankInMatch} de {compStats.totalPlayers}
          </p>
        </div>

        <div className="p-3 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)]">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Participação no Time
          </p>
          <p
            className="mt-1 font-mono-tabular text-lg font-bold"
            style={{ color: 'var(--game-accent)' }}
          >
            {compStats.teamSharePct}%
          </p>
          <p className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
            {compStats.matchSharePct}% de ambos os times
          </p>
        </div>

        <div className="p-3 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)]">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Média do Seu Time
          </p>
          <p className="mt-1 font-mono-tabular text-base font-bold text-slate-900 dark:text-slate-100">
            {compStats.teamAvg.toLocaleString('pt-BR')}
          </p>
          <p className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
            Total: {compStats.teamTotal.toLocaleString('pt-BR')}
          </p>
        </div>

        <div className="p-3 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)]">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Média Adversária
          </p>
          <p className="mt-1 font-mono-tabular text-base font-bold text-slate-900 dark:text-slate-100">
            {compStats.enemyAvg.toLocaleString('pt-BR')}
          </p>
          <p className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
            Total: {compStats.enemyTotal.toLocaleString('pt-BR')}
          </p>
        </div>
      </div>

      {/* Full-Width Responsive Chart Canvas */}
      <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] p-4">
        {chartKind === 'pie' ? (
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={pieData}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={52}
                  outerRadius={94}
                  paddingAngle={2}
                >
                  {pieData.map((entry, idx) => (
                    <Cell
                      key={`${entry.name}-${idx}`}
                      fill={
                        entry.isPlayer
                          ? game.theme.accent
                          : SERIES_PALETTE[(idx + 1) % SERIES_PALETTE.length]
                      }
                      stroke="var(--theme-surface)"
                      strokeWidth={1.5}
                    />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(val) => [Number(val).toLocaleString('pt-BR'), activeMetricLabel]}
                />
                <Legend wrapperStyle={{ fontSize: '11px', color: axisColor }} iconSize={8} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        ) : chartKind === 'bar' ? (
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={barData} margin={{ top: 8, right: 12, left: -8, bottom: 12 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fill: axisColor, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  interval={0}
                  angle={barData.length > 6 ? -24 : 0}
                  textAnchor={barData.length > 6 ? 'end' : 'middle'}
                  height={barData.length > 6 ? 48 : 26}
                />
                <YAxis
                  tick={{ fill: axisColor, fontSize: 11 }}
                  tickFormatter={(v) => (v >= 1000 ? `${(v / 1000).toFixed(0)}k` : `${v}`)}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(val) => [Number(val).toLocaleString('pt-BR'), activeMetricLabel]}
                />
                <Bar dataKey="valor" name={activeMetricLabel} radius={[4, 4, 0, 0]}>
                  {barData.map((entry, idx) => (
                    <Cell
                      key={`${entry.name}-${idx}`}
                      fill={
                        entry.role === 'player'
                          ? game.theme.accent
                          : entry.role === 'ally'
                            ? game.theme.secondary
                            : '#64748B'
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={multiSeries?.rows ?? []}
                  margin={{ top: 8, right: 14, left: -8, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                  <XAxis
                    dataKey="minute"
                    tick={{ fill: axisColor, fontSize: 11 }}
                    tickFormatter={(m) => `${m}m`}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: axisColor, fontSize: 11 }}
                    tickFormatter={(v) => (v >= 1000 ? `${(v / 1000).toFixed(0)}k` : `${v}`)}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    labelFormatter={(m) => `Minuto ${m}`}
                    formatter={(val, name) => [Number(val).toLocaleString('pt-BR'), String(name)]}
                  />
                  {!showAllPlayers && <Legend wrapperStyle={{ fontSize: '11px' }} />}

                  {showAllPlayers ? (
                    visiblePlayerSeries.map((s, idx) => {
                      const color = s.isCurrentUser
                        ? game.theme.accent
                        : SERIES_PALETTE[(idx + 1) % SERIES_PALETTE.length];
                      const isEnemy = s.team !== playerTeam;
                      return (
                        <Area
                          key={s.key}
                          type="monotone"
                          dataKey={s.key}
                          name={s.label}
                          stroke={color}
                          fill={s.isCurrentUser ? 'var(--game-accent-soft)' : color}
                          fillOpacity={s.isCurrentUser ? 0.24 : 0.06}
                          strokeWidth={s.isCurrentUser ? 2.8 : 1.7}
                          strokeDasharray={isEnemy ? '5 3' : undefined}
                          dot={s.isCurrentUser ? { r: 2.5 } : false}
                        />
                      );
                    })
                  ) : (
                    <>
                      <Area
                        type="monotone"
                        dataKey="voce"
                        name={`${player?.character ?? 'Você'} (Você)`}
                        stroke={game.theme.accent}
                        fill="var(--game-accent-soft)"
                        strokeWidth={2.5}
                        dot={{ r: 2.5 }}
                      />
                      {scope !== 'individual' && (
                        <Area
                          type="monotone"
                          dataKey="mediaTime"
                          name="Média do Seu Time"
                          stroke={game.theme.secondary}
                          fill="transparent"
                          strokeWidth={2}
                        />
                      )}
                      {scope === 'match' && (
                        <Area
                          type="monotone"
                          dataKey="mediaInimiga"
                          name="Média Adversária"
                          stroke="#F43F5E"
                          fill="transparent"
                          strokeWidth={1.8}
                          strokeDasharray="4 3"
                        />
                      )}
                    </>
                  )}
                </AreaChart>
              </ResponsiveContainer>
            </div>

            {showAllPlayers && multiSeries && (
              <div className="pt-2 border-t border-[var(--theme-border)] space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <span>
                    Linha sólida = Seu Time · Linha tracejada = Adversários · Clique para ocultar/exibir curvas:
                  </span>
                  {hiddenSeriesKeys.size > 0 && (
                    <button
                      type="button"
                      onClick={() => setHiddenSeriesKeys(new Set())}
                      className="font-semibold hover:underline shrink-0"
                      style={{ color: 'var(--game-accent)' }}
                    >
                      Mostrar todos ({multiSeries.playerSeries.length})
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {multiSeries.playerSeries.map((s, idx) => {
                    const isHidden = hiddenSeriesKeys.has(s.key);
                    const color = s.isCurrentUser
                      ? game.theme.accent
                      : SERIES_PALETTE[(idx + 1) % SERIES_PALETTE.length];
                    const isEnemy = s.team !== playerTeam;
                    return (
                      <button
                        key={s.key}
                        type="button"
                        aria-pressed={!isHidden}
                        onClick={() => toggleSeriesKey(s.key)}
                        className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] font-medium transition-opacity ${
                          isHidden
                            ? 'opacity-35 border-[var(--theme-border)] bg-transparent'
                            : 'border-[var(--theme-border)] bg-[var(--theme-surface)] text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        <span
                          className="h-2 w-3 rounded-xs shrink-0"
                          style={{
                            backgroundColor: isEnemy ? 'transparent' : color,
                            borderBottom: isEnemy ? `2px dashed ${color}` : undefined,
                          }}
                          aria-hidden="true"
                        />
                        <span className="truncate max-w-[120px]">{s.label}</span>
                        <span className="font-mono-tabular text-[10px] text-slate-500 dark:text-slate-400">
                          {s.finalValue >= 1000
                            ? `${(s.finalValue / 1000).toFixed(1)}k`
                            : s.finalValue}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
});

interface MatchExpandedContentProps {
  game: GameAdapter;
  match: MatchRecord;
  themeMode: 'dark' | 'light';
  ddragonVersion?: string;
  catalogItemMap: Map<string, CatalogItem>;
  isHydrating: boolean;
  onInspectHeroByName?: (heroName: string) => void;
  onInspectPlayer?: (participant: MatchParticipant) => void;
}

/**
 * Only mounted when a match row is expanded — avoids running turning-point detection,
 * participant partitioning, and comparative analytics for collapsed cards.
 */
const MatchExpandedContent = memo(function MatchExpandedContent({
  game,
  match,
  themeMode,
  ddragonVersion,
  catalogItemMap,
  isHydrating,
  onInspectHeroByName,
  onInspectPlayer,
}: MatchExpandedContentProps) {
  const { teamA, teamB, maxDamage } = useMemo(
    () => partitionMatchParticipants(match.participants),
    [match.participants]
  );

  const turningPoints = useMemo(
    () => detectTurningPoints(match.timeline, game.resourceUnit),
    [match.timeline, game.resourceUnit]
  );

  return (
    <div className="animate-expand-in px-5 pb-6 pt-5 border-t border-[var(--theme-border)] space-y-6">
      {isHydrating && (
        <div className="surface-alt rounded-lg border px-4 py-3 flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">
          <Loader2
            className="h-4 w-4 animate-spin shrink-0"
            style={{ color: 'var(--game-accent)' }}
          />
          <span>
            Carregando placar completo {game.teamSize}v{game.teamSize}, itens comprados e nomes Steam da partida...
          </span>
        </div>
      )}

      {turningPoints.length > 0 && (
        <div className="surface-alt rounded-lg border p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
            <Zap
              className="h-3.5 w-3.5 shrink-0"
              style={{ color: 'var(--game-accent)' }}
            />
            <span>Analisador de Pontos de Virada Pós-Partida</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            {turningPoints.map((tp) => (
              <div
                key={tp.minute}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-md border border-[var(--theme-border)] bg-[var(--theme-surface)]"
              >
                <span className="text-slate-700 dark:text-slate-300 truncate">
                  {tp.headline}
                </span>
                <span
                  className={`font-mono-tabular font-semibold shrink-0 ${
                    tp.direction === 'surge'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {tp.minute}m
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <MatchAnalyticsStudio game={game} match={match} themeMode={themeMode} />

      <div className="space-y-5">
        {teamA.length > 0 && (
          <MatchTeamTable
            game={game}
            teamTitle={match.teamAName}
            teamKills={match.teamAKills}
            participants={teamA}
            maxDamage={maxDamage}
            ddragonVersion={ddragonVersion}
            catalogItemMap={catalogItemMap}
            onInspectHeroByName={onInspectHeroByName}
            onInspectPlayer={onInspectPlayer}
          />
        )}
        {teamB.length > 0 && (
          <MatchTeamTable
            game={game}
            teamTitle={match.teamBName}
            teamKills={match.teamBKills}
            participants={teamB}
            maxDamage={maxDamage}
            ddragonVersion={ddragonVersion}
            catalogItemMap={catalogItemMap}
            onInspectHeroByName={onInspectHeroByName}
            onInspectPlayer={onInspectPlayer}
          />
        )}
      </div>
    </div>
  );
});

interface MatchCardRowProps {
  game: GameAdapter;
  match: MatchRecord;
  isExpanded: boolean;
  isExpanding: boolean;
  isLoadingDetails: boolean;
  themeMode: 'dark' | 'light';
  ddragonVersion?: string;
  catalogItemMap: Map<string, CatalogItem>;
  onToggleExpand: (match: MatchRecord) => void;
  onInspectHeroByName?: (heroName: string) => void;
  onInspectPlayer?: (participant: MatchParticipant) => void;
}

/**
 * Memoized single match row receiving only scalar boolean status flags for its own ID.
 * Expanding card A or hydrating card B will NOT re-render cards C, D, or E.
 */
const MatchCardRow = memo(function MatchCardRow({
  game,
  match,
  isExpanded,
  isExpanding,
  isLoadingDetails,
  themeMode,
  ddragonVersion,
  catalogItemMap,
  onToggleExpand,
  onInspectHeroByName,
  onInspectPlayer,
}: MatchCardRowProps) {
  const kda = calculateKda(match.kills, match.deaths, match.assists);
  const playerParticipant = useMemo(
    () => match.participants.find((p) => p.isCurrentUser) ?? match.participants[0],
    [match.participants]
  );

  return (
    <article
      className={`surface-card rounded-xl border overflow-hidden transition-colors ${
        !isExpanded ? 'cv-card' : ''
      } ${match.result === 'win' ? 'border-emerald-500/25' : 'border-rose-500/25'}`}
    >
      <div
        role="button"
        tabIndex={0}
        onClick={() => onToggleExpand(match)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onToggleExpand(match);
          }
        }}
        aria-expanded={isExpanded}
        className={`w-full px-4 sm:px-5 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-left transition-colors cursor-pointer ${
          match.result === 'win'
            ? 'bg-emerald-500/[0.04] hover:bg-emerald-500/[0.08]'
            : 'bg-rose-500/[0.04] hover:bg-rose-500/[0.08]'
        }`}
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="min-w-14 shrink-0">
            <p
              className={`text-xs font-bold uppercase tracking-wide ${
                match.result === 'win'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {match.result === 'win' ? 'Vitória' : 'Derrota'}
            </p>
            <p className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400 mt-0.5">
              {formatDuration(match.durationSeconds)}
            </p>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onInspectHeroByName?.(match.playerCharacter);
            }}
            title={`Abrir página do herói ${match.playerCharacter}`}
            className="shrink-0 rounded-md hover:opacity-85 transition-opacity focus:outline-none focus:ring-2 focus:ring-[var(--game-accent)]"
          >
            <HeroPortrait
              gameId={game.id}
              assetKey={match.playerAssetKey}
              name={match.playerCharacter}
              portraitUrl={match.playerPortraitUrl || playerParticipant?.portraitUrl}
              ddragonVersion={ddragonVersion}
              size="md"
            />
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onInspectHeroByName?.(match.playerCharacter);
                }}
                title={`Abrir página do herói ${match.playerCharacter}`}
                className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 hover:underline hover:text-[var(--game-accent)] transition-colors truncate"
              >
                {match.playerCharacter}
              </button>
              <span className="font-normal text-xs text-slate-500 dark:text-slate-400">
                · {match.playerRole}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {match.queueName}
              {match.isLiveApiMatch ? ' · API ao vivo' : ''} · {match.playedAtLabel}
            </p>
          </div>
        </div>

        {/* Player's Official Finished Items directly in Match Row WITH Hover Tooltips */}
        {playerParticipant && (
          <div className="shrink-0">
            {isLoadingDetails && !match.detailsLoaded && playerParticipant.items.length === 0 ? (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[var(--theme-border)] surface-alt text-[11px] text-slate-500 dark:text-slate-400">
                <Loader2
                  className="h-3.5 w-3.5 animate-spin shrink-0"
                  style={{ color: 'var(--game-accent)' }}
                />
                <span>Carregando itens e jogadores...</span>
              </div>
            ) : (
              <ItemBuildRow
                gameId={game.id}
                items={playerParticipant.items}
                trinket={playerParticipant.trinket}
                ddragonVersion={ddragonVersion}
                size={game.itemSlotCount === 10 ? 'xs' : 'sm'}
                slotCount={game.itemSlotCount}
                catalogItemMap={catalogItemMap}
              />
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-5 shrink-0">
          <div>
            <p className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-slate-100">
              {match.kills} / {match.deaths} / {match.assists}
            </p>
            <p className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
              KDA {kda.toFixed(2)}
            </p>
          </div>
          <div>
            <p className="font-mono-tabular text-sm font-semibold text-slate-900 dark:text-slate-100">
              {match.resourcePerMin.toLocaleString('pt-BR')}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {game.resourceShort}
            </p>
          </div>
          <div>
            <p className="font-mono-tabular text-sm font-semibold text-slate-900 dark:text-slate-100">
              {match.damagePerMin > 0
                ? match.damagePerMin.toLocaleString('pt-BR')
                : isLoadingDetails
                  ? '…'
                  : '—'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">Dano/min</p>
          </div>
          <span className="text-slate-400 transition-transform duration-150">
            {isExpanded ? (
              <ChevronUp className="h-5 w-5" />
            ) : (
              <ChevronDown className="h-5 w-5" />
            )}
          </span>
        </div>
      </div>

      {isExpanded && (
        <MatchExpandedContent
          game={game}
          match={match}
          themeMode={themeMode}
          ddragonVersion={ddragonVersion}
          catalogItemMap={catalogItemMap}
          isHydrating={isExpanding || (isLoadingDetails && !match.detailsLoaded)}
          onInspectHeroByName={onInspectHeroByName}
          onInspectPlayer={onInspectPlayer}
        />
      )}
    </article>
  );
});

export const MatchHistoryView = memo(function MatchHistoryView({
  game,
  liveMatches,
  overrideMatches,
  catalogItems,
  hideAccountHeader = false,
  activeProvider,
  linkedAccounts,
  themeMode,
  ddragonVersion,
  onOpenAccountModal,
  onInspectHeroByName,
  onInspectPlayer,
  onExpandMatch,
  expandingMatchId,
  onVisibleMatchesChange,
  loadingMatchIds,
  hasMoreMatches = false,
  loadingMoreMatches = false,
  onLoadMoreMatches,
}: MatchHistoryViewProps) {
  const catalogItemMap = useMemo(() => buildCatalogItemMap(catalogItems), [catalogItems]);

  const allMatches = useMemo(() => {
    if (overrideMatches !== undefined) {
      return overrideMatches;
    }
    const merged: MatchRecord[] = [];
    const seen = new Set<string>();
    for (const m of liveMatches ?? []) {
      if (!seen.has(m.id)) {
        seen.add(m.id);
        merged.push(m);
      }
    }
    return merged;
  }, [overrideMatches, liveMatches]);

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [resultFilter, setResultFilter] = useState<'all' | 'win' | 'loss'>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(
    linkedAccounts[0]?.id ?? null
  );

  // Refs keep handleToggleExpand completely stable so toggling 1 card never invalidates the other 4 rows.
  const expandedIdRef = useRef<string | null>(expandedId);
  expandedIdRef.current = expandedId;
  const onExpandMatchRef = useRef(onExpandMatch);
  onExpandMatchRef.current = onExpandMatch;

  useEffect(() => {
    setCurrentPage(1);
    setExpandedId(null);
  }, [game.id, allMatches[0]?.id]);

  useEffect(() => {
    setCurrentPage(1);
    setExpandedId(null);
  }, [resultFilter]);

  const filteredMatches = useMemo(
    () =>
      allMatches.filter((m) => {
        if (resultFilter === 'all') return true;
        return m.result === resultFilter;
      }),
    [allMatches, resultFilter]
  );

  const pagination = useMemo(
    () => paginateItems(filteredMatches, currentPage, MATCHES_PER_PAGE),
    [filteredMatches, currentPage]
  );

  // Notify parent whenever the visible page changes so Page 2+ matches auto-hydrate items & opponents
  useEffect(() => {
    if (onVisibleMatchesChange && pagination.items.length > 0) {
      onVisibleMatchesChange(pagination.items);
    }
  }, [onVisibleMatchesChange, pagination.items]);

  const handleToggleExpand = useCallback((match: MatchRecord) => {
    const willOpen = expandedIdRef.current !== match.id;
    setExpandedId(willOpen ? match.id : null);
    if (willOpen) {
      void onExpandMatchRef.current?.(match);
    }
  }, []);

  const handlePageChange = useCallback((nextPage: number) => {
    setCurrentPage(nextPage);
    setExpandedId(null);
  }, []);

  const primaryAccount = useMemo(
    () => linkedAccounts.find((a) => a.id === selectedAccountId) ?? linkedAccounts[0],
    [linkedAccounts, selectedAccountId]
  );

  const pageNumbers = useMemo(
    () => Array.from({ length: pagination.totalPages }, (_, i) => i + 1),
    [pagination.totalPages]
  );

  return (
    <div className="space-y-6">
      {/* Linked Account Summary Strip (hidden when embedded under PlayerProfileView) */}
      {!hideAccountHeader && (
        <div className="surface-card rounded-xl border p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          {primaryAccount ? (
            <>
              <div className="space-y-1">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Conta vinculada · {primaryAccount.platform} · {primaryAccount.region}
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                    {primaryAccount.displayName || primaryAccount.identifier}
                  </h2>
                  {linkedAccounts.length > 1 && (
                    <label className="inline-flex items-center gap-1.5 text-xs">
                      <span className="sr-only">Trocar conta vinculada</span>
                      <select
                        aria-label="Trocar conta vinculada"
                        value={primaryAccount.id}
                        onChange={(e) => setSelectedAccountId(e.target.value)}
                        className="surface-alt h-8 px-2 rounded-md border text-xs text-slate-800 dark:text-slate-200"
                      >
                        {linkedAccounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.displayName || a.identifier}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {primaryAccount.rankLabel} · {primaryAccount.lpOrRating} · Fonte:{' '}
                  {activeProvider.shortName}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-6">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Winrate</p>
                  <p className="font-mono-tabular text-lg font-bold text-emerald-600 dark:text-emerald-400">
                    {primaryAccount.winRate.toFixed(1)}%
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">KDA Médio</p>
                  <p className="font-mono-tabular text-lg font-bold text-slate-900 dark:text-slate-100">
                    {primaryAccount.avgKda.toFixed(2)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Partidas (30d)</p>
                  <p className="font-mono-tabular text-lg font-bold text-slate-900 dark:text-slate-100">
                    {primaryAccount.recentMatchesCount}
                  </p>
                </div>
              </div>
            </>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 w-full">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Nenhuma conta de {game.name} vinculada ainda
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Vincule seu {game.platformHint} no cookie do navegador para rastrear partidas.
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenAccountModal}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold whitespace-nowrap"
                style={{
                  backgroundColor: 'var(--game-accent)',
                  color: 'var(--game-accent-fg)',
                }}
              >
                <Plus className="h-4 w-4" />
                <span>Vincular {game.platformHint}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="surface-alt flex items-center gap-1 p-1 rounded-lg border">
          {RESULT_FILTER_OPTIONS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setResultFilter(f.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                resultFilter === f.id
                  ? 'bg-[var(--game-accent)] text-[var(--game-accent-fg)] font-semibold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Expanda qualquer partida para gráficos interativos (Todos os Jogadores ou Média) e placar{' '}
          {game.teamSize}v{game.teamSize} ({game.itemSlotCount} itens)
        </p>
      </div>

      {/* Match List */}
      {filteredMatches.length === 0 ? (
        <div className="surface-card rounded-xl border p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          Nenhuma partida registrada para este filtro.
        </div>
      ) : (
        <div className="space-y-4">
          {pagination.items.map((match) => (
            <MatchCardRow
              key={match.id}
              game={game}
              match={match}
              isExpanded={expandedId === match.id}
              isExpanding={expandingMatchId === match.id}
              isLoadingDetails={Boolean(loadingMatchIds?.[match.id])}
              themeMode={themeMode}
              ddragonVersion={ddragonVersion}
              catalogItemMap={catalogItemMap}
              onToggleExpand={handleToggleExpand}
              onInspectHeroByName={onInspectHeroByName}
              onInspectPlayer={onInspectPlayer}
            />
          ))}

          {/* 5-per-page Match History Pagination Controls + Real-Time Cursor Load More */}
          {(pagination.totalItems > MATCHES_PER_PAGE || hasMoreMatches) && (
            <nav
              aria-label="Paginação do histórico de partidas"
              className="surface-card rounded-xl border px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <p className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                Mostrando{' '}
                <strong className="text-slate-900 dark:text-slate-100">
                  {pagination.startIndex + 1}–{pagination.endIndex}
                </strong>{' '}
                de{' '}
                <strong className="text-slate-900 dark:text-slate-100">
                  {pagination.totalItems}
                </strong>{' '}
                partidas · Página {pagination.page} de {pagination.totalPages}
              </p>

              <div className="flex flex-wrap items-center gap-1.5">
                {pagination.totalPages > 1 && (
                  <>
                    <button
                      type="button"
                      disabled={pagination.page <= 1}
                      onClick={() => handlePageChange(pagination.page - 1)}
                      className="surface-alt inline-flex items-center gap-1 h-8 px-2.5 rounded-md border text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[var(--game-accent)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      <span>Anterior</span>
                    </button>

                    {pageNumbers.map((pageNum) => (
                      <button
                        key={pageNum}
                        type="button"
                        aria-current={pageNum === pagination.page ? 'page' : undefined}
                        onClick={() => handlePageChange(pageNum)}
                        className={`h-8 min-w-8 px-2 rounded-md text-xs font-mono-tabular font-semibold transition-colors ${
                          pageNum === pagination.page
                            ? 'bg-[var(--game-accent)] text-[var(--game-accent-fg)]'
                            : 'surface-alt border text-slate-600 dark:text-slate-300 hover:border-[var(--game-accent)]'
                        }`}
                      >
                        {pageNum}
                      </button>
                    ))}

                    <button
                      type="button"
                      disabled={pagination.page >= pagination.totalPages}
                      onClick={() => handlePageChange(pagination.page + 1)}
                      className="surface-alt inline-flex items-center gap-1 h-8 px-2.5 rounded-md border text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[var(--game-accent)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    >
                      <span>Próxima</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}

                {hasMoreMatches && onLoadMoreMatches && (
                  <button
                    type="button"
                    disabled={loadingMoreMatches}
                    onClick={() => onLoadMoreMatches()}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-semibold bg-[var(--game-accent)] text-[var(--game-accent-fg)] hover:opacity-90 disabled:opacity-60 disabled:cursor-not-allowed transition-opacity ml-1"
                  >
                    {loadingMoreMatches ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Carregando...</span>
                      </>
                    ) : (
                      <>
                        <Plus className="h-3.5 w-3.5" />
                        <span>Carregar +15 partidas antigas</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </nav>
          )}
        </div>
      )}
    </div>
  );
});
