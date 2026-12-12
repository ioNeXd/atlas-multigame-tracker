import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Clock, Shield, Sparkles, Swords, Wind, Zap } from 'lucide-react';
import type { LiveHeroBuildGroup, RuneTreeInfo } from '../lib/types';

export interface RunePathTheme {
  accent: string;
  glow: string;
  bgDark: string;
  tagline: string;
}

export const RUNE_PATH_THEMES: Record<string, RunePathTheme> = {
  Precision: {
    accent: '#C8AA6E',
    glow: 'rgba(200, 170, 110, 0.30)',
    bgDark: 'radial-gradient(ellipse at 18% 15%, rgba(200,170,110,0.22), transparent 58%)',
    tagline: 'Ataques aprimorados e dano sustentado',
  },
  Domination: {
    accent: '#D33B3B',
    glow: 'rgba(211, 59, 59, 0.30)',
    bgDark: 'radial-gradient(ellipse at 18% 15%, rgba(211,59,59,0.22), transparent 58%)',
    tagline: 'Dano explosivo e acesso rápido ao alvo',
  },
  Sorcery: {
    accent: '#5C9AFF',
    glow: 'rgba(92, 154, 255, 0.30)',
    bgDark: 'radial-gradient(ellipse at 18% 15%, rgba(92,154,255,0.24), transparent 58%)',
    tagline: 'Habilidades potencializadas e controle de recursos',
  },
  Resolve: {
    accent: '#4ADE80',
    glow: 'rgba(74, 222, 128, 0.28)',
    bgDark: 'radial-gradient(ellipse at 18% 15%, rgba(74,222,128,0.20), transparent 58%)',
    tagline: 'Durabilidade, proteção e controle de grupo',
  },
  Inspiration: {
    accent: '#38BDF8',
    glow: 'rgba(56, 189, 248, 0.30)',
    bgDark: 'radial-gradient(ellipse at 18% 15%, rgba(56,189,248,0.22), transparent 58%)',
    tagline: 'Ferramentas criativas e vantagem estratégica',
  },
};

export interface StatShardOption {
  id: string;
  row: 'Ofensivo' | 'Flexível' | 'Defensivo';
  shortLabel: string;
  valueLabel: string;
  description: string;
  icon: 'adaptive' | 'attackSpeed' | 'haste' | 'moveSpeed' | 'hpScale' | 'hpFlat' | 'tenacity';
  iconUrl: string;
}

const CDRAGON_STATMODS_BASE =
  'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/perk-images/statmods';

export const LOL_2026_STAT_SHARD_ROWS: Array<{
  rowLabel: 'Ofensivo' | 'Flexível' | 'Defensivo';
  options: StatShardOption[];
}> = [
  {
    rowLabel: 'Ofensivo',
    options: [
      {
        id: 'off-adaptive',
        row: 'Ofensivo',
        shortLabel: 'Adaptativa',
        valueLabel: '+9 Força Adaptativa',
        description:
          'Concede +5,4 de Dano de Ataque ou +9 de Poder de Habilidade conforme sua build.',
        icon: 'adaptive',
        iconUrl: `${CDRAGON_STATMODS_BASE}/statmodsadaptiveforceicon.png`,
      },
      {
        id: 'off-as',
        row: 'Ofensivo',
        shortLabel: 'Vel. Ataque',
        valueLabel: '+10% Vel. de Ataque',
        description: 'Aumenta a velocidade dos ataques básicos em 10% desde o nível 1.',
        icon: 'attackSpeed',
        iconUrl: `${CDRAGON_STATMODS_BASE}/statmodsattackspeedicon.png`,
      },
      {
        id: 'off-haste',
        row: 'Ofensivo',
        shortLabel: 'Aceleração',
        valueLabel: '+8 Aceleração de Habilidade',
        description: 'Reduz o tempo de recarga das habilidades ao longo de toda a partida.',
        icon: 'haste',
        iconUrl: `${CDRAGON_STATMODS_BASE}/statmodscdrscalingicon.png`,
      },
    ],
  },
  {
    rowLabel: 'Flexível',
    options: [
      {
        id: 'flex-adaptive',
        row: 'Flexível',
        shortLabel: 'Adaptativa',
        valueLabel: '+9 Força Adaptativa',
        description: 'Concede +5,4 de Dano de Ataque ou +9 de Poder de Habilidade adicional.',
        icon: 'adaptive',
        iconUrl: `${CDRAGON_STATMODS_BASE}/statmodsadaptiveforceicon.png`,
      },
      {
        id: 'flex-ms',
        row: 'Flexível',
        shortLabel: 'Vel. Mov.',
        valueLabel: '+2% Vel. de Movimento',
        description:
          'Aumenta a velocidade de movimento base em 2% para rotações e desvio de skillshots.',
        icon: 'moveSpeed',
        iconUrl: `${CDRAGON_STATMODS_BASE}/statmodsmovementspeedicon.png`,
      },
      {
        id: 'flex-hpscale',
        row: 'Flexível',
        shortLabel: 'Vida/Nível',
        valueLabel: '+10–180 Vida (por nível)',
        description: 'Escala de +10 de Vida no nível 1 até +180 de Vida no nível 18.',
        icon: 'hpScale',
        iconUrl: `${CDRAGON_STATMODS_BASE}/statmodshealthscalingicon.png`,
      },
    ],
  },
  {
    rowLabel: 'Defensivo',
    options: [
      {
        id: 'def-hpflat',
        row: 'Defensivo',
        shortLabel: 'Vida Fixa',
        valueLabel: '+65 Vida',
        description:
          'Concede +65 de Vida fixa imediata para trocas iniciais fortes na fase de rotas.',
        icon: 'hpFlat',
        iconUrl: `${CDRAGON_STATMODS_BASE}/statmodshealthplusicon.png`,
      },
      {
        id: 'def-tenacity',
        row: 'Defensivo',
        shortLabel: 'Tenacidade',
        valueLabel: '+10% Tenacidade e Resist. Lentidão',
        description: 'Reduz em 10% a duração de controles de grupo e a força de lentidões.',
        icon: 'tenacity',
        iconUrl: `${CDRAGON_STATMODS_BASE}/statmodstenacityicon.png`,
      },
      {
        id: 'def-hpscale',
        row: 'Defensivo',
        shortLabel: 'Vida/Nível',
        valueLabel: '+10–180 Vida (por nível)',
        description: 'Escala de +10 de Vida no nível 1 até +180 de Vida no nível 18.',
        icon: 'hpScale',
        iconUrl: `${CDRAGON_STATMODS_BASE}/statmodshealthscalingicon.png`,
      },
    ],
  },
];

export function ShardIconImg({
  shard,
  sizeClass = 'h-5 w-5',
}: {
  shard: StatShardOption;
  sizeClass?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (failed || !shard.iconUrl) {
    switch (shard.icon) {
      case 'adaptive':
        return <Swords className="h-3.5 w-3.5 shrink-0" />;
      case 'attackSpeed':
        return <Zap className="h-3.5 w-3.5 shrink-0" />;
      case 'haste':
        return <Clock className="h-3.5 w-3.5 shrink-0" />;
      case 'moveSpeed':
        return <Wind className="h-3.5 w-3.5 shrink-0" />;
      case 'tenacity':
        return <Shield className="h-3.5 w-3.5 shrink-0" />;
      case 'hpFlat':
      case 'hpScale':
      default:
        return <Sparkles className="h-3.5 w-3.5 shrink-0" />;
    }
  }
  return (
    <img
      src={shard.iconUrl}
      alt={shard.valueLabel}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${sizeClass} rounded-full object-contain shrink-0`}
    />
  );
}

export function FloatingInfoTooltip({
  title,
  subtitle,
  description,
  metaLine,
  highlights,
  iconUrl,
  accentColor,
  children,
}: {
  title: string;
  subtitle?: string;
  description: string;
  metaLine?: string;
  highlights?: Array<{ label: string; value: string }>;
  iconUrl?: string;
  accentColor?: string;
  children: ReactNode;
}) {
  const triggerRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ top: number; left: number; placeAbove: boolean } | null>(
    null
  );

  const open = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const width = 330;
    const left = Math.max(
      12,
      Math.min(window.innerWidth - width - 12, rect.left + rect.width / 2 - width / 2)
    );
    const placeAbove = window.innerHeight - rect.bottom < 250 && rect.top > 190;
    const top = placeAbove ? rect.top - 10 : rect.bottom + 10;
    setCoords({ top, left, placeAbove });
  }, []);

  const close = useCallback(() => setCoords(null), []);

  return (
    <div
      ref={triggerRef}
      className="inline-block"
      onMouseEnter={open}
      onMouseLeave={close}
      onFocus={open}
      onBlur={close}
    >
      {children}
      {coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="tooltip"
            style={{
              position: 'fixed',
              left: coords.left,
              top: coords.top,
              width: 330,
              transform: coords.placeAbove ? 'translateY(-100%)' : 'none',
              zIndex: 9999,
              borderColor: accentColor ? `${accentColor}66` : undefined,
            }}
            className="pointer-events-none rounded-xl border border-[var(--game-accent)]/40 bg-[#0b101b]/98 text-slate-100 shadow-2xl backdrop-blur-md p-3.5 text-left space-y-2"
          >
            <div className="flex items-start gap-2.5">
              {iconUrl && (
                <img
                  src={iconUrl}
                  alt={title}
                  referrerPolicy="no-referrer"
                  className="h-10 w-10 rounded-lg object-cover border border-white/15 bg-black/40 shrink-0"
                />
              )}
              <div className="min-w-0 flex-1">
                <p
                  className="font-display text-sm font-bold leading-snug"
                  style={{ color: accentColor || '#FFFFFF' }}
                >
                  {title}
                </p>
                {subtitle && <p className="text-[11px] text-slate-400 mt-0.5">{subtitle}</p>}
              </div>
            </div>

            {highlights && highlights.length > 0 && (
              <div className="grid grid-cols-2 gap-1.5 pt-1.5 border-t border-white/10">
                {highlights.map((h) => (
                  <div
                    key={h.label}
                    className="rounded-md bg-white/[0.05] border border-white/10 px-2 py-1"
                  >
                    <p className="text-[9px] uppercase tracking-wider text-slate-400 leading-tight">
                      {h.label}
                    </p>
                    <p
                      className="text-[11px] font-mono-tabular font-bold leading-snug mt-0.5"
                      style={{ color: accentColor || '#FBBF24' }}
                    >
                      {h.value}
                    </p>
                  </div>
                ))}
              </div>
            )}

            <p className="text-xs text-slate-200 leading-relaxed pt-1.5 border-t border-white/10">
              {description}
            </p>
            {metaLine && (
              <p className="text-[11px] font-mono-tabular text-amber-300/90 pt-1 border-t border-white/10">
                {metaLine}
              </p>
            )}
          </div>,
          document.body
        )}
    </div>
  );
}

function normStr(s: string): string {
  return (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function resolveTreeKey(treeNameOrKey: string, trees?: RuneTreeInfo[]): string {
  const n = normStr(treeNameOrKey);
  if (n.includes('precis')) return 'Precision';
  if (n.includes('domin')) return 'Domination';
  if (n.includes('feitic') || n.includes('sorcer')) return 'Sorcery';
  if (n.includes('determin') || n.includes('resolv')) return 'Resolve';
  if (n.includes('inspir')) return 'Inspiration';
  const matched = trees?.find(
    (t) => normStr(t.name) === n || normStr(t.key) === n
  );
  return matched?.key ?? 'Precision';
}

function matchShardOptionId(rowIdx: number, rawLabel: string): string {
  const n = normStr(rawLabel);
  const row = LOL_2026_STAT_SHARD_ROWS[rowIdx];
  if (!row) return 'off-adaptive';

  if (rowIdx === 0) {
    if (n.includes('ataque') || n.includes('attack')) return 'off-as';
    if (n.includes('aceler') || n.includes('haste') || n.includes('cdr')) return 'off-haste';
    return 'off-adaptive';
  }
  if (rowIdx === 1) {
    if (n.includes('movim') || n.includes('speed')) return 'flex-ms';
    if (n.includes('vida') || n.includes('hp') || n.includes('escal')) return 'flex-hpscale';
    return 'flex-adaptive';
  }
  if (n.includes('tenacid') || n.includes('lentid')) return 'def-tenacity';
  if (n.includes('escal') || n.includes('180') || n.includes('nivel')) return 'def-hpscale';
  return 'def-hpflat';
}

interface CompactHeroRunePageProps {
  runes: NonNullable<LiveHeroBuildGroup['runes']>;
  runeTrees?: RuneTreeInfo[];
}

/**
 * Compact authentic 2026 LoL Runes Reforged page embedded directly inside HeroDetailView builds.
 * Preserves the full Runes Reforged tree visual language (themed backdrop, glowing selected orbs,
 * dimmed unselected runes, official CommunityDragon stat shard icons, hover tooltips & live footer)
 * inside a space-efficient horizontal 3-column layout.
 */
export function CompactHeroRunePage({ runes, runeTrees }: CompactHeroRunePageProps) {
  const primaryKey = useMemo(
    () => resolveTreeKey(runes.primaryTree, runeTrees),
    [runes.primaryTree, runeTrees]
  );
  const secondaryKey = useMemo(
    () => resolveTreeKey(runes.secondaryTree, runeTrees),
    [runes.secondaryTree, runeTrees]
  );

  const primaryTheme = RUNE_PATH_THEMES[primaryKey] ?? RUNE_PATH_THEMES.Precision;
  const secondaryTheme = RUNE_PATH_THEMES[secondaryKey] ?? RUNE_PATH_THEMES.Domination;

  const primaryTreeObj = useMemo(
    () =>
      runeTrees?.find(
        (t) => t.key === primaryKey || normStr(t.name) === normStr(runes.primaryTree)
      ) ?? null,
    [runeTrees, primaryKey, runes.primaryTree]
  );

  const secondaryTreeObj = useMemo(
    () =>
      runeTrees?.find(
        (t) => t.key === secondaryKey || normStr(t.name) === normStr(runes.secondaryTree)
      ) ?? null,
    [runeTrees, secondaryKey, runes.secondaryTree]
  );

  const pickedPrimaryNames = useMemo(() => {
    const set = new Set<string>();
    if (runes.keystone) set.add(normStr(runes.keystone));
    for (const r of runes.primaryRunes ?? []) {
      set.add(normStr(r.name));
    }
    return set;
  }, [runes]);

  const pickedSecondaryNames = useMemo(() => {
    const set = new Set<string>();
    for (const r of runes.secondaryRunes ?? []) {
      set.add(normStr(r.name));
    }
    return set;
  }, [runes]);

  const pickedShardIds = useMemo<[string, string, string]>(() => {
    const raw = runes.shards ?? [];
    return [
      matchShardOptionId(0, raw[0] ?? ''),
      matchShardOptionId(1, raw[1] ?? ''),
      matchShardOptionId(2, raw[2] ?? ''),
    ];
  }, [runes.shards]);

  const [inspected, setInspected] = useState<{
    name: string;
    slotLabel: string;
    description: string;
    iconUrl?: string;
    accent: string;
  } | null>(null);

  const defaultInspected = useMemo(
    () => ({
      name: runes.keystone || runes.primaryTree,
      slotLabel: `${runes.primaryTree} · Runa Essencial (Keystone)`,
      description: runes.keystoneDesc || primaryTheme.tagline,
      iconUrl: runes.keystoneIcon || runes.primaryIcon,
      accent: primaryTheme.accent,
    }),
    [runes, primaryTheme]
  );

  const shown = inspected ?? defaultInspected;

  return (
    <div
      data-testid="hero-compact-rune-page"
      className="rounded-xl border overflow-hidden shadow-lg"
      style={{
        borderColor: `${primaryTheme.accent}55`,
        backgroundImage: `${primaryTheme.bgDark}, linear-gradient(135deg, #07101E 0%, #0B1628 52%, #07101C 100%)`,
      }}
    >
      {/* Slim Runes Reforged Header */}
      <div className="px-4 py-2.5 border-b border-white/10 bg-black/30 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="h-7 w-7 rounded-full flex items-center justify-center border bg-black/50 shrink-0"
            style={{
              borderColor: primaryTheme.accent,
              boxShadow: `0 0 12px ${primaryTheme.glow}`,
            }}
          >
            {(primaryTreeObj?.iconUrl || runes.primaryIcon) && (
              <img
                src={primaryTreeObj?.iconUrl || runes.primaryIcon}
                alt={runes.primaryTree}
                referrerPolicy="no-referrer"
                className="h-4 w-4 object-contain"
              />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="font-display font-bold text-white uppercase tracking-wide">
                Runas Recomendadas
              </span>
              <span className="text-slate-500">·</span>
              <span className="font-semibold" style={{ color: primaryTheme.accent }}>
                {runes.primaryTree}
              </span>
              <span className="text-slate-400">+</span>
              <span className="font-semibold" style={{ color: secondaryTheme.accent }}>
                {runes.secondaryTree}
              </span>
            </div>
          </div>
        </div>
        <span className="text-[10px] text-slate-400">
          Passe o mouse em qualquer runa ou fragmento para ver o efeito oficial
        </span>
      </div>

      {/* Compact 3-Column Authentic Client Layout: Primary (5) | Secondary (4) | Shards (3) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-white/10">
        {/* COLUMN 1: PRIMARY TREE */}
        <div className="lg:col-span-5 p-3.5 sm:p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span
              className="text-[10px] font-bold uppercase tracking-widest flex items-center gap-1.5"
              style={{ color: primaryTheme.accent }}
            >
              {(primaryTreeObj?.iconUrl || runes.primaryIcon) && (
                <img
                  src={primaryTreeObj?.iconUrl || runes.primaryIcon}
                  alt={runes.primaryTree}
                  referrerPolicy="no-referrer"
                  className="h-3.5 w-3.5 object-contain"
                />
              )}
              <span>Primária · {runes.primaryTree}</span>
            </span>
            <span className="text-[10px] text-slate-400 truncate max-w-[48%]">
              {runes.keystone}
            </span>
          </div>

          {primaryTreeObj ? (
            <div className="relative pl-4 space-y-2.5">
              <span
                aria-hidden="true"
                className="absolute left-[5px] top-3 bottom-3 w-[2px] rounded-full opacity-55"
                style={{ backgroundColor: primaryTheme.accent }}
              />
              {primaryTreeObj.slots.map((slot, slotIdx) => {
                const isKeystone = slotIdx === 0;
                const pickedInSlot =
                  slot.runes.find((r) => pickedPrimaryNames.has(normStr(r.name))) ??
                  slot.runes[0];
                return (
                  <div key={slotIdx} className="relative flex items-center justify-between gap-2">
                    <span
                      aria-hidden="true"
                      className="absolute -left-[15px] top-1/2 -translate-y-1/2 h-2 w-2 rounded-full border bg-[#07101E]"
                      style={{ borderColor: primaryTheme.accent }}
                    />
                    <div className="flex items-center gap-2">
                      {slot.runes.map((rune) => {
                        const isPicked = pickedInSlot?.id === rune.id;
                        return (
                          <FloatingInfoTooltip
                            key={rune.id}
                            title={rune.name}
                            subtitle={`${primaryTreeObj.name} · ${isKeystone ? 'Runa Essencial' : `Linha ${slotIdx}`}${isPicked ? ' · Selecionada' : ''}`}
                            description={rune.shortDesc}
                            iconUrl={rune.iconUrl}
                            accentColor={primaryTheme.accent}
                          >
                            <button
                              type="button"
                              aria-label={`${rune.name}${isPicked ? ' (Selecionada)' : ''}`}
                              aria-pressed={isPicked}
                              onMouseEnter={() =>
                                setInspected({
                                  name: rune.name,
                                  slotLabel: `${primaryTreeObj.name} · ${isKeystone ? 'Runa Essencial' : `Linha ${slotIdx}`}`,
                                  description: rune.shortDesc,
                                  iconUrl: rune.iconUrl,
                                  accent: primaryTheme.accent,
                                })
                              }
                              onClick={() =>
                                setInspected({
                                  name: rune.name,
                                  slotLabel: `${primaryTreeObj.name} · ${isKeystone ? 'Runa Essencial' : `Linha ${slotIdx}`}`,
                                  description: rune.shortDesc,
                                  iconUrl: rune.iconUrl,
                                  accent: primaryTheme.accent,
                                })
                              }
                              className={`relative rounded-full flex items-center justify-center border-2 transition-all focus:outline-none ${
                                isKeystone ? 'h-11 w-11' : 'h-8 w-8'
                              } ${
                                isPicked
                                  ? 'bg-black/80 scale-105'
                                  : 'border-white/15 bg-black/45 grayscale opacity-40 hover:grayscale-0 hover:opacity-100 hover:scale-105'
                              }`}
                              style={
                                isPicked
                                  ? {
                                      borderColor: primaryTheme.accent,
                                      boxShadow: `0 0 14px ${primaryTheme.glow}`,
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
                                    ? 'h-8 w-8 object-contain'
                                    : 'h-5.5 w-5.5 object-contain'
                                }
                              />
                            </button>
                          </FloatingInfoTooltip>
                        );
                      })}
                    </div>
                    {pickedInSlot && (
                      <span
                        className="text-[11px] font-semibold truncate text-right max-w-[44%]"
                        style={{ color: isKeystone ? primaryTheme.accent : '#E2E8F0' }}
                      >
                        {pickedInSlot.name}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            /* Graceful Fallback if full runeTrees catalog not yet loaded */
            <div className="space-y-2">
              <div className="flex items-center gap-2.5">
                {runes.keystoneIcon && (
                  <img
                    src={runes.keystoneIcon}
                    alt={runes.keystone}
                    referrerPolicy="no-referrer"
                    className="h-11 w-11 rounded-full border-2 bg-black/75 p-1"
                    style={{
                      borderColor: primaryTheme.accent,
                      boxShadow: `0 0 14px ${primaryTheme.glow}`,
                    }}
                  />
                )}
                <div className="min-w-0">
                  <p className="text-xs font-bold" style={{ color: primaryTheme.accent }}>
                    {runes.keystone}
                  </p>
                  <p className="text-[10px] text-slate-400">Runa Essencial</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {(runes.primaryRunes ?? []).map((r, i) => (
                  <FloatingInfoTooltip
                    key={`${r.name}-${i}`}
                    title={r.name}
                    subtitle={runes.primaryTree}
                    description={r.description}
                    iconUrl={r.iconUrl}
                    accentColor={primaryTheme.accent}
                  >
                    <div className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/50 pr-2.5 pl-1 py-0.5">
                      {r.iconUrl && (
                        <img
                          src={r.iconUrl}
                          alt={r.name}
                          referrerPolicy="no-referrer"
                          className="h-6 w-6 rounded-full object-contain"
                        />
                      )}
                      <span className="text-[11px] font-medium text-slate-200">{r.name}</span>
                    </div>
                  </FloatingInfoTooltip>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* COLUMN 2: SECONDARY TREE */}
        <div className="lg:col-span-4 p-3.5 sm:p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span
              className="text-[10px] font-bold uppercase tracking-widest flex items-center gap-1.5"
              style={{ color: secondaryTheme.accent }}
            >
              {(secondaryTreeObj?.iconUrl || runes.secondaryIcon) && (
                <img
                  src={secondaryTreeObj?.iconUrl || runes.secondaryIcon}
                  alt={runes.secondaryTree}
                  referrerPolicy="no-referrer"
                  className="h-3.5 w-3.5 object-contain"
                />
              )}
              <span>Secundária · {runes.secondaryTree}</span>
            </span>
          </div>

          {secondaryTreeObj ? (
            <div className="relative pl-4 space-y-2.5 pt-0.5">
              <span
                aria-hidden="true"
                className="absolute left-[5px] top-3 bottom-3 w-[2px] rounded-full opacity-50"
                style={{ backgroundColor: secondaryTheme.accent }}
              />
              {secondaryTreeObj.slots.slice(1).map((slot, offset) => {
                const slotIdx = offset + 1;
                const pickedInSlot = slot.runes.find((r) =>
                  pickedSecondaryNames.has(normStr(r.name))
                );
                return (
                  <div key={slotIdx} className="relative flex items-center justify-between gap-2">
                    <span
                      aria-hidden="true"
                      className="absolute -left-[15px] top-1/2 -translate-y-1/2 h-2 w-2 rounded-full border bg-[#07101E]"
                      style={{
                        borderColor: pickedInSlot ? secondaryTheme.accent : 'rgba(255,255,255,0.2)',
                      }}
                    />
                    <div className="flex items-center gap-2">
                      {slot.runes.map((rune) => {
                        const isPicked = pickedInSlot?.id === rune.id;
                        return (
                          <FloatingInfoTooltip
                            key={rune.id}
                            title={rune.name}
                            subtitle={`${secondaryTreeObj.name} · Secundária${isPicked ? ' · Selecionada' : ''}`}
                            description={rune.shortDesc}
                            iconUrl={rune.iconUrl}
                            accentColor={secondaryTheme.accent}
                          >
                            <button
                              type="button"
                              aria-label={`${rune.name}${isPicked ? ' (Selecionada)' : ''}`}
                              aria-pressed={isPicked}
                              onMouseEnter={() =>
                                setInspected({
                                  name: rune.name,
                                  slotLabel: `${secondaryTreeObj.name} · Secundária`,
                                  description: rune.shortDesc,
                                  iconUrl: rune.iconUrl,
                                  accent: secondaryTheme.accent,
                                })
                              }
                              onClick={() =>
                                setInspected({
                                  name: rune.name,
                                  slotLabel: `${secondaryTreeObj.name} · Secundária`,
                                  description: rune.shortDesc,
                                  iconUrl: rune.iconUrl,
                                  accent: secondaryTheme.accent,
                                })
                              }
                              className={`h-8 w-8 rounded-full flex items-center justify-center border-2 transition-all focus:outline-none ${
                                isPicked
                                  ? 'bg-black/80 scale-105'
                                  : 'border-white/15 bg-black/45 grayscale opacity-38 hover:grayscale-0 hover:opacity-100 hover:scale-105'
                              }`}
                              style={
                                isPicked
                                  ? {
                                      borderColor: secondaryTheme.accent,
                                      boxShadow: `0 0 12px ${secondaryTheme.glow}`,
                                    }
                                  : undefined
                              }
                            >
                              <img
                                src={rune.iconUrl}
                                alt={rune.name}
                                referrerPolicy="no-referrer"
                                className="h-5.5 w-5.5 object-contain"
                              />
                            </button>
                          </FloatingInfoTooltip>
                        );
                      })}
                    </div>
                    <span
                      className={`text-[11px] truncate text-right max-w-[44%] ${
                        pickedInSlot ? 'font-semibold text-slate-200' : 'text-slate-600'
                      }`}
                    >
                      {pickedInSlot ? pickedInSlot.name : '—'}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-2">
              {(runes.secondaryRunes ?? []).map((r, i) => (
                <FloatingInfoTooltip
                  key={`${r.name}-${i}`}
                  title={r.name}
                  subtitle={`${runes.secondaryTree} · Secundária`}
                  description={r.description}
                  iconUrl={r.iconUrl}
                  accentColor={secondaryTheme.accent}
                >
                  <div className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-black/45 px-2.5 py-1.5">
                    {r.iconUrl && (
                      <img
                        src={r.iconUrl}
                        alt={r.name}
                        referrerPolicy="no-referrer"
                        className="h-6 w-6 rounded-full object-contain"
                      />
                    )}
                    <span className="text-xs font-semibold text-slate-200">{r.name}</span>
                  </div>
                </FloatingInfoTooltip>
              ))}
            </div>
          )}
        </div>

        {/* COLUMN 3: 2026 STAT SHARDS */}
        <div className="lg:col-span-3 p-3.5 sm:p-4 space-y-2.5 flex flex-col justify-between">
          <div className="space-y-2.5">
            <span className="text-[10px] font-bold uppercase tracking-widest text-amber-300 block">
              Fragmentos (2026)
            </span>

            <div className="space-y-2">
              {LOL_2026_STAT_SHARD_ROWS.map((row, rowIdx) => {
                const activeId = pickedShardIds[rowIdx];
                const activeShard = row.options.find((o) => o.id === activeId) ?? row.options[0];
                return (
                  <div key={row.rowLabel} className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {row.options.map((shard) => {
                        const isPicked = shard.id === activeId;
                        return (
                          <FloatingInfoTooltip
                            key={shard.id}
                            title={shard.valueLabel}
                            subtitle={`Fragmento ${shard.row}${isPicked ? ' · Ativo na Build' : ''}`}
                            description={shard.description}
                            iconUrl={shard.iconUrl}
                            accentColor="#C8AA6E"
                          >
                            <button
                              type="button"
                              aria-label={`${shard.valueLabel}${isPicked ? ' (Ativo)' : ''}`}
                              aria-pressed={isPicked}
                              onMouseEnter={() =>
                                setInspected({
                                  name: shard.valueLabel,
                                  slotLabel: `Fragmento ${shard.row}`,
                                  description: shard.description,
                                  iconUrl: shard.iconUrl,
                                  accent: '#C8AA6E',
                                })
                              }
                              onClick={() =>
                                setInspected({
                                  name: shard.valueLabel,
                                  slotLabel: `Fragmento ${shard.row}`,
                                  description: shard.description,
                                  iconUrl: shard.iconUrl,
                                  accent: '#C8AA6E',
                                })
                              }
                              className={`h-7 w-7 rounded-full flex items-center justify-center border transition-all focus:outline-none ${
                                isPicked
                                  ? 'border-amber-400 bg-amber-400/20 scale-105 shadow-[0_0_10px_rgba(251,191,36,0.35)]'
                                  : 'border-white/15 bg-black/50 grayscale opacity-40 hover:grayscale-0 hover:opacity-100'
                              }`}
                            >
                              <ShardIconImg shard={shard} sizeClass="h-4.5 w-4.5" />
                            </button>
                          </FloatingInfoTooltip>
                        );
                      })}
                    </div>
                    <span className="text-[10px] font-mono-tabular font-semibold text-amber-200 truncate text-right">
                      {activeShard.shortLabel}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <p className="text-[10px] text-slate-400 pt-1.5 border-t border-white/10 leading-snug">
            {LOL_2026_STAT_SHARD_ROWS.map(
              (r, idx) => r.options.find((o) => o.id === pickedShardIds[idx])?.valueLabel
            )
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
      </div>

      {/* Slim Live Inspection Footer */}
      <div className="border-t border-white/10 bg-black/45 px-4 py-2.5 flex items-center gap-3">
        {shown.iconUrl && (
          <img
            src={shown.iconUrl}
            alt={shown.name}
            referrerPolicy="no-referrer"
            className="h-9 w-9 rounded-full border border-white/20 bg-black/60 object-contain p-0.5 shrink-0"
          />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-display text-xs font-bold" style={{ color: shown.accent }}>
              {shown.name}
            </span>
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              {shown.slotLabel}
            </span>
          </div>
          <p className="text-[11px] text-slate-200 leading-snug line-clamp-2">
            {shown.description}
          </p>
        </div>
      </div>
    </div>
  );
}
