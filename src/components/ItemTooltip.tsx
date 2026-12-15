import { memo, useCallback, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { CatalogItem } from '../lib/types';
import { AttributeIcon } from './GameAssets';

interface ItemTooltipProps {
  item: CatalogItem | null | undefined;
  currencyLabel: string;
  children: ReactNode;
  className?: string;
}

function formatBuyTime(seconds?: number): string {
  if (!seconds || seconds <= 0) return '';
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const ItemTooltip = memo(function ItemTooltip({
  item,
  currencyLabel,
  children,
  className = 'inline-block',
}: ItemTooltipProps) {
  const triggerRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ top: number; left: number; placeAbove: boolean } | null>(
    null
  );

  const openTooltip = useCallback(() => {
    if (!item || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const tooltipWidth = 340;
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;

    let left = rect.left + rect.width / 2 - tooltipWidth / 2;
    left = Math.max(12, Math.min(viewportW - tooltipWidth - 12, left));

    const spaceBelow = viewportH - rect.bottom;
    const placeAbove = spaceBelow < 320 && rect.top > 240;
    const top = placeAbove ? rect.top - 10 : rect.bottom + 10;

    setCoords({ top, left, placeAbove });
  }, [item]);

  const closeTooltip = useCallback(() => {
    setCoords(null);
  }, []);

  if (!item) {
    return <div className={className}>{children}</div>;
  }

  const baseAttrs = item.baseAttributes?.length
    ? item.baseAttributes
    : item.propertyList || [];
  const passives = item.passives || [];
  const actives = item.actives || [];

  return (
    <div
      ref={triggerRef}
      className={className}
      onMouseEnter={openTooltip}
      onMouseLeave={closeTooltip}
      onFocus={openTooltip}
      onBlur={closeTooltip}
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
              width: 340,
              transform: coords.placeAbove ? 'translateY(-100%)' : 'none',
              zIndex: 9999,
            }}
            className="pointer-events-none rounded-xl border border-[var(--game-accent)]/40 bg-[#0b101b]/98 text-slate-100 shadow-2xl backdrop-blur-md p-3.5 text-left space-y-2.5"
          >
            {/* Header: Official Icon + Name + Cost + Category/Tier */}
            <div className="flex items-start gap-3">
              {item.iconUrl ? (
                <img
                  src={item.iconUrl}
                  alt={item.name}
                  referrerPolicy="no-referrer"
                  className="h-11 w-11 rounded-lg object-cover border border-white/15 bg-black/40 shrink-0"
                />
              ) : null}
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-display text-sm font-bold text-white leading-snug">
                    {item.name}
                  </p>
                  <span className="font-mono-tabular text-xs font-bold text-[var(--game-accent)] shrink-0">
                    {item.cost.toLocaleString('pt-BR')} {currencyLabel}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                  {item.category}
                  {item.tier ? ` · Tier ${item.tier}` : ''}
                  {item.isActive ? ' · Item Ativo' : ''}
                  {item.modeLabel ? ` · ${item.modeLabel}` : ''}
                  {item.sellCost ? ` · Venda: ${item.sellCost.toLocaleString('pt-BR')}` : ''}
                </p>
              </div>
            </div>

            {/* Base / Innate Attributes with Official Icons */}
            {baseAttrs.length > 0 && (
              <div className="pt-2 border-t border-white/10 space-y-1.5">
                <p className="text-[10px] font-semibold tracking-wider uppercase text-slate-400">
                  Atributos
                </p>
                <div className="grid grid-cols-1 gap-1.5">
                  {baseAttrs.slice(0, 8).map((attr, idx) => (
                    <div
                      key={`${attr.label}-${idx}`}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="inline-flex items-center gap-1.5 text-slate-200 min-w-0">
                        <AttributeIcon label={attr.label} iconUrl={attr.iconUrl} size="xs" />
                        <span className="leading-snug">{attr.label.replace(/^de\s+/i, '')}</span>
                      </span>
                      {attr.value && (
                        <span className="font-mono-tabular font-semibold text-emerald-400 shrink-0">
                          {attr.value}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Passive Effects */}
            {passives.length > 0 && (
              <div className="pt-2 border-t border-white/10 space-y-1.5">
                {passives.slice(0, 2).map((p, idx) => (
                  <div key={idx} className="space-y-1">
                    <p className="text-[11px] font-semibold text-[var(--game-accent)]">
                      {p.title || 'Passiva'}
                    </p>
                    <p className="text-[11px] text-slate-200 leading-relaxed">
                      {p.description}
                    </p>
                    {p.stats && p.stats.length > 0 && (
                      <div className="flex flex-wrap gap-x-3 gap-y-0.5 pt-0.5 text-[11px]">
                        {p.stats.slice(0, 4).map((st, sIdx) => (
                          <span key={sIdx} className="text-slate-300">
                            <strong className="font-mono-tabular text-amber-300">{st.value}</strong>{' '}
                            {st.label}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Active Effects */}
            {actives.length > 0 && (
              <div className="pt-2 border-t border-white/10 space-y-1.5">
                {actives.slice(0, 2).map((a, idx) => (
                  <div key={idx} className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] font-semibold text-sky-400">
                        {a.title || 'Ativa'}
                      </p>
                      {a.cooldown && (
                        <span className="font-mono-tabular text-[10px] text-slate-300">
                          Recarga: {a.cooldown}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-200 leading-relaxed">
                      {a.description}
                    </p>
                    {a.stats && a.stats.length > 0 && (
                      <div className="flex flex-wrap gap-x-3 gap-y-0.5 pt-0.5 text-[11px]">
                        {a.stats.slice(0, 4).map((st, sIdx) => (
                          <span key={sIdx} className="text-slate-300">
                            <strong className="font-mono-tabular text-sky-300">{st.value}</strong>{' '}
                            {st.label}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Fallback clean description if no structured passives/actives */}
            {passives.length === 0 && actives.length === 0 && item.summary && (
              <p className="pt-2 border-t border-white/10 text-[11px] text-slate-200 leading-relaxed">
                {item.summary}
              </p>
            )}

            {/* Official Lore / Quip */}
            {item.lore && (
              <p className="pt-2 border-t border-white/10 text-[11px] italic text-slate-400 leading-relaxed">
                “{item.lore}”
              </p>
            )}

            {/* Live API telemetry footer (Deadlock winrate / buy timing) */}
            {(typeof item.winRate === 'number' || item.avgBuyTimeS) && (
              <div className="pt-2 border-t border-white/10 flex items-center justify-between text-[11px] text-slate-400">
                {typeof item.winRate === 'number' && (
                  <span>
                    Winrate API:{' '}
                    <strong className="font-mono-tabular text-emerald-400">
                      {item.winRate.toFixed(1)}%
                    </strong>
                  </span>
                )}
                {item.avgBuyTimeS ? (
                  <span>
                    Compra média:{' '}
                    <strong className="font-mono-tabular text-slate-200">
                      {formatBuyTime(item.avgBuyTimeS)}
                    </strong>
                  </span>
                ) : null}
              </div>
            )}
          </div>,
          document.body
        )}
    </div>
  );
});
