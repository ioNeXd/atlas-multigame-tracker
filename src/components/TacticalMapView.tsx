import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Clock,
  Crosshair,
  Eraser,
  Eye,
  Flame,
  Hand,
  Layers,
  Loader2,
  Map as MapIcon,
  MapPin,
  Maximize2,
  MousePointer2,
  Pause,
  PenTool,
  Play,
  Plus,
  RotateCcw,
  Route,
  Search,
  Shield,
  Swords,
  Timer,
  Trash2,
  Type,
  Undo2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  computeTrueMapRadiusPct,
  computeZoomedTooltipPosition,
  formatDuration,
  getAbilityShapeMeta,
  resolveOfficialAbilityShape,
  type AbilityShape,
} from '../lib/analytics';
import { fetchLiveHeroDetail } from '../lib/gameRegistry';
import type {
  GameAdapter,
  LiveAbilityInfo,
  LiveHeroDetail,
  LiveMapData,
  LiveMapNeutralCamp,
  LiveMapObjective,
  TacticalMapNode,
  TierEntry,
} from '../lib/types';
import { HeroPortrait } from './GameAssets';

interface TacticalMapViewProps {
  game: GameAdapter;
  liveMapData?: LiveMapData;
  allHeroes?: TierEntry[];
  ddragonVersion?: string;
}

type MapMode = 'whiteboard' | 'strategic';
type LayerKey = 'objectives' | 'heatmap' | 'vision' | 'routes';
type DrawTool = 'select' | 'pan' | 'pen' | 'arrow' | 'text' | 'eraser';

interface TimerState {
  remaining: number;
  running: boolean;
}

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
  { hex: '#E2A23B', label: 'Ouro Tático' },
  { hex: '#38BDF8', label: 'Azul Aliado' },
  { hex: '#F43F5E', label: 'Vermelho Inimigo' },
  { hex: '#34D399', label: 'Verde Rota' },
  { hex: '#FFFFFF', label: 'Branco' },
];

const ABILITY_SHAPES: AbilityShape[] = ['area', 'line', 'dash', 'cone'];

function clampPan(x: number, y: number, zoom: number): { x: number; y: number } {
  const maxPan = Math.max(0, ((zoom - 1) / 2) * 100);
  return {
    x: Math.max(-maxPan, Math.min(maxPan, x)),
    y: Math.max(-maxPan, Math.min(maxPan, y)),
  };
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
    // Full 5v5 Summoner's Rift lane formation (Top, Jungle, Mid, ADC, Support)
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
      // Blue Team (Aliados)
      makeToken(blueTop, 'ally', 11.5, 20.5, 1, 'Topo'),
      makeToken(blueJg, 'ally', 30.5, 50.5, 2, 'Selva'),
      makeToken(blueMid, 'ally', 45.5, 54.0, 3, 'Meio'),
      makeToken(blueAdc, 'ally', 77.5, 89.5, 4, 'Atirador'),
      makeToken(blueSup, 'ally', 82.0, 86.0, 5, 'Suporte'),
      // Red Team (Inimigos — Lee Sin first so enemy inspector opens on Lee Sin!)
      makeToken(redJg, 'enemy', 68.5, 49.5, 6, 'Selva'),
      makeToken(redTop, 'enemy', 20.5, 11.5, 7, 'Topo'),
      makeToken(redMid, 'enemy', 54.5, 46.0, 8, 'Meio'),
      makeToken(redAdc, 'enemy', 89.5, 76.5, 9, 'Atirador'),
      makeToken(redSup, 'enemy', 85.8, 80.5, 10, 'Suporte'),
    ];
  }

  // Full 6v6 Deadlock Midtown 3-Lane Formation (2 heroes per lane: Amarela, Azul, Verde)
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
    // Mão Âmbar (Aliados — Sul, 2 por rota posicionados nas ruas reais sem cobrir Guardians ou Mid-Boss)
    makeToken(aLeft1, 'ally', 13.6, 53.6, 1, 'York (Amarela)'),
    makeToken(aLeft2, 'ally', 16.0, 64.5, 2, 'York (Amarela)'),
    makeToken(aMid1, 'ally', 49.4, 54.8, 3, 'Broadway (Azul)'),
    makeToken(aMid2, 'ally', 46.8, 62.4, 4, 'Broadway (Azul)'),
    makeToken(aRight1, 'ally', 84.8, 54.2, 5, 'Greenwich (Verde)'),
    makeToken(aRight2, 'ally', 80.0, 65.5, 6, 'Greenwich (Verde)'),
    // Olho Safira (Inimigos — Norte, 2 por rota posicionados nas ruas reais sem cobrir Guardians ou Mid-Boss)
    makeToken(eMid1, 'enemy', 50.6, 44.8, 7, 'Broadway (Azul)'),
    makeToken(eMid2, 'enemy', 53.2, 37.4, 8, 'Broadway (Azul)'),
    makeToken(eLeft1, 'enemy', 15.6, 46.2, 9, 'York (Amarela)'),
    makeToken(eLeft2, 'enemy', 20.2, 34.5, 10, 'York (Amarela)'),
    makeToken(eRight1, 'enemy', 85.8, 45.8, 11, 'Greenwich (Verde)'),
    makeToken(eRight2, 'enemy', 84.0, 35.0, 12, 'Greenwich (Verde)'),
  ];
}

function getAbilityRangeInfo(
  gameId: string,
  ability: LiveAbilityInfo
): { value: number; unit: 'units' | 'meters'; displayText: string } | null {
  if (ability.rangeNumeric && ability.rangeNumeric > 0) {
    const unit = ability.rangeUnit ?? (gameId === 'lol' ? 'units' : 'meters');
    // Ignore absurd Riot global/self sentinels like 25000
    if (unit === 'units' && ability.rangeNumeric > 7500) {
      return null;
    }
    if (unit === 'meters' && ability.rangeNumeric > 250) {
      return null;
    }
    return {
      value: ability.rangeNumeric,
      unit,
      displayText:
        unit === 'units'
          ? `${Math.round(ability.rangeNumeric)} un.`
          : `${Number(ability.rangeNumeric.toFixed(1))}m`,
    };
  }
  if (ability.range) {
    const num = Number.parseFloat(ability.range.replace(/[^\d.]/g, ''));
    if (Number.isFinite(num) && num > 0) {
      const unit: 'units' | 'meters' =
        ability.range.includes('m') && gameId !== 'lol'
          ? 'meters'
          : gameId === 'lol'
            ? 'units'
            : 'meters';
      if ((unit === 'units' && num <= 7500) || (unit === 'meters' && num <= 250)) {
        return {
          value: num,
          unit,
          displayText:
            unit === 'units' ? `${Math.round(num)} un.` : `${Number(num.toFixed(1))}m`,
        };
      }
    }
  }
  return null;
}

export function TacticalMapView({
  game,
  liveMapData,
  allHeroes = [],
  ddragonVersion,
}: TacticalMapViewProps) {
  const { tacticalMap } = game;
  const [mode, setMode] = useState<MapMode>('whiteboard');

  // --- Shared Map Layer State ---
  const [selectedMapLayerId, setSelectedMapLayerId] = useState<string>('primary');
  const [mapImgFailed, setMapImgFailed] = useState(false);

  // --- Whiteboard State ---
  const [tool, setTool] = useState<DrawTool>('select');
  const [inkColor, setInkColor] = useState<string>(INK_COLORS[0].hex);
  const [rangeScale, setRangeScale] = useState<1 | 1.5>(1);
  const [showBgStructures, setShowBgStructures] = useState(true);
  const [showJungleSpawns, setShowJungleSpawns] = useState(true);
  const [hoveredStructure, setHoveredStructure] = useState<LiveMapObjective | null>(null);
  const [hoveredCamp, setHoveredCamp] = useState<LiveMapNeutralCamp | null>(null);

  const [strokes, setStrokes] = useState<DrawStroke[]>([]);
  const [arrows, setArrows] = useState<DrawArrow[]>([]);
  const [notes, setNotes] = useState<MapTextNote[]>([]);
  const [undoStack, setUndoStack] = useState<Array<'stroke' | 'arrow' | 'note'>>([]);

  // Active in-progress drawing refs/state
  const [draftStroke, setDraftStroke] = useState<DrawStroke | null>(null);
  const [draftArrow, setDraftArrow] = useState<DrawArrow | null>(null);

  // Inline text note creation popover (never window.prompt!)
  const [pendingTextPos, setPendingTextPos] = useState<{ x: number; y: number } | null>(null);
  const [pendingTextValue, setPendingTextValue] = useState('');

  // Placed Heroes / Enemies on the board
  const [tokens, setTokens] = useState<PlacedHeroToken[]>(() =>
    buildStarterTokens(game.id, allHeroes)
  );
  const [selectedTokenId, setSelectedTokenId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<
    | { kind: 'token' | 'note'; id: string }
    | { kind: 'aim'; tokenId: string; ringId: string }
    | null
  >(null);

  // Zoom & Pan State (1x .. 3.5x) for exact hero positioning
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState<boolean>(false);
  const panOriginRef = useRef<{
    clientX: number;
    clientY: number;
    startX: number;
    startY: number;
  } | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);

  // Add Hero Picker
  const [spawnTeam, setSpawnTeam] = useState<'ally' | 'enemy'>('enemy');
  const [heroSearch, setHeroSearch] = useState('');

  // Live Hero Details cache for abilities & attack ranges
  const [heroDetailCache, setHeroDetailCache] = useState<Record<string, LiveHeroDetail>>({});
  const [loadingHeroKey, setLoadingHeroKey] = useState<string | null>(null);
  const [inspectedAbility, setInspectedAbility] = useState<LiveAbilityInfo | null>(null);

  const boardRef = useRef<HTMLDivElement | null>(null);
  const initializedForGameRef = useRef<string>('');

  // --- Strategic Map & Timers State ---
  const [minute, setMinute] = useState(Math.round(tacticalMap.maxMinutes * 0.45));
  const [activeLayers, setActiveLayers] = useState<Record<LayerKey, boolean>>({
    objectives: true,
    heatmap: true,
    vision: true,
    routes: true,
  });
  const [showApiObjectives, setShowApiObjectives] = useState(true);
  const [showNeutralCamps, setShowNeutralCamps] = useState(false);
  const [showZiplines, setShowZiplines] = useState(true);
  const [importedNodes, setImportedNodes] = useState<TacticalMapNode[]>([]);
  const [importNotice, setImportNotice] = useState('');
  const [selectedNodeId, setSelectedNodeId] = useState<string>(tacticalMap.nodes[0]?.id ?? '');
  const [selectedApiObj, setSelectedApiObj] = useState<LiveMapObjective | null>(null);
  const [selectedCamp, setSelectedCamp] = useState<LiveMapNeutralCamp | null>(null);

  const [timers, setTimers] = useState<Record<string, TimerState>>(() => {
    const initial: Record<string, TimerState> = {};
    for (const p of tacticalMap.timerPresets) {
      initial[p.id] = { remaining: p.durationSeconds, running: false };
    }
    return initial;
  });

  // Reset board cleanly when switching games or when live heroes first arrive
  useEffect(() => {
    if (allHeroes.length > 0 && initializedForGameRef.current !== game.id) {
      initializedForGameRef.current = game.id;
      const starters = buildStarterTokens(game.id, allHeroes);
      setTokens(starters);
      // Pre-select the first enemy so the user immediately sees ability range controls
      const firstEnemy = starters.find((t) => t.team === 'enemy') ?? starters[0] ?? null;
      setSelectedTokenId(firstEnemy?.instanceId ?? null);
    }
  }, [game.id, allHeroes]);

  useEffect(() => {
    const reset: Record<string, TimerState> = {};
    for (const p of tacticalMap.timerPresets) {
      reset[p.id] = { remaining: p.durationSeconds, running: false };
    }
    setTimers(reset);
    setImportedNodes([]);
    setImportNotice('');
    setSelectedNodeId(tacticalMap.nodes[0]?.id ?? '');
    setSelectedApiObj(null);
    setSelectedCamp(null);
    setSelectedMapLayerId('primary');
    setMapImgFailed(false);
    setStrokes([]);
    setArrows([]);
    setNotes([]);
    setUndoStack([]);
    setPendingTextPos(null);
    setInspectedAbility(null);
    setHeroSearch('');
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [game.id, tacticalMap.timerPresets, tacticalMap.nodes]);

  const selectedToken = useMemo(
    () => tokens.find((t) => t.instanceId === selectedTokenId) ?? null,
    [tokens, selectedTokenId]
  );

  // Fetch real abilities & attack range whenever a placed hero/enemy is selected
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

  const activeMapImageUrl = useMemo(() => {
    if (liveMapData?.alternateImages?.length && selectedMapLayerId !== 'primary') {
      const found = liveMapData.alternateImages.find((img) => img.id === selectedMapLayerId);
      if (found) return found.url;
    }
    return liveMapData?.primaryImageUrl || tacticalMap.officialMapUrl || '';
  }, [liveMapData, selectedMapLayerId, tacticalMap.officialMapUrl]);

  useEffect(() => {
    setMapImgFailed(false);
  }, [activeMapImageUrl]);

  // 1-second tick for active objective countdowns
  useEffect(() => {
    const anyRunning = Object.values(timers).some((t) => t.running);
    if (!anyRunning) return;
    const interval = window.setInterval(() => {
      setTimers((prev) => {
        const next: Record<string, TimerState> = {};
        for (const [id, st] of Object.entries(prev)) {
          if (!st.running) {
            next[id] = st;
          } else if (st.remaining <= 1) {
            next[id] = { remaining: 0, running: false };
          } else {
            next[id] = { remaining: st.remaining - 1, running: true };
          }
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [timers]);

  const toggleTimer = (id: string) => {
    setTimers((prev) => {
      const curr = prev[id];
      if (!curr) return prev;
      return { ...prev, [id]: { ...curr, running: !curr.running } };
    });
  };

  const resetTimer = (id: string, durationSeconds: number) => {
    setTimers((prev) => ({
      ...prev,
      [id]: { remaining: durationSeconds, running: false },
    }));
  };

  // --- Zoom & Pan Controls ---
  const applyZoom = (nextZoomRaw: number) => {
    const nextZoom = Number(Math.max(1, Math.min(3.5, nextZoomRaw)).toFixed(2));
    setZoom(nextZoom);
    setPan((prev) => clampPan(prev.x, prev.y, nextZoom));
  };

  const handleZoomIn = () => applyZoom(zoom + 0.5);
  const handleZoomOut = () => applyZoom(zoom - 0.5);
  const handleZoomReset = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  // Native non-passive wheel listener so scrolling over the tactical map ALWAYS zooms the map
  // smoothly and NEVER scrolls the browser window (even at 1x zoom).
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const delta = e.deltaY < 0 ? 0.25 : -0.25;
      setZoom((prevZoom) => {
        const nextZoom = Number(Math.max(1, Math.min(3.5, prevZoom + delta)).toFixed(2));
        setPan((prevPan) => clampPan(prevPan.x, prevPan.y, nextZoom));
        return nextZoom;
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [mode]);

  // --- Normalized 0..100 Coordinate Helper (Zoom & Pan aware via boardRef rect) ---
  const getBoardCoords = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const el = boardRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const x = Math.max(1.5, Math.min(98.5, ((clientX - rect.left) / rect.width) * 100));
    const y = Math.max(1.5, Math.min(98.5, ((clientY - rect.top) / rect.height) * 100));
    return { x, y };
  };

  // --- Whiteboard Pointer Handlers ---
  const handleBoardPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (draggingId) return;

    // Pan when using Pan tool, middle-click, or dragging empty map background while zoomed in
    if (tool === 'pan' || e.button === 1 || (tool === 'select' && zoom > 1)) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setIsPanning(true);
      panOriginRef.current = {
        clientX: e.clientX,
        clientY: e.clientY,
        startX: pan.x,
        startY: pan.y,
      };
      return;
    }

    const pos = getBoardCoords(e.clientX, e.clientY);
    if (!pos) return;

    if (tool === 'pen') {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDraftStroke({
        id: `stroke-${Date.now()}`,
        color: inkColor,
        width: 0.75,
        points: [pos],
      });
    } else if (tool === 'arrow') {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDraftArrow({
        id: `arrow-${Date.now()}`,
        color: inkColor,
        x1: pos.x,
        y1: pos.y,
        x2: pos.x,
        y2: pos.y,
      });
    } else if (tool === 'text') {
      setPendingTextPos(pos);
      setPendingTextValue('');
    }
  };

  const handleBoardPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isPanning && panOriginRef.current && viewportRef.current) {
      const vpRect = viewportRef.current.getBoundingClientRect();
      if (vpRect.width > 0 && vpRect.height > 0) {
        const dxPct = ((e.clientX - panOriginRef.current.clientX) / vpRect.width) * 100;
        const dyPct = ((e.clientY - panOriginRef.current.clientY) / vpRect.height) * 100;
        setPan(
          clampPan(
            panOriginRef.current.startX + dxPct,
            panOriginRef.current.startY + dyPct,
            zoom
          )
        );
      }
      return;
    }

    const pos = getBoardCoords(e.clientX, e.clientY);
    if (!pos) return;

    if (draggingId) {
      if (draggingId.kind === 'token') {
        setTokens((prev) =>
          prev.map((t) => (t.instanceId === draggingId.id ? { ...t, x: pos.x, y: pos.y } : t))
        );
      } else if (draggingId.kind === 'note') {
        setNotes((prev) =>
          prev.map((n) => (n.id === draggingId.id ? { ...n, x: pos.x, y: pos.y } : n))
        );
      } else if (draggingId.kind === 'aim') {
        setTokens((prev) =>
          prev.map((t) => {
            if (t.instanceId !== draggingId.tokenId) return t;
            const angleDeg = Math.round(
              (Math.atan2(pos.y - t.y, pos.x - t.x) * 180) / Math.PI
            );
            return {
              ...t,
              activeRanges: t.activeRanges.map((r) =>
                r.id === draggingId.ringId ? { ...r, angleDeg } : r
              ),
            };
          })
        );
      }
      return;
    }

    if (draftStroke) {
      setDraftStroke((prev) =>
        prev ? { ...prev, points: [...prev.points, pos] } : null
      );
    } else if (draftArrow) {
      setDraftArrow((prev) => (prev ? { ...prev, x2: pos.x, y2: pos.y } : null));
    }
  };

  const handleBoardPointerUp = () => {
    if (isPanning) {
      setIsPanning(false);
      panOriginRef.current = null;
      return;
    }
    if (draggingId) {
      setDraggingId(null);
      return;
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
      if (dist >= 2.5) {
        setArrows((prev) => [...prev, draftArrow]);
        setUndoStack((prev) => [...prev, 'arrow']);
      }
      setDraftArrow(null);
    }
  };

  const handleConfirmTextNote = () => {
    const clean = pendingTextValue.trim();
    if (clean && pendingTextPos) {
      const nextNote: MapTextNote = {
        id: `note-${Date.now()}`,
        text: clean.slice(0, 36),
        x: pendingTextPos.x,
        y: pendingTextPos.y,
        color: inkColor,
      };
      setNotes((prev) => [...prev, nextNote]);
      setUndoStack((prev) => [...prev, 'note']);
    }
    setPendingTextPos(null);
    setPendingTextValue('');
  };

  const handleUndoDrawing = () => {
    const last = undoStack[undoStack.length - 1];
    if (!last) return;
    setUndoStack((prev) => prev.slice(0, -1));
    if (last === 'stroke') setStrokes((prev) => prev.slice(0, -1));
    if (last === 'arrow') setArrows((prev) => prev.slice(0, -1));
    if (last === 'note') setNotes((prev) => prev.slice(0, -1));
  };

  const handleClearDrawings = () => {
    setStrokes([]);
    setArrows([]);
    setNotes([]);
    setUndoStack([]);
    setPendingTextPos(null);
  };

  const handleResetTokens = () => {
    const starters = buildStarterTokens(game.id, allHeroes);
    setTokens(starters);
    const firstEnemy = starters.find((t) => t.team === 'enemy') ?? starters[0] ?? null;
    setSelectedTokenId(firstEnemy?.instanceId ?? null);
    setInspectedAbility(null);
  };

  // --- Hero Token Operations ---
  const handleSpawnHero = (hero: TierEntry) => {
    const offset = (tokens.length % 6) * 5;
    const baseX = spawnTeam === 'ally' ? 32 + offset : 64 - offset * 0.6;
    const baseY = spawnTeam === 'ally' ? 66 - offset * 0.7 : 34 + offset * 0.8;
    const newToken: PlacedHeroToken = {
      instanceId: `tok-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      heroId: hero.id,
      heroKey: game.id === 'lol' ? hero.assetKey : String(hero.numericId ?? hero.id),
      name: hero.name,
      assetKey: hero.assetKey,
      portraitUrl: hero.portraitUrl,
      avatarHue: hero.avatarHue,
      team: spawnTeam,
      x: Math.max(10, Math.min(90, baseX)),
      y: Math.max(10, Math.min(90, baseY)),
      activeRanges: [],
    };
    setTokens((prev) => [...prev, newToken]);
    setSelectedTokenId(newToken.instanceId);
    setInspectedAbility(null);
    setTool('select');
  };

  const toggleTokenRange = (tokenId: string, ring: ActiveRangeRing) => {
    setTokens((prev) =>
      prev.map((tok) => {
        if (tok.instanceId !== tokenId) return tok;
        const exists = tok.activeRanges.some((r) => r.id === ring.id);
        return {
          ...tok,
          activeRanges: exists
            ? tok.activeRanges.filter((r) => r.id !== ring.id)
            : [...tok.activeRanges, ring],
        };
      })
    );
  };

  const updateTokenRangeShape = (tokenId: string, ringId: string, shape: AbilityShape) => {
    setTokens((prev) =>
      prev.map((tok) => {
        if (tok.instanceId !== tokenId) return tok;
        return {
          ...tok,
          activeRanges: tok.activeRanges.map((r) =>
            r.id === ringId ? { ...r, shape } : r
          ),
        };
      })
    );
  };

  const clearTokenRanges = (tokenId: string) => {
    setTokens((prev) =>
      prev.map((tok) => (tok.instanceId === tokenId ? { ...tok, activeRanges: [] } : tok))
    );
  };

  const toggleTokenTeam = (tokenId: string) => {
    setTokens((prev) =>
      prev.map((tok) =>
        tok.instanceId === tokenId
          ? { ...tok, team: tok.team === 'ally' ? 'enemy' : 'ally' }
          : tok
      )
    );
  };

  const removeToken = (tokenId: string) => {
    setTokens((prev) => prev.filter((tok) => tok.instanceId !== tokenId));
    if (selectedTokenId === tokenId) {
      setSelectedTokenId(null);
      setInspectedAbility(null);
    }
  };

  const filteredHeroPicker = useMemo(() => {
    const q = heroSearch.trim().toLowerCase();
    const list = q
      ? allHeroes.filter(
          (h) =>
            h.name.toLowerCase().includes(q) ||
            h.role.toLowerCase().includes(q)
        )
      : allHeroes;
    return list.slice(0, 36);
  }, [allHeroes, heroSearch]);

  // --- Strategic Map Helpers ---
  const allNodes = useMemo(
    () => [...tacticalMap.nodes, ...importedNodes],
    [tacticalMap.nodes, importedNodes]
  );

  const visibleNodes = useMemo(
    () =>
      allNodes.filter(
        (n) => activeLayers[n.layer] && minute >= n.minMinute && minute <= n.maxMinute
      ),
    [allNodes, activeLayers, minute]
  );

  const visibleRoutes = useMemo(
    () =>
      tacticalMap.routes.filter((r) => activeLayers[r.layer] && minute >= r.minMinute),
    [tacticalMap.routes, activeLayers, minute]
  );

  const apiObjectives = liveMapData?.objectives ?? [];
  const apiNeutralCamps = liveMapData?.neutralCamps ?? [];
  const apiZiplines = liveMapData?.ziplinePaths ?? [];

  const campKindMeta = (kind: string) => {
    if (kind === 'vault') return { label: "Cassino (Sacrifício do Pecador)", color: '#E879F9' };
    if (kind === 'bridge_buff') return { label: 'Buff da Ponte (Poder Temporário)', color: '#22D3EE' };
    if (kind === 'secret_shop') return { label: 'Loja Secreta Subterrânea', color: '#FACC15' };
    if (kind === 'teleporter') return { label: 'Teleporte Subterrâneo (Metrô)', color: '#818CF8' };
    if (kind === 'breakable') return { label: 'Zona de Caixas & Estátuas Douradas', color: '#D97706' };
    if (kind === 'strong') return { label: 'Acampamento Forte (Tier 3)', color: '#EF4444' };
    if (kind === 'medium') return { label: 'Acampamento Médio (Tier 2)', color: '#FB923C' };
    return { label: 'Acampamento Pequeno (Tier 1)', color: '#10B981' };
  };

  const selectedNode: TacticalMapNode | undefined =
    visibleNodes.find((n) => n.id === selectedNodeId) ??
    allNodes.find((n) => n.id === selectedNodeId) ??
    visibleNodes[0];

  const toggleLayer = (key: LayerKey) => {
    setActiveLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const layerColor = (layer: LayerKey) => {
    if (layer === 'objectives') return 'var(--game-accent)';
    if (layer === 'heatmap') return '#F43F5E';
    if (layer === 'vision') return 'var(--game-secondary)';
    return '#A855F7';
  };

  const handleLoadSampleReplay = () => {
    const sample: TacticalMapNode[] =
      game.id === 'lol'
        ? [
            {
              id: 'rep-lol-1',
              label: 'Replay: Pickoff no Rio Bot',
              layer: 'heatmap',
              x: 68,
              y: 74,
              minMinute: 12,
              maxMinute: 35,
              priority: 'Alta',
              timing: 'Min 17:40 (Log Local)',
              description:
                'Evento importado localmente: abate duplo na saída do Dragão abrindo espaço para torre T2 do bot.',
              metricBadge: '+1.650 Ouro',
              isImported: true,
            },
            {
              id: 'rep-lol-2',
              label: 'Replay: Pink Ward no Barão',
              layer: 'vision',
              x: 34,
              y: 25,
              minMinute: 16,
              maxMinute: 40,
              priority: 'Tática',
              timing: 'Min 22:10 (Log Local)',
              description:
                'Sentinela de controle negou 3 sentinelas adversárias antes do setup do Barão Nashor.',
              metricBadge: '3 wards limpas',
              isImported: true,
            },
          ]
        : [
            {
              id: 'rep-dl-1',
              label: 'Replay: Emboscada na Urna',
              layer: 'heatmap',
              x: 80,
              y: 48,
              minMinute: 10,
              maxMinute: 32,
              priority: 'Alta',
              timing: 'Min 14:25 (Log Local)',
              description:
                'Evento importado localmente: interceptação da Urna com 3 abates e entrega segura.',
              metricBadge: '+4.200 Almas',
              isImported: true,
            },
            {
              id: 'rep-dl-2',
              label: 'Replay: Setup de Rejuvenator',
              layer: 'objectives',
              x: 52,
              y: 46,
              minMinute: 14,
              maxMinute: 35,
              priority: 'Alta',
              timing: 'Min 19:50 (Log Local)',
              description:
                'Parry coordenado no cristal do Mid Boss garantiu Rejuvenator sem perder nenhum jogador.',
              metricBadge: 'Rejuvenator',
              isImported: true,
            },
          ];
    setImportedNodes(sample);
    setMinute(18);
    setSelectedApiObj(null);
    setSelectedNodeId(sample[0].id);
    setImportNotice(`${sample.length} eventos de replay plotados localmente no mapa.`);
  };

  const handleImportReplayFile = (file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '')) as unknown;
        const rawEvents = Array.isArray(parsed)
          ? parsed
          : (parsed as { events?: unknown[] })?.events;
        if (!Array.isArray(rawEvents) || rawEvents.length === 0) {
          setImportNotice('JSON sem array de eventos válido.');
          return;
        }
        const mapped: TacticalMapNode[] = rawEvents.slice(0, 20).map((ev, idx) => {
          const item = ev as Record<string, unknown>;
          const m = Math.max(0, Math.min(tacticalMap.maxMinutes, Number(item.minute ?? 15)));
          return {
            id: `imported-${Date.now()}-${idx}`,
            label: String(item.label ?? `Evento #${idx + 1}`),
            layer:
              item.layer === 'objectives' ||
              item.layer === 'vision' ||
              item.layer === 'routes'
                ? item.layer
                : 'heatmap',
            x: Math.max(8, Math.min(92, Number(item.x ?? 50))),
            y: Math.max(8, Math.min(92, Number(item.y ?? 50))),
            minMinute: Math.max(0, m - 4),
            maxMinute: Math.min(tacticalMap.maxMinutes, m + 12),
            priority: 'Alta',
            timing: `Min ${m}:00 (Replay JSON)`,
            description: String(
              item.description ?? 'Evento tático importado localmente sem envio para servidor.'
            ),
            metricBadge: String(item.metricBadge ?? 'Replay Local'),
            isImported: true,
          };
        });
        setImportedNodes(mapped);
        setSelectedApiObj(null);
        setSelectedNodeId(mapped[0].id);
        setImportNotice(`${mapped.length} evento(s) importados do arquivo ${file.name}.`);
      } catch {
        setImportNotice('Erro ao ler JSON de replay. Verifique a formatação do arquivo.');
      }
    };
    reader.readAsText(file);
  };

  const mapTitle = liveMapData?.mapName || tacticalMap.mapName;

  // Build attack / weapon range buttons for the selected hero
  const basicAttackRanges: ActiveRangeRing[] = useMemo(() => {
    if (!selectedHeroDetail) return [];
    const defaultAngle = selectedToken?.team === 'ally' ? -45 : 135;
    const rings: ActiveRangeRing[] = [];
    if (game.id === 'lol' && selectedHeroDetail.baseStats?.attackRange) {
      const r = selectedHeroDetail.baseStats.attackRange;
      rings.push({
        id: 'basic-attack',
        label: 'Ataque Básico',
        value: r,
        unit: 'units',
        displayText: `${Math.round(r)} un.`,
        shape: 'area',
        officialShape: 'area',
        angleDeg: defaultAngle,
      });
    } else if (game.id === 'deadlock' && selectedHeroDetail.weaponStats) {
      const ws = selectedHeroDetail.weaponStats;
      if (ws.falloffStart && ws.falloffStart > 0) {
        rings.push({
          id: 'weapon-optimal',
          label: 'Arma (Dano Máx.)',
          value: ws.falloffStart,
          unit: 'meters',
          displayText: `${ws.falloffStart}m`,
          shape: 'area',
          officialShape: 'area',
          angleDeg: defaultAngle,
        });
      }
      if (ws.falloffEnd && ws.falloffEnd > 0) {
        rings.push({
          id: 'weapon-max',
          label: 'Arma (Alcance Máx.)',
          value: ws.falloffEnd,
          unit: 'meters',
          displayText: `${ws.falloffEnd}m`,
          shape: 'area',
          officialShape: 'area',
          angleDeg: defaultAngle,
        });
      }
    }
    return rings;
  }, [game.id, selectedHeroDetail, selectedToken?.team]);

  return (
    <div className="space-y-5">
      {/* Crisp SVG Chroma-Key Filters for Deadlock Tunnel Layers:
          Valve's tunnel PNGs bake a greenish fog/glow halo (G - R >= +7) around neutral-gray tunnel corridors (G ≈ R, A >= 215).
          This feColorMatrix zeroes out 100% of the green fog/glow pixels and paints only the sharp tunnel geometry in flat solid blue. */}
      <svg
        width="0"
        height="0"
        className="absolute pointer-events-none"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <filter id="deadlock-tunnel-crisp" colorInterpolationFilters="sRGB">
            <feColorMatrix
              type="matrix"
              values="0 0 0 0 0.22
                      0 0 0 0 0.74
                      0 0 0 0 0.97
                      55 -55 0 6.5 -5.20"
              result="corridors"
            />
            <feComponentTransfer in="corridors">
              <feFuncA type="linear" slope="2.2" intercept="0" />
            </feComponentTransfer>
          </filter>
          <filter id="deadlock-under-crisp" colorInterpolationFilters="sRGB">
            <feColorMatrix
              type="matrix"
              values="0 0 0 0 0.38
                      0 0 0 0 0.65
                      0 0 0 0 0.98
                      55 -55 0 6.5 -5.10"
              result="corridors"
            />
            <feComponentTransfer in="corridors">
              <feFuncA type="linear" slope="2.2" intercept="0" />
            </feComponentTransfer>
          </filter>
        </defs>
      </svg>

      {/* Clean 2-Mode Header Switcher */}
      <div className="surface-card rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            Prancheta Tática · {mapTitle}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {mode === 'whiteboard'
              ? 'Desenhe rotas, posicione aliados e inimigos e clique em um herói no mapa para projetar o alcance real das habilidades.'
              : 'Temporizadores de objetivos, estruturas oficiais da API, camadas de mapa e linha do tempo.'}
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Modo do mapa tático"
          className="inline-flex rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface-alt)] p-1 shrink-0 self-start sm:self-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'whiteboard'}
            onClick={() => setMode('whiteboard')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
              mode === 'whiteboard'
                ? 'bg-[var(--game-accent)] text-[var(--game-accent-fg)]'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <PenTool className="h-3.5 w-3.5" />
            <span>Quadro Tático</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'strategic'}
            onClick={() => setMode('strategic')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
              mode === 'strategic'
                ? 'bg-[var(--game-accent)] text-[var(--game-accent-fg)]'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <MapIcon className="h-3.5 w-3.5" />
            <span>Mapa Estratégico & Timers</span>
          </button>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* MODE 1: INTERACTIVE TACTICAL WHITEBOARD (DRAW + HEROES + ABILITY RANGE) */}
      {/* ===================================================================== */}
      {mode === 'whiteboard' ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* LEFT: Interactive Whiteboard Canvas + Compact Toolbar */}
          <div className="xl:col-span-7 space-y-3">
            {/* Compact Tactical Drawing Toolbar */}
            <div className="surface-card rounded-xl border p-3 flex flex-wrap items-center justify-between gap-2.5">
              {/* Tool Buttons */}
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: 'select', label: 'Mover', Icon: MousePointer2 },
                    { id: 'pan', label: 'Arrastar Mapa', Icon: Hand },
                    { id: 'pen', label: 'Desenhar', Icon: PenTool },
                    { id: 'arrow', label: 'Seta', Icon: ArrowUpRight },
                    { id: 'text', label: 'Texto', Icon: Type },
                    { id: 'eraser', label: 'Apagar', Icon: Eraser },
                  ] as const
                ).map(({ id, label, Icon }) => {
                  const active = tool === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setTool(id);
                        setPendingTextPos(null);
                      }}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                        active
                          ? 'bg-[var(--game-accent)] text-[var(--game-accent-fg)] border-transparent font-semibold'
                          : 'border-[var(--theme-border)] text-slate-600 dark:text-slate-300 hover:border-slate-400'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Color Swatches + Actions */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 px-1.5 py-1 rounded-lg bg-[var(--theme-surface-alt)] border border-[var(--theme-border)]">
                  {INK_COLORS.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      title={c.label}
                      aria-label={`Cor ${c.label}`}
                      onClick={() => setInkColor(c.hex)}
                      className={`h-5 w-5 rounded-full border-2 transition-transform ${
                        inkColor === c.hex
                          ? 'scale-110 border-slate-900 dark:border-white'
                          : 'border-transparent opacity-80 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: c.hex }}
                    />
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleUndoDrawing}
                  disabled={undoStack.length === 0}
                  title="Desfazer último traço"
                  className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-medium border border-[var(--theme-border)] text-slate-600 dark:text-slate-300 hover:border-slate-400 disabled:opacity-40"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Desfazer</span>
                </button>
                <button
                  type="button"
                  onClick={handleClearDrawings}
                  title="Limpar desenhos e textos"
                  className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-medium border border-[var(--theme-border)] text-slate-600 dark:text-slate-300 hover:text-rose-500 hover:border-rose-500/50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Limpar</span>
                </button>
              </div>
            </div>

            {/* Inline Text Callout Input Bar (appears only when user clicks map with Texto tool) */}
            {pendingTextPos && (
              <div className="surface-card rounded-xl border border-[var(--game-accent)] p-3 flex flex-wrap items-center gap-2">
                <Type className="h-4 w-4 shrink-0" style={{ color: 'var(--game-accent)' }} />
                <input
                  type="text"
                  autoFocus
                  value={pendingTextValue}
                  onChange={(e) => setPendingTextValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleConfirmTextNote();
                    if (e.key === 'Escape') setPendingTextPos(null);
                  }}
                  placeholder="Digite o callout (ex: Flanco no Dragão, Smoke Mid)..."
                  className="flex-1 min-w-[200px] bg-transparent text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleConfirmTextNote}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--game-accent)] text-[var(--game-accent-fg)]"
                >
                  Adicionar Texto
                </button>
                <button
                  type="button"
                  onClick={() => setPendingTextPos(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  aria-label="Cancelar texto"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Official Map Canvas with Zoom/Pan, Scaled Tokens & Shape-Aware Ability Geometry */}
            <div className="rounded-xl bg-[#090D16] border border-[var(--theme-border)] p-3 sm:p-4 flex flex-col items-center gap-3">
              {/* Top Zoom Controls Bar + Official Map Layer Switcher */}
              <div className="w-full max-w-[600px] flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5 text-slate-300">
                  <span className="font-mono-tabular font-semibold text-white bg-slate-900 border border-slate-700 px-2 py-0.5 rounded">
                    Zoom {Math.round(zoom * 100)}%
                  </span>
                  {liveMapData?.alternateImages && liveMapData.alternateImages.length > 1 && (
                    <div className="inline-flex items-center rounded-md border border-slate-700 bg-slate-900/90 p-0.5">
                      {liveMapData.alternateImages.map((img, idx) => {
                        const active =
                          (selectedMapLayerId === 'primary' && idx === 0) ||
                          selectedMapLayerId === img.id;
                        return (
                          <button
                            key={img.id}
                            type="button"
                            onClick={() => setSelectedMapLayerId(idx === 0 ? 'primary' : img.id)}
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold transition-colors whitespace-nowrap ${
                              active
                                ? 'bg-[var(--game-accent)] text-[var(--game-accent-fg)]'
                                : 'text-slate-300 hover:text-white'
                            }`}
                          >
                            {idx === 0 ? 'Superfície' : img.id === 'mid_tunnels' ? 'Túneis Mid' : 'Subterrâneo'}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {zoom > 1 && (
                    <span className="text-[11px] text-slate-400">
                      Arraste o fundo para mover
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={handleZoomOut}
                    disabled={zoom <= 1}
                    aria-label="Diminuir zoom do mapa"
                    title="Zoom Out"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-700 bg-slate-900 text-slate-200 hover:border-[var(--game-accent)] disabled:opacity-40"
                  >
                    <ZoomOut className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Zoom Out</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleZoomIn}
                    disabled={zoom >= 3.5}
                    aria-label="Aumentar zoom do mapa"
                    title="Zoom In"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-700 bg-slate-900 text-slate-200 hover:border-[var(--game-accent)] disabled:opacity-40"
                  >
                    <ZoomIn className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Zoom In</span>
                  </button>
                  {zoom > 1 && (
                    <button
                      type="button"
                      onClick={handleZoomReset}
                      aria-label="Resetar zoom para 100%"
                      title="Resetar zoom (1x)"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-700 bg-slate-900 text-slate-200 hover:border-[var(--game-accent)]"
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                      <span>1x</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Clipping Viewport (Native Non-Passive Wheel Zoom — Never Scrolls Page) */}
              <div
                ref={viewportRef}
                onPointerDown={handleBoardPointerDown}
                onPointerMove={handleBoardPointerMove}
                onPointerUp={handleBoardPointerUp}
                onPointerCancel={handleBoardPointerUp}
                onPointerLeave={() => {
                  setHoveredStructure(null);
                  setHoveredCamp(null);
                }}
                className={`relative w-full max-w-[600px] aspect-square rounded-lg overflow-hidden border border-slate-800 ${
                  game.id === 'deadlock' ? 'bg-[#171411]' : 'bg-[#080C14]'
                } select-none touch-none ${
                  isPanning
                    ? 'cursor-grabbing'
                    : tool === 'pan' || (tool === 'select' && zoom > 1)
                      ? 'cursor-grab'
                      : tool === 'pen' || tool === 'arrow'
                        ? 'cursor-crosshair'
                        : tool === 'text'
                          ? 'cursor-text'
                          : tool === 'eraser'
                            ? 'cursor-not-allowed'
                            : 'cursor-default'
                }`}
              >
                {/* Inner Zoomable & Pannable Stage */}
                <div
                  ref={boardRef}
                  style={{
                    transform: `translate(${pan.x}%, ${pan.y}%) scale(${zoom})`,
                    transformOrigin: 'center center',
                  }}
                  className="relative w-full h-full will-change-transform"
                >
                  {/* Official API Map Art: Deadlock Build 6711+ PNG is a black street mask on transparency — tint playable streets into authentic Midtown warm stone over dark noir buildings */}
                  {game.id === 'deadlock' &&
                    selectedMapLayerId !== 'primary' &&
                    liveMapData?.primaryImageUrl &&
                    !mapImgFailed && (
                      <img
                        src={liveMapData.primaryImageUrl}
                        alt=""
                        aria-hidden="true"
                        draggable={false}
                        referrerPolicy="no-referrer"
                        style={{
                          filter:
                            'brightness(0) saturate(100%) invert(32%) sepia(14%) saturate(420%) hue-rotate(356deg) brightness(86%) contrast(92%)',
                        }}
                        className="absolute inset-0 h-full w-full object-contain opacity-35 pointer-events-none select-none"
                      />
                    )}
                  {activeMapImageUrl && !mapImgFailed && (
                    <img
                      src={activeMapImageUrl}
                      alt={`Mapa oficial de ${mapTitle}`}
                      draggable={false}
                      referrerPolicy="no-referrer"
                      onError={() => setMapImgFailed(true)}
                      style={
                        game.id === 'deadlock'
                          ? selectedMapLayerId === 'primary'
                            ? {
                                filter:
                                  'brightness(0) saturate(100%) invert(44%) sepia(16%) saturate(480%) hue-rotate(355deg) brightness(96%) contrast(94%)',
                              }
                            : {
                                filter:
                                  selectedMapLayerId === 'mid_tunnels'
                                    ? 'url(#deadlock-tunnel-crisp)'
                                    : 'url(#deadlock-under-crisp)',
                              }
                          : undefined
                      }
                      className="absolute inset-0 h-full w-full object-contain pointer-events-none select-none"
                    />
                  )}

                  {game.id !== 'deadlock' && (
                    <div
                      className="absolute inset-0 pointer-events-none bg-slate-950/15"
                      aria-hidden="true"
                    />
                  )}

                  {/* SVG Tactical Layer: Optional Structures + Shape-Aware Ability Overlays + Drawings */}
                  <svg
                    viewBox="0 0 100 100"
                    className="absolute inset-0 z-10 w-full h-full pointer-events-none"
                  >
                    <defs>
                      {INK_COLORS.map((c) => (
                        <marker
                          key={c.hex}
                          id={`arrowhead-${c.hex.slice(1)}`}
                          markerWidth="6"
                          markerHeight="6"
                          refX="4.8"
                          refY="3"
                          orient="auto"
                        >
                          <path d="M0,0.6 L5.2,3 L0,5.4 Z" fill={c.hex} />
                        </marker>
                      ))}
                      <marker
                        id="ability-arrow-ally"
                        markerWidth="6"
                        markerHeight="6"
                        refX="4.8"
                        refY="3"
                        orient="auto"
                      >
                        <path d="M0,0.6 L5.2,3 L0,5.4 Z" fill="#38BDF8" />
                      </marker>
                      <marker
                        id="ability-arrow-enemy"
                        markerWidth="6"
                        markerHeight="6"
                        refX="4.8"
                        refY="3"
                        orient="auto"
                      >
                        <path d="M0,0.6 L5.2,3 L0,5.4 Z" fill="#F43F5E" />
                      </marker>
                    </defs>

                    {/* Official API Structures & Objective Spawns Underlay (Hidden King, Archmother, Nexus, Turrets, Inhibitors, Bosses) */}
                    {showBgStructures &&
                      apiZiplines.map((zip) => (
                        <polyline
                          key={zip.id}
                          points={zip.points}
                          fill="none"
                          stroke={zip.color}
                          strokeWidth="0.65"
                          opacity="0.4"
                        />
                      ))}
                    {showBgStructures &&
                      apiObjectives.map((obj) => {
                        const isLolMap = game.id === 'lol';
                        const fill =
                          obj.colorHex ||
                          (obj.category === 'boss'
                            ? obj.id.includes('dragon')
                              ? '#F59E0B'
                              : '#A855F7'
                            : obj.category === 'buff'
                              ? obj.id.includes('red')
                                ? '#EF4444'
                                : obj.id.includes('blue')
                                  ? '#3B82F6'
                                  : '#2DD4BF'
                              : obj.team === 'team0'
                                ? isLolMap
                                  ? '#38BDF8'
                                  : '#E2A23B'
                                : obj.team === 'team1'
                                  ? isLolMap
                                    ? '#F43F5E'
                                    : '#38BDF8'
                                  : '#A855F7');
                        const invS = 1 / Math.sqrt(zoom);
                        const isHovered = hoveredStructure?.id === obj.id;
                        const strokeW = (isHovered ? 0.75 : 0.45) * invS;

                        return (
                          <g
                            key={obj.id}
                            className={tool === 'select' ? 'pointer-events-auto cursor-help' : undefined}
                            onMouseEnter={
                              tool === 'select'
                                ? () => {
                                    setHoveredCamp(null);
                                    setHoveredStructure(obj);
                                  }
                                : undefined
                            }
                            onMouseLeave={
                              tool === 'select'
                                ? () =>
                                    setHoveredStructure((cur) => (cur?.id === obj.id ? null : cur))
                                : undefined
                            }
                          >
                            <title>{obj.label}</title>
                            {obj.category === 'core' ? (
                              <>
                                <circle
                                  cx={obj.x}
                                  cy={obj.y}
                                  r={3.2 * invS}
                                  fill={fill}
                                  opacity="0.22"
                                />
                                <polygon
                                  points={`${obj.x},${obj.y - 2.3 * invS} ${obj.x + 2.0 * invS},${obj.y - 0.8 * invS} ${obj.x + 1.4 * invS},${obj.y + 1.9 * invS} ${obj.x - 1.4 * invS},${obj.y + 1.9 * invS} ${obj.x - 2.0 * invS},${obj.y - 0.8 * invS}`}
                                  fill={fill}
                                  stroke="#090D16"
                                  strokeWidth={strokeW}
                                />
                                <circle cx={obj.x} cy={obj.y} r={0.75 * invS} fill="#FFFFFF" />
                              </>
                            ) : obj.category === 'boss' ? (
                              <>
                                <circle
                                  cx={obj.x}
                                  cy={obj.y}
                                  r={3.0 * invS}
                                  fill={fill}
                                  opacity="0.22"
                                />
                                <polygon
                                  points={`${obj.x},${obj.y - 2.2 * invS} ${obj.x + 1.8 * invS},${obj.y} ${obj.x},${obj.y + 2.2 * invS} ${obj.x - 1.8 * invS},${obj.y}`}
                                  fill={fill}
                                  stroke="#090D16"
                                  strokeWidth={strokeW}
                                />
                                <circle cx={obj.x} cy={obj.y} r={0.7 * invS} fill="#FFFBEB" />
                              </>
                            ) : obj.category === 'inhibitor' ? (
                              <>
                                <polygon
                                  points={`${obj.x},${obj.y - 1.75 * invS} ${obj.x + 1.75 * invS},${obj.y} ${obj.x},${obj.y + 1.75 * invS} ${obj.x - 1.75 * invS},${obj.y}`}
                                  fill={fill}
                                  stroke="#090D16"
                                  strokeWidth={strokeW}
                                />
                                <circle cx={obj.x} cy={obj.y} r={0.55 * invS} fill="#FFFFFF" opacity="0.9" />
                              </>
                            ) : obj.category === 'titan' || obj.category === 'tier2' ? (
                              <rect
                                x={obj.x - 1.35 * invS}
                                y={obj.y - 1.35 * invS}
                                width={2.7 * invS}
                                height={2.7 * invS}
                                rx={0.45 * invS}
                                fill={fill}
                                stroke="#090D16"
                                strokeWidth={strokeW}
                              />
                            ) : obj.category === 'buff' ? (
                              <circle
                                cx={obj.x}
                                cy={obj.y}
                                r={1.3 * invS}
                                fill={fill}
                                fillOpacity="0.9"
                                stroke="#090D16"
                                strokeWidth={strokeW}
                              />
                            ) : (
                              <circle
                                cx={obj.x}
                                cy={obj.y}
                                r={1.35 * invS}
                                fill={fill}
                                stroke="#090D16"
                                strokeWidth={strokeW}
                              />
                            )}
                          </g>
                        );
                      })}

                    {/* Official Jungle Camps (LoL) & Casinos / Bridge Buffs / Breakable Boxes / Neutral Camps (Deadlock) */}
                    {showJungleSpawns &&
                      apiNeutralCamps.map((camp) => {
                        const invS = 1 / Math.sqrt(zoom);
                        const isHovered = hoveredCamp?.id === camp.id;
                        const fill = camp.colorHex || campKindMeta(camp.kind).color;
                        const strokeW = (isHovered ? 0.65 : 0.35) * invS;

                        return (
                          <g
                            key={camp.id}
                            className={tool === 'select' ? 'pointer-events-auto cursor-help' : undefined}
                            onMouseEnter={
                              tool === 'select'
                                ? () => {
                                    setHoveredStructure(null);
                                    setHoveredCamp(camp);
                                  }
                                : undefined
                            }
                            onMouseLeave={
                              tool === 'select'
                                ? () => setHoveredCamp((cur) => (cur?.id === camp.id ? null : cur))
                                : undefined
                            }
                          >
                            <title>
                              {camp.name}
                              {camp.spawnLabel ? ` · Spawn ${camp.spawnLabel}` : ''}
                              {camp.respawnLabel ? ` · Respawn ${camp.respawnLabel}` : ''}
                            </title>
                            {camp.kind === 'vault' ? (
                              /* Deadlock Casino / Sinner's Sacrifice: Distinct Magenta-Gold Diamond */
                              <>
                                <polygon
                                  points={`${camp.x},${camp.y - 1.2 * invS} ${camp.x + 1.2 * invS},${camp.y} ${camp.x},${camp.y + 1.2 * invS} ${camp.x - 1.2 * invS},${camp.y}`}
                                  fill={fill}
                                  fillOpacity="0.92"
                                  stroke="#090D16"
                                  strokeWidth={strokeW}
                                />
                                <circle cx={camp.x} cy={camp.y} r={0.42 * invS} fill="#FEF08A" />
                              </>
                            ) : camp.kind === 'bridge_buff' ? (
                              /* Deadlock Bridge Buff: Bright Cyan Star/Diamond */
                              <>
                                <circle
                                  cx={camp.x}
                                  cy={camp.y}
                                  r={2.0 * invS}
                                  fill={fill}
                                  opacity="0.22"
                                />
                                <polygon
                                  points={`${camp.x},${camp.y - 1.45 * invS} ${camp.x + 1.25 * invS},${camp.y} ${camp.x},${camp.y + 1.45 * invS} ${camp.x - 1.25 * invS},${camp.y}`}
                                  fill={fill}
                                  stroke="#090D16"
                                  strokeWidth={strokeW}
                                />
                              </>
                            ) : camp.kind === 'secret_shop' ? (
                              /* Deadlock Underground Secret Shop: Golden Pentagon Badge */
                              <>
                                <circle
                                  cx={camp.x}
                                  cy={camp.y}
                                  r={1.9 * invS}
                                  fill={fill}
                                  opacity="0.22"
                                />
                                <polygon
                                  points={`${camp.x},${camp.y - 1.35 * invS} ${camp.x + 1.28 * invS},${camp.y - 0.32 * invS} ${camp.x + 0.94 * invS},${camp.y + 1.28 * invS} ${camp.x - 0.94 * invS},${camp.y + 1.28 * invS} ${camp.x - 1.28 * invS},${camp.y - 0.32 * invS}`}
                                  fill={fill}
                                  stroke="#090D16"
                                  strokeWidth={strokeW}
                                />
                              </>
                            ) : camp.kind === 'teleporter' ? (
                              /* Deadlock Subway Teleporter: Indigo Concentric Portal Ring */
                              <>
                                <circle
                                  cx={camp.x}
                                  cy={camp.y}
                                  r={1.3 * invS}
                                  fill="#0F172A"
                                  stroke={fill}
                                  strokeWidth={0.5 * invS}
                                />
                                <circle cx={camp.x} cy={camp.y} r={0.48 * invS} fill={fill} />
                              </>
                            ) : camp.kind === 'breakable' ? (
                              /* Deadlock Breakable Boxes & Statues: Compact Amber Crate Square */
                              <rect
                                x={camp.x - 0.78 * invS}
                                y={camp.y - 0.78 * invS}
                                width={1.56 * invS}
                                height={1.56 * invS}
                                rx={0.22 * invS}
                                fill={fill}
                                fillOpacity="0.82"
                                stroke="#090D16"
                                strokeWidth={strokeW}
                              />
                            ) : camp.kind === 'blue' || camp.kind === 'red' ? (
                              /* LoL Blue & Red Buffs: Prominent Glowing Circles */
                              <>
                                <circle
                                  cx={camp.x}
                                  cy={camp.y}
                                  r={2.2 * invS}
                                  fill={fill}
                                  opacity="0.22"
                                />
                                <circle
                                  cx={camp.x}
                                  cy={camp.y}
                                  r={1.45 * invS}
                                  fill={fill}
                                  stroke="#090D16"
                                  strokeWidth={strokeW}
                                />
                                <circle cx={camp.x} cy={camp.y} r={0.45 * invS} fill="#FFFFFF" />
                              </>
                            ) : camp.kind === 'scuttle' ? (
                              /* LoL Scuttle Crab: Cyan River Diamond */
                              <polygon
                                points={`${camp.x},${camp.y - 1.3 * invS} ${camp.x + 1.3 * invS},${camp.y} ${camp.x},${camp.y + 1.3 * invS} ${camp.x - 1.3 * invS},${camp.y}`}
                                fill={fill}
                                stroke="#090D16"
                                strokeWidth={strokeW}
                              />
                            ) : (
                              /* Standard Jungle / Neutral Camp Dot */
                              <circle
                                cx={camp.x}
                                cy={camp.y}
                                r={(game.id === 'lol' ? 1.15 : 0.78) * invS}
                                fill={fill}
                                fillOpacity="0.86"
                                stroke="#090D16"
                                strokeWidth={strokeW}
                              />
                            )}
                            {isHovered && (
                              <circle
                                cx={camp.x}
                                cy={camp.y}
                                r={2.8 * invS}
                                fill="none"
                                stroke="#FFFFFF"
                                strokeWidth={0.35 * invS}
                                strokeDasharray={`${0.8 * invS} ${0.6 * invS}`}
                                opacity="0.9"
                              />
                            )}
                          </g>
                        );
                      })}

                    {/* TRUE-TO-GAME TOWER / GUARDIAN / WALKER ATTACK RANGE ON HOVER */}
                    {showBgStructures &&
                      hoveredStructure &&
                      hoveredStructure.attackRange &&
                      hoveredStructure.attackRangeUnit && (() => {
                        const rPct = computeTrueMapRadiusPct(
                          hoveredStructure.attackRange,
                          hoveredStructure.attackRangeUnit,
                          rangeScale
                        );
                        const isLolMap = game.id === 'lol';
                        const ringColor =
                          hoveredStructure.team === 'team0'
                            ? isLolMap
                              ? '#38BDF8'
                              : '#E2A23B'
                            : hoveredStructure.team === 'team1'
                              ? isLolMap
                                ? '#F43F5E'
                                : '#38BDF8'
                              : '#F59E0B';
                        const invS = 1 / Math.sqrt(zoom);
                        return (
                          <g className="pointer-events-none">
                            <circle
                              cx={hoveredStructure.x}
                              cy={hoveredStructure.y}
                              r={rPct}
                              fill={ringColor}
                              fillOpacity="0.16"
                              stroke={ringColor}
                              strokeWidth={0.55 * invS}
                              strokeDasharray="1.6 1.0"
                            />
                            <circle
                              cx={hoveredStructure.x}
                              cy={hoveredStructure.y}
                              r={rPct}
                              fill="none"
                              stroke="#FFFFFF"
                              strokeOpacity="0.35"
                              strokeWidth={0.2 * invS}
                            />
                          </g>
                        );
                      })()}

                    {/* SHAPE-AWARE ABILITY & ATTACK GEOMETRY FOR ALL PLACED TOKENS */}
                    {tokens.map((tok) =>
                      tok.activeRanges.map((ring) => {
                        const rPct = computeTrueMapRadiusPct(ring.value, ring.unit, rangeScale);
                        const isAlly = tok.team === 'ally';
                        const strokeColor = isAlly ? '#38BDF8' : '#F43F5E';
                        const fillColor = isAlly
                          ? 'rgba(56, 189, 248, 0.16)'
                          : 'rgba(244, 63, 94, 0.18)';
                        const arrowMarker = isAlly
                          ? 'url(#ability-arrow-ally)'
                          : 'url(#ability-arrow-enemy)';
                        const shapeMeta = getAbilityShapeMeta(ring.shape);
                        const rad = (ring.angleDeg * Math.PI) / 180;
                        const endX = tok.x + Math.cos(rad) * rPct;
                        const endY = tok.y + Math.sin(rad) * rPct;

                        // Keep text readable regardless of zoom
                        const invScale = 1 / Math.sqrt(zoom);
                        const labelFont = 1.85 * invScale;
                        const pillH = 3.1 * invScale;
                        const labelText = `${ring.label} · ${shapeMeta.shortLabel} · ${ring.displayText}`;
                        const pillW = Math.max(18, labelText.length * 1.12) * invScale;

                        if (ring.shape === 'line') {
                          const nx = -Math.sin(rad);
                          const ny = Math.cos(rad);
                          const hw = Math.min(2.3, Math.max(1.25, rPct * 0.14));
                          const polyPoints = [
                            `${(tok.x + nx * hw).toFixed(2)},${(tok.y + ny * hw).toFixed(2)}`,
                            `${(endX + nx * hw).toFixed(2)},${(endY + ny * hw).toFixed(2)}`,
                            `${(endX - nx * hw).toFixed(2)},${(endY - ny * hw).toFixed(2)}`,
                            `${(tok.x - nx * hw).toFixed(2)},${(tok.y - ny * hw).toFixed(2)}`,
                          ].join(' ');
                          const lx = Math.max(
                            pillW / 2 + 1,
                            Math.min(99 - pillW / 2, tok.x + (endX - tok.x) * 0.68)
                          );
                          const ly = Math.max(
                            pillH + 1,
                            Math.min(97, tok.y + (endY - tok.y) * 0.68 - 2.8 * invScale)
                          );
                          return (
                            <g key={`${tok.instanceId}-${ring.id}`}>
                              <polygon
                                points={polyPoints}
                                fill={fillColor}
                                stroke={strokeColor}
                                strokeWidth={0.45 * invScale}
                              />
                              <line
                                x1={tok.x}
                                y1={tok.y}
                                x2={endX}
                                y2={endY}
                                stroke={strokeColor}
                                strokeWidth={0.55 * invScale}
                                strokeDasharray="1.4 0.9"
                                markerEnd={arrowMarker}
                              />
                              <rect
                                x={lx - pillW / 2}
                                y={ly - pillH * 0.78}
                                width={pillW}
                                height={pillH}
                                rx={0.8 * invScale}
                                fill="rgba(9, 13, 22, 0.9)"
                                stroke={strokeColor}
                                strokeWidth={0.25 * invScale}
                              />
                              <text
                                x={lx}
                                y={ly - pillH * 0.12}
                                textAnchor="middle"
                                fill="#F8FAFC"
                                fontSize={labelFont}
                                fontWeight="700"
                              >
                                {labelText}
                              </text>
                            </g>
                          );
                        }

                        if (ring.shape === 'dash') {
                          const lx = Math.max(pillW / 2 + 1, Math.min(99 - pillW / 2, endX));
                          const ly = Math.max(pillH + 1, Math.min(97, endY - 3.2 * invScale));
                          return (
                            <g key={`${tok.instanceId}-${ring.id}`}>
                              {/* Max dash radius reference ring (subtle) */}
                              <circle
                                cx={tok.x}
                                cy={tok.y}
                                r={rPct}
                                fill="none"
                                stroke={strokeColor}
                                strokeWidth={0.25 * invScale}
                                strokeDasharray="0.9 1.6"
                                opacity="0.45"
                              />
                              {/* Bold dashed dash vector */}
                              <line
                                x1={tok.x}
                                y1={tok.y}
                                x2={endX}
                                y2={endY}
                                stroke={strokeColor}
                                strokeWidth={0.85 * invScale}
                                strokeDasharray="2.0 1.0"
                                strokeLinecap="round"
                                markerEnd={arrowMarker}
                              />
                              {/* Landing destination circle */}
                              <circle
                                cx={endX}
                                cy={endY}
                                r={2.2}
                                fill={fillColor}
                                stroke={strokeColor}
                                strokeWidth={0.5 * invScale}
                                strokeDasharray="1.1 0.7"
                              />
                              <rect
                                x={lx - pillW / 2}
                                y={ly - pillH * 0.78}
                                width={pillW}
                                height={pillH}
                                rx={0.8 * invScale}
                                fill="rgba(9, 13, 22, 0.9)"
                                stroke={strokeColor}
                                strokeWidth={0.25 * invScale}
                              />
                              <text
                                x={lx}
                                y={ly - pillH * 0.12}
                                textAnchor="middle"
                                fill="#F8FAFC"
                                fontSize={labelFont}
                                fontWeight="700"
                              >
                                {labelText}
                              </text>
                            </g>
                          );
                        }

                        if (ring.shape === 'cone') {
                          const halfConeDeg = 27;
                          const a1 = ((ring.angleDeg - halfConeDeg) * Math.PI) / 180;
                          const a2 = ((ring.angleDeg + halfConeDeg) * Math.PI) / 180;
                          const x1 = tok.x + Math.cos(a1) * rPct;
                          const y1 = tok.y + Math.sin(a1) * rPct;
                          const x2 = tok.x + Math.cos(a2) * rPct;
                          const y2 = tok.y + Math.sin(a2) * rPct;
                          const d = `M ${tok.x.toFixed(2)} ${tok.y.toFixed(2)} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${rPct.toFixed(2)} ${rPct.toFixed(2)} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
                          const lx = Math.max(pillW / 2 + 1, Math.min(99 - pillW / 2, endX));
                          const ly = Math.max(pillH + 1, Math.min(97, endY - 2.4 * invScale));
                          return (
                            <g key={`${tok.instanceId}-${ring.id}`}>
                              <path
                                d={d}
                                fill={fillColor}
                                stroke={strokeColor}
                                strokeWidth={0.5 * invScale}
                              />
                              <line
                                x1={tok.x}
                                y1={tok.y}
                                x2={endX}
                                y2={endY}
                                stroke={strokeColor}
                                strokeWidth={0.35 * invScale}
                                strokeDasharray="1.2 1.0"
                                opacity="0.7"
                              />
                              <rect
                                x={lx - pillW / 2}
                                y={ly - pillH * 0.78}
                                width={pillW}
                                height={pillH}
                                rx={0.8 * invScale}
                                fill="rgba(9, 13, 22, 0.9)"
                                stroke={strokeColor}
                                strokeWidth={0.25 * invScale}
                              />
                              <text
                                x={lx}
                                y={ly - pillH * 0.12}
                                textAnchor="middle"
                                fill="#F8FAFC"
                                fontSize={labelFont}
                                fontWeight="700"
                              >
                                {labelText}
                              </text>
                            </g>
                          );
                        }

                        // Default: 'area' (AoE Circle)
                        const lx = Math.max(pillW / 2 + 1, Math.min(99 - pillW / 2, tok.x));
                        const ly = Math.max(pillH + 1, tok.y - rPct - 0.9 * invScale);
                        return (
                          <g key={`${tok.instanceId}-${ring.id}`}>
                            <circle
                              cx={tok.x}
                              cy={tok.y}
                              r={rPct}
                              fill={fillColor}
                              stroke={strokeColor}
                              strokeWidth={0.5 * invScale}
                              strokeDasharray="1.6 1.0"
                            />
                            <rect
                              x={lx - pillW / 2}
                              y={ly - pillH * 0.78}
                              width={pillW}
                              height={pillH}
                              rx={0.8 * invScale}
                              fill="rgba(9, 13, 22, 0.9)"
                              stroke={strokeColor}
                              strokeWidth={0.25 * invScale}
                            />
                            <text
                              x={lx}
                              y={ly - pillH * 0.12}
                              textAnchor="middle"
                              fill="#F8FAFC"
                              fontSize={labelFont}
                              fontWeight="700"
                            >
                              {labelText}
                            </text>
                          </g>
                        );
                      })
                    )}

                    {/* Freehand Strokes */}
                    {strokes.map((st) => (
                      <polyline
                        key={st.id}
                        points={st.points
                          .map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`)
                          .join(' ')}
                        fill="none"
                        stroke={st.color}
                        strokeWidth={st.width}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className={tool === 'eraser' ? 'pointer-events-auto cursor-pointer' : ''}
                        onClick={(e) => {
                          if (tool !== 'eraser') return;
                          e.stopPropagation();
                          setStrokes((prev) => prev.filter((item) => item.id !== st.id));
                        }}
                      />
                    ))}
                    {draftStroke && draftStroke.points.length > 1 && (
                      <polyline
                        points={draftStroke.points
                          .map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`)
                          .join(' ')}
                        fill="none"
                        stroke={draftStroke.color}
                        strokeWidth={draftStroke.width}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        opacity="0.85"
                      />
                    )}

                    {/* Directional Arrows */}
                    {arrows.map((ar) => (
                      <line
                        key={ar.id}
                        x1={ar.x1}
                        y1={ar.y1}
                        x2={ar.x2}
                        y2={ar.y2}
                        stroke={ar.color}
                        strokeWidth="0.85"
                        strokeLinecap="round"
                        markerEnd={`url(#arrowhead-${ar.color.slice(1)})`}
                        className={tool === 'eraser' ? 'pointer-events-auto cursor-pointer' : ''}
                        onClick={(e) => {
                          if (tool !== 'eraser') return;
                          e.stopPropagation();
                          setArrows((prev) => prev.filter((item) => item.id !== ar.id));
                        }}
                      />
                    ))}
                    {draftArrow && (
                      <line
                        x1={draftArrow.x1}
                        y1={draftArrow.y1}
                        x2={draftArrow.x2}
                        y2={draftArrow.y2}
                        stroke={draftArrow.color}
                        strokeWidth="0.85"
                        strokeDasharray="1.5 1.2"
                        strokeLinecap="round"
                        markerEnd={`url(#arrowhead-${draftArrow.color.slice(1)})`}
                        opacity="0.85"
                      />
                    )}
                  </svg>

                  {/* Interactive 360° Aim Handles for Directional Abilities (Line / Dash / Cone) */}
                  {tokens.map((tok) =>
                    tok.activeRanges
                      .filter((r) => r.shape !== 'area')
                      .map((ring) => {
                        const rPct = computeTrueMapRadiusPct(ring.value, ring.unit, rangeScale);
                        const rad = (ring.angleDeg * Math.PI) / 180;
                        const endX = Math.max(2, Math.min(98, tok.x + Math.cos(rad) * rPct));
                        const endY = Math.max(2, Math.min(98, tok.y + Math.sin(rad) * rPct));
                        const isAlly = tok.team === 'ally';
                        return (
                          <button
                            key={`aim-${tok.instanceId}-${ring.id}`}
                            type="button"
                            title={`Arraste para girar a direção de ${ring.label} (360°)`}
                            aria-label={`Girar direção da habilidade ${ring.label} de ${tok.name}`}
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              setSelectedTokenId(tok.instanceId);
                              setDraggingId({
                                kind: 'aim',
                                tokenId: tok.instanceId,
                                ringId: ring.id,
                              });
                            }}
                            style={{
                              left: `${endX}%`,
                              top: `${endY}%`,
                              transform: `translate(-50%, -50%) scale(${1 / Math.sqrt(zoom)})`,
                            }}
                            className={`absolute z-40 h-4 w-4 rounded-full border-2 border-white shadow-md flex items-center justify-center cursor-grab active:cursor-grabbing ${
                              isAlly ? 'bg-sky-500' : 'bg-rose-500'
                            }`}
                          >
                            <span className="h-1.5 w-1.5 rounded-full bg-white" />
                          </button>
                        );
                      })
                  )}

                  {/* Text Callout Notes Layer */}
                  {notes.map((note) => (
                    <div
                      key={note.id}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        if (tool === 'eraser') {
                          setNotes((prev) => prev.filter((n) => n.id !== note.id));
                          return;
                        }
                        if (tool === 'select') {
                          setDraggingId({ kind: 'note', id: note.id });
                        }
                      }}
                      style={{
                        left: `${note.x}%`,
                        top: `${note.y}%`,
                        transform: `translate(-50%, -50%) scale(${1 / Math.sqrt(zoom)})`,
                      }}
                      className={`absolute z-20 px-2 py-0.5 rounded bg-slate-950/90 border text-[11px] font-semibold text-white whitespace-nowrap shadow-md flex items-center gap-1.5 ${
                        tool === 'eraser'
                          ? 'cursor-pointer border-rose-500 hover:bg-rose-950'
                          : 'cursor-grab active:cursor-grabbing border-slate-700'
                      }`}
                    >
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: note.color }}
                      />
                      <span>{note.text}</span>
                    </div>
                  ))}

                  {/* Proportionally Scaled Draggable Hero & Enemy Portrait Tokens */}
                  {tokens.map((tok) => {
                    const isSelected = tok.instanceId === selectedTokenId;
                    const isAlly = tok.team === 'ally';
                    const hasRanges = tok.activeRanges.length > 0;
                    return (
                      <button
                        key={tok.instanceId}
                        type="button"
                        title={`${tok.name} (${isAlly ? 'Aliado' : 'Inimigo'}${tok.laneLabel ? ` · ${tok.laneLabel}` : ''}) — clique para habilidades e alcance`}
                        aria-label={`${tok.name} (${isAlly ? 'Aliado' : 'Inimigo'})`}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          if (tool === 'eraser') {
                            removeToken(tok.instanceId);
                            return;
                          }
                          setSelectedTokenId(tok.instanceId);
                          setInspectedAbility(null);
                          if (tool === 'select') {
                            setDraggingId({ kind: 'token', id: tok.instanceId });
                          }
                        }}
                        style={{
                          left: `${tok.x}%`,
                          top: `${tok.y}%`,
                          width: '3.4%',
                          height: '3.4%',
                          transform: `translate(-50%, -50%) scale(${1 / Math.sqrt(zoom)})`,
                        }}
                        className={`group absolute z-30 rounded-full p-[1.5px] transition-shadow focus:outline-none ${
                          isSelected
                            ? 'ring-2 ring-white shadow-lg shadow-black/80 z-35'
                            : 'hover:ring-1 hover:ring-white/80'
                        } ${
                          tool === 'eraser'
                            ? 'cursor-pointer ring-2 ring-rose-500'
                            : tool === 'select'
                              ? 'cursor-grab active:cursor-grabbing'
                              : tool === 'pan'
                                ? 'pointer-events-none'
                                : 'pointer-events-none'
                        } ${isAlly ? 'bg-sky-400' : 'bg-rose-500'}`}
                      >
                        <div className="relative h-full w-full rounded-full overflow-hidden bg-slate-950 flex items-center justify-center">
                          {tok.portraitUrl ? (
                            <img
                              src={tok.portraitUrl}
                              alt={tok.name}
                              draggable={false}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover object-top"
                            />
                          ) : (
                            <span className="text-[8px] font-bold text-white">
                              {tok.name.slice(0, 2).toUpperCase()}
                            </span>
                          )}
                        </div>
                        {/* Compact team dot */}
                        <span
                          className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full text-[7px] font-bold flex items-center justify-center border border-slate-950 text-white ${
                            isAlly ? 'bg-sky-500' : 'bg-rose-600'
                          }`}
                        >
                          {isAlly ? 'A' : 'I'}
                        </span>
                        {hasRanges && (
                          <span
                            className={`absolute -top-0.5 -left-0.5 h-3 w-3 rounded-full text-[7px] font-bold flex items-center justify-center border border-slate-950 text-white ${
                              isAlly ? 'bg-sky-500' : 'bg-rose-500'
                            }`}
                          >
                            {tok.activeRanges.length}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Compact Floating Zoom Scale Indicator (top-left of viewport when zoomed) */}
                {zoom > 1.01 && (
                  <div className="absolute top-2.5 left-2.5 z-30 inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-slate-950/88 backdrop-blur-sm px-2.5 py-1 text-[11px] font-mono-tabular text-slate-200 shadow-lg">
                    <span>Zoom {Math.round(zoom * 100)}%</span>
                    <button
                      type="button"
                      onClick={() => {
                        setZoom(1);
                        setPan({ x: 0, y: 0 });
                      }}
                      className="text-[10px] font-sans font-semibold text-amber-300 hover:text-amber-200 underline underline-offset-2"
                    >
                      100%
                    </button>
                  </div>
                )}

                {/* Element-Anchored Tooltip for Hovered Official Structure / Objective (tracks Zoom & Pan) */}
                {hoveredStructure && showBgStructures && (() => {
                  const pos = computeZoomedTooltipPosition(
                    hoveredStructure.x,
                    hoveredStructure.y,
                    zoom,
                    pan.x,
                    pan.y
                  );
                  if (!pos.visible) return null;
                  const isAbove = pos.placement === 'above';
                  return (
                    <div
                      role="status"
                      data-testid="tactical-map-tooltip"
                      style={{
                        left: `${pos.leftPct}%`,
                        top: `${pos.topPct}%`,
                        transform: isAbove
                          ? 'translate(-50%, calc(-100% - 14px))'
                          : 'translate(-50%, 16px)',
                      }}
                      className="pointer-events-none absolute z-40 w-max max-w-[260px] px-3 py-2 rounded-lg border border-amber-400/35 bg-slate-950/95 backdrop-blur-md text-[11px] text-white shadow-2xl text-left space-y-1 transition-[left,top] duration-75"
                    >
                      <span
                        aria-hidden="true"
                        className={`absolute left-1/2 -translate-x-1/2 h-2 w-2 rotate-45 bg-slate-950 border-amber-400/35 ${
                          isAbove
                            ? '-bottom-1 border-r border-b'
                            : '-top-1 border-l border-t'
                        }`}
                      />
                      <p className="font-semibold leading-snug text-white">
                        {hoveredStructure.label}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-300 font-mono-tabular">
                        {hoveredStructure.attackRange && hoveredStructure.attackRangeUnit && (
                          <span className="text-amber-300 font-semibold">
                            Alcance:{' '}
                            {hoveredStructure.attackRangeUnit === 'units'
                              ? `${hoveredStructure.attackRange} un.`
                              : `${hoveredStructure.attackRange}m`}
                          </span>
                        )}
                        {hoveredStructure.spawnLabel && <span>{hoveredStructure.spawnLabel}</span>}
                        {hoveredStructure.respawnLabel && (
                          <span>· {hoveredStructure.respawnLabel}</span>
                        )}
                      </div>
                      {hoveredStructure.detailNote && (
                        <p className="text-[10px] text-slate-300/90 leading-snug">
                          {hoveredStructure.detailNote}
                        </p>
                      )}
                    </div>
                  );
                })()}

                {/* Element-Anchored Tooltip for Hovered Jungle Camp / Casino / Bridge Buff / Breakable Crate */}
                {hoveredCamp && showJungleSpawns && !hoveredStructure && (() => {
                  const pos = computeZoomedTooltipPosition(
                    hoveredCamp.x,
                    hoveredCamp.y,
                    zoom,
                    pan.x,
                    pan.y
                  );
                  if (!pos.visible) return null;
                  const isAbove = pos.placement === 'above';
                  return (
                    <div
                      role="status"
                      data-testid="tactical-map-tooltip"
                      style={{
                        left: `${pos.leftPct}%`,
                        top: `${pos.topPct}%`,
                        transform: isAbove
                          ? 'translate(-50%, calc(-100% - 14px))'
                          : 'translate(-50%, 16px)',
                      }}
                      className="pointer-events-none absolute z-40 w-max max-w-[260px] px-3 py-2 rounded-lg border border-white/20 bg-slate-950/95 backdrop-blur-md text-[11px] text-white shadow-2xl text-left space-y-1 transition-[left,top] duration-75"
                    >
                      <span
                        aria-hidden="true"
                        className={`absolute left-1/2 -translate-x-1/2 h-2 w-2 rotate-45 bg-slate-950 border-white/20 ${
                          isAbove
                            ? '-bottom-1 border-r border-b'
                            : '-top-1 border-l border-t'
                        }`}
                      />
                      <p className="font-semibold leading-snug flex items-center gap-1.5">
                        <span
                          className="h-2 w-2 rounded-full shrink-0"
                          style={{ backgroundColor: hoveredCamp.colorHex || '#F59E0B' }}
                        />
                        <span>{hoveredCamp.name}</span>
                      </p>
                      {(hoveredCamp.spawnLabel || hoveredCamp.respawnLabel) && (
                        <p className="text-[10px] font-mono-tabular text-amber-300">
                          {hoveredCamp.spawnLabel ? `1º Spawn: ${hoveredCamp.spawnLabel}` : ''}
                          {hoveredCamp.spawnLabel && hoveredCamp.respawnLabel ? ' · ' : ''}
                          {hoveredCamp.respawnLabel ? `Respawn: ${hoveredCamp.respawnLabel}` : ''}
                        </p>
                      )}
                      {hoveredCamp.detailNote && (
                        <p className="text-[10px] text-slate-300 leading-snug">
                          {hoveredCamp.detailNote}
                        </p>
                      )}
                    </div>
                  );
                })()}
              </div>

              {/* Clean Footer Bar Under Map Canvas */}
              <div className="w-full max-w-[600px] space-y-2 text-[11px] text-slate-400">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full bg-sky-400" />
                      Aliado ({tokens.filter((t) => t.team === 'ally').length})
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
                      Inimigo ({tokens.filter((t) => t.team === 'enemy').length})
                    </span>
                    {apiObjectives.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowBgStructures((v) => !v)}
                        className={`px-2 py-0.5 rounded border transition-colors ${
                          showBgStructures
                            ? 'border-[var(--game-accent)] text-white bg-white/10'
                            : 'border-slate-700 text-slate-400 hover:text-white'
                        }`}
                      >
                        Estruturas {showBgStructures ? 'ON' : 'OFF'}
                      </button>
                    )}
                    {apiNeutralCamps.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowJungleSpawns((v) => !v)}
                        className={`px-2 py-0.5 rounded border transition-colors ${
                          showJungleSpawns
                            ? 'border-[var(--game-accent)] text-white bg-white/10'
                            : 'border-slate-700 text-slate-400 hover:text-white'
                        }`}
                      >
                        {game.id === 'lol' ? 'Selva' : 'Spawns & Cassinos'}{' '}
                        {showJungleSpawns ? 'ON' : 'OFF'}
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] text-slate-400 font-mono-tabular">
                      ({game.id === 'lol' ? '14.870 un.' : '546,2m'})
                    </span>
                    <button
                      type="button"
                      onClick={() => setRangeScale((s) => (s === 1 ? 1.5 : 1))}
                      className="px-2 py-0.5 rounded border border-slate-700 text-slate-200 hover:border-[var(--game-accent)] font-mono-tabular"
                    >
                      {rangeScale === 1 ? 'Escala Real 1x' : 'Ampliado 1.5x'}
                    </button>
                    <button
                      type="button"
                      onClick={handleResetTokens}
                      className="px-2 py-0.5 rounded border border-slate-700 text-slate-300 hover:text-white"
                    >
                      Resetar ({game.id === 'lol' ? '5v5' : '6v6'})
                    </button>
                  </div>
                </div>

                {/* Color-coded Legend for Structures, Jungle Camps & Spawns */}
                {(showBgStructures || showJungleSpawns) && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1.5 border-t border-slate-800/80 text-[10px] text-slate-400">
                    {game.id === 'lol' ? (
                      <>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-xs bg-sky-400" />
                          Torres Azul (775u hover)
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-xs bg-rose-500" />
                          Torres Vermelho
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-full bg-[#3B82F6]" />
                          Blue (0:55)
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-full bg-[#EF4444]" />
                          Red (0:55)
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-full bg-[#FACC15]" />
                          Galinhas (0:55)
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-full bg-[#818CF8]" />
                          Lobos (0:55)
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-full bg-[#10B981]" />
                          Grompe (1:07)
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-full bg-[#F97316]" />
                          Krugues (1:07)
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rotate-45 bg-[#22D3EE]" />
                          Aronguejo (2:55)
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rotate-45 bg-purple-500" />
                          Larvas 8:00 · Arauto 15:00 · Barão 20:00
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rotate-45 bg-amber-500" />
                          Dragão (5:00)
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-xs bg-amber-400" />
                          Mão Âmbar (Guardian 34m · Walker 35m · Santuários · Patrono F1/F2 30m)
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-xs bg-sky-400" />
                          Olho Safira
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-full bg-[#2DD4BF]" />
                          Urna (10:00)
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rotate-45 bg-[#22D3EE]" />
                          Buffs Ponte (5:00)
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-xs bg-[#FACC15]" />
                          Loja Secreta
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-full border border-[#818CF8]" />
                          Teleporte
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rotate-45 bg-[#E879F9]" />
                          Cassinos (8:00)
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-xs bg-[#D97706]" />
                          Caixas (2:00)
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-full bg-[#10B981]" />
                          T1
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-full bg-[#FB923C]" />
                          T2
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-full bg-[#EF4444]" />
                          T3
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rotate-45 bg-purple-500" />
                          Mid-Boss (10:00)
                        </span>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* RIGHT: Selected Hero/Enemy Ability Range Inspector + Hero Spawner */}
          <div className="xl:col-span-5 space-y-4">
            {/* CARD 1: Selected Hero / Enemy Abilities & Range Controls */}
            <section className="surface-card rounded-xl border p-4 space-y-3.5">
              {selectedToken ? (
                <>
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <HeroPortrait
                        gameId={game.id}
                        assetKey={selectedToken.assetKey}
                        name={selectedToken.name}
                        portraitUrl={selectedToken.portraitUrl}
                        ddragonVersion={ddragonVersion}
                        size="md"
                        hue={selectedToken.avatarHue}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white truncate">
                            {selectedToken.name}
                          </h3>
                          <span
                            className={`text-[11px] font-semibold px-1.5 py-0.5 rounded ${
                              selectedToken.team === 'ally'
                                ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
                                : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {selectedToken.team === 'ally' ? 'Aliado' : 'Inimigo'}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Clique em uma habilidade abaixo para mostrar o alcance no mapa
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleTokenTeam(selectedToken.instanceId)}
                        title="Trocar entre Aliado e Inimigo"
                        className="p-1.5 rounded-lg border border-[var(--theme-border)] text-slate-500 hover:text-slate-900 dark:hover:text-white"
                      >
                        {selectedToken.team === 'ally' ? (
                          <Swords className="h-3.5 w-3.5" />
                        ) : (
                          <Shield className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => removeToken(selectedToken.instanceId)}
                        title="Remover do mapa"
                        className="p-1.5 rounded-lg border border-[var(--theme-border)] text-slate-500 hover:text-rose-500 hover:border-rose-500/50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {loadingHeroKey && !selectedHeroDetail ? (
                    <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Carregando habilidades oficiais da API...</span>
                    </div>
                  ) : selectedHeroDetail ? (
                    <div className="space-y-3">
                      {/* Basic Attack / Primary Weapon Range Buttons */}
                      {basicAttackRanges.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                              {game.id === 'lol' ? 'Ataque Básico' : 'Alcance da Arma Principal'}
                            </span>
                            {selectedToken.activeRanges.length > 0 && (
                              <button
                                type="button"
                                onClick={() => clearTokenRanges(selectedToken.instanceId)}
                                className="text-[11px] font-medium text-slate-500 hover:text-rose-500"
                              >
                                Ocultar alcances
                              </button>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {basicAttackRanges.map((ring) => {
                              const active = selectedToken.activeRanges.some(
                                (r) => r.id === ring.id
                              );
                              return (
                                <button
                                  key={ring.id}
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() => toggleTokenRange(selectedToken.instanceId, ring)}
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                                    active
                                      ? selectedToken.team === 'ally'
                                        ? 'border-sky-400 bg-sky-500/15 text-sky-700 dark:text-sky-300 font-semibold'
                                        : 'border-rose-500 bg-rose-500/15 text-rose-700 dark:text-rose-300 font-semibold'
                                      : 'surface-alt text-slate-700 dark:text-slate-200 hover:border-[var(--game-accent)]'
                                  }`}
                                >
                                  <Crosshair className="h-3.5 w-3.5" />
                                  <span>{ring.label}</span>
                                  <span className="font-mono-tabular font-bold">
                                    {ring.displayText}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Official Abilities List (Q/W/E/R or 1/2/3/4) with Shape Detection */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            Habilidades Oficiais ({selectedHeroDetail.abilities.length})
                          </span>
                          <span className="text-[10px] text-slate-500 dark:text-slate-400">
                            Linha · Investida · Cone · Área
                          </span>
                        </div>
                        <div className="grid grid-cols-1 gap-2">
                          {selectedHeroDetail.abilities
                            .filter((ab) => ab.key !== 'Passiva')
                            .map((ab) => {
                              const rangeInfo = getAbilityRangeInfo(game.id, ab);
                              const officialShape = resolveOfficialAbilityShape(
                                selectedToken.name,
                                ab.key,
                                ab.name,
                                ab.summary
                              );
                              const ringId = `ab-${ab.key}`;
                              const activeRing = selectedToken.activeRanges.find(
                                (r) => r.id === ringId
                              );
                              const active = Boolean(activeRing);
                              const effectiveShape = activeRing?.shape ?? officialShape;
                              const isPreviewingAlt = active && effectiveShape !== officialShape;
                              const shapeMeta = getAbilityShapeMeta(effectiveShape);
                              const officialMeta = getAbilityShapeMeta(officialShape);
                              const defaultAngle = selectedToken.team === 'ally' ? -45 : 135;

                              const isExpanded =
                                active || inspectedAbility?.key === ab.key;
                              const damageOrKeyStats = (ab.stats || []).slice(0, 5);
                              const scalingNotes = ab.scalingNotes || [];
                              const upgradeTiers = ab.upgradeTiers || [];

                              return (
                                <div
                                  key={`${ab.key}-${ab.name}`}
                                  data-testid={`tactical-ability-card-${ab.key}`}
                                  className={`rounded-lg border transition-colors overflow-hidden ${
                                    active
                                      ? selectedToken.team === 'ally'
                                        ? 'border-sky-400 bg-sky-500/10'
                                        : 'border-rose-500 bg-rose-500/10'
                                      : isExpanded
                                        ? 'border-[var(--game-accent)]/70 surface-alt'
                                        : 'surface-alt hover:border-[var(--game-accent)]'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() => {
                                      setInspectedAbility((prev) =>
                                        prev?.key === ab.key && !rangeInfo ? null : ab
                                      );
                                      if (rangeInfo) {
                                        toggleTokenRange(selectedToken.instanceId, {
                                          id: ringId,
                                          label: `${ab.key}`,
                                          value: rangeInfo.value,
                                          unit: rangeInfo.unit,
                                          displayText: rangeInfo.displayText,
                                          shape: officialShape,
                                          officialShape,
                                          angleDeg: defaultAngle,
                                        });
                                      }
                                    }}
                                    className="w-full p-2.5 text-left flex items-start gap-2.5"
                                  >
                                    <div className="relative h-9 w-9 rounded-md overflow-hidden border border-[var(--theme-border)] bg-slate-950 shrink-0 flex items-center justify-center mt-0.5">
                                      {ab.iconUrl ? (
                                        <img
                                          src={ab.iconUrl}
                                          alt={ab.name}
                                          referrerPolicy="no-referrer"
                                          className="h-full w-full object-cover"
                                        />
                                      ) : (
                                        <span className="text-xs font-bold text-white">
                                          {ab.key}
                                        </span>
                                      )}
                                      <span className="absolute bottom-0 right-0 px-1 bg-slate-950/90 text-[9px] font-bold text-amber-300">
                                        {ab.key}
                                      </span>
                                    </div>

                                    <div className="min-w-0 flex-1 space-y-1">
                                      <div className="flex items-start justify-between gap-2">
                                        <p className="text-xs font-semibold text-slate-900 dark:text-white leading-snug break-words">
                                          {ab.name}
                                        </p>
                                        <div className="shrink-0 text-right">
                                          {rangeInfo ? (
                                            <span
                                              className={`inline-flex items-center gap-1 text-[11px] font-mono-tabular font-bold ${
                                                active
                                                  ? selectedToken.team === 'ally'
                                                    ? 'text-sky-600 dark:text-sky-300'
                                                    : 'text-rose-600 dark:text-rose-300'
                                                  : 'text-slate-700 dark:text-slate-200'
                                              }`}
                                            >
                                              <Crosshair className="h-3 w-3" />
                                              {rangeInfo.displayText}
                                            </span>
                                          ) : (
                                            <span className="text-[10px] text-slate-500 dark:text-slate-400">
                                              Pessoal
                                            </span>
                                          )}
                                        </div>
                                      </div>

                                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                                        <span
                                          className={`font-semibold ${
                                            effectiveShape === 'dash'
                                              ? 'text-amber-600 dark:text-amber-400'
                                              : effectiveShape === 'line'
                                                ? 'text-sky-600 dark:text-sky-400'
                                                : effectiveShape === 'cone'
                                                  ? 'text-violet-600 dark:text-violet-400'
                                                  : 'text-emerald-600 dark:text-emerald-400'
                                          }`}
                                        >
                                          {shapeMeta.label}
                                        </span>
                                        {isPreviewingAlt && (
                                          <span>(Oficial: {officialMeta.shortLabel})</span>
                                        )}
                                        {ab.cooldown && (
                                          <span className="font-mono-tabular">· CD {ab.cooldown}</span>
                                        )}
                                        {ab.cost && ab.cost !== '0' && (
                                          <span className="font-mono-tabular">· Custo {ab.cost}</span>
                                        )}
                                      </div>

                                      {/* Inline Description ALWAYS inside each ability card */}
                                      {ab.summary && (
                                        <p
                                          className={`text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed ${
                                            isExpanded ? '' : 'line-clamp-2'
                                          }`}
                                        >
                                          {ab.summary}
                                        </p>
                                      )}

                                      {/* Inline Damage, Scaling & Key Official Stats */}
                                      {(damageOrKeyStats.length > 0 || scalingNotes.length > 0) && (
                                        <div className="pt-1 space-y-1">
                                          {damageOrKeyStats.length > 0 && (
                                            <div className="grid grid-cols-1 gap-0.5 rounded-md bg-slate-950/5 dark:bg-black/25 px-2 py-1.5 border border-[var(--theme-border)]/60">
                                              {(isExpanded
                                                ? damageOrKeyStats
                                                : damageOrKeyStats.slice(0, 2)
                                              ).map((st, sIdx) => (
                                                <div
                                                  key={`${st.label}-${sIdx}`}
                                                  className="flex items-baseline justify-between gap-2 text-[10px]"
                                                >
                                                  <span className="text-slate-500 dark:text-slate-400 truncate">
                                                    {st.label}
                                                  </span>
                                                  <span className="font-mono-tabular font-semibold text-slate-900 dark:text-slate-100 text-right shrink-0">
                                                    {st.value}
                                                    {st.scaling && (
                                                      <span className="ml-1 text-amber-600 dark:text-amber-400">
                                                        ({st.scaling})
                                                      </span>
                                                    )}
                                                  </span>
                                                </div>
                                              ))}
                                            </div>
                                          )}

                                          {scalingNotes.length > 0 && (
                                            <div className="text-[10px] text-amber-700 dark:text-amber-300/95 leading-snug">
                                              <span className="font-semibold">Escala: </span>
                                              {scalingNotes.slice(0, isExpanded ? 3 : 1).join(' · ')}
                                            </div>
                                          )}
                                        </div>
                                      )}

                                      {/* Deadlock T1/T2/T3 Upgrades inline when expanded */}
                                      {isExpanded && upgradeTiers.length > 0 && (
                                        <div className="pt-1.5 space-y-1 border-t border-[var(--theme-border)]/60">
                                          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                            Aprimoramentos (T1 / T2 / T3)
                                          </p>
                                          {upgradeTiers.map((up) => (
                                            <div
                                              key={up.tier}
                                              className="flex items-start gap-1.5 text-[10px] leading-snug"
                                            >
                                              <span className="font-mono-tabular font-bold text-[var(--game-accent)] shrink-0">
                                                T{up.tier}:
                                              </span>
                                              <span className="text-slate-600 dark:text-slate-300">
                                                {up.summary || up.changes.join(' · ')}
                                              </span>
                                            </div>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  </button>

                                  {/* Inline Official + Optional Alternative Shape Previewer when Active on Map */}
                                  {active && activeRing && (
                                    <div className="px-2.5 pb-2.5 pt-1.5 border-t border-[var(--theme-border)]/70 flex flex-wrap items-center justify-between gap-1.5">
                                      <div className="flex flex-wrap items-center gap-1">
                                        {ABILITY_SHAPES.map((sh) => {
                                          const m = getAbilityShapeMeta(sh);
                                          const isCurrent = activeRing.shape === sh;
                                          const isOfficial = sh === officialShape;
                                          return (
                                            <button
                                              key={sh}
                                              type="button"
                                              title={
                                                isOfficial
                                                  ? `${m.label} (Forma oficial da habilidade)`
                                                  : `Testar prévia em ${m.label}`
                                              }
                                              onClick={() =>
                                                updateTokenRangeShape(
                                                  selectedToken.instanceId,
                                                  ringId,
                                                  sh
                                                )
                                              }
                                              className={`px-2 py-0.5 rounded text-[10px] font-semibold border transition-colors ${
                                                isCurrent
                                                  ? 'bg-[var(--game-accent)] text-[var(--game-accent-fg)] border-transparent'
                                                  : isOfficial
                                                    ? 'border-[var(--game-accent)]/60 text-slate-900 dark:text-white'
                                                    : 'border-[var(--theme-border)] text-slate-600 dark:text-slate-300 hover:border-slate-400'
                                              }`}
                                            >
                                              {m.shortLabel}
                                              {isOfficial ? ' · Oficial' : ''}
                                            </button>
                                          );
                                        })}
                                        {isPreviewingAlt && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              updateTokenRangeShape(
                                                selectedToken.instanceId,
                                                ringId,
                                                officialShape
                                              )
                                            }
                                            className="px-2 py-0.5 rounded text-[10px] font-semibold text-amber-600 dark:text-amber-400 hover:underline"
                                          >
                                            Voltar p/ Oficial
                                          </button>
                                        )}
                                      </div>
                                      {activeRing.shape !== 'area' && (
                                        <span className="text-[10px] text-slate-500 dark:text-slate-400">
                                          Arraste a alça no mapa (360°)
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Não foi possível carregar as habilidades detalhadas deste herói agora.
                    </p>
                  )}
                </>
              ) : (
                <div className="py-6 text-center space-y-1.5">
                  <Crosshair
                    className="h-6 w-6 mx-auto opacity-70"
                    style={{ color: 'var(--game-accent)' }}
                  />
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    Clique em qualquer herói ou inimigo no mapa
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Ao selecionar uma peça, você pode ativar o alcance real das habilidades e do
                    ataque básico diretamente sobre o mapa.
                  </p>
                </div>
              )}
            </section>

            {/* CARD 2: Add Ally / Enemy Hero to Map */}
            <section className="surface-card rounded-xl border p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Plus className="h-4 w-4" style={{ color: 'var(--game-accent)' }} />
                  Posicionar no Mapa
                </h3>

                <div className="inline-flex rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface-alt)] p-0.5 text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => setSpawnTeam('ally')}
                    className={`px-2.5 py-1 rounded-md transition-colors ${
                      spawnTeam === 'ally'
                        ? 'bg-sky-500 text-white'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    Aliado
                  </button>
                  <button
                    type="button"
                    onClick={() => setSpawnTeam('enemy')}
                    className={`px-2.5 py-1 rounded-md transition-colors ${
                      spawnTeam === 'enemy'
                        ? 'bg-rose-500 text-white'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    Inimigo
                  </button>
                </div>
              </div>

              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={heroSearch}
                  onChange={(e) => setHeroSearch(e.target.value)}
                  placeholder={`Buscar entre ${allHeroes.length} ${game.id === 'lol' ? 'campeões' : 'heróis'}...`}
                  className="surface-alt w-full pl-8 pr-3 py-1.5 rounded-lg border text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[var(--game-accent)]"
                />
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5 max-h-56 overflow-y-auto pr-1">
                {filteredHeroPicker.map((hero) => (
                  <button
                    key={hero.id}
                    type="button"
                    onClick={() => handleSpawnHero(hero)}
                    className={`surface-alt p-1.5 rounded-lg border flex flex-col items-center gap-1 transition-colors text-center ${
                      spawnTeam === 'ally'
                        ? 'hover:border-sky-400'
                        : 'hover:border-rose-500'
                    }`}
                  >
                    <HeroPortrait
                      gameId={game.id}
                      assetKey={hero.assetKey}
                      name={hero.name}
                      portraitUrl={hero.portraitUrl}
                      ddragonVersion={ddragonVersion}
                      size="sm"
                      hue={hero.avatarHue}
                    />
                    <span className="text-[11px] font-medium text-slate-800 dark:text-slate-200 leading-tight line-clamp-2 w-full">
                      {hero.name}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          </div>
        </div>
      ) : (
        /* ===================================================================== */
        /* MODE 2: CLEAN STRATEGIC MAP, OFFICIAL API LAYERS & OBJECTIVE TIMERS   */
        /* ===================================================================== */
        <div className="space-y-5">
          {/* Live Objective Companion Timers */}
          <section className="surface-card rounded-xl border p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Timer className="h-4 w-4" style={{ color: 'var(--game-accent)' }} />
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Temporizadores de Objetivos ao Vivo
                </h3>
              </div>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Inicie o cronômetro assim que o objetivo cair na partida
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {tacticalMap.timerPresets.map((preset) => {
                const state = timers[preset.id] ?? {
                  remaining: preset.durationSeconds,
                  running: false,
                };
                const urgent = state.remaining <= 30 && state.remaining > 0;
                const ready = state.remaining === 0;
                return (
                  <div
                    key={preset.id}
                    className="surface-alt rounded-lg border p-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {preset.label}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {preset.note}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`font-mono-tabular text-sm font-bold ${
                          ready
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : urgent
                              ? 'text-amber-500'
                              : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {ready ? 'PRONTO' : formatDuration(state.remaining)}
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleTimer(preset.id)}
                        aria-label={
                          state.running ? `Pausar ${preset.label}` : `Iniciar ${preset.label}`
                        }
                        className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--theme-border)] bg-[var(--theme-surface)] text-slate-700 dark:text-slate-200 hover:border-[var(--game-accent)]"
                      >
                        {state.running ? (
                          <Pause className="h-3.5 w-3.5" />
                        ) : (
                          <Play className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => resetTimer(preset.id, preset.durationSeconds)}
                        aria-label={`Resetar ${preset.label}`}
                        className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--theme-border)] bg-[var(--theme-surface)] text-slate-500 hover:text-slate-900 dark:hover:text-white"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Strategic Filters + Timeline */}
          <div className="surface-card rounded-xl border p-4 space-y-3.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {apiObjectives.length > 0 && (
                <button
                  type="button"
                  aria-pressed={showApiObjectives}
                  onClick={() => setShowApiObjectives((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                    showApiObjectives
                      ? 'border-[var(--game-accent)] bg-[var(--game-accent-soft)] text-slate-900 dark:text-white'
                      : 'border-[var(--theme-border)] text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Layers className="h-3.5 w-3.5" />
                  <span>Estruturas ({apiObjectives.length})</span>
                </button>
              )}
              {apiNeutralCamps.length > 0 && (
                <button
                  type="button"
                  aria-pressed={showNeutralCamps}
                  onClick={() => setShowNeutralCamps((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                    showNeutralCamps
                      ? 'border-[var(--game-accent)] bg-[var(--game-accent-soft)] text-slate-900 dark:text-white'
                      : 'border-[var(--theme-border)] text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Flame className="h-3.5 w-3.5" />
                  <span>Acampamentos ({apiNeutralCamps.length})</span>
                </button>
              )}
              {apiZiplines.length > 0 && (
                <button
                  type="button"
                  aria-pressed={showZiplines}
                  onClick={() => setShowZiplines((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                    showZiplines
                      ? 'border-[var(--game-accent)] bg-[var(--game-accent-soft)] text-slate-900 dark:text-white'
                      : 'border-[var(--theme-border)] text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Route className="h-3.5 w-3.5" />
                  <span>Zip-lines ({apiZiplines.length})</span>
                </button>
              )}
              {(
                [
                  { key: 'objectives', Icon: MapPin },
                  { key: 'heatmap', Icon: Flame },
                  { key: 'vision', Icon: Eye },
                  { key: 'routes', Icon: Route },
                ] as const
              ).map(({ key, Icon }) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={activeLayers[key]}
                  onClick={() => toggleLayer(key)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                    activeLayers[key]
                      ? 'border-[var(--game-accent)] bg-[var(--game-accent-soft)] text-slate-900 dark:text-white'
                      : 'border-[var(--theme-border)] text-slate-500 dark:text-slate-400 hover:border-slate-400'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tacticalMap.layerLabels[key]}</span>
                </button>
              ))}
            </div>

            {liveMapData?.alternateImages && liveMapData.alternateImages.length > 1 && (
              <div className="pt-3 border-t border-[var(--theme-border)] flex flex-wrap items-center gap-2 text-xs">
                <span className="font-medium text-slate-500 dark:text-slate-400">
                  Camada oficial do mapa:
                </span>
                {liveMapData.alternateImages.map((img, idx) => {
                  const active =
                    (selectedMapLayerId === 'primary' && idx === 0) ||
                    selectedMapLayerId === img.id;
                  return (
                    <button
                      key={img.id}
                      type="button"
                      onClick={() => setSelectedMapLayerId(idx === 0 ? 'primary' : img.id)}
                      className={`px-3 py-1 rounded-lg border font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[var(--game-accent)] text-[var(--game-accent-fg)] border-transparent font-semibold'
                          : 'surface-alt text-slate-600 dark:text-slate-300 hover:border-slate-400'
                      }`}
                    >
                      {img.label}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="pt-3 border-t border-[var(--theme-border)] flex flex-col sm:flex-row sm:items-center gap-3">
              <label
                htmlFor="tactical-minute-slider"
                className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 shrink-0"
              >
                <Clock className="h-4 w-4 text-slate-400" />
                <span>Minuto:</span>
                <span className="font-mono-tabular font-bold text-slate-900 dark:text-white">
                  {minute}:00
                </span>
              </label>
              <input
                id="tactical-minute-slider"
                type="range"
                min={0}
                max={tacticalMap.maxMinutes}
                value={minute}
                onChange={(e) => setMinute(Number(e.target.value))}
                className="flex-1 accent-[var(--game-accent)] cursor-pointer"
              />
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleLoadSampleReplay}
                  className="surface-alt px-2.5 py-1 rounded-lg border text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[var(--game-accent)]"
                >
                  Replay Exemplo
                </button>
                <label className="surface-alt inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[var(--game-accent)] cursor-pointer">
                  <Upload className="h-3.5 w-3.5" />
                  <span>JSON</span>
                  <input
                    type="file"
                    accept="application/json"
                    className="sr-only"
                    onChange={(e) => handleImportReplayFile(e.target.files?.[0] ?? null)}
                  />
                </label>
              </div>
            </div>
            {importNotice && (
              <p className="text-xs text-emerald-600 dark:text-emerald-400">{importNotice}</p>
            )}
          </div>

          {/* Official Map + Strategic Inspector */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
            <div className="xl:col-span-7 rounded-xl bg-[#090D16] border border-[var(--theme-border)] p-4 flex items-center justify-center">
              <div
                className={`relative w-full max-w-[560px] aspect-square rounded-lg overflow-hidden border border-slate-800 ${
                  game.id === 'deadlock' ? 'bg-[#171411]' : 'bg-[#080C14]'
                }`}
              >
                {game.id === 'deadlock' &&
                  selectedMapLayerId !== 'primary' &&
                  liveMapData?.primaryImageUrl &&
                  !mapImgFailed && (
                    <img
                      src={liveMapData.primaryImageUrl}
                      alt=""
                      aria-hidden="true"
                      referrerPolicy="no-referrer"
                      style={{
                        filter:
                          'brightness(0) saturate(100%) invert(32%) sepia(14%) saturate(420%) hue-rotate(356deg) brightness(86%) contrast(92%)',
                      }}
                      className="absolute inset-0 h-full w-full object-contain opacity-35 select-none"
                    />
                  )}
                {activeMapImageUrl && !mapImgFailed && (
                  <img
                    src={activeMapImageUrl}
                    alt={`Mapa oficial de ${mapTitle}`}
                    referrerPolicy="no-referrer"
                    onError={() => setMapImgFailed(true)}
                    style={
                      game.id === 'deadlock'
                        ? selectedMapLayerId === 'primary'
                          ? {
                              filter:
                                'brightness(0) saturate(100%) invert(44%) sepia(16%) saturate(480%) hue-rotate(355deg) brightness(96%) contrast(94%)',
                            }
                          : {
                              filter:
                                selectedMapLayerId === 'mid_tunnels'
                                  ? 'url(#deadlock-tunnel-crisp)'
                                  : 'url(#deadlock-under-crisp)',
                            }
                        : undefined
                    }
                    className="absolute inset-0 h-full w-full object-contain select-none"
                  />
                )}
                {game.id !== 'deadlock' && (
                  <div
                    className="absolute inset-0 pointer-events-none bg-slate-950/20"
                    aria-hidden="true"
                  />
                )}
                <svg
                  viewBox="0 0 100 100"
                  className="relative z-10 w-full h-full"
                  role="img"
                  aria-label={`Camada estratégica sobre ${mapTitle}`}
                >
                  {showZiplines &&
                    apiZiplines.map((zip) => (
                      <polyline
                        key={zip.id}
                        points={zip.points}
                        fill="none"
                        stroke={zip.color}
                        strokeWidth="1.25"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        opacity="0.82"
                      />
                    ))}

                  {visibleRoutes.map((r) => (
                    <polyline
                      key={r.id}
                      points={r.points}
                      fill="none"
                      stroke={r.color}
                      strokeWidth="1.2"
                      strokeDasharray="2.2 1.6"
                      opacity="0.9"
                    />
                  ))}

                  {showNeutralCamps &&
                    apiNeutralCamps.map((camp) => {
                      const meta = campKindMeta(camp.kind);
                      const isSel = selectedCamp?.id === camp.id;
                      const r = camp.kind === 'vault' || camp.kind === 'strong' ? 1.45 : 1.1;
                      return (
                        <g
                          key={camp.id}
                          onClick={() => {
                            setSelectedApiObj(null);
                            setSelectedCamp(camp);
                          }}
                          className="cursor-pointer"
                        >
                          {isSel && (
                            <circle
                              cx={camp.x}
                              cy={camp.y}
                              r={r + 1.4}
                              fill="none"
                              stroke="#FFFFFF"
                              strokeWidth="0.6"
                            />
                          )}
                          <circle
                            cx={camp.x}
                            cy={camp.y}
                            r={r}
                            fill={meta.color}
                            stroke="#090D16"
                            strokeWidth="0.45"
                            opacity="0.92"
                          />
                        </g>
                      );
                    })}

                  {showApiObjectives &&
                    apiObjectives.map((obj) => {
                      const isLolMap = game.id === 'lol';
                      const color =
                        obj.category === 'boss'
                          ? obj.id.includes('dragon')
                            ? '#F59E0B'
                            : '#A855F7'
                          : obj.category === 'buff'
                            ? obj.id.includes('red')
                              ? '#EF4444'
                              : obj.id.includes('blue')
                                ? '#3B82F6'
                                : '#2DD4BF'
                            : obj.team === 'team0'
                              ? isLolMap
                                ? '#38BDF8'
                                : '#E2A23B'
                              : obj.team === 'team1'
                                ? isLolMap
                                  ? '#F43F5E'
                                  : '#38BDF8'
                                : '#A855F7';
                      const isSel = selectedApiObj?.id === obj.id;
                      const radius =
                        obj.category === 'core'
                          ? 2.5
                          : obj.category === 'boss'
                            ? 2.3
                            : obj.category === 'titan' || obj.category === 'inhibitor'
                              ? 1.9
                              : 1.45;
                      return (
                        <g
                          key={obj.id}
                          onClick={() => {
                            setSelectedCamp(null);
                            setSelectedApiObj(obj);
                          }}
                          className="cursor-pointer"
                        >
                          <title>{obj.label}</title>
                          {isSel && (
                            <circle
                              cx={obj.x}
                              cy={obj.y}
                              r={radius + 1.7}
                              fill="none"
                              stroke="#FFFFFF"
                              strokeWidth="0.7"
                            />
                          )}
                          {obj.category === 'core' ? (
                            <>
                              <polygon
                                points={`${obj.x},${obj.y - 2.4} ${obj.x + 2.1},${obj.y - 0.8} ${obj.x + 1.45},${obj.y + 2.0} ${obj.x - 1.45},${obj.y + 2.0} ${obj.x - 2.1},${obj.y - 0.8}`}
                                fill={color}
                                stroke="#090D16"
                                strokeWidth="0.65"
                              />
                              <circle cx={obj.x} cy={obj.y} r={0.75} fill="#FFFFFF" />
                            </>
                          ) : obj.category === 'inhibitor' ? (
                            <>
                              <polygon
                                points={`${obj.x},${obj.y - 1.85} ${obj.x + 1.85},${obj.y} ${obj.x},${obj.y + 1.85} ${obj.x - 1.85},${obj.y}`}
                                fill={color}
                                stroke="#090D16"
                                strokeWidth="0.6"
                              />
                              <circle cx={obj.x} cy={obj.y} r={0.55} fill="#FFFFFF" opacity="0.9" />
                            </>
                          ) : (
                            <circle
                              cx={obj.x}
                              cy={obj.y}
                              r={radius}
                              fill={color}
                              stroke="#090D16"
                              strokeWidth="0.65"
                            />
                          )}
                        </g>
                      );
                    })}

                  {visibleNodes
                    .filter((n) => n.layer === 'heatmap')
                    .map((n) => (
                      <circle
                        key={`heat-${n.id}`}
                        cx={n.x}
                        cy={n.y}
                        r="8"
                        fill="rgba(244,63,94,0.22)"
                      />
                    ))}

                  {visibleNodes
                    .filter((n) => n.layer === 'vision')
                    .map((n) => (
                      <circle
                        key={`vis-${n.id}`}
                        cx={n.x}
                        cy={n.y}
                        r="6"
                        fill="rgba(45,212,191,0.16)"
                        stroke="rgba(45,212,191,0.65)"
                        strokeWidth="0.45"
                        strokeDasharray="1.2 1.2"
                      />
                    ))}

                  {visibleNodes.map((node) => {
                    const isSelected =
                      !selectedApiObj && !selectedCamp && selectedNode?.id === node.id;
                    const fill = node.isImported ? '#38BDF8' : layerColor(node.layer);
                    return (
                      <g
                        key={node.id}
                        onClick={() => {
                          setSelectedApiObj(null);
                          setSelectedCamp(null);
                          setSelectedNodeId(node.id);
                        }}
                        className="cursor-pointer"
                      >
                        {isSelected && (
                          <circle
                            cx={node.x}
                            cy={node.y}
                            r="5"
                            fill="none"
                            stroke="#FFFFFF"
                            strokeWidth="0.8"
                          />
                        )}
                        <circle
                          cx={node.x}
                          cy={node.y}
                          r="3"
                          fill={fill}
                          stroke="#090D16"
                          strokeWidth="0.8"
                        />
                      </g>
                    );
                  })}
                </svg>
              </div>
            </div>

            <div className="xl:col-span-5 flex flex-col gap-4">
              <div className="surface-card rounded-xl border p-4 space-y-2.5">
                {selectedCamp ? (
                  <>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Acampamento Oficial da API
                        </p>
                        <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5 truncate">
                          {campKindMeta(selectedCamp.kind).label}
                        </h3>
                      </div>
                      <span
                        className="font-mono-tabular text-xs font-semibold shrink-0"
                        style={{ color: campKindMeta(selectedCamp.kind).color }}
                      >
                        ({selectedCamp.x.toFixed(0)}%, {selectedCamp.y.toFixed(0)}%)
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      Ponto de farm neutro ({selectedCamp.name}) posicionado pelas coordenadas
                      oficiais da API do mapa.
                    </p>
                  </>
                ) : selectedApiObj ? (
                  <>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Estrutura Oficial da API
                        </p>
                        <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                          {selectedApiObj.label}
                        </h3>
                      </div>
                      <span
                        className="font-mono-tabular text-xs font-semibold shrink-0"
                        style={{ color: 'var(--game-accent)' }}
                      >
                        ({selectedApiObj.x.toFixed(0)}%, {selectedApiObj.y.toFixed(0)}%)
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {selectedApiObj.detailNote ||
                        `Coordenada oficial (${
                          selectedApiObj.team === 'team0'
                            ? game.id === 'lol'
                              ? 'Equipe Azul'
                              : 'Mão Âmbar'
                            : selectedApiObj.team === 'team1'
                              ? game.id === 'lol'
                                ? 'Equipe Vermelha'
                                : 'Olho Safira'
                              : 'Neutro'
                        }).`}
                    </p>
                    {selectedApiObj.attackRange && selectedApiObj.attackRangeUnit && (
                      <p className="text-xs font-mono-tabular font-semibold text-amber-600 dark:text-amber-400">
                        Alcance oficial:{' '}
                        {selectedApiObj.attackRangeUnit === 'units'
                          ? `${selectedApiObj.attackRange} un.`
                          : `${selectedApiObj.attackRange}m`}
                      </p>
                    )}
                  </>
                ) : selectedNode ? (
                  <>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {tacticalMap.layerLabels[selectedNode.layer]} · Prioridade{' '}
                          {selectedNode.priority}
                        </p>
                        <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                          {selectedNode.label}
                        </h3>
                      </div>
                      <span
                        className="font-mono-tabular text-xs font-semibold shrink-0"
                        style={{ color: 'var(--game-accent)' }}
                      >
                        {selectedNode.metricBadge}
                      </span>
                    </div>
                    <p className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                      Janela: {selectedNode.timing}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {selectedNode.description}
                    </p>
                  </>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Clique em qualquer objetivo ou acampamento no mapa para inspecionar.
                  </p>
                )}
              </div>

              <div className="surface-card rounded-xl border overflow-hidden flex-1">
                <div className="px-4 py-3 border-b border-[var(--theme-border)] text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Pontos estratégicos ativos ({minute}:00)
                </div>
                <ul className="divide-y divide-[var(--theme-border)] max-h-72 overflow-y-auto">
                  {visibleNodes.length === 0 ? (
                    <li className="px-4 py-4 text-xs text-slate-500 dark:text-slate-400">
                      Nenhum evento ativo neste minuto.
                    </li>
                  ) : (
                    visibleNodes.map((n) => (
                      <li key={n.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedApiObj(null);
                            setSelectedCamp(null);
                            setSelectedNodeId(n.id);
                          }}
                          className={`w-full px-4 py-2.5 text-left flex items-center justify-between gap-3 transition-colors ${
                            !selectedApiObj && !selectedCamp && selectedNode?.id === n.id
                              ? 'bg-[var(--game-surface-tint)]'
                              : 'hover:bg-slate-500/5'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                              {n.label}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {n.timing}
                            </p>
                          </div>
                          <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                            {n.metricBadge}
                          </span>
                        </button>
                      </li>
                    ))
                  )}
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
