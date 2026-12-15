import { memo, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  Newspaper,
  ScrollText,
  SlidersHorizontal,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { extractPatchStatChanges, parsePatchBalanceChanges } from '../lib/analytics';
import type {
  GameAdapter,
  GameNewsItem,
  LiveGameCatalog,
  LivePatchDetail,
  LiveSyncResult,
  PatchBalanceItem,
  TierEntry,
} from '../lib/types';
import { HeroPortrait } from './GameAssets';

interface PatchNotesViewProps {
  game: GameAdapter;
  liveCatalog: LiveGameCatalog | null;
  liveSync: LiveSyncResult | null;
}

const PATCHES_PER_PAGE = 5;
const NEWS_PER_PAGE = 5;

function getFallbackOfficialPatchUrl(gameId: string): string {
  if (gameId === 'lol') {
    return 'https://www.leagueoflegends.com/pt-br/news/tags/patch-notes/';
  }
  return 'https://store.steampowered.com/news/app/1422450';
}

export const PatchNotesView = memo(function PatchNotesView({ game, liveCatalog, liveSync }: PatchNotesViewProps) {
  const [patchPage, setPatchPage] = useState(1);
  const [newsPage, setNewsPage] = useState(1);
  const [expandedPatchId, setExpandedPatchId] = useState<string | null>(null);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setPatchPage(1);
    setNewsPage(1);
    setExpandedPatchId(null);
    setExpandedGroups({});
  }, [game.id]);

  const roster: TierEntry[] = useMemo(
    () => (liveCatalog?.heroes?.length ? liveCatalog.heroes : game.tierList),
    [liveCatalog?.heroes, game.tierList]
  );

  const heroNames = useMemo(() => roster.map((h) => h.name), [roster]);

  const heroByName = useMemo(() => {
    const map = new Map<string, TierEntry>();
    for (const h of roster) {
      map.set(h.name.toLowerCase(), h);
      map.set(h.assetKey.toLowerCase(), h);
    }
    return map;
  }, [roster]);

  const patches: LivePatchDetail[] = useMemo(() => {
    if (liveCatalog?.patches && liveCatalog.patches.length > 0) {
      return liveCatalog.patches;
    }
    return game.patchNotes.map((p, idx) => ({
      id: `fallback-${idx}`,
      version: p.version,
      dateLabel: p.dateLabel,
      headline: p.headline,
      highlights: p.changes.map((c) => `${c.target} (${c.category}): ${c.summary} [${c.delta}]`),
      url: getFallbackOfficialPatchUrl(game.id),
    }));
  }, [liveCatalog?.patches, game.patchNotes, game.id]);

  const newsFeed: GameNewsItem[] = useMemo(() => {
    if (liveCatalog?.news && liveCatalog.news.length > 0) return liveCatalog.news;
    if (liveSync?.officialNews && liveSync.officialNews.length > 0) return liveSync.officialNews;
    return game.news;
  }, [liveCatalog?.news, liveSync?.officialNews, game.news]);

  const totalPatchPages = Math.max(1, Math.ceil(patches.length / PATCHES_PER_PAGE));
  const safePatchPage = Math.min(patchPage, totalPatchPages);
  const visiblePatches = useMemo(
    () =>
      patches.slice(
        (safePatchPage - 1) * PATCHES_PER_PAGE,
        safePatchPage * PATCHES_PER_PAGE
      ),
    [patches, safePatchPage]
  );

  const visiblePatchBreakdowns = useMemo(() => {
    const map = new Map<
      string,
      {
        buffs: PatchBalanceItem[];
        nerfs: PatchBalanceItem[];
        adjustments: PatchBalanceItem[];
        systemChanges: string[];
      }
    >();
    for (const patch of visiblePatches) {
      const hasServerBreakdown =
        patch.balanceBreakdown &&
        patch.balanceBreakdown.buffs.length +
          patch.balanceBreakdown.nerfs.length +
          patch.balanceBreakdown.adjustments.length +
          patch.balanceBreakdown.systemChanges.length >
          0;
      map.set(
        patch.id,
        hasServerBreakdown
          ? {
              buffs: patch.balanceBreakdown!.buffs,
              nerfs: patch.balanceBreakdown!.nerfs,
              adjustments: patch.balanceBreakdown!.adjustments,
              systemChanges: patch.balanceBreakdown!.systemChanges,
            }
          : parsePatchBalanceChanges(patch.highlights, heroNames)
      );
    }
    return map;
  }, [visiblePatches, heroNames]);

  const totalNewsPages = Math.max(1, Math.ceil(newsFeed.length / NEWS_PER_PAGE));
  const safeNewsPage = Math.min(newsPage, totalNewsPages);
  const visibleNews = useMemo(
    () =>
      newsFeed.slice(
        (safeNewsPage - 1) * NEWS_PER_PAGE,
        safeNewsPage * NEWS_PER_PAGE
      ),
    [newsFeed, safeNewsPage]
  );

  const ddragonVersion = liveCatalog?.fullVersion ?? liveSync?.fullVersion ?? game.ddragonVersion;

  const BALANCE_PREVIEW_LIMIT = 5;

  const renderBalanceGroup = (
    patchId: string,
    title: string,
    items: PatchBalanceItem[],
    tone: 'buff' | 'nerf' | 'adjust'
  ) => {
    if (items.length === 0) return null;

    const groupKey = `${patchId}:${tone}`;
    const isGroupExpanded = Boolean(expandedGroups[groupKey]);
    const visibleItems = isGroupExpanded ? items : items.slice(0, BALANCE_PREVIEW_LIMIT);
    const remaining = items.length - visibleItems.length;

    const toneStyles =
      tone === 'buff'
        ? {
            heading: 'text-emerald-600 dark:text-emerald-400',
            border: 'border-emerald-500/25 bg-emerald-500/[0.06]',
            Icon: TrendingUp,
          }
        : tone === 'nerf'
          ? {
              heading: 'text-rose-600 dark:text-rose-400',
              border: 'border-rose-500/25 bg-rose-500/[0.06]',
              Icon: TrendingDown,
            }
          : {
              heading: 'text-amber-600 dark:text-amber-400',
              border: 'border-amber-500/25 bg-amber-500/[0.06]',
              Icon: SlidersHorizontal,
            };

    const ToneIcon = toneStyles.Icon;

    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className={`flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider ${toneStyles.heading}`}>
            <ToneIcon className="h-3.5 w-3.5 shrink-0" />
            <span>
              {title} ({items.length})
            </span>
          </div>
          {items.length > BALANCE_PREVIEW_LIMIT && (
            <button
              type="button"
              onClick={() =>
                setExpandedGroups((prev) => ({ ...prev, [groupKey]: !prev[groupKey] }))
              }
              className="text-[11px] font-semibold hover:underline"
              style={{ color: 'var(--game-accent)' }}
            >
              {isGroupExpanded ? 'Mostrar menos' : `Ver todos (${items.length})`}
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 gap-2">
          {visibleItems.map((item, idx) => {
            const matchedHero = heroByName.get(item.target.toLowerCase());
            const statChanges =
              item.statChanges && item.statChanges.length > 0
                ? item.statChanges
                : extractPatchStatChanges(item.summary, item.direction);

            return (
              <div
                key={`${item.target}-${idx}`}
                className={`rounded-lg border px-3 py-2.5 flex items-start gap-2.5 ${toneStyles.border}`}
              >
                {matchedHero && (
                  <div className="shrink-0 mt-0.5">
                    <HeroPortrait
                      gameId={game.id}
                      assetKey={matchedHero.assetKey}
                      name={matchedHero.name}
                      portraitUrl={matchedHero.portraitUrl}
                      ddragonVersion={ddragonVersion}
                      size="xs"
                      hue={matchedHero.avatarHue}
                    />
                  </div>
                )}
                <div className="min-w-0 flex-1 space-y-1.5">
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                    {item.target}
                  </p>
                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed break-words">
                    {item.summary}
                  </p>

                  {statChanges.length > 0 && (
                    <div
                      data-testid="patch-stat-diffs"
                      className="pt-1 space-y-1 border-t border-[var(--theme-border)]/50"
                    >
                      {statChanges.map((sc, scIdx) => {
                        const isPositive = sc.direction === 'buff';
                        const isNegative = sc.direction === 'nerf';
                        const valueTone = isPositive
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : isNegative
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-amber-600 dark:text-amber-400';

                        return (
                          <div
                            key={`${sc.statLabel}-${scIdx}`}
                            className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 rounded-md bg-[var(--theme-surface)]/80 px-2.5 py-1 text-[11px]"
                          >
                            <span className="font-medium text-slate-700 dark:text-slate-200">
                              {sc.statLabel}
                            </span>
                            <div className="inline-flex items-center gap-1.5 font-mono-tabular">
                              {sc.before && sc.after ? (
                                <>
                                  <span className="text-slate-400 dark:text-slate-500 line-through">
                                    {sc.before}
                                  </span>
                                  <ArrowRight className="h-3 w-3 text-slate-400 shrink-0" />
                                  <span className={`font-bold ${valueTone}`}>{sc.after}</span>
                                  {sc.deltaLabel && (
                                    <span className={`text-[10px] font-semibold ${valueTone}`}>
                                      ({sc.deltaLabel})
                                    </span>
                                  )}
                                </>
                              ) : sc.deltaLabel ? (
                                <span className={`font-bold ${valueTone}`}>{sc.deltaLabel}</span>
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        {remaining > 0 && (
          <button
            type="button"
            onClick={() => setExpandedGroups((prev) => ({ ...prev, [groupKey]: true }))}
            className="w-full py-1.5 rounded-md border border-dashed border-[var(--theme-border)] text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:border-[var(--game-accent)] hover:text-[var(--game-accent)] transition-colors"
          >
            + Mostrar mais {remaining} {title.toLowerCase()}
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
      {/* LEFT COLUMN: Equal-height Patches Card with pinned bottom pagination */}
      <section className="xl:col-span-7 flex flex-col">
        <div className="surface-card rounded-xl border flex flex-col flex-1 h-full overflow-hidden">
          {/* Header */}
          <div className="px-5 py-4 border-b border-[var(--theme-border)] flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <ScrollText className="h-4 w-4 shrink-0" style={{ color: 'var(--game-accent)' }} />
                <span>Histórico Oficial de Patches ({patches.length})</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Mudanças de balanceamento separadas por Buffs, Nerfs, Ajustes e Sistema
              </p>
            </div>
            <span className="font-mono-tabular text-xs font-semibold px-2.5 py-1 rounded-md border border-[var(--theme-border)] bg-[var(--theme-surface-alt)] text-slate-700 dark:text-slate-200 shrink-0">
              Patch {liveCatalog?.patch ?? liveSync?.patch ?? game.patch}
            </span>
          </div>

          {/* Patches List (stretches to match right column height) */}
          <div className="flex-1 divide-y divide-[var(--theme-border)]">
            {visiblePatches.map((patch, idx) => {
              const isExpanded =
                expandedPatchId === patch.id ||
                (expandedPatchId === null && idx === 0 && safePatchPage === 1);

              const computedBreakdown = visiblePatchBreakdowns.get(patch.id) ?? {
                buffs: [],
                nerfs: [],
                adjustments: [],
                systemChanges: [],
              };

              const officialUrl = patch.url || getFallbackOfficialPatchUrl(game.id);

              return (
                <article key={patch.id} className="transition-colors">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedPatchId(isExpanded ? '__none__' : patch.id)
                    }
                    aria-expanded={isExpanded}
                    className="w-full px-5 py-4 text-left flex items-start justify-between gap-4 hover:bg-slate-500/5 transition-colors"
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <h3 className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 leading-snug">
                          {patch.version}
                        </h3>
                        <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                          {patch.dateLabel}
                        </span>
                        {patch.author && (
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            · {patch.author}
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed break-words">
                        {patch.headline}
                      </p>

                      {/* Quick balance summary counters */}
                      {(computedBreakdown.buffs.length > 0 ||
                        computedBreakdown.nerfs.length > 0 ||
                        computedBreakdown.adjustments.length > 0) && (
                        <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px] font-mono-tabular font-semibold">
                          {computedBreakdown.buffs.length > 0 && (
                            <span className="text-emerald-600 dark:text-emerald-400">
                              +{computedBreakdown.buffs.length} Buffs
                            </span>
                          )}
                          {computedBreakdown.nerfs.length > 0 && (
                            <span className="text-rose-600 dark:text-rose-400">
                              -{computedBreakdown.nerfs.length} Nerfs
                            </span>
                          )}
                          {computedBreakdown.adjustments.length > 0 && (
                            <span className="text-amber-600 dark:text-amber-400">
                              ~{computedBreakdown.adjustments.length} Ajustes
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <span className="text-slate-400 shrink-0 mt-1">
                      {isExpanded ? (
                        <ChevronUp className="h-4 w-4" />
                      ) : (
                        <ChevronDown className="h-4 w-4" />
                      )}
                    </span>
                  </button>

                  {isExpanded && (
                    <div className="animate-expand-in px-5 pb-5 pt-3 bg-[var(--theme-surface-alt)]/40 border-t border-[var(--theme-border)] space-y-4">
                      {renderBalanceGroup(patch.id, 'Buffados', computedBreakdown.buffs, 'buff')}
                      {renderBalanceGroup(patch.id, 'Nerfados', computedBreakdown.nerfs, 'nerf')}
                      {renderBalanceGroup(patch.id, 'Ajustados', computedBreakdown.adjustments, 'adjust')}

                      {computedBreakdown.systemChanges.length > 0 && (() => {
                        const sysKey = `${patch.id}:sys`;
                        const sysExpanded = Boolean(expandedGroups[sysKey]);
                        const visibleSys = sysExpanded
                          ? computedBreakdown.systemChanges
                          : computedBreakdown.systemChanges.slice(0, BALANCE_PREVIEW_LIMIT);
                        return (
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                Mudanças de Sistema & Destaques ({computedBreakdown.systemChanges.length})
                              </p>
                              {computedBreakdown.systemChanges.length > BALANCE_PREVIEW_LIMIT && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedGroups((prev) => ({ ...prev, [sysKey]: !prev[sysKey] }))
                                  }
                                  className="text-[11px] font-semibold hover:underline"
                                  style={{ color: 'var(--game-accent)' }}
                                >
                                  {sysExpanded
                                    ? 'Mostrar menos'
                                    : `Ver todos (${computedBreakdown.systemChanges.length})`}
                                </button>
                              )}
                            </div>
                            <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                              {visibleSys.map((line, lIdx) => (
                                <li key={lIdx} className="flex items-start gap-2">
                                  <span
                                    className="mt-1.5 h-1.5 w-1.5 rounded-full shrink-0"
                                    style={{ backgroundColor: 'var(--game-accent)' }}
                                    aria-hidden="true"
                                  />
                                  <span className="break-words">{line}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        );
                      })()}

                      {computedBreakdown.buffs.length === 0 &&
                        computedBreakdown.nerfs.length === 0 &&
                        computedBreakdown.adjustments.length === 0 &&
                        computedBreakdown.systemChanges.length === 0 && (
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Atualização oficial publicada para esta versão. Consulte o documento completo no link oficial abaixo.
                          </p>
                        )}

                      <div className="pt-3 border-t border-[var(--theme-border)] flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          Fonte oficial · {game.developer}
                        </span>
                        <a
                          href={officialUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-[var(--theme-border)] bg-[var(--theme-surface)] hover:border-[var(--game-accent)] transition-colors"
                          style={{ color: 'var(--game-accent)' }}
                        >
                          <span>Abrir nota oficial</span>
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>

          {/* Pinned Bottom Pagination Footer */}
          <div className="mt-auto px-5 py-3 border-t border-[var(--theme-border)] bg-[var(--theme-surface-alt)]/50 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
              Patches {patches.length === 0 ? 0 : (safePatchPage - 1) * PATCHES_PER_PAGE + 1}–
              {Math.min(safePatchPage * PATCHES_PER_PAGE, patches.length)} de {patches.length}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePatchPage <= 1}
                onClick={() => {
                  setPatchPage((p) => Math.max(1, p - 1));
                  setExpandedPatchId(null);
                }}
                className="surface-alt inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:border-[var(--game-accent)]"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>Anterior</span>
              </button>
              <span className="px-2 font-mono-tabular text-slate-600 dark:text-slate-300">
                {safePatchPage} / {totalPatchPages}
              </span>
              <button
                type="button"
                disabled={safePatchPage >= totalPatchPages}
                onClick={() => {
                  setPatchPage((p) => Math.min(totalPatchPages, p + 1));
                  setExpandedPatchId(null);
                }}
                className="surface-alt inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:border-[var(--game-accent)]"
              >
                <span>Próxima</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* RIGHT COLUMN: Equal-height Official News Card with pinned bottom pagination */}
      <aside className="xl:col-span-5 flex flex-col">
        <div className="surface-card rounded-xl border flex flex-col flex-1 h-full overflow-hidden">
          {/* Header */}
          <div className="px-5 py-4 border-b border-[var(--theme-border)] flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h3 className="font-display text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Newspaper className="h-4 w-4 shrink-0" style={{ color: 'var(--game-accent)' }} />
                <span>Notícias Oficiais ({newsFeed.length})</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Publicações e comunicados sincronizados em tempo real
              </p>
            </div>
          </div>

          {/* News List (stretches to match left column height) */}
          {visibleNews.length === 0 ? (
            <div className="flex-1 p-5 flex items-center justify-center">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Nenhuma notícia carregada no momento.
              </p>
            </div>
          ) : (
            <ul className="flex-1 divide-y divide-[var(--theme-border)]">
              {visibleNews.map((item) => {
                const targetUrl = item.url || getFallbackOfficialPatchUrl(game.id);
                return (
                  <li key={item.id} className="p-5 space-y-2 hover:bg-slate-500/[0.03] transition-colors">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-semibold uppercase tracking-wider" style={{ color: 'var(--game-accent)' }}>
                        {item.category}
                      </span>
                      <span className="font-mono-tabular">
                        {item.dateLabel} · {item.readTime}
                      </span>
                    </div>
                    <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug break-words">
                      <a
                        href={targetUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-start gap-1.5 hover:underline"
                      >
                        <span>{item.title}</span>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0 mt-0.5 text-slate-400" />
                      </a>
                    </h4>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed break-words">
                      {item.summary}
                    </p>
                    <div className="pt-1">
                      <a
                        href={targetUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-semibold hover:underline"
                        style={{ color: 'var(--game-accent)' }}
                      >
                        <span>Abrir matéria oficial</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {/* Pinned Bottom Pagination Footer (always aligned with Left Column footer) */}
          <div className="mt-auto px-5 py-3 border-t border-[var(--theme-border)] bg-[var(--theme-surface-alt)]/50 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
              Notícias {newsFeed.length === 0 ? 0 : (safeNewsPage - 1) * NEWS_PER_PAGE + 1}–
              {Math.min(safeNewsPage * NEWS_PER_PAGE, newsFeed.length)} de {newsFeed.length}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safeNewsPage <= 1}
                onClick={() => setNewsPage((p) => Math.max(1, p - 1))}
                className="surface-alt inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:border-[var(--game-accent)]"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>Anterior</span>
              </button>
              <span className="px-2 font-mono-tabular text-slate-600 dark:text-slate-300">
                {safeNewsPage} / {totalNewsPages}
              </span>
              <button
                type="button"
                disabled={safeNewsPage >= totalNewsPages}
                onClick={() => setNewsPage((p) => Math.min(totalNewsPages, p + 1))}
                className="surface-alt inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:border-[var(--game-accent)]"
              >
                <span>Próxima</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
});
