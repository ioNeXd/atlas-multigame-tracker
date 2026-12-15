import { memo, useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  Clock,
  Coins,
  Flame,
  RotateCcw,
  Search,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import {
  classifyDeadlockShopTier,
  classifyLolShopGroup,
  formatDuration,
  type LolShopGroupKey,
} from '../lib/analytics';
import type {
  CatalogItem,
  GameAdapter,
  LiveGameCatalog,
  RuneTreeInfo,
  SummonerSpellInfo,
} from '../lib/types';
import { AttributeIcon } from './GameAssets';
import { ItemTooltip } from './ItemTooltip';
import {
  FloatingInfoTooltip,
  LOL_2026_STAT_SHARD_ROWS,
  RUNE_PATH_THEMES,
  ShardIconImg,
} from './LolRunePageVisual';

interface ItemsCatalogViewProps {
  game: GameAdapter;
  liveCatalog: LiveGameCatalog | null;
  ddragonVersion?: string;
}

type CatalogSubTab = 'items' | 'spells' | 'runes';

const LOL_SHOP_SECTIONS: Array<{ key: LolShopGroupKey; label: string; hint: string }> = [
  { key: 'starter', label: 'Iniciais & Selva', hint: 'Equipamento de abertura na rota, suporte e selva' },
  { key: 'basic', label: 'Básicos', hint: 'Componentes fundamentais de receita (sem sub-itens)' },
  { key: 'boots', label: 'Botas', hint: 'Mobilidade e aprimoramentos de Tier 1, 2 e 3' },
  { key: 'epic', label: 'Épicos', hint: 'Componentes intermediários construídos a partir de Básicos' },
  { key: 'legendary', label: 'Lendários', hint: 'Itens fechados finais principais de build' },
  { key: 'consumables', label: 'Consumíveis & Sentinelas', hint: 'Poções, elixires e controle de visão' },
];

const DEADLOCK_CATEGORY_META: Record<
  string,
  { accent: string; border: string; bg: string; label: string }
> = {
  Arma: {
    accent: '#E2A23B',
    border: 'border-amber-500/45',
    bg: 'bg-amber-500/10',
    label: 'Arma',
  },
  Vitalidade: {
    accent: '#4ADE80',
    border: 'border-emerald-500/45',
    bg: 'bg-emerald-500/10',
    label: 'Vitalidade',
  },
  Espírito: {
    accent: '#C084FC',
    border: 'border-purple-500/45',
    bg: 'bg-purple-500/10',
    label: 'Espírito',
  },
};

const DEADLOCK_TIERS: Array<{ tier: 1 | 2 | 3 | 4; label: string; souls: string }> = [
  { tier: 1, label: 'Tier 1', souls: '800 Almas' },
  { tier: 2, label: 'Tier 2', souls: '1.600 Almas' },
  { tier: 3, label: 'Tier 3', souls: '3.200 Almas' },
  { tier: 4, label: 'Tier 4', souls: '6.400 Almas' },
];



export const ItemsCatalogView = memo(function ItemsCatalogView({
  game,
  liveCatalog,
  ddragonVersion,
}: ItemsCatalogViewProps) {
  const [subTab, setSubTab] = useState<CatalogSubTab>('items');
  const [modeFilter, setModeFilter] = useState<'official' | 'for-fun' | 'all'>('official');
  const [selectedCategory, setSelectedCategory] = useState<string>('Todas');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'costAsc' | 'costDesc' | 'winRate' | 'name'>('costAsc');
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [selectedSpellId, setSelectedSpellId] = useState<string | null>(null);

  // Interactive LoL 2026 Runes Reforged Page state
  const [primaryTreeKey, setPrimaryTreeKey] = useState<string>('Precision');
  const [secondaryTreeKey, setSecondaryTreeKey] = useState<string>('Domination');
  const [primaryChoices, setPrimaryChoices] = useState<Record<number, number>>({
    0: 0,
    1: 0,
    2: 0,
    3: 0,
  });
  const [secondaryChoices, setSecondaryChoices] = useState<Array<{ slotIdx: number; runeIdx: number }>>([
    { slotIdx: 1, runeIdx: 0 },
    { slotIdx: 3, runeIdx: 0 },
  ]);
  const [selectedShards, setSelectedShards] = useState<[string, string, string]>([
    'off-adaptive',
    'flex-adaptive',
    'def-hpflat',
  ]);
  const [inspectedRune, setInspectedRune] = useState<{
    name: string;
    slotLabel: string;
    description: string;
    iconUrl?: string;
    accent: string;
  } | null>(null);

  const items: CatalogItem[] = liveCatalog?.items ?? [];
  const summonerSpells: SummonerSpellInfo[] = liveCatalog?.summonerSpells ?? [];
  const runeTrees: RuneTreeInfo[] = liveCatalog?.runeTrees ?? [];

  const isLol = game.id === 'lol';
  const isDeadlock = game.id === 'deadlock';

  const officialCount = useMemo(
    () => items.filter((it) => it.gameMode !== 'for-fun').length,
    [items]
  );
  const forFunCount = useMemo(
    () => items.filter((it) => it.gameMode === 'for-fun').length,
    [items]
  );

  const itemById = useMemo(() => {
    const map = new Map<string, CatalogItem>();
    for (const it of items) map.set(it.id, it);
    return map;
  }, [items]);

  const selectedItem = selectedItemId ? itemById.get(selectedItemId) ?? null : null;
  const selectedSpell = selectedSpellId
    ? summonerSpells.find((s) => s.id === selectedSpellId) ?? null
    : null;

  const modeScopedItems = useMemo(() => {
    if (modeFilter === 'all') return items;
    if (modeFilter === 'for-fun') return items.filter((it) => it.gameMode === 'for-fun');
    return items.filter((it) => it.gameMode !== 'for-fun');
  }, [items, modeFilter]);

  const categories = useMemo(() => {
    if (isDeadlock) {
      return ['Todas', 'Arma', 'Vitalidade', 'Espírito'];
    }
    const counts = new Map<string, number>();
    for (const it of modeScopedItems) {
      counts.set(it.category, (counts.get(it.category) ?? 0) + 1);
    }
    return [
      'Todas',
      ...Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([cat]) => cat),
    ];
  }, [isDeadlock, modeScopedItems]);

  useEffect(() => {
    setSubTab('items');
    setModeFilter('official');
    setSelectedCategory('Todas');
    setSearch('');
    setSelectedItemId(null);
    setSelectedSpellId(null);
  }, [game.id]);

  // Keep valid primary & secondary Rune trees when catalog loads
  useEffect(() => {
    if (runeTrees.length === 0) return;
    const validPrimary = runeTrees.find((t) => t.key === primaryTreeKey) ?? runeTrees[0];
    if (validPrimary.key !== primaryTreeKey) {
      setPrimaryTreeKey(validPrimary.key);
    }
    const validSecondary =
      runeTrees.find((t) => t.key === secondaryTreeKey && t.key !== validPrimary.key) ??
      runeTrees.find((t) => t.key !== validPrimary.key) ??
      runeTrees[0];
    if (validSecondary && validSecondary.key !== secondaryTreeKey) {
      setSecondaryTreeKey(validSecondary.key);
    }
  }, [runeTrees, primaryTreeKey, secondaryTreeKey]);

  const deferredSearch = useDeferredValue(search);

  const filteredItems = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    const list = modeScopedItems.filter((it) => {
      if (selectedCategory !== 'Todas' && it.category !== selectedCategory) return false;
      if (q) {
        const propsText = (it.propertyList || []).map((p) => `${p.label} ${p.value}`).join(' ');
        const hay = `${it.name} ${it.summary} ${it.lore || ''} ${it.fullDescription || ''} ${propsText} ${it.category} ${it.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'costDesc') return b.cost - a.cost;
      if (sortBy === 'costAsc') return a.cost - b.cost || a.name.localeCompare(b.name, 'pt-BR');
      if (sortBy === 'winRate') return (b.winRate ?? 0) - (a.winRate ?? 0);
      return a.name.localeCompare(b.name, 'pt-BR');
    });
  }, [modeScopedItems, selectedCategory, deferredSearch, sortBy]);

  // Grouped Shop Sections for LoL (Official Client Shop Structure)
  const lolGroupedSections = useMemo(() => {
    if (!isLol) return [];
    const buckets = new Map<LolShopGroupKey, CatalogItem[]>();
    for (const sec of LOL_SHOP_SECTIONS) buckets.set(sec.key, []);
    for (const it of filteredItems) {
      const grp = classifyLolShopGroup(it);
      buckets.get(grp)?.push(it);
    }
    return LOL_SHOP_SECTIONS.map((sec) => ({
      ...sec,
      items: buckets.get(sec.key) ?? [],
    })).filter((sec) => sec.items.length > 0);
  }, [isLol, filteredItems]);

  // Grouped Shop Sections for Deadlock (Official Tier 1..4 × Category)
  const deadlockTierSections = useMemo(() => {
    if (!isDeadlock) return [];
    const buckets = new Map<1 | 2 | 3 | 4, CatalogItem[]>([
      [1, []],
      [2, []],
      [3, []],
      [4, []],
    ]);
    for (const it of filteredItems) {
      const t = classifyDeadlockShopTier(it);
      buckets.get(t)?.push(it);
    }
    return DEADLOCK_TIERS.map((tierMeta) => ({
      ...tierMeta,
      items: (buckets.get(tierMeta.tier) ?? []).sort((a, b) => {
        const order: Record<string, number> = { Arma: 0, Vitalidade: 1, Espírito: 2 };
        const diff = (order[a.category] ?? 3) - (order[b.category] ?? 3);
        if (diff !== 0) return diff;
        return a.name.localeCompare(b.name, 'pt-BR');
      }),
    })).filter((sec) => sec.items.length > 0);
  }, [isDeadlock, filteredItems]);

  // Generic category grouping for any future game
  const genericCategorySections = useMemo(() => {
    if (isLol || isDeadlock) return [];
    const map = new Map<string, CatalogItem[]>();
    for (const it of filteredItems) {
      const arr = map.get(it.category) ?? [];
      arr.push(it);
      map.set(it.category, arr);
    }
    return Array.from(map.entries()).map(([label, list]) => ({ label, items: list }));
  }, [isLol, isDeadlock, filteredItems]);

  // Active Rune Trees
  const primaryTree = runeTrees.find((t) => t.key === primaryTreeKey) ?? runeTrees[0];
  const secondaryTree =
    runeTrees.find((t) => t.key === secondaryTreeKey && t.key !== primaryTree?.key) ??
    runeTrees.find((t) => t.key !== primaryTree?.key) ??
    runeTrees[0];
  const primaryTheme = RUNE_PATH_THEMES[primaryTree?.key ?? 'Precision'] ?? RUNE_PATH_THEMES.Precision;
  const secondaryTheme =
    RUNE_PATH_THEMES[secondaryTree?.key ?? 'Domination'] ?? RUNE_PATH_THEMES.Domination;

  const handleSelectPrimaryTree = (key: string) => {
    setPrimaryTreeKey(key);
    setPrimaryChoices({ 0: 0, 1: 0, 2: 0, 3: 0 });
    if (key === secondaryTreeKey) {
      const nextSec = runeTrees.find((t) => t.key !== key);
      if (nextSec) setSecondaryTreeKey(nextSec.key);
    }
    setInspectedRune(null);
  };

  const handleSelectSecondaryTree = (key: string) => {
    if (key === primaryTree?.key) return;
    setSecondaryTreeKey(key);
    setSecondaryChoices([
      { slotIdx: 1, runeIdx: 0 },
      { slotIdx: 3, runeIdx: 0 },
    ]);
    setInspectedRune(null);
  };

  const handlePickSecondaryRune = (slotIdx: number, runeIdx: number) => {
    setSecondaryChoices((prev) => {
      const existingSameRow = prev.find((c) => c.slotIdx === slotIdx);
      if (existingSameRow) {
        return prev.map((c) => (c.slotIdx === slotIdx ? { slotIdx, runeIdx } : c));
      }
      if (prev.length < 2) {
        return [...prev, { slotIdx, runeIdx }];
      }
      // Keep the most recent selection and replace the oldest (exact LoL client behavior!)
      return [prev[1], { slotIdx, runeIdx }];
    });
  };

  const renderCompactItemTile = (item: CatalogItem) => {
    const isSelected = selectedItemId === item.id;
    const dlCat = isDeadlock ? DEADLOCK_CATEGORY_META[item.category] : undefined;

    return (
      <ItemTooltip key={item.id} item={item} currencyLabel={game.resourceUnit} className="block">
        <button
          type="button"
          data-testid={`shop-item-tile-${item.id}`}
          aria-label={`${item.name} — ${item.cost.toLocaleString('pt-BR')} ${game.resourceUnit}`}
          aria-pressed={isSelected}
          onClick={() => setSelectedItemId(isSelected ? null : item.id)}
          className={`cv-card group w-full flex flex-col items-center gap-1 p-1.5 rounded-lg border transition-all focus:outline-none ${
            isSelected
              ? 'border-[var(--game-accent)] bg-[var(--game-accent)]/15 ring-2 ring-[var(--game-accent)]/50'
              : dlCat
                ? `${dlCat.border} ${dlCat.bg} hover:scale-[1.04] hover:border-[var(--game-accent)]`
                : 'surface-alt border-[var(--theme-border)] hover:scale-[1.04] hover:border-[var(--game-accent)]'
          }`}
        >
          <div className="relative h-12 w-12 sm:h-13 sm:w-13 rounded-md overflow-hidden border border-black/25 dark:border-white/15 bg-slate-950 shrink-0 shadow-sm">
            {item.iconUrl ? (
              <img
                src={item.iconUrl}
                alt={item.name}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="h-full w-full flex items-center justify-center text-[11px] font-bold text-slate-300">
                {item.name.slice(0, 2).toUpperCase()}
              </div>
            )}

            {item.isActive && (
              <span
                title="Item Ativo"
                className="absolute top-0.5 right-0.5 h-2 w-2 rounded-full bg-sky-400 ring-1 ring-slate-950"
              />
            )}
            {item.gameMode === 'for-fun' && (
              <span
                title={item.modeLabel || 'For Fun'}
                className="absolute bottom-0 left-0 right-0 bg-fuchsia-950/85 text-[8px] font-bold uppercase tracking-wide text-fuchsia-200 text-center leading-tight py-[1px]"
              >
                {item.modeLabel || 'Fun'}
              </span>
            )}
          </div>

          <span
            className="font-mono-tabular text-[11px] font-bold leading-none"
            style={{ color: dlCat?.accent || 'var(--game-accent)' }}
          >
            {item.cost > 0 ? item.cost.toLocaleString('pt-BR') : 'Grátis'}
          </span>
        </button>
      </ItemTooltip>
    );
  };

  if (items.length === 0 && summonerSpells.length === 0 && runeTrees.length === 0) {
    return (
      <div className="surface-card rounded-xl border p-8 text-center space-y-2">
        <Coins className="h-7 w-7 mx-auto opacity-70" style={{ color: 'var(--game-accent)' }} />
        <p className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          Sincronizando loja oficial de {game.name}...
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Os itens oficiais, atributos, passivas e receitas carregam automaticamente em instantes.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Sub-Tab Switcher (Items / Summoner Spells / Runes 2026) */}
      {(summonerSpells.length > 0 || runeTrees.length > 0) && (
        <div className="flex flex-wrap items-center gap-2 border-b border-[var(--theme-border)] pb-3">
          <button
            type="button"
            onClick={() => setSubTab('items')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors inline-flex items-center gap-1.5 ${
              subTab === 'items'
                ? 'bg-[var(--game-accent)] text-[var(--game-accent-fg)] border-transparent'
                : 'surface-card text-slate-700 dark:text-slate-300 hover:border-[var(--game-accent)]'
            }`}
          >
            <Coins className="h-3.5 w-3.5" />
            <span>Loja de Itens ({items.length})</span>
          </button>

          {summonerSpells.length > 0 && (
            <button
              type="button"
              onClick={() => setSubTab('spells')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors inline-flex items-center gap-1.5 ${
                subTab === 'spells'
                  ? 'bg-[var(--game-accent)] text-[var(--game-accent-fg)] border-transparent'
                  : 'surface-card text-slate-700 dark:text-slate-300 hover:border-[var(--game-accent)]'
              }`}
            >
              <Flame className="h-3.5 w-3.5" />
              <span>Feitiços de Invocador ({summonerSpells.length})</span>
            </button>
          )}

          {runeTrees.length > 0 && (
            <button
              type="button"
              onClick={() => setSubTab('runes')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors inline-flex items-center gap-1.5 ${
                subTab === 'runes'
                  ? 'bg-[var(--game-accent)] text-[var(--game-accent-fg)] border-transparent'
                  : 'surface-card text-slate-700 dark:text-slate-300 hover:border-[var(--game-accent)]'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Runas Reforjadas 2026 ({runeTrees.length} Árvores)</span>
            </button>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 1: IN-GAME COMPACT ICON SHOP (LOL & DEADLOCK)               */}
      {/* =================================================================== */}
      {subTab === 'items' && (
        <>
          <div className="surface-card rounded-xl border p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                  Loja Oficial de {game.name} ({filteredItems.length} itens)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Passe o mouse sobre qualquer ícone para ver atributos, passivas e lore · Clique
                  para abrir a receita completa
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 sm:flex-none sm:w-64">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Buscar item, atributo ou passiva..."
                    className="surface-alt w-full pl-8 pr-3 py-1.5 rounded-lg border text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[var(--game-accent)]"
                  />
                </div>

                <select
                  aria-label="Ordenar itens"
                  value={sortBy}
                  onChange={(e) =>
                    setSortBy(e.target.value as 'costAsc' | 'costDesc' | 'winRate' | 'name')
                  }
                  className="surface-alt px-2.5 py-1.5 rounded-lg border text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-[var(--game-accent)]"
                >
                  <option value="costAsc">Custo (menor primeiro)</option>
                  <option value="costDesc">Custo (maior primeiro)</option>
                  {items.some((i) => typeof i.winRate === 'number') && (
                    <option value="winRate">Maior Winrate</option>
                  )}
                  <option value="name">Nome (A–Z)</option>
                </select>
              </div>
            </div>

            {/* Official vs For Fun Switcher */}
            {forFunCount > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--theme-border)]">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mr-1">
                    Modo:
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setModeFilter('official');
                      setSelectedCategory('Todas');
                    }}
                    className={`px-3 py-1 rounded-md text-xs font-semibold border transition-colors ${
                      modeFilter === 'official'
                        ? 'bg-[var(--game-accent)] text-[var(--game-accent-fg)] border-transparent'
                        : 'surface-alt text-slate-700 dark:text-slate-300 hover:border-[var(--game-accent)]'
                    }`}
                  >
                    {isLol ? `Summoner's Rift (${officialCount})` : `Oficial (${officialCount})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setModeFilter('for-fun');
                      setSelectedCategory('Todas');
                    }}
                    className={`px-3 py-1 rounded-md text-xs font-semibold border transition-colors ${
                      modeFilter === 'for-fun'
                        ? 'bg-fuchsia-600 text-white border-transparent'
                        : 'surface-alt text-slate-700 dark:text-slate-300 hover:border-fuchsia-500'
                    }`}
                  >
                    {isLol
                      ? `For Fun · Arena / ARAM (${forFunCount})`
                      : `For Fun / Experimental (${forFunCount})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setModeFilter('all');
                      setSelectedCategory('Todas');
                    }}
                    className={`px-3 py-1 rounded-md text-xs font-semibold border transition-colors ${
                      modeFilter === 'all'
                        ? 'bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-900 border-transparent'
                        : 'surface-alt text-slate-700 dark:text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    Todos ({items.length})
                  </button>
                </div>

                {/* Color legend for Deadlock */}
                {isDeadlock && (
                  <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-amber-400" />
                      Arma
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-emerald-400" />
                      Vitalidade
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-purple-400" />
                      Espírito
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-sky-400" />
                      Ativo
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Category Filter Row */}
            <div className="flex flex-wrap gap-1.5">
              {categories.map((cat) => {
                const active = selectedCategory === cat;
                const dlMeta = isDeadlock ? DEADLOCK_CATEGORY_META[cat] : undefined;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    style={
                      active && dlMeta
                        ? { backgroundColor: dlMeta.accent, color: '#0B101B' }
                        : undefined
                    }
                    className={`px-3 py-1 rounded-md text-xs font-semibold border transition-colors ${
                      active
                        ? dlMeta
                          ? 'border-transparent'
                          : 'bg-[var(--game-accent)] text-[var(--game-accent-fg)] border-transparent'
                        : 'surface-alt text-slate-700 dark:text-slate-300 hover:border-[var(--game-accent)]'
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Click-to-Inspect Recipe & Detailed Attributes Panel */}
          {selectedItem && (
            <section
              aria-label="Detalhes do item selecionado"
              className="surface-card rounded-xl border border-[var(--game-accent)]/60 p-4 sm:p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-start gap-3.5 min-w-0">
                  {selectedItem.iconUrl ? (
                    <img
                      src={selectedItem.iconUrl}
                      alt={selectedItem.name}
                      referrerPolicy="no-referrer"
                      className="h-14 w-14 rounded-lg object-cover border border-[var(--theme-border)] bg-slate-950 shrink-0"
                    />
                  ) : (
                    <div className="h-14 w-14 rounded-lg border border-[var(--theme-border)] bg-slate-950 flex items-center justify-center text-sm font-bold text-slate-300 shrink-0">
                      {selectedItem.name.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                        {selectedItem.name}
                      </h3>
                      <span
                        className="font-mono-tabular text-xs font-bold"
                        style={{ color: 'var(--game-accent)' }}
                      >
                        {selectedItem.cost.toLocaleString('pt-BR')} {game.resourceUnit}
                      </span>
                      {selectedItem.sellCost ? (
                        <span className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
                          (Venda: {selectedItem.sellCost.toLocaleString('pt-BR')})
                        </span>
                      ) : null}
                      {selectedItem.isActive && (
                        <span className="text-[11px] font-semibold text-sky-600 dark:text-sky-400">
                          · Ativo{selectedItem.cooldown ? ` (${selectedItem.cooldown})` : ''}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {selectedItem.category}
                      {selectedItem.tier ? ` · Tier ${selectedItem.tier}` : ''}
                      {selectedItem.modeLabel ? ` · ${selectedItem.modeLabel}` : ''}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedItemId(null)}
                  aria-label="Fechar detalhes do item"
                  className="p-1.5 rounded-lg surface-alt border text-slate-500 hover:text-slate-900 dark:hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* Base Attributes */}
                {(selectedItem.baseAttributes?.length || selectedItem.propertyList?.length) ? (
                  <div className="lg:col-span-4 surface-alt rounded-lg border p-3 space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Atributos Oficiais
                    </p>
                    <div className="space-y-1.5">
                      {(selectedItem.baseAttributes?.length
                        ? selectedItem.baseAttributes
                        : selectedItem.propertyList || []
                      ).map((attr, idx) => (
                        <div
                          key={`${attr.label}-${idx}`}
                          className="flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200 min-w-0">
                            <AttributeIcon label={attr.label} iconUrl={attr.iconUrl} size="xs" />
                            <span>{attr.label}</span>
                          </span>
                          <span className="font-mono-tabular font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
                            {attr.value}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                {/* Passives, Actives & Lore */}
                <div className="lg:col-span-8 space-y-2.5">
                  {selectedItem.passives && selectedItem.passives.length > 0 && (
                    <div className="surface-alt rounded-lg border p-3 space-y-2">
                      {selectedItem.passives.map((p, idx) => (
                        <div key={idx} className="space-y-1">
                          <p
                            className="text-xs font-semibold"
                            style={{ color: 'var(--game-accent)' }}
                          >
                            {p.title || 'Passiva'}
                          </p>
                          <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                            {p.description}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}

                  {selectedItem.actives && selectedItem.actives.length > 0 && (
                    <div className="surface-alt rounded-lg border p-3 space-y-2">
                      {selectedItem.actives.map((a, idx) => (
                        <div key={idx} className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-sky-600 dark:text-sky-400">
                              {a.title || 'Ativa'}
                            </p>
                            {a.cooldown && (
                              <span className="text-[11px] font-mono-tabular text-slate-500">
                                Recarga: {a.cooldown}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                            {a.description}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}

                  {(!selectedItem.passives?.length && !selectedItem.actives?.length && selectedItem.summary) && (
                    <p className="surface-alt rounded-lg border p-3 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                      {selectedItem.summary}
                    </p>
                  )}

                  {selectedItem.lore && (
                    <p className="text-xs italic text-slate-500 dark:text-slate-400 px-1">
                      “{selectedItem.lore}”
                    </p>
                  )}

                  {/* Deadlock Live Telemetry */}
                  {(typeof selectedItem.winRate === 'number' || selectedItem.avgBuyTimeS) && (
                    <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-300 px-1">
                      {typeof selectedItem.winRate === 'number' && (
                        <span>
                          Winrate:{' '}
                          <strong
                            className={`font-mono-tabular ${
                              selectedItem.winRate >= 51
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-slate-900 dark:text-white'
                            }`}
                          >
                            {selectedItem.winRate.toFixed(1)}%
                          </strong>
                        </span>
                      )}
                      {selectedItem.matches && (
                        <span className="inline-flex items-center gap-1 font-mono-tabular">
                          <Users className="h-3.5 w-3.5 text-slate-400" />
                          {selectedItem.matches.toLocaleString('pt-BR')} partidas
                        </span>
                      )}
                      {selectedItem.avgBuyTimeS ? (
                        <span className="inline-flex items-center gap-1 font-mono-tabular">
                          <Clock className="h-3.5 w-3.5 text-slate-400" />
                          Compra média: {formatDuration(selectedItem.avgBuyTimeS)}
                        </span>
                      ) : null}
                    </div>
                  )}
                </div>
              </div>

              {/* Recipe Tree (LoL Feito com / Evolui para) */}
              {((selectedItem.fromIds && selectedItem.fromIds.length > 0) ||
                (selectedItem.intoIds && selectedItem.intoIds.length > 0)) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-3 border-t border-[var(--theme-border)]">
                  {selectedItem.fromIds && selectedItem.fromIds.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Receita (Feito com)
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {selectedItem.fromIds.map((fid, idx) => {
                          const comp = itemById.get(fid);
                          if (!comp) return null;
                          return (
                            <ItemTooltip key={`${fid}-${idx}`} item={comp} currencyLabel={game.resourceUnit}>
                              <button
                                type="button"
                                onClick={() => setSelectedItemId(comp.id)}
                                className="surface-alt rounded-lg border px-2 py-1.5 flex items-center gap-2 hover:border-[var(--game-accent)] transition-colors"
                              >
                                <img
                                  src={comp.iconUrl}
                                  alt={comp.name}
                                  referrerPolicy="no-referrer"
                                  className="h-6 w-6 rounded object-cover"
                                />
                                <span className="text-xs font-medium text-slate-800 dark:text-slate-200">
                                  {comp.name}
                                </span>
                                <span className="text-[11px] font-mono-tabular text-slate-500">
                                  {comp.cost}
                                </span>
                              </button>
                            </ItemTooltip>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {selectedItem.intoIds && selectedItem.intoIds.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Evolui para
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {selectedItem.intoIds.slice(0, 10).map((tid, idx) => {
                          const target = itemById.get(tid);
                          if (!target) return null;
                          return (
                            <ItemTooltip key={`${tid}-${idx}`} item={target} currencyLabel={game.resourceUnit}>
                              <button
                                type="button"
                                onClick={() => setSelectedItemId(target.id)}
                                className="surface-alt rounded-lg border px-2 py-1.5 flex items-center gap-2 hover:border-[var(--game-accent)] transition-colors"
                              >
                                <img
                                  src={target.iconUrl}
                                  alt={target.name}
                                  referrerPolicy="no-referrer"
                                  className="h-6 w-6 rounded object-cover"
                                />
                                <span className="text-xs font-medium text-slate-800 dark:text-slate-200">
                                  {target.name}
                                </span>
                                <span className="text-[11px] font-mono-tabular text-slate-500">
                                  {target.cost}
                                </span>
                              </button>
                            </ItemTooltip>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* EMPTY STATE */}
          {filteredItems.length === 0 ? (
            <div className="surface-card rounded-xl border p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Nenhum item encontrado para os filtros aplicados.
            </div>
          ) : isLol ? (
            /* LOL OFFICIAL IN-GAME SHOP GROUPED SECTIONS */
            <div className="space-y-4" data-testid="lol-shop-grid">
              {lolGroupedSections.map((sec) => (
                <section key={sec.key} className="surface-card rounded-xl border p-4 space-y-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2 border-b border-[var(--theme-border)]">
                    <div className="flex items-baseline gap-2">
                      <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wide">
                        {sec.label}
                      </h3>
                      <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                        ({sec.items.length})
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">{sec.hint}</p>
                  </div>
                  <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-10 xl:grid-cols-12 gap-2">
                    {sec.items.map(renderCompactItemTile)}
                  </div>
                </section>
              ))}
            </div>
          ) : isDeadlock ? (
            /* DEADLOCK OFFICIAL IN-GAME TIER 1-4 SHOP */
            <div className="space-y-4" data-testid="deadlock-shop-grid">
              {deadlockTierSections.map((sec) => (
                <section key={sec.tier} className="surface-card rounded-xl border p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--theme-border)]">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="font-display text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wide"
                      >
                        {sec.label}
                      </span>
                      <span
                        className="font-mono-tabular text-xs font-bold"
                        style={{ color: 'var(--game-accent)' }}
                      >
                        {sec.souls}
                      </span>
                      <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                        · {sec.items.length} itens
                      </span>
                    </div>
                  </div>
                  <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-10 xl:grid-cols-12 gap-2">
                    {sec.items.map(renderCompactItemTile)}
                  </div>
                </section>
              ))}
            </div>
          ) : (
            /* FUTURE GAMES GENERIC COMPACT ICON SHOP */
            <div className="space-y-4">
              {genericCategorySections.map((sec) => (
                <section key={sec.label} className="surface-card rounded-xl border p-4 space-y-3">
                  <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white pb-2 border-b border-[var(--theme-border)]">
                    {sec.label} ({sec.items.length})
                  </h3>
                  <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-10 xl:grid-cols-12 gap-2">
                    {sec.items.map(renderCompactItemTile)}
                  </div>
                </section>
              ))}
            </div>
          )}
        </>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 2: COMPACT SUMMONER SPELLS WITH HOVER TOOLTIP               */}
      {/* =================================================================== */}
      {subTab === 'spells' && summonerSpells.length > 0 && (
        <div className="space-y-4">
          <div className="surface-card rounded-xl border p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                Feitiços de Invocador ({summonerSpells.length})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Passe o mouse sobre qualquer feitiço para ler descrição, recarga, alcance e modos ·
                Clique para fixar detalhes
              </p>
            </div>
          </div>

          {selectedSpell && (
            <div className="surface-card rounded-xl border border-[var(--game-accent)]/60 p-4 flex items-start gap-4">
              <img
                src={selectedSpell.iconUrl}
                alt={selectedSpell.name}
                referrerPolicy="no-referrer"
                className="h-14 w-14 rounded-lg border border-[var(--theme-border)] object-cover shrink-0"
              />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    {selectedSpell.name}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setSelectedSpellId(null)}
                    aria-label="Fechar detalhes do feitiço"
                    className="p-1 rounded surface-alt border text-slate-500 hover:text-slate-900 dark:hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <p className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                  Recarga: <strong style={{ color: 'var(--game-accent)' }}>{selectedSpell.cooldown}</strong> ·
                  Alcance:{' '}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {selectedSpell.rangeUnitsLabel ?? selectedSpell.range}
                  </strong>{' '}
                  · Modos: {selectedSpell.modes.slice(0, 4).join(', ')}
                </p>
                {selectedSpell.effectHighlights && selectedSpell.effectHighlights.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1.5">
                    {selectedSpell.effectHighlights.map((h) => (
                      <div
                        key={h.label}
                        className="surface-alt rounded-md border px-2.5 py-1 text-[11px]"
                      >
                        <span className="text-slate-500 dark:text-slate-400">{h.label}: </span>
                        <strong
                          className="font-mono-tabular"
                          style={{ color: 'var(--game-accent)' }}
                        >
                          {h.value}
                        </strong>
                      </div>
                    ))}
                  </div>
                )}
                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed pt-1">
                  {selectedSpell.effectDetails || selectedSpell.description}
                </p>
              </div>
            </div>
          )}

          {[
            {
              title: "Summoner's Rift (Clássico)",
              list: summonerSpells.filter((sp) => sp.modes.includes('CLASSIC')),
            },
            {
              title: 'Outros Modos (ARAM / Arena / Especiais)',
              list: summonerSpells.filter((sp) => !sp.modes.includes('CLASSIC')),
            },
          ]
            .filter((g) => g.list.length > 0)
            .map((group) => (
              <section key={group.title} className="surface-card rounded-xl border p-4 space-y-3">
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white pb-2 border-b border-[var(--theme-border)]">
                  {group.title} ({group.list.length})
                </h3>
                <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-7 lg:grid-cols-9 gap-2.5">
                  {group.list.map((sp) => {
                    const active = selectedSpellId === sp.id;
                    return (
                      <FloatingInfoTooltip
                        key={sp.id}
                        title={sp.name}
                        subtitle={`Recarga: ${sp.cooldown} · Alcance: ${sp.rangeUnitsLabel ?? sp.range}`}
                        description={sp.effectDetails || sp.description}
                        highlights={sp.effectHighlights}
                        metaLine={`Modos: ${sp.modes.slice(0, 4).join(' · ')}`}
                        iconUrl={sp.iconUrl}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedSpellId(active ? null : sp.id)}
                          className={`w-full flex flex-col items-center gap-1.5 p-2 rounded-lg border transition-all ${
                            active
                              ? 'border-[var(--game-accent)] bg-[var(--game-accent)]/15'
                              : 'surface-alt border-[var(--theme-border)] hover:border-[var(--game-accent)] hover:scale-[1.03]'
                          }`}
                        >
                          <img
                            src={sp.iconUrl}
                            alt={sp.name}
                            referrerPolicy="no-referrer"
                            className="h-12 w-12 rounded-lg border border-black/30 dark:border-white/15 object-cover"
                          />
                          <span className="text-[11px] font-semibold text-slate-900 dark:text-slate-100 leading-tight text-center line-clamp-1">
                            {sp.name}
                          </span>
                          <span
                            className="font-mono-tabular text-[10px] font-semibold"
                            style={{ color: 'var(--game-accent)' }}
                          >
                            {sp.cooldown}
                          </span>
                        </button>
                      </FloatingInfoTooltip>
                    );
                  })}
                </div>
              </section>
            ))}
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 3: AUTHENTIC 2026 LOL RUNES REFORGED CLIENT PAGE            */}
      {/* =================================================================== */}
      {subTab === 'runes' && runeTrees.length > 0 && primaryTree && secondaryTree && (
        <div
          data-testid="lol-runes-2026-page"
          className="rounded-2xl border overflow-hidden shadow-xl transition-all"
          style={{
            borderColor: `${primaryTheme.accent}55`,
            backgroundImage: `${primaryTheme.bgDark}, linear-gradient(135deg, #07101E 0%, #0B1628 52%, #07101C 100%)`,
          }}
        >
          {/* Header Strip */}
          <div className="px-5 py-4 border-b border-white/10 flex flex-wrap items-center justify-between gap-3 bg-black/25 backdrop-blur-sm">
            <div className="flex items-center gap-3">
              <div
                className="h-10 w-10 rounded-full flex items-center justify-center border-2 bg-black/40"
                style={{
                  borderColor: primaryTheme.accent,
                  boxShadow: `0 0 18px ${primaryTheme.glow}`,
                }}
              >
                <img
                  src={primaryTree.iconUrl}
                  alt={primaryTree.name}
                  referrerPolicy="no-referrer"
                  className="h-6 w-6 object-contain"
                />
              </div>
              <div>
                <h2 className="font-display text-base sm:text-lg font-bold text-white leading-tight">
                  Página de Runas Reforjadas · Temporada 2026
                </h2>
                <p className="text-xs text-slate-300">
                  <span style={{ color: primaryTheme.accent }} className="font-semibold">
                    {primaryTree.name}
                  </span>{' '}
                  +{' '}
                  <span style={{ color: secondaryTheme.accent }} className="font-semibold">
                    {secondaryTree.name}
                  </span>{' '}
                  · Passe o mouse ou clique em qualquer runa ou fragmento para ler o efeito oficial
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setPrimaryChoices({ 0: 0, 1: 0, 2: 0, 3: 0 });
                setSecondaryChoices([
                  { slotIdx: 1, runeIdx: 0 },
                  { slotIdx: 3, runeIdx: 0 },
                ]);
                setSelectedShards(['off-adaptive', 'flex-adaptive', 'def-hpflat']);
                setInspectedRune(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-200 transition-colors"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Redefinir página</span>
            </button>
          </div>

          {/* Authentic 2-Column Client Grid: Primary Tree (Left) + Secondary Tree & 2026 Stat Shards (Right) */}
          <div className="grid grid-cols-1 xl:grid-cols-12 divide-y xl:divide-y-0 xl:divide-x divide-white/10">
            {/* LEFT COLUMN: ÁRVORE PRIMÁRIA */}
            <div className="xl:col-span-6 p-5 sm:p-6 space-y-6">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="text-[11px] font-bold uppercase tracking-widest"
                    style={{ color: primaryTheme.accent }}
                  >
                    Árvore Primária
                  </span>
                  <span className="text-xs text-slate-300">{primaryTheme.tagline}</span>
                </div>

                {/* 5 Official Path Selector Crests */}
                <div className="flex items-center justify-between sm:justify-start gap-2.5 sm:gap-3.5">
                  {runeTrees.map((tree) => {
                    const tTheme = RUNE_PATH_THEMES[tree.key] ?? RUNE_PATH_THEMES.Precision;
                    const active = tree.key === primaryTree.key;
                    return (
                      <button
                        key={tree.key}
                        type="button"
                        data-testid={`primary-rune-tree-${tree.key}`}
                        onClick={() => handleSelectPrimaryTree(tree.key)}
                        className="group flex flex-col items-center gap-1.5 focus:outline-none"
                      >
                        <div
                          className={`h-12 w-12 rounded-full flex items-center justify-center border-2 transition-all ${
                            active
                              ? 'scale-105 bg-black/60'
                              : 'border-white/15 bg-black/30 opacity-60 hover:opacity-100 hover:scale-105'
                          }`}
                          style={
                            active
                              ? {
                                  borderColor: tTheme.accent,
                                  boxShadow: `0 0 18px ${tTheme.glow}`,
                                }
                              : undefined
                          }
                        >
                          <img
                            src={tree.iconUrl}
                            alt={tree.name}
                            referrerPolicy="no-referrer"
                            className="h-6 w-6 object-contain"
                          />
                        </div>
                        <span
                          className="text-[11px] font-semibold transition-colors"
                          style={{ color: active ? tTheme.accent : '#94A3B8' }}
                        >
                          {tree.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Keystone + 3 Minor Rune Rows with Vertical Spine */}
              <div className="relative pl-5 space-y-5">
                <span
                  aria-hidden="true"
                  className="absolute left-[7px] top-4 bottom-4 w-[2px] rounded-full opacity-55"
                  style={{ backgroundColor: primaryTheme.accent }}
                />

                {primaryTree.slots.map((slot, slotIdx) => {
                  const isKeystone = slotIdx === 0;
                  const activeRuneIdx = primaryChoices[slotIdx] ?? 0;
                  const activeRune = slot.runes[activeRuneIdx] ?? slot.runes[0];

                  return (
                    <div key={slotIdx} className="relative space-y-2">
                      {/* Spine Node Dot */}
                      <span
                        aria-hidden="true"
                        className="absolute -left-[19px] top-6 h-3 w-3 rounded-full border-2 bg-[#07101E]"
                        style={{ borderColor: primaryTheme.accent }}
                      />

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
                          {isKeystone ? 'Runa Essencial (Keystone)' : `Runa Menor · Linha ${slotIdx}`}
                        </span>
                        {activeRune && (
                          <span
                            className="text-xs font-semibold truncate max-w-[60%]"
                            style={{ color: primaryTheme.accent }}
                          >
                            {activeRune.name}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-3 sm:gap-4">
                        {slot.runes.map((rune, rIdx) => {
                          const isPicked = activeRuneIdx === rIdx;
                          return (
                            <FloatingInfoTooltip
                              key={rune.id}
                              title={rune.name}
                              subtitle={`${primaryTree.name} · ${isKeystone ? 'Runa Essencial' : `Linha ${slotIdx}`}`}
                              description={rune.shortDesc}
                              iconUrl={rune.iconUrl}
                              accentColor={primaryTheme.accent}
                            >
                              <button
                                type="button"
                                aria-pressed={isPicked}
                                onClick={() => {
                                  setPrimaryChoices((prev) => ({ ...prev, [slotIdx]: rIdx }));
                                  setInspectedRune({
                                    name: rune.name,
                                    slotLabel: `${primaryTree.name} · ${isKeystone ? 'Runa Essencial' : `Linha ${slotIdx}`}`,
                                    description: rune.shortDesc,
                                    iconUrl: rune.iconUrl,
                                    accent: primaryTheme.accent,
                                  });
                                }}
                                onMouseEnter={() =>
                                  setInspectedRune({
                                    name: rune.name,
                                    slotLabel: `${primaryTree.name} · ${isKeystone ? 'Runa Essencial' : `Linha ${slotIdx}`}`,
                                    description: rune.shortDesc,
                                    iconUrl: rune.iconUrl,
                                    accent: primaryTheme.accent,
                                  })
                                }
                                className={`relative rounded-full flex items-center justify-center border-2 transition-all focus:outline-none ${
                                  isKeystone ? 'h-14 w-14 sm:h-16 sm:w-16' : 'h-11 w-11 sm:h-12 sm:w-12'
                                } ${
                                  isPicked
                                    ? 'bg-black/75 scale-105'
                                    : 'border-white/15 bg-black/40 grayscale opacity-55 hover:grayscale-0 hover:opacity-100 hover:scale-105'
                                }`}
                                style={
                                  isPicked
                                    ? {
                                        borderColor: primaryTheme.accent,
                                        boxShadow: `0 0 18px ${primaryTheme.glow}`,
                                      }
                                    : undefined
                                }
                              >
                                <img
                                  src={rune.iconUrl}
                                  alt={rune.name}
                                  referrerPolicy="no-referrer"
                                  className={
                                    isKeystone
                                      ? 'h-11 w-11 sm:h-13 sm:w-13 object-contain'
                                      : 'h-8 w-8 sm:h-9 sm:w-9 object-contain'
                                  }
                                />
                              </button>
                            </FloatingInfoTooltip>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* RIGHT COLUMN: ÁRVORE SECUNDÁRIA + FRAGMENTOS DE ATRIBUTOS (2026) */}
            <div className="xl:col-span-6 p-5 sm:p-6 space-y-6">
              {/* Secondary Path Selector */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="text-[11px] font-bold uppercase tracking-widest"
                    style={{ color: secondaryTheme.accent }}
                  >
                    Árvore Secundária (Escolha 2 Runas)
                  </span>
                  <span className="text-xs text-slate-300">{secondaryTree.name}</span>
                </div>

                <div className="flex items-center gap-3">
                  {runeTrees
                    .filter((t) => t.key !== primaryTree.key)
                    .map((tree) => {
                      const tTheme = RUNE_PATH_THEMES[tree.key] ?? RUNE_PATH_THEMES.Domination;
                      const active = tree.key === secondaryTree.key;
                      return (
                        <button
                          key={tree.key}
                          type="button"
                          onClick={() => handleSelectSecondaryTree(tree.key)}
                          className="flex flex-col items-center gap-1 focus:outline-none"
                        >
                          <div
                            className={`h-10 w-10 rounded-full flex items-center justify-center border-2 transition-all ${
                              active
                                ? 'scale-105 bg-black/60'
                                : 'border-white/15 bg-black/30 opacity-55 hover:opacity-100'
                            }`}
                            style={
                              active
                                ? {
                                    borderColor: tTheme.accent,
                                    boxShadow: `0 0 14px ${tTheme.glow}`,
                                  }
                                : undefined
                            }
                          >
                            <img
                              src={tree.iconUrl}
                              alt={tree.name}
                              referrerPolicy="no-referrer"
                              className="h-5 w-5 object-contain"
                            />
                          </div>
                          <span
                            className="text-[10px] font-semibold"
                            style={{ color: active ? tTheme.accent : '#94A3B8' }}
                          >
                            {tree.name}
                          </span>
                        </button>
                      );
                    })}
                </div>
              </div>

              {/* Secondary Tree Minor Slots (slots 1..3, pick any 2 from different rows) */}
              <div className="relative pl-5 space-y-3.5">
                <span
                  aria-hidden="true"
                  className="absolute left-[7px] top-3 bottom-3 w-[2px] rounded-full opacity-50"
                  style={{ backgroundColor: secondaryTheme.accent }}
                />

                {secondaryTree.slots.slice(1).map((slot, offset) => {
                  const slotIdx = offset + 1;
                  return (
                    <div key={slotIdx} className="relative flex items-center gap-3">
                      <span
                        aria-hidden="true"
                        className="absolute -left-[18px] top-4 h-2.5 w-2.5 rounded-full border-2 bg-[#07101E]"
                        style={{ borderColor: secondaryTheme.accent }}
                      />
                      <div className="flex flex-wrap items-center gap-3">
                        {slot.runes.map((rune, rIdx) => {
                          const isPicked = secondaryChoices.some(
                            (c) => c.slotIdx === slotIdx && c.runeIdx === rIdx
                          );
                          return (
                            <FloatingInfoTooltip
                              key={rune.id}
                              title={rune.name}
                              subtitle={`${secondaryTree.name} (Secundária · Linha ${slotIdx})`}
                              description={rune.shortDesc}
                              iconUrl={rune.iconUrl}
                              accentColor={secondaryTheme.accent}
                            >
                              <button
                                type="button"
                                aria-pressed={isPicked}
                                onClick={() => {
                                  handlePickSecondaryRune(slotIdx, rIdx);
                                  setInspectedRune({
                                    name: rune.name,
                                    slotLabel: `${secondaryTree.name} · Secundária`,
                                    description: rune.shortDesc,
                                    iconUrl: rune.iconUrl,
                                    accent: secondaryTheme.accent,
                                  });
                                }}
                                onMouseEnter={() =>
                                  setInspectedRune({
                                    name: rune.name,
                                    slotLabel: `${secondaryTree.name} · Secundária`,
                                    description: rune.shortDesc,
                                    iconUrl: rune.iconUrl,
                                    accent: secondaryTheme.accent,
                                  })
                                }
                                className={`h-10 w-10 rounded-full flex items-center justify-center border-2 transition-all focus:outline-none ${
                                  isPicked
                                    ? 'bg-black/75 scale-105'
                                    : 'border-white/15 bg-black/40 grayscale opacity-50 hover:grayscale-0 hover:opacity-100'
                                }`}
                                style={
                                  isPicked
                                    ? {
                                        borderColor: secondaryTheme.accent,
                                        boxShadow: `0 0 14px ${secondaryTheme.glow}`,
                                      }
                                    : undefined
                                }
                              >
                                <img
                                  src={rune.iconUrl}
                                  alt={rune.name}
                                  referrerPolicy="no-referrer"
                                  className="h-7 w-7 object-contain"
                                />
                              </button>
                            </FloatingInfoTooltip>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* 2026 STAT SHARDS (FRAGMENTOS DE ATRIBUTOS) */}
              <div className="pt-4 border-t border-white/10 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-widest text-amber-300">
                    Fragmentos de Atributos (2026)
                  </span>
                  <span className="text-[11px] text-slate-400">Ofensivo · Flexível · Defensivo</span>
                </div>

                <div className="space-y-2.5">
                  {LOL_2026_STAT_SHARD_ROWS.map((row, rowIdx) => (
                    <div
                      key={row.rowLabel}
                      className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2"
                    >
                      <span className="text-[11px] font-semibold text-slate-400 w-20 shrink-0">
                        {row.rowLabel}
                      </span>
                      <div className="flex items-center gap-2 flex-1">
                        {row.options.map((shard) => {
                          const active = selectedShards[rowIdx] === shard.id;
                          return (
                            <FloatingInfoTooltip
                              key={shard.id}
                              title={shard.valueLabel}
                              subtitle={`Fragmento ${shard.row} · 2026`}
                              description={shard.description}
                              iconUrl={shard.iconUrl}
                              accentColor="#C8AA6E"
                            >
                              <button
                                type="button"
                                aria-pressed={active}
                                onClick={() => {
                                  setSelectedShards((prev) => {
                                    const next: [string, string, string] = [...prev];
                                    next[rowIdx] = shard.id;
                                    return next;
                                  });
                                  setInspectedRune({
                                    name: shard.valueLabel,
                                    slotLabel: `Fragmento ${shard.row}`,
                                    description: shard.description,
                                    iconUrl: shard.iconUrl,
                                    accent: '#C8AA6E',
                                  });
                                }}
                                onMouseEnter={() =>
                                  setInspectedRune({
                                    name: shard.valueLabel,
                                    slotLabel: `Fragmento ${shard.row}`,
                                    description: shard.description,
                                    iconUrl: shard.iconUrl,
                                    accent: '#C8AA6E',
                                  })
                                }
                                className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition-all ${
                                  active
                                    ? 'border-amber-400 bg-amber-400/20 text-amber-200 shadow-sm'
                                    : 'border-white/15 bg-black/35 text-slate-400 opacity-75 hover:opacity-100 hover:text-white hover:border-white/30'
                                }`}
                              >
                                <span
                                  className={`h-6 w-6 rounded-full flex items-center justify-center border shrink-0 ${
                                    active
                                      ? 'border-amber-400/80 bg-[#0c1424]'
                                      : 'border-white/15 bg-black/60 grayscale'
                                  }`}
                                >
                                  <ShardIconImg shard={shard} sizeClass="h-4 w-4" />
                                </span>
                                <span className="truncate">{shard.shortLabel}</span>
                              </button>
                            </FloatingInfoTooltip>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* BOTTOM LIVE DESCRIPTION & SELECTED SUMMARY BAR */}
          <div className="border-t border-white/10 bg-black/40 px-5 py-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
            <div className="lg:col-span-7 flex items-start gap-3">
              {(() => {
                const defaultKeystone =
                  primaryTree.slots[0]?.runes[primaryChoices[0] ?? 0] ??
                  primaryTree.slots[0]?.runes[0];
                const shown = inspectedRune ?? {
                  name: defaultKeystone?.name ?? primaryTree.name,
                  slotLabel: `${primaryTree.name} · Runa Essencial`,
                  description: defaultKeystone?.shortDesc ?? primaryTheme.tagline,
                  iconUrl: defaultKeystone?.iconUrl,
                  accent: primaryTheme.accent,
                };
                return (
                  <>
                    {shown.iconUrl && (
                      <img
                        src={shown.iconUrl}
                        alt={shown.name}
                        referrerPolicy="no-referrer"
                        className="h-12 w-12 rounded-full border border-white/20 bg-black/60 object-contain p-1 shrink-0"
                      />
                    )}
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        {shown.slotLabel}
                      </p>
                      <p
                        className="font-display text-sm font-bold leading-snug"
                        style={{ color: shown.accent }}
                      >
                        {shown.name}
                      </p>
                      <p className="text-xs text-slate-200 leading-relaxed">{shown.description}</p>
                    </div>
                  </>
                );
              })()}
            </div>

            <div className="lg:col-span-5 lg:border-l lg:border-white/10 lg:pl-4 space-y-1.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Resumo da Página Selecionada
              </p>
              <div className="flex flex-wrap gap-x-3 gap-y-1.5 text-[11px] text-slate-200">
                {LOL_2026_STAT_SHARD_ROWS.map((row, idx) => {
                  const chosen = row.options.find((o) => o.id === selectedShards[idx]);
                  if (!chosen) return null;
                  return (
                    <span
                      key={row.rowLabel}
                      className="inline-flex items-center gap-1.5 font-mono-tabular text-amber-300"
                    >
                      <ShardIconImg shard={chosen} sizeClass="h-3.5 w-3.5" />
                      {chosen.valueLabel}
                    </span>
                  );
                })}
              </div>
              <p className="text-[11px] text-slate-400">
                {primaryTree.slots
                  .map((s, i) => s.runes[primaryChoices[i] ?? 0]?.name)
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
