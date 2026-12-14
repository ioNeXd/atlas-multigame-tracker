import { memo, useState } from 'react';
import {
  Clock,
  Crosshair,
  Droplets,
  Flame,
  Footprints,
  Heart,
  Shield,
  Sparkles,
  Swords,
  Zap,
} from 'lucide-react';
import { getRankEmblemUrl, resolveParticipantItem } from '../lib/analytics';
import { DEFAULT_DDRAGON_VERSION } from '../lib/gameRegistry';
import type { CatalogItem, ItemCategory, ParticipantItemSlot } from '../lib/types';
import { ItemTooltip } from './ItemTooltip';

interface HeroPortraitProps {
  gameId: string;
  assetKey: string;
  name: string;
  portraitUrl?: string;
  ddragonVersion?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  hue?: number;
}

const SIZE_CLASSES = {
  xs: 'h-7 w-7 text-[10px]',
  sm: 'h-9 w-9 text-xs',
  md: 'h-11 w-11 text-sm',
  lg: 'h-14 w-14 text-base',
  xl: 'h-20 w-20 text-lg',
};

const DEADLOCK_HERO_PALETTES: Record<string, { bg: string; accent: string; initials: string }> = {
  haze: { bg: '#2B1F12', accent: '#E2A23B', initials: 'HZ' },
  seven: { bg: '#0E242B', accent: '#38BDF8', initials: 'SV' },
  gigawatt: { bg: '#0E242B', accent: '#38BDF8', initials: 'SV' },
  abrams: { bg: '#152236', accent: '#60A5FA', initials: 'AB' },
  atlas: { bg: '#152236', accent: '#60A5FA', initials: 'AB' },
  lash: { bg: '#2C1B12', accent: '#F97316', initials: 'LA' },
  infernus: { bg: '#2E1412', accent: '#EF4444', initials: 'IN' },
  inferno: { bg: '#2E1412', accent: '#EF4444', initials: 'IN' },
  dynamo: { bg: '#102926', accent: '#2DD4BF', initials: 'DY' },
  paradox: { bg: '#231533', accent: '#C084FC', initials: 'PX' },
  chrono: { bg: '#231533', accent: '#C084FC', initials: 'PX' },
  pocket: { bg: '#122620', accent: '#34D399', initials: 'PK' },
  synth: { bg: '#122620', accent: '#34D399', initials: 'PK' },
  wraith: { bg: '#261430', accent: '#D946EF', initials: 'WR' },
  kelvin: { bg: '#102430', accent: '#67E8F9', initials: 'KV' },
  shiv: { bg: '#2D141B', accent: '#FB7185', initials: 'SH' },
  vindicta: { bg: '#181E34', accent: '#818CF8', initials: 'VN' },
  hornet: { bg: '#181E34', accent: '#818CF8', initials: 'VN' },
};

export const HeroPortrait = memo(function HeroPortrait({
  gameId,
  assetKey,
  name,
  portraitUrl,
  ddragonVersion = DEFAULT_DDRAGON_VERSION,
  size = 'sm',
  hue = 210,
}: HeroPortraitProps) {
  const resolvedUrl =
    portraitUrl ||
    (gameId === 'lol' && assetKey
      ? `https://ddragon.leagueoflegends.com/cdn/${ddragonVersion}/img/champion/${assetKey}.png`
      : '');

  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const failed = Boolean(resolvedUrl) && failedUrl === resolvedUrl;

  const dlStyle = DEADLOCK_HERO_PALETTES[assetKey.toLowerCase()];
  const initials =
    dlStyle?.initials ??
    name
      .split(/\s+/)
      .map((w) => w[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();

  if (resolvedUrl && !failed) {
    return (
      <div
        className={`${SIZE_CLASSES[size]} relative overflow-hidden rounded-md shrink-0 border ${
          gameId === 'lol'
            ? 'border-[#785A28] bg-[#091428]'
            : 'border-[#B6812F]/80 bg-[#1B1511]'
        }`}
      >
        <img
          src={resolvedUrl}
          alt={`Retrato oficial de ${name}`}
          title={name}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailedUrl(resolvedUrl)}
          className="h-full w-full object-cover object-top"
        />
      </div>
    );
  }

  return (
    <div
      title={name}
      className={`${SIZE_CLASSES[size]} relative overflow-hidden rounded-md shrink-0 flex items-center justify-center font-display font-bold select-none border`}
      style={{
        background: `radial-gradient(circle at 35% 25%, ${dlStyle?.accent ?? `hsl(${hue}, 55%, 45%)`}33, ${dlStyle?.bg ?? `hsl(${hue}, 38%, 18%)`} 75%)`,
        borderColor: dlStyle?.accent ?? `hsl(${hue}, 55%, 45%)`,
        color: dlStyle?.accent ?? '#F8FAFC',
      }}
      aria-label={name}
    >
      <span
        className="absolute inset-x-0 bottom-0 h-1"
        style={{ backgroundColor: dlStyle?.accent ?? `hsl(${hue}, 55%, 45%)` }}
        aria-hidden="true"
      />
      <span>{initials}</span>
    </div>
  );
});

interface ItemIconSlotProps {
  gameId: string;
  item?: ParticipantItemSlot;
  catalogItem?: CatalogItem | null;
  ddragonVersion?: string;
  size?: 'xs' | 'sm' | 'md';
  isTrinket?: boolean;
}

const ITEM_SIZE = {
  xs: 'h-6 w-6',
  sm: 'h-7 w-7',
  md: 'h-9 w-9',
};

const DEADLOCK_CATEGORY_STYLES: Record<
  string,
  { border: string; bg: string; fg: string }
> = {
  Arma: { border: '#D97724', bg: '#2C190B', fg: '#FB923C' },
  Vitalidade: { border: '#4E9F3D', bg: '#112412', fg: '#4ADE80' },
  Espírito: { border: '#9B5DE5', bg: '#211333', fg: '#C084FC' },
  Flex: { border: '#2DD4BF', bg: '#0E2626', fg: '#5EEAD4' },
};

function DeadlockCategoryGlyph({ category, color }: { category?: ItemCategory; color: string }) {
  const cls = 'h-3.5 w-3.5';
  if (category === 'Vitalidade') return <Heart className={cls} style={{ color }} />;
  if (category === 'Espírito') return <Sparkles className={cls} style={{ color }} />;
  if (category === 'Flex') return <Shield className={cls} style={{ color }} />;
  return <Crosshair className={cls} style={{ color }} />;
}

export const ItemIconSlot = memo(function ItemIconSlot({
  gameId,
  item,
  catalogItem,
  ddragonVersion = DEFAULT_DDRAGON_VERSION,
  size = 'sm',
  isTrinket = false,
}: ItemIconSlotProps) {
  const imgUrl =
    item?.iconUrl ||
    catalogItem?.iconUrl ||
    (gameId === 'lol' && item?.officialId
      ? `https://ddragon.leagueoflegends.com/cdn/${ddragonVersion}/img/item/${item.officialId}.png`
      : '');

  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const failed = Boolean(imgUrl) && failedUrl === imgUrl;

  if (!item) {
    return (
      <div
        aria-hidden="true"
        className={`${ITEM_SIZE[size]} ${
          isTrinket ? 'rounded-full' : 'rounded-[4px]'
        } border shrink-0 ${
          gameId === 'lol'
            ? 'bg-[#091428]/70 border-[#28384E]'
            : 'bg-[#171310]/80 border-[#2E251D]'
        }`}
      />
    );
  }

  const currencyLabel = gameId === 'lol' ? 'Ouro' : 'Almas';
  const fallbackTitle = catalogItem
    ? undefined
    : item.cost
      ? `${item.name} (${item.cost.toLocaleString('pt-BR')} ${currencyLabel})`
      : item.name;

  const slotNode =
    gameId === 'lol' ? (
      <div
        title={fallbackTitle}
        className={`${ITEM_SIZE[size]} ${
          isTrinket ? 'rounded-full' : 'rounded-[4px]'
        } overflow-hidden border border-[#5B4522] bg-[#091428] shrink-0 flex items-center justify-center transition-transform hover:scale-105`}
      >
        {imgUrl && !failed ? (
          <img
            src={imgUrl}
            alt={item.name}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setFailedUrl(imgUrl)}
            className="h-full w-full object-cover"
          />
        ) : (
          <Flame className="h-3.5 w-3.5 text-[#C89B3C]" aria-hidden="true" />
        )}
      </div>
    ) : (() => {
        const catStyle =
          DEADLOCK_CATEGORY_STYLES[item.category ?? 'Arma'] ?? DEADLOCK_CATEGORY_STYLES.Arma;
        return (
          <div
            title={fallbackTitle}
            className={`${ITEM_SIZE[size]} relative overflow-hidden rounded-[4px] border shrink-0 flex items-center justify-center transition-transform hover:scale-105`}
            style={{
              backgroundColor: catStyle.bg,
              borderColor: catStyle.border,
            }}
          >
            {imgUrl && !failed ? (
              <img
                src={imgUrl}
                alt={item.name}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => setFailedUrl(imgUrl)}
                className="h-full w-full object-cover"
              />
            ) : (
              <DeadlockCategoryGlyph category={item.category} color={catStyle.fg} />
            )}
            <span
              className="absolute inset-x-0 bottom-0 h-[2px]"
              style={{ backgroundColor: catStyle.border }}
              aria-hidden="true"
            />
          </div>
        );
      })();

  if (catalogItem) {
    return (
      <ItemTooltip item={catalogItem} currencyLabel={currencyLabel} className="inline-flex">
        {slotNode}
      </ItemTooltip>
    );
  }

  return slotNode;
});

/**
 * Renders the authentic game-native item build strip:
 * - LoL: 6 slots + circular Trinket
 * - Deadlock: 10 purchased item slots (compact 5x2 grid so all 10 icons fit cleanly without overflow!)
 */
export const ItemBuildRow = memo(function ItemBuildRow({
  gameId,
  items,
  trinket,
  ddragonVersion,
  size = 'sm',
  slotCount,
  catalogItemMap,
}: {
  gameId: string;
  items: ParticipantItemSlot[];
  trinket?: ParticipantItemSlot;
  ddragonVersion?: string;
  size?: 'xs' | 'sm' | 'md';
  slotCount?: number;
  catalogItemMap?: Map<string, CatalogItem>;
}) {
  const totalSlots = slotCount ?? (gameId === 'deadlock' ? 10 : 6);
  const slots = Array.from({ length: totalSlots }, (_, i) => items[i]);

  const lookupItem = (slot?: ParticipantItemSlot): CatalogItem | undefined => {
    if (!slot || !catalogItemMap) return undefined;
    return resolveParticipantItem(slot, catalogItemMap).catalogItem;
  };

  if (totalSlots === 10) {
    return (
      <div
        className="inline-grid grid-cols-5 gap-1"
        aria-label={`${items.length} de 10 itens comprados`}
      >
        {slots.map((slot, idx) => (
          <ItemIconSlot
            key={`${slot?.name ?? 'empty'}-${idx}`}
            gameId={gameId}
            item={slot}
            catalogItem={lookupItem(slot)}
            ddragonVersion={ddragonVersion}
            size={size}
          />
        ))}
      </div>
    );
  }

  return (
    <div className="inline-flex items-center gap-1">
      {slots.map((slot, idx) => (
        <ItemIconSlot
          key={`${slot?.name ?? 'empty'}-${idx}`}
          gameId={gameId}
          item={slot}
          catalogItem={lookupItem(slot)}
          ddragonVersion={ddragonVersion}
          size={size}
        />
      ))}
      {gameId === 'lol' && (
        <span className="ml-0.5">
          <ItemIconSlot
            gameId={gameId}
            item={trinket}
            catalogItem={lookupItem(trinket)}
            ddragonVersion={ddragonVersion}
            size={size}
            isTrinket
          />
        </span>
      )}
    </div>
  );
});

/**
 * Official Rank Crest Emblem for League of Legends (CommunityDragon) & Deadlock (Valve API).
 */
export const RankEmblem = memo(function RankEmblem({
  gameId,
  rankLabel,
  rankImageUrl,
  explicitUrl,
  size = 'md',
}: {
  gameId: string;
  rankLabel?: string;
  rankImageUrl?: string;
  explicitUrl?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
}) {
  const url = getRankEmblemUrl(gameId, rankLabel, rankImageUrl ?? explicitUrl);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const failed = Boolean(url) && failedUrl === url;

  const dim =
    size === 'lg'
      ? 'h-14 w-14'
      : size === 'sm'
        ? 'h-8 w-8'
        : size === 'xs'
          ? 'h-5 w-5'
          : 'h-11 w-11';

  if (url && !failed) {
    return (
      <div
        className={`${dim} relative shrink-0 flex items-center justify-center rounded-lg bg-[var(--theme-surface-alt)] border border-[var(--theme-border)] ${
          size === 'xs' ? 'p-0.5 rounded' : 'p-1'
        }`}
        title={rankLabel}
      >
        <img
          src={url}
          alt={`Brasão oficial de ${rankLabel ?? 'Patente'}`}
          referrerPolicy="no-referrer"
          loading="lazy"
          decoding="async"
          onError={() => setFailedUrl(url)}
          className="h-full w-full object-contain drop-shadow-sm"
        />
      </div>
    );
  }

  return (
    <div
      className={`${dim} shrink-0 flex items-center justify-center rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface-alt)] font-display ${
        size === 'xs' ? 'text-[9px] rounded' : 'text-xs'
      } font-bold`}
      style={{ color: 'var(--game-accent)' }}
      title={rankLabel}
    >
      {(rankLabel || 'RN').slice(0, 2).toUpperCase()}
    </div>
  );
});

/**
 * Renders the game's official stat/attribute icon (Valve p.icon URL when present, or semantic color-coded icon).
 */
export const AttributeIcon = memo(function AttributeIcon({
  label,
  iconUrl,
  size,
  className,
}: {
  label: string;
  iconUrl?: string;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const failed = Boolean(iconUrl) && failedUrl === iconUrl;

  const resolvedClassName =
    className ??
    (size === 'md' ? 'h-4 w-4' : size === 'sm' ? 'h-3.5 w-3.5' : 'h-3 w-3');

  if (iconUrl && !failed) {
    return (
      <img
        src={iconUrl}
        alt=""
        aria-hidden="true"
        referrerPolicy="no-referrer"
        loading="lazy"
        decoding="async"
        onError={() => setFailedUrl(iconUrl)}
        className={`${resolvedClassName} shrink-0 object-contain opacity-90`}
      />
    );
  }

  const l = label.toLowerCase();
  if (/vida|health|regen|cura|vigor/.test(l)) {
    return <Heart className={`${resolvedClassName} shrink-0 text-emerald-500`} aria-hidden="true" />;
  }
  if (/armadura|resist|escudo|armor|shield|barreira/.test(l)) {
    return <Shield className={`${resolvedClassName} shrink-0 text-amber-400`} aria-hidden="true" />;
  }
  if (/poder de habilidade|esp[ií]rit|spirit|m[aá]gic|mana/.test(l)) {
    return <Sparkles className={`${resolvedClassName} shrink-0 text-purple-400`} aria-hidden="true" />;
  }
  if (/recarga|acelera|cooldown|dura[çc]/.test(l)) {
    return <Clock className={`${resolvedClassName} shrink-0 text-sky-400`} aria-hidden="true" />;
  }
  if (/movimento|sprint|vigor|stamina|velocidade de mov/.test(l)) {
    return <Footprints className={`${resolvedClassName} shrink-0 text-cyan-400`} aria-hidden="true" />;
  }
  if (/roubo|vampir|lifesteal|suga/.test(l)) {
    return <Droplets className={`${resolvedClassName} shrink-0 text-rose-400`} aria-hidden="true" />;
  }
  if (/vel\.? de ataque|cad[eê]ncia|disparo|ataque|cr[ií]tico/.test(l)) {
    return <Zap className={`${resolvedClassName} shrink-0 text-amber-300`} aria-hidden="true" />;
  }
  if (/alcance|range|proj[eé]til|bala|muni[çc]/.test(l)) {
    return <Crosshair className={`${resolvedClassName} shrink-0 text-orange-400`} aria-hidden="true" />;
  }
  return <Swords className={`${resolvedClassName} shrink-0 text-orange-400`} aria-hidden="true" />;
});

