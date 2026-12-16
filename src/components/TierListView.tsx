import { memo, useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Search,
} from 'lucide-react';
import { applyPerspectiveToTierEntry, inferLolChampionLanes, TIER_ORDER } from '../lib/analytics';
import type {
  ApiProviderConfig,
  GameAdapter,
  LiveGameCatalog,
  TierEntry,
  TierRank,
} from '../lib/types';
import { HeroPortrait } from './GameAssets';

interface TierListViewProps {
  game: GameAdapter;
  liveCatalog: LiveGameCatalog | null;
  activeProvider: ApiProviderConfig;
  isSyncing?: boolean;
  ddragonVersion?: string;
  onSelectHero: (hero: TierEntry) => void;
}

type SortKey = 'tier' | 'winRate' | 'pickRate' | 'kda' | 'avgDamage' | 'avgResourcePerMin' | 'matchesSampled';

const ALL_TIERS: Array<'Todos' | TierRank> = ['Todos', 'S+', 'S', 'A', 'B', 'C', 'D', 'F'];
const LOL_LANES = ['Todas', 'Topo', 'Selva', 'Meio', 'Atirador', 'Suporte'] as const;
const PAGE_SIZE = 50;

export function getTierColorClasses(tier: TierRank): string {
  switch (tier) {
    case 'S+':
      return 'text-amber-500 dark:text-amber-300 border-amber-500/40 bg-amber-500/10';
    case 'S':
      return 'text-sky-600 dark:text-sky-300 border-sky-500/40 bg-sky-500/10';
    case 'A':
      return 'text-emerald-600 dark:text-emerald-400 border-emerald-500/40 bg-emerald-500/10';
    case 'B':
      return 'text-indigo-600 dark:text-indigo-300 border-indigo-500/40 bg-indigo-500/10';
    case 'C':
      return 'text-slate-600 dark:text-slate-300 border-slate-500/35 bg-slate-500/10';
    case 'D':
      return 'text-orange-600 dark:text-orange-400 border-orange-500/40 bg-orange-500/10';
    case 'F':
      return 'text-rose-600 dark:text-rose-400 border-rose-500/40 bg-rose-500/10';
  }
}

export const TierListView = memo(function TierListView({
  game,
  liveCatalog,
  activeProvider,
  isSyncing = false,
  ddragonVersion,
  onSelectHero,
}: TierListViewProps) {
  const [selectedFunction, setSelectedFunction] = useState<string>('Todas');
  const [selectedLane, setSelectedLane] = useState<string>('Todas');
  const [selectedTier, setSelectedTier] = useState<'Todos' | TierRank>('Todos');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('tier');
  const [sortAsc, setSortAsc] = useState(false);
  const [page, setPage] = useState(1);
  const [showAll, setShowAll] = useState(false);
  const [formulaTooltipOpen, setFormulaTooltipOpen] = useState(false);

  const sourceHeroes = liveCatalog?.heroes ?? [];

  const availableFunctions = useMemo(() => {
    if (liveCatalog?.functions && liveCatalog.functions.length > 0) {
      return Array.from(new Set(['Todas', ...liveCatalog.functions]));
    }
    return Array.from(new Set(['Todas', ...game.roles]));
  }, [liveCatalog?.functions, game.roles]);

  useEffect(() => {
    setSelectedFunction('Todas');
    setSelectedLane('Todas');
    setSelectedTier('Todos');
    setSearch('');
    setPage(1);
  }, [game.id]);

  const deferredSearch = useDeferredValue(search);

  useEffect(() => {
    setPage(1);
  }, [selectedFunction, selectedLane, selectedTier, deferredSearch, sortBy, sortAsc]);

  const rows = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    const mapped = sourceHeroes.map((entry) =>
      applyPerspectiveToTierEntry(entry, activeProvider)
    );

    const filtered = mapped.filter((entry) => {
      if (selectedFunction !== 'Todas') {
        const funcs = entry.functions?.length ? entry.functions : [entry.role];
        if (!funcs.includes(selectedFunction) && entry.role !== selectedFunction) {
          return false;
        }
      }
      if (game.id === 'lol' && selectedLane !== 'Todas') {
        const entryLanes =
          entry.lanes && entry.lanes.length > 0
            ? entry.lanes
            : inferLolChampionLanes(entry.assetKey || entry.name, entry.functions || [entry.role]);
        if (!entryLanes.includes(selectedLane)) {
          return false;
        }
      }
      if (selectedTier !== 'Todos' && entry.tier !== selectedTier) {
        return false;
      }
      if (q) {
        const fnText = (entry.functions ?? [entry.role]).join(' ').toLowerCase();
        const laneText = (entry.lanes ?? []).join(' ').toLowerCase();
        if (
          !entry.name.toLowerCase().includes(q) &&
          !entry.subtitle.toLowerCase().includes(q) &&
          !fnText.includes(q) &&
          !laneText.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });

    return filtered.sort((a, b) => {
      let diff = 0;
      if (sortBy === 'tier') {
        diff = TIER_ORDER[a.tier] - TIER_ORDER[b.tier];
        if (diff === 0) diff = (a.tierScore ?? a.winRate) - (b.tierScore ?? b.winRate);
      } else {
        diff = a[sortBy] - b[sortBy];
      }
      return sortAsc ? diff : -diff;
    });
  }, [sourceHeroes, activeProvider, selectedFunction, selectedLane, selectedTier, deferredSearch, sortBy, sortAsc, game.id]);

  const effectivePageSize = showAll ? Math.max(1, rows.length) : PAGE_SIZE;
  const totalPages = Math.max(1, Math.ceil(rows.length / effectivePageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedRows = useMemo(
    () => (showAll ? rows : rows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)),
    [showAll, rows, safePage]
  );

  const toggleSort = useCallback((key: SortKey) => {
    setSortBy((prevKey) => {
      if (prevKey === key) {
        setSortAsc((prevAsc) => !prevAsc);
        return prevKey;
      }
      setSortAsc(false);
      return key;
    });
  }, []);

  const tierDistribution = useMemo(() => {
    const counts: Record<TierRank, number> = {
      'S+': 0,
      S: 0,
      A: 0,
      B: 0,
      C: 0,
      D: 0,
      F: 0,
    };
    for (const h of sourceHeroes) {
      counts[h.tier] = (counts[h.tier] ?? 0) + 1;
    }
    return counts;
  }, [sourceHeroes]);

  return (
    <div className="space-y-5">
      {/* Filters Toolbar (Função, Rota, Tier + Hoverable Formula Exclamation Tooltip) */}
      <div className="surface-card rounded-xl border p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Official API Function Filter */}
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrar por função oficial">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 mr-1">
              Função:
            </span>
            {availableFunctions.map((fn) => (
              <button
                key={fn}
                type="button"
                onClick={() => setSelectedFunction(fn)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  selectedFunction === fn
                    ? 'bg-[var(--game-accent)] text-[var(--game-accent-fg)] font-semibold'
                    : 'surface-alt border text-slate-600 dark:text-slate-300 hover:border-slate-400'
                }`}
              >
                {fn}
              </button>
            ))}
          </div>

          <div className="relative w-full lg:w-72 shrink-0">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Buscar ${game.id === 'lol' ? 'campeão' : 'herói'} ou função...`}
              aria-label="Buscar personagem na Tier List"
              className="surface-alt w-full h-9 pl-9 pr-3 rounded-lg border text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
            />
          </div>
        </div>

        {/* LoL Rota (Lane) Filter alongside Função */}
        {game.id === 'lol' && (
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[var(--theme-border)]" role="group" aria-label="Filtrar por rota">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 mr-1">
              Rota:
            </span>
            {LOL_LANES.map((lane) => (
              <button
                key={lane}
                type="button"
                onClick={() => setSelectedLane(lane)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  selectedLane === lane
                    ? 'bg-[var(--game-accent)] text-[var(--game-accent-fg)] font-semibold'
                    : 'surface-alt border text-slate-600 dark:text-slate-300 hover:border-slate-400'
                }`}
              >
                {lane}
              </button>
            ))}
          </div>
        )}

        {/* Tier Rank Quick Filter + Hidden Formula Hover Tooltip (!) */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--theme-border)]">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrar por Tier">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 mr-0.5">
              Tier:
            </span>
            {ALL_TIERS.map((tier) => {
              const isAll = tier === 'Todos';
              const isSelected = selectedTier === tier;
              const count = isAll ? sourceHeroes.length : tierDistribution[tier];
              return (
                <button
                  key={tier}
                  type="button"
                  onClick={() =>
                    setSelectedTier((prev) => (!isAll && prev === tier ? 'Todos' : tier))
                  }
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs font-semibold transition-all font-mono-tabular ${
                    isSelected
                      ? 'bg-[var(--game-accent)] text-[var(--game-accent-fg)] border-transparent shadow-xs'
                      : isAll
                        ? 'surface-alt border text-slate-600 dark:text-slate-300 hover:border-slate-400'
                        : `${getTierColorClasses(tier)} ${
                            selectedTier !== 'Todos' ? 'opacity-50 hover:opacity-100' : 'opacity-100'
                          }`
                  }`}
                  title={
                    isAll
                      ? `Mostrar todos (${sourceHeroes.length})`
                      : `Filtrar Tier ${tier} (${count} ${game.id === 'lol' ? 'campeões' : 'heróis'})`
                  }
                >
                  <span>{tier}</span>
                  {!isAll && (
                    <span className="text-[10px] opacity-80">{count}</span>
                  )}
                </button>
              );
            })}

            {/* Exclamation Tooltip Trigger explaining Tier List calculation on hover/focus */}
            <div
              className="relative inline-flex items-center ml-1"
              onMouseEnter={() => setFormulaTooltipOpen(true)}
              onMouseLeave={() => setFormulaTooltipOpen(false)}
            >
              <button
                type="button"
                onClick={() => setFormulaTooltipOpen((v) => !v)}
                onFocus={() => setFormulaTooltipOpen(true)}
                onBlur={() => setFormulaTooltipOpen(false)}
                aria-label="Como a Tier List é calculada"
                aria-expanded={formulaTooltipOpen}
                className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-[var(--theme-border)] surface-alt text-slate-500 hover:text-[var(--game-accent)] hover:border-[var(--game-accent)] transition-colors"
              >
                <AlertCircle className="h-3.5 w-3.5" />
              </button>

              {formulaTooltipOpen && (
                <div
                  role="tooltip"
                  className="absolute left-0 sm:left-1/2 sm:-translate-x-1/2 bottom-full mb-2.5 z-40 w-72 sm:w-80 rounded-xl border border-slate-700/90 bg-slate-950/96 p-3.5 text-left shadow-2xl text-xs text-slate-300 leading-relaxed pointer-events-none"
                >
                  <p className="font-semibold text-white mb-1">
                    Cálculo da Tier List ({sourceHeroes.length}{' '}
                    {game.id === 'lol' ? 'campeões' : 'heróis'} · S+ até F)
                  </p>
                  <p>
                    Calculado via Winrate com suavização Bayesiana (52%), Pickrate (26%) e
                    eficiência KDA (22%) padronizados por Z-Score.
                  </p>
                  <p className="mt-1.5 text-[11px] text-slate-400">
                    Funções oficiais carregadas direto da API (
                    {game.id === 'lol'
                      ? 'tags do Riot Data Dragon'
                      : 'hero_type e tags da Deadlock API'}
                    ).
                  </p>
                </div>
              )}
            </div>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400">
            Clique em qualquer {game.id === 'lol' ? 'campeão' : 'herói'} para abrir{' '}
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              Builds &amp; Path, Habilidades, Atributos e Lore
            </span>
          </p>
        </div>
      </div>

      {/* Paginated Full Roster Table */}
      <div className="surface-card rounded-xl border overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="surface-alt border-b border-[var(--theme-border)] text-xs text-slate-500 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium w-10">#</th>
                <th className="px-3 py-3 font-medium">
                  {game.id === 'lol' ? 'Campeão' : 'Herói'}
                </th>
                <th className="px-3 py-3 font-medium">Função Oficial (API)</th>
                <th className="px-3 py-3 font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort('tier')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                  >
                    <span>Tier</span>
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 font-medium text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('winRate')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                  >
                    <span>Winrate</span>
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 font-medium text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('pickRate')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                  >
                    <span>Pick %</span>
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 font-medium text-right hidden md:table-cell">
                  <button
                    type="button"
                    onClick={() => toggleSort('kda')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                  >
                    <span>KDA</span>
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 font-medium text-right hidden xl:table-cell">
                  <button
                    type="button"
                    onClick={() => toggleSort('avgDamage')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                  >
                    <span>Dano Médio</span>
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 font-medium text-right hidden lg:table-cell">
                  <button
                    type="button"
                    onClick={() => toggleSort('matchesSampled')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                  >
                    <span>Partidas</span>
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-4 py-3 font-medium text-right">Página</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--theme-border)]">
              {paginatedRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={10}
                    className="px-5 py-10 text-center text-sm text-slate-500 dark:text-slate-400"
                  >
                    {isSyncing && sourceHeroes.length === 0
                      ? `Sincronizando Tier List ao vivo (${activeProvider.shortName})...`
                      : sourceHeroes.length === 0
                        ? `Nenhum dado da Tier List retornado pela API (${activeProvider.shortName}). Clique em "Sincronizar" acima para tentar novamente.`
                        : 'Nenhum personagem encontrado com os filtros atuais.'}
                  </td>
                </tr>
              ) : (
                paginatedRows.map((entry, idx) => {
                  const globalRank = (safePage - 1) * PAGE_SIZE + idx + 1;
                  const fnList = entry.functions?.length ? entry.functions : [entry.role];
                  return (
                    <tr
                      key={entry.id}
                      onClick={() => onSelectHero(entry)}
                      className="cv-row hover:bg-slate-500/5 transition-colors cursor-pointer group"
                    >
                      <td className="px-4 py-3 font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
                        {globalRank}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-3">
                          <HeroPortrait
                            gameId={game.id}
                            assetKey={entry.assetKey}
                            name={entry.name}
                            portraitUrl={entry.portraitUrl}
                            ddragonVersion={ddragonVersion}
                            size="sm"
                            hue={entry.avatarHue}
                          />
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 dark:text-slate-100 group-hover:underline leading-snug">
                              {entry.name}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 leading-snug line-clamp-1 max-w-[220px]">
                              {entry.subtitle}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <p className="text-xs font-medium text-slate-800 dark:text-slate-200 leading-snug">
                          {fnList.join(' · ')}
                        </p>
                        {game.id === 'lol' && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                            Rota:{' '}
                            {(entry.lanes?.length
                              ? entry.lanes
                              : inferLolChampionLanes(entry.assetKey || entry.name, fnList)
                            ).join(' / ')}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <div className="inline-flex items-center gap-1.5">
                          <span
                            className={`inline-flex items-center justify-center min-w-8 px-1.5 py-0.5 rounded border font-display text-xs font-bold ${getTierColorClasses(entry.tier)}`}
                          >
                            {entry.tier}
                          </span>
                          {entry.tierScore !== undefined && (
                            <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400 hidden sm:inline">
                              {entry.tierScore.toFixed(0)}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono-tabular">
                        <span
                          className={`font-semibold ${
                            entry.winRate >= 51.5
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : entry.winRate < 48.5
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {entry.winRate.toFixed(1)}%
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right font-mono-tabular text-slate-700 dark:text-slate-300">
                        {entry.pickRate.toFixed(1)}%
                      </td>
                      <td className="px-3 py-3 text-right font-mono-tabular text-slate-700 dark:text-slate-300 hidden md:table-cell">
                        {entry.kda.toFixed(2)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono-tabular text-slate-700 dark:text-slate-300 hidden xl:table-cell">
                        <div>{entry.avgDamage.toLocaleString('pt-BR')}</div>
                        {entry.accuracyPct !== undefined && entry.accuracyPct > 0 && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {entry.accuracyPct.toFixed(1)}% prec.
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right font-mono-tabular text-xs text-slate-600 dark:text-slate-400 hidden lg:table-cell">
                        {entry.matchesSampled.toLocaleString('pt-BR')}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectHero(entry);
                          }}
                          className="text-xs font-semibold hover:underline whitespace-nowrap"
                          style={{ color: 'var(--game-accent)' }}
                        >
                          Builds & Perfil
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Controls */}
        <div className="px-4 py-3 border-t border-[var(--theme-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <p className="text-slate-500 dark:text-slate-400 font-mono-tabular">
            Mostrando {rows.length === 0 ? 0 : showAll ? 1 : (safePage - 1) * PAGE_SIZE + 1}–
            {showAll ? rows.length : Math.min(safePage * PAGE_SIZE, rows.length)} de {rows.length}{' '}
            {game.id === 'lol' ? 'campeões (100% do elenco oficial Riot)' : 'heróis'} · Fonte: {activeProvider.shortName}
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            {rows.length > PAGE_SIZE && (
              <button
                type="button"
                onClick={() => {
                  setShowAll((v) => !v);
                  setPage(1);
                }}
                className={`inline-flex items-center px-2.5 py-1.5 rounded-md border font-medium transition-colors whitespace-nowrap ${
                  showAll
                    ? 'bg-[var(--game-accent)] text-[var(--game-accent-fg)] border-transparent font-semibold'
                    : 'surface-alt text-slate-700 dark:text-slate-200 hover:border-[var(--game-accent)]'
                }`}
              >
                {showAll ? `Paginar (${PAGE_SIZE}/pág)` : `Mostrar todos (${rows.length})`}
              </button>
            )}
            {!showAll && (
              <>
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="surface-alt inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span>Anterior</span>
                </button>
                <span className="px-2 font-mono-tabular text-slate-600 dark:text-slate-300">
                  Página {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="surface-alt inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40"
                >
                  <span>Próxima</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});
