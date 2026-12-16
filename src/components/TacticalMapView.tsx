import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Crosshair,
  Eraser,
  Grid3X3,
  Hand,
  Layers,
  Loader2,
  MousePointer2,
  PenTool,
  Plus,
  Search,
  Shield,
  Sparkles,
  Swords,
  Trash2,
  Type,
  Undo2,
  Users,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  computeAdaptiveSharpnessKernel,
  computeBoomerangGeometry,
  computeCurvedArcGeometry,
  computeSquareStageSize,
  computeTrueLineHalfWidthPct,
  computeTrueMapRadiusPct,
  computeVectorLineGeometry,
  getAbilityShapeMeta,
  paginateItems,
  resolveOfficialAbilityShape,
  type AbilityShape,
} from '../lib/analytics';
import { fetchLiveHeroDetail } from '../lib/gameRegistry';
import { getSuperResolvedMapUrl } from '../lib/mapSuperRes';
import { useI18n } from '../i18n/I18nContext';
import type {
  GameAdapter,
  LiveAbilityInfo,
  LiveHeroDetail,
  LiveMapData,
  LiveMapNeutralCamp,
  LiveMapObjective,
  TierEntry,
} from '../lib/types';
import { HeroPortrait } from './GameAssets';
import { DeadlockSvgMapLayer, type DeadlockSvgLayer } from './maps/DeadlockSvgMap';
import { LolSvgMapLayer } from './maps/LolSvgMap';

const DEADLOCK_SURFACE_PNG =
  'https://assets-bucket.deadlock-api.com/assets-api-res/images/maps/minimap_midtown_mid.png';
const DEADLOCK_MID_TUNNELS_PNG =
  'https://assets-bucket.deadlock-api.com/assets-api-res/images/maps/minimap_midtown_mid_tunnels.png';
const DEADLOCK_RAT_TUNNELS_PNG =
  'https://assets-bucket.deadlock-api.com/assets-api-res/images/maps/minimap_midtown_rat_tunnels.png';
const LOL_COMMUNITY_DRAGON_MAP_PNG =
  'https://raw.communitydragon.org/latest/game/assets/maps/info/map11/2dlevelminimap_base_baron1.png';

interface TacticalMapViewProps {
  game: GameAdapter;
  liveMapData?: LiveMapData;
  allHeroes?: TierEntry[];
  ddragonVersion?: string;
}

type DrawTool = 'select' | 'pan' | 'pen' | 'arrow' | 'text' | 'eraser';

const ROSTER_PAGE_SIZE = 24;

interface DrawStroke {
  id: string;
  color: string;
  width: number;
  points: Array<{ x: number; y: number }>;
}

interface DrawArrow {
  id: string;
  color: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface MapTextNote {
  id: string;
  text: string;
  x: number;
  y: number;
  color: string;
}

interface ActiveRangeRing {
  id: string;
  label: string;
  value: number;
  unit: 'units' | 'meters';
  displayText: string;
  shape: AbilityShape;
  officialShape: AbilityShape;
  angleDeg: number;
  /** Independent direction angle for vector-cast abilities (Viktor E, Rumble R, Irelia E, Graves DL 2, Doorman 2) */
  vectorAngleDeg?: number;
  /** Fraction of cast range (0.15..1) for target-aoe / line-aoe / vector-line / wall / tether placement */
  targetDistRatio?: number;
  /** Absolute map coordinates (0..100) for freely placeable global-target abilities */
  targetX?: number;
  targetY?: number;
  secondaryRadius?: number;
  secondaryLabel?: string;
  widthNumeric?: number;
  coneAngleDeg?: number;
  isGlobal?: boolean;
  color?: string;
}

interface PlacedHeroToken {
  instanceId: string;
  heroId: string;
  heroKey: string;
  name: string;
  assetKey: string;
  portraitUrl?: string;
  avatarHue: number;
  team: 'ally' | 'enemy';
  laneLabel?: string;
  x: number;
  y: number;
  activeRanges: ActiveRangeRing[];
}

const INK_COLORS = [
  { hex: '#E2A23B', label: 'Gold' },
  { hex: '#38BDF8', label: 'Ally Blue' },
  { hex: '#F43F5E', label: 'Enemy Red' },
  { hex: '#34D399', label: 'Route Green' },
  { hex: '#F8FAFC', label: 'White' },
];

const STANDARD_ABILITY_SHAPES: AbilityShape[] = [
  'area',
  'target-aoe',
  'line',
  'line-aoe',
  'vector-line',
  'arc',
  'boomerang',
  'dash',
  'cone',
  'ring',
  'wall',
  'tether',
];
const GLOBAL_ABILITY_SHAPES: AbilityShape[] = ['global-line', 'global-target'];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function computeViewBox(zoom: number, pan: { x: number; y: number }) {
  const safeZoom = clamp(zoom, 1, 4);
  const vbW = 100 / safeZoom;
  const vbH = 100 / safeZoom;
  const maxOffset = (100 - vbW) / 2;
  const clampedPanX = clamp(pan.x, -maxOffset, maxOffset);
  const clampedPanY = clamp(pan.y, -maxOffset, maxOffset);
  const vbX = 50 + clampedPanX - vbW / 2;
  const vbY = 50 + clampedPanY - vbH / 2;
  return { vbX, vbY, vbW, vbH, clampedPanX, clampedPanY };
}

function buildStarterTokens(gameId: string, heroes: TierEntry[]): PlacedHeroToken[] {
  if (heroes.length === 0) return [];

  const usedIds = new Set<string>();
  const pickByNames = (preferred: string[], fallbackIdx: number): TierEntry => {
    for (const q of preferred) {
      const found = heroes.find(
        (h) =>
          !usedIds.has(h.id) &&
          (h.name.toLowerCase() === q.toLowerCase() ||
            h.assetKey.toLowerCase() === q.toLowerCase())
      );
      if (found) {
        usedIds.add(found.id);
        return found;
      }
    }
    const unused = heroes.find((h) => !usedIds.has(h.id));
    if (unused) {
      usedIds.add(unused.id);
      return unused;
    }
    return heroes[fallbackIdx % heroes.length];
  };

  const makeToken = (
    hero: TierEntry,
    team: 'ally' | 'enemy',
    x: number,
    y: number,
    slot: number,
    laneLabel: string
  ): PlacedHeroToken => ({
    instanceId: `starter-${team}-${slot}-${hero.id}`,
    heroId: hero.id,
    heroKey: gameId === 'lol' ? hero.assetKey : String(hero.numericId ?? hero.id),
    name: hero.name,
    assetKey: hero.assetKey,
    portraitUrl: hero.portraitUrl,
    avatarHue: hero.avatarHue,
    team,
    laneLabel,
    x,
    y,
    activeRanges: [],
  });

  if (gameId === 'lol') {
    const blueTop = pickByNames(['Darius', 'Aatrox', 'Garen', 'Camille'], 0);
    const blueJg = pickByNames(['Viego', 'Jarvan IV', 'Khazix', 'Graves'], 1);
    const blueMid = pickByNames(['Ahri', 'Orianna', 'Syndra', 'Viktor'], 2);
    const blueAdc = pickByNames(['Caitlyn', 'Ezreal', 'Ashe', 'Kaisa'], 3);
    const blueSup = pickByNames(['Thresh', 'Nautilus', 'Leona', 'Lulu'], 4);

    const redTop = pickByNames(['Renekton', 'Sett', 'Mordekaiser', 'Irelia'], 5);
    const redJg = pickByNames(['Lee Sin', 'LeeSin', 'Ekko', 'Sylas'], 6);
    const redMid = pickByNames(['Lux', 'Xerath', 'Zed', 'Yasuo'], 7);
    const redAdc = pickByNames(['Jinx', 'Miss Fortune', 'MissFortune', 'Kaisa'], 8);
    const redSup = pickByNames(['Morgana', 'Pyke', 'Blitzcrank', 'Lulu'], 9);

    return [
      makeToken(blueTop, 'ally', 11.5, 20.5, 1, 'Top'),
      makeToken(blueJg, 'ally', 30.5, 50.5, 2, 'Jungle'),
      makeToken(blueMid, 'ally', 45.5, 54.0, 3, 'Mid'),
      makeToken(blueAdc, 'ally', 77.5, 89.5, 4, 'ADC'),
      makeToken(blueSup, 'ally', 82.0, 86.0, 5, 'Support'),
      makeToken(redJg, 'enemy', 68.5, 49.5, 6, 'Jungle'),
      makeToken(redTop, 'enemy', 20.5, 11.5, 7, 'Top'),
      makeToken(redMid, 'enemy', 54.5, 46.0, 8, 'Mid'),
      makeToken(redAdc, 'enemy', 89.5, 76.5, 9, 'ADC'),
      makeToken(redSup, 'enemy', 85.8, 80.5, 10, 'Support'),
    ];
  }

  const aLeft1 = pickByNames(['Haze', 'Wraith'], 0);
  const aLeft2 = pickByNames(['Abrams', 'Kelvin'], 1);
  const aMid1 = pickByNames(['Seven', 'Pocket'], 2);
  const aMid2 = pickByNames(['Dynamo', 'Ivy'], 3);
  const aRight1 = pickByNames(['Wraith', 'McGinnis'], 4);
  const aRight2 = pickByNames(['Viscous', 'Warden'], 5);

  const eLeft1 = pickByNames(['Infernus', 'Lash'], 6);
  const eLeft2 = pickByNames(['Shiv', 'Bebop'], 7);
  const eMid1 = pickByNames(['Vindicta', 'Paradox'], 8);
  const eMid2 = pickByNames(['Lash', 'Yamato'], 9);
  const eRight1 = pickByNames(['Grey Talon', 'Mirage'], 10);
  const eRight2 = pickByNames(['Lady Geist', 'Mo & Krill'], 11);

  return [
    makeToken(aLeft1, 'ally', 14.5, 54.5, 1, 'York'),
    makeToken(aLeft2, 'ally', 16.5, 65.5, 2, 'York'),
    makeToken(aMid1, 'ally', 48.8, 56.2, 3, 'Broadway'),
    makeToken(aMid2, 'ally', 46.5, 64.0, 4, 'Broadway'),
    makeToken(aRight1, 'ally', 84.5, 54.5, 5, 'Greenwich'),
    makeToken(aRight2, 'ally', 82.5, 65.5, 6, 'Greenwich'),
    makeToken(eMid1, 'enemy', 51.2, 43.8, 7, 'Broadway'),
    makeToken(eMid2, 'enemy', 53.5, 36.0, 8, 'Broadway'),
    makeToken(eLeft1, 'enemy', 15.5, 45.5, 9, 'York'),
    makeToken(eLeft2, 'enemy', 17.5, 34.5, 10, 'York'),
    makeToken(eRight1, 'enemy', 85.5, 45.5, 11, 'Greenwich'),
    makeToken(eRight2, 'enemy', 83.5, 34.5, 12, 'Greenwich'),
  ];
}

interface ExtractedAbilityRangeInfo {
  value: number;
  unit: 'units' | 'meters';
  displayText: string;
  badgeText: string;
  isGlobal?: boolean;
  secondaryRadius?: number;
  secondaryLabel?: string;
  widthNumeric?: number;
  coneAngleDeg?: number;
  officialShape?: AbilityShape;
}

function getAbilityRangeInfo(
  gameId: string,
  ability: LiveAbilityInfo
): ExtractedAbilityRangeInfo | null {
  const unit = ability.rangeUnit ?? (gameId === 'lol' ? 'units' : 'meters');
  if (ability.isGlobalRange) {
    const compactSec =
      ability.secondaryRadius && ability.secondaryRadius > 0
        ? unit === 'units'
          ? ` + ${Math.round(ability.secondaryRadius)}u`
          : ` + ${Number(ability.secondaryRadius.toFixed(1))}m`
        : '';
    return {
      value: ability.rangeNumeric ?? (unit === 'units' ? 14870 : 546.2),
      unit,
      displayText: `Global${compactSec}`,
      badgeText: `Global${compactSec}`,
      isGlobal: true,
      secondaryRadius: ability.secondaryRadius,
      secondaryLabel: ability.secondaryLabel,
      widthNumeric: ability.widthNumeric,
      coneAngleDeg: ability.coneAngleDeg,
      officialShape: ability.officialShape,
    };
  }
  if (ability.rangeNumeric && ability.rangeNumeric > 0) {
    if (unit === 'units' && ability.rangeNumeric > 15000) return null;
    if (unit === 'meters' && ability.rangeNumeric > 600) return null;
    const baseText =
      unit === 'units'
        ? `${Math.round(ability.rangeNumeric)} un.`
        : `${Number(ability.rangeNumeric.toFixed(1))}m`;
    const compactSec =
      ability.secondaryRadius && ability.secondaryRadius > 0
        ? unit === 'units'
          ? ` + ${Math.round(ability.secondaryRadius)}u`
          : ` + ${Number(ability.secondaryRadius.toFixed(1))}m`
        : '';
    return {
      value: ability.rangeNumeric,
      unit,
      displayText: `${baseText}${compactSec}`,
      badgeText: `${baseText}${compactSec}`,
      secondaryRadius: ability.secondaryRadius,
      secondaryLabel: ability.secondaryLabel,
      widthNumeric: ability.widthNumeric,
      coneAngleDeg: ability.coneAngleDeg,
      officialShape: ability.officialShape,
    };
  }
  if (ability.range) {
    const parts = ability.range
      .split('/')
      .map((p) => Number.parseFloat(p.replace(/[^\d.]/g, '')))
      .filter((n) => Number.isFinite(n) && n > 0);
    const num = parts.length > 0 ? Math.max(...parts) : NaN;
    if (Number.isFinite(num) && num > 0) {
      const inferredUnit: 'units' | 'meters' =
        ability.range.includes('m') && gameId !== 'lol'
          ? 'meters'
          : gameId === 'lol'
            ? 'units'
            : 'meters';
      if ((inferredUnit === 'units' && num > 50 && num <= 15000) || (inferredUnit === 'meters' && num <= 150)) {
        const baseText =
          inferredUnit === 'units' ? `${Math.round(num)} un.` : `${Number(num.toFixed(1))}m`;
        return {
          value: num,
          unit: inferredUnit,
          displayText: baseText,
          badgeText: baseText,
          secondaryRadius: ability.secondaryRadius,
          secondaryLabel: ability.secondaryLabel,
          widthNumeric: ability.widthNumeric,
          coneAngleDeg: ability.coneAngleDeg,
          officialShape: ability.officialShape,
        };
      }
    }
  }
  return null;
}

function buildConePath(cx: number, cy: number, radius: number, angleDeg: number, totalSpreadDeg = 56): string {
  const clampedSpread = clamp(totalSpreadDeg, 12, 350);
  const halfSpread = clampedSpread / 2;
  const rad1 = ((angleDeg - halfSpread) * Math.PI) / 180;
  const rad2 = ((angleDeg + halfSpread) * Math.PI) / 180;
  const x1 = cx + radius * Math.cos(rad1);
  const y1 = cy + radius * Math.sin(rad1);
  const x2 = cx + radius * Math.cos(rad2);
  const y2 = cy + radius * Math.sin(rad2);
  const largeArcFlag = clampedSpread > 180 ? 1 : 0;
  return `M ${cx} ${cy} L ${x1} ${y1} A ${radius} ${radius} 0 ${largeArcFlag} 1 ${x2} ${y2} Z`;
}

function buildDonutRingPath(cx: number, cy: number, outerR: number, innerR: number): string {
  const safeInner = Math.max(0.25, Math.min(outerR - 0.15, innerR));
  return [
    `M ${cx - outerR} ${cy}`,
    `a ${outerR} ${outerR} 0 1 0 ${outerR * 2} 0`,
    `a ${outerR} ${outerR} 0 1 0 ${-outerR * 2} 0`,
    `M ${cx - safeInner} ${cy}`,
    `a ${safeInner} ${safeInner} 0 1 0 ${safeInner * 2} 0`,
    `a ${safeInner} ${safeInner} 0 1 0 ${-safeInner * 2} 0`,
    'Z',
  ].join(' ');
}

function buildPerpendicularWallPoints(
  cx: number,
  cy: number,
  halfLength: number,
  halfThickness: number,
  angleDeg: number
): string {
  const rad = (angleDeg * Math.PI) / 180;
  // Wall runs perpendicular to the cast angle
  const dirX = Math.cos(rad);
  const dirY = Math.sin(rad);
  const perpX = -dirY;
  const perpY = dirX;
  const p1x = cx + perpX * halfLength + dirX * halfThickness;
  const p1y = cy + perpY * halfLength + dirY * halfThickness;
  const p2x = cx - perpX * halfLength + dirX * halfThickness;
  const p2y = cy - perpY * halfLength + dirY * halfThickness;
  const p3x = cx - perpX * halfLength - dirX * halfThickness;
  const p3y = cy - perpY * halfLength - dirY * halfThickness;
  const p4x = cx + perpX * halfLength - dirX * halfThickness;
  const p4y = cy + perpY * halfLength - dirY * halfThickness;
  return `${p1x},${p1y} ${p2x},${p2y} ${p3x},${p3y} ${p4x},${p4y}`;
}

function buildDirectionalRectPoints(
  cx: number,
  cy: number,
  length: number,
  halfWidth: number,
  angleDeg: number
): string {
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const px = -sin * halfWidth;
  const py = cos * halfWidth;
  const ex = cx + cos * length;
  const ey = cy + sin * length;
  return `${cx + px},${cy + py} ${ex + px},${ey + py} ${ex - px},${ey - py} ${cx - px},${cy - py}`;
}

export function TacticalMapView({
  game,
  liveMapData,
  allHeroes = [],
  ddragonVersion,
}: TacticalMapViewProps) {
  const { t } = useI18n();

  // --- Unified Canvas Tool & Layer State ---
  const [tool, setTool] = useState<DrawTool>('select');
  const [inkColor, setInkColor] = useState<string>(INK_COLORS[0].hex);
  const [showStructures, setShowStructures] = useState(true);
  const [showCamps, setShowCamps] = useState(true);
  const [showGrid, setShowGrid] = useState(false);
  const [deadlockLayer, setDeadlockLayer] = useState<DeadlockSvgLayer>('surface');

  // --- Floating Game HUD Drawer Toggles ---
  const [rosterOpen, setRosterOpen] = useState(false);
  const [abilitiesOpen, setAbilitiesOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' && window.innerWidth >= 1024
  );

  // --- Official HD Satellite PNG Super-Resolution State (Zero Blur on 1x..4x Zoom) ---
  const [enhancedSurfaceUrl, setEnhancedSurfaceUrl] = useState<string | null>(null);
  const [enhancedOverlayUrl, setEnhancedOverlayUrl] = useState<string | null>(null);
  const [surfaceLoadFailed, setSurfaceLoadFailed] = useState(false);
  const [usedFallbackSurface, setUsedFallbackSurface] = useState(false);

  // --- Hover Tooltips (projected directly over hovered coordinate) ---
  const [hoveredStructure, setHoveredStructure] = useState<LiveMapObjective | null>(null);
  const [hoveredCamp, setHoveredCamp] = useState<LiveMapNeutralCamp | null>(null);

  // --- Drawings & Annotations ---
  const [strokes, setStrokes] = useState<DrawStroke[]>([]);
  const [arrows, setArrows] = useState<DrawArrow[]>([]);
  const [notes, setNotes] = useState<MapTextNote[]>([]);
  const [undoStack, setUndoStack] = useState<Array<'stroke' | 'arrow' | 'note'>>([]);
  const [draftStroke, setDraftStroke] = useState<DrawStroke | null>(null);
  const [draftArrow, setDraftArrow] = useState<DrawArrow | null>(null);
  const [pendingTextPos, setPendingTextPos] = useState<{ x: number; y: number } | null>(null);
  const [pendingTextValue, setPendingTextValue] = useState('');

  // --- Placed Units & Full-Roster Picker (Search + Scroll + Pagination) ---
  const [tokens, setTokens] = useState<PlacedHeroToken[]>(() =>
    buildStarterTokens(game.id, allHeroes)
  );
  const [selectedTokenId, setSelectedTokenId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<
    | { kind: 'token' | 'note'; id: string }
    | { kind: 'aim' | 'vector-tip'; tokenId: string; ringId: string }
    | null
  >(null);
  const [spawnTeam, setSpawnTeam] = useState<'ally' | 'enemy'>('enemy');
  const [heroSearch, setHeroSearch] = useState('');
  const [rosterPage, setRosterPage] = useState(1);
  const [showAllRoster, setShowAllRoster] = useState(false);
  const [heroDetailCache, setHeroDetailCache] = useState<Record<string, LiveHeroDetail>>({});
  const [loadingHeroKey, setLoadingHeroKey] = useState<string | null>(null);
  const [expandedAbilities, setExpandedAbilities] = useState<Record<string, boolean>>({});

  // --- Native SVG viewBox Zoom & Pan (0% Blur at 1x..4x) ---
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const panOriginRef = useRef<{
    clientX: number;
    clientY: number;
    startPanX: number;
    startPanY: number;
  } | null>(null);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState<number>(640);
  const initializedForGameRef = useRef<string>('');

  // Keep the tactical stage strictly 1:1 square inside the available viewport
  // so placed tokens & ability ranges stay 100% locked to SVG coordinates whenever drawers open/close.
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const measure = () => {
      const style = window.getComputedStyle(vp);
      const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
      const padY = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
      const availW = Math.max(0, vp.clientWidth - padX);
      const availH = Math.max(0, vp.clientHeight - padY);
      setStageSize(computeSquareStageSize(availW, availH, 240));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(vp);
    return () => ro.disconnect();
  }, [rosterOpen, abilitiesOpen]);

  // Compute current SVG viewBox
  const vb = useMemo(() => computeViewBox(zoom, pan), [zoom, pan]);

  // Project map coordinate (0..100) to visible stage percentage (0..100)
  const toScreenPct = useCallback(
    (mx: number, my: number) => ({
      sx: ((mx - vb.vbX) / vb.vbW) * 100,
      sy: ((my - vb.vbY) / vb.vbH) * 100,
    }),
    [vb]
  );

  // Convert pointer client coordinates to exact SVG map coordinate (0..100)
  const getMapCoords = useCallback(
    (clientX: number, clientY: number) => {
      const rect = stageRef.current?.getBoundingClientRect();
      if (!rect || rect.width === 0 || rect.height === 0) return { x: 50, y: 50 };
      const relX = clamp((clientX - rect.left) / rect.width, 0, 1);
      const relY = clamp((clientY - rect.top) / rect.height, 0, 1);
      return {
        x: clamp(vb.vbX + relX * vb.vbW, 0.5, 99.5),
        y: clamp(vb.vbY + relY * vb.vbH, 0.5, 99.5),
      };
    },
    [vb]
  );

  // Initialize starter formations when live heroes load or game changes
  useEffect(() => {
    if (allHeroes.length > 0 && initializedForGameRef.current !== game.id) {
      initializedForGameRef.current = game.id;
      const starters = buildStarterTokens(game.id, allHeroes);
      setTokens(starters);
      const firstEnemy = starters.find((tk) => tk.team === 'enemy') ?? starters[0] ?? null;
      setSelectedTokenId(firstEnemy?.instanceId ?? null);
    }
  }, [game.id, allHeroes]);

  // Official satellite PNG sources for the active game
  const primarySurfaceSource = useMemo(() => {
    if (game.id === 'lol') {
      return (
        liveMapData?.primaryImageUrl ||
        `https://ddragon.leagueoflegends.com/cdn/${ddragonVersion || game.ddragonVersion || '16.24.1'}/img/map/map11.png`
      );
    }
    return liveMapData?.primaryImageUrl || DEADLOCK_SURFACE_PNG;
  }, [game.id, liveMapData?.primaryImageUrl, ddragonVersion, game.ddragonVersion]);

  const fallbackSurfaceSource = useMemo(() => {
    if (game.id === 'lol') {
      return LOL_COMMUNITY_DRAGON_MAP_PNG;
    }
    return DEADLOCK_SURFACE_PNG;
  }, [game.id]);

  const activeSurfaceSource = usedFallbackSurface ? fallbackSurfaceSource : primarySurfaceSource;

  const activeTunnelSource = useMemo(() => {
    if (game.id !== 'deadlock') return null;
    if (deadlockLayer === 'mid_tunnels') return DEADLOCK_MID_TUNNELS_PNG;
    if (deadlockLayer === 'underground') return DEADLOCK_RAT_TUNNELS_PNG;
    return null;
  }, [game.id, deadlockLayer]);

  // Pre-enhance the official satellite PNG into a 2048x2048 sharpened HD texture
  useEffect(() => {
    let cancelled = false;
    setEnhancedSurfaceUrl(null);
    setSurfaceLoadFailed(false);
    void getSuperResolvedMapUrl(activeSurfaceSource, {
      targetSize: 2048,
      sharpenAmount: game.id === 'lol' ? 0.68 : 0.56,
    }).then((res) => {
      if (!cancelled) {
        setEnhancedSurfaceUrl(res.url);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeSurfaceSource, game.id]);

  // Pre-enhance Deadlock Mid/Rat Tunnel official PNG overlays when active
  useEffect(() => {
    if (!activeTunnelSource) {
      setEnhancedOverlayUrl(null);
      return;
    }
    let cancelled = false;
    setEnhancedOverlayUrl(null);
    void getSuperResolvedMapUrl(activeTunnelSource, {
      targetSize: 2048,
      sharpenAmount: 0.6,
    }).then((res) => {
      if (!cancelled) {
        setEnhancedOverlayUrl(res.url);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeTunnelSource]);

  // Reset board cleanly when switching games
  useEffect(() => {
    setDeadlockLayer('surface');
    setUsedFallbackSurface(false);
    setSurfaceLoadFailed(false);
    setStrokes([]);
    setArrows([]);
    setNotes([]);
    setUndoStack([]);
    setPendingTextPos(null);
    setHeroSearch('');
    setRosterPage(1);
    setHoveredStructure(null);
    setHoveredCamp(null);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [game.id]);

  // Reset to page 1 whenever search query changes
  useEffect(() => {
    setRosterPage(1);
  }, [heroSearch]);

  const selectedToken = useMemo(
    () => tokens.find((tk) => tk.instanceId === selectedTokenId) ?? null,
    [tokens, selectedTokenId]
  );

  // Keep ability descriptions cleanly collapsed by default whenever switching hero or game
  useEffect(() => {
    setExpandedAbilities({});
  }, [selectedTokenId, game.id]);

  // Fetch official abilities & attack range whenever a hero token is selected
  useEffect(() => {
    if (!selectedToken) return;
    const cacheKey = `${game.id}:${selectedToken.heroKey.toLowerCase()}`;
    if (heroDetailCache[cacheKey]) return;

    let cancelled = false;
    setLoadingHeroKey(cacheKey);
    fetchLiveHeroDetail(game.id, selectedToken.heroKey)
      .then((detail) => {
        if (!cancelled && detail) {
          setHeroDetailCache((prev) => ({ ...prev, [cacheKey]: detail }));
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingHeroKey(null);
      });

    return () => {
      cancelled = true;
    };
  }, [game.id, selectedToken, heroDetailCache]);

  const selectedHeroDetail: LiveHeroDetail | null = useMemo(() => {
    if (!selectedToken) return null;
    const cacheKey = `${game.id}:${selectedToken.heroKey.toLowerCase()}`;
    return heroDetailCache[cacheKey] ?? null;
  }, [game.id, selectedToken, heroDetailCache]);

  // Non-passive mouse-wheel zoom locked to the SVG stage (never scrolls page)
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const relX = clamp((e.clientX - rect.left) / rect.width, 0, 1);
      const relY = clamp((e.clientY - rect.top) / rect.height, 0, 1);

      const delta = e.deltaY < 0 ? 0.3 : -0.3;
      setZoom((prevZoom) => {
        const nextZoom = Number(clamp(prevZoom + delta, 1, 4).toFixed(2));
        if (nextZoom === 1) {
          setPan({ x: 0, y: 0 });
        } else if (nextZoom !== prevZoom) {
          setPan((prevPan) => {
            const curVb = computeViewBox(prevZoom, prevPan);
            const focusMapX = curVb.vbX + relX * curVb.vbW;
            const focusMapY = curVb.vbY + relY * curVb.vbH;
            const nextVbW = 100 / nextZoom;
            const nextVbH = 100 / nextZoom;
            const nextVbX = focusMapX - relX * nextVbW;
            const nextVbY = focusMapY - relY * nextVbH;
            const nextPanX = nextVbX + nextVbW / 2 - 50;
            const nextPanY = nextVbY + nextVbH / 2 - 50;
            const maxOff = (100 - nextVbW) / 2;
            return {
              x: clamp(nextPanX, -maxOff, maxOff),
              y: clamp(nextPanY, -maxOff, maxOff),
            };
          });
        }
        return nextZoom;
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      if (last === 'stroke') setStrokes((s) => s.slice(0, -1));
      if (last === 'arrow') setArrows((a) => a.slice(0, -1));
      if (last === 'note') setNotes((n) => n.slice(0, -1));
      return prev.slice(0, -1);
    });
  }, []);

  // Keyboard shortcuts (V/H/P/A/T/E, Ctrl+Z, Escape)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'v') setTool('select');
      else if (key === 'h') setTool('pan');
      else if (key === 'p') setTool('pen');
      else if (key === 'a') setTool('arrow');
      else if (key === 't') setTool('text');
      else if (key === 'e') setTool('eraser');
      else if (key === 'escape') {
        setPendingTextPos(null);
        setDraftStroke(null);
        setDraftArrow(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo]);

  const handleZoomStep = (delta: number) => {
    setZoom((prev) => {
      const next = Number(clamp(prev + delta, 1, 4).toFixed(2));
      if (next === 1) {
        setPan({ x: 0, y: 0 });
      } else {
        const maxOff = (100 - 100 / next) / 2;
        setPan((p) => ({ x: clamp(p.x, -maxOff, maxOff), y: clamp(p.y, -maxOff, maxOff) }));
      }
      return next;
    });
  };

  const handleResetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const handleClearDrawings = () => {
    setStrokes([]);
    setArrows([]);
    setNotes([]);
    setUndoStack([]);
    setPendingTextPos(null);
  };

  const handleResetFormation = () => {
    const starters = buildStarterTokens(game.id, allHeroes);
    setTokens(starters);
    const firstEnemy = starters.find((tk) => tk.team === 'enemy') ?? starters[0] ?? null;
    setSelectedTokenId(firstEnemy?.instanceId ?? null);
  };

  const handleSpawnHero = (hero: TierEntry) => {
    const count = tokens.filter((tk) => tk.team === spawnTeam).length;
    const baseX = spawnTeam === 'ally' ? 32 + (count % 4) * 6 : 68 - (count % 4) * 6;
    const baseY = spawnTeam === 'ally' ? 66 - Math.floor(count / 4) * 7 : 34 + Math.floor(count / 4) * 7;
    const created: PlacedHeroToken = {
      instanceId: `hero-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      heroId: hero.id,
      heroKey: game.id === 'lol' ? hero.assetKey : String(hero.numericId ?? hero.id),
      name: hero.name,
      assetKey: hero.assetKey,
      portraitUrl: hero.portraitUrl,
      avatarHue: hero.avatarHue,
      team: spawnTeam,
      x: clamp(baseX, 8, 92),
      y: clamp(baseY, 8, 92),
      activeRanges: [],
    };
    setTokens((prev) => [...prev, created]);
    setSelectedTokenId(created.instanceId);
    setAbilitiesOpen(true);
    setTool('select');
  };

  const handleRemoveToken = (instanceId: string) => {
    setTokens((prev) => prev.filter((tk) => tk.instanceId !== instanceId));
    if (selectedTokenId === instanceId) {
      setSelectedTokenId(null);
    }
  };

  const handleToggleAbilityRange = (
    tokenId: string,
    ringSpec: {
      id: string;
      label: string;
      value: number;
      unit: 'units' | 'meters';
      displayText: string;
      officialShape: AbilityShape;
      secondaryRadius?: number;
      secondaryLabel?: string;
      widthNumeric?: number;
      coneAngleDeg?: number;
      isGlobal?: boolean;
      color?: string;
    }
  ) => {
    setTokens((prev) =>
      prev.map((tk) => {
        if (tk.instanceId !== tokenId) return tk;
        const exists = tk.activeRanges.some((r) => r.id === ringSpec.id);
        if (exists) {
          return {
            ...tk,
            activeRanges: tk.activeRanges.filter((r) => r.id !== ringSpec.id),
          };
        }
        const defaultAngle = tk.team === 'ally' ? -45 : 135;
        const defaultTargetX = tk.team === 'ally' ? clamp(tk.x + 22, 10, 90) : clamp(tk.x - 22, 10, 90);
        const defaultTargetY = tk.team === 'ally' ? clamp(tk.y - 22, 10, 90) : clamp(tk.y + 22, 10, 90);
        return {
          ...tk,
          activeRanges: [
            ...tk.activeRanges,
            {
              ...ringSpec,
              shape: ringSpec.officialShape,
              angleDeg: defaultAngle,
              vectorAngleDeg: defaultAngle - 35,
              targetDistRatio: ringSpec.officialShape === 'line-aoe' ? 0.92 : 0.85,
              targetX: defaultTargetX,
              targetY: defaultTargetY,
            },
          ],
        };
      })
    );
  };

  const handleUpdateRingShape = (tokenId: string, ringId: string, nextShape: AbilityShape) => {
    setTokens((prev) =>
      prev.map((tk) => {
        if (tk.instanceId !== tokenId) return tk;
        return {
          ...tk,
          activeRanges: tk.activeRanges.map((r) =>
            r.id === ringId ? { ...r, shape: nextShape } : r
          ),
        };
      })
    );
  };

  const handleClearTokenRanges = (tokenId: string) => {
    setTokens((prev) =>
      prev.map((tk) => (tk.instanceId === tokenId ? { ...tk, activeRanges: [] } : tk))
    );
  };

  // --- Pointer Interactions on the Unified SVG Board ---
  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button === 1 || tool === 'pan') {
      e.preventDefault();
      setIsPanning(true);
      panOriginRef.current = {
        clientX: e.clientX,
        clientY: e.clientY,
        startPanX: vb.clampedPanX,
        startPanY: vb.clampedPanY,
      };
      return;
    }

    if (e.button !== 0) return;
    const pt = getMapCoords(e.clientX, e.clientY);

    if (tool === 'pen') {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDraftStroke({
        id: `stroke-${Date.now()}`,
        color: inkColor,
        width: 0.72,
        points: [pt],
      });
    } else if (tool === 'arrow') {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDraftArrow({
        id: `arrow-${Date.now()}`,
        color: inkColor,
        x1: pt.x,
        y1: pt.y,
        x2: pt.x,
        y2: pt.y,
      });
    } else if (tool === 'text') {
      setPendingTextPos(pt);
      setPendingTextValue('');
    }
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isPanning && panOriginRef.current) {
      const rect = stageRef.current?.getBoundingClientRect();
      if (!rect || !rect.width || !rect.height) return;
      const dxPct = ((e.clientX - panOriginRef.current.clientX) / rect.width) * vb.vbW;
      const dyPct = ((e.clientY - panOriginRef.current.clientY) / rect.height) * vb.vbH;
      const maxOff = (100 - vb.vbW) / 2;
      setPan({
        x: clamp(panOriginRef.current.startPanX - dxPct, -maxOff, maxOff),
        y: clamp(panOriginRef.current.startPanY - dyPct, -maxOff, maxOff),
      });
      return;
    }

    if (draggingId) {
      const pt = getMapCoords(e.clientX, e.clientY);
      if (draggingId.kind === 'token') {
        setTokens((prev) =>
          prev.map((tk) =>
            tk.instanceId === draggingId.id ? { ...tk, x: pt.x, y: pt.y } : tk
          )
        );
      } else if (draggingId.kind === 'note') {
        setNotes((prev) =>
          prev.map((n) => (n.id === draggingId.id ? { ...n, x: pt.x, y: pt.y } : n))
        );
      } else if (draggingId.kind === 'aim') {
        setTokens((prev) =>
          prev.map((tk) => {
            if (tk.instanceId !== draggingId.tokenId) return tk;
            const dx = pt.x - tk.x;
            const dy = pt.y - tk.y;
            const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
            const dist = Math.hypot(dx, dy);
            return {
              ...tk,
              activeRanges: tk.activeRanges.map((r) => {
                if (r.id !== draggingId.ringId) return r;
                if (r.shape === 'global-target') {
                  return { ...r, angleDeg, targetX: pt.x, targetY: pt.y };
                }
                if (
                  r.shape === 'target-aoe' ||
                  r.shape === 'line-aoe' ||
                  r.shape === 'vector-line' ||
                  r.shape === 'wall' ||
                  r.shape === 'tether'
                ) {
                  const maxR = Math.max(0.5, computeTrueMapRadiusPct(r.value, r.unit, 1));
                  const ratio = clamp(dist / maxR, 0.18, 1);
                  return { ...r, angleDeg, targetDistRatio: ratio };
                }
                return { ...r, angleDeg };
              }),
            };
          })
        );
      } else if (draggingId.kind === 'vector-tip') {
        setTokens((prev) =>
          prev.map((tk) => {
            if (tk.instanceId !== draggingId.tokenId) return tk;
            return {
              ...tk,
              activeRanges: tk.activeRanges.map((r) => {
                if (r.id !== draggingId.ringId) return r;
                const castR = computeTrueMapRadiusPct(r.value, r.unit, 1);
                const oRad = (r.angleDeg * Math.PI) / 180;
                const startX = tk.x + Math.cos(oRad) * castR * (r.targetDistRatio ?? 0.85);
                const startY = tk.y + Math.sin(oRad) * castR * (r.targetDistRatio ?? 0.85);
                const vectorAngleDeg =
                  (Math.atan2(pt.y - startY, pt.x - startX) * 180) / Math.PI;
                return { ...r, vectorAngleDeg };
              }),
            };
          })
        );
      }
      return;
    }

    if (draftStroke) {
      const pt = getMapCoords(e.clientX, e.clientY);
      setDraftStroke((prev) => {
        if (!prev) return null;
        const last = prev.points[prev.points.length - 1];
        if (last && Math.hypot(pt.x - last.x, pt.y - last.y) < 0.35) return prev;
        return { ...prev, points: [...prev.points, pt] };
      });
      return;
    }

    if (draftArrow) {
      const pt = getMapCoords(e.clientX, e.clientY);
      setDraftArrow((prev) => (prev ? { ...prev, x2: pt.x, y2: pt.y } : null));
    }
  };

  const handleStagePointerUp = () => {
    if (isPanning) {
      setIsPanning(false);
      panOriginRef.current = null;
    }
    if (draggingId) {
      setDraggingId(null);
    }
    if (draftStroke) {
      if (draftStroke.points.length >= 2) {
        setStrokes((prev) => [...prev, draftStroke]);
        setUndoStack((prev) => [...prev, 'stroke']);
      }
      setDraftStroke(null);
    }
    if (draftArrow) {
      const dist = Math.hypot(draftArrow.x2 - draftArrow.x1, draftArrow.y2 - draftArrow.y1);
      if (dist > 1.2) {
        setArrows((prev) => [...prev, draftArrow]);
        setUndoStack((prev) => [...prev, 'arrow']);
      }
      setDraftArrow(null);
    }
  };

  const handleSaveTextNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingTextPos) return;
    const text = pendingTextValue.trim();
    if (!text) {
      setPendingTextPos(null);
      return;
    }
    setNotes((prev) => [
      ...prev,
      { id: `note-${Date.now()}`, text, x: pendingTextPos.x, y: pendingTextPos.y, color: inkColor },
    ]);
    setUndoStack((prev) => [...prev, 'note']);
    setPendingTextPos(null);
    setPendingTextValue('');
  };

  // Full roster sorted alphabetically — never artificially capped so ALL characters of ANY game appear
  const sortedFullRoster = useMemo(() => {
    const source = allHeroes.length > 0 ? allHeroes : game.tierList;
    return [...source].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [allHeroes, game.tierList]);

  const filteredRoster = useMemo(() => {
    const q = heroSearch.trim().toLowerCase();
    if (!q) return sortedFullRoster;
    return sortedFullRoster.filter(
      (h) =>
        h.name.toLowerCase().includes(q) ||
        h.role.toLowerCase().includes(q) ||
        (h.functions ?? []).some((fn) => fn.toLowerCase().includes(q)) ||
        (h.lanes ?? []).some((ln) => ln.toLowerCase().includes(q))
    );
  }, [sortedFullRoster, heroSearch]);

  const paginatedRoster = useMemo(
    () =>
      showAllRoster
        ? paginateItems(filteredRoster, 1, Math.max(1, filteredRoster.length))
        : paginateItems(filteredRoster, rosterPage, ROSTER_PAGE_SIZE),
    [filteredRoster, rosterPage, showAllRoster]
  );

  const objectives = liveMapData?.objectives ?? [];
  const neutralCamps = liveMapData?.neutralCamps ?? [];
  const iconScale = 1 / Math.sqrt(zoom);
  const tokenScale = clamp(stageSize / 720, 0.72, 1);
  const sharpness = useMemo(() => computeAdaptiveSharpnessKernel(zoom), [zoom]);
  const displaySurfaceUrl = enhancedSurfaceUrl || activeSurfaceSource;
  const displayTunnelUrl = activeTunnelSource ? enhancedOverlayUrl || activeTunnelSource : null;

  // Tooltip screen projection
  const hoveredTooltip = useMemo(() => {
    if (hoveredStructure) {
      const pos = toScreenPct(hoveredStructure.x, hoveredStructure.y);
      return {
        xPct: pos.sx,
        yPct: pos.sy,
        title: hoveredStructure.label,
        subtitle: hoveredStructure.attackRange
          ? `${hoveredStructure.attackRange}${hoveredStructure.attackRangeUnit === 'meters' ? 'm' : ' un.'}`
          : hoveredStructure.spawnLabel || hoveredStructure.respawnLabel || '',
        detail: hoveredStructure.detailNote || hoveredStructure.respawnLabel || '',
        accent:
          hoveredStructure.colorHex ||
          (hoveredStructure.team === 'team0'
            ? game.id === 'deadlock'
              ? '#F59E0B'
              : '#38BDF8'
            : hoveredStructure.team === 'team1'
              ? game.id === 'deadlock'
                ? '#38BDF8'
                : '#F43F5E'
              : '#A855F7'),
      };
    }
    if (hoveredCamp) {
      const pos = toScreenPct(hoveredCamp.x, hoveredCamp.y);
      return {
        xPct: pos.sx,
        yPct: pos.sy,
        title: hoveredCamp.name,
        subtitle: `Spawn ${hoveredCamp.spawnLabel} · Respawn ${hoveredCamp.respawnLabel}`,
        detail: hoveredCamp.detailNote || '',
        accent: hoveredCamp.colorHex || '#34D399',
      };
    }
    return null;
  }, [hoveredStructure, hoveredCamp, toScreenPct, game.id]);

  // Selected token official auto-attack info
  const autoAttackInfo = useMemo(() => {
    const rawRange = selectedHeroDetail?.baseStats?.attackRange;
    if (!rawRange || rawRange <= 0) return null;
    const unit: 'units' | 'meters' = game.id === 'lol' ? 'units' : 'meters';
    return {
      value: rawRange,
      unit,
      displayText:
        unit === 'units'
          ? `${Math.round(rawRange)} un.`
          : `${Number(rawRange.toFixed(1))}m`,
    };
  }, [selectedHeroDetail, game.id]);

  const stageCursor =
    isPanning || tool === 'pan'
      ? isPanning
        ? 'cursor-grabbing'
        : 'cursor-grab'
      : tool === 'pen' || tool === 'arrow'
        ? 'cursor-crosshair'
        : tool === 'text'
          ? 'cursor-text'
          : tool === 'eraser'
            ? 'cursor-not-allowed'
            : 'cursor-default';

  return (
    <section
      className="relative w-full rounded-2xl border border-[var(--theme-border)] bg-[var(--theme-surface-alt)] shadow-2xl overflow-hidden flex flex-col"
      style={{ height: 'min(92vh, 940px)', minHeight: '760px' }}
      aria-label={t('map.title')}
    >
      {/* TOP INTEGRATED GAME HUD BAR */}
      <header className="relative z-30 flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[var(--theme-surface)]/95 backdrop-blur-md border-b border-[var(--theme-border)]">
        {/* Left: Board Title + SVG Badge + Deadlock Layer Selector */}
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="flex items-center gap-2">
            <span
              className="h-2.5 w-2.5 rounded-xs shrink-0"
              style={{ backgroundColor: 'var(--game-accent)' }}
            />
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white tracking-tight truncate">
              {t('map.title')} · {game.tacticalMap.mapName}
            </h2>
            <span className="hidden sm:inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-mono-tabular font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
              <Sparkles className="h-2.5 w-2.5" />
              {t('map.vectorBadge')}
            </span>
          </div>

          {game.id === 'deadlock' && (
            <div className="flex items-center gap-1 rounded-lg bg-[var(--theme-surface-alt)] border border-[var(--theme-border)] p-0.5">
              {(
                [
                  { id: 'surface', label: t('map.layer.surface') },
                  { id: 'mid_tunnels', label: t('map.layer.midTunnels') },
                  { id: 'underground', label: t('map.layer.underground') },
                ] as Array<{ id: DeadlockSvgLayer; label: string }>
              ).map((layer) => (
                <button
                  key={layer.id}
                  type="button"
                  onClick={() => setDeadlockLayer(layer.id)}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                    deadlockLayer === layer.id
                      ? layer.id === 'surface'
                        ? 'bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/40'
                        : 'bg-sky-500/20 text-sky-800 dark:text-sky-200 border border-sky-500/40'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {layer.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right: Quick Layer Toggles + Floating HUD Drawer Triggers */}
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Layer toggles */}
          <button
            type="button"
            onClick={() => setShowStructures((v) => !v)}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border transition-colors ${
              showStructures
                ? 'bg-[var(--game-accent)]/15 border-[var(--game-accent)]/50 text-slate-900 dark:text-white font-semibold'
                : 'bg-[var(--theme-surface-alt)] border-[var(--theme-border)] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Shield className="h-3 w-3" />
            <span className="hidden md:inline">{t('map.layer.structures')}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowCamps((v) => !v)}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border transition-colors ${
              showCamps
                ? 'bg-[var(--game-accent)]/15 border-[var(--game-accent)]/50 text-slate-900 dark:text-white font-semibold'
                : 'bg-[var(--theme-surface-alt)] border-[var(--theme-border)] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Layers className="h-3 w-3" />
            <span className="hidden md:inline">{t('map.layer.camps')}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowGrid((v) => !v)}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border transition-colors ${
              showGrid
                ? 'bg-[var(--game-accent)]/15 border-[var(--game-accent)]/50 text-slate-900 dark:text-white font-semibold'
                : 'bg-[var(--theme-surface-alt)] border-[var(--theme-border)] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Grid3X3 className="h-3 w-3" />
            <span className="hidden xl:inline">{t('map.layer.grid')}</span>
          </button>

          <span className="h-4 w-px bg-[var(--theme-border)] mx-0.5 hidden sm:block" />

          {/* Floating HUD Drawer Toggles */}
          <button
            type="button"
            onClick={() => setRosterOpen((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors ${
              rosterOpen
                ? 'border-[var(--game-accent)] bg-[var(--game-accent)] text-[var(--game-accent-fg)]'
                : 'border-[var(--theme-border)] bg-[var(--theme-surface-alt)] text-slate-800 dark:text-slate-200 hover:border-[var(--game-accent)]/60'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            <span>{t('map.hud.roster')}</span>
            <span className="font-mono-tabular text-[10px] opacity-80">({sortedFullRoster.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setAbilitiesOpen((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors ${
              abilitiesOpen
                ? 'border-sky-500/60 bg-sky-500/20 text-sky-900 dark:text-sky-200'
                : 'border-[var(--theme-border)] bg-[var(--theme-surface-alt)] text-slate-800 dark:text-slate-200 hover:border-sky-500/50'
            }`}
          >
            <Swords className="h-3.5 w-3.5" />
            <span>{t('map.hud.abilities')}</span>
          </button>
        </div>
      </header>

      {/* MAIN FULL-BLEED INTERACTIVE MAP VIEWPORT */}
      <div
        ref={viewportRef}
        className={`relative flex-1 min-h-0 flex items-center justify-center bg-[var(--theme-canvas)] overflow-hidden select-none pt-3 pb-16 px-3 ${
          rosterOpen ? 'lg:pl-[312px]' : ''
        } ${abilitiesOpen ? 'lg:pr-[336px]' : ''}`}
      >
        {/* Strictly 1:1 Square Pure Vector SVG Tactical Stage (measured via ResizeObserver) */}
        <div
          ref={stageRef}
          data-testid="tactical-map-stage"
          onPointerDown={handleStagePointerDown}
          onPointerMove={handleStagePointerMove}
          onPointerUp={handleStagePointerUp}
          onPointerCancel={handleStagePointerUp}
          style={{ width: `${stageSize}px`, height: `${stageSize}px` }}
          className={`relative shrink-0 overflow-hidden rounded-xl border border-[var(--theme-border)] bg-[#090D14] shadow-xl touch-none ${stageCursor}`}
        >
          {/* MASTER TACTICAL SVG (HD Super-Resolved Official Satellite PNG + Adaptive Zoom Sharpening + Vector Overlays) */}
          <svg
            viewBox={`${vb.vbX} ${vb.vbY} ${vb.vbW} ${vb.vbH}`}
            preserveAspectRatio="xMidYMid meet"
            className="h-full w-full block"
          >
            <defs>
              {INK_COLORS.map((c) => (
                <marker
                  key={c.hex}
                  id={`arrow-head-${c.hex.replace('#', '')}`}
                  markerWidth="4.2"
                  markerHeight="4.2"
                  refX="3.1"
                  refY="2.1"
                  orient="auto"
                >
                  <path d="M 0 0 L 4.2 2.1 L 0 4.2 z" fill={c.hex} />
                </marker>
              ))}
              {/* Dynamic Unsharp-Mask SVG Filter that ramps smoothly with zoom (1.15x..4x) so satellite PNG never blurs */}
              <filter
                id="tactical-hd-sharpen"
                x="-2%"
                y="-2%"
                width="104%"
                height="104%"
                colorInterpolationFilters="sRGB"
              >
                <feConvolveMatrix
                  order="3"
                  preserveAlpha="true"
                  edgeMode="duplicate"
                  kernelMatrix={sharpness.kernelMatrix}
                />
              </filter>
            </defs>

            {/* 1. Official HD Super-Resolved Satellite Map (2048x2048 + Adaptive Zoom Sharpening) */}
            {!surfaceLoadFailed ? (
              <g id="tactical-satellite-base">
                <rect x="0" y="0" width="100" height="100" fill="#090D14" />
                <image
                  href={displaySurfaceUrl}
                  x="0"
                  y="0"
                  width="100"
                  height="100"
                  preserveAspectRatio="none"
                  opacity={game.id === 'deadlock' && deadlockLayer !== 'surface' ? 0.44 : 1}
                  filter={sharpness.active ? 'url(#tactical-hd-sharpen)' : undefined}
                  onError={() => {
                    if (!usedFallbackSurface && fallbackSurfaceSource !== primarySurfaceSource) {
                      setUsedFallbackSurface(true);
                    } else {
                      setSurfaceLoadFailed(true);
                    }
                  }}
                />

                {/* Deadlock Official Mid Tunnels / Underground Rat Tunnels HD PNG Overlay */}
                {game.id === 'deadlock' && displayTunnelUrl && (
                  <image
                    href={displayTunnelUrl}
                    x="0"
                    y="0"
                    width="100"
                    height="100"
                    preserveAspectRatio="none"
                    opacity={0.96}
                    filter={sharpness.active ? 'url(#tactical-hd-sharpen)' : undefined}
                  />
                )}

                {/* Crisp Vector Deadlock Transit Zip-Lines on Surface Layer */}
                {game.id === 'deadlock' &&
                  deadlockLayer === 'surface' &&
                  liveMapData?.ziplinePaths &&
                  liveMapData.ziplinePaths.length > 0 && (
                    <g id="tactical-ziplines-overlay" pointerEvents="none" opacity={0.72}>
                      {liveMapData.ziplinePaths.map((zp) => {
                        if (!zp.points) return null;
                        return (
                          <polyline
                            key={zp.id}
                            points={zp.points}
                            fill="none"
                            stroke={zp.color || '#38BDF8'}
                            strokeWidth={0.34 * iconScale}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeDasharray={`${0.9 * iconScale} ${0.55 * iconScale}`}
                          />
                        );
                      })}
                    </g>
                  )}

                {/* Optional Crisp Vector Tactical Coordinate Grid */}
                {showGrid && (
                  <g id="tactical-grid-overlay" pointerEvents="none" opacity={0.28}>
                    {[10, 20, 30, 40, 50, 60, 70, 80, 90].map((pos) => (
                      <g key={`grid-${pos}`}>
                        <line
                          x1={pos}
                          y1={0}
                          x2={pos}
                          y2={100}
                          stroke="#94A3B8"
                          strokeWidth={pos === 50 ? 0.24 : 0.14}
                          strokeDasharray={pos === 50 ? undefined : '0.8 0.8'}
                        />
                        <line
                          x1={0}
                          y1={pos}
                          x2={100}
                          y2={pos}
                          stroke="#94A3B8"
                          strokeWidth={pos === 50 ? 0.24 : 0.14}
                          strokeDasharray={pos === 50 ? undefined : '0.8 0.8'}
                        />
                      </g>
                    ))}
                  </g>
                )}
              </g>
            ) : game.id === 'lol' ? (
              <LolSvgMapLayer showGrid={showGrid} />
            ) : (
              <DeadlockSvgMapLayer
                activeLayer={deadlockLayer}
                showGrid={showGrid}
                ziplinePaths={liveMapData?.ziplinePaths}
              />
            )}

            {/* 2. Hovered Structure True-Scale Attack Range Ring (Always 1:1 Real Scale) */}
            {showStructures && hoveredStructure && hoveredStructure.attackRange && (
              <circle
                cx={hoveredStructure.x}
                cy={hoveredStructure.y}
                r={computeTrueMapRadiusPct(
                  hoveredStructure.attackRange,
                  hoveredStructure.attackRangeUnit ?? (game.id === 'lol' ? 'units' : 'meters'),
                  1
                )}
                fill={hoveredStructure.team === 'team0' ? '#38BDF8' : '#F43F5E'}
                fillOpacity="0.14"
                stroke={hoveredStructure.team === 'team0' ? '#38BDF8' : '#FB7185'}
                strokeWidth={0.42 * iconScale}
                strokeDasharray={`${1.2 * iconScale} ${0.9 * iconScale}`}
                pointerEvents="none"
              />
            )}

            {/* 3. Live Structures (Towers, Inhibitors/Shrines, Unified Patron Pentagon, Nexus, Bosses, Urns) */}
            {showStructures && (
              <g id="tactical-structures-layer">
                {objectives.map((obj) => {
                  const isTeam0 = obj.team === 'team0';
                  const isTeam1 = obj.team === 'team1';
                  const fill =
                    obj.colorHex ||
                    (isTeam0
                      ? game.id === 'deadlock'
                        ? '#F59E0B'
                        : '#38BDF8'
                      : isTeam1
                        ? game.id === 'deadlock'
                          ? '#38BDF8'
                          : '#F43F5E'
                        : '#A855F7');
                  const isHovered = hoveredStructure?.id === obj.id;
                  const s = iconScale * (isHovered ? 1.25 : 1);

                  return (
                    <g
                      key={obj.id}
                      transform={`translate(${obj.x}, ${obj.y})`}
                      className="cursor-pointer"
                      onMouseEnter={() => {
                        setHoveredCamp(null);
                        setHoveredStructure(obj);
                      }}
                      onMouseLeave={() => setHoveredStructure((cur) => (cur?.id === obj.id ? null : cur))}
                    >
                      {/* Generous invisible hit circle for smooth hover */}
                      <circle r={2.3 * iconScale} fill="transparent" />

                      {obj.category === 'core' ? (
                        /* Unified Patron / Nexus Pentagon */
                        <polygon
                          points={`0,${-2.1 * s} ${2.0 * s},${-0.65 * s} ${1.25 * s},${1.7 * s} ${-1.25 * s},${1.7 * s} ${-2.0 * s},${-0.65 * s}`}
                          fill={fill}
                          stroke="#090D14"
                          strokeWidth={0.45 * s}
                        />
                      ) : obj.category === 'inhibitor' ? (
                        /* Inhibitor / Deadlock Shrine Diamond */
                        <polygon
                          points={`0,${-1.45 * s} ${1.45 * s},0 0,${1.45 * s} ${-1.45 * s},0`}
                          fill={fill}
                          stroke="#090D14"
                          strokeWidth={0.38 * s}
                        />
                      ) : obj.category === 'boss' ? (
                        /* Baron / Dragon / Mid-Boss Star Emblem */
                        <g>
                          <circle
                            r={2.15 * s}
                            fill="#111622"
                            stroke={fill}
                            strokeWidth={0.5 * s}
                          />
                          <polygon
                            points={`0,${-1.25 * s} ${0.95 * s},0 0,${1.25 * s} ${-0.95 * s},0`}
                            fill={fill}
                          />
                        </g>
                      ) : obj.category === 'buff' ? (
                        /* Soul Urn Altar Ring */
                        <circle
                          r={1.35 * s}
                          fill="#0F2C30"
                          stroke={fill}
                          strokeWidth={0.45 * s}
                        />
                      ) : (
                        /* Turret / Guardian / Walker */
                        <rect
                          x={-1.15 * s}
                          y={-1.15 * s}
                          width={2.3 * s}
                          height={2.3 * s}
                          rx={0.55 * s}
                          fill={fill}
                          stroke="#090D14"
                          strokeWidth={0.38 * s}
                        />
                      )}
                    </g>
                  );
                })}
              </g>
            )}

            {/* 4. Jungle Camps & Neutral Spawns */}
            {showCamps && (
              <g id="tactical-camps-layer">
                {neutralCamps.map((camp) => {
                  const isHovered = hoveredCamp?.id === camp.id;
                  const r = (isHovered ? 1.3 : 0.95) * iconScale;
                  return (
                    <g
                      key={camp.id}
                      transform={`translate(${camp.x}, ${camp.y})`}
                      className="cursor-pointer"
                      onMouseEnter={() => {
                        setHoveredStructure(null);
                        setHoveredCamp(camp);
                      }}
                      onMouseLeave={() => setHoveredCamp((cur) => (cur?.id === camp.id ? null : cur))}
                    >
                      <circle r={2.0 * iconScale} fill="transparent" />
                      <circle
                        r={r}
                        fill={camp.colorHex || '#34D399'}
                        fillOpacity="0.88"
                        stroke="#090D14"
                        strokeWidth={0.32 * iconScale}
                      />
                    </g>
                  );
                })}
              </g>
            )}

            {/* 5. Active Hero Ability Range Projections (True Scale + All 14 Precision Shapes) */}
            <g id="tactical-ability-ranges">
              {tokens.map((tk) =>
                tk.activeRanges.map((ring) => {
                  const radius = computeTrueMapRadiusPct(ring.value, ring.unit, 1);
                  const secRadius = ring.secondaryRadius
                    ? computeTrueMapRadiusPct(ring.secondaryRadius, ring.unit, 1)
                    : undefined;
                  const strokeColor = ring.color || (tk.team === 'ally' ? '#38BDF8' : '#FB7185');
                  const rad = (ring.angleDeg * Math.PI) / 180;
                  const distRatio = ring.targetDistRatio ?? 0.85;

                  // Compute interactive aim / target anchor per shape
                  const isGlobalLine = ring.shape === 'global-line';
                  const isGlobalTarget = ring.shape === 'global-target';
                  const isVectorLine = ring.shape === 'vector-line';
                  const isDualTarget =
                    ring.shape === 'target-aoe' ||
                    ring.shape === 'line-aoe' ||
                    ring.shape === 'vector-line' ||
                    ring.shape === 'wall' ||
                    ring.shape === 'tether';
                  const isMapWideGlobal = isGlobalTarget && !secRadius;

                  const aimDist = isGlobalLine
                    ? 24
                    : isDualTarget
                      ? radius * distRatio
                      : radius;
                  const aimX = isGlobalTarget
                    ? (ring.targetX ?? clamp(tk.x + 20, 8, 92))
                    : tk.x + Math.cos(rad) * aimDist;
                  const aimY = isGlobalTarget
                    ? (ring.targetY ?? clamp(tk.y - 20, 8, 92))
                    : tk.y + Math.sin(rad) * aimDist;

                  const hasAimHandle =
                    ring.shape !== 'area' && ring.shape !== 'ring' && !isMapWideGlobal;

                  const lineHalfWidth = computeTrueLineHalfWidthPct(
                    ring.widthNumeric,
                    ring.unit,
                    isGlobalLine
                  );

                  const vectorLength = secRadius ?? Math.max(2.6, radius * 0.72);
                  const vectorAngleDeg = ring.vectorAngleDeg ?? ring.angleDeg - 35;
                  const vectorGeo = isVectorLine
                    ? computeVectorLineGeometry(
                        tk.x,
                        tk.y,
                        radius,
                        ring.angleDeg,
                        distRatio,
                        vectorLength,
                        vectorAngleDeg,
                        lineHalfWidth
                      )
                    : null;

                  const arcGeo =
                    ring.shape === 'arc'
                      ? computeCurvedArcGeometry(tk.x, tk.y, aimX, aimY, lineHalfWidth, 0.34)
                      : null;

                  const boomerangGeo =
                    ring.shape === 'boomerang'
                      ? computeBoomerangGeometry(tk.x, tk.y, radius, ring.angleDeg, Math.max(lineHalfWidth, 0.65))
                      : null;

                  // Keep label cleanly positioned within 0..100 viewport bounds
                  const labelX = isMapWideGlobal
                    ? 50
                    : vectorGeo
                      ? clamp((vectorGeo.startX + vectorGeo.endX) / 2, 12, 88)
                      : hasAimHandle
                        ? clamp(aimX, 12, 88)
                        : clamp(tk.x, 12, 88);
                  const labelY = isMapWideGlobal
                    ? 6.2
                    : vectorGeo
                      ? clamp(Math.min(vectorGeo.startY, vectorGeo.endY) - 1.5 * iconScale, 4.5, 96)
                      : ring.shape === 'target-aoe' ||
                          ring.shape === 'line-aoe' ||
                          (isGlobalTarget && secRadius)
                        ? clamp(aimY - (secRadius ?? 2) - 1.3 * iconScale, 4.5, 96)
                        : hasAimHandle
                          ? clamp(aimY - 1.7 * iconScale, 4.5, 96)
                          : clamp(tk.y - radius - 1.1 * iconScale, 4.5, 96);

                  return (
                    <g key={`${tk.instanceId}-${ring.id}`} data-ability-shape={ring.shape}>
                      {/* 1. Radial Area centered on Hero */}
                      {ring.shape === 'area' && (
                        <circle
                          cx={tk.x}
                          cy={tk.y}
                          r={radius}
                          fill={strokeColor}
                          fillOpacity="0.16"
                          stroke={strokeColor}
                          strokeWidth={0.45 * iconScale}
                          strokeDasharray={`${1.2 * iconScale} ${0.7 * iconScale}`}
                          pointerEvents="none"
                        />
                      )}

                      {/* 2. Concentric Hollow Ring / Edge (Darius Q, Lillia Q, Seven Ult, Thresh R) */}
                      {ring.shape === 'ring' && (
                        <g pointerEvents="none">
                          <path
                            d={buildDonutRingPath(
                              tk.x,
                              tk.y,
                              radius,
                              secRadius && secRadius < radius ? secRadius : radius * 0.52
                            )}
                            fill={strokeColor}
                            fillOpacity="0.22"
                            fillRule="evenodd"
                          />
                          <circle
                            cx={tk.x}
                            cy={tk.y}
                            r={radius}
                            fill="none"
                            stroke={strokeColor}
                            strokeWidth={0.48 * iconScale}
                          />
                          <circle
                            cx={tk.x}
                            cy={tk.y}
                            r={secRadius && secRadius < radius ? secRadius : radius * 0.52}
                            fill="none"
                            stroke={strokeColor}
                            strokeOpacity="0.72"
                            strokeWidth={0.34 * iconScale}
                            strokeDasharray={`${0.9 * iconScale} ${0.7 * iconScale}`}
                          />
                        </g>
                      )}

                      {/* 3. Thrown / Targeted AoE (Cast Range + Aimable Impact Zone: Vindicta Stake, Lux E, Ziggs R, Kelvin Grenade) */}
                      {ring.shape === 'target-aoe' && (
                        <g pointerEvents="none">
                          {/* Outer Cast Range Boundary */}
                          <circle
                            cx={tk.x}
                            cy={tk.y}
                            r={radius}
                            fill={strokeColor}
                            fillOpacity="0.04"
                            stroke={strokeColor}
                            strokeOpacity="0.48"
                            strokeWidth={0.34 * iconScale}
                            strokeDasharray={`${1.3 * iconScale} ${0.9 * iconScale}`}
                          />
                          {/* Throw Trajectory Line */}
                          <line
                            x1={tk.x}
                            y1={tk.y}
                            x2={aimX}
                            y2={aimY}
                            stroke={strokeColor}
                            strokeOpacity="0.65"
                            strokeWidth={0.32 * iconScale}
                            strokeDasharray={`${0.9 * iconScale} ${0.65 * iconScale}`}
                          />
                          {/* Affected AoE Circle + Center Stake/Pin Reticle at Landing Point */}
                          <circle
                            cx={aimX}
                            cy={aimY}
                            r={secRadius ?? Math.max(1.1, Math.min(3.2, radius * 0.28))}
                            fill={strokeColor}
                            fillOpacity="0.24"
                            stroke={strokeColor}
                            strokeWidth={0.48 * iconScale}
                          />
                          <circle
                            cx={aimX}
                            cy={aimY}
                            r={0.55 * iconScale}
                            fill="#FFFFFF"
                            stroke={strokeColor}
                            strokeWidth={0.28 * iconScale}
                          />
                        </g>
                      )}

                      {/* 4. Directional Line / Projectile / Beam (True Proportional Width + Optional Tip Splash) */}
                      {ring.shape === 'line' && (
                        <g pointerEvents="none">
                          <polygon
                            points={buildDirectionalRectPoints(
                              tk.x,
                              tk.y,
                              radius,
                              lineHalfWidth,
                              ring.angleDeg
                            )}
                            fill={strokeColor}
                            fillOpacity="0.22"
                            stroke={strokeColor}
                            strokeWidth={0.38 * iconScale}
                          />
                          <line
                            x1={tk.x}
                            y1={tk.y}
                            x2={aimX}
                            y2={aimY}
                            stroke={strokeColor}
                            strokeWidth={0.32 * iconScale}
                            strokeDasharray={`${1.1 * iconScale} ${0.7 * iconScale}`}
                          />
                          {secRadius && (
                            <circle
                              cx={aimX}
                              cy={aimY}
                              r={secRadius}
                              fill={strokeColor}
                              fillOpacity="0.16"
                              stroke={strokeColor}
                              strokeWidth={0.36 * iconScale}
                              strokeDasharray={`${0.85 * iconScale} ${0.65 * iconScale}`}
                            />
                          )}
                        </g>
                      )}

                      {/* 4B. Projectile + Secondary Detonation AoE (Vindicta 3, Seven 1, Fizz R, Briar R, Sejuani R, Anivia Q) */}
                      {ring.shape === 'line-aoe' && (
                        <g pointerEvents="none">
                          {/* Subtle Max Range Arc Limit */}
                          <circle
                            cx={tk.x}
                            cy={tk.y}
                            r={radius}
                            fill="none"
                            stroke={strokeColor}
                            strokeOpacity="0.24"
                            strokeWidth={0.26 * iconScale}
                            strokeDasharray={`${1.1 * iconScale} ${1.0 * iconScale}`}
                          />
                          {/* Directional Projectile Corridor to Detonation Point */}
                          <polygon
                            points={buildDirectionalRectPoints(
                              tk.x,
                              tk.y,
                              aimDist,
                              lineHalfWidth,
                              ring.angleDeg
                            )}
                            fill={strokeColor}
                            fillOpacity="0.2"
                            stroke={strokeColor}
                            strokeOpacity="0.82"
                            strokeWidth={0.34 * iconScale}
                          />
                          <line
                            x1={tk.x}
                            y1={tk.y}
                            x2={aimX}
                            y2={aimY}
                            stroke="#FFFFFF"
                            strokeOpacity="0.72"
                            strokeWidth={0.22 * iconScale}
                            strokeDasharray={`${1.1 * iconScale} ${0.7 * iconScale}`}
                          />
                          {/* Secondary Explosion / Bounce AoE Circle at Impact */}
                          <circle
                            cx={aimX}
                            cy={aimY}
                            r={secRadius ?? Math.max(1.3, lineHalfWidth * 2.4)}
                            fill={strokeColor}
                            fillOpacity="0.26"
                            stroke={strokeColor}
                            strokeWidth={0.48 * iconScale}
                          />
                          <circle
                            cx={aimX}
                            cy={aimY}
                            r={(secRadius ?? Math.max(1.3, lineHalfWidth * 2.4)) * 0.45}
                            fill="none"
                            stroke="#FFFFFF"
                            strokeOpacity="0.55"
                            strokeWidth={0.24 * iconScale}
                            strokeDasharray={`${0.6 * iconScale} ${0.5 * iconScale}`}
                          />
                        </g>
                      )}

                      {/* 4C. Vector-Cast Beam / Carpet / Portal (Viktor E, Rumble R, Irelia E, Taliyah W, Graves DL 2, Doorman 2) */}
                      {ring.shape === 'vector-line' && vectorGeo && (
                        <g pointerEvents="none">
                          {/* Outer Cast Range Perimeter */}
                          <circle
                            cx={tk.x}
                            cy={tk.y}
                            r={radius}
                            fill={strokeColor}
                            fillOpacity="0.035"
                            stroke={strokeColor}
                            strokeOpacity="0.45"
                            strokeWidth={0.32 * iconScale}
                            strokeDasharray={`${1.2 * iconScale} ${0.9 * iconScale}`}
                          />
                          {/* Subtle Cast Tether from Hero to Vector Origin */}
                          <line
                            x1={tk.x}
                            y1={tk.y}
                            x2={vectorGeo.startX}
                            y2={vectorGeo.startY}
                            stroke={strokeColor}
                            strokeOpacity="0.45"
                            strokeWidth={0.26 * iconScale}
                            strokeDasharray={`${0.7 * iconScale} ${0.7 * iconScale}`}
                          />
                          {/* Independently Aimed Vector Beam / Carpet */}
                          <polygon
                            points={vectorGeo.polygonPoints}
                            fill={strokeColor}
                            fillOpacity="0.32"
                            stroke={strokeColor}
                            strokeWidth={0.44 * iconScale}
                          />
                          <line
                            x1={vectorGeo.startX}
                            y1={vectorGeo.startY}
                            x2={vectorGeo.endX}
                            y2={vectorGeo.endY}
                            stroke="#FFFFFF"
                            strokeOpacity="0.85"
                            strokeWidth={0.26 * iconScale}
                            strokeDasharray={`${1.1 * iconScale} ${0.7 * iconScale}`}
                          />
                          {/* Vector Origin Anchor Ring */}
                          <circle
                            cx={vectorGeo.startX}
                            cy={vectorGeo.startY}
                            r={1.0 * iconScale}
                            fill={strokeColor}
                            fillOpacity="0.55"
                            stroke="#FFFFFF"
                            strokeWidth={0.3 * iconScale}
                          />
                        </g>
                      )}

                      {/* 4D. Curved Crescent / Guided Arc (Diana Q, Vel'Koz Q, Yuumi Q, Wraith 1, Sinclair 1) */}
                      {ring.shape === 'arc' && arcGeo && (
                        <g pointerEvents="none">
                          <circle
                            cx={tk.x}
                            cy={tk.y}
                            r={radius}
                            fill="none"
                            stroke={strokeColor}
                            strokeOpacity="0.22"
                            strokeWidth={0.24 * iconScale}
                            strokeDasharray={`${1.0 * iconScale} ${1.0 * iconScale}`}
                          />
                          <path
                            d={arcGeo.ribbonPath}
                            fill={strokeColor}
                            fillOpacity="0.24"
                            stroke={strokeColor}
                            strokeWidth={0.38 * iconScale}
                          />
                          <path
                            d={arcGeo.centerPath}
                            fill="none"
                            stroke="#FFFFFF"
                            strokeOpacity="0.82"
                            strokeWidth={0.24 * iconScale}
                            strokeDasharray={`${1.1 * iconScale} ${0.7 * iconScale}`}
                          />
                          <circle
                            cx={aimX}
                            cy={aimY}
                            r={secRadius ?? Math.max(1.0, lineHalfWidth * 1.9)}
                            fill={strokeColor}
                            fillOpacity="0.26"
                            stroke={strokeColor}
                            strokeWidth={0.44 * iconScale}
                          />
                        </g>
                      )}

                      {/* 4E. Boomerang Out-and-Back Trajectory (Sivir Q, Ahri Q, Ekko Q, Gnar Q, Akshan Q, Swain E, Aurora Q, Ornn R) */}
                      {ring.shape === 'boomerang' && boomerangGeo && (
                        <g pointerEvents="none">
                          <polygon
                            points={boomerangGeo.corridorPoints}
                            fill={strokeColor}
                            fillOpacity="0.18"
                            stroke={strokeColor}
                            strokeOpacity="0.72"
                            strokeWidth={0.34 * iconScale}
                          />
                          <path
                            d={boomerangGeo.turnCapPath}
                            fill={strokeColor}
                            fillOpacity="0.24"
                            stroke={strokeColor}
                            strokeWidth={0.42 * iconScale}
                          />
                          {/* Outbound forward rail */}
                          <line
                            x1={boomerangGeo.outboundStart.x}
                            y1={boomerangGeo.outboundStart.y}
                            x2={boomerangGeo.outboundEnd.x}
                            y2={boomerangGeo.outboundEnd.y}
                            stroke="#FFFFFF"
                            strokeOpacity="0.88"
                            strokeWidth={0.24 * iconScale}
                            strokeDasharray={`${1.2 * iconScale} ${0.65 * iconScale}`}
                          />
                          {/* Return reverse rail */}
                          <line
                            x1={boomerangGeo.returnStart.x}
                            y1={boomerangGeo.returnStart.y}
                            x2={boomerangGeo.returnEnd.x}
                            y2={boomerangGeo.returnEnd.y}
                            stroke={strokeColor}
                            strokeOpacity="0.95"
                            strokeWidth={0.3 * iconScale}
                            strokeDasharray={`${0.65 * iconScale} ${0.55 * iconScale}`}
                          />
                          {secRadius && (
                            <circle
                              cx={aimX}
                              cy={aimY}
                              r={secRadius}
                              fill={strokeColor}
                              fillOpacity="0.2"
                              stroke={strokeColor}
                              strokeWidth={0.38 * iconScale}
                              strokeDasharray={`${0.85 * iconScale} ${0.65 * iconScale}`}
                            />
                          )}
                        </g>
                      )}

                      {/* 5. Global Line / Sniper Sightline (Edge-to-Edge 142% True Width + Crosshair) */}
                      {ring.shape === 'global-line' && (
                        <g pointerEvents="none">
                          <polygon
                            points={buildDirectionalRectPoints(
                              tk.x,
                              tk.y,
                              142,
                              lineHalfWidth,
                              ring.angleDeg
                            )}
                            fill={strokeColor}
                            fillOpacity="0.2"
                            stroke={strokeColor}
                            strokeOpacity="0.75"
                            strokeWidth={0.3 * iconScale}
                          />
                          <line
                            x1={tk.x}
                            y1={tk.y}
                            x2={tk.x + Math.cos(rad) * 142}
                            y2={tk.y + Math.sin(rad) * 142}
                            stroke="#FFFFFF"
                            strokeOpacity="0.85"
                            strokeWidth={0.22 * iconScale}
                            strokeDasharray={`${1.6 * iconScale} ${1.0 * iconScale}`}
                          />
                          {secRadius && (
                            <circle
                              cx={aimX}
                              cy={aimY}
                              r={secRadius}
                              fill={strokeColor}
                              fillOpacity="0.14"
                              stroke={strokeColor}
                              strokeWidth={0.36 * iconScale}
                              strokeDasharray={`${0.9 * iconScale} ${0.7 * iconScale}`}
                            />
                          )}
                        </g>
                      )}

                      {/* 6. Global Targeted AoE or Map-Wide Pulse (Mirage Traveler, Grey Talon Owl, Gangplank R, Karthus R) */}
                      {ring.shape === 'global-target' && (
                        <g pointerEvents="none">
                          {/* Subtle Full-Map Global Perimeter */}
                          <rect
                            x={1.2}
                            y={1.2}
                            width={97.6}
                            height={97.6}
                            rx={1.5}
                            fill={strokeColor}
                            fillOpacity={isMapWideGlobal ? '0.07' : '0.025'}
                            stroke={strokeColor}
                            strokeOpacity={isMapWideGlobal ? '0.78' : '0.4'}
                            strokeWidth={(isMapWideGlobal ? 0.55 : 0.35) * iconScale}
                            strokeDasharray={`${2.2 * iconScale} ${1.2 * iconScale}`}
                          />
                          {isMapWideGlobal ? (
                            <circle
                              cx={tk.x}
                              cy={tk.y}
                              r={5.5 * iconScale}
                              fill="none"
                              stroke={strokeColor}
                              strokeWidth={0.45 * iconScale}
                              strokeDasharray={`${1.1 * iconScale} ${0.8 * iconScale}`}
                            />
                          ) : (
                            <>
                              <line
                                x1={tk.x}
                                y1={tk.y}
                                x2={aimX}
                                y2={aimY}
                                stroke={strokeColor}
                                strokeOpacity="0.7"
                                strokeWidth={0.36 * iconScale}
                                strokeDasharray={`${1.4 * iconScale} ${0.9 * iconScale}`}
                              />
                              <circle
                                cx={aimX}
                                cy={aimY}
                                r={secRadius ?? 2.2}
                                fill={strokeColor}
                                fillOpacity="0.26"
                                stroke={strokeColor}
                                strokeWidth={0.5 * iconScale}
                              />
                            </>
                          )}
                        </g>
                      )}

                      {/* 7. Dash / Leap / Teleport (Max Range + Trajectory + Landing Impact AoE) */}
                      {ring.shape === 'dash' && (
                        <g pointerEvents="none">
                          <circle
                            cx={tk.x}
                            cy={tk.y}
                            r={radius}
                            fill="none"
                            stroke={strokeColor}
                            strokeOpacity="0.34"
                            strokeWidth={0.28 * iconScale}
                            strokeDasharray={`${0.8 * iconScale} ${0.8 * iconScale}`}
                          />
                          <line
                            x1={tk.x}
                            y1={tk.y}
                            x2={aimX}
                            y2={aimY}
                            stroke={strokeColor}
                            strokeWidth={0.62 * iconScale}
                            strokeLinecap="round"
                          />
                          <circle
                            cx={aimX}
                            cy={aimY}
                            r={secRadius ?? 1.35 * iconScale}
                            fill={strokeColor}
                            fillOpacity={secRadius ? '0.24' : '0.35'}
                            stroke={strokeColor}
                            strokeWidth={0.42 * iconScale}
                          />
                        </g>
                      )}

                      {/* 8. Cone / Fan (True Ability Spread Angle) */}
                      {ring.shape === 'cone' && (
                        <path
                          d={buildConePath(
                            tk.x,
                            tk.y,
                            radius,
                            ring.angleDeg,
                            ring.coneAngleDeg ?? 56
                          )}
                          fill={strokeColor}
                          fillOpacity="0.22"
                          stroke={strokeColor}
                          strokeWidth={0.42 * iconScale}
                          pointerEvents="none"
                        />
                      )}

                      {/* 9. Wall / Barrier (Cast Range + Perpendicular Wall of True Width: Paradox Time Wall, Anivia W, Yasuo W) */}
                      {ring.shape === 'wall' && (
                        <g pointerEvents="none">
                          <circle
                            cx={tk.x}
                            cy={tk.y}
                            r={radius}
                            fill="none"
                            stroke={strokeColor}
                            strokeOpacity="0.36"
                            strokeWidth={0.3 * iconScale}
                            strokeDasharray={`${1.1 * iconScale} ${0.85 * iconScale}`}
                          />
                          <line
                            x1={tk.x}
                            y1={tk.y}
                            x2={aimX}
                            y2={aimY}
                            stroke={strokeColor}
                            strokeOpacity="0.55"
                            strokeWidth={0.28 * iconScale}
                            strokeDasharray={`${0.8 * iconScale} ${0.65 * iconScale}`}
                          />
                          <polygon
                            points={buildPerpendicularWallPoints(
                              aimX,
                              aimY,
                              (secRadius ?? Math.max(1.8, radius * 0.55)) / 2,
                              0.48 * iconScale,
                              ring.angleDeg
                            )}
                            fill={strokeColor}
                            fillOpacity="0.55"
                            stroke="#FFFFFF"
                            strokeWidth={0.28 * iconScale}
                          />
                        </g>
                      )}

                      {/* 10. Tether / Chain (Cast Circle + Outer Break Radius + Linked Chain: Geist Drain, Warden Binding Word, Karma W) */}
                      {ring.shape === 'tether' && (
                        <g pointerEvents="none">
                          <circle
                            cx={tk.x}
                            cy={tk.y}
                            r={radius}
                            fill={strokeColor}
                            fillOpacity="0.09"
                            stroke={strokeColor}
                            strokeOpacity="0.65"
                            strokeWidth={0.38 * iconScale}
                          />
                          {secRadius && secRadius > radius + 0.25 && (
                            <circle
                              cx={tk.x}
                              cy={tk.y}
                              r={secRadius}
                              fill="none"
                              stroke={strokeColor}
                              strokeOpacity="0.55"
                              strokeWidth={0.36 * iconScale}
                              strokeDasharray={`${1.4 * iconScale} ${0.9 * iconScale}`}
                            />
                          )}
                          <line
                            x1={tk.x}
                            y1={tk.y}
                            x2={aimX}
                            y2={aimY}
                            stroke={strokeColor}
                            strokeWidth={0.55 * iconScale}
                            strokeDasharray={`${0.9 * iconScale} ${0.55 * iconScale}`}
                          />
                          <circle
                            cx={aimX}
                            cy={aimY}
                            r={1.15 * iconScale}
                            fill={strokeColor}
                            fillOpacity="0.35"
                            stroke={strokeColor}
                            strokeWidth={0.35 * iconScale}
                          />
                        </g>
                      )}

                      {/* Crisp Range Label */}
                      <text
                        x={labelX}
                        y={labelY}
                        textAnchor="middle"
                        fontSize={1.5 * iconScale}
                        fontWeight="700"
                        fontFamily="monospace"
                        fill="#FFFFFF"
                        stroke="#090D14"
                        strokeWidth={0.42 * iconScale}
                        paintOrder="stroke"
                        pointerEvents="none"
                      >
                        {ring.label.length > 18 ? `${ring.label.slice(0, 17).trimEnd()}…` : ring.label} · {ring.displayText}
                      </text>

                      {/* Draggable Aim / Target Handle */}
                      {hasAimHandle && tool === 'select' && (
                        <g
                          className="cursor-grab active:cursor-grabbing"
                          onPointerDown={(ev) => {
                            ev.stopPropagation();
                            setSelectedTokenId(tk.instanceId);
                            setDraggingId({ kind: 'aim', tokenId: tk.instanceId, ringId: ring.id });
                          }}
                        >
                          {isGlobalLine || isGlobalTarget ? (
                            <>
                              <circle
                                cx={aimX}
                                cy={aimY}
                                r={2.1 * iconScale}
                                fill="transparent"
                              />
                              <circle
                                cx={aimX}
                                cy={aimY}
                                r={1.35 * iconScale}
                                fill="#090D14"
                                fillOpacity="0.72"
                                stroke={strokeColor}
                                strokeWidth={0.42 * iconScale}
                              />
                              <line
                                x1={aimX - 1.9 * iconScale}
                                y1={aimY}
                                x2={aimX + 1.9 * iconScale}
                                y2={aimY}
                                stroke="#FFFFFF"
                                strokeWidth={0.28 * iconScale}
                              />
                              <line
                                x1={aimX}
                                y1={aimY - 1.9 * iconScale}
                                x2={aimX}
                                y2={aimY + 1.9 * iconScale}
                                stroke="#FFFFFF"
                                strokeWidth={0.28 * iconScale}
                              />
                            </>
                          ) : (
                            <circle
                              cx={aimX}
                              cy={aimY}
                              r={1.45 * iconScale}
                              fill="#FFFFFF"
                              stroke={strokeColor}
                              strokeWidth={0.5 * iconScale}
                            />
                          )}
                        </g>
                      )}

                      {/* Independent Second Tip Handle for Vector-Cast Abilities */}
                      {isVectorLine && vectorGeo && tool === 'select' && (
                        <g
                          className="cursor-grab active:cursor-grabbing"
                          data-handle-kind="vector-tip"
                          onPointerDown={(ev) => {
                            ev.stopPropagation();
                            setSelectedTokenId(tk.instanceId);
                            setDraggingId({
                              kind: 'vector-tip',
                              tokenId: tk.instanceId,
                              ringId: ring.id,
                            });
                          }}
                        >
                          <circle
                            cx={vectorGeo.endX}
                            cy={vectorGeo.endY}
                            r={2.1 * iconScale}
                            fill="transparent"
                          />
                          <circle
                            cx={vectorGeo.endX}
                            cy={vectorGeo.endY}
                            r={1.35 * iconScale}
                            fill="#FBBF24"
                            stroke="#090D14"
                            strokeWidth={0.42 * iconScale}
                          />
                        </g>
                      )}
                    </g>
                  );
                })
              )}
            </g>

            {/* 6. Freehand Pen Strokes & Tactical Arrows */}
            <g id="tactical-ink-layer">
              {[...strokes, ...(draftStroke ? [draftStroke] : [])].map((st) => {
                const d = st.points
                  .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
                  .join(' ');
                return (
                  <path
                    key={st.id}
                    d={d}
                    fill="none"
                    stroke={st.color}
                    strokeWidth={st.width * iconScale}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className={tool === 'eraser' ? 'cursor-pointer hover:opacity-50' : ''}
                    onClick={(ev) => {
                      if (tool === 'eraser') {
                        ev.stopPropagation();
                        setStrokes((prev) => prev.filter((item) => item.id !== st.id));
                      }
                    }}
                  />
                );
              })}

              {[...arrows, ...(draftArrow ? [draftArrow] : [])].map((ar) => (
                <line
                  key={ar.id}
                  x1={ar.x1}
                  y1={ar.y1}
                  x2={ar.x2}
                  y2={ar.y2}
                  stroke={ar.color}
                  strokeWidth={0.78 * iconScale}
                  strokeLinecap="round"
                  markerEnd={`url(#arrow-head-${ar.color.replace('#', '')})`}
                  className={tool === 'eraser' ? 'cursor-pointer hover:opacity-50' : ''}
                  onClick={(ev) => {
                    if (tool === 'eraser') {
                      ev.stopPropagation();
                      setArrows((prev) => prev.filter((item) => item.id !== ar.id));
                    }
                  }}
                />
              ))}
            </g>
          </svg>

          {/* 7. HTML OVERLAY LAYER: Hero Portrait Tokens, Text Notes & Hovered Coordinate Tooltips */}
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            {/* Placed Hero / Champion Tokens */}
            {tokens.map((tk) => {
              const { sx, sy } = toScreenPct(tk.x, tk.y);
              if (sx < -6 || sx > 106 || sy < -6 || sy > 106) return null;
              const isSelected = tk.instanceId === selectedTokenId;
              const isAlly = tk.team === 'ally';

              return (
                <div
                  key={tk.instanceId}
                  data-testid="tactical-token"
                  style={{
                    left: `${sx}%`,
                    top: `${sy}%`,
                    transform: `translate(-50%, -50%) scale(${tokenScale})`,
                  }}
                  onPointerDown={(ev) => {
                    if (tool !== 'select' && tool !== 'eraser') return;
                    ev.stopPropagation();
                    if (tool === 'eraser') {
                      handleRemoveToken(tk.instanceId);
                      return;
                    }
                    setSelectedTokenId(tk.instanceId);
                    setAbilitiesOpen(true);
                    setDraggingId({ kind: 'token', id: tk.instanceId });
                  }}
                  className={`pointer-events-auto absolute inline-flex items-center justify-center group ${
                    tool === 'select'
                      ? 'cursor-grab active:cursor-grabbing'
                      : tool === 'eraser'
                        ? 'cursor-pointer'
                        : 'pointer-events-none'
                  }`}
                >
                  <div
                    data-testid="tactical-token-ring"
                    className={`relative inline-flex items-center justify-center shrink-0 w-8 h-8 aspect-square rounded-full p-0.5 transition-transform ${
                      isSelected ? 'scale-115 z-20' : 'hover:scale-110 z-10'
                    }`}
                    style={{
                      backgroundColor: isAlly ? '#38BDF8' : '#F43F5E',
                      boxShadow: isSelected
                        ? `0 0 0 2px #FFFFFF, 0 4px 14px rgba(0,0,0,0.65)`
                        : '0 2px 8px rgba(0,0,0,0.65)',
                    }}
                  >
                    <div className="h-7 w-7 rounded-full overflow-hidden shrink-0">
                      <HeroPortrait
                        gameId={game.id}
                        assetKey={tk.assetKey}
                        name={tk.name}
                        portraitUrl={tk.portraitUrl}
                        ddragonVersion={ddragonVersion}
                        hue={tk.avatarHue}
                        size="xs"
                      />
                    </div>
                    {tk.activeRanges.length > 0 && (
                      <span className="absolute -top-1 -right-1 h-3.5 w-3.5 rounded-full bg-amber-400 text-slate-950 text-[9px] font-bold flex items-center justify-center shadow">
                        {tk.activeRanges.length}
                      </span>
                    )}
                  </div>
                  <span className="pointer-events-none absolute top-full left-1/2 -translate-x-1/2 mt-0.5 text-center text-[9px] font-bold text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)] whitespace-nowrap">
                    {tk.name}
                  </span>
                </div>
              );
            })}

            {/* Text Annotations */}
            {notes.map((n) => {
              const { sx, sy } = toScreenPct(n.x, n.y);
              if (sx < -10 || sx > 110 || sy < -10 || sy > 110) return null;
              return (
                <div
                  key={n.id}
                  style={{ left: `${sx}%`, top: `${sy}%`, borderColor: n.color }}
                  onPointerDown={(ev) => {
                    if (tool === 'eraser') {
                      ev.stopPropagation();
                      setNotes((prev) => prev.filter((item) => item.id !== n.id));
                      return;
                    }
                    if (tool === 'select') {
                      ev.stopPropagation();
                      setDraggingId({ kind: 'note', id: n.id });
                    }
                  }}
                  className={`pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 px-2 py-0.5 rounded-md bg-slate-950/90 border text-[11px] font-semibold text-white shadow-lg whitespace-nowrap ${
                    tool === 'select' ? 'cursor-grab' : tool === 'eraser' ? 'cursor-pointer' : ''
                  }`}
                >
                  {n.text}
                </div>
              );
            })}

            {/* Inline Text Note Input Popover */}
            {pendingTextPos && (() => {
              const { sx, sy } = toScreenPct(pendingTextPos.x, pendingTextPos.y);
              return (
                <form
                  onSubmit={handleSaveTextNote}
                  style={{
                    left: `${clamp(sx, 18, 82)}%`,
                    top: `${clamp(sy, 14, 86)}%`,
                  }}
                  onPointerDown={(ev) => ev.stopPropagation()}
                  className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 z-40 flex items-center gap-1 rounded-lg bg-slate-950/95 border border-slate-700 p-1.5 shadow-2xl"
                >
                  <input
                    type="text"
                    autoFocus
                    value={pendingTextValue}
                    onChange={(e) => setPendingTextValue(e.target.value)}
                    placeholder={t('map.note.placeholder')}
                    className="w-40 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs text-white focus:outline-none focus:border-amber-400"
                  />
                  <button
                    type="submit"
                    className="px-2 py-1 rounded bg-amber-500 text-slate-950 text-xs font-bold hover:bg-amber-400"
                  >
                    {t('map.note.save')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingTextPos(null)}
                    className="p-1 text-slate-400 hover:text-white"
                    aria-label={t('map.note.cancel')}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </form>
              );
            })()}

            {/* Crisp Floating Tooltip Positioned Right Over Hovered Structure/Camp */}
            {hoveredTooltip && (
              <div
                style={{
                  left: `${clamp(hoveredTooltip.xPct, 18, 82)}%`,
                  top: `${hoveredTooltip.yPct < 22 ? hoveredTooltip.yPct + 5 : hoveredTooltip.yPct - 4}%`,
                  transform:
                    hoveredTooltip.yPct < 22 ? 'translate(-50%, 0%)' : 'translate(-50%, -100%)',
                }}
                className="pointer-events-none absolute z-40 max-w-xs rounded-lg bg-slate-950/95 border border-slate-700/90 px-2.5 py-2 shadow-2xl"
              >
                <div className="flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 rounded-full shrink-0"
                    style={{ backgroundColor: hoveredTooltip.accent }}
                  />
                  <p className="text-[11px] font-bold text-white leading-tight">
                    {hoveredTooltip.title}
                  </p>
                </div>
                {hoveredTooltip.subtitle && (
                  <p className="mt-0.5 text-[10px] font-mono-tabular font-semibold text-amber-300">
                    {hoveredTooltip.subtitle}
                  </p>
                )}
                {hoveredTooltip.detail && (
                  <p className="mt-1 text-[10px] leading-snug text-slate-300">
                    {hoveredTooltip.detail}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>

        {/* FLOATING LEFT HUD DRAWER: FULL-GAME CHARACTER ROSTER (SEARCH + SCROLL + PAGINATION) */}
        {rosterOpen && (
          <aside className="absolute top-3 left-3 bottom-20 z-30 w-68 sm:w-72 rounded-xl border border-[var(--theme-border)] bg-[var(--theme-surface)]/95 backdrop-blur-md shadow-2xl flex flex-col overflow-hidden">
            <div className="px-3 py-2.5 border-b border-[var(--theme-border)] flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <Users className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--game-accent)' }} />
                <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                  {t('map.hud.roster')}
                </span>
                <span className="font-mono-tabular text-[10px] px-1.5 py-0.5 rounded bg-[var(--theme-surface-alt)] border border-[var(--theme-border)] text-slate-600 dark:text-slate-300">
                  {filteredRoster.length}/{sortedFullRoster.length}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setRosterOpen(false)}
                aria-label="Fechar personagens"
                className="p-1 rounded text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="p-2.5 space-y-2 border-b border-[var(--theme-border)]">
              {/* Ally / Enemy Team Switcher */}
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-[var(--theme-surface-alt)] p-0.5 border border-[var(--theme-border)]">
                <button
                  type="button"
                  onClick={() => setSpawnTeam('ally')}
                  className={`py-1 rounded-md text-[11px] font-semibold transition-colors ${
                    spawnTeam === 'ally'
                      ? 'bg-sky-500/20 text-sky-800 dark:text-sky-200 border border-sky-500/40'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {t('map.team.ally')}
                </button>
                <button
                  type="button"
                  onClick={() => setSpawnTeam('enemy')}
                  className={`py-1 rounded-md text-[11px] font-semibold transition-colors ${
                    spawnTeam === 'enemy'
                      ? 'bg-rose-500/20 text-rose-800 dark:text-rose-200 border border-rose-500/40'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {t('map.team.enemy')}
                </button>
              </div>

              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={heroSearch}
                  onChange={(e) => setHeroSearch(e.target.value)}
                  placeholder={t('map.spawn.placeholder')}
                  aria-label={t('map.spawn.placeholder')}
                  className="w-full rounded-lg bg-[var(--theme-surface-alt)] border border-[var(--theme-border)] pl-8 pr-7 py-1.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--game-accent)]"
                />
                {heroSearch && (
                  <button
                    type="button"
                    onClick={() => setHeroSearch('')}
                    aria-label="Limpar busca"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
              <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
                <span className="truncate">{t('map.spawn.hint')}</span>
                <button
                  type="button"
                  onClick={() => setShowAllRoster((v) => !v)}
                  className="shrink-0 font-semibold hover:underline"
                  style={{ color: 'var(--game-accent)' }}
                >
                  {showAllRoster ? 'Paginar' : 'Ver todos'}
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-scroll p-2 grid grid-cols-3 gap-1.5 content-start tactical-scrollbar">
              {paginatedRoster.items.length === 0 ? (
                <div className="col-span-3 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  Nenhum personagem encontrado para "{heroSearch}".
                </div>
              ) : (
                paginatedRoster.items.map((hero) => (
                  <button
                    key={hero.id}
                    type="button"
                    onClick={() => handleSpawnHero(hero)}
                    className="group flex flex-col items-center gap-1 p-1.5 rounded-lg bg-[var(--theme-surface-alt)] border border-[var(--theme-border)] hover:border-[var(--game-accent)] transition-colors"
                  >
                    <div className="relative">
                      <HeroPortrait
                        gameId={game.id}
                        assetKey={hero.assetKey}
                        name={hero.name}
                        portraitUrl={hero.portraitUrl}
                        ddragonVersion={ddragonVersion}
                        hue={hero.avatarHue}
                        size="sm"
                      />
                      <span className="absolute -bottom-1 -right-1 h-4 w-4 rounded-full bg-slate-950 border border-slate-700 flex items-center justify-center text-amber-300 opacity-0 group-hover:opacity-100 transition-opacity">
                        <Plus className="h-2.5 w-2.5" />
                      </span>
                    </div>
                    <span className="text-[10px] font-medium text-slate-800 dark:text-slate-200 truncate w-full text-center">
                      {hero.name}
                    </span>
                  </button>
                ))
              )}
            </div>

            {/* Pagination Footer */}
            {!showAllRoster && paginatedRoster.totalPages > 1 && (
              <div className="px-2.5 py-2 border-t border-[var(--theme-border)] bg-[var(--theme-surface-alt)]/80 flex items-center justify-between gap-1.5">
                <button
                  type="button"
                  disabled={paginatedRoster.page <= 1}
                  onClick={() => setRosterPage((p) => Math.max(1, p - 1))}
                  aria-label="Página anterior"
                  className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md border border-[var(--theme-border)] bg-[var(--theme-surface)] text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-[var(--game-accent)] disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <span className="font-mono-tabular text-[11px] text-slate-700 dark:text-slate-300">
                  Pág. {paginatedRoster.page}/{paginatedRoster.totalPages}{' '}
                  <span className="text-[10px] opacity-75">
                    ({paginatedRoster.startIndex + 1}–{paginatedRoster.endIndex})
                  </span>
                </span>
                <button
                  type="button"
                  disabled={paginatedRoster.page >= paginatedRoster.totalPages}
                  onClick={() => setRosterPage((p) => Math.min(paginatedRoster.totalPages, p + 1))}
                  aria-label="Próxima página"
                  className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md border border-[var(--theme-border)] bg-[var(--theme-surface)] text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-[var(--game-accent)] disabled:opacity-40"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </aside>
        )}

        {/* FLOATING RIGHT HUD DRAWER: SELECTED UNIT ABILITIES */}
        {abilitiesOpen && (
          <aside className="absolute top-3 right-3 bottom-20 z-30 w-72 sm:w-80 rounded-xl border border-[var(--theme-border)] bg-[var(--theme-surface)]/95 backdrop-blur-md shadow-2xl flex flex-col overflow-hidden">
            {/* Drawer Header */}
            <div className="px-3 py-2 border-b border-[var(--theme-border)] flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Swords className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                <span className="text-xs font-bold text-slate-900 dark:text-white">
                  {t('map.hud.abilities')}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAbilitiesOpen(false)}
                aria-label="Fechar habilidades"
                className="p-1 rounded text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-scroll tactical-scrollbar p-3 space-y-2.5">
              {!selectedToken ? (
                <div className="py-10 text-center space-y-2">
                  <Crosshair className="h-7 w-7 text-slate-400 dark:text-slate-600 mx-auto" />
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {t('map.abilities.selectHint')}
                  </p>
                </div>
              ) : (
                <>
                  {/* Selected Unit Identity Strip */}
                  <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--theme-border)]">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <HeroPortrait
                        gameId={game.id}
                        assetKey={selectedToken.assetKey}
                        name={selectedToken.name}
                        portraitUrl={selectedToken.portraitUrl}
                        ddragonVersion={ddragonVersion}
                        hue={selectedToken.avatarHue}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                          {selectedToken.name}
                        </p>
                        <div className="flex items-center gap-1.5 text-[10px]">
                          <span
                            className={
                              selectedToken.team === 'ally'
                                ? 'text-sky-600 dark:text-sky-400 font-semibold'
                                : 'text-rose-600 dark:text-rose-400 font-semibold'
                            }
                          >
                            {selectedToken.team === 'ally'
                              ? t('map.team.ally')
                              : t('map.team.enemy')}
                          </span>
                          {selectedToken.laneLabel && (
                            <span className="text-slate-500 dark:text-slate-400">
                              · {selectedToken.laneLabel}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {selectedToken.activeRanges.length > 0 && (
                        <button
                          type="button"
                          onClick={() => handleClearTokenRanges(selectedToken.instanceId)}
                          className="px-2 py-1 rounded text-[10px] font-semibold bg-[var(--theme-surface-alt)] border border-[var(--theme-border)] text-slate-700 dark:text-slate-200 hover:border-[var(--game-accent)]"
                        >
                          {t('map.abilities.clearRanges')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleRemoveToken(selectedToken.instanceId)}
                        className="p-1.5 rounded text-slate-500 dark:text-slate-400 hover:text-rose-500 dark:hover:text-rose-400 hover:bg-rose-500/10"
                        title="Remove unit"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    {t('map.abilities.clickToCast')}
                  </p>

                  {/* Auto Attack Range Card */}
                  {autoAttackInfo &&
                    (() => {
                      const activeRing = selectedToken.activeRanges.find((r) => r.id === 'aa');
                      return (
                        <button
                          type="button"
                          onClick={() =>
                            handleToggleAbilityRange(selectedToken.instanceId, {
                              id: 'aa',
                              label: 'AA',
                              value: autoAttackInfo.value,
                              unit: autoAttackInfo.unit,
                              displayText: autoAttackInfo.displayText,
                              officialShape: 'area',
                              color: '#FBBF24',
                            })
                          }
                          className={`w-full text-left rounded-lg border p-2.5 transition-colors flex items-center justify-between ${
                            activeRing
                              ? 'border-amber-500/70 bg-amber-500/15'
                              : 'border-[var(--theme-border)] bg-[var(--theme-surface-alt)]/75 hover:border-[var(--game-accent)]'
                          }`}
                        >
                          <span className="text-xs font-bold text-slate-900 dark:text-white">
                            {t('map.abilities.autoAttack')}
                          </span>
                          <span className="font-mono-tabular text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                            {autoAttackInfo.displayText}
                          </span>
                        </button>
                      );
                    })()}

                  {/* Official Abilities List (Collapsed by default: Icon + Name + Range + Expand Chevron) */}
                  {loadingHeroKey && !selectedHeroDetail ? (
                    <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <Loader2 className="h-4 w-4 animate-spin text-amber-500 dark:text-amber-400" />
                      <span>{t('map.abilities.loading')}</span>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {(selectedHeroDetail?.abilities ?? []).map((ab, idx) => {
                        const rangeInfo = getAbilityRangeInfo(game.id, ab);
                        const officialShape = resolveOfficialAbilityShape(
                          selectedToken.name,
                          ab.key,
                          ab.name,
                          ab.summary,
                          false,
                          rangeInfo?.officialShape ?? ab.officialShape
                        );
                        const officialMeta = getAbilityShapeMeta(officialShape);
                        const ringId = `ab-${ab.key}-${idx}`;
                        const activeRing = selectedToken.activeRanges.find((r) => r.id === ringId);
                        const isExpanded = Boolean(expandedAbilities[ringId]);
                        const hasDetails = Boolean(
                          ab.summary ||
                            ab.cooldown ||
                            (ab.stats && ab.stats.length > 0) ||
                            (ab.scalingNotes && ab.scalingNotes.length > 0)
                        );
                        const shapeChoices = rangeInfo?.isGlobal
                          ? [...GLOBAL_ABILITY_SHAPES, 'line', 'target-aoe'] as AbilityShape[]
                          : STANDARD_ABILITY_SHAPES;

                        return (
                          <div
                            key={ringId}
                            className={`rounded-lg border transition-colors overflow-hidden ${
                              activeRing
                                ? 'border-sky-500/70 bg-sky-500/12'
                                : 'border-[var(--theme-border)] bg-[var(--theme-surface-alt)]/70 hover:border-[var(--game-accent)]/60'
                            }`}
                          >
                            {/* Compact Single-Line Header: Icon + Name + Range Badge + Expand Arrow */}
                            <div className="flex items-center gap-1.5 p-2">
                              <button
                                type="button"
                                disabled={!rangeInfo}
                                onClick={() => {
                                  if (!rangeInfo) return;
                                  handleToggleAbilityRange(selectedToken.instanceId, {
                                    id: ringId,
                                    label: `${ab.key} ${ab.name}`,
                                    value: rangeInfo.value,
                                    unit: rangeInfo.unit,
                                    displayText: rangeInfo.displayText,
                                    officialShape,
                                    secondaryRadius: rangeInfo.secondaryRadius,
                                    secondaryLabel: rangeInfo.secondaryLabel,
                                    widthNumeric: rangeInfo.widthNumeric,
                                    coneAngleDeg: rangeInfo.coneAngleDeg,
                                    isGlobal: rangeInfo.isGlobal,
                                  });
                                }}
                                className={`flex-1 min-w-0 flex items-center justify-between gap-2 text-left ${
                                  rangeInfo ? 'cursor-pointer' : 'cursor-default opacity-80'
                                }`}
                                title={
                                  rangeInfo
                                    ? `${ab.key} ${ab.name} · ${rangeInfo.displayText} (${officialMeta.label})`
                                    : `${ab.key} ${ab.name}`
                                }
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  {ab.iconUrl ? (
                                    <img
                                      src={ab.iconUrl}
                                      alt={ab.name}
                                      className="h-7 w-7 rounded border border-[var(--theme-border)] bg-slate-900/90 object-cover shrink-0 p-0.5"
                                    />
                                  ) : (
                                    <span className="h-7 w-7 rounded bg-[var(--theme-surface)] border border-[var(--theme-border)] text-[11px] font-bold text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                                      {ab.key}
                                    </span>
                                  )}
                                  <div className="min-w-0">
                                    <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                      <span className="text-amber-700 dark:text-amber-300 mr-1">
                                        {ab.key}
                                      </span>
                                      {ab.name}
                                    </p>
                                    {rangeInfo && (
                                      <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                        {rangeInfo.secondaryLabel
                                          ? `${officialMeta.label} · ${rangeInfo.secondaryLabel}`
                                          : officialMeta.label}
                                      </p>
                                    )}
                                  </div>
                                </div>

                                {rangeInfo && (
                                  <span
                                    className={`font-mono-tabular text-[10px] font-bold px-1.5 py-0.5 rounded border shrink-0 whitespace-nowrap ${
                                      rangeInfo.isGlobal
                                        ? 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300'
                                        : 'bg-[var(--theme-surface)] border-[var(--theme-border)] text-sky-700 dark:text-sky-300'
                                    }`}
                                  >
                                    {rangeInfo.badgeText}
                                  </span>
                                )}
                              </button>

                              {hasDetails && (
                                <button
                                  type="button"
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    setExpandedAbilities((prev) => ({
                                      ...prev,
                                      [ringId]: !prev[ringId],
                                    }));
                                  }}
                                  aria-expanded={isExpanded}
                                  aria-label={
                                    isExpanded
                                      ? `Recolher descrição de ${ab.name}`
                                      : `Expandir descrição de ${ab.name}`
                                  }
                                  className="p-1 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-500/10 transition-colors shrink-0"
                                >
                                  {isExpanded ? (
                                    <ChevronUp className="h-3.5 w-3.5" />
                                  ) : (
                                    <ChevronDown className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              )}
                            </div>

                            {/* Shape Switcher when active on map (Official always highlighted with ★) */}
                            {activeRing && (
                              <div className="px-2 pb-2 pt-1 border-t border-[var(--theme-border)] flex items-center gap-1 flex-wrap">
                                {shapeChoices.map((shape) => {
                                  const meta = getAbilityShapeMeta(shape);
                                  const isCurrent = activeRing.shape === shape;
                                  const isOfficial = activeRing.officialShape === shape;
                                  return (
                                    <button
                                      key={shape}
                                      type="button"
                                      onClick={() =>
                                        handleUpdateRingShape(
                                          selectedToken.instanceId,
                                          activeRing.id,
                                          shape
                                        )
                                      }
                                      title={meta.description}
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold transition-colors ${
                                        isCurrent
                                          ? 'bg-[var(--game-accent)] text-[var(--game-accent-fg)]'
                                          : 'bg-[var(--theme-surface)] border border-[var(--theme-border)] text-slate-700 dark:text-slate-300 hover:border-[var(--game-accent)]'
                                      }`}
                                    >
                                      {meta.shortLabel}
                                      {isOfficial ? ' ★' : ''}
                                    </button>
                                  );
                                })}
                              </div>
                            )}

                            {/* Collapsible Description, Cooldown, Damage & Scaling */}
                            {isExpanded && hasDetails && (
                              <div className="px-2.5 pb-2.5 pt-2 border-t border-[var(--theme-border)] bg-[var(--theme-surface)]/80 space-y-1.5">
                                <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                                  {officialMeta.label} ({t('map.abilities.official')})
                                </p>

                                {ab.summary && (
                                  <p className="text-[11px] leading-relaxed text-slate-700 dark:text-slate-300">
                                    {ab.summary}
                                  </p>
                                )}

                                {((ab.stats && ab.stats.length > 0) ||
                                  (ab.scalingNotes && ab.scalingNotes.length > 0) ||
                                  ab.cooldown) && (
                                  <div className="flex flex-wrap gap-x-2.5 gap-y-1 pt-1.5 border-t border-[var(--theme-border)] text-[10px] font-mono-tabular">
                                    {ab.cooldown && (
                                      <span className="text-sky-700 dark:text-sky-300">
                                        <strong className="font-sans text-slate-600 dark:text-slate-400">
                                          {t('map.abilities.cooldown')}:{' '}
                                        </strong>
                                        {ab.cooldown}
                                      </span>
                                    )}
                                    {(ab.stats ?? []).slice(0, 4).map((st, sIdx) => (
                                      <span
                                        key={`${st.label}-${sIdx}`}
                                        className="text-rose-700 dark:text-rose-300"
                                      >
                                        <strong className="font-sans text-slate-600 dark:text-slate-400">
                                          {st.label}:{' '}
                                        </strong>
                                        {st.value}
                                        {st.scaling ? (
                                          <span className="text-emerald-700 dark:text-emerald-300 ml-1">
                                            ({st.scaling})
                                          </span>
                                        ) : null}
                                      </span>
                                    ))}
                                    {(ab.scalingNotes ?? []).slice(0, 2).map((note, nIdx) => (
                                      <span
                                        key={`sc-${nIdx}`}
                                        className="text-emerald-700 dark:text-emerald-300"
                                      >
                                        <strong className="font-sans text-slate-600 dark:text-slate-400">
                                          {t('map.abilities.scaling')}:{' '}
                                        </strong>
                                        {note}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          </aside>
        )}

        {/* FLOATING BOTTOM-CENTER GAME ACTION DOCK */}
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 max-w-[96%] overflow-x-auto">
          <div className="inline-flex items-center gap-1 px-2 py-1.5 rounded-xl bg-[var(--theme-surface)]/95 backdrop-blur-md border border-[var(--theme-border)] shadow-2xl">
            {/* Drawing & Navigation Tools */}
            {(
              [
                { id: 'select', icon: MousePointer2, label: t('map.tool.select'), key: 'V' },
                { id: 'pan', icon: Hand, label: t('map.tool.pan'), key: 'H' },
                { id: 'pen', icon: PenTool, label: t('map.tool.pen'), key: 'P' },
                { id: 'arrow', icon: ArrowUpRight, label: t('map.tool.arrow'), key: 'A' },
                { id: 'text', icon: Type, label: t('map.tool.text'), key: 'T' },
                { id: 'eraser', icon: Eraser, label: t('map.tool.eraser'), key: 'E' },
              ] as Array<{ id: DrawTool; icon: typeof MousePointer2; label: string; key: string }>
            ).map((item) => {
              const Icon = item.icon;
              const active = tool === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTool(item.id)}
                  title={`${item.label} (${item.key})`}
                  className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[var(--game-accent)] text-[var(--game-accent-fg)] shadow-sm'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-500/10 hover:text-slate-950 dark:hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden xl:inline">{item.label}</span>
                  <span className="text-[9px] font-mono-tabular opacity-70 hidden sm:inline">
                    {item.key}
                  </span>
                </button>
              );
            })}

            <span className="h-5 w-px bg-[var(--theme-border)] mx-1" />

            {/* Ink Colors */}
            <div className="flex items-center gap-1 px-0.5">
              {INK_COLORS.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  onClick={() => setInkColor(c.hex)}
                  aria-label={c.label}
                  className={`h-4 w-4 rounded-full transition-transform ${
                    inkColor === c.hex
                      ? 'scale-125 ring-2 ring-slate-900 dark:ring-white'
                      : 'opacity-80 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: c.hex }}
                />
              ))}
            </div>

            <span className="h-5 w-px bg-[var(--theme-border)] mx-1" />

            {/* Undo, Clear Ink & Reset Roster */}
            <button
              type="button"
              onClick={handleUndo}
              disabled={undoStack.length === 0}
              title={t('map.action.undo')}
              className="p-1.5 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-500/10 hover:text-slate-950 dark:hover:text-white disabled:opacity-35"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleClearDrawings}
              disabled={strokes.length === 0 && arrows.length === 0 && notes.length === 0}
              title={t('map.action.clearDraw')}
              className="p-1.5 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-500/10 hover:text-rose-600 dark:hover:text-rose-300 disabled:opacity-35"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleResetFormation}
              title={t('map.action.resetRoster')}
              className="px-2 py-1 rounded-lg text-[10px] font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-500/10 hover:text-slate-950 dark:hover:text-white whitespace-nowrap"
            >
              {game.teamSize}v{game.teamSize}
            </button>

            <span className="h-5 w-px bg-[var(--theme-border)] mx-1" />

            {/* Crisp Vector Zoom Controls */}
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => handleZoomStep(-0.4)}
                disabled={zoom <= 1}
                aria-label="Zoom out"
                className="p-1.5 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-500/10 hover:text-slate-950 dark:hover:text-white disabled:opacity-35"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleResetView}
                title={t('map.action.resetZoom')}
                className="px-1.5 py-1 rounded-md font-mono-tabular text-[11px] font-bold text-slate-900 dark:text-white hover:bg-slate-500/10 min-w-[44px] text-center"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                onClick={() => handleZoomStep(0.4)}
                disabled={zoom >= 4}
                aria-label="Zoom in"
                className="p-1.5 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-500/10 hover:text-slate-950 dark:hover:text-white disabled:opacity-35"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
