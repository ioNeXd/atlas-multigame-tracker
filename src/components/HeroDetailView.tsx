import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Coins,
  Copy,
  Crosshair,
  Images,
  Layers,
  Play,
  Search,
  Shield,
  Sparkles,
  Swords,
  Video,
  Zap,
} from 'lucide-react';
import { buildCatalogItemMap, computeDeadlockLevelStats, resolveHeroTips } from '../lib/analytics';
import { fetchLiveHeroDetail } from '../lib/gameRegistry';
import type {
  ApiProviderConfig,
  CatalogItem,
  GameAdapter,
  LiveHeroBuildGroup,
  LiveHeroDetail,
  RuneTreeInfo,
  TierEntry,
} from '../lib/types';
import { HeroPortrait, ItemIconSlot } from './GameAssets';
import { CompactHeroRunePage } from './LolRunePageVisual';
import { getTierColorClasses } from './TierListView';

interface HeroDetailViewProps {
  game: GameAdapter;
  hero: TierEntry;
  allHeroes: TierEntry[];
  activeProvider?: ApiProviderConfig;
  catalogItems?: CatalogItem[];
  runeTrees?: RuneTreeInfo[];
  ddragonVersion?: string;
  onBack: () => void;
  onSelectHero: (hero: TierEntry) => void;
}

const BUILDS_PER_PAGE = 5;

export function HeroDetailView({
  game,
  hero,
  allHeroes,
  activeProvider,
  catalogItems,
  runeTrees,
  ddragonVersion,
  onBack,
  onSelectHero,
}: HeroDetailViewProps) {
  const catalogItemMap = useMemo(() => buildCatalogItemMap(catalogItems), [catalogItems]);

  const [detail, setDetail] = useState<LiveHeroDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeBuildCat, setActiveBuildCat] = useState<'winrate' | 'popular' | 'pro'>('winrate');
  const [selectedBuildId, setSelectedBuildId] = useState<string | null>(null);
  const [buildSearch, setBuildSearch] = useState('');
  const [buildPage, setBuildPage] = useState(1);
  const [champLevel, setChampLevel] = useState(1);
  const [activeGalleryIdx, setActiveGalleryIdx] = useState(0);

  // Custom Hero Switcher with Icons
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [switcherQuery, setSwitcherQuery] = useState('');
  const switcherRef = useRef<HTMLDivElement>(null);

  // Ability hover / pinned preview (damage, scaling & video) + Skill Path display mode
  const [hoveredAbilityIdx, setHoveredAbilityIdx] = useState<number | null>(null);
  const [copiedBuildId, setCopiedBuildId] = useState<number | null>(null);

  const handleCopyBuildId = (buildId: number) => {
    const text = String(buildId);
    const finish = () => {
      setCopiedBuildId(buildId);
      window.setTimeout(() => {
        setCopiedBuildId((cur) => (cur === buildId ? null : cur));
      }, 2000);
    };
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).then(finish).catch(() => {
        try {
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
          finish();
        } catch {
          finish();
        }
      });
    } else {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        // ignore fallback copy errors
      }
      finish();
    }
  };
  const [pinnedAbilityIdx, setPinnedAbilityIdx] = useState<number | null>(null);
  const [failedVideos, setFailedVideos] = useState<Record<string, boolean>>({});
  const [skillPathMode, setSkillPathMode] = useState<'matrix' | 'compact'>('matrix');

  const resolvedTips = useMemo(
    () => resolveHeroTips(game, hero, detail),
    [game, hero, detail]
  );

  const heroKeyParam =
    game.id === 'lol' ? hero.assetKey : String(hero.numericId ?? hero.id);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setActiveBuildCat('winrate');
    setSelectedBuildId(null);
    setBuildSearch('');
    setBuildPage(1);
    setChampLevel(1);
    setActiveGalleryIdx(0);
    setHoveredAbilityIdx(null);
    setPinnedAbilityIdx(null);
    setFailedVideos({});

    fetchLiveHeroDetail(game.id, heroKeyParam, activeProvider?.id)
      .then((res) => {
        if (!cancelled) {
          setDetail(res);
          const cats: Array<'winrate' | 'popular' | 'pro'> = ['winrate', 'popular', 'pro'];
          const firstNonEmpty = cats.find((cat) =>
            (res?.builds ?? []).some((b) => b.category === cat)
          );
          if (firstNonEmpty) {
            setActiveBuildCat(firstNonEmpty);
          }
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [game.id, heroKeyParam, activeProvider?.id]);

  // Close hero switcher dropdown on outside click
  useEffect(() => {
    if (!switcherOpen) return;
    const handleClick = (ev: MouseEvent) => {
      if (switcherRef.current && !switcherRef.current.contains(ev.target as Node)) {
        setSwitcherOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [switcherOpen]);

  const filteredSwitchHeroes = useMemo(() => {
    const q = switcherQuery.trim().toLowerCase();
    if (!q) return allHeroes;
    return allHeroes.filter(
      (h) =>
        h.name.toLowerCase().includes(q) ||
        h.role.toLowerCase().includes(q) ||
        (h.functions || []).some((f) => f.toLowerCase().includes(q))
    );
  }, [allHeroes, switcherQuery]);

  // Builds filtered by active tab & optional pro/author search
  const categoryBuilds = useMemo(() => {
    const all = detail?.builds ?? [];
    const byCat = all.filter((b) => b.category === activeBuildCat);
    const list = byCat.length > 0 ? byCat : all;
    const q = buildSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter((b) => {
      const hay = `${b.label} ${b.author} ${b.authorTeam || ''} ${b.description}`.toLowerCase();
      return hay.includes(q);
    });
  }, [detail?.builds, activeBuildCat, buildSearch]);

  const totalBuildPages = Math.max(1, Math.ceil(categoryBuilds.length / BUILDS_PER_PAGE));
  const safeBuildPage = Math.min(buildPage, totalBuildPages);
  const paginatedBuilds = categoryBuilds.slice(
    (safeBuildPage - 1) * BUILDS_PER_PAGE,
    safeBuildPage * BUILDS_PER_PAGE
  );

  const activeBuild: LiveHeroBuildGroup | undefined = useMemo(() => {
    if (!categoryBuilds.length) return detail?.builds?.[0];
    if (selectedBuildId) {
      const match = categoryBuilds.find((b, idx) => (b.id ?? `${b.category}-${idx}`) === selectedBuildId);
      if (match) return match;
    }
    return categoryBuilds[0];
  }, [categoryBuilds, selectedBuildId, detail?.builds]);

  const handleSelectBuildCategory = (cat: 'winrate' | 'popular' | 'pro') => {
    setActiveBuildCat(cat);
    setSelectedBuildId(null);
    setBuildSearch('');
    setBuildPage(1);
  };

  const handleJumpHeroByIdOrName = (targetId: string, targetName: string) => {
    const found =
      allHeroes.find((h) => h.id.toLowerCase() === targetId.toLowerCase()) ??
      allHeroes.find((h) => h.name.toLowerCase() === targetName.toLowerCase());
    if (found) {
      onSelectHero(found);
    }
  };

  // Level-scaled stats calculation for LoL (1..18) & Deadlock (1..35 Boons)
  const scaledStats = useMemo(() => {
    const base = detail?.baseStats ?? hero.baseStats;
    if (!base) return null;

    if (game.id === 'deadlock') {
      const dl = computeDeadlockLevelStats(
        {
          hp: base.hp,
          hpPerLevel: base.hpPerLevel,
          lightMelee: base.lightMelee,
          heavyMelee: base.heavyMelee,
          meleePerLevel: base.meleePerLevel,
          bulletDmgPerLevel: base.bulletDmgPerLevel,
          spiritPowerPerLevel: base.spiritPowerPerLevel,
          bulletResistPerLevel: base.bulletResistPerLevel,
          spiritResistPerLevel: base.spiritResistPerLevel,
          baseBulletDamage: base.baseBulletDamage ?? detail?.weaponStats?.bulletDamage,
        },
        champLevel
      );

      return {
        isDeadlock: true as const,
        hp: dl.hp,
        hpPerLevel: base.hpPerLevel,
        moveSpeed: base.moveSpeed,
        sprintSpeed: base.sprintSpeed,
        stamina: base.stamina,
        hpRegen: base.hpRegen,
        lightMelee: dl.lightMelee,
        heavyMelee: dl.heavyMelee,
        bulletDamage: dl.bulletDamageTotal ?? dl.bulletDamageBonus,
        spiritPowerBonus: dl.spiritPowerBonus,
        bulletResistPct: dl.bulletResistBonus,
        spiritResistPct: dl.spiritResistBonus,
        bulletDmgPerLevel: base.bulletDmgPerLevel,
        meleePerLevel: base.meleePerLevel,
        spiritPowerPerLevel: base.spiritPowerPerLevel,
        difficulty: base.difficulty,
      };
    }

    const lvlDelta = champLevel - 1;
    const growthFactor = lvlDelta * (0.7025 + 0.0175 * lvlDelta);
    const scale = (b?: number, per?: number, decimals = 1) =>
      b !== undefined
        ? Number((b + (per ?? 0) * growthFactor).toFixed(decimals))
        : undefined;
    const attackSpeedScaled =
      base.attackSpeed !== undefined
        ? Number(
            (
              base.attackSpeed *
              (1 + ((base.attackSpeedPerLevel ?? 0) * growthFactor) / 100)
            ).toFixed(3)
          )
        : undefined;

    return {
      isDeadlock: false as const,
      partype: base.partype,
      hp: scale(base.hp, base.hpPerLevel),
      mp: scale(base.mp, base.mpPerLevel),
      ad: scale(base.attackDamage, base.attackDamagePerLevel),
      armor: scale(base.armor, base.armorPerLevel),
      mr: scale(base.magicResist, base.magicResistPerLevel),
      moveSpeed: base.moveSpeed,
      attackSpeed: attackSpeedScaled,
      attackRange: base.attackRange,
      hpRegen: scale(base.hpRegen, base.hpRegenPerLevel),
      mpRegen:
        base.mpRegen !== undefined && base.mpRegen > 0
          ? scale(base.mpRegen, base.mpRegenPerLevel)
          : undefined,
      crit:
        base.crit !== undefined && (base.crit > 0 || (base.critPerLevel ?? 0) > 0)
          ? scale(base.crit, base.critPerLevel)
          : undefined,
      difficulty: base.difficulty,
    };
  }, [detail?.baseStats, detail?.weaponStats?.bulletDamage, hero.baseStats, champLevel, game.id]);

  const functions = detail?.functions?.length
    ? detail.functions
    : hero.functions?.length
      ? hero.functions
      : [hero.role];

  const backdropSrc = detail?.splashUrl || hero.splashUrl || game.heroBannerPath;
  const maxLevel = game.id === 'deadlock' ? 35 : 18;

  return (
    <div className="space-y-6">
      {/* Top Breadcrumb & Icon-Rich Searchable Hero Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="surface-card inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-xs font-semibold text-slate-800 dark:text-slate-100 hover:border-[var(--game-accent)] transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Voltar para {game.name}</span>
        </button>

        <div className="relative flex items-center gap-2" ref={switcherRef}>
          <span className="text-xs text-slate-500 dark:text-slate-400 hidden sm:inline">
            Trocar {game.id === 'lol' ? 'Campeão' : 'Herói'}:
          </span>
          <button
            type="button"
            onClick={() => {
              setSwitcherOpen((v) => !v);
              setSwitcherQuery('');
            }}
            aria-expanded={switcherOpen}
            aria-label={`Trocar ${game.id === 'lol' ? 'campeão' : 'herói'}`}
            className="surface-card h-10 px-3 rounded-lg border inline-flex items-center gap-2.5 text-xs font-semibold text-slate-900 dark:text-slate-100 hover:border-[var(--game-accent)] transition-colors min-w-[220px] justify-between"
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <HeroPortrait
                gameId={game.id}
                assetKey={hero.assetKey}
                name={hero.name}
                portraitUrl={detail?.portraitUrl || hero.portraitUrl}
                ddragonVersion={ddragonVersion}
                size="xs"
                hue={hero.avatarHue}
              />
              <span className="leading-snug">{hero.name}</span>
              <span
                className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${getTierColorClasses(hero.tier)}`}
              >
                {hero.tier}
              </span>
            </span>
            <ChevronDown
              className={`h-4 w-4 text-slate-400 transition-transform shrink-0 ${
                switcherOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {switcherOpen && (
            <div className="absolute right-0 top-12 z-40 w-72 sm:w-80 surface-card rounded-xl border shadow-2xl overflow-hidden">
              <div className="p-2.5 border-b border-[var(--theme-border)]">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="search"
                    value={switcherQuery}
                    onChange={(e) => setSwitcherQuery(e.target.value)}
                    placeholder={`Buscar ${game.id === 'lol' ? 'campeão' : 'herói'}...`}
                    autoFocus
                    className="surface-alt w-full h-8 pl-8 pr-2.5 rounded-md border text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[var(--game-accent)]"
                  />
                </div>
              </div>
              <ul className="max-h-72 overflow-y-auto divide-y divide-[var(--theme-border)]">
                {filteredSwitchHeroes.length === 0 ? (
                  <li className="p-4 text-center text-xs text-slate-500">
                    Nenhum personagem encontrado.
                  </li>
                ) : (
                  filteredSwitchHeroes.map((h) => {
                    const isCurrent = h.id === hero.id;
                    return (
                      <li key={h.id}>
                        <button
                          type="button"
                          onClick={() => {
                            onSelectHero(h);
                            setSwitcherOpen(false);
                          }}
                          className={`w-full px-3 py-2 flex items-center justify-between gap-2.5 text-left transition-colors ${
                            isCurrent
                              ? 'bg-[var(--game-surface-tint)]'
                              : 'hover:bg-slate-500/10'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <HeroPortrait
                              gameId={game.id}
                              assetKey={h.assetKey}
                              name={h.name}
                              portraitUrl={h.portraitUrl}
                              ddragonVersion={ddragonVersion}
                              size="xs"
                              hue={h.avatarHue}
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-slate-900 dark:text-white leading-snug">
                                {h.name}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                                {h.role}
                              </p>
                            </div>
                          </div>
                          <span
                            className={`px-1.5 py-0.5 rounded border text-[10px] font-bold shrink-0 ${getTierColorClasses(h.tier)}`}
                          >
                            {h.tier}
                          </span>
                        </button>
                      </li>
                    );
                  })
                )}
              </ul>
            </div>
          )}
        </div>
      </div>

      {/* Atmospheric Hero Banner (Clean — Zero API Source Jargon) */}
      <section className="relative rounded-xl overflow-hidden border border-[var(--theme-border)] bg-[var(--theme-canvas)]">
        <div className="absolute inset-0">
          <img
            src={backdropSrc}
            alt={`Arte oficial de ${hero.name}`}
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover object-top opacity-55"
          />
          <div
            className="absolute inset-0"
            style={{
              background: `linear-gradient(90deg, ${game.theme.dark.canvas}F5 0%, ${game.theme.dark.canvas}CC 56%, ${game.theme.dark.canvas}70 100%)`,
            }}
          />
        </div>

        <div className="relative p-6 lg:p-8 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="flex items-start gap-4 min-w-0">
            <HeroPortrait
              gameId={game.id}
              assetKey={hero.assetKey}
              name={hero.name}
              portraitUrl={detail?.portraitUrl || hero.portraitUrl}
              ddragonVersion={ddragonVersion}
              size="xl"
              hue={hero.avatarHue}
            />
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded border font-display text-xs font-bold ${getTierColorClasses(hero.tier)}`}
                >
                  Tier {hero.tier}
                </span>
                <span className="text-xs font-medium text-slate-300">
                  Função: <strong className="text-white">{functions.join(' · ')}</strong>
                </span>
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
                {detail?.name ?? hero.name}
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                {detail?.title || hero.subtitle}
                {detail?.tacticalInfo
                  ? ` · Dano ${detail.tacticalInfo.damageType} · ${detail.tacticalInfo.attackType}`
                  : ''}
                {detail?.baseStats?.partype ? ` · Recurso: ${detail.baseStats.partype}` : ''}
                {detail?.patch ? ` · Patch ${detail.patch}` : ''}
              </p>
            </div>
          </div>

          {/* Performance KPIs + Weapon Preview (Deadlock) */}
          <div className="flex flex-wrap items-center gap-4 shrink-0">
            {detail?.weaponImageUrl && (
              <div className="hidden sm:flex flex-col items-center justify-center px-3 py-2 rounded-lg bg-black/45 border border-white/15">
                <img
                  src={detail.weaponImageUrl}
                  alt={`Arma oficial de ${hero.name}`}
                  referrerPolicy="no-referrer"
                  className="h-10 w-24 object-contain"
                />
                <span className="text-[10px] text-slate-300 mt-1">Arma Principal</span>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-black/45 backdrop-blur-xs border border-white/15 rounded-lg px-4 py-3 text-center">
              <div>
                <p className="text-[11px] text-slate-300">Winrate</p>
                <p className="font-mono-tabular text-base font-bold text-emerald-400">
                  {hero.winRate.toFixed(1)}%
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-300">Pick %</p>
                <p className="font-mono-tabular text-base font-bold text-white">
                  {hero.pickRate.toFixed(1)}%
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-300">KDA</p>
                <p className="font-mono-tabular text-base font-bold text-white">
                  {hero.kda.toFixed(2)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-300">Partidas</p>
                <p className="font-mono-tabular text-base font-bold text-amber-300">
                  {hero.matchesSampled.toLocaleString('pt-BR')}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {loading && (
        <div className="surface-card rounded-xl border p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          Carregando perfil completo de {hero.name}...
        </div>
      )}

      {!loading && (
        <div className="space-y-6">
          {/* DEADLOCK WEAPON TELEMETRY & COMBAT ANALYTICS STRIP */}
          {(detail?.weaponStats || detail?.combatAnalytics) && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
              {detail.weaponStats && (
                <section
                  className={`${
                    detail.combatAnalytics ? 'xl:col-span-6' : 'xl:col-span-12'
                  } surface-card rounded-xl border p-5 space-y-3`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <Crosshair className="h-4 w-4" style={{ color: 'var(--game-accent)' }} />
                      <span>
                        Telemetria da Arma{detail.weaponStats.name ? ` · ${detail.weaponStats.name}` : ''}
                      </span>
                    </h3>
                    {detail.weaponStats.baseDps !== undefined && (
                      <span
                        className="font-mono-tabular text-xs font-bold"
                        style={{ color: 'var(--game-accent)' }}
                      >
                        {detail.weaponStats.baseDps} DPS Base
                      </span>
                    )}
                  </div>
                  <dl className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                    {detail.weaponStats.bulletDamage !== undefined && (
                      <div className="surface-alt p-2.5 rounded-lg border">
                        <dt className="text-slate-500 dark:text-slate-400">Dano por Projétil</dt>
                        <dd className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                          {detail.weaponStats.bulletDamage}
                          {detail.weaponStats.bulletsPerShot && detail.weaponStats.bulletsPerShot > 1
                            ? ` ×${detail.weaponStats.bulletsPerShot}`
                            : ''}
                        </dd>
                      </div>
                    )}
                    {detail.weaponStats.roundsPerSec !== undefined && (
                      <div className="surface-alt p-2.5 rounded-lg border">
                        <dt className="text-slate-500 dark:text-slate-400">Cadência</dt>
                        <dd className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                          {detail.weaponStats.roundsPerSec} tiros/s
                        </dd>
                      </div>
                    )}
                    {detail.weaponStats.clipSize !== undefined && (
                      <div className="surface-alt p-2.5 rounded-lg border">
                        <dt className="text-slate-500 dark:text-slate-400">Munição</dt>
                        <dd className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                          {detail.weaponStats.clipSize} balas
                        </dd>
                      </div>
                    )}
                    {detail.weaponStats.reloadTime !== undefined && (
                      <div className="surface-alt p-2.5 rounded-lg border">
                        <dt className="text-slate-500 dark:text-slate-400">Recarga</dt>
                        <dd className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                          {detail.weaponStats.reloadTime}s
                        </dd>
                      </div>
                    )}
                    {detail.weaponStats.bulletSpeed !== undefined && (
                      <div className="surface-alt p-2.5 rounded-lg border">
                        <dt className="text-slate-500 dark:text-slate-400">Vel. Projétil</dt>
                        <dd className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                          {detail.weaponStats.bulletSpeed} m/s
                        </dd>
                      </div>
                    )}
                    {detail.weaponStats.falloffStart !== undefined && (
                      <div className="surface-alt p-2.5 rounded-lg border">
                        <dt className="text-slate-500 dark:text-slate-400">Falloff Alcance</dt>
                        <dd className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                          {detail.weaponStats.falloffStart}m – {detail.weaponStats.falloffEnd ?? '—'}m
                        </dd>
                      </div>
                    )}
                  </dl>
                </section>
              )}

              {detail.combatAnalytics && (
                <section
                  className={`${
                    detail.weaponStats ? 'xl:col-span-6' : 'xl:col-span-12'
                  } surface-card rounded-xl border p-5 space-y-3`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <Swords className="h-4 w-4" style={{ color: 'var(--game-accent)' }} />
                      <span>Métricas Médias de Combate</span>
                    </h3>
                    <span className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
                      {detail.combatAnalytics.avgKills}/{detail.combatAnalytics.avgDeaths}/{detail.combatAnalytics.avgAssists} K/D/A
                    </span>
                  </div>
                  <dl className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                    <div className="surface-alt p-2.5 rounded-lg border">
                      <dt className="text-slate-500 dark:text-slate-400">Precisão de Tiro</dt>
                      <dd className="font-mono-tabular text-sm font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                        {detail.combatAnalytics.accuracyPct.toFixed(1)}%
                      </dd>
                    </div>
                    <div className="surface-alt p-2.5 rounded-lg border">
                      <dt className="text-slate-500 dark:text-slate-400">Dano a Heróis</dt>
                      <dd className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                        {detail.combatAnalytics.avgDamage.toLocaleString('pt-BR')}
                      </dd>
                    </div>
                    <div className="surface-alt p-2.5 rounded-lg border">
                      <dt className="text-slate-500 dark:text-slate-400">Dano a Bosses</dt>
                      <dd className="font-mono-tabular text-sm font-bold text-amber-600 dark:text-amber-400 mt-0.5">
                        {detail.combatAnalytics.avgBossDamage.toLocaleString('pt-BR')}
                      </dd>
                    </div>
                    <div className="surface-alt p-2.5 rounded-lg border">
                      <dt className="text-slate-500 dark:text-slate-400">Dano Recebido</dt>
                      <dd className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                        {detail.combatAnalytics.avgDamageTaken.toLocaleString('pt-BR')}
                      </dd>
                    </div>
                    <div className="surface-alt p-2.5 rounded-lg border">
                      <dt className="text-slate-500 dark:text-slate-400">Last Hits / Denies</dt>
                      <dd className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                        {detail.combatAnalytics.avgLastHits} / {detail.combatAnalytics.avgDenies}
                      </dd>
                    </div>
                    <div className="surface-alt p-2.5 rounded-lg border">
                      <dt className="text-slate-500 dark:text-slate-400">Almas Médias</dt>
                      <dd className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                        {detail.combatAnalytics.avgNetWorth.toLocaleString('pt-BR')}
                      </dd>
                    </div>
                  </dl>
                </section>
              )}
            </div>
          )}

          {/* BUILDS & PATH SECTION (Paginated 5+ Winrate | 5+ Populares | 5+ Pro Players + Pro Search) */}
          <section className="surface-card rounded-xl border p-5 sm:p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[var(--theme-border)] pb-4">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Layers className="h-4 w-4" style={{ color: 'var(--game-accent)' }} />
                  <span>Builds & Path de {hero.name}</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Selecione qualquer build abaixo para inspecionar ordem de compra, descrição, runas explicadas e progressão de habilidades
                </p>
              </div>

              {detail?.builds && detail.builds.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <div
                    className="surface-alt inline-flex items-center gap-1 p-1 rounded-lg border"
                    role="tablist"
                    aria-label="Tipo de build"
                  >
                    {(
                      [
                        { id: 'winrate', label: 'Maior Winrate' },
                        { id: 'popular', label: 'Mais Populares' },
                        {
                          id: 'pro',
                          label: game.id === 'deadlock' ? 'Mais Favoritadas' : 'Pro Players',
                        },
                      ] as const
                    ).map((cat) => {
                      const count = detail.builds.filter((b) => b.category === cat.id).length;
                      if (count === 0) return null;
                      const active = activeBuildCat === cat.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => handleSelectBuildCategory(cat.id)}
                          className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-[var(--game-accent)] text-[var(--game-accent-fg)] font-semibold'
                              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          {cat.label} ({count})
                        </button>
                      );
                    })}
                  </div>

                  {/* Build / Author Search */}
                  <div className="relative w-full sm:w-56">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="search"
                      value={buildSearch}
                      onChange={(e) => {
                        setBuildSearch(e.target.value);
                        setBuildPage(1);
                      }}
                      placeholder="Filtrar por build ou autor..."
                      aria-label="Filtrar builds ou autores"
                      className="surface-alt w-full h-9 pl-8 pr-2.5 rounded-lg border text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Paginated Selectable Builds Selector (5 per page) */}
            {paginatedBuilds.length > 0 && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-2.5">
                  {paginatedBuilds.map((b, idx) => {
                    const bKey = b.id ?? `${b.category}-${idx}`;
                    const isSelected = activeBuild === b;
                    const coreStage = b.stages.find((s) => /núcleo|core/i.test(s.stageName));
                    const previewItems = (
                      coreStage && coreStage.items.length > 0
                        ? coreStage.items
                        : b.stages.flatMap((s) => s.items)
                    ).slice(0, 4);
                    return (
                      <button
                        key={bKey}
                        type="button"
                        onClick={() => setSelectedBuildId(bKey)}
                        className={`rounded-xl border p-3 text-left flex flex-col justify-between gap-2.5 transition-all ${
                          isSelected
                            ? 'border-[var(--game-accent)] bg-[var(--game-surface-tint)] shadow-xs'
                            : 'surface-alt hover:border-[var(--game-accent)]/60'
                        }`}
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-start justify-between gap-1.5">
                            <p className="font-display text-xs font-bold text-slate-900 dark:text-white leading-snug break-words">
                              {b.label}
                            </p>
                            {b.winRate !== undefined && (
                              <span className="font-mono-tabular text-[11px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                                {b.winRate.toFixed(1)}%
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                            {b.authorTeam ? `${b.author} · ${b.authorTeam}` : b.author}
                            {b.buildId !== undefined && (
                              <span className="ml-1.5 font-mono-tabular text-[10px] text-slate-400 dark:text-slate-500">
                                · ID #{b.buildId}
                              </span>
                            )}
                          </p>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--theme-border)]/70">
                          <div className="flex items-center gap-1">
                            {previewItems.map((it, iIdx) => (
                              <img
                                key={`${it.id}-${iIdx}`}
                                src={it.iconUrl}
                                alt={it.name}
                                referrerPolicy="no-referrer"
                                className="h-6 w-6 rounded object-cover border border-[var(--theme-border)] bg-slate-900"
                              />
                            ))}
                          </div>
                          {b.matches !== undefined && b.matches > 0 && (
                            <span className="font-mono-tabular text-[10px] text-slate-500 dark:text-slate-400 shrink-0">
                              {b.matches.toLocaleString('pt-BR')}j
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {totalBuildPages > 1 && (
                  <div className="flex items-center justify-between text-xs pt-1">
                    <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
                      Mostrando {(safeBuildPage - 1) * BUILDS_PER_PAGE + 1}–
                      {Math.min(safeBuildPage * BUILDS_PER_PAGE, categoryBuilds.length)} de{' '}
                      {categoryBuilds.length} builds
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={safeBuildPage <= 1}
                        onClick={() => setBuildPage((p) => Math.max(1, p - 1))}
                        className="surface-alt inline-flex items-center gap-1 px-2.5 py-1 rounded border text-slate-700 dark:text-slate-200 disabled:opacity-40"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                        <span>Anterior</span>
                      </button>
                      <span className="font-mono-tabular text-slate-600 dark:text-slate-300 px-1.5">
                        {safeBuildPage} / {totalBuildPages}
                      </span>
                      <button
                        type="button"
                        disabled={safeBuildPage >= totalBuildPages}
                        onClick={() => setBuildPage((p) => Math.min(totalBuildPages, p + 1))}
                        className="surface-alt inline-flex items-center gap-1 px-2.5 py-1 rounded border text-slate-700 dark:text-slate-200 disabled:opacity-40"
                      >
                        <span>Próxima</span>
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeBuild ? (
              <div className="space-y-5 pt-2 border-t border-[var(--theme-border)]">
                {/* Active Build Metadata & Strategy Description */}
                <div className="surface-alt rounded-lg border p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                      {activeBuild.label}{' '}
                      <span className="font-normal text-slate-500 dark:text-slate-400">
                        · {activeBuild.authorTeam ? `${activeBuild.author} (${activeBuild.authorTeam})` : activeBuild.author}
                      </span>
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {activeBuild.description}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-4 sm:gap-5 shrink-0 font-mono-tabular text-xs">
                    {activeBuild.buildId !== undefined && (
                      <div className="flex items-center gap-2 pr-1">
                        <div>
                          <p className="text-slate-500 dark:text-slate-400">ID da Build</p>
                          <p className="text-sm font-bold text-slate-900 dark:text-white">
                            #{activeBuild.buildId}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopyBuildId(activeBuild.buildId!)}
                          title="Copiar ID oficial da build para importar no Deadlock"
                          aria-label={`Copiar ID da build ${activeBuild.buildId}`}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-sans font-semibold transition-colors whitespace-nowrap ${
                            copiedBuildId === activeBuild.buildId
                              ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                              : 'surface-card text-slate-700 dark:text-slate-200 hover:border-[var(--game-accent)] hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          {copiedBuildId === activeBuild.buildId ? (
                            <>
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Copiado!</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Copiar ID</span>
                            </>
                          )}
                        </button>
                      </div>
                    )}
                    {activeBuild.winRate !== undefined && (
                      <div>
                        <p className="text-slate-500 dark:text-slate-400">Winrate</p>
                        <p className="text-sm font-bold text-emerald-600 dark:text-emerald-400">
                          {activeBuild.winRate.toFixed(1)}%
                        </p>
                      </div>
                    )}
                    {activeBuild.matches !== undefined && activeBuild.matches > 0 && (
                      <div>
                        <p className="text-slate-500 dark:text-slate-400">Partidas</p>
                        <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          {activeBuild.matches.toLocaleString('pt-BR')}
                        </p>
                      </div>
                    )}
                    <div>
                      <p className="text-slate-500 dark:text-slate-400">Custo Total</p>
                      <p className="text-sm font-bold text-amber-600 dark:text-amber-400 inline-flex items-center gap-1">
                        <Coins className="h-3.5 w-3.5" />
                        {activeBuild.totalCost.toLocaleString('pt-BR')} {game.resourceUnit}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Build Progression Stages with Official Item Icons & Hover Tooltips */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
                  {activeBuild.stages.map((stage, sIdx) => (
                    <div
                      key={`${stage.stageName}-${sIdx}`}
                      className="surface-alt rounded-lg border p-4 space-y-3 flex flex-col"
                    >
                      <div className="flex items-center justify-between">
                        <h4 className="font-display text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                          {stage.stageName}
                        </h4>
                        <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                          {stage.items.length} itens
                        </span>
                      </div>

                      <ul className="space-y-2.5 flex-1">
                        {stage.items.map((item, iIdx) => (
                          <li
                            key={`${item.id}-${iIdx}`}
                            className="flex items-center justify-between gap-2.5"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <ItemIconSlot
                                gameId={game.id}
                                item={{
                                  name: item.name,
                                  officialId: item.id,
                                  iconUrl: item.iconUrl,
                                  cost: item.cost,
                                  category:
                                    item.category === 'Arma' ||
                                    item.category === 'Vitalidade' ||
                                    item.category === 'Espírito'
                                      ? item.category
                                      : undefined,
                                }}
                                catalogItem={
                                  catalogItemMap.get(String(item.id)) ||
                                  catalogItemMap.get(item.name.toLowerCase())
                                }
                                ddragonVersion={ddragonVersion}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-snug break-words">
                                  {item.name}
                                </p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {item.category}
                                </p>
                              </div>
                            </div>
                            <span className="font-mono-tabular text-xs font-medium text-amber-600 dark:text-amber-400 shrink-0">
                              {item.cost.toLocaleString('pt-BR')}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>

                {/* COMPACT AUTHENTIC 2026 RUNES REFORGED PAGE (LoL) */}
                {activeBuild.runes && (
                  <CompactHeroRunePage runes={activeBuild.runes} runeTrees={runeTrees} />
                )}

                {activeBuild.abilityOrder && activeBuild.abilityOrder.length > 0 && (() => {
                  const isLol = game.id === 'lol';
                  const rowKeys = isLol ? ['Q', 'W', 'E', 'R'] : ['1', '2', '3', '4'];
                  const normalizeKey = (k: string) => {
                    const clean = k.trim().toUpperCase();
                    if (clean.startsWith('4')) return '4';
                    return clean.charAt(0);
                  };
                  const abilityBySlot = new Map<string, { name: string; iconUrl?: string; summary?: string }>();
                  for (const ab of detail?.abilities ?? []) {
                    const nk = normalizeKey(ab.key);
                    if (rowKeys.includes(nk)) {
                      abilityBySlot.set(nk, { name: ab.name, iconUrl: ab.iconUrl, summary: ab.summary });
                    }
                  }
                  const normalizedOrder = activeBuild.abilityOrder.map(normalizeKey);

                  return (
                    <div className="surface-alt rounded-lg border p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <h4 className="font-display text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                            <Zap className="h-3.5 w-3.5" style={{ color: 'var(--game-accent)' }} />
                            <span>Ordem de Evolução de Habilidades (Skill Path)</span>
                          </h4>
                          {detail?.realAbilityOrderMeta && (
                            <span className="font-mono-tabular text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                              {detail.realAbilityOrderMeta.winRate.toFixed(1)}% WR ({detail.realAbilityOrderMeta.matches.toLocaleString('pt-BR')} partidas)
                            </span>
                          )}
                        </div>
                        <div
                          className="inline-flex rounded-md border border-[var(--theme-border)] bg-[var(--theme-surface)] p-0.5 text-[11px]"
                          role="group"
                          aria-label="Modo de exibição do Skill Path"
                        >
                          <button
                            type="button"
                            onClick={() => setSkillPathMode('matrix')}
                            className={`px-2.5 py-1 rounded font-semibold transition-colors ${
                              skillPathMode === 'matrix'
                                ? 'text-white shadow-sm'
                                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                            }`}
                            style={
                              skillPathMode === 'matrix'
                                ? { backgroundColor: 'var(--game-accent)' }
                                : undefined
                            }
                          >
                            4 Linhas (Jogo)
                          </button>
                          <button
                            type="button"
                            onClick={() => setSkillPathMode('compact')}
                            className={`px-2.5 py-1 rounded font-semibold transition-colors ${
                              skillPathMode === 'compact'
                                ? 'text-white shadow-sm'
                                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                            }`}
                            style={
                              skillPathMode === 'compact'
                                ? { backgroundColor: 'var(--game-accent)' }
                                : undefined
                            }
                          >
                            1 Linha
                          </button>
                        </div>
                      </div>

                      {skillPathMode === 'matrix' ? (
                        <div className="overflow-x-auto pb-1">
                          <div className="min-w-[540px] space-y-1.5">
                            {/* Level Header Row */}
                            <div
                              className="grid items-center gap-1"
                              style={{
                                gridTemplateColumns: `minmax(150px, 190px) repeat(${normalizedOrder.length}, minmax(22px, 1fr))`,
                              }}
                            >
                              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 pl-1">
                                Habilidade / Nível
                              </span>
                              {normalizedOrder.map((_, lvlIdx) => (
                                <span
                                  key={`hdr-${lvlIdx}`}
                                  className="text-center font-mono-tabular text-[10px] font-semibold text-slate-500 dark:text-slate-400"
                                >
                                  {lvlIdx + 1}
                                </span>
                              ))}
                            </div>

                            {/* 4 Skill Rows (Q/W/E/R or 1/2/3/4) */}
                            {rowKeys.map((rk) => {
                              const abMeta = abilityBySlot.get(rk);
                              const isUltRow = rk === 'R' || rk === '4';
                              return (
                                <div
                                  key={`row-${rk}`}
                                  className="grid items-center gap-1"
                                  style={{
                                    gridTemplateColumns: `minmax(150px, 190px) repeat(${normalizedOrder.length}, minmax(22px, 1fr))`,
                                  }}
                                >
                                  <div
                                    className="flex items-center gap-2 pr-2 min-w-0"
                                    title={abMeta?.summary || abMeta?.name || `Habilidade ${rk}`}
                                  >
                                    {abMeta?.iconUrl ? (
                                      <img
                                        src={abMeta.iconUrl}
                                        alt={abMeta.name}
                                        referrerPolicy="no-referrer"
                                        className="h-6 w-6 rounded border border-[var(--theme-border)] bg-slate-900 object-cover shrink-0"
                                      />
                                    ) : (
                                      <span
                                        className="h-6 w-6 rounded border border-[var(--theme-border)] bg-[var(--theme-surface)] flex items-center justify-center font-display text-[11px] font-bold shrink-0"
                                        style={{ color: 'var(--game-accent)' }}
                                      >
                                        {rk}
                                      </span>
                                    )}
                                    <span className="font-mono-tabular text-[11px] font-bold shrink-0 text-slate-700 dark:text-slate-200">
                                      {rk}
                                    </span>
                                    <span className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                                      {abMeta?.name || (isUltRow ? 'Ultimate' : `Habilidade ${rk}`)}
                                    </span>
                                  </div>

                                  {normalizedOrder.map((pickedKey, lvlIdx) => {
                                    const active = pickedKey === rk;
                                    return (
                                      <div
                                        key={`cell-${rk}-${lvlIdx}`}
                                        title={
                                          active
                                            ? `Nível ${lvlIdx + 1}: evoluir ${rk}${abMeta?.name ? ` (${abMeta.name})` : ''}`
                                            : undefined
                                        }
                                        className={`h-6 rounded flex items-center justify-center font-mono-tabular text-[11px] font-bold border transition-colors ${
                                          active
                                            ? isUltRow
                                              ? 'border-amber-500 bg-amber-500/20 text-amber-700 dark:text-amber-300'
                                              : 'border-[var(--game-accent)] text-white shadow-xs'
                                            : 'border-[var(--theme-border)]/60 bg-[var(--theme-surface)]/50 text-transparent'
                                        }`}
                                        style={
                                          active && !isUltRow
                                            ? { backgroundColor: 'var(--game-accent)' }
                                            : undefined
                                        }
                                      >
                                        {active ? lvlIdx + 1 : '·'}
                                      </div>
                                    );
                                  })}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {normalizedOrder.map((key, idx) => {
                            const isUlt = key === 'R' || key === '4';
                            const abMeta = abilityBySlot.get(key);
                            return (
                              <div
                                key={`${key}-${idx}`}
                                title={abMeta?.name ? `Nível ${idx + 1}: [${key}] ${abMeta.name}` : `Nível ${idx + 1}: ${key}`}
                                className={`flex flex-col items-center justify-center w-9 py-1.5 rounded border text-center ${
                                  isUlt
                                    ? 'border-[var(--game-accent)] bg-[var(--game-accent-soft)]'
                                    : 'border-[var(--theme-border)] bg-[var(--theme-surface)]'
                                }`}
                              >
                                <span className="text-[10px] font-mono-tabular text-slate-500 dark:text-slate-400">
                                  {idx + 1}
                                </span>
                                <span className="font-display text-xs font-bold text-slate-900 dark:text-white">
                                  {key}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {detail?.builds && detail.builds.length > 0
                  ? 'Nenhuma build encontrada com esse filtro.'
                  : 'Nenhuma build ranqueada retornada pela API para este personagem no momento.'}
              </p>
            )}
          </section>

          {/* ABILITIES (WITH HOVER DAMAGE, SCALING & VIDEO SHOWCASE) + LEVEL-SCALED ATTRIBUTES */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            {/* Official Abilities */}
            <section className="xl:col-span-7 surface-card rounded-xl border p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Crosshair className="h-4 w-4" style={{ color: 'var(--game-accent)' }} />
                  <span>Habilidades ({detail?.abilities?.length ?? 0})</span>
                </h3>
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <Video className="h-3.5 w-3.5" style={{ color: 'var(--game-accent)' }} />
                  Passe o mouse ou clique para ver dano, escala da API{detail?.abilities?.some((a) => a.videoUrl) ? ' e vídeo' : ''}
                </span>
              </div>

              {detail?.abilities && detail.abilities.length > 0 ? (
                <div className="space-y-3">
                  {detail.abilities.map((ab, idx) => {
                    const isExpanded = hoveredAbilityIdx === idx || pinnedAbilityIdx === idx;
                    const showVideo = Boolean(ab.videoUrl) && isExpanded;
                    const hasStatsOrScaling =
                      (ab.stats && ab.stats.length > 0) ||
                      (ab.scalingNotes && ab.scalingNotes.length > 0);
                    const tiers =
                      ab.upgradeTiers && ab.upgradeTiers.length > 0
                        ? ab.upgradeTiers
                        : (ab.upgrades || []).map((u, uIdx) => ({
                            tier: uIdx + 1,
                            summary: u,
                            changes: [],
                          }));

                    return (
                      <article
                        key={`${ab.key}-${ab.name}-${idx}`}
                        onMouseEnter={() => setHoveredAbilityIdx(idx)}
                        onMouseLeave={() =>
                          setHoveredAbilityIdx((cur) => (cur === idx ? null : cur))
                        }
                        onClick={() =>
                          setPinnedAbilityIdx((cur) => (cur === idx ? null : idx))
                        }
                        className={`surface-alt rounded-lg border p-4 space-y-3 transition-colors cursor-pointer ${
                          isExpanded ? 'border-[var(--game-accent)] shadow-sm' : 'hover:border-[var(--game-accent)]/50'
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          {ab.iconUrl ? (
                            <img
                              src={ab.iconUrl}
                              alt={ab.name}
                              referrerPolicy="no-referrer"
                              className="h-11 w-11 rounded-md border border-[var(--theme-border)] bg-slate-900 object-cover shrink-0"
                            />
                          ) : (
                            <div className="h-11 w-11 rounded-md border border-[var(--theme-border)] bg-slate-900 flex items-center justify-center font-display text-sm font-bold text-white shrink-0">
                              {ab.key}
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug">
                                <span
                                  className="mr-1.5 font-mono-tabular"
                                  style={{ color: 'var(--game-accent)' }}
                                >
                                  [{ab.key}]
                                </span>
                                {ab.name}
                              </h4>
                              <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                                {ab.cooldown && <span>CD: {ab.cooldown}</span>}
                                {ab.cost && <span>Custo: {ab.cost}</span>}
                                {ab.range && <span>Alcance: {ab.range}</span>}
                                {(hasStatsOrScaling || ab.videoUrl) && (
                                  <button
                                    type="button"
                                    onClick={(ev) => {
                                      ev.stopPropagation();
                                      setPinnedAbilityIdx((cur) => (cur === idx ? null : idx));
                                    }}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--game-accent)]/40 text-[10px] font-semibold hover:bg-[var(--game-surface-tint)]"
                                    style={{ color: 'var(--game-accent)' }}
                                  >
                                    <Play className="h-2.5 w-2.5" />
                                    <span>
                                      {pinnedAbilityIdx === idx
                                        ? 'Fixado'
                                        : ab.videoUrl
                                          ? 'Detalhes & Vídeo'
                                          : 'Dano & Escala'}
                                    </span>
                                  </button>
                                )}
                              </div>
                            </div>
                            <p className="mt-1.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                              {ab.summary}
                            </p>
                          </div>
                        </div>

                        {/* Interactive Hover / Pinned Telemetry Drawer: Damage, Stats, Scaling & Video */}
                        {isExpanded && (hasStatsOrScaling || (showVideo && ab.videoUrl && !failedVideos[ab.videoUrl])) && (
                          <div className="pt-2.5 border-t border-[var(--game-accent)]/30 space-y-3">
                            {ab.stats && ab.stats.length > 0 && (
                              <div className="space-y-1.5">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                  Dano, Efeitos e Parâmetros da API
                                </p>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                  {ab.stats.map((st, stIdx) => (
                                    <div
                                      key={`${st.label}-${stIdx}`}
                                      className="flex items-start justify-between gap-2 px-2.5 py-1.5 rounded bg-[var(--theme-surface)] border border-[var(--theme-border)] text-[11px]"
                                    >
                                      <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 min-w-0 leading-snug">
                                        {st.iconUrl && (
                                          <img
                                            src={st.iconUrl}
                                            alt=""
                                            referrerPolicy="no-referrer"
                                            className="h-3.5 w-3.5 object-contain shrink-0 opacity-85"
                                          />
                                        )}
                                        <span className="break-words">{st.label}</span>
                                      </span>
                                      <div className="font-mono-tabular text-right shrink-0 leading-snug">
                                        <p className="font-bold text-slate-900 dark:text-white">
                                          {st.value}
                                        </p>
                                        {st.scaling && (
                                          <p
                                            className="text-[10px] font-semibold"
                                            style={{ color: 'var(--game-accent)' }}
                                          >
                                            {st.scaling}
                                          </p>
                                        )}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                            {ab.scalingNotes && ab.scalingNotes.length > 0 && (
                              <div className="space-y-1">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                  Escalonamento
                                </p>
                                <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] font-medium" style={{ color: 'var(--game-accent)' }}>
                                  {ab.scalingNotes.map((note, nIdx) => (
                                    <span key={nIdx}>• {note}</span>
                                  ))}
                                </div>
                              </div>
                            )}

                            {showVideo && ab.videoUrl && !failedVideos[ab.videoUrl] && (
                              <div className="rounded-lg overflow-hidden border border-[var(--game-accent)]/50 bg-black aspect-video max-h-60">
                                <video
                                  key={ab.videoUrl}
                                  src={ab.videoUrl}
                                  autoPlay
                                  muted
                                  loop
                                  playsInline
                                  onError={() =>
                                    setFailedVideos((prev) => ({ ...prev, [ab.videoUrl!]: true }))
                                  }
                                  className="w-full h-full object-cover"
                                />
                              </div>
                            )}
                          </div>
                        )}

                        {/* Guaranteed T1 / T2 / T3 Ability Upgrades (Deadlock) */}
                        {tiers.length > 0 && (
                          <div className="pt-2.5 border-t border-[var(--theme-border)] grid grid-cols-1 sm:grid-cols-3 gap-2">
                            {tiers.map((ut) => (
                              <div
                                key={`tier-${ut.tier}`}
                                className="px-2.5 py-2 rounded bg-[var(--theme-surface)] border border-[var(--theme-border)] text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed space-y-1"
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <span
                                    className="font-mono-tabular font-bold text-[11px]"
                                    style={{ color: 'var(--game-accent)' }}
                                  >
                                    T{ut.tier}
                                  </span>
                                  <span className="font-mono-tabular text-[10px] text-slate-400">
                                    {ut.tier === 1 ? '1 PA' : ut.tier === 2 ? '2 PA' : '5 PA'}
                                  </span>
                                </div>
                                <p className="text-slate-700 dark:text-slate-200">{ut.summary}</p>
                                {ut.changes.length > 0 && ut.summary !== ut.changes.join(' · ') && (
                                  <p className="font-mono-tabular text-[10px] text-emerald-600 dark:text-emerald-400">
                                    {ut.changes.join(' · ')}
                                  </p>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Habilidades detalhadas indisponíveis no momento.
                </p>
              )}
            </section>

            {/* Full Base Stats with Interactive Level/Boon Scaler + Matchups */}
            <div className="xl:col-span-5 space-y-6">
              <section className="surface-card rounded-xl border p-5 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <Shield className="h-4 w-4" style={{ color: 'var(--game-accent)' }} />
                    <span>Atributos por Nível</span>
                  </h3>
                  <span className="font-mono-tabular text-xs font-bold text-slate-900 dark:text-white">
                    {game.id === 'deadlock' ? `Boon ${champLevel}` : `Nível ${champLevel}`}
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  <label
                    htmlFor="hero-level-slider"
                    className="text-xs text-slate-500 dark:text-slate-400 shrink-0"
                  >
                    {game.id === 'deadlock' ? `Escala Nv 1–${maxLevel}` : `Escala Nv 1–${maxLevel}`}
                  </label>
                  <input
                    id="hero-level-slider"
                    type="range"
                    min={1}
                    max={maxLevel}
                    value={champLevel}
                    onChange={(e) => setChampLevel(Number(e.target.value))}
                    className="flex-1 accent-[var(--game-accent)] cursor-pointer"
                  />
                </div>

                {/* Official Playstyle Profile Bars (LoL) */}
                {detail?.playstyleInfo && (
                  <div className="surface-alt rounded-lg border p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        Perfil Tático
                      </span>
                      {detail.tacticalInfo && (
                        <span className="text-slate-500 dark:text-slate-400">
                          {detail.tacticalInfo.damageType} · {detail.tacticalInfo.attackType}
                        </span>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      {(
                        [
                          { label: 'Dano', val: detail.playstyleInfo.damage },
                          { label: 'Durabilidade', val: detail.playstyleInfo.durability },
                          { label: 'Controle de Grupo', val: detail.playstyleInfo.crowdControl },
                          { label: 'Mobilidade', val: detail.playstyleInfo.mobility },
                          { label: 'Utilidade', val: detail.playstyleInfo.utility },
                        ] as const
                      ).map((row) => (
                        <div key={row.label} className="grid grid-cols-12 items-center gap-2 text-[11px]">
                          <span className="col-span-5 text-slate-600 dark:text-slate-300">
                            {row.label}
                          </span>
                          <div className="col-span-5 flex items-center gap-1">
                            {[1, 2, 3].map((step) => (
                              <span
                                key={step}
                                className="h-1.5 flex-1 rounded-xs"
                                style={{
                                  backgroundColor:
                                    step <= row.val ? 'var(--game-accent)' : 'rgba(148,163,184,0.22)',
                                }}
                              />
                            ))}
                          </div>
                          <span className="col-span-2 text-right font-mono-tabular font-semibold text-slate-800 dark:text-slate-200">
                            {row.val}/3
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {scaledStats && (
                  <dl className="grid grid-cols-2 gap-2.5 text-xs">
                    {scaledStats.hp !== undefined && (
                      <div className="surface-alt p-2.5 rounded-lg border">
                        <dt className="text-slate-500 dark:text-slate-400">Vida Máxima</dt>
                        <dd className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                          {scaledStats.hp}
                          {scaledStats.isDeadlock && scaledStats.hpPerLevel ? (
                            <span className="text-[11px] font-normal text-emerald-500 ml-1">
                              (+{scaledStats.hpPerLevel}/nv)
                            </span>
                          ) : null}
                        </dd>
                      </div>
                    )}
                    {!scaledStats.isDeadlock && scaledStats.mp !== undefined && scaledStats.mp > 0 && (
                      <div className="surface-alt p-2.5 rounded-lg border">
                        <dt className="text-slate-500 dark:text-slate-400">
                          {scaledStats.partype || 'Mana / Energia'}
                        </dt>
                        <dd className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                          {scaledStats.mp}
                        </dd>
                      </div>
                    )}
                    {!scaledStats.isDeadlock && scaledStats.ad !== undefined && (
                      <div className="surface-alt p-2.5 rounded-lg border">
                        <dt className="text-slate-500 dark:text-slate-400">Dano de Ataque</dt>
                        <dd className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                          {scaledStats.ad}
                        </dd>
                      </div>
                    )}
                    {!scaledStats.isDeadlock && scaledStats.armor !== undefined && (
                      <div className="surface-alt p-2.5 rounded-lg border">
                        <dt className="text-slate-500 dark:text-slate-400">Armadura</dt>
                        <dd className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                          {scaledStats.armor}
                        </dd>
                      </div>
                    )}
                    {!scaledStats.isDeadlock && scaledStats.mr !== undefined && (
                      <div className="surface-alt p-2.5 rounded-lg border">
                        <dt className="text-slate-500 dark:text-slate-400">Resist. Mágica</dt>
                        <dd className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                          {scaledStats.mr}
                        </dd>
                      </div>
                    )}
                    {scaledStats.isDeadlock && scaledStats.bulletDamage !== undefined && (
                      <div className="surface-alt p-2.5 rounded-lg border">
                        <dt className="text-slate-500 dark:text-slate-400">Dano por Bala</dt>
                        <dd className="font-mono-tabular text-sm font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                          {scaledStats.bulletDamage}
                        </dd>
                      </div>
                    )}
                    {scaledStats.isDeadlock && scaledStats.spiritPowerBonus > 0 && (
                      <div className="surface-alt p-2.5 rounded-lg border">
                        <dt className="text-slate-500 dark:text-slate-400">Espírito (Boon)</dt>
                        <dd className="font-mono-tabular text-sm font-bold text-violet-500 dark:text-violet-400 mt-0.5">
                          +{scaledStats.spiritPowerBonus}
                        </dd>
                      </div>
                    )}
                    {scaledStats.isDeadlock && scaledStats.bulletResistPct > 0 && (
                      <div className="surface-alt p-2.5 rounded-lg border">
                        <dt className="text-slate-500 dark:text-slate-400">Resist. a Balas</dt>
                        <dd className="font-mono-tabular text-sm font-bold text-amber-600 dark:text-amber-400 mt-0.5">
                          +{scaledStats.bulletResistPct}%
                        </dd>
                      </div>
                    )}
                    {scaledStats.isDeadlock && scaledStats.spiritResistPct > 0 && (
                      <div className="surface-alt p-2.5 rounded-lg border">
                        <dt className="text-slate-500 dark:text-slate-400">Resist. Espiritual</dt>
                        <dd className="font-mono-tabular text-sm font-bold text-sky-500 dark:text-sky-400 mt-0.5">
                          +{scaledStats.spiritResistPct}%
                        </dd>
                      </div>
                    )}
                    {scaledStats.moveSpeed !== undefined && (
                      <div className="surface-alt p-2.5 rounded-lg border">
                        <dt className="text-slate-500 dark:text-slate-400">Vel. Movimento</dt>
                        <dd className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                          {scaledStats.moveSpeed}
                        </dd>
                      </div>
                    )}
                    {scaledStats.isDeadlock && scaledStats.sprintSpeed !== undefined && (
                      <div className="surface-alt p-2.5 rounded-lg border">
                        <dt className="text-slate-500 dark:text-slate-400">Vel. Sprint</dt>
                        <dd className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                          {scaledStats.sprintSpeed}
                        </dd>
                      </div>
                    )}
                    {scaledStats.isDeadlock && scaledStats.stamina !== undefined && (
                      <div className="surface-alt p-2.5 rounded-lg border">
                        <dt className="text-slate-500 dark:text-slate-400">Stamina</dt>
                        <dd className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                          {scaledStats.stamina}
                        </dd>
                      </div>
                    )}
                    {!scaledStats.isDeadlock && scaledStats.attackRange !== undefined && (
                      <div className="surface-alt p-2.5 rounded-lg border">
                        <dt className="text-slate-500 dark:text-slate-400">Alcance</dt>
                        <dd className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                          {scaledStats.attackRange}
                        </dd>
                      </div>
                    )}
                    {!scaledStats.isDeadlock && scaledStats.attackSpeed !== undefined && (
                      <div className="surface-alt p-2.5 rounded-lg border">
                        <dt className="text-slate-500 dark:text-slate-400">Vel. Ataque</dt>
                        <dd className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                          {scaledStats.attackSpeed}
                        </dd>
                      </div>
                    )}
                    {scaledStats.hpRegen !== undefined && (
                      <div className="surface-alt p-2.5 rounded-lg border">
                        <dt className="text-slate-500 dark:text-slate-400">Regen. de Vida</dt>
                        <dd className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                          {scaledStats.hpRegen}
                        </dd>
                      </div>
                    )}
                    {!scaledStats.isDeadlock && scaledStats.mpRegen !== undefined && (
                      <div className="surface-alt p-2.5 rounded-lg border">
                        <dt className="text-slate-500 dark:text-slate-400">Regen. Recurso</dt>
                        <dd className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                          {scaledStats.mpRegen}
                        </dd>
                      </div>
                    )}
                    {scaledStats.isDeadlock && scaledStats.lightMelee !== undefined && (
                      <div className="surface-alt p-2.5 rounded-lg border">
                        <dt className="text-slate-500 dark:text-slate-400">Melee Leve / Pesado</dt>
                        <dd className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                          {scaledStats.lightMelee} / {scaledStats.heavyMelee ?? '—'}
                        </dd>
                      </div>
                    )}
                    {scaledStats.difficulty !== undefined && (
                      <div className="surface-alt p-2.5 rounded-lg border">
                        <dt className="text-slate-500 dark:text-slate-400">Complexidade</dt>
                        <dd className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                          {scaledStats.difficulty} / {game.id === 'lol' ? 10 : 3}
                        </dd>
                      </div>
                    )}
                  </dl>
                )}
              </section>

              {/* Counters & Synergies */}
              {((detail?.counters?.length ?? 0) > 0 || (detail?.synergies?.length ?? 0) > 0) && (
                <section className="surface-card rounded-xl border p-5 space-y-4">
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <Swords className="h-4 w-4" style={{ color: 'var(--game-accent)' }} />
                    <span>
                      {(detail?.synergies?.length ?? 0) > 0
                        ? 'Counters & Sinergias'
                        : 'Matchups Difíceis (Counters)'}
                    </span>
                  </h3>

                  {detail?.counters && detail.counters.length > 0 && (
                    <div className="space-y-2">
                      {(detail?.synergies?.length ?? 0) > 0 && (
                        <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                          Matchups Difíceis (Counters)
                        </p>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {detail.counters.map((c) => (
                          <button
                            key={c.heroId}
                            type="button"
                            onClick={() => handleJumpHeroByIdOrName(c.heroId, c.name)}
                            className="surface-alt p-2.5 rounded-lg border flex items-center gap-2.5 text-left hover:border-rose-400 transition-colors"
                          >
                            <HeroPortrait
                              gameId={game.id}
                              assetKey={c.name}
                              name={c.name}
                              portraitUrl={c.portraitUrl}
                              ddragonVersion={ddragonVersion}
                              size="xs"
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-snug break-words">
                                {c.name}
                              </p>
                              <p className="text-[11px] font-mono-tabular text-rose-600 dark:text-rose-400">
                                {c.winRate.toFixed(1)}% WR
                                {c.matches > 0 && (
                                  <span className="text-slate-500 dark:text-slate-400 font-normal">
                                    {' '}
                                    · {c.matches.toLocaleString('pt-BR')}j
                                  </span>
                                )}
                              </p>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {detail?.synergies && detail.synergies.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-[var(--theme-border)]">
                      <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                        Melhores Sinergias de Time
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {detail.synergies.map((s) => (
                          <button
                            key={s.heroId}
                            type="button"
                            onClick={() => handleJumpHeroByIdOrName(s.heroId, s.name)}
                            className="surface-alt p-2.5 rounded-lg border flex items-center gap-2.5 text-left hover:border-emerald-400 transition-colors"
                          >
                            <HeroPortrait
                              gameId={game.id}
                              assetKey={s.name}
                              name={s.name}
                              portraitUrl={s.portraitUrl}
                              ddragonVersion={ddragonVersion}
                              size="xs"
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-snug break-words">
                                {s.name}
                              </p>
                              <p className="text-[11px] font-mono-tabular text-emerald-600 dark:text-emerald-400">
                                {s.winRate.toFixed(1)}% WR
                                {s.matches > 0 && (
                                  <span className="text-slate-500 dark:text-slate-400 font-normal">
                                    {' '}
                                    · {s.matches.toLocaleString('pt-BR')}j
                                  </span>
                                )}
                              </p>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </section>
              )}
            </div>
          </div>

          {/* LORE, TIPS & OFFICIAL GALLERY (Aligned bottom-to-bottom via items-stretch) */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
            <section className="xl:col-span-6 surface-card rounded-xl border p-5 sm:p-6 space-y-4 flex flex-col">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <BookOpen className="h-4 w-4" style={{ color: 'var(--game-accent)' }} />
                <span>Lore, Dicas & Estilo de Jogo</span>
              </h3>
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {detail?.lore || 'Lore oficial disponível ao carregar os detalhes do personagem.'}
              </p>

              {detail?.playstyle && (
                <div className="surface-alt rounded-lg border p-3.5 space-y-1">
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Estilo de Jogo
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {detail.playstyle}
                  </p>
                </div>
              )}

              {resolvedTips.allyTips.length > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-[var(--theme-border)]">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      Dicas jogando com {hero.name}
                    </p>
                    <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                      {resolvedTips.hasOfficialTips ? 'Oficial + Tática' : 'Análise Tática'}
                    </span>
                  </div>
                  <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300 list-disc pl-4 leading-relaxed">
                    {resolvedTips.allyTips.map((t, idx) => (
                      <li key={idx}>{t}</li>
                    ))}
                  </ul>
                </div>
              )}

              {resolvedTips.enemyTips.length > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-[var(--theme-border)]">
                  <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                    Dicas jogando contra {hero.name}
                  </p>
                  <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300 list-disc pl-4 leading-relaxed">
                    {resolvedTips.enemyTips.map((t, idx) => (
                      <li key={idx}>{t}</li>
                    ))}
                  </ul>
                </div>
              )}
            </section>

            {/* Official Skins / Cards / Model Art Gallery */}
            {detail?.gallery && detail.gallery.length > 0 && (
              <section className="xl:col-span-6 surface-card rounded-xl border p-5 sm:p-6 space-y-4 flex flex-col justify-between">
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <Images className="h-4 w-4" style={{ color: 'var(--game-accent)' }} />
                      <span>
                        {game.id === 'lol'
                          ? `Galeria de Skins (${detail.gallery.length})`
                          : `Artes & Modelos (${detail.gallery.length})`}
                      </span>
                    </h3>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {detail.gallery[activeGalleryIdx]?.label}
                    </span>
                  </div>

                  <div className="rounded-lg overflow-hidden border border-[var(--theme-border)] bg-slate-950 aspect-video flex items-center justify-center">
                    <img
                      src={detail.gallery[activeGalleryIdx]?.imageUrl}
                      alt={detail.gallery[activeGalleryIdx]?.label ?? hero.name}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-contain"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {detail.gallery.map((item, idx) => (
                    <button
                      key={`${item.label}-${idx}`}
                      type="button"
                      onClick={() => setActiveGalleryIdx(idx)}
                      className={`shrink-0 w-24 rounded-md overflow-hidden border-2 transition-all text-left ${
                        activeGalleryIdx === idx
                          ? 'border-[var(--game-accent)]'
                          : 'border-transparent opacity-70 hover:opacity-100'
                      }`}
                    >
                      <div className="h-14 w-full bg-slate-950">
                        <img
                          src={item.imageUrl}
                          alt={item.label}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      </div>
                      <p className="px-1.5 py-1 text-[10px] truncate text-slate-700 dark:text-slate-300 bg-[var(--theme-surface-alt)]">
                        {item.label}
                      </p>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
