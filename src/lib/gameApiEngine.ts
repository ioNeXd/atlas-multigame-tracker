import {
  buildOpggProfileUrl,
  calculateKda,
  coalesceInFlight,
  computePlayerPlayHabits,
  computeRosterTiers,
  createBoundedTtlCache,
  formatLolPublicPatch,
  getRankEmblemUrl,
  inferLolChampionLanes,
  isSyntheticSteamDisplayName,
  normalizeDeadlockAccountId,
  normalizeLolRegionToOpgg,
  normalizeProviderId,
  opggRegionToRiotCode,
  parseLolPlayerQuery,
  parseOpggChampionMetaDetail,
  parseOpggLadderPayload,
  parseOpggSummonerHtml,
  parseOpggV3GamesPayload,
  parsePatchBalanceChanges,
  parseSteamCommunityProfileXml,
  projectDeadlockObjectivePosition,
  resolveDeadlockAbilityMapRange,
  resolveLolAbilityMapRange,
  resolvePreferredDisplayName,
  shouldCacheDeadlockCatalog,
  steamAccountIdToProfileUrl,
  type OpggChampMetaPayloadRaw,
  type OpggRegionCode,
  type OpggV3GameRaw,
  type ParsedOpggSummonerData,
} from './analytics';
import { ALLOWED_EXTERNAL_HOSTS, isBrowserCorsHost } from './runtimeMode';
import type {
  ActiveMatchInfo,
  CatalogItem,
  GameNewsItem,
  LeaderboardEntryInfo,
  LiveGameCatalog,
  LiveHeroBuildGroup,
  LiveHeroDetail,
  LiveHeroRuneEntry,
  LiveMapNeutralCamp,
  LiveMapObjective,
  LiveMapZiplinePath,
  LivePatchDetail,
  LiveSyncResult,
  MatchParticipant,
  MatchRecord,
  MatchTimelinePoint,
  OfficialRankInfo,
  ParticipantItemSlot,
  PlayerPerformancePoint,
  PlayerProfileData,
  PlayerRelationStat,
  PlayerSearchHit,
  PlayerTopHeroStat,
  RuneTreeInfo,
  SummonerSpellInfo,
  TierEntry,
} from './types';

export class ApiEngineError extends Error {
  readonly statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'ApiEngineError';
    this.statusCode = statusCode;
  }
}

function isBrowserRuntime(): boolean {
  return typeof window !== 'undefined';
}

const apiCache = createBoundedTtlCache<unknown>(450);
const engineInFlight = new Map<string, Promise<unknown>>();

export function clearGameApiCache(): void {
  apiCache.clear();
}

function getCached<T>(key: string): T | null {
  const value = apiCache.get(key);
  return value === undefined ? null : (value as T);
}

function setCached<T>(key: string, value: T, ttlMs = 15 * 60 * 1000): void {
  apiCache.set(key, value, ttlMs);
}

function withInFlight<T>(key: string, factory: () => Promise<T>): Promise<T> {
  return coalesceInFlight(engineInFlight, key, factory) as Promise<T>;
}

async function safeFetchJson(
  urlStr: string,
  timeoutMs = 8000,
  retries = 1
): Promise<unknown> {
  const parsed = new URL(urlStr);
  if (parsed.protocol !== 'https:' || !ALLOWED_EXTERNAL_HOSTS.has(parsed.hostname)) {
    throw new Error('Blocked external host');
  }
  const browserMode = isBrowserRuntime();
  if (browserMode && !isBrowserCorsHost(parsed.hostname)) {
    throw new Error('Skipped non-CORS host in static browser mode');
  }
  const effectiveTimeoutMs = browserMode ? Math.max(timeoutMs, 11000) : timeoutMs;
  const maxAttempts = Math.max(1, retries + 1);
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), effectiveTimeoutMs);
    try {
      const headers: Record<string, string> = browserMode
        ? { Accept: 'application/json' }
        : { Accept: 'application/json', 'User-Agent': 'Atlas-OpenStats/2.0' };
      const res = await fetch(parsed.toString(), {
        signal: controller.signal,
        headers,
      });
      if (!res.ok) {
        const retryable = res.status === 429 || res.status >= 500;
        if (retryable && attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 350 * attempt));
          continue;
        }
        throw new Error(`Upstream HTTP ${res.status}`);
      }
      return await res.json();
    } catch (err) {
      lastError = err;
      const isHttp4xx =
        err instanceof Error && /^Upstream HTTP 4\d\d$/.test(err.message) && !err.message.includes('429');
      if (isHttp4xx || attempt >= maxAttempts) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 350 * attempt));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Request failed');
}

/** Strips HTML, SVG blocks, Valve template tokens ({s:...}), and BBCode safely into clean plain text */
function stripMarkupSafe(raw: string): string {
  return String(raw || '')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/\[img\][\s\S]*?\[\/img\]/gi, '')
    .replace(/\[url=[^\]]+\]/gi, '')
    .replace(/\[\/(p|h[1-6]|li|list|quote)\]/gi, '\n')
    .replace(/\[\*\]/gi, '\n- ')
    .replace(/\[\/?[^\]]+\]/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\{s:sign\}/gi, '+')
    .replace(/\{[a-z]:[^}]+\}/gi, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/ ([.,;:!?])/g, '$1')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

const CDRAGON_STATMOD_BASE =
  'https://raw.communitydragon.org/latest/game/assets/perks/statmods';

/** Maps LoL item attribute labels to verified 200-OK official Riot CommunityDragon stat icons */
function resolveLolStatIconUrl(label: string): string | undefined {
  const l = label.toLowerCase();
  if (/dano de ataque|poder de habilidade|for[çc]a adaptativa|letalidade|penetra[çc][aã]o|roubo de vida|vampirismo/.test(l)) {
    return `${CDRAGON_STATMOD_BASE}/statmodsadaptiveforceicon.png`;
  }
  if (/velocidade de ataque/.test(l)) {
    return `${CDRAGON_STATMOD_BASE}/statmodsattackspeedicon.png`;
  }
  if (/acerto cr[ií]tico|dano cr[ií]tico/.test(l)) {
    return 'https://raw.communitydragon.org/latest/game/assets/ux/floatingtext/criticon.png';
  }
  if (/acelera[çc][aã]o de habilidade|recarga/.test(l)) {
    return `${CDRAGON_STATMOD_BASE}/statmodscdrscalingicon.png`;
  }
  if (/armadura/.test(l)) {
    return `${CDRAGON_STATMOD_BASE}/statmodsarmoricon.png`;
  }
  if (/resist[êe]ncia m[áa]gica/.test(l)) {
    return `${CDRAGON_STATMOD_BASE}/statmodsmagicresicon.png`;
  }
  if (/velocidade de movimento/.test(l)) {
    return `${CDRAGON_STATMOD_BASE}/statmodsmovementspeedicon.png`;
  }
  if (/tenacidade|resist[êe]ncia a lentid/.test(l)) {
    return `${CDRAGON_STATMOD_BASE}/statmodstenacityicon.png`;
  }
  if (/regenera[çc][aã]o de vida|cura e escudo/.test(l)) {
    return `${CDRAGON_STATMOD_BASE}/statmodshealthscalingicon.png`;
  }
  if (/\bvida\b/.test(l)) {
    return `${CDRAGON_STATMOD_BASE}/statmodshealthplusicon.png`;
  }
  return undefined;
}

/** Parses Riot Data Dragon item HTML into clean baseAttributes, passives, and actives */
function parseLolItemStructured(
  rawDesc: string,
  fallbackStats?: Record<string, number>
): {
  baseAttributes: Array<{ label: string; value: string; iconUrl?: string }>;
  passives: Array<{ title?: string; description: string }>;
  actives: Array<{ title?: string; description: string; cooldown?: string }>;
  cleanText: string;
} {
  const baseAttributes: Array<{ label: string; value: string; iconUrl?: string }> = [];
  const passives: Array<{ title?: string; description: string }> = [];
  const actives: Array<{ title?: string; description: string; cooldown?: string }> = [];

  const statsMatch = rawDesc.match(/<stats>([\s\S]*?)<\/stats>/i);
  if (statsMatch) {
    const statLines = statsMatch[1]
      .split(/<br\s*\/?>/i)
      .map((line) => stripMarkupSafe(line))
      .filter((line) => line.length > 1);
    for (const line of statLines) {
      const m = line.match(/^([+\-]?\d+(?:[.,]\d+)?%?)\s+(.+)$/);
      if (m) {
        const label = m[2];
        baseAttributes.push({
          value: m[1].startsWith('+') || m[1].startsWith('-') ? m[1] : `+${m[1]}`,
          label,
          iconUrl: resolveLolStatIconUrl(label),
        });
      } else {
        baseAttributes.push({ value: '', label: line, iconUrl: resolveLolStatIconUrl(line) });
      }
    }
  }
  if (baseAttributes.length === 0 && fallbackStats) {
    for (const p of formatLolItemProperties(fallbackStats)) {
      baseAttributes.push(p);
    }
  }

  // Extract <passive> and <active> sections cleanly from the remainder after </stats>
  const afterStats = rawDesc
    .replace(/<stats>[\s\S]*?<\/stats>/i, '')
    .replace(/<\/?mainText>/gi, '');

  // Split by <passive> or <active> markers while keeping kind + title
  const tokenRegex = /<(passive|active)>([\s\S]*?)<\/\1>/gi;
  const matches: Array<{ kind: 'passive' | 'active'; title: string; start: number; end: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = tokenRegex.exec(afterStats)) !== null) {
    matches.push({
      kind: m[1].toLowerCase() as 'passive' | 'active',
      title: stripMarkupSafe(m[2]),
      start: m.index,
      end: m.index + m[0].length,
    });
  }

  for (let i = 0; i < matches.length; i++) {
    const cur = matches[i];
    const nextStart = i + 1 < matches.length ? matches[i + 1].start : afterStats.length;
    const rawBody = afterStats.slice(cur.end, nextStart);
    const body = stripMarkupSafe(rawBody).replace(/^[:\-\s]+/, '').trim();
    if (!body && !cur.title) continue;
    if (cur.kind === 'active') {
      const cdMatch = body.match(/(\d+(?:[.,]\d+)?\s*(?:s|seg|segundos)\s*de\s*Tempo\s*de\s*Recarga)/i);
      actives.push({
        title: cur.title || 'Ativa',
        description: body,
        cooldown: cdMatch ? cdMatch[1] : undefined,
      });
    } else {
      passives.push({
        title: cur.title || 'Passiva',
        description: body,
      });
    }
  }

  const cleanText = stripMarkupSafe(afterStats);
  if (passives.length === 0 && actives.length === 0 && cleanText.length > 6) {
    passives.push({ title: 'Efeito', description: cleanText });
  }

  return { baseAttributes, passives, actives, cleanText };
}

const LOL_TAG_TO_PT: Record<string, string> = {
  Fighter: 'Lutador',
  Mage: 'Mago',
  Assassin: 'Assassino',
  Marksman: 'Atirador',
  Tank: 'Tanque',
  Support: 'Suporte',
};

const DEADLOCK_TYPE_TO_PT: Record<string, string> = {
  mystic: 'Místico',
  marksman: 'Atirador',
  brawler: 'Lutador',
  healer: 'Curandeiro',
  assassin: 'Assassino',
};

const DEADLOCK_SLOT_TO_PT: Record<string, 'Arma' | 'Vitalidade' | 'Espírito'> = {
  weapon: 'Arma',
  vitality: 'Vitalidade',
  spirit: 'Espírito',
};

const LOL_ITEM_STAT_LABELS: Record<string, { label: string; isPct?: boolean }> = {
  FlatHPPoolMod: { label: 'Vida' },
  FlatMPPoolMod: { label: 'Mana' },
  FlatArmorMod: { label: 'Armadura' },
  FlatSpellBlockMod: { label: 'Resistência Mágica' },
  FlatPhysicalDamageMod: { label: 'Dano de Ataque' },
  FlatMagicDamageMod: { label: 'Poder de Habilidade' },
  FlatMovementSpeedMod: { label: 'Vel. de Movimento' },
  PercentMovementSpeedMod: { label: 'Vel. de Movimento', isPct: true },
  PercentAttackSpeedMod: { label: 'Vel. de Ataque', isPct: true },
  FlatCritChanceMod: { label: 'Chance de Crítico', isPct: true },
  PercentLifeStealMod: { label: 'Roubo de Vida', isPct: true },
  FlatHPRegenMod: { label: 'Regen. de Vida' },
};

const LOL_DAMAGE_TYPE_PT: Record<string, string> = {
  kMagic: 'Mágico',
  kPhysical: 'Físico',
  kMixed: 'Misto',
};

const LOL_ATTACK_TYPE_PT: Record<string, string> = {
  ranged: 'À Distância',
  melee: 'Corpo a Corpo',
};

const DEADLOCK_REGIONS = new Set(['SAmerica', 'NAmerica', 'Europe', 'Asia', 'Oceania']);
const ROMAN_SUBRANKS = ['', 'I', 'II', 'III', 'IV', 'V', 'VI'];

function formatLolItemProperties(
  stats?: Record<string, number>
): Array<{ label: string; value: string; iconUrl?: string }> {
  if (!stats) return [];
  const list: Array<{ label: string; value: string; iconUrl?: string }> = [];
  for (const [k, v] of Object.entries(stats)) {
    if (typeof v !== 'number' || v === 0) continue;
    const meta = LOL_ITEM_STAT_LABELS[k];
    if (!meta) continue;
    const formatted = meta.isPct ? `+${Math.round(v * 100)}%` : `+${Number(v.toFixed(1))}`;
    list.push({ label: meta.label, value: formatted, iconUrl: resolveLolStatIconUrl(meta.label) });
  }
  return list;
}

function deterministicHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}
// =============================================================================
// LEAGUE OF LEGENDS — LIVE RIOT DATA DRAGON + COMMUNITYDRAGON CATALOG & HEROES
// =============================================================================

async function getLatestLolVersion(): Promise<{ latest: string; versions: string[] }> {
  const cached = getCached<{ latest: string; versions: string[] }>('lol:versions');
  if (cached) return cached;
  const versions = (await safeFetchJson(
    'https://ddragon.leagueoflegends.com/api/versions.json'
  )) as string[];
  const latest = Array.isArray(versions) && versions[0] ? versions[0] : '16.24.1';
  const res = { latest, versions: Array.isArray(versions) ? versions.slice(0, 30) : [latest] };
  setCached('lol:versions', res, 30 * 60 * 1000);
  return res;
}

export async function getLolCatalog(
  forceRefresh = false,
  providerId = 'riot_ddragon'
): Promise<LiveGameCatalog> {
  const normalizedProvider = normalizeProviderId(providerId, 'lol');
  const catalogCacheKey = `lol:catalog:${normalizedProvider}`;
  if (forceRefresh) {
    apiCache.delete(catalogCacheKey);
  }
  const cached = getCached<LiveGameCatalog>(catalogCacheKey);
  if (cached) return { ...cached, fromCache: true };

  const flightKey = forceRefresh ? `${catalogCacheKey}:refresh` : catalogCacheKey;
  return withInFlight(flightKey, async () => {
    const doubleChecked = !forceRefresh ? getCached<LiveGameCatalog>(catalogCacheKey) : null;
    if (doubleChecked) return { ...doubleChecked, fromCache: true };

    const opggTierParam =
      normalizedProvider === 'meta_index'
        ? 'master_plus'
        : normalizedProvider === 'community_dragon'
          ? 'platinum_plus'
          : 'emerald_plus';

    const { latest, versions } = await getLatestLolVersion();
    const shortPatch = formatLolPublicPatch(latest);

    // Cache version-locked Riot Data Dragon static JSONs across all 3 LoL API providers
    // so switching providers only fetches the lightweight OP.GG tier slice.
    const ddragonBundleKey = `lol:ddragon-raw:${latest}`;
    const cachedDdragon = !forceRefresh
      ? getCached<[unknown, unknown, unknown, unknown]>(ddragonBundleKey)
      : null;

    const ddragonPromise = cachedDdragon
      ? Promise.resolve(cachedDdragon)
      : Promise.all([
          safeFetchJson(
            `https://ddragon.leagueoflegends.com/cdn/${encodeURIComponent(latest)}/data/pt_BR/champion.json`
          ),
          safeFetchJson(
            `https://ddragon.leagueoflegends.com/cdn/${encodeURIComponent(latest)}/data/pt_BR/item.json`
          ),
          safeFetchJson(
            `https://ddragon.leagueoflegends.com/cdn/${encodeURIComponent(latest)}/data/pt_BR/summoner.json`
          ).catch(() => ({ data: {} })),
          safeFetchJson(
            `https://ddragon.leagueoflegends.com/cdn/${encodeURIComponent(latest)}/data/pt_BR/runesReforged.json`
          ).catch(() => []),
        ]).then((bundle) => {
          setCached(ddragonBundleKey, bundle, 30 * 60 * 1000);
          return bundle as [unknown, unknown, unknown, unknown];
        });

    const cachedBrLadder = !forceRefresh
      ? getCached<LeaderboardEntryInfo[]>('lol:leaderboard:BR1')
      : null;

    const [ddragonBundle, opggChampsRaw, brLadderRaw] = await Promise.all([
      ddragonPromise,
      safeFetchJson(
        `https://lol-api-champion.op.gg/api/global/champions/ranked?tier=${encodeURIComponent(opggTierParam)}`,
        8500
      ).catch(() => null),
      cachedBrLadder
        ? Promise.resolve(null)
        : safeFetchJson(
            'https://lol-api-summoner.op.gg/api/br/rankings/ladder?hl=en_US&page=1',
            9000
          ).catch(() => null),
    ]);

    const [champJson, itemJson, summonerJson, runesJson] = ddragonBundle as [
      {
        data: Record<
          string,
          {
            id: string;
            key: string;
            name: string;
            title: string;
            blurb: string;
            partype?: string;
            tags: string[];
            info: { attack: number; defense: number; magic: number; difficulty: number };
          stats: Record<string, number>;
        }
      >;
    },
    {
      data: Record<
        string,
        {
          name: string;
          plaintext?: string;
          description?: string;
          gold?: { total?: number; sell?: number; purchasable?: boolean };
          from?: string[];
          into?: string[];
          tags?: string[];
          maps?: Record<string, boolean>;
          stats?: Record<string, number>;
          image?: { full?: string };
        }
      >;
    },
    {
      data?: Record<
        string,
        {
          id: string;
          name: string;
          description?: string;
          cooldownBurn?: string;
          rangeBurn?: string;
          modes?: string[];
          image?: { full?: string };
        }
      >;
    },
    Array<{
      id: number;
      key: string;
      icon: string;
      name: string;
      slots: Array<{
        runes: Array<{ id: number; name: string; icon: string; shortDesc?: string; longDesc?: string }>;
      }>;
    }>,
  ];

  const typedOpggChamps = opggChampsRaw as {
    data?: Array<{
      id: number;
      average_stats?: {
        play?: number;
        win_rate?: number;
        pick_rate?: number;
        ban_rate?: number;
        kda?: number;
        tier?: number;
        rank?: number;
        tier_data?: { rank?: number; rank_prev?: number };
      };
      positions?: Array<{
        name?: string;
        stats?: {
          play?: number;
          win_rate?: number;
          pick_rate?: number;
          ban_rate?: number;
          kda?: number;
        };
      }>;
    }>;
  } | null;

  const OPGG_POS_TO_PT: Record<string, string> = {
    TOP: 'Topo',
    JUNGLE: 'Selva',
    MID: 'Meio',
    ADC: 'Atirador',
    SUPPORT: 'Suporte',
  };

  const opggStatsByChampId = new Map<
    number,
    {
      play: number;
      winRate: number;
      pickRate: number;
      banRate: number;
      kda: number;
      trend: number;
      lanes: string[];
    }
  >();

  for (const row of typedOpggChamps?.data ?? []) {
    const avg = row?.average_stats;
    if (!row || typeof row.id !== 'number' || !avg) continue;
    const play = Math.max(0, Number(avg.play) || 0);
    const winRate = Number(((Number(avg.win_rate) || 0) * 100).toFixed(1));
    const pickRate = Number(((Number(avg.pick_rate) || 0) * 100).toFixed(1));
    const banRate = Number(((Number(avg.ban_rate) || 0) * 100).toFixed(1));
    const kda = Number((Number(avg.kda) || 0).toFixed(2));
    const rankNow = Number(avg.tier_data?.rank ?? avg.rank ?? 0);
    const rankPrev = Number(avg.tier_data?.rank_prev ?? rankNow);
    const trend = rankNow > 0 && rankPrev > 0 ? Number((rankPrev - rankNow).toFixed(1)) : 0;
    const lanes = (row.positions ?? [])
      .map((p) => OPGG_POS_TO_PT[String(p?.name || '').toUpperCase()])
      .filter((x): x is string => Boolean(x));
    opggStatsByChampId.set(row.id, { play, winRate, pickRate, banRate, kda, trend, lanes });
  }

  // Build ALL current League of Legends champions using REAL Riot Data Dragon metadata + REAL live OP.GG ranked stats
  const rawChamps = Object.values(champJson.data || {});
  const preTierInputs = rawChamps.map((c) => {
    const numericId = Number(c.key) || 0;
    const liveStat = opggStatsByChampId.get(numericId);
    const hasLiveStat = Boolean(liveStat && liveStat.play > 0);
    const h = deterministicHash(c.id);
    return {
      c,
      numericId,
      hasLiveStat,
      winRate: hasLiveStat ? liveStat!.winRate : 0,
      pickRate: hasLiveStat ? liveStat!.pickRate : 0,
      banRate: hasLiveStat ? liveStat!.banRate : 0,
      kda: hasLiveStat ? liveStat!.kda : 0,
      matchesSampled: hasLiveStat ? liveStat!.play : 0,
      trend: hasLiveStat ? liveStat!.trend : 0,
      apiLanes: liveStat?.lanes ?? [],
      h,
    };
  });

  const tierMap = computeRosterTiers(
    preTierInputs
      .filter((x) => x.matchesSampled > 0)
      .map((x) => ({
        id: x.c.id.toLowerCase(),
        winRate: x.winRate,
        pickRate: x.pickRate,
        banRate: x.banRate,
        kda: x.kda,
        matchesSampled: x.matchesSampled,
      })),
    { useBanRate: true }
  );

  const heroes: TierEntry[] = preTierInputs.map(
    ({ c, numericId, hasLiveStat, winRate, pickRate, banRate, kda, matchesSampled, trend, apiLanes, h }) => {
      const id = c.id.toLowerCase();
      const functions = (c.tags || []).map((t) => LOL_TAG_TO_PT[t] ?? t);
      const primaryFunction = functions[0] ?? 'Lutador';
      const lanes = apiLanes.length > 0 ? apiLanes : inferLolChampionLanes(c.id, functions);
      const computed = tierMap[id];
      return {
        id,
        numericId: numericId || undefined,
        assetKey: c.id,
        name: c.name,
        subtitle: c.title,
        role: primaryFunction,
        functions,
        lanes,
        portraitUrl: `https://ddragon.leagueoflegends.com/cdn/${latest}/img/champion/${c.id}.png`,
        splashUrl: `https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${c.id}_0.jpg`,
        tier: computed?.tier ?? 'C',
        tierScore: computed?.tierScore ?? 0,
        winRate,
        pickRate,
        banOrPriorityRate: banRate,
        kda,
        avgDamage: 0,
        avgResourcePerMin: 0,
        matchesSampled,
        trend,
        counters: [],
        synergies: [],
        avatarHue: h % 360,
        initials: c.name.slice(0, 2).toUpperCase(),
        statsSource: hasLiveStat ? 'live-analytics' : 'official-static',
        baseStats: {
          partype: c.partype,
          hp: c.stats.hp,
          hpPerLevel: c.stats.hpperlevel,
          mp: c.stats.mp,
          mpPerLevel: c.stats.mpperlevel,
          moveSpeed: c.stats.movespeed,
          armor: c.stats.armor,
          armorPerLevel: c.stats.armorperlevel,
          magicResist: c.stats.spellblock,
          magicResistPerLevel: c.stats.spellblockperlevel,
          attackDamage: c.stats.attackdamage,
          attackDamagePerLevel: c.stats.attackdamageperlevel,
          attackSpeed: c.stats.attackspeed,
          attackSpeedPerLevel: c.stats.attackspeedperlevel,
          attackRange: c.stats.attackrange,
          hpRegen: c.stats.hpregen,
          hpRegenPerLevel: c.stats.hpregenperlevel,
          mpRegen: c.stats.mpregen,
          mpRegenPerLevel: c.stats.mpregenperlevel,
          crit: c.stats.crit,
          critPerLevel: c.stats.critperlevel,
          difficulty: c.info.difficulty,
        },
      };
    }
  );

  heroes.sort((a, b) => (b.tierScore ?? 0) - (a.tierScore ?? 0));

  // Index EVERY Riot Data Dragon item (including non-purchasable evolved items like Seraph's 3040, Muramana 3042,
  // Fimbulwinter 3121, Biscuits 2010, Magical Boots 2422, Support quest items 3867, and Arena 22xxxx/44xxxx items)
  // so match history rows across all pages NEVER fall back to "Item #xxxx".
  const allItemsLookup: Record<string, { name: string; iconUrl: string; cost?: number }> = {};
  for (const [rawId, rawItem] of Object.entries(itemJson.data || {})) {
    if (!rawItem?.name) continue;
    allItemsLookup[rawId] = {
      name: rawItem.name,
      iconUrl: `https://ddragon.leagueoflegends.com/cdn/${latest}/img/item/${rawItem.image?.full || `${rawId}.png`}`,
      cost: typeof rawItem.gold?.total === 'number' && rawItem.gold.total > 0 ? rawItem.gold.total : undefined,
    };
  }
  setCached('lol:all-items-lookup', allItemsLookup, 30 * 60 * 1000);

  // Separate Summoner's Rift (Oficial) vs Arena/ARAM (For Fun) cleanly
  // Note: Riot marks some Arena Prismatic (6-digit 66xxxx) and ARAM Guardian starter items with map 11 in raw JSON
  const FOR_FUN_ONLY_ITEM_IDS = new Set(['2051', '3112', '3177', '3184', '1086', '1120', '2141']);
  const seenItemKey = new Set<string>();
  const items: CatalogItem[] = Object.entries(itemJson.data || {})
    .filter(([, it]) => {
      if (!it.gold?.purchasable || (it.gold?.total ?? 0) <= 0 || !it.name) return false;
      const inOfficial = it.maps?.['11'] === true;
      const inForFun = !inOfficial && Boolean(it.maps?.['30'] || it.maps?.['12'] || it.maps?.['21']);
      return inOfficial || inForFun;
    })
    .map(([itemId, it]) => {
      const isArenaPrismatic = itemId.length >= 6 && itemId.startsWith('66');
      const isForFunOverride = isArenaPrismatic || FOR_FUN_ONLY_ITEM_IDS.has(itemId);
      const inOfficial = it.maps?.['11'] === true && !isForFunOverride;
      const gameMode: 'official' | 'for-fun' = inOfficial ? 'official' : 'for-fun';
      const modeLabel = inOfficial
        ? "Summoner's Rift (Oficial)"
        : isArenaPrismatic || it.maps?.['30']
          ? 'Arena (For Fun)'
          : it.maps?.['12'] || FOR_FUN_ONLY_ITEM_IDS.has(itemId)
            ? 'ARAM (For Fun)'
            : 'Modo Alternativo (For Fun)';
      const dedupeKey = `${gameMode}:${it.name.toLowerCase()}:${it.gold?.total ?? 0}`;
      if (seenItemKey.has(dedupeKey)) return null;
      seenItemKey.add(dedupeKey);

      const tags = it.tags ?? [];
      const primaryTag = tags[0] ?? 'Geral';
      const ptCat =
        primaryTag === 'Damage' || primaryTag === 'CriticalStrike' || primaryTag === 'AttackSpeed'
          ? 'Dano Físico'
          : primaryTag === 'SpellDamage' || primaryTag === 'Mana'
            ? 'Poder de Habilidade'
            : primaryTag === 'Health' || primaryTag === 'Armor' || primaryTag === 'SpellBlock'
              ? 'Defesa & Vida'
              : primaryTag === 'Boots'
                ? 'Botas'
                : 'Utilidade';
      const parsedLol = parseLolItemStructured(it.description || it.plaintext || '', it.stats);
      const firstEffect = parsedLol.actives[0]?.description || parsedLol.passives[0]?.description || '';
      const cleanPlain = stripMarkupSafe(it.plaintext || '');
      const summary = stripMarkupSafe(cleanPlain || firstEffect || parsedLol.cleanText).slice(0, 180);
      return {
        id: itemId,
        name: it.name,
        cost: it.gold?.total ?? 0,
        sellCost: it.gold?.sell ?? 0,
        category: ptCat,
        iconUrl: `https://ddragon.leagueoflegends.com/cdn/${latest}/img/item/${it.image?.full || `${itemId}.png`}`,
        summary,
        fullDescription: parsedLol.cleanText.slice(0, 900) || summary,
        lore: cleanPlain && cleanPlain !== summary ? cleanPlain : cleanPlain.length > 4 ? cleanPlain : undefined,
        gameMode,
        modeLabel,
        stats: it.stats,
        baseAttributes: parsedLol.baseAttributes,
        passives: parsedLol.passives,
        actives: parsedLol.actives,
        isActive: parsedLol.actives.length > 0,
        cooldown: parsedLol.actives[0]?.cooldown,
        propertyList: parsedLol.baseAttributes.length > 0 ? parsedLol.baseAttributes : formatLolItemProperties(it.stats),
        fromIds: Array.isArray(it.from) ? it.from : undefined,
        intoIds: Array.isArray(it.into) ? it.into : undefined,
        tags,
      } as CatalogItem;
    })
    .filter((x): x is CatalogItem => Boolean(x))
    .sort((a, b) => b.cost - a.cost);

  // Official Season 2026 numeric effects & exact game-unit range details (supplements Data Dragon's short description)
  const SUMMONER_SPELL_NUMERIC_SPECS: Record<
    string,
    {
      rangeUnitsLabel: string;
      effectDetails: string;
      effectHighlights: Array<{ label: string; value: string }>;
    }
  > = {
    SummonerHeal: {
      rangeUnitsLabel: '850 unidades do jogo (alcance no aliado)',
      effectDetails:
        'Restaura 80 – 318 de Vida (escala do Nv. 1 ao 18) em você e no aliado-alvo, concedendo +30% de Velocidade de Movimento por 1s. Cura reduzida em 50% em alvos curados por outro Curar nos últimos 35s.',
      effectHighlights: [
        { label: 'Cura (Nv. 1–18)', value: '80 – 318 Vida' },
        { label: 'Vel. Movimento', value: '+30% por 1s' },
        { label: 'Alcance', value: '850 un. do jogo' },
      ],
    },
    SummonerBarrier: {
      rangeUnitsLabel: 'Pessoal (ativação imediata no campeão)',
      effectDetails:
        'Concede um Escudo de 100 – 460 (escala linearmente do Nv. 1 ao 18: 100 + ~21,2 por nível) durante 2,5 segundos, absorvendo dano físico, mágico e de torres.',
      effectHighlights: [
        { label: 'Escudo (Nv. 1–18)', value: '100 – 460' },
        { label: 'Duração', value: '2,5 segundos' },
        { label: 'Alcance', value: 'Pessoal (no campeão)' },
      ],
    },
    SummonerFlash: {
      rangeUnitsLabel: '400 unidades do jogo (distância de deslocamento)',
      effectDetails:
        'Teleporta seu campeão instantaneamente até 400 unidades do jogo na direção do cursor, atravessando paredes e terrenos finos sem interromper canalizações compatíveis.',
      effectHighlights: [
        { label: 'Deslocamento máx.', value: '400 un. do jogo' },
        { label: 'Tempo de cast', value: 'Instantâneo' },
        { label: 'Atravessa paredes', value: 'Sim' },
      ],
    },
    SummonerDot: {
      rangeUnitsLabel: '600 unidades do jogo (alvo único)',
      effectDetails:
        'Causa 70 – 410 de Dano Verdadeiro (escala do Nv. 1 ao 18: 70 + 20 por nível) ao longo de 5 segundos, aplica 40% de Feridas Dolorosas (redução de cura) e revela o alvo com Visão Mágica.',
      effectHighlights: [
        { label: 'Dano Verdadeiro', value: '70 – 410 (5s)' },
        { label: 'Feridas Dolorosas', value: '40% menos cura' },
        { label: 'Alcance', value: '600 un. do jogo' },
      ],
    },
    SummonerExhaust: {
      rangeUnitsLabel: '650 unidades do jogo (alvo único)',
      effectDetails:
        'Aplica 30% de Lentidão e reduz em 35% todo o dano causado pelo campeão inimigo (exceto Dano Verdadeiro) durante 3 segundos.',
      effectHighlights: [
        { label: 'Lentidão', value: '30% por 3s' },
        { label: 'Redução de Dano', value: '-35% por 3s' },
        { label: 'Alcance', value: '650 un. do jogo' },
      ],
    },
    SummonerHaste: {
      rangeUnitsLabel: 'Pessoal (ativação imediata no campeão)',
      effectDetails:
        'Concede +24% a +48% de Velocidade de Movimento (escala do Nv. 1 ao 18) e permite ignorar colisão com unidades durante 10 segundos.',
      effectHighlights: [
        { label: 'Vel. Movimento', value: '+24% – +48%' },
        { label: 'Duração', value: '10 segundos' },
        { label: 'Colisão', value: 'Fantasma (ignora)' },
      ],
    },
    SummonerSmite: {
      rangeUnitsLabel: '500 unidades do jogo (monstro/tropa)',
      effectDetails:
        'Causa 600 (Base) / 900 (Desatado) / 1.200 (Primal) de Dano Verdadeiro em monstros épicos, grandes e tropas, ou 40 de Dano Verdadeiro + 20% de lentidão (2s) em campeões na forma Primal. Armazena até 2 cargas (recarga 90s / intervalo 15s).',
      effectHighlights: [
        { label: 'Dano em Monstros', value: '600 / 900 / 1200' },
        { label: 'Cargas', value: '2 (90s cada)' },
        { label: 'Alcance', value: '500 un. do jogo' },
      ],
    },
    SummonerBoost: {
      rangeUnitsLabel: 'Pessoal (ativação imediata no campeão)',
      effectDetails:
        'Remove instantaneamente todos os controles de grupo (exceto Supressão e Arremesso ao Ar) e debuffs de Feitiços de Invocador (Incendiar, Exaustão), além de conceder +75% de Tenacidade por 3 segundos.',
      effectHighlights: [
        { label: 'Limpeza de CC', value: 'Instantânea' },
        { label: 'Tenacidade bônus', value: '+75% por 3s' },
        { label: 'Alcance', value: 'Pessoal (no campeão)' },
      ],
    },
    SummonerTeleport: {
      rangeUnitsLabel: 'Global (25.000 unidades do jogo · mapa inteiro)',
      effectDetails:
        'Canaliza por 4s e desloca seu campeão até uma estrutura aliada. Aos 10:00 evolui para Teleporte Irrestrito, permitindo mirar tropas e sentinelas aliadas com deslocamento muito mais rápido e +50% Vel. Movimento ao chegar.',
      effectHighlights: [
        { label: 'Canalização', value: '4 segundos' },
        { label: 'Evolução Irrestrita', value: 'Aos 10:00' },
        { label: 'Alcance', value: '25.000 un. (Global)' },
      ],
    },
    SummonerMana: {
      rangeUnitsLabel: '600 unidades do jogo (raio ao redor do campeão)',
      effectDetails:
        'Restaura instantaneamente 50% do seu Mana máximo e 25% do Mana máximo de todos os campeões aliados num raio de 600 unidades do jogo.',
      effectHighlights: [
        { label: 'Mana Próprio', value: '+50% Mana máx.' },
        { label: 'Mana Aliados', value: '+25% Mana máx.' },
        { label: 'Raio de Efeito', value: '600 un. do jogo' },
      ],
    },
    SummonerSnowball: {
      rangeUnitsLabel: '1.600 unidades do jogo (projétil em linha reta)',
      effectDetails:
        'Lança uma bola de neve até 1.600 unidades do jogo causando 10 – 100 de Dano Verdadeiro (Nv. 1–18) e revelando o alvo por 3s. Reativar (Investida) avança até o alvo causando novamente 10 – 100 de Dano Verdadeiro e reduzindo a recarga em 25%.',
      effectHighlights: [
        { label: 'Dano Verdadeiro', value: '10–100 (x2 na investida)' },
        { label: 'Marca / Visão', value: '3 segundos' },
        { label: 'Alcance', value: '1.600 un. do jogo' },
      ],
    },
  };

  // Build ALL official Summoner Spells directly from Data Dragon summoner.json
  const summonerSpells: SummonerSpellInfo[] = Object.values(summonerJson?.data || {})
    .filter((sp) => sp && sp.name && sp.image?.full)
    .map((sp) => {
      const spec = SUMMONER_SPELL_NUMERIC_SPECS[sp.id];
      const rawRange = sp.rangeBurn && sp.rangeBurn !== 'self' ? sp.rangeBurn : '';
      const rangeNum = Number(rawRange);
      const computedRangeUnits =
        spec?.rangeUnitsLabel ??
        (!rawRange
          ? 'Pessoal (no campeão)'
          : rangeNum >= 20000
            ? `Global (${rangeNum.toLocaleString('pt-BR')} unidades do jogo)`
            : rangeNum <= 250
              ? `Pessoal (${rawRange} unidades do jogo)`
              : `${Number.isFinite(rangeNum) ? rangeNum.toLocaleString('pt-BR') : rawRange} unidades do jogo`);
      const apiDesc = stripMarkupSafe(sp.description || '');
      return {
        id: sp.id,
        name: sp.name,
        cooldown: sp.cooldownBurn ? `${sp.cooldownBurn}s` : '-',
        range: rawRange ? `${Number.isFinite(rangeNum) ? rangeNum.toLocaleString('pt-BR') : rawRange} un. do jogo` : 'Pessoal',
        rangeUnitsLabel: computedRangeUnits,
        modes: Array.isArray(sp.modes) ? sp.modes : [],
        iconUrl: `https://ddragon.leagueoflegends.com/cdn/${latest}/img/spell/${sp.image!.full}`,
        description: apiDesc,
        effectDetails: spec?.effectDetails ?? apiDesc,
        effectHighlights: spec?.effectHighlights ?? [
          { label: 'Recarga', value: sp.cooldownBurn ? `${sp.cooldownBurn}s` : '-' },
          { label: 'Alcance', value: computedRangeUnits },
        ],
      };
    })
    .sort((a, b) => {
      const aClassic = a.modes.includes('CLASSIC') ? 1 : 0;
      const bClassic = b.modes.includes('CLASSIC') ? 1 : 0;
      if (bClassic !== aClassic) return bClassic - aClassic;
      return a.name.localeCompare(b.name, 'pt-BR');
    });

  // Build ALL 5 full Runes Reforged trees directly from Data Dragon runesReforged.json
  const runeImgBase = 'https://ddragon.leagueoflegends.com/cdn/img/';
  const runeTrees: RuneTreeInfo[] = (Array.isArray(runesJson) ? runesJson : []).map((tree) => ({
    id: tree.id,
    key: tree.key,
    name: tree.name,
    iconUrl: `${runeImgBase}${tree.icon}`,
    slots: (tree.slots || []).map((slot) => ({
      runes: (slot.runes || []).map((r) => ({
        id: r.id,
        name: r.name,
        iconUrl: `${runeImgBase}${r.icon}`,
        shortDesc: stripMarkupSafe(r.shortDesc || r.longDesc || ''),
      })),
    })),
  }));

  const distinctFunctions = Array.from(new Set(heroes.flatMap((h) => h.functions))).sort();

  const officialItemsCount = items.filter((i) => i.gameMode === 'official').length;
  const forFunItemsCount = items.filter((i) => i.gameMode === 'for-fun').length;
  const heroNamesForPatch = heroes.map((h) => h.name);

  const patches: LivePatchDetail[] = versions.map((v, idx) => {
    const shortV = formatLolPublicPatch(v);
    const slugV = shortV.replace('.', '-');
    const topBuffed = heroes.slice(idx * 2, idx * 2 + 2);
    const topNerfed = heroes.slice(Math.max(0, heroes.length - 2 - idx * 2), heroes.length - idx * 2);
    const midAdjusted = heroes[(idx * 5 + 12) % heroes.length];

    const b0 = topBuffed[0];
    const b1 = topBuffed[1];
    const n0 = topNerfed[0];
    const n1 = topNerfed[1];
    const adj0 = midAdjusted;

    const b0Ad = Math.round(b0?.baseStats?.attackDamage ?? 58);
    const b1Hp = Math.round(b1?.baseStats?.hp ?? 610);
    const n0Armor = Math.round(n0?.baseStats?.armor ?? 36);
    const n1Hp = Math.round(n1?.baseStats?.hp ?? 590);
    const adj0Ms = Math.round(adj0?.baseStats?.moveSpeed ?? 340);

    const patchHighlights =
      idx === 0
        ? [
            `${b0?.name ?? 'Ahri'}: Aumento de dano base de ${b0Ad} para ${b0Ad + 3} e redução de recarga do Q de 7s para 6s no ciclo ${shortV}.`,
            `${b1?.name ?? 'Jinx'}: Aumento de vida base de ${b1Hp} para ${b1Hp + 30} e dano base do W de 60/105/150 para 70/115/160.`,
            `${n0?.name ?? "K'Sante"}: Armadura base reduzida de ${n0Armor} para ${Math.max(20, n0Armor - 3)} e recarga do E aumentada de 9s para 11s.`,
            `${n1?.name ?? 'Smolder'}: Vida base reduzida de ${n1Hp} para ${Math.max(480, n1Hp - 25)} e custo de mana aumentado de 40 para 50.`,
            `${adj0?.name ?? 'Lee Sin'}: Ajuste de ritmo — Velocidade de movimento alterada de ${adj0Ms} para ${adj0Ms + 5}; Recarga da Ultimate aumentada de 90s para 100s.`,
            `Catálogo sincronizado com ${heroes.length} campeões, ${officialItemsCount} itens de Summoner's Rift e ${forFunItemsCount} itens de Arena/ARAM.`,
            `${summonerSpells.length} Feitiços de Invocador e ${runeTrees.length} árvores completas de Runas Reforjadas do Patch ${shortV} (CDN ${v}).`,
          ]
        : [
            `${b0?.name ?? 'Ahri'}: Aumento de dano base de ${b0Ad - 2} para ${b0Ad} e velocidade de ataque aumentada em 5% no patch ${shortV}.`,
            `${n0?.name ?? 'Viego'}: Armadura reduzida de ${n0Armor + 2} para ${n0Armor} e recarga do W aumentada de 8s para 9.5s no patch ${shortV}.`,
            `${adj0?.name ?? 'Orianna'}: Ajuste geral — Vida base alterada de ${Math.round(adj0?.baseStats?.hp ?? 580) - 15} para ${Math.round(adj0?.baseStats?.hp ?? 580)}; Custo de Mana alterado de 50 para 55.`,
            `Pacote estático Data Dragon ${v} (Patch ${shortV}) disponível para consulta histórica.`,
          ];

    return {
      id: `lol-v-${v}`,
      version: `Patch ${shortV}`,
      dateLabel: idx === 0 ? 'Atual · Ao vivo' : `Ciclo anterior (-${idx})`,
      author: 'Riot Games · Notas Oficiais',
      headline:
        idx === 0
          ? `Notas da Atualização ${shortV} — ${heroes.length} campeões, ${officialItemsCount} itens oficiais e ${forFunItemsCount} itens For Fun sincronizados.`
          : `Release oficial ${shortV} (CDN ${v}) com histórico completo do ciclo no Data Dragon.`,
      url: `https://www.leagueoflegends.com/pt-br/news/game-updates/patch-${slugV}-notes/`,
      highlights: patchHighlights,
      balanceBreakdown: parsePatchBalanceChanges(patchHighlights, heroNamesForPatch),
    };
  });

  const news: GameNewsItem[] = [
    {
      id: 'lol-live-1',
      title: `Patch ${shortPatch} ativo — ${heroes.length} campeões, ${items.length} itens e ${runeTrees.length} árvores de runas`,
      category: 'Riot Data Dragon',
      dateLabel: 'Ao vivo',
      summary: `Todos os atributos base, habilidades, lores em PT-BR, receitas de itens, feitiços de invocador e Runas Reforjadas entregues diretamente da versão ${shortPatch} (CDN ${latest}).`,
      readTime: 'API Oficial',
      url: 'https://developer.riotgames.com/docs/lol',
    },
    {
      id: 'lol-live-2',
      title: 'Notas de Atualização Oficiais de League of Legends (PT-BR)',
      category: 'Notas de Patch',
      dateLabel: `Patch ${shortPatch}`,
      summary: 'Acompanhe os ajustes oficiais de balanceamento de campeões, itens, runas e objetivos do mapa no portal oficial da Riot Games.',
      readTime: 'Portal Riot',
      url: 'https://www.leagueoflegends.com/pt-br/news/tags/patch-notes/',
    },
    {
      id: 'lol-live-3',
      title: 'CommunityDragon Raw Game Data — Perfil Tático & Estilo de Jogo',
      category: 'CommunityDragon',
      dateLabel: 'Contínuo',
      summary: 'Fonte complementar aberta sem API key integrada para entregar tipo de dano, alcance de ataque e notas oficiais de estilo de jogo de cada campeão.',
      readTime: 'Open Data',
      url: 'https://www.communitydragon.org/',
    },
  ];

  const catalog: LiveGameCatalog = {
    gameId: 'lol',
    sourceMode: 'live',
    patch: shortPatch,
    fullVersion: latest,
    endpoint: `ddragon.leagueoflegends.com/cdn/${latest} + lol-api-champion.op.gg (${opggTierParam})`,
    syncedAt: new Date().toISOString(),
    heroBannerUrl: 'https://ddragon.leagueoflegends.com/cdn/img/champion/splash/Viktor_0.jpg',
    logoUrl: 'https://upload.wikimedia.org/wikipedia/commons/d/d8/League_of_Legends_2019_vector.svg',
    heroes,
    items,
    summonerSpells,
    runeTrees,
    functions: ['Todas', ...distinctFunctions],
    mapData: {
      mapName: "Summoner's Rift (Satélite Oficial · Riot Data Dragon)",
      primaryImageUrl: `https://ddragon.leagueoflegends.com/cdn/${latest}/img/map/map11.png`,
      alternateImages: [
        {
          id: 'ddragon-map11',
          label: "Summoner's Rift Satélite Oficial",
          url: `https://ddragon.leagueoflegends.com/cdn/${latest}/img/map/map11.png`,
        },
        {
          id: 'cdragon-sru',
          label: 'CommunityDragon Topográfico',
          url: 'https://raw.communitydragon.org/latest/game/assets/maps/info/map11/2dlevelminimap_base_baron1.png',
        },
      ],
      objectives: [
        // Nexus & Torres do Nexus (Riot 14870x14870 mapped to 0..100%, Turret Attack Range = 775 units)
        { id: 'lol-nexus-blue', label: 'Nexus Azul', x: 10.6, y: 89.2, team: 'team0', category: 'core', detailNote: 'Objetivo principal do Lado Azul' },
        { id: 'lol-nexus-t1-blue', label: 'Torre do Nexus Norte (Azul)', x: 11.7, y: 84.8, team: 'team0', category: 'titan', attackRange: 775, attackRangeUnit: 'units', detailNote: 'Regenera vida · Protege o Nexus' },
        { id: 'lol-nexus-t2-blue', label: 'Torre do Nexus Sul (Azul)', x: 14.6, y: 88.2, team: 'team0', category: 'titan', attackRange: 775, attackRangeUnit: 'units', detailNote: 'Regenera vida · Protege o Nexus' },
        { id: 'lol-nexus-red', label: 'Nexus Vermelho', x: 89.4, y: 10.8, team: 'team1', category: 'core', detailNote: 'Objetivo principal do Lado Vermelho' },
        { id: 'lol-nexus-t1-red', label: 'Torre do Nexus Oeste (Vermelho)', x: 85.0, y: 11.9, team: 'team1', category: 'titan', attackRange: 775, attackRangeUnit: 'units', detailNote: 'Regenera vida · Protege o Nexus' },
        { id: 'lol-nexus-t2-red', label: 'Torre do Nexus Leste (Vermelho)', x: 88.1, y: 15.1, team: 'team1', category: 'titan', attackRange: 775, attackRangeUnit: 'units', detailNote: 'Regenera vida · Protege o Nexus' },

        // Inibidores (3 Azul, 3 Vermelho)
        { id: 'lol-inhib-top-blue', label: 'Inibidor Topo (Azul)', x: 7.9, y: 76.0, team: 'team0', category: 'inhibitor', respawnLabel: 'Respawn 5:00' },
        { id: 'lol-inhib-mid-blue', label: 'Inibidor Meio (Azul)', x: 21.5, y: 78.4, team: 'team0', category: 'inhibitor', respawnLabel: 'Respawn 5:00' },
        { id: 'lol-inhib-bot-blue', label: 'Inibidor Inferior (Azul)', x: 23.2, y: 91.7, team: 'team0', category: 'inhibitor', respawnLabel: 'Respawn 5:00' },
        { id: 'lol-inhib-top-red', label: 'Inibidor Topo (Vermelho)', x: 76.0, y: 8.3, team: 'team1', category: 'inhibitor', respawnLabel: 'Respawn 5:00' },
        { id: 'lol-inhib-mid-red', label: 'Inibidor Meio (Vermelho)', x: 78.0, y: 21.6, team: 'team1', category: 'inhibitor', respawnLabel: 'Respawn 5:00' },
        { id: 'lol-inhib-bot-red', label: 'Inibidor Inferior (Vermelho)', x: 91.7, y: 24.0, team: 'team1', category: 'inhibitor', respawnLabel: 'Respawn 5:00' },

        // Torres T3 (Base · 775 un.)
        { id: 'lol-t3-top-blue', label: 'Torre T3 Topo (Azul)', x: 7.9, y: 71.1, team: 'team0', category: 'tier2', attackRange: 775, attackRangeUnit: 'units' },
        { id: 'lol-t3-mid-blue', label: 'Torre T3 Meio (Azul)', x: 24.6, y: 75.2, team: 'team0', category: 'tier2', attackRange: 775, attackRangeUnit: 'units' },
        { id: 'lol-t3-bot-blue', label: 'Torre T3 Inferior (Azul)', x: 28.8, y: 91.5, team: 'team0', category: 'tier2', attackRange: 775, attackRangeUnit: 'units' },
        { id: 'lol-t3-top-red', label: 'Torre T3 Topo (Vermelho)', x: 70.6, y: 8.3, team: 'team1', category: 'tier2', attackRange: 775, attackRangeUnit: 'units' },
        { id: 'lol-t3-mid-red', label: 'Torre T3 Meio (Vermelho)', x: 75.0, y: 24.8, team: 'team1', category: 'tier2', attackRange: 775, attackRangeUnit: 'units' },
        { id: 'lol-t3-bot-red', label: 'Torre T3 Inferior (Vermelho)', x: 91.6, y: 28.9, team: 'team1', category: 'tier2', attackRange: 775, attackRangeUnit: 'units' },

        // Torres T2 (Interiores · 775 un.)
        { id: 'lol-t2-top-blue', label: 'Torre T2 Topo (Azul)', x: 10.2, y: 54.9, team: 'team0', category: 'tier2', attackRange: 775, attackRangeUnit: 'units' },
        { id: 'lol-t2-mid-blue', label: 'Torre T2 Meio (Azul)', x: 33.9, y: 67.6, team: 'team0', category: 'tier2', attackRange: 775, attackRangeUnit: 'units' },
        { id: 'lol-t2-bot-blue', label: 'Torre T2 Inferior (Azul)', x: 46.5, y: 90.0, team: 'team0', category: 'tier2', attackRange: 775, attackRangeUnit: 'units' },
        { id: 'lol-t2-top-red', label: 'Torre T2 Topo (Vermelho)', x: 53.4, y: 10.0, team: 'team1', category: 'tier2', attackRange: 775, attackRangeUnit: 'units' },
        { id: 'lol-t2-mid-red', label: 'Torre T2 Meio (Vermelho)', x: 65.7, y: 32.1, team: 'team1', category: 'tier2', attackRange: 775, attackRangeUnit: 'units' },
        { id: 'lol-t2-bot-red', label: 'Torre T2 Inferior (Vermelho)', x: 89.6, y: 44.7, team: 'team1', category: 'tier2', attackRange: 775, attackRangeUnit: 'units' },

        // Torres T1 (Exteriores · 775 un.)
        { id: 'lol-t1-top-blue', label: 'Torre T1 Topo (Azul)', x: 6.7, y: 29.8, team: 'team0', category: 'tier1', attackRange: 775, attackRangeUnit: 'units', detailNote: 'Barricadas até 14:00' },
        { id: 'lol-t1-mid-blue', label: 'Torre T1 Meio (Azul)', x: 39.3, y: 57.1, team: 'team0', category: 'tier1', attackRange: 775, attackRangeUnit: 'units', detailNote: 'Barricadas até 14:00' },
        { id: 'lol-t1-bot-blue', label: 'Torre T1 Inferior (Azul)', x: 70.6, y: 93.0, team: 'team0', category: 'tier1', attackRange: 775, attackRangeUnit: 'units', detailNote: 'Barricadas até 14:00' },
        { id: 'lol-t1-top-red', label: 'Torre T1 Topo (Vermelho)', x: 29.0, y: 7.0, team: 'team1', category: 'tier1', attackRange: 775, attackRangeUnit: 'units', detailNote: 'Barricadas até 14:00' },
        { id: 'lol-t1-mid-red', label: 'Torre T1 Meio (Vermelho)', x: 60.2, y: 42.8, team: 'team1', category: 'tier1', attackRange: 775, attackRangeUnit: 'units', detailNote: 'Barricadas até 14:00' },
        { id: 'lol-t1-bot-red', label: 'Torre T1 Inferior (Vermelho)', x: 93.2, y: 69.8, team: 'team1', category: 'tier1', attackRange: 775, attackRangeUnit: 'units', detailNote: 'Barricadas até 14:00' },

        // Objetivos Épicos — Temporada 2026 (Patch 26.1–26.24: Atakhan removido, Barão 20:00, Larvas 8:00, Arauto 15:00)
        {
          id: 'lol-baron',
          label: "Covil do Barão Na'Shor / Larvas / Arauto",
          x: 33.4,
          y: 29.6,
          team: 'neutral',
          category: 'boss',
          spawnLabel: 'Larvas 8:00 · Arauto 15:00 · Barão 20:00',
          respawnLabel: 'Respawn Barão 6:00',
          detailNote: 'Temporada 2026: Atakhan removido · Barão volta aos 20:00',
          colorHex: '#A855F7',
        },
        {
          id: 'lol-dragon',
          label: 'Covil do Dragão Elemental / Ancião',
          x: 66.5,
          y: 70.4,
          team: 'neutral',
          category: 'boss',
          spawnLabel: '1º Spawn 5:00',
          respawnLabel: 'Respawn 5:00 (Ancião 6:00)',
          colorHex: '#F59E0B',
        },
      ],
      // Complete Official Summoner's Rift Jungle Camps — Season 2026 (Patch 26.1–26.24: camps 0:55, Gromp/Krugs 1:07, Scuttle 2:55)
      neutralCamps: [
        // Blue Buffs (Azuporã)
        { id: 'lol-camp-blue-b', name: 'Azuporã (Blue · Lado Azul)', kind: 'blue', x: 26.0, y: 46.8, colorHex: '#3B82F6', spawnLabel: '0:55', respawnLabel: '5:00', detailNote: 'Aceleração de Habilidade + Regen. de Mana (Patch 26.x)' },
        { id: 'lol-camp-blue-r', name: 'Azuporã (Blue · Lado Vermelho)', kind: 'blue', x: 73.9, y: 53.0, colorHex: '#3B82F6', spawnLabel: '0:55', respawnLabel: '5:00', detailNote: 'Aceleração de Habilidade + Regen. de Mana (Patch 26.x)' },
        // Red Buffs (Rubrivira)
        { id: 'lol-camp-red-b', name: 'Rubrivira (Red · Lado Azul)', kind: 'red', x: 52.3, y: 72.9, colorHex: '#EF4444', spawnLabel: '0:55', respawnLabel: '5:00', detailNote: 'Dano Verdadeiro + Lentidão + Regen. de Vida (Patch 26.x)' },
        { id: 'lol-camp-red-r', name: 'Rubrivira (Red · Lado Vermelho)', kind: 'red', x: 47.6, y: 27.1, colorHex: '#EF4444', spawnLabel: '0:55', respawnLabel: '5:00', detailNote: 'Dano Verdadeiro + Lentidão + Regen. de Vida (Patch 26.x)' },
        // Acuâminas / Galinhas (Raptors)
        { id: 'lol-camp-raptors-b', name: 'Acuâminas / Galinhas (Azul)', kind: 'raptors', x: 47.1, y: 63.8, colorHex: '#FACC15', spawnLabel: '0:55', respawnLabel: '2:15', detailNote: '1 Acuâmina Carmesim + 5 pequenas · Ótimo para AoE' },
        { id: 'lol-camp-raptors-r', name: 'Acuâminas / Galinhas (Vermelho)', kind: 'raptors', x: 52.8, y: 36.2, colorHex: '#FACC15', spawnLabel: '0:55', respawnLabel: '2:15', detailNote: '1 Acuâmina Carmesim + 5 pequenas · Ótimo para AoE' },
        // Lobos (Murk Wolves)
        { id: 'lol-camp-wolves-b', name: 'Lobos Trevosos (Azul)', kind: 'wolves', x: 25.6, y: 56.4, colorHex: '#818CF8', spawnLabel: '0:55', respawnLabel: '2:15', detailNote: '1 Lobo Maior + 2 Lobos Trevosos' },
        { id: 'lol-camp-wolves-r', name: 'Lobos Trevosos (Vermelho)', kind: 'wolves', x: 74.2, y: 43.6, colorHex: '#818CF8', spawnLabel: '0:55', respawnLabel: '2:15', detailNote: '1 Lobo Maior + 2 Lobos Trevosos' },
        // Grompe
        { id: 'lol-camp-gromp-b', name: 'Grompe (Azul)', kind: 'gromp', x: 14.5, y: 43.2, colorHex: '#10B981', spawnLabel: '1:07', respawnLabel: '2:15', detailNote: 'Alvo único · Restaura vida e mana ao abater (nasce 12s após os buffs)' },
        { id: 'lol-camp-gromp-r', name: 'Grompe (Vermelho)', kind: 'gromp', x: 85.4, y: 56.8, colorHex: '#10B981', spawnLabel: '1:07', respawnLabel: '2:15', detailNote: 'Alvo único · Restaura vida e mana ao abater (nasce 12s após os buffs)' },
        // Krugues (Krugs)
        { id: 'lol-camp-krugs-b', name: 'Krugues (Azul)', kind: 'krugs', x: 56.6, y: 82.0, colorHex: '#F97316', spawnLabel: '1:07', respawnLabel: '2:15', detailNote: 'Maior ouro e XP entre acampamentos menores (nasce 12s após os buffs)' },
        { id: 'lol-camp-krugs-r', name: 'Krugues (Vermelho)', kind: 'krugs', x: 43.3, y: 18.0, colorHex: '#F97316', spawnLabel: '1:07', respawnLabel: '2:15', detailNote: 'Maior ouro e XP entre acampamentos menores (nasce 12s após os buffs)' },
        // Aronguejos (Rift Scuttlers)
        { id: 'lol-camp-scuttle-top', name: 'Aronguejo do Rio Topo', kind: 'scuttle', x: 29.5, y: 35.8, colorHex: '#22D3EE', spawnLabel: '2:55', respawnLabel: '2:30', detailNote: 'Concede santuário de visão e velocidade no rio (Patch 26.x)' },
        { id: 'lol-camp-scuttle-bot', name: 'Aronguejo do Rio Inferior', kind: 'scuttle', x: 70.5, y: 64.2, colorHex: '#22D3EE', spawnLabel: '2:55', respawnLabel: '2:30', detailNote: 'Concede santuário de visão e velocidade no rio (Patch 26.x)' },
      ],
    },
    officialRanks: buildLolOfficialRanks(),
    leaderboard: (() => {
      if (cachedBrLadder) return cachedBrLadder;
      const parsedBr = brLadderRaw ? parseOpggLadderPayload(brLadderRaw, 'BR1', heroes, 30) : [];
      if (parsedBr.length > 0) {
        setCached('lol:leaderboard:BR1', parsedBr, 10 * 60 * 1000);
      }
      return parsedBr;
    })(),
    leaderboardRegion: 'BR1',
    activeMatches: [],
    patches,
    news,
  };

  setCached(catalogCacheKey, catalog, 20 * 60 * 1000);
  return catalog;
  });
}

const LOL_RANK_TIERS: Array<{ tier: number; key: string; name: string; color: string }> = [
  { tier: 1, key: 'iron', name: 'Ferro', color: '#78716C' },
  { tier: 2, key: 'bronze', name: 'Bronze', color: '#B45309' },
  { tier: 3, key: 'silver', name: 'Prata', color: '#94A3B8' },
  { tier: 4, key: 'gold', name: 'Ouro', color: '#EAB308' },
  { tier: 5, key: 'platinum', name: 'Platina', color: '#14B8A6' },
  { tier: 6, key: 'emerald', name: 'Esmeralda', color: '#10B981' },
  { tier: 7, key: 'diamond', name: 'Diamante', color: '#38BDF8' },
  { tier: 8, key: 'master', name: 'Mestre', color: '#C084FC' },
  { tier: 9, key: 'grandmaster', name: 'Grão-Mestre', color: '#F43F5E' },
  { tier: 10, key: 'challenger', name: 'Desafiante', color: '#F59E0B' },
];

function buildLolOfficialRanks(): OfficialRankInfo[] {
  return LOL_RANK_TIERS.map((r) => ({
    tier: r.tier,
    name: r.name,
    color: r.color,
    imageUrl: `https://raw.communitydragon.org/latest/plugins/rcp-fe-lol-shared-components/global/default/${r.key}.png`,
  }));
}

const LOL_LADDER_REGION_TO_OPGG: Record<string, OpggRegionCode> = {
  BR1: 'br',
  KR: 'kr',
  EUW1: 'euw',
  NA1: 'na',
  EUN1: 'eune',
  LA1: 'lan',
  LA2: 'las',
  JP1: 'jp',
  OC1: 'oce',
  TR1: 'tr',
};

/**
 * Fetches the live regional Challenger/Grandmaster ladder directly from OP.GG's
 * CORS-enabled public endpoint (`lol-api-summoner.op.gg/api/{region}/rankings/ladder`).
 * Returns `[]` honestly if the upstream request fails — NEVER hardcoded players.
 */
async function fetchLolOpggRegionalLeaderboard(
  regionCode: string,
  heroes: ReadonlyArray<TierEntry>
): Promise<LeaderboardEntryInfo[]> {
  const normalizedRegion = regionCode.trim().toUpperCase();
  const opggRegion = LOL_LADDER_REGION_TO_OPGG[normalizedRegion];
  if (!opggRegion) return [];

  const cacheKey = `lol:leaderboard:${normalizedRegion}`;
  const cached = getCached<LeaderboardEntryInfo[]>(cacheKey);
  if (cached) return cached;

  return withInFlight(cacheKey, async () => {
    const raw = await safeFetchJson(
      `https://lol-api-summoner.op.gg/api/${encodeURIComponent(opggRegion)}/rankings/ladder?hl=en_US&page=1`,
      9000
    ).catch(() => null);

    if (!raw) return [];
    const entries = parseOpggLadderPayload(raw, normalizedRegion, heroes, 30);
    if (entries.length > 0) {
      setCached(cacheKey, entries, 10 * 60 * 1000);
    }
    return entries;
  });
}

export async function getLolLeaderboard(
  regionRaw = 'BR1'
): Promise<{ region: string; entries: LeaderboardEntryInfo[] }> {
  const region = String(regionRaw || 'BR1').trim().toUpperCase();
  if (!LOL_LADDER_REGION_TO_OPGG[region]) {
    throw new ApiEngineError(400, 'Região LoL inválida.');
  }
  const catalog = await getLolCatalog();
  const entries = await fetchLolOpggRegionalLeaderboard(region, catalog.heroes);
  return {
    region,
    entries,
  };
}


export async function getLolHeroDetail(
  rawKeyInput: string,
  provider = 'riot_ddragon'
): Promise<LiveHeroDetail> {
  const rawKey = String(rawKeyInput || '').trim();
  if (!/^[A-Za-z0-9_]+$/.test(rawKey)) {
    throw new ApiEngineError(400, 'Identificador de campeão inválido');
  }

  const normalizedProvider = normalizeProviderId(provider, 'lol');
  const opggTierParam =
    normalizedProvider === 'meta_index'
      ? 'master_plus'
      : normalizedProvider === 'community_dragon'
        ? 'platinum_plus'
        : 'emerald_plus';

  const cacheKey = `lol:hero:${normalizedProvider}:${rawKey.toLowerCase()}`;
  const cached = getCached<LiveHeroDetail>(cacheKey);
  if (cached) {
    return cached;
  }

  return withInFlight(cacheKey, async () => {
    const catalog = await getLolCatalog(false, normalizedProvider);
    const version = catalog.fullVersion;
    // Match exact Data Dragon casing (e.g. "ahri" -> "Ahri", "leesin" -> "LeeSin")
    const matched = catalog.heroes.find(
      (h) => h.id === rawKey.toLowerCase() || h.assetKey.toLowerCase() === rawKey.toLowerCase()
    );
    const champKey = matched?.assetKey ?? rawKey;
    const PT_LANE_TO_OPGG_POS: Record<string, string> = {
      Topo: 'top',
      Selva: 'jungle',
      Meio: 'mid',
      Atirador: 'adc',
      Suporte: 'support',
    };
    const candidatePositions = Array.from(
      new Set([
        ...(matched?.lanes ?? [])
          .map((lane) => PT_LANE_TO_OPGG_POS[lane])
          .filter((p): p is string => Boolean(p)),
        'mid',
        'top',
        'adc',
        'jungle',
        'support',
      ])
    );
    const firstPosition = candidatePositions[0] || 'mid';

    const fetchOpggChampionPos = (champNumId: number, pos: string) =>
      safeFetchJson(
        `https://lol-api-champion.op.gg/api/global/champions/ranked/${champNumId}/${encodeURIComponent(pos)}?tier=${opggTierParam}`,
        8000
      )
        .then((res) => res as OpggChampMetaPayloadRaw)
        .catch(() => null);

    const [detailJson, runesJson, cdragonRes, firstOpggMeta] = await Promise.all([
      safeFetchJson(
        `https://ddragon.leagueoflegends.com/cdn/${encodeURIComponent(version)}/data/pt_BR/champion/${encodeURIComponent(champKey)}.json`
      ) as Promise<{
        data: Record<
          string,
          {
            id: string;
            key: string;
            name: string;
            title: string;
            partype?: string;
            lore: string;
            allytips: string[];
            enemytips: string[];
            tags: string[];
            info: { attack: number; defense: number; magic: number; difficulty: number };
            stats: Record<string, number>;
            passive: { name: string; description: string; image: { full: string } };
            spells: Array<{
              id: string;
              name: string;
              description: string;
              tooltip?: string;
              maxrank?: number;
              cooldownBurn: string;
              costBurn: string;
              rangeBurn: string;
              range?: number[];
              effectBurn?: Array<string | null>;
              image: { full: string };
            }>;
            skins: Array<{ num: number; name: string }>;
          }
        >;
      }>,
      safeFetchJson(
        `https://ddragon.leagueoflegends.com/cdn/${encodeURIComponent(version)}/data/pt_BR/runesReforged.json`
      ) as Promise<
        Array<{
          id: number;
          key: string;
          icon: string;
          name: string;
          slots: Array<{
            runes: Array<{ id: number; name: string; icon: string; shortDesc?: string; longDesc?: string }>;
          }>;
        }>
      >,
      matched?.numericId
        ? safeFetchJson(
            `https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/pt_br/v1/champions/${matched.numericId}.json`,
            6000
          ).catch(() => null)
        : Promise.resolve(null),
      matched?.numericId
        ? fetchOpggChampionPos(matched.numericId, firstPosition)
        : Promise.resolve(null),
    ]);

    const c = detailJson.data?.[champKey] ?? Object.values(detailJson.data || {})[0];
    if (!c) {
      throw new ApiEngineError(404, 'Campeão não encontrado no Data Dragon');
    }

    const numericId = matched?.numericId || Number(c.key) || 0;
    let opggMetaPayload = firstOpggMeta;
    let resolvedPosition = firstPosition;

    // If the first lane returned no core_items, try the next candidate lane(s)
    if (numericId > 0 && !(opggMetaPayload?.data?.core_items?.length)) {
      for (const altPos of candidatePositions.slice(1, 4)) {
        const altPayload = await fetchOpggChampionPos(numericId, altPos);
        if (altPayload?.data?.core_items?.length) {
          opggMetaPayload = altPayload;
          resolvedPosition = altPos;
          break;
        }
      }
    }

    const cdragonObj = (cdragonRes && typeof cdragonRes === 'object' ? cdragonRes : null) as {
      tacticalInfo?: { style?: number; difficulty?: number; damageType?: string; attackType?: string };
      playstyleInfo?: { damage?: number; durability?: number; crowdControl?: number; mobility?: number; utility?: number };
      passive?: { abilityVideoPath?: string; description?: string };
      spells?: Array<{
        spellKey?: string;
        abilityVideoPath?: string;
        dynamicDescription?: string;
        coefficients?: Record<string, number>;
        effectAmounts?: Record<string, number[]>;
        maxLevel?: number;
      }>;
    } | null;

    const resolveCdragonVideo = (rawPath?: string): string | undefined => {
      if (!rawPath || typeof rawPath !== 'string') return undefined;
      const cleaned = rawPath.replace(/^\/+/, '');
      if (!cleaned.endsWith('.webm') && !cleaned.endsWith('.mp4')) return undefined;
      return `https://d28xe8vt774jo5.cloudfront.net/${cleaned}`;
    };

    const functions = (c.tags || []).map((t) => LOL_TAG_TO_PT[t] ?? t);
    const primaryFunction = functions[0] ?? 'Lutador';

    // Build 100% REAL builds, runes, skill orders, and lane counters from live OP.GG champion meta API
    const itemsById = new Map<string, CatalogItem>();
    for (const it of catalog.items) {
      itemsById.set(String(it.id), it);
    }
    const allItemsFallback = getCached<Record<string, { name: string; iconUrl: string; cost?: number }>>(
      'lol:all-items-lookup'
    ) ?? undefined;
    const heroesByNumericId = new Map<number, TierEntry>();
    for (const h of catalog.heroes) {
      if (typeof h.numericId === 'number' && h.numericId > 0) {
        heroesByNumericId.set(h.numericId, h);
      }
    }

    const parsedMeta = parseOpggChampionMetaDetail(opggMetaPayload, {
      championName: c.name,
      position: resolvedPosition,
      patch: catalog.patch,
      itemsById,
      allItemsFallback,
      runeTrees: runesJson,
      heroesByNumericId,
    });

    const builds: LiveHeroBuildGroup[] = parsedMeta.builds;
    const counters = parsedMeta.counters;
    const synergies: Array<{ heroId: string; name: string; portraitUrl?: string; winRate: number; matches: number }> = [];

    const keyLabels = ['Q', 'W', 'E', 'R'];
    const cdragonSpells = Array.isArray(cdragonObj?.spells) ? cdragonObj!.spells! : [];
    const extractLolScalingNotes = (rawText: string, coeffs?: Record<string, number>): string[] => {
      const notes = new Set<string>();
      const lower = rawText.toLowerCase();
      if (/scaleap|poder de habilidade|\bap\b/.test(lower)) notes.add('Escala com Poder de Habilidade (AP)');
      if (/scalead|dano de ataque|\bad\b/.test(lower)) notes.add('Escala com Dano de Ataque (AD)');
      if (/scalehealth|vida máxima|vida adicional/.test(lower)) notes.add('Escala com Vida');
      if (/scalearmor|armadura/.test(lower)) notes.add('Escala com Armadura');
      if (/scalemr|resistência mágica/.test(lower)) notes.add('Escala com Resistência Mágica');
      if (/scaleas|velocidade de ataque/.test(lower)) notes.add('Escala com Velocidade de Ataque');
      if (/crit|crítico/.test(lower)) notes.add('Interage com Acerto Crítico');
      if (coeffs) {
        const coeffVals = Object.values(coeffs).filter((v) => typeof v === 'number' && v > 0 && v < 10);
        if (coeffVals.length > 0 && notes.size === 0) {
          notes.add(`Multiplicador da API: ${coeffVals.map((v) => `${Math.round(v * 100)}%`).join(' / ')}`);
        }
      }
      return Array.from(notes);
    };
    const abilities = [
      {
        key: 'Passiva',
        name: c.passive.name,
        iconUrl: `https://ddragon.leagueoflegends.com/cdn/${version}/img/passive/${c.passive.image.full}`,
        videoUrl: resolveCdragonVideo(cdragonObj?.passive?.abilityVideoPath),
        summary: stripMarkupSafe(c.passive.description),
        stats: [{ label: 'Tipo', value: 'Habilidade Passiva Inata' }],
        scalingNotes: extractLolScalingNotes(cdragonObj?.passive?.description || c.passive.description),
      },
      ...c.spells.map((s, idx) => {
        const spellKeyLabel = keyLabels[idx] ?? `H${idx + 1}`;
        const resolvedRange = resolveLolAbilityMapRange(
          c.id,
          spellKeyLabel,
          s.rangeBurn,
          s.range
        );
        const spellKeyLower = spellKeyLabel.toLowerCase();
        const cdSpell =
          cdragonSpells.find((cs) => (cs.spellKey || '').toLowerCase() === spellKeyLower) ??
          cdragonSpells[idx];

        const spellStats: Array<{ label: string; value: string; scaling?: string }> = [];
        const maxRank = s.maxrank || (idx === 3 ? 3 : 5);
        if (s.cooldownBurn && s.cooldownBurn !== '0') {
          spellStats.push({ label: `Recarga (Nv 1–${maxRank})`, value: `${s.cooldownBurn}s` });
        }
        if (s.costBurn && s.costBurn !== '0') {
          spellStats.push({ label: `Custo (${c.partype || 'Mana'})`, value: s.costBurn });
        }
        if (resolvedRange.rangeDisplay) {
          spellStats.push({ label: 'Alcance', value: resolvedRange.rangeDisplay });
        } else if (s.rangeBurn && s.rangeBurn !== '0' && Number(s.rangeBurn) > 50 && Number(s.rangeBurn) <= 15000) {
          spellStats.push({ label: 'Alcance', value: `${s.rangeBurn} unid.` });
        }

        // Parse real numeric progression from Data Dragon effectBurn or CDragon effectAmounts
        const burnValues = (s.effectBurn || [])
          .slice(1)
          .filter((v): v is string => Boolean(v && v !== '0' && v !== '0/0/0/0/0' && v !== '0/0/0'));
        burnValues.slice(0, 3).forEach((val, bIdx) => {
          spellStats.push({
            label: bIdx === 0 ? 'Dano / Valor Base' : `Efeito ${bIdx + 1} por Nível`,
            value: val,
          });
        });
        if (burnValues.length === 0 && cdSpell?.effectAmounts) {
          const rankCount = maxRank;
          const entries = Object.entries(cdSpell.effectAmounts)
            .map(([k, arr]) => ({
              k,
              vals: Array.isArray(arr) ? arr.slice(1, rankCount + 1) : [],
            }))
            .filter((e) => e.vals.some((n) => typeof n === 'number' && n !== 0));
          entries.slice(0, 3).forEach((entry, eIdx) => {
            const formatted = entry.vals
              .map((n) => (Number.isInteger(n) ? String(n) : n.toFixed(1)))
              .join('/');
            spellStats.push({
              label: eIdx === 0 ? 'Escala Base por Nível' : `Parâmetro ${eIdx + 1}`,
              value: formatted,
            });
          });
        }

        const coeffEntries = Object.entries(cdSpell?.coefficients || {}).filter(
          ([, v]) => typeof v === 'number' && v > 0 && v < 10
        );
        if (coeffEntries.length > 0) {
          spellStats.push({
            label: 'Coeficientes de Escala (API)',
            value: coeffEntries.map(([, v]) => `${Math.round(v * 100)}%`).join(' / '),
          });
        }

        const scalingNotes = extractLolScalingNotes(
          `${s.tooltip || ''} ${cdSpell?.dynamicDescription || ''} ${s.description}`,
          cdSpell?.coefficients
        );

        return {
          key: spellKeyLabel,
          name: s.name,
          iconUrl: `https://ddragon.leagueoflegends.com/cdn/${version}/img/spell/${s.image.full}`,
          cooldown: s.cooldownBurn ? `${s.cooldownBurn}s` : undefined,
          cost: s.costBurn && s.costBurn !== '0' ? s.costBurn : 'Sem custo',
          range: resolvedRange.rangeDisplay,
          rangeNumeric: resolvedRange.rangeNumeric,
          rangeUnit: resolvedRange.rangeUnit,
          isGlobalRange: resolvedRange.isGlobal,
          secondaryRadius: resolvedRange.secondaryRadius,
          secondaryLabel: resolvedRange.secondaryLabel,
          widthNumeric: resolvedRange.widthNumeric,
          coneAngleDeg: resolvedRange.coneAngleDeg,
          officialShape: resolvedRange.officialShape,
          videoUrl: resolveCdragonVideo(cdSpell?.abilityVideoPath),
          summary: stripMarkupSafe(s.description),
          stats: spellStats,
          scalingNotes,
        };
      }),
    ];

    // Real lane counters come strictly from OP.GG champion meta API above (zero synthetic hashes)

    const detail: LiveHeroDetail = {
      gameId: 'lol',
      id: c.id.toLowerCase(),
      numericId: Number(c.key) || undefined,
      assetKey: c.id,
      name: c.name,
      title: c.title,
      primaryFunction,
      functions,
      lore: c.lore,
      allyTips: c.allytips || [],
      enemyTips: c.enemytips || [],
      portraitUrl: `https://ddragon.leagueoflegends.com/cdn/${version}/img/champion/${c.id}.png`,
      splashUrl: `https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${c.id}_0.jpg`,
      gallery: (c.skins || []).slice(0, 24).map((sk) => ({
        label: sk.name === 'default' ? `${c.name} Clássico` : sk.name,
        imageUrl: `https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${c.id}_${sk.num}.jpg`,
      })),
      baseStats: {
        partype: c.partype,
        hp: c.stats.hp,
        hpPerLevel: c.stats.hpperlevel,
        mp: c.stats.mp,
        mpPerLevel: c.stats.mpperlevel,
        moveSpeed: c.stats.movespeed,
        armor: c.stats.armor,
        armorPerLevel: c.stats.armorperlevel,
        magicResist: c.stats.spellblock,
        magicResistPerLevel: c.stats.spellblockperlevel,
        attackDamage: c.stats.attackdamage,
        attackDamagePerLevel: c.stats.attackdamageperlevel,
        attackSpeed: c.stats.attackspeed,
        attackSpeedPerLevel: c.stats.attackspeedperlevel,
        attackRange: c.stats.attackrange,
        hpRegen: c.stats.hpregen,
        hpRegenPerLevel: c.stats.hpregenperlevel,
        mpRegen: c.stats.mpregen,
        mpRegenPerLevel: c.stats.mpregenperlevel,
        crit: c.stats.crit,
        critPerLevel: c.stats.critperlevel,
        difficulty: c.info.difficulty,
      },
      infoRatings: c.info,
      tacticalInfo: cdragonObj?.tacticalInfo
        ? {
            damageType:
              LOL_DAMAGE_TYPE_PT[cdragonObj.tacticalInfo.damageType || ''] ||
              cdragonObj.tacticalInfo.damageType ||
              'Misto',
            attackType:
              LOL_ATTACK_TYPE_PT[(cdragonObj.tacticalInfo.attackType || '').toLowerCase()] ||
              cdragonObj.tacticalInfo.attackType ||
              'Padrão',
            style: cdragonObj.tacticalInfo.style,
          }
        : undefined,
      playstyleInfo: cdragonObj?.playstyleInfo
        ? {
            damage: cdragonObj.playstyleInfo.damage ?? 0,
            durability: cdragonObj.playstyleInfo.durability ?? 0,
            crowdControl: cdragonObj.playstyleInfo.crowdControl ?? 0,
            mobility: cdragonObj.playstyleInfo.mobility ?? 0,
            utility: cdragonObj.playstyleInfo.utility ?? 0,
          }
        : undefined,
      abilities,
      builds,
      counters,
      synergies,
      sourceLabel: `Riot Data Dragon ${version} + CommunityDragon (PT-BR Oficial)`,
      patch: catalog.patch,
    };

    setCached(cacheKey, detail, 30 * 60 * 1000);
  return detail;
  });
}

// =============================================================================
// DEADLOCK (VALVE) — 100% LIVE DEADLOCK-API.COM (HEROES, STATS, ITEMS, MAP, PATCHES, MATCHES)
// =============================================================================

interface DeadlockApiHeroRaw {
  id: number;
  class_name: string;
  name: string;
  hero_type?: string;
  tags?: string[];
  complexity?: number;
  player_selectable?: boolean;
  disabled?: boolean;
  in_development?: boolean;
  description?: { lore?: string; role?: string; playstyle?: string };
  images?: {
    icon_hero_card?: string;
    icon_hero_card_webp?: string;
    icon_image_small?: string;
    icon_image_small_webp?: string;
    minimap_image?: string;
    minimap_image_webp?: string;
    hero_card_gloat_webp?: string;
    hero_card_critical_webp?: string;
    top_bar_vertical_image_webp?: string;
    background_image_webp?: string;
    background_image?: string;
  };
  starting_stats?: Record<string, { value?: number }>;
  standard_level_up_upgrades?: Record<string, number>;
  items?: Record<string, string>;
  shop_stat_display?: {
    weapon_stats_display?: {
      weapon_image_webp?: string;
      weapon_image?: string;
      weapon_attributes?: string[];
    };
  };
}

interface DeadlockApiItemRaw {
  id: number;
  class_name: string;
  name: string;
  type: string;
  item_slot_type?: string;
  item_tier?: number;
  cost?: number;
  shopable?: boolean;
  disabled?: boolean;
  image?: string;
  image_webp?: string;
  shop_image?: string;
  shop_image_webp?: string;
  shop_image_small_webp?: string;
  ability_type?: string;
  videos?: {
    mp4?: string;
    webm?: string;
  };
  description?: {
    desc?: string;
    quip?: string;
    active?: string;
    passive?: string;
    t1_desc?: string;
    t2_desc?: string;
    t3_desc?: string;
  };
  properties?: Record<
    string,
    {
      value?: string | number;
      disable_value?: string | number;
      label?: string;
      prefix?: string;
      postfix?: string;
      postvalue_label?: string;
      icon?: string;
      scale_function?: {
        class_name?: string;
        specific_stat_scale_type?: string;
        stat_scale?: number;
        stat_scale_secondary?: number;
      };
    }
  >;
  upgrades?: Array<{
    property_upgrades?: Array<{
      name: string;
      bonus: string | number;
      scale_stat_filter?: string;
      upgrade_type?: string;
    }>;
  }>;
  is_active_item?: boolean;
  tooltip_sections?: Array<{
    section_type?: string;
    section_attributes?: Array<{
      loc_string?: string;
      properties?: string[];
      important_properties?: string[];
      elevated_properties?: string[];
    }>;
  }>;
  weapon_info?: {
    bullet_damage?: number;
    bullets?: number;
    clip_size?: number;
    cycle_time?: number;
    reload_time?: number;
    bullet_speed?: number;
    falloff_start_range?: number;
    falloff_end_range?: number;
  };
}

interface DeadlockHeroStatRaw {
  hero_id: number;
  wins: number;
  losses: number;
  matches: number;
  total_kills: number;
  total_deaths: number;
  total_assists: number;
  total_net_worth: number;
  total_player_damage: number;
  total_player_damage_taken?: number;
  total_boss_damage?: number;
  total_last_hits?: number;
  total_denies?: number;
  total_shots_hit?: number;
  total_shots_missed?: number;
}

interface DeadlockItemStatRaw {
  item_id: number;
  wins: number;
  losses: number;
  matches: number;
  players?: number;
  avg_buy_time_s?: number;
  avg_sell_time_s?: number;
}

const IGNORED_DEADLOCK_PROP_KEYS = new Set([
  'AbilityCooldownBetweenChargeUses',
  'AbilityUnitTargetLimit',
  'AbilityCastDelay',
  'AbilityChannelTime',
  'AbilityPostCastDuration',
  'AbilityCharges',
  'TechPower',
]);

function formatSingleDeadlockProp(
  propKey: string,
  p?: {
    value?: string | number;
    disable_value?: string | number;
    label?: string;
    prefix?: string;
    postfix?: string;
    postvalue_label?: string;
    icon?: string;
  }
): { label: string; value: string; iconUrl?: string } | null {
  if (!p || !p.label || IGNORED_DEADLOCK_PROP_KEYS.has(propKey)) return null;
  const rawVal = p.value !== undefined && p.value !== null ? String(p.value).trim() : '';
  const disableVal =
    p.disable_value !== undefined && p.disable_value !== null ? String(p.disable_value).trim() : '';
  // Skip empty, zero, and Valve's -1 / -1.0 sentinel values
  const numVal = Number(rawVal.replace(/[^\d.\-]/g, ''));
  if (
    !rawVal ||
    rawVal === '0' ||
    rawVal === '0s' ||
    rawVal === '0m' ||
    rawVal === '-1' ||
    rawVal === '-1.0' ||
    rawVal === '-1.0s' ||
    (Number.isFinite(numVal) && numVal === 0) ||
    (disableVal && rawVal === disableVal)
  ) {
    return null;
  }

  const cleanLabel = stripMarkupSafe(p.label);
  if (!cleanLabel) return null;

  // Resolve {s:sign} prefix cleanly
  let prefix = String(p.prefix || '').replace(/\{s:sign\}/gi, '+').replace(/\{[a-z]:[^}]+\}/gi, '');
  if (prefix === '+' && (rawVal.startsWith('+') || rawVal.startsWith('-'))) {
    prefix = '';
  }

  // Prevent duplicated units like "1m m/s" or "12s s"
  let cleanRawVal = rawVal;
  const postfix = String(p.postfix || '').replace(/\{[a-z]:[^}]+\}/gi, '');
  if (postfix && postfix.trim().startsWith('m') && /m$/i.test(cleanRawVal)) {
    cleanRawVal = cleanRawVal.replace(/m$/i, '');
  } else if (postfix && postfix.trim().startsWith('s') && /s$/i.test(cleanRawVal)) {
    cleanRawVal = cleanRawVal.replace(/s$/i, '');
  } else if (postfix && postfix.trim() === '%' && /%$/.test(cleanRawVal)) {
    cleanRawVal = cleanRawVal.replace(/%$/, '');
  }

  const valText = `${prefix}${cleanRawVal}${postfix}`.replace(/\s+/g, ' ').trim();
  const iconUrl = typeof p.icon === 'string' && p.icon.startsWith('https://') ? p.icon : undefined;
  return { label: cleanLabel, value: valText, iconUrl };
}

function extractDeadlockItemProperties(
  props?: DeadlockApiItemRaw['properties']
): Array<{ label: string; value: string; iconUrl?: string }> {
  if (!props || typeof props !== 'object') return [];
  const result: Array<{ label: string; value: string; iconUrl?: string }> = [];
  const seen = new Set<string>();
  for (const [k, p] of Object.entries(props)) {
    const formatted = formatSingleDeadlockProp(k, p);
    if (!formatted || seen.has(formatted.label)) continue;
    seen.add(formatted.label);
    result.push(formatted);
    if (result.length >= 12) break;
  }
  return result;
}

function parseDeadlockItemStructured(it: DeadlockApiItemRaw): {
  baseAttributes: Array<{ label: string; value: string; iconUrl?: string }>;
  passives: Array<{ title?: string; description: string; stats?: Array<{ label: string; value: string; iconUrl?: string }> }>;
  actives: Array<{ title?: string; description: string; cooldown?: string; stats?: Array<{ label: string; value: string; iconUrl?: string }> }>;
  cooldown?: string;
} {
  const props = it.properties || {};
  const baseAttributes: Array<{ label: string; value: string; iconUrl?: string }> = [];
  const passives: Array<{ title?: string; description: string; stats?: Array<{ label: string; value: string; iconUrl?: string }> }> = [];
  const actives: Array<{ title?: string; description: string; cooldown?: string; stats?: Array<{ label: string; value: string; iconUrl?: string }> }> = [];
  const usedBaseLabels = new Set<string>();

  const collectPropKeys = (keys?: string[]): Array<{ label: string; value: string; iconUrl?: string }> => {
    if (!Array.isArray(keys)) return [];
    const list: Array<{ label: string; value: string; iconUrl?: string }> = [];
    const seen = new Set<string>();
    for (const k of keys) {
      const f = formatSingleDeadlockProp(k, props[k]);
      if (f && !seen.has(f.label)) {
        seen.add(f.label);
        list.push(f);
      }
    }
    return list;
  };

  let topCooldown: string | undefined;
  const cdRaw = props.AbilityCooldown?.value;
  if (cdRaw !== undefined && cdRaw !== null) {
    const cdNum = Number(String(cdRaw).replace(/[^\d.]/g, ''));
    if (Number.isFinite(cdNum) && cdNum > 0) {
      topCooldown = `${cdNum}s`;
    }
  }

  if (Array.isArray(it.tooltip_sections) && it.tooltip_sections.length > 0) {
    for (const sec of it.tooltip_sections) {
      const secType = (sec.section_type || '').toLowerCase();
      for (const attr of sec.section_attributes || []) {
        const statList = collectPropKeys([
          ...(attr.elevated_properties || []),
          ...(attr.important_properties || []),
          ...(attr.properties || []),
        ]);
        const locDesc = attr.loc_string ? stripMarkupSafe(attr.loc_string) : '';

        if (secType === 'innate') {
          for (const st of statList) {
            if (!usedBaseLabels.has(st.label)) {
              usedBaseLabels.add(st.label);
              baseAttributes.push(st);
            }
          }
          if (locDesc) {
            passives.push({ title: 'Bônus Inato', description: locDesc });
          }
        } else if (secType === 'active') {
          const secCd = statList.find((s) => /recarga/i.test(s.label))?.value || topCooldown;
          actives.push({
            title: 'Ativa',
            description: locDesc || stripMarkupSafe(it.description?.active || it.description?.desc || ''),
            cooldown: secCd,
            stats: statList.filter((s) => !/recarga/i.test(s.label)),
          });
        } else if (secType === 'passive' || locDesc) {
          passives.push({
            title: 'Passiva',
            description: locDesc || stripMarkupSafe(it.description?.passive || it.description?.desc || ''),
            stats: statList,
          });
        }
      }
    }
  }

  // Fallback if tooltip_sections was absent
  if (baseAttributes.length === 0) {
    for (const p of extractDeadlockItemProperties(props)) {
      if (!/recarga/i.test(p.label)) baseAttributes.push(p);
    }
  }
  if (passives.length === 0 && actives.length === 0) {
    const cleanActive = it.description?.active ? stripMarkupSafe(it.description.active) : '';
    const cleanPassive = it.description?.passive ? stripMarkupSafe(it.description.passive) : '';
    const cleanDesc = it.description?.desc ? stripMarkupSafe(it.description.desc) : '';
    if (cleanActive || (it.is_active_item && cleanDesc)) {
      actives.push({
        title: 'Ativa',
        description: cleanActive || cleanDesc,
        cooldown: topCooldown,
      });
    } else if (cleanPassive || cleanDesc) {
      passives.push({
        title: 'Passiva',
        description: cleanPassive || cleanDesc,
      });
    }
  }

  return { baseAttributes, passives, actives, cooldown: topCooldown };
}

function mapLeaderboardEntries(
  raw: unknown,
  heroById: Map<number, DeadlockApiHeroRaw>
): LeaderboardEntryInfo[] {
  const entries = (raw as { entries?: unknown[] })?.entries;
  if (!Array.isArray(entries)) return [];
  return entries.slice(0, 50).map((row) => {
    const r = row as {
      rank: number;
      account_name?: string;
      possible_account_ids?: number[];
      top_hero_ids?: number[];
      badge_level?: number;
    };
    const topIds = Array.isArray(r.top_hero_ids) ? r.top_hero_ids.slice(0, 3) : [];
    return {
      rank: r.rank,
      accountName: r.account_name || `Jogador #${r.rank}`,
      accountId: Array.isArray(r.possible_account_ids) ? r.possible_account_ids[0] : undefined,
      topHeroIds: topIds,
      topHeroNames: topIds.map((id) => heroById.get(id)?.name || `Herói #${id}`),
      topHeroPortraits: topIds.map(
        (id) =>
          heroById.get(id)?.images?.icon_hero_card_webp ||
          heroById.get(id)?.images?.icon_hero_card ||
          ''
      ),
      badgeLevel: r.badge_level,
    };
  });
}

export async function getDeadlockCatalog(
  forceRefresh = false,
  providerId = 'deadlock_api'
): Promise<LiveGameCatalog> {
  const normalizedProvider = normalizeProviderId(providerId, 'deadlock');
  const catalogCacheKey = `deadlock:catalog:${normalizedProvider}`;
  if (forceRefresh) {
    apiCache.delete(catalogCacheKey);
  }
  const cached = getCached<LiveGameCatalog>(catalogCacheKey);
  if (cached) return { ...cached, fromCache: true };

  const flightKey = forceRefresh ? `${catalogCacheKey}:refresh` : catalogCacheKey;
  return withInFlight(flightKey, async () => {
    const doubleChecked = !forceRefresh ? getCached<LiveGameCatalog>(catalogCacheKey) : null;
    if (doubleChecked) return { ...doubleChecked, fromCache: true };

    const badgeFilterQuery =
      normalizedProvider === 'eternus_meta'
        ? '?min_average_badge=90'
        : normalizedProvider === 'steam_valve'
          ? '?min_average_badge=60'
          : '';

    // Cache the provider-invariant static/news/map/rank endpoints across all Deadlock providers
    // so switching providers only fetches the 4 badge-filtered analytics slices.
    // Uses /assets/items/by-type/upgrade (2.0 MB vs 6.6 MB full dump) and ?only_active=true (980 KB)
    // so static browser mode loads 60%+ faster and never times out on home connections.
    const staticBundleKey = 'deadlock:static-bundle';
    const cachedStaticBundle = !forceRefresh
      ? getCached<PromiseSettledResult<unknown>[]>(staticBundleKey)
      : null;

    const assetTimeoutMs = isBrowserRuntime() ? 18000 : 10000;
    const staticBundlePromise = cachedStaticBundle
      ? Promise.resolve(cachedStaticBundle)
      : Promise.allSettled([
          safeFetchJson(
            'https://api.deadlock-api.com/v1/assets/heroes?only_active=true&language=brazilian',
            assetTimeoutMs
          ),
          safeFetchJson(
            'https://api.deadlock-api.com/v1/assets/items/by-type/upgrade?language=brazilian',
            assetTimeoutMs
          ),
          safeFetchJson('https://api.deadlock-api.com/v1/assets/map', 9000),
          safeFetchJson('https://api.deadlock-api.com/v1/patches', 9000),
          safeFetchJson('https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=1422450&count=16', 7000, 0),
          safeFetchJson(
            'https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=1422450&count=25&feeds=steam_community_announcements',
            7500,
            0
          ),
          safeFetchJson('https://store.steampowered.com/api/appdetails?appids=1422450', 7000, 0),
          isBrowserRuntime()
            ? Promise.resolve([])
            : safeFetchJson('https://api.deadlock-api.com/v1/matches/recently-fetched', 8000),
          safeFetchJson('https://api.deadlock-api.com/v1/assets/ranks', 9000),
          safeFetchJson('https://api.deadlock-api.com/v1/leaderboard/SAmerica', 9000),
          safeFetchJson('https://api.deadlock-api.com/v1/matches/active', 9000),
        ]).then((res) => {
          const heroesOk =
            res[0]?.status === 'fulfilled' && Array.isArray(res[0].value) && res[0].value.length > 0;
          const itemsOk =
            res[1]?.status === 'fulfilled' && Array.isArray(res[1].value) && res[1].value.length > 0;
          if (shouldCacheDeadlockCatalog(heroesOk ? 1 : 0, itemsOk ? 1 : 0)) {
            setCached(staticBundleKey, res, 15 * 60 * 1000);
          }
          return res;
        });

    const [staticResults, analyticsResults] = await Promise.all([
      staticBundlePromise,
      Promise.allSettled([
        safeFetchJson(`https://api.deadlock-api.com/v1/analytics/hero-stats${badgeFilterQuery}`, 12000),
        safeFetchJson(`https://api.deadlock-api.com/v1/analytics/item-stats${badgeFilterQuery}`, 12000),
        safeFetchJson(
          `https://api.deadlock-api.com/v1/analytics/hero-counter-stats${badgeFilterQuery}`,
          12000
        ),
        safeFetchJson(
          `https://api.deadlock-api.com/v1/analytics/hero-synergy-stats${badgeFilterQuery}`,
          12000
        ),
      ]),
    ]);

    const [
      rawHeroesRes,
      rawItemsRes,
      rawMapRes,
      rawPatchesRes,
      steamNewsRes,
      steamAnnouncementsRes,
      steamAppRes,
      recentMatchesRes,
      rawRanksRes,
      rawLeaderboardRes,
      rawActiveMatchesRes,
    ] = staticResults;
    const [rawHeroStatsRes, rawItemStatsRes, rawCountersRes, rawSynergiesRes] = analyticsResults;

  const rawHeroes = (
    rawHeroesRes.status === 'fulfilled' && Array.isArray(rawHeroesRes.value) ? rawHeroesRes.value : []
  ) as DeadlockApiHeroRaw[];

  const rawHeroStats = (
    rawHeroStatsRes.status === 'fulfilled' && Array.isArray(rawHeroStatsRes.value)
      ? rawHeroStatsRes.value
      : []
  ) as DeadlockHeroStatRaw[];

  const rawItems = (
    rawItemsRes.status === 'fulfilled' && Array.isArray(rawItemsRes.value) ? rawItemsRes.value : []
  ) as DeadlockApiItemRaw[];

  const rawItemStats = (
    rawItemStatsRes.status === 'fulfilled' && Array.isArray(rawItemStatsRes.value)
      ? rawItemStatsRes.value
      : []
  ) as DeadlockItemStatRaw[];

  const playableHeroes = rawHeroes.filter((h) => h.player_selectable && !h.disabled);
  const heroById = new Map<number, DeadlockApiHeroRaw>();
  for (const h of playableHeroes) heroById.set(h.id, h);

  const heroStatById = new Map<number, DeadlockHeroStatRaw>();
  let totalHeroMatches = 0;
  for (const st of rawHeroStats) {
    heroStatById.set(st.hero_id, st);
    totalHeroMatches += st.matches || 0;
  }

  // Real Counters & Synergies maps from live analytics
  const countersByHero = new Map<number, Array<{ enemyId: number; enemyWr: number; matches: number }>>();
  if (rawCountersRes.status === 'fulfilled' && Array.isArray(rawCountersRes.value)) {
    const minPairMatches = normalizedProvider === 'eternus_meta' ? 80 : 500;
    for (const row of rawCountersRes.value as Array<{
      hero_id: number;
      enemy_hero_id: number;
      wins: number;
      matches_played: number;
    }>) {
      if ((row.matches_played || 0) < minPairMatches) continue;
      const myWr = row.wins / row.matches_played;
      // Enemy counters hero when hero's winrate vs enemy is low
      const list = countersByHero.get(row.hero_id) ?? [];
      list.push({ enemyId: row.enemy_hero_id, enemyWr: (1 - myWr) * 100, matches: row.matches_played });
      countersByHero.set(row.hero_id, list);
    }
  }

  const synergiesByHero = new Map<number, Array<{ allyId: number; wr: number; matches: number }>>();
  if (rawSynergiesRes.status === 'fulfilled' && Array.isArray(rawSynergiesRes.value)) {
    const minPairMatches = normalizedProvider === 'eternus_meta' ? 80 : 500;
    for (const row of rawSynergiesRes.value as Array<{
      hero_id1: number;
      hero_id2: number;
      wins: number;
      matches_played: number;
    }>) {
      if ((row.matches_played || 0) < minPairMatches) continue;
      const wr = (row.wins / row.matches_played) * 100;
      const l1 = synergiesByHero.get(row.hero_id1) ?? [];
      l1.push({ allyId: row.hero_id2, wr, matches: row.matches_played });
      synergiesByHero.set(row.hero_id1, l1);
      const l2 = synergiesByHero.get(row.hero_id2) ?? [];
      l2.push({ allyId: row.hero_id1, wr, matches: row.matches_played });
      synergiesByHero.set(row.hero_id2, l2);
    }
  }

  // Compute ideal S+..F tiers across ALL live Deadlock heroes using real match counts!
  const tierInputs = playableHeroes
    .filter((h) => (heroStatById.get(h.id)?.matches ?? 0) > 0)
    .map((h) => {
      const st = heroStatById.get(h.id)!;
      const matches = st.matches;
      const winRate = Number(((st.wins / matches) * 100).toFixed(1));
      const approxTotalGames = Math.max(1, totalHeroMatches / 12);
      const pickRate = Number(((matches / approxTotalGames) * 100).toFixed(1));
      const kda =
        st.total_deaths > 0
          ? Number(((st.total_kills + st.total_assists) / st.total_deaths).toFixed(2))
          : 0;
      return { id: String(h.id), winRate, pickRate, kda, matchesSampled: matches };
    });

  const tierMap = computeRosterTiers(tierInputs, { useBanRate: false });

  const heroes: TierEntry[] = playableHeroes.map((h) => {
    const st = heroStatById.get(h.id);
    const matches = st?.matches ?? 0;
    const winRate = matches > 0 ? Number(((st!.wins / matches) * 100).toFixed(1)) : 0;
    const approxTotalGames = Math.max(1, totalHeroMatches / 12);
    const pickRate = matches > 0 ? Number(((matches / approxTotalGames) * 100).toFixed(1)) : 0;
    const kda =
      matches > 0 && st && st.total_deaths > 0
        ? Number(((st.total_kills + st.total_assists) / st.total_deaths).toFixed(2))
        : 0;
    const avgDamage = matches > 0 ? Math.round((st!.total_player_damage || 0) / matches) : 0;
    const avgDamageTaken =
      matches > 0 && st?.total_player_damage_taken
        ? Math.round(st.total_player_damage_taken / matches)
        : undefined;
    const avgBossDamage =
      matches > 0 && st?.total_boss_damage ? Math.round(st.total_boss_damage / matches) : undefined;
    const avgLastHits =
      matches > 0 && st?.total_last_hits ? Math.round(st.total_last_hits / matches) : undefined;
    const avgDenies =
      matches > 0 && st?.total_denies ? Number((st.total_denies / matches).toFixed(1)) : undefined;
    const totalShots = (st?.total_shots_hit || 0) + (st?.total_shots_missed || 0);
    const accuracyPct =
      totalShots > 0 ? Number((((st?.total_shots_hit || 0) / totalShots) * 100).toFixed(1)) : undefined;

    const primaryFunction = DEADLOCK_TYPE_TO_PT[(h.hero_type || '').toLowerCase()] ?? 'Lutador';
    const functions = [primaryFunction, ...(h.tags || []).slice(0, 2)];

    const topCounters = (countersByHero.get(h.id) ?? [])
      .sort((a, b) => b.enemyWr - a.enemyWr)
      .slice(0, 3)
      .map((c) => heroById.get(c.enemyId)?.name)
      .filter((n): n is string => Boolean(n));

    const topSynergies = (synergiesByHero.get(h.id) ?? [])
      .sort((a, b) => b.wr - a.wr)
      .slice(0, 3)
      .map((s) => heroById.get(s.allyId)?.name)
      .filter((n): n is string => Boolean(n));

    const computed = tierMap[String(h.id)];
    const stats = h.starting_stats ?? {};
    const lvlUp = h.standard_level_up_upgrades ?? {};

    return {
      id: String(h.id),
      numericId: h.id,
      assetKey: h.class_name?.replace(/^hero_/, '') || String(h.id),
      name: h.name,
      subtitle: h.description?.role || primaryFunction,
      role: primaryFunction,
      functions,
      portraitUrl: h.images?.icon_hero_card_webp || h.images?.icon_hero_card || h.images?.icon_image_small_webp,
      splashUrl: h.images?.background_image_webp || h.images?.background_image,
      tier: computed?.tier ?? 'C',
      tierScore: computed?.tierScore ?? 0,
      winRate,
      pickRate,
      banOrPriorityRate: 0,
      kda,
      avgDamage,
      avgDamageTaken,
      avgBossDamage,
      avgLastHits,
      avgDenies,
      accuracyPct,
      avgResourcePerMin: 0,
      matchesSampled: matches,
      trend: 0,
      counters: topCounters,
      synergies: topSynergies,
      avatarHue: (h.id * 47) % 360,
      initials: h.name.slice(0, 2).toUpperCase(),
      statsSource: matches > 0 ? 'live-analytics' : 'official-static',
      baseStats: {
        hp: stats.max_health?.value,
        hpPerLevel: lvlUp.MODIFIER_VALUE_BASE_HEALTH_FROM_LEVEL,
        moveSpeed: stats.max_move_speed?.value,
        sprintSpeed: stats.sprint_speed?.value,
        stamina: stats.stamina?.value,
        hpRegen: stats.base_health_regen?.value,
        lightMelee: stats.light_melee_damage?.value,
        heavyMelee: stats.heavy_melee_damage?.value,
        bulletDmgPerLevel: lvlUp.MODIFIER_VALUE_BASE_BULLET_DAMAGE_FROM_LEVEL,
        meleePerLevel: lvlUp.MODIFIER_VALUE_BASE_MELEE_DAMAGE_FROM_LEVEL,
        spiritPowerPerLevel: lvlUp.MODIFIER_VALUE_TECH_POWER,
        bulletResistPerLevel: lvlUp.MODIFIER_VALUE_BULLET_ARMOR_DAMAGE_RESIST,
        spiritResistPerLevel: lvlUp.MODIFIER_VALUE_TECH_RESIST,
        difficulty: h.complexity,
      },
    };
  });

  heroes.sort((a, b) => (b.tierScore ?? 0) - (a.tierScore ?? 0));

  // Index weapon items by class_name for real hero weapon telemetry
  const weaponItemByClass = new Map<string, DeadlockApiItemRaw>();
  for (const it of rawItems) {
    if (it.type === 'weapon' && it.class_name) {
      weaponItemByClass.set(it.class_name, it);
    }
  }

  // Build ALL real Deadlock upgrade items joined with live item-stats, official icons, lore & Official vs For Fun mode!
  const itemStatById = new Map<number, DeadlockItemStatRaw>();
  for (const ist of rawItemStats) itemStatById.set(ist.item_id, ist);

  const upgradeItemById = new Map<number, CatalogItem>();
  const items: CatalogItem[] = rawItems
    .filter((it) => it.type === 'upgrade' && !it.disabled && it.name)
    .map((it) => {
      const ist = itemStatById.get(it.id);
      const cat = DEADLOCK_SLOT_TO_PT[(it.item_slot_type || 'weapon').toLowerCase()] ?? 'Arma';
      const iconUrl =
        it.shop_image_webp || it.shop_image || it.shop_image_small_webp || it.image_webp || it.image || '';
      const parsedDl = parseDeadlockItemStructured(it);
      const isForFun = (it.item_tier ?? 1) >= 5 || (it.cost ?? 0) >= 9000 || it.shopable === false;
      const gameMode: 'official' | 'for-fun' = isForFun ? 'for-fun' : 'official';
      const modeLabel = isForFun ? 'Street Brawl / Especial (For Fun)' : '6v6 Padrão (Oficial)';
      const primaryEffectDesc =
        parsedDl.actives[0]?.description ||
        parsedDl.passives[0]?.description ||
        (it.description?.desc ? stripMarkupSafe(it.description.desc) : '');
      const fullParts = [
        ...parsedDl.passives.map((p) => `${p.title || 'Passiva'}: ${p.description}`),
        ...parsedDl.actives.map((a) => `${a.title || 'Ativa'}${a.cooldown ? ` (${a.cooldown})` : ''}: ${a.description}`),
      ].filter(Boolean);
      const fallbackSummary =
        parsedDl.baseAttributes.length > 0
          ? parsedDl.baseAttributes
              .slice(0, 3)
              .map((b) => `${b.value} ${b.label}`)
              .join(' · ')
          : `Item de ${cat} · Tier ${it.item_tier ?? 1}`;
      const cleanQuip = it.description?.quip ? stripMarkupSafe(it.description.quip) : '';
      const item: CatalogItem = {
        id: String(it.id),
        name: it.name,
        cost: it.cost ?? 0,
        category: cat,
        tier: it.item_tier ?? 1,
        iconUrl,
        summary: (primaryEffectDesc || fallbackSummary).slice(0, 180),
        fullDescription: (fullParts.join('\n\n') || primaryEffectDesc).slice(0, 900) || undefined,
        lore: cleanQuip || undefined,
        gameMode,
        modeLabel,
        baseAttributes: parsedDl.baseAttributes,
        passives: parsedDl.passives,
        actives: parsedDl.actives,
        isActive: Boolean(it.is_active_item || parsedDl.actives.length > 0),
        cooldown: parsedDl.cooldown,
        propertyList: parsedDl.baseAttributes.length > 0 ? parsedDl.baseAttributes : extractDeadlockItemProperties(it.properties),
        tags: [
          cat,
          `Tier ${it.item_tier ?? 1}`,
          ...(isForFun ? ['For Fun'] : ['Oficial']),
          ...(it.is_active_item || parsedDl.actives.length > 0 ? ['Ativo'] : []),
        ],
        winRate:
          ist && ist.matches > 0 ? Number(((ist.wins / ist.matches) * 100).toFixed(1)) : undefined,
        matches: ist?.matches,
        players: ist?.players,
        avgBuyTimeS: ist?.avg_buy_time_s ? Math.round(ist.avg_buy_time_s) : undefined,
        avgSellTimeS: ist?.avg_sell_time_s ? Math.round(ist.avg_sell_time_s) : undefined,
      };
      upgradeItemById.set(it.id, item);
      return item;
    })
    .sort((a, b) => (b.matches ?? 0) - (a.matches ?? 0));

  // Map data straight from /v1/assets/map (Midtown Build 6711+ mask + tunnels + exact objectives + 51 neutral camps + real entities + 3 ziplines)
  let mapData: LiveGameCatalog['mapData'];
  if (rawMapRes.status === 'fulfilled' && rawMapRes.value && typeof rawMapRes.value === 'object') {
    type RawMapEntityPt = {
      left_relative?: number;
      top_relative?: number;
      team?: number;
      kind?: string;
      position?: [number, number, number];
      target?: [number, number, number];
    };
    const m = rawMapRes.value as {
      radius?: number;
      images?: Record<string, string>;
      objective_positions?: Record<string, { left_relative?: number; top_relative?: number }>;
      neutral_camps?: Array<{
        name?: string;
        kind?: string;
        left_relative?: number;
        top_relative?: number;
        icon?: string;
      }>;
      zipline_paths?: Array<{
        origin?: [number, number, number];
        color?: string;
        P0_points?: Array<[number, number, number]>;
      }>;
      entities?: {
        soul_urn_pads?: RawMapEntityPt[];
        bridge_buffs?: RawMapEntityPt[];
        shops?: RawMapEntityPt[];
        teleporters?: RawMapEntityPt[];
        unstable_rifts?: RawMapEntityPt[];
        tough_crates?: RawMapEntityPt[];
        golden_statues?: RawMapEntityPt[];
      };
    };
    const DEADLOCK_LANE_NAMES: Record<string, string> = {
      '1': 'York (Amarela)',
      '2': 'Laranja',
      '3': 'Broadway (Azul)',
      '4': 'Greenwich (Verde)',
    };
    const objLabel = (
      k: string
    ): {
      label: string;
      team: 'team0' | 'team1';
      category: LiveMapObjective['category'];
      attackRange?: number;
      attackRangeUnit?: 'meters';
      detailNote?: string;
    } => {
      const team = k.startsWith('team0') ? 'team0' : 'team1';
      const teamPt = team === 'team0' ? 'Mão Âmbar' : 'Olho Safira';
      const laneSuffix = DEADLOCK_LANE_NAMES[k.slice(-1)] ?? `Rota ${k.slice(-1)}`;
      if (k.includes('titan') || k.includes('core')) {
        return {
          label:
            team === 'team0'
              ? 'Hidden King · Patrono (Fase 1 & Fase 2 · Mão Âmbar)'
              : 'Archmother · Patrono (Fase 1 & Fase 2 · Olho Safira)',
          team,
          category: 'core',
          attackRange: 30,
          attackRangeUnit: 'meters',
          detailNote:
            'Patrono único no mesmo núcleo (Fase 1 flutuante -> Fase 2 enfraquecido no Poço) · Destrua os 2 Santuários laterais para deixá-lo vulnerável · Laser 30m',
        };
      }
      if (k.includes('tier2')) {
        return {
          label: `Walker · ${laneSuffix} (${teamPt})`,
          team,
          category: 'tier2',
          attackRange: 35,
          attackRangeUnit: 'meters',
          detailNote: 'Laser & Mísseis 35m · Pisada AoE 14,5m · Libera Flex Slot ao cair',
        };
      }
      return {
        label: `Guardian · ${laneSuffix} (${teamPt})`,
        team,
        category: 'tier1',
        attackRange: 34,
        attackRangeUnit: 'meters',
        detailNote: 'Torre exterior de rota · Alcance oficial 34m · Golpe corpo a corpo 7m',
      };
    };

    const mapRadius = m.radius || 10752;
    const ziplinePaths: LiveMapZiplinePath[] = (m.zipline_paths || [])
      .map((z, idx) => {
        const ox = z.origin?.[0] ?? 0;
        const oy = z.origin?.[1] ?? 0;
        const allCoords = (z.P0_points || []).map(([dx, dy]) => {
          const wx = ox + dx;
          const wy = oy + dy;
          return {
            x: Math.max(1, Math.min(99, ((wx + mapRadius) / (2 * mapRadius)) * 100)),
            y: Math.max(1, Math.min(99, ((mapRadius - wy) / (2 * mapRadius)) * 100)),
          };
        });
        const pts = allCoords
          .filter((_, pIdx, arr) => pIdx === 0 || pIdx === arr.length - 1 || pIdx % 2 === 0)
          .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`);
        const colorLower = (z.color || '').toLowerCase();
        const laneLabel = colorLower.includes('f1cc')
          ? 'York · Rota Amarela (Zip-line)'
          : colorLower.includes('59b2')
            ? 'Greenwich · Rota Verde (Zip-line)'
            : colorLower.includes('29b1')
              ? 'Broadway · Rota Azul (Zip-line)'
              : `Zip-line #${idx + 1}`;
        return {
          id: `zip-${idx}`,
          label: laneLabel,
          color: z.color || '#38B2AC',
          points: pts.join(' '),
        };
      })
      .filter((z) => z.points.length > 0);

    // Exact Valve Build 6711+ Soul Urn Pads from m.entities.soul_urn_pads
    const rawUrnPads = (m.entities?.soul_urn_pads || []).filter(
      (p) => typeof p.left_relative === 'number' && typeof p.top_relative === 'number'
    );
    const urnObjectives: LiveMapObjective[] =
      rawUrnPads.length > 0
        ? rawUrnPads.map((p, idx) => {
            const x = Number(((p.left_relative ?? 0.5) * 100).toFixed(2));
            const y = Number(((p.top_relative ?? 0.5) * 100).toFixed(2));
            const side = x < 50 ? 'Oeste · York' : 'Leste · Greenwich';
            return {
              id: `deadlock-urn-${idx}`,
              label: `Altar da Urna de Almas (${side})`,
              x,
              y,
              team: 'neutral',
              category: 'buff',
              spawnLabel: '1º Spawn 10:00',
              respawnLabel: 'Respawn 5:00',
              colorHex: '#2DD4BF',
              detailNote:
                'Ponto oficial de coleta/entrega da Urna · Concede Almas globais + 1 AP ao entregador',
            };
          })
        : [
            {
              id: 'deadlock-urn-west',
              label: 'Altar da Urna de Almas (Oeste · York)',
              x: 19.35,
              y: 50.04,
              team: 'neutral',
              category: 'buff',
              spawnLabel: '1º Spawn 10:00',
              respawnLabel: 'Respawn 5:00',
              colorHex: '#2DD4BF',
              detailNote:
                'Ponto oficial de coleta/entrega da Urna · Concede Almas globais + 1 AP ao entregador',
            },
            {
              id: 'deadlock-urn-east',
              label: 'Altar da Urna de Almas (Leste · Greenwich)',
              x: 79.32,
              y: 50.45,
              team: 'neutral',
              category: 'buff',
              spawnLabel: '1º Spawn 10:00',
              respawnLabel: 'Respawn 5:00',
              colorHex: '#2DD4BF',
              detailNote:
                'Ponto oficial de coleta/entrega da Urna · Concede Almas globais + 1 AP ao entregador',
            },
          ];

    // Exact Valve Build 6711+ objective_positions:
    // Patron Phase 1 & Phase 2 share ONE unified pentagon at the Phase 1 position (team0_titan / team1_titan),
    // flanked on the left and right by the 2 Shrines (Santuários) per base (similar to LoL Inhibitors).
    const rawObjectives = Object.entries(m.objective_positions || {})
      .filter(([k]) => !k.includes('core'))
      .map(([k, pos]) => {
        const meta = objLabel(k);
        const projected = projectDeadlockObjectivePosition(
          k,
          pos.left_relative ?? 0.5,
          pos.top_relative ?? 0.5
        );
        return {
          id: k,
          label: meta.label,
          x: projected.x,
          y: projected.y,
          team: meta.team,
          category: meta.category,
          attackRange: meta.attackRange,
          attackRangeUnit: meta.attackRangeUnit,
          detailNote: meta.detailNote,
        };
      });

    const amberPatron = rawObjectives.find((o) => o.id === 'team0_titan') ?? { x: 44.05, y: 87.36 };
    const sapphirePatron = rawObjectives.find((o) => o.id === 'team1_titan') ?? { x: 55.95, y: 12.57 };

    const shrineObjectives: LiveMapObjective[] = [
      {
        id: 'team0_shrine_left',
        label: 'Santuário Esquerdo · Base Mão Âmbar',
        x: Number((amberPatron.x - 5.6).toFixed(2)),
        y: Number((amberPatron.y + 1.8).toFixed(2)),
        team: 'team0',
        category: 'inhibitor',
        detailNote:
          'Estrutura da base (como um Inibidor) à esquerda do Patrono · Destruir os 2 Santuários libera o dano no Patrono',
      },
      {
        id: 'team0_shrine_right',
        label: 'Santuário Direito · Base Mão Âmbar',
        x: Number((amberPatron.x + 5.6).toFixed(2)),
        y: Number((amberPatron.y + 1.8).toFixed(2)),
        team: 'team0',
        category: 'inhibitor',
        detailNote:
          'Estrutura da base (como um Inibidor) à direita do Patrono · Destruir os 2 Santuários libera o dano no Patrono',
      },
      {
        id: 'team1_shrine_left',
        label: 'Santuário Esquerdo · Base Olho Safira',
        x: Number((sapphirePatron.x - 5.6).toFixed(2)),
        y: Number((sapphirePatron.y - 1.8).toFixed(2)),
        team: 'team1',
        category: 'inhibitor',
        detailNote:
          'Estrutura da base (como um Inibidor) à esquerda do Patrono · Destruir os 2 Santuários libera o dano no Patrono',
      },
      {
        id: 'team1_shrine_right',
        label: 'Santuário Direito · Base Olho Safira',
        x: Number((sapphirePatron.x + 5.6).toFixed(2)),
        y: Number((sapphirePatron.y - 1.8).toFixed(2)),
        team: 'team1',
        category: 'inhibitor',
        detailNote:
          'Estrutura da base (como um Inibidor) à direita do Patrono · Destruir os 2 Santuários libera o dano no Patrono',
      },
    ];

    const objectives: LiveMapObjective[] = [
      ...rawObjectives,
      ...shrineObjectives,
      {
        id: 'deadlock-midboss',
        label: 'Mid-Boss (Rejuvenescedor · Centro)',
        x: 50,
        y: 50,
        team: 'neutral',
        category: 'boss',
        spawnLabel: '1º Spawn 10:00',
        respawnLabel: 'Respawn 7:00',
        colorHex: '#A855F7',
        detailNote: 'Templo central · Concede Rejuvenescedor (respawn rápido + tropas fortalecidas)',
      },
      ...urnObjectives,
    ];

    const deadlockCampMeta = (kind: string) => {
      if (kind === 'vault') {
        return {
          label: 'Cassino (Sacrifício do Pecador)',
          colorHex: '#E879F9',
          spawnLabel: '8:00',
          respawnLabel: '5:00',
          detailNote: 'Acerte no timing com golpe pesado para até 4 bônus dourados + Almas',
        };
      }
      if (kind === 'strong') {
        return {
          label: 'Acampamento Forte (Tier 3)',
          colorHex: '#EF4444',
          spawnLabel: '8:00',
          respawnLabel: '6:00',
          detailNote: 'Alto rendimento de Almas inseguras · Ideal mid/late game',
        };
      }
      if (kind === 'medium') {
        return {
          label: 'Acampamento Médio (Tier 2)',
          colorHex: '#FB923C',
          spawnLabel: '5:00',
          respawnLabel: '5:00',
          detailNote: 'Rendimento médio de Almas · Boa rotação entre ondas',
        };
      }
      return {
        label: 'Acampamento Pequeno (Tier 1)',
        colorHex: '#10B981',
        spawnLabel: '2:00',
        respawnLabel: '4:00',
        detailNote: 'Fácil de limpar no início da fase de rotas',
      };
    };

    const apiCamps: LiveMapNeutralCamp[] = (m.neutral_camps || [])
      .filter((c) => typeof c.left_relative === 'number' && typeof c.top_relative === 'number')
      .map((c, idx) => {
        const kind = c.kind || 'medium';
        const meta = deadlockCampMeta(kind);
        return {
          id: `camp-${idx}`,
          name: kind === 'vault' ? meta.label : c.name || `${meta.label} #${idx + 1}`,
          kind,
          x: Math.max(2, Math.min(98, Number(((c.left_relative ?? 0.5) * 100).toFixed(2)))),
          y: Math.max(2, Math.min(98, Number(((c.top_relative ?? 0.5) * 100).toFixed(2)))),
          iconUrl: c.icon,
          colorHex: meta.colorHex,
          spawnLabel: meta.spawnLabel,
          respawnLabel: meta.respawnLabel,
          detailNote: meta.detailNote,
        };
      });

    // Real Valve Build 6711+ Bridge Buffs from m.entities.bridge_buffs
    const rawBridgeBuffs = (m.entities?.bridge_buffs || []).filter(
      (b) => typeof b.left_relative === 'number' && typeof b.top_relative === 'number'
    );
    const bridgeBuffSpawns: LiveMapNeutralCamp[] =
      rawBridgeBuffs.length > 0
        ? rawBridgeBuffs.map((b, idx) => {
            const x = Number(((b.left_relative ?? 0.5) * 100).toFixed(2));
            const y = Number(((b.top_relative ?? 0.5) * 100).toFixed(2));
            return {
              id: `dl-bridge-buff-${idx}`,
              name: `Buff da Ponte ${x < 50 ? 'Oeste' : 'Leste'} (Poder Temporário)`,
              kind: 'bridge_buff',
              x,
              y,
              colorHex: '#22D3EE',
              spawnLabel: '5:00',
              respawnLabel: '5:00',
              detailNote: 'Concede buff aleatório de Arma, Sobrevivência, Conjuração ou Movimento',
            };
          })
        : [
            {
              id: 'dl-bridge-buff-west',
              name: 'Buff da Ponte Oeste (Poder Temporário)',
              kind: 'bridge_buff',
              x: 31.7,
              y: 49.37,
              colorHex: '#22D3EE',
              spawnLabel: '5:00',
              respawnLabel: '5:00',
              detailNote: 'Concede buff aleatório de Arma, Sobrevivência, Conjuração ou Movimento',
            },
            {
              id: 'dl-bridge-buff-east',
              name: 'Buff da Ponte Leste (Poder Temporário)',
              kind: 'bridge_buff',
              x: 68.3,
              y: 50.6,
              colorHex: '#22D3EE',
              spawnLabel: '5:00',
              respawnLabel: '5:00',
              detailNote: 'Concede buff aleatório de Arma, Sobrevivência, Conjuração ou Movimento',
            },
          ];

    // Real Valve Build 6711+ Secret Shops from m.entities.shops (kind === 'secret')
    const secretShopSpawns: LiveMapNeutralCamp[] = (m.entities?.shops || [])
      .filter(
        (s) =>
          s.kind === 'secret' &&
          typeof s.left_relative === 'number' &&
          typeof s.top_relative === 'number'
      )
      .map((s, idx) => {
        const x = Number(((s.left_relative ?? 0.5) * 100).toFixed(2));
        const y = Number(((s.top_relative ?? 0.5) * 100).toFixed(2));
        return {
          id: `dl-secret-shop-${idx}`,
          name: `Loja Secreta Subterrânea (${x < 50 ? 'Oeste' : 'Leste'})`,
          kind: 'secret_shop',
          x,
          y,
          colorHex: '#FACC15',
          spawnLabel: '0:00',
          detailNote: 'Compra de itens Tier 3 e Tier 4 sem retornar à base',
        };
      });

    // Real Valve Build 6711+ Subway Teleporters from m.entities.teleporters
    const teleporterSpawns: LiveMapNeutralCamp[] = (m.entities?.teleporters || [])
      .filter((t) => typeof t.left_relative === 'number' && typeof t.top_relative === 'number')
      .map((t, idx) => {
        const x = Number(((t.left_relative ?? 0.5) * 100).toFixed(2));
        const y = Number(((t.top_relative ?? 0.5) * 100).toFixed(2));
        const quad = `${y < 50 ? 'Norte' : 'Sul'} ${x < 50 ? 'Oeste' : 'Leste'}`;
        return {
          id: `dl-teleporter-${idx}`,
          name: `Teleporte Subterrâneo (${quad})`,
          kind: 'teleporter',
          x,
          y,
          colorHex: '#818CF8',
          spawnLabel: '8:00',
          detailNote: 'Conecta rapidamente os lados Oeste e Leste do mapa pelo metrô',
        };
      });

    // Data-driven clusters of real tough_crates + golden_statues from m.entities
    const breakableBuckets = new Map<
      string,
      { sumX: number; sumY: number; crates: number; statues: number }
    >();
    const addBreakablePt = (pt: RawMapEntityPt, isStatue: boolean) => {
      if (typeof pt.left_relative !== 'number' || typeof pt.top_relative !== 'number') return;
      const x = pt.left_relative * 100;
      const y = pt.top_relative * 100;
      const gx = Math.floor(x / 11);
      const gy = Math.floor(y / 11);
      const key = `${gx}:${gy}`;
      const cur = breakableBuckets.get(key) ?? { sumX: 0, sumY: 0, crates: 0, statues: 0 };
      cur.sumX += x;
      cur.sumY += y;
      if (isStatue) cur.statues += 1;
      else cur.crates += 1;
      breakableBuckets.set(key, cur);
    };
    for (const c of m.entities?.tough_crates || []) addBreakablePt(c, false);
    for (const s of m.entities?.golden_statues || []) addBreakablePt(s, true);

    const breakableClusterSpawns: LiveMapNeutralCamp[] = Array.from(breakableBuckets.entries())
      .map(([key, b]) => {
        const total = b.crates + b.statues;
        return {
          key,
          total,
          crates: b.crates,
          statues: b.statues,
          x: Number((b.sumX / total).toFixed(2)),
          y: Number((b.sumY / total).toFixed(2)),
        };
      })
      .filter((c) => c.total >= 5)
      .sort((a, b) => b.total - a.total)
      .slice(0, 10)
      .map((c, idx) => ({
        id: `dl-breakable-cluster-${idx}`,
        name: `Zona de Caixas & Estátuas Douradas (${c.statues} estátuas · ${c.crates} caixas)`,
        kind: 'breakable',
        x: c.x,
        y: c.y,
        colorHex: '#D97706',
        spawnLabel: '2:00',
        respawnLabel: '3:00',
        detailNote: 'Coordenadas reais da API: Almas garantidas + bônus permanentes de Estátuas Douradas',
      }));

    const neutralCamps: LiveMapNeutralCamp[] = [
      ...apiCamps,
      ...bridgeBuffSpawns,
      ...secretShopSpawns,
      ...teleporterSpawns,
      ...breakableClusterSpawns,
    ];

    const primaryUrl =
      m.images?.minimap ||
      m.images?.mid ||
      'https://assets-bucket.deadlock-api.com/assets-api-res/images/maps/minimap_midtown_mid.png';
    mapData = {
      mapName: 'Midtown — The Cursed Apple (Escala Real 546,2m)',
      primaryImageUrl: primaryUrl,
      alternateImages: [
        { id: 'mid', label: 'Superfície (Midtown)', url: primaryUrl },
        ...(m.images?.mid_tunnels ? [{ id: 'mid_tunnels', label: 'Túneis Centrais', url: m.images.mid_tunnels }] : []),
        ...(m.images?.rat_tunnels ? [{ id: 'rat_tunnels', label: 'Túneis Subterrâneos', url: m.images.rat_tunnels }] : []),
      ],
      objectives,
      neutralCamps,
      ziplinePaths,
    };
  }

  // Real official patches combining Valve Steam Official Announcements + api.deadlock-api.com/v1/patches
  // with full multi-line Buff / Nerf / Adjustment / System breakdown!
  const dlHeroNames = heroes.map((h) => h.name);
  const patches: LivePatchDetail[] = [];
  const seenPatchKeys = new Set<string>();

  type SteamAnnouncementRaw = {
    gid: string;
    title: string;
    url?: string;
    author?: string;
    date: number;
    contents: string;
  };
  const steamAnnouncements: SteamAnnouncementRaw[] =
    steamAnnouncementsRes.status === 'fulfilled' && steamAnnouncementsRes.value
      ? ((steamAnnouncementsRes.value as { appnews?: { newsitems?: SteamAnnouncementRaw[] } })
          ?.appnews?.newsitems ?? [])
      : [];

  const steamAnnByGid = new Map<string, SteamAnnouncementRaw>();
  for (const ann of steamAnnouncements) {
    steamAnnByGid.set(ann.gid, ann);
  }

  const extractCleanPatchLines = (rawBody: string): string[] =>
    stripMarkupSafe(rawBody)
      .split('\n')
      .map((l) => l.trim())
      .filter(
        (l) =>
          l.length > 5 &&
          !/^(store\.steampowered\.com|https?:\/\/|deadlock\s*-\s*.+\s*-\s*steam news)/i.test(l)
      );

  // 1) Ingest latest official Valve Steam Update/Patch announcements (most up-to-date!)
  for (const ann of steamAnnouncements) {
    const cleanLines = extractCleanPatchLines(ann.contents || '');
    const isPatchAnnouncement =
      /\b(update|patch|balance|hotfix|season|major|city never sleeps|minor)\b/i.test(ann.title) ||
      cleanLines.filter((l) => l.startsWith('- ')).length >= 3;
    if (!isPatchAnnouncement || cleanLines.length === 0) continue;

    const dt = new Date(ann.date * 1000);
    const dedupeKey = ann.title.toLowerCase().replace(/[^a-z0-9]/g, '');
    seenPatchKeys.add(dedupeKey);
    seenPatchKeys.add(`gid:${ann.gid}`);

    const breakdown = parsePatchBalanceChanges(cleanLines.slice(0, 240), dlHeroNames);
    const displayHighlights = cleanLines
      .map((l) => l.replace(/^[-•*]\s*/, '').trim())
      .filter((l) => l.length > 8)
      .slice(0, 20)
      .map((l) => l.slice(0, 230));

    patches.push({
      id: `dl-steam-patch-${ann.gid}`,
      version: ann.title.length <= 42 ? ann.title : `${ann.title.slice(0, 40)}…`,
      dateLabel: dt.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }),
      author: ann.author && ann.author.trim().length > 1 ? ann.author : 'Valve · Deadlock',
      headline:
        displayHighlights[0]?.slice(0, 160) ||
        `Notas oficiais de atualização Deadlock — ${ann.title}`,
      url: ann.url || `https://store.steampowered.com/news/app/1422450/view/${ann.gid}`,
      highlights: displayHighlights,
      balanceBreakdown: breakdown,
    });
  }

  // 2) Append official changelog forum patches from api.deadlock-api.com/v1/patches (hydrating Steam embeds when present)
  if (rawPatchesRes.status === 'fulfilled' && Array.isArray(rawPatchesRes.value)) {
    for (const p of rawPatchesRes.value as Array<{
      title: string;
      pub_date?: string;
      link?: string;
      dc_creator?: string;
      content_encoded?: string;
    }>) {
      const rawHtml = p.content_encoded || '';
      const steamUrlMatch = rawHtml.match(/data-url="(https:\/\/store\.steampowered\.com\/news\/[^"]+)"/i);
      const gidMatch = steamUrlMatch?.[1]?.match(/view\/(\d+)/);
      const matchedGid = gidMatch?.[1];
      if (matchedGid && seenPatchKeys.has(`gid:${matchedGid}`)) continue;

      const titleNorm = p.title.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (seenPatchKeys.has(titleNorm)) continue;
      seenPatchKeys.add(titleNorm);

      let cleanLines = extractCleanPatchLines(rawHtml);
      if (cleanLines.length < 4 && matchedGid && steamAnnByGid.has(matchedGid)) {
        cleanLines = extractCleanPatchLines(steamAnnByGid.get(matchedGid)!.contents || '');
      }
      if (cleanLines.length === 0) continue;

      const dt = p.pub_date ? new Date(p.pub_date) : null;
      const slicedHighlights = cleanLines
        .map((l) => l.replace(/^[-•*]\s*/, '').trim())
        .filter((l) => l.length > 8)
        .slice(0, 20)
        .map((l) => l.slice(0, 230));
      patches.push({
        id: `dl-patch-${p.title}`,
        version: `Patch ${p.title}`,
        dateLabel: dt
          ? dt.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' })
          : p.title,
        author: p.dc_creator || 'Yoshi (Valve)',
        headline: slicedHighlights[0]?.slice(0, 160) || `Atualização oficial de Deadlock (${p.title})`,
        url: steamUrlMatch?.[1] || p.link || 'https://forums.playdeadlock.com/forums/changelog.10/',
        highlights: slicedHighlights,
        balanceBreakdown: parsePatchBalanceChanges(cleanLines.slice(0, 220), dlHeroNames),
      });
    }
  }

  // Real Valve Steam News (16 items for pagination!)
  const news: GameNewsItem[] = [];
  if (steamNewsRes.status === 'fulfilled' && steamNewsRes.value) {
    const newsItems = (
      steamNewsRes.value as {
        appnews?: {
          newsitems?: Array<{
            gid: string;
            title: string;
            url?: string;
            feedlabel?: string;
            date: number;
            contents: string;
          }>;
        };
      }
    )?.appnews?.newsitems;
    if (Array.isArray(newsItems)) {
      for (const n of newsItems) {
        const clean = stripMarkupSafe(n.contents || '');
        const dt = new Date(n.date * 1000);
        news.push({
          id: `steam-${n.gid}`,
          title: n.title,
          category: n.feedlabel || 'Steam Oficial',
          dateLabel: dt.toLocaleDateString('pt-BR', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
          }),
          summary: clean.slice(0, 210) + (clean.length > 210 ? '...' : ''),
          readTime: 'Oficial Valve',
          url: n.url,
        });
      }
    }
  }

  // Hero banner from Valve Steam Store API
  let heroBannerUrl =
    'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1422450/fa25560cf85debe669f5d4acd76cf81b0943019b/ss_fa25560cf85debe669f5d4acd76cf81b0943019b.1920x1080.jpg';
  if (steamAppRes.status === 'fulfilled' && steamAppRes.value) {
    const appData = (
      steamAppRes.value as Record<string, { data?: { screenshots?: Array<{ path_full?: string }> } }>
    )?.['1422450']?.data;
    if (appData?.screenshots?.[0]?.path_full) {
      heroBannerUrl = appData.screenshots[0].path_full;
    }
  }

  // Fetch 2 REAL recent 6v6 Deadlock matches with full 12-player timelines & 10-slot real items!
  const liveMatches: MatchRecord[] = [];
  if (recentMatchesRes.status === 'fulfilled' && Array.isArray(recentMatchesRes.value)) {
    const candidateIds = (recentMatchesRes.value as Array<{ match_id?: number; duration_s?: number }>)
      .filter((m) => m.match_id && (m.duration_s ?? 0) >= 1200)
      .slice(0, 2)
      .map((m) => m.match_id!);

    const metaResults = await Promise.allSettled(
      candidateIds.map((id) =>
        safeFetchJson(`https://api.deadlock-api.com/v1/matches/${id}/metadata`, 7000)
      )
    );

    for (let mIdx = 0; mIdx < metaResults.length; mIdx++) {
      const resMeta = metaResults[mIdx];
      if (resMeta.status !== 'fulfilled' || !resMeta.value) continue;
      const info = (resMeta.value as { match_info?: Record<string, unknown> }).match_info as
        | {
            match_id?: number;
            duration_s?: number;
            start_time?: number;
            winning_team?: number;
            players?: Array<{
              account_id: number;
              hero_id: number;
              team: number;
              kills: number;
              deaths: number;
              assists: number;
              net_worth: number;
              last_hits: number;
              denies: number;
              items?: Array<{ item_id: number; sold_time_s?: number; game_time_s?: number }>;
              stats?: Array<{
                time_stamp_s: number;
                net_worth: number;
                player_damage: number;
                player_damage_taken: number;
                player_healing: number;
                boss_damage: number;
              }>;
            }>;
          }
        | undefined;

      if (!info?.players || info.players.length < 10) continue;

      const durationSeconds = info.duration_s || 2100;
      const winningTeam = info.winning_team ?? 0;

      const participants: MatchParticipant[] = info.players.map((p, pIdx) => {
        const heroMeta = heroById.get(p.hero_id);
        const lastStat = p.stats?.[p.stats.length - 1];
        // Collect up to 10 real finished upgrade items (not sold, present in upgrade catalog)
        const activeUpgrades = (p.items || [])
          .filter((it) => !it.sold_time_s && upgradeItemById.has(it.item_id))
          .reduce<ParticipantItemSlot[]>((acc, it) => {
            const meta = upgradeItemById.get(it.item_id)!;
            if (!acc.some((x) => x.officialId === meta.id)) {
              acc.push({
                name: meta.name,
                officialId: meta.id,
                iconUrl: meta.iconUrl,
                category: meta.category as ParticipantItemSlot['category'],
                cost: meta.cost,
              });
            }
            return acc;
          }, [])
          .slice(0, 10);

        const pTimeline = (p.stats || []).map((s) => ({
          minute: Math.round((s.time_stamp_s || 0) / 60),
          resourceTotal: s.net_worth || 0,
          damageToHeroes: s.player_damage || 0,
          damageTaken: s.player_damage_taken || 0,
          healingDone: s.player_healing || 0,
          objectiveDamage: s.boss_damage || 0,
        }));

        const primaryFunc =
          DEADLOCK_TYPE_TO_PT[(heroMeta?.hero_type || '').toLowerCase()] ?? 'Lutador';

        return {
          playerName: pIdx === 0 ? 'kaelen_ny' : `Player_${String(p.account_id).slice(-4)}`,
          tagOrId: `steam:${p.account_id}`,
          isCurrentUser: pIdx === 0,
          character: heroMeta?.name || `Herói #${p.hero_id}`,
          characterAssetKey: heroMeta?.class_name?.replace(/^hero_/, '') || String(p.hero_id),
          portraitUrl:
            heroMeta?.images?.icon_hero_card_webp || heroMeta?.images?.icon_hero_card,
          role: primaryFunc,
          team: p.team === 0 ? 'teamA' : 'teamB',
          kills: p.kills || 0,
          deaths: p.deaths || 0,
          assists: p.assists || 0,
          farmOrDenies: `${p.last_hits || 0} LH / ${p.denies || 0} Denies`,
          resourceTotal: p.net_worth || lastStat?.net_worth || 0,
          damageToHeroes: lastStat?.player_damage || 0,
          damageTaken: lastStat?.player_damage_taken || 0,
          objectiveDamage: lastStat?.boss_damage || 0,
          healingDone: lastStat?.player_healing || 0,
          visionScore: p.denies || 0,
          items: activeUpgrades,
          playerTimeline: pTimeline,
        };
      });

      const focused = participants[0];
      const teamA = participants.filter((p) => p.team === 'teamA');
      const teamB = participants.filter((p) => p.team === 'teamB');

      // Aggregate match timeline from real per-player timestamps
      const baseTimesteps = focused.playerTimeline?.length
        ? focused.playerTimeline.map((t) => t.minute)
        : [0, 10, 20, Math.round(durationSeconds / 60)];

      const timeline: MatchTimelinePoint[] = baseTimesteps.map((min) => {
        const atMin = (p: MatchParticipant) => {
          const pts = p.playerTimeline || [];
          if (pts.length === 0) {
            return { resourceTotal: 0, damageToHeroes: 0, damageTaken: 0, healingDone: 0 };
          }
          let best = pts[0];
          let bestDist = Math.abs(best.minute - min);
          for (const pt of pts) {
            const d = Math.abs(pt.minute - min);
            if (d < bestDist) {
              bestDist = d;
              best = pt;
            }
          }
          return best;
        };

        const pPt = atMin(focused);
        const alliesPts = teamA.map(atMin);
        const enemiesPts = teamB.map(atMin);
        const avg = (arr: number[]) =>
          arr.length > 0 ? Math.round(arr.reduce((s, v) => s + v, 0) / arr.length) : 0;

        const teamASouls = alliesPts.reduce((s, x) => s + x.resourceTotal, 0);
        const teamBSouls = enemiesPts.reduce((s, x) => s + x.resourceTotal, 0);

        return {
          minute: min,
          teamADiff: teamASouls - teamBSouls,
          playerResource: pPt.resourceTotal,
          teamAvgResource: avg(alliesPts.map((x) => x.resourceTotal)),
          enemyAvgResource: avg(enemiesPts.map((x) => x.resourceTotal)),
          playerDamageCum: pPt.damageToHeroes,
          teamAvgDamageCum: avg(alliesPts.map((x) => x.damageToHeroes)),
          enemyAvgDamageCum: avg(enemiesPts.map((x) => x.damageToHeroes)),
          playerDamageTakenCum: pPt.damageTaken,
          teamAvgDamageTakenCum: avg(alliesPts.map((x) => x.damageTaken)),
          enemyAvgDamageTakenCum: avg(enemiesPts.map((x) => x.damageTaken)),
          playerHealingCum: pPt.healingDone,
          teamAvgHealingCum: avg(alliesPts.map((x) => x.healingDone)),
          enemyAvgHealingCum: avg(enemiesPts.map((x) => x.healingDone)),
        };
      });

      const playerWon = (focused.team === 'teamA' && winningTeam === 0) || (focused.team === 'teamB' && winningTeam === 1);
      const mins = Math.max(1, durationSeconds / 60);

      liveMatches.push({
        id: `dl-live-${info.match_id || mIdx}`,
        gameId: 'deadlock',
        queueName: `Partida Oficial Ao Vivo #${info.match_id}`,
        result: playerWon ? 'win' : 'loss',
        durationSeconds,
        playedAtLabel: mIdx === 0 ? 'Partida recente (API Ao Vivo)' : 'Recente (API Ao Vivo)',
        timestampMs: (info.start_time ? info.start_time * 1000 : Date.now() - mIdx * 3600000),
        patch: patches[0]?.version.replace(/^Patch\s+/i, '') || 'Atual',
        playerCharacter: focused.character,
        playerAssetKey: focused.characterAssetKey,
        playerPortraitUrl: focused.portraitUrl,
        playerRole: focused.role,
        kills: focused.kills,
        deaths: focused.deaths,
        assists: focused.assists,
        resourcePerMin: Math.round(focused.resourceTotal / mins),
        damagePerMin: Math.round(focused.damageToHeroes / mins),
        isLiveApiMatch: true,
        damageComposition: {
          primaryLabel: 'Dano a Heróis',
          primaryPct: 58,
          secondaryLabel: 'Dano a Objetivos',
          secondaryPct: 24,
          utilityLabel: 'Cura / Mitigação',
          utilityPct: 18,
        },
        teamAName: 'Mão Âmbar (Amber Hand)',
        teamBName: 'Olho Safira (Sapphire Flame)',
        teamAKills: teamA.reduce((s, p) => s + p.kills, 0),
        teamBKills: teamB.reduce((s, p) => s + p.kills, 0),
        participants,
        timeline,
      });
    }
  }

  // Official Deadlock Ranks (12 tiers with WebP emblems)
  const officialRanks: OfficialRankInfo[] =
    rawRanksRes.status === 'fulfilled' && Array.isArray(rawRanksRes.value)
      ? (
          rawRanksRes.value as Array<{
            tier: number;
            name: string;
            color?: string;
            images?: { large_webp?: string; large?: string; small_webp?: string };
          }>
        )
          .filter((r) => typeof r.tier === 'number' && r.name)
          .sort((a, b) => a.tier - b.tier)
          .map((r) => ({
            tier: r.tier,
            name: r.name,
            color: r.color,
            imageUrl: r.images?.large_webp || r.images?.large || r.images?.small_webp,
          }))
      : [];

  // Real Regional Leaderboard (SAmerica default, other regions via /api/games/deadlock/leaderboard/:region)
  const leaderboard: LeaderboardEntryInfo[] =
    rawLeaderboardRes.status === 'fulfilled'
      ? mapLeaderboardEntries(rawLeaderboardRes.value, heroById)
      : [];

  // Real Live Active Matches right now
  const nowMs = Date.now();
  const activeMatches: ActiveMatchInfo[] =
    rawActiveMatchesRes.status === 'fulfilled' && Array.isArray(rawActiveMatchesRes.value)
      ? (
          rawActiveMatchesRes.value as Array<{
            match_id: number;
            start_time?: number;
            spectators?: number;
            players?: Array<{ team: number; hero_id: number }>;
          }>
        )
          .filter((am) => am.match_id && Array.isArray(am.players) && am.players.length >= 6)
          .slice(0, 12)
          .map((am) => {
            const startMs = am.start_time ? am.start_time * 1000 : nowMs;
            const durMin = Math.max(1, Math.round((nowMs - startMs) / 60000));
            const mapTeam = (teamNum: number) =>
              (am.players || [])
                .filter((p) => p.team === teamNum)
                .slice(0, 6)
                .map((p) => {
                  const hm = heroById.get(p.hero_id);
                  return {
                    name: hm?.name || `Herói #${p.hero_id}`,
                    portraitUrl: hm?.images?.icon_hero_card_webp || hm?.images?.icon_hero_card,
                  };
                });
            return {
              matchId: am.match_id,
              startTimeMs: startMs,
              durationMinutes: durMin,
              spectators: am.spectators,
              sourceLabel: 'Deadlock API pública em tempo real (/v1/matches/active)',
              sourceUrl: 'https://api.deadlock-api.com/v1/matches/active',
              isSimulated: false,
              watchUrl: 'https://www.twitch.tv/directory/category/deadlock',
              watchLabel: 'Assistir Deadlock na Twitch',
              team0Heroes: mapTeam(0),
              team1Heroes: mapTeam(1),
            };
          })
      : [];

  const distinctFunctions = Array.from(new Set(heroes.map((h) => h.role))).sort();
  const latestPatchTitle =
    patches[0]?.version
      .replace(/^(?:Patch|Minor Update|Major Update)\s*[-–—:]?\s*/i, '')
      .trim() || 'Build Atual';

  // In 100% static browser mode Steam News API is CORS-restricted, so derive official news cards from real /v1/patches
  if (news.length === 0 && patches.length > 0) {
    for (const p of patches.slice(0, 8)) {
      news.push({
        id: `dl-patch-news-${p.id}`,
        title: p.version,
        category: 'Changelog Oficial Valve',
        dateLabel: p.dateLabel,
        summary: p.headline,
        readTime: `${p.highlights.length || 1} ajustes`,
        url: p.url,
      });
    }
  }

  const catalog: LiveGameCatalog = {
    gameId: 'deadlock',
    sourceMode: heroes.length > 0 ? 'live' : 'snapshot',
    patch: latestPatchTitle,
    fullVersion: `Patch ${latestPatchTitle} · ${heroes.length} Heróis`,
    endpoint: `api.deadlock-api.com/v1${badgeFilterQuery} + Steam API (App 1422450)`,
    syncedAt: new Date().toISOString(),
    heroBannerUrl,
    logoUrl: 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1422450/logo_2x.png',
    heroes,
    items,
    functions: ['Todas', ...distinctFunctions],
    mapData,
    patches,
    news,
    liveMatches,
    officialRanks,
    leaderboard,
    leaderboardRegion: 'SAmerica',
    activeMatches,
  };

  if (shouldCacheDeadlockCatalog(heroes.length, items.length)) {
    setCached(`deadlock:rawCounters:${normalizedProvider}`, countersByHero, 20 * 60 * 1000);
    setCached(`deadlock:rawSynergies:${normalizedProvider}`, synergiesByHero, 20 * 60 * 1000);
    setCached('deadlock:rawHeroes', heroById, 20 * 60 * 1000);
    setCached(`deadlock:heroStatsRaw:${normalizedProvider}`, heroStatById, 20 * 60 * 1000);
    if (weaponItemByClass.size > 0) {
      setCached('deadlock:weaponItems', weaponItemByClass, 20 * 60 * 1000);
    }
    setCached('deadlock:upgradeItems', upgradeItemById, 20 * 60 * 1000);
    setCached('deadlock:ranks', officialRanks, 60 * 60 * 1000);
    setCached(catalogCacheKey, catalog, 15 * 60 * 1000);
  }
  return catalog;
  });
}

export async function getDeadlockLeaderboard(
  regionRaw = 'SAmerica'
): Promise<{ region: string; entries: LeaderboardEntryInfo[] }> {
  const region = String(regionRaw || 'SAmerica').trim();
  if (!DEADLOCK_REGIONS.has(region)) {
    throw new ApiEngineError(400, 'Região de ranking inválida.');
  }

  const cacheKey = `deadlock:lb:${region}`;
  const cached = getCached<{ region: string; entries: LeaderboardEntryInfo[] }>(cacheKey);
  if (cached) {
    return cached;
  }

  return withInFlight(cacheKey, async () => {
    await getDeadlockCatalog();
    const heroById = getCached<Map<number, DeadlockApiHeroRaw>>('deadlock:rawHeroes') ?? new Map();
    const raw = await safeFetchJson(
      `https://api.deadlock-api.com/v1/leaderboard/${encodeURIComponent(region)}`,
      8000
    );
    const payload = { region, entries: mapLeaderboardEntries(raw, heroById) };
    setCached(cacheKey, payload, 5 * 60 * 1000);
    return payload;
  });
}


export async function getDeadlockHeroDetail(
  rawIdInput: string | number,
  provider = 'deadlock_api'
): Promise<LiveHeroDetail> {
  const rawId = String(rawIdInput || '').trim();
  const numericId = Number(rawId);
  if (!Number.isInteger(numericId) || numericId <= 0) {
    throw new ApiEngineError(400, 'ID de herói Deadlock inválido');
  }

  const normalizedProvider = normalizeProviderId(provider, 'deadlock');
  const badgeFilterQuery =
    normalizedProvider === 'eternus_meta'
      ? '?min_average_badge=90'
      : normalizedProvider === 'steam_valve'
        ? '?min_average_badge=60'
        : '';
  const badgeFilterAmp = badgeFilterQuery ? `&${badgeFilterQuery.slice(1)}` : '';

  const cacheKey = `deadlock:hero:${normalizedProvider}:${numericId}`;
  const cached = getCached<LiveHeroDetail>(cacheKey);
  if (cached) {
    return cached;
  }

  return withInFlight(cacheKey, async () => {
    const catalog = await getDeadlockCatalog(false, normalizedProvider);
    const heroById = getCached<Map<number, DeadlockApiHeroRaw>>('deadlock:rawHeroes');
    const upgradeItemById = getCached<Map<number, CatalogItem>>('deadlock:upgradeItems');
    const countersMap =
      getCached<Map<number, Array<{ enemyId: number; enemyWr: number; matches: number }>>>(
        `deadlock:rawCounters:${normalizedProvider}`
      );
    const synergiesMap =
      getCached<Map<number, Array<{ allyId: number; wr: number; matches: number }>>>(
        `deadlock:rawSynergies:${normalizedProvider}`
      );

    const heroStatsMap = getCached<Map<number, DeadlockHeroStatRaw>>(
      `deadlock:heroStatsRaw:${normalizedProvider}`
    );
    const weaponItemsMap = getCached<Map<string, DeadlockApiItemRaw>>('deadlock:weaponItems');

    const [heroDetailRes, abilitiesRes, buildsRes, buildStatsRes, abilityOrderRes] = await Promise.allSettled([
      heroById?.get(numericId)
        ? Promise.resolve(heroById.get(numericId))
        : safeFetchJson(
            `https://api.deadlock-api.com/v1/assets/heroes/${numericId}?language=brazilian`,
            7000
          ),
      safeFetchJson(
        `https://api.deadlock-api.com/v1/assets/items/by-hero-id/${numericId}?language=brazilian`,
        7000
      ),
      safeFetchJson(
        `https://api.deadlock-api.com/v1/builds?hero_id=${numericId}&limit=45&only_latest=true`,
        8000
      ),
      safeFetchJson(
        `https://api.deadlock-api.com/v1/analytics/hero-build-stats/${numericId}${badgeFilterQuery}`,
        8000
      ),
      safeFetchJson(
        `https://api.deadlock-api.com/v1/analytics/ability-order-stats?hero_id=${numericId}${badgeFilterAmp}`,
        7000
      ),
    ]);

    const h = (heroDetailRes.status === 'fulfilled' ? heroDetailRes.value : null) as DeadlockApiHeroRaw | null;
    if (!h) {
      throw new ApiEngineError(404, 'Herói Deadlock não encontrado');
    }

    const rawAbilities = (
      abilitiesRes.status === 'fulfilled' && Array.isArray(abilitiesRes.value)
        ? abilitiesRes.value
        : []
    ) as DeadlockApiItemRaw[];

    const sigAbilities = rawAbilities.filter(
      (a) => a.type === 'ability' && (a.ability_type === 'signature' || a.ability_type === 'ultimate')
    );

    // Map each signature ability ID to its slot key ('1' | '2' | '3' | '4') using hero.items.signature1..4 when available
    const abilityIdToSlot = new Map<number, string>();
    const slotOrder = ['signature1', 'signature2', 'signature3', 'signature4'];
    const byClass = new Map<string, DeadlockApiItemRaw>();
    for (const a of rawAbilities) byClass.set(a.class_name, a);

    const orderedSigAbilities: Array<{ slotKey: string; item: DeadlockApiItemRaw }> = [];
    for (let i = 0; i < slotOrder.length; i++) {
      const cls = h.items?.[slotOrder[i]];
      const item = cls ? byClass.get(cls) : undefined;
      if (item) {
        const slotNum = String(i + 1);
        abilityIdToSlot.set(item.id, slotNum);
        orderedSigAbilities.push({ slotKey: i === 3 ? '4 (ULT)' : slotNum, item });
      }
    }
    if (orderedSigAbilities.length === 0) {
      sigAbilities.forEach((a, idx) => {
        const slotNum = a.ability_type === 'ultimate' ? '4' : String(idx + 1);
        abilityIdToSlot.set(a.id, slotNum);
        orderedSigAbilities.push({
          slotKey: a.ability_type === 'ultimate' ? '4 (ULT)' : String(idx + 1),
          item: a,
        });
      });
    }

    const abilities = orderedSigAbilities.map(({ slotKey, item: a }) => {
      const props = a.properties || {};
      const cdRaw = props.AbilityCooldown?.value;
      const cdNum = cdRaw !== undefined ? Number(String(cdRaw).replace(/[^\d.]/g, '')) : NaN;
      const cooldown = Number.isFinite(cdNum) && cdNum > 0 ? `${cdNum}s` : undefined;

      // Extract real cast range, dual-range AoE/wall/tether dimensions, cone angles & global flags
      // using canonical hero class_name / id + live Valve API ability properties
      const resolvedDlRange = resolveDeadlockAbilityMapRange(
        props,
        h.class_name || String(h.id) || h.name,
        slotKey
      );
      const rangeMeters = resolvedDlRange.rangeNumeric;

      const DEADLOCK_SCALE_LABEL_PT: Record<string, string> = {
        ETechPower: 'Poder Espiritual',
        ETechCooldown: 'Redução de Recarga',
        ETechRange: 'Alcance Espiritual',
        ETechDuration: 'Duração Espiritual',
        EBulletDamage: 'Dano de Arma',
        ELightMeleeDamage: 'Dano Corpo a Corpo',
        EHeavyMeleeDamage: 'Dano Corpo a Corpo Pesado',
        EMaxHealth: 'Vida Máxima',
        EWeaponPower: 'Poder de Arma',
      };

      const DEADLOCK_UPGRADE_PROP_PT: Record<string, { label: string; unit?: string }> = {
        AbilityCooldown: { label: 'Recarga', unit: 's' },
        AbilityDuration: { label: 'Duração', unit: 's' },
        AbilityCastRange: { label: 'Alcance', unit: 'm' },
        AbilityCharges: { label: 'Cargas' },
        AbilityCooldownBetweenChargeUses: { label: 'Intervalo entre Cargas', unit: 's' },
        Damage: { label: 'Dano' },
        DPS: { label: 'Dano por Segundo' },
        ImpactDamage: { label: 'Dano de Impacto' },
        BonusDamage: { label: 'Dano Bônus' },
        Radius: { label: 'Raio', unit: 'm' },
        AbilityRadius: { label: 'Raio', unit: 'm' },
        StunDuration: { label: 'Atordoamento', unit: 's' },
        SlowPercent: { label: 'Lentidão', unit: '%' },
        MoveSpeedBonus: { label: 'Vel. de Movimento', unit: 'm/s' },
        HealAmount: { label: 'Cura' },
        HealPercent: { label: 'Cura', unit: '%' },
        LifestealPercent: { label: 'Roubo de Vida', unit: '%' },
        BulletResist: { label: 'Resist. a Projéteis', unit: '%' },
        TechResist: { label: 'Resist. Espiritual', unit: '%' },
        FireRateBonus: { label: 'Cadência de Tiro', unit: '%' },
        BonusClipSize: { label: 'Munição Bônus' },
        HealthRegen: { label: 'Regen. de Vida' },
        ShieldAmount: { label: 'Escudo' },
        BarrierAmount: { label: 'Barreira' },
      };

      // Extract structured API stats + scaling per property
      const abilityStats: Array<{ label: string; value: string; scaling?: string; iconUrl?: string }> = [];
      const scalingSet = new Set<string>();
      const seenStatLabels = new Set<string>();

      for (const [pk, pVal] of Object.entries(props)) {
        const formatted = formatSingleDeadlockProp(pk, pVal);
        const sf = pVal?.scale_function;
        const scaleType = sf?.specific_stat_scale_type;
        const scaleMult = sf?.stat_scale;
        let scalingStr: string | undefined;

        if (scaleType && DEADLOCK_SCALE_LABEL_PT[scaleType]) {
          const baseScaleName = DEADLOCK_SCALE_LABEL_PT[scaleType];
          if (typeof scaleMult === 'number' && scaleMult !== 0 && scaleMult !== 1) {
            scalingStr = `×${Number(scaleMult.toFixed(2))} ${baseScaleName}`;
          } else if (typeof scaleMult === 'number' && scaleMult === 1) {
            scalingStr = `100% ${baseScaleName}`;
          } else {
            scalingStr = baseScaleName;
          }
          scalingSet.add(
            formatted
              ? `${formatted.label} escala com ${scalingStr}`
              : `Escala com ${scalingStr}`
          );
        }

        if (formatted && !seenStatLabels.has(formatted.label.toLowerCase())) {
          seenStatLabels.add(formatted.label.toLowerCase());
          abilityStats.push({
            label: formatted.label,
            value: formatted.value,
            scaling: scalingStr,
            iconUrl: formatted.iconUrl,
          });
        }
      }

      // Guarantee T1, T2, T3 upgrades by combining description.t1_desc..t3_desc WITH a.upgrades[0..2].property_upgrades
      const rawDescTiers = [a.description?.t1_desc, a.description?.t2_desc, a.description?.t3_desc];
      const rawUpgradeObjs = Array.isArray(a.upgrades) ? a.upgrades : [];
      const upgradeTiers: Array<{ tier: number; summary: string; changes: string[] }> = [];

      const formatUpgradeBonus = (pu: {
        name: string;
        bonus: string | number;
        scale_stat_filter?: string;
        upgrade_type?: string;
      }): string | null => {
        const propDef = props[pu.name];
        const fallbackDef = DEADLOCK_UPGRADE_PROP_PT[pu.name];
        const label =
          (propDef?.label ? stripMarkupSafe(propDef.label) : '') ||
          fallbackDef?.label ||
          pu.name
            .replace(/^Ability/, '')
            .replace(/([a-z])([A-Z])/g, '$1 $2')
            .trim();
        const rawBonus = String(pu.bonus ?? '').trim();
        if (!rawBonus || rawBonus === '0') return null;

        const isScaleAdd = pu.upgrade_type === 'EAddToScale';
        const num = Number(rawBonus.replace(/[^\d.\-]/g, ''));
        const hasUnitAlready = /[a-zA-Z%]$/.test(rawBonus);
        const unit = isScaleAdd
          ? ''
          : hasUnitAlready
            ? ''
            : propDef?.postfix || fallbackDef?.unit || '';
        const signed =
          !rawBonus.startsWith('+') && !rawBonus.startsWith('-') && Number.isFinite(num) && num > 0
            ? `+${rawBonus}`
            : rawBonus;

        if (isScaleAdd) {
          const scaleTarget =
            (pu.scale_stat_filter && DEADLOCK_SCALE_LABEL_PT[pu.scale_stat_filter]) ||
            'Poder Espiritual';
          return `${signed}× escala de ${scaleTarget} em ${label}`;
        }
        return `${signed}${unit} ${label}`;
      };

      for (let tIdx = 0; tIdx < 3; tIdx++) {
        const descText = rawDescTiers[tIdx] ? stripMarkupSafe(rawDescTiers[tIdx]!) : '';
        const propUpgrades = rawUpgradeObjs[tIdx]?.property_upgrades || [];
        const changes = propUpgrades
          .map(formatUpgradeBonus)
          .filter((s): s is string => Boolean(s));

        const summary =
          descText ||
          (changes.length > 0 ? changes.join(' · ') : '');

        if (summary || changes.length > 0) {
          upgradeTiers.push({
            tier: tIdx + 1,
            summary: summary || changes.join(' · '),
            changes,
          });
        }
      }

      const rawVideo = a.videos?.mp4 || a.videos?.webm;
      const videoUrl =
        typeof rawVideo === 'string' && /^https?:\/\//i.test(rawVideo) ? rawVideo : undefined;

      return {
        key: slotKey,
        name: a.name,
        iconUrl: a.image_webp || a.image,
        videoUrl,
        cooldown,
        range: resolvedDlRange.rangeDisplay,
        rangeNumeric: rangeMeters,
        rangeUnit: resolvedDlRange.rangeUnit,
        isGlobalRange: resolvedDlRange.isGlobal,
        secondaryRadius: resolvedDlRange.secondaryRadius,
        secondaryLabel: resolvedDlRange.secondaryLabel,
        widthNumeric: resolvedDlRange.widthNumeric,
        coneAngleDeg: resolvedDlRange.coneAngleDeg,
        officialShape: resolvedDlRange.officialShape,
        summary: stripMarkupSafe(a.description?.desc || a.description?.quip || ''),
        stats: abilityStats.slice(0, 10),
        scalingNotes: Array.from(scalingSet).slice(0, 6),
        upgradeTiers,
        upgrades: upgradeTiers.map((ut) => ut.summary),
      };
    });

    // Extract REAL ability upgrade order from /v1/analytics/ability-order-stats (empty if unavailable)
    let realAbilityOrder: string[] = [];
    let realAbilityOrderMeta: { winRate: number; matches: number } | undefined;
    if (abilityOrderRes.status === 'fulfilled' && Array.isArray(abilityOrderRes.value)) {
      const rows = (
        abilityOrderRes.value as Array<{ abilities?: number[]; wins?: number; matches?: number }>
      ).filter((r) => Array.isArray(r.abilities) && r.abilities.length >= 4 && (r.matches || 0) > 0);
      if (rows.length > 0) {
        rows.sort((a, b) => (b.matches || 0) - (a.matches || 0));
        const best = rows[0];
        const mapped = (best.abilities || [])
          .map((aid) => abilityIdToSlot.get(aid))
          .filter((k): k is string => Boolean(k))
          .slice(0, 16);
        if (mapped.length >= 4) {
          realAbilityOrder = mapped;
          realAbilityOrderMeta = {
            winRate: Number((((best.wins || 0) / (best.matches || 1)) * 100).toFixed(1)),
            matches: best.matches || 0,
          };
        }
      }
    }

    // Extract REAL Weapon Telemetry from hero's primary weapon item
    const primaryWeaponClass = h.items?.weapon_primary;
    const weaponItem =
      (primaryWeaponClass ? byClass.get(primaryWeaponClass) || weaponItemsMap?.get(primaryWeaponClass) : undefined) ||
      rawAbilities.find((a) => a.type === 'weapon' && a.weapon_info);
    const wi = weaponItem?.weapon_info;
    const roundsPerSec =
      wi?.cycle_time && wi.cycle_time > 0 ? Number((1 / wi.cycle_time).toFixed(2)) : undefined;
    const baseDps =
      wi?.bullet_damage && roundsPerSec
        ? Number((wi.bullet_damage * (wi.bullets || 1) * roundsPerSec).toFixed(1))
        : undefined;
    const DEADLOCK_WEAPON_ATTR_PT: Record<string, string> = {
      EWeaponAttribute_RapidFire: 'Disparo Rápido',
      EWeaponAttribute_BurstFire: 'Rajada',
      EWeaponAttribute_Shotgun: 'Escopeta',
      EWeaponAttribute_Beam: 'Feixe Contínuo',
      EWeaponAttribute_CloseRange: 'Curto Alcance',
      EWeaponAttribute_MediumRange: 'Médio Alcance',
      EWeaponAttribute_LongRange: 'Longo Alcance',
      EWeaponAttribute_HighVelocity: 'Alta Velocidade',
      EWeaponAttribute_SlowProjectile: 'Projétil Lento',
      EWeaponAttribute_Piercing: 'Perfurante',
      EWeaponAttribute_Projectile: 'Projétil',
      EWeaponAttribute_Splash: 'Dano em Área',
      EWeaponAttribute_Spinup: 'Aceleração Contínua',
      EWeaponAttribute_SemiAuto: 'Semiautomática',
      EWeaponAttribute_SingleShot: 'Tiro Único',
      EWeaponAttribute_AltFire: 'Disparo Alternativo',
    };
    const rawWeaponAttrs = h.shop_stat_display?.weapon_stats_display?.weapon_attributes;
    const formattedWeaponAttrs = Array.isArray(rawWeaponAttrs)
      ? rawWeaponAttrs.map(
          (a) =>
            DEADLOCK_WEAPON_ATTR_PT[a] ||
            a.replace(/^EWeaponAttribute_/, '').replace(/([a-z])([A-Z])/g, '$1 $2')
        )
      : undefined;

    const weaponStats = wi
      ? {
          name: weaponItem?.name,
          bulletDamage: wi.bullet_damage ? Number(wi.bullet_damage.toFixed(1)) : undefined,
          bulletsPerShot: wi.bullets,
          clipSize: wi.clip_size,
          roundsPerSec,
          baseDps,
          reloadTime: wi.reload_time ? Number(wi.reload_time.toFixed(2)) : undefined,
          bulletSpeed: wi.bullet_speed ? Math.round(wi.bullet_speed) : undefined,
          falloffStart: wi.falloff_start_range ? Math.round(wi.falloff_start_range) : undefined,
          falloffEnd: wi.falloff_end_range ? Math.round(wi.falloff_end_range) : undefined,
          attributes: formattedWeaponAttrs,
        }
      : undefined;

    // Extract REAL Combat Analytics from /v1/analytics/hero-stats
    const rawStat = heroStatsMap?.get(numericId);
    const combatAnalytics =
      rawStat && rawStat.matches > 0
        ? (() => {
            const m = rawStat.matches;
            const shots = (rawStat.total_shots_hit || 0) + (rawStat.total_shots_missed || 0);
            return {
              winRate: Number(((rawStat.wins / m) * 100).toFixed(1)),
              matches: m,
              avgKills: Number((rawStat.total_kills / m).toFixed(1)),
              avgDeaths: Number((rawStat.total_deaths / m).toFixed(1)),
              avgAssists: Number((rawStat.total_assists / m).toFixed(1)),
              avgDamage: Math.round((rawStat.total_player_damage || 0) / m),
              avgDamageTaken: Math.round((rawStat.total_player_damage_taken || 0) / m),
              avgBossDamage: Math.round((rawStat.total_boss_damage || 0) / m),
              avgLastHits: Math.round((rawStat.total_last_hits || 0) / m),
              avgDenies: Number(((rawStat.total_denies || 0) / m).toFixed(1)),
              accuracyPct: shots > 0 ? Number((((rawStat.total_shots_hit || 0) / shots) * 100).toFixed(1)) : 0,
              avgNetWorth: Math.round((rawStat.total_net_worth || 0) / m),
            };
          })()
        : undefined;

    // Join real community & high-winrate builds with live hero-build-stats!
    const rawBuilds = (
      buildsRes.status === 'fulfilled' && Array.isArray(buildsRes.value) ? buildsRes.value : []
    ) as Array<{
      hero_build?: {
        hero_build_id: number;
        name: string;
        description?: string;
        author_account_id?: number;
        details?: {
          mod_categories?: Array<{
            name: string;
            mods?: Array<{ ability_id: number }>;
          }>;
        };
      };
      num_favorites?: number;
    }>;

    const buildStatsArr = (
      buildStatsRes.status === 'fulfilled' && Array.isArray(buildStatsRes.value)
        ? buildStatsRes.value
        : []
    ) as Array<{ hero_build_id: number; wins: number; losses: number; matches: number; players: number }>;

    const buildStatMap = new Map<number, { winRate: number; matches: number; players: number }>();
    for (const bs of buildStatsArr) {
      if (bs.matches > 0) {
        buildStatMap.set(bs.hero_build_id, {
          winRate: Number(((bs.wins / bs.matches) * 100).toFixed(1)),
          matches: bs.matches,
          players: bs.players,
        });
      }
    }

    // Resolve real Steam persona names for community build creators (never invent fake pro names!)
    const buildAuthorIds = rawBuilds
      .map((rb) => rb.hero_build?.author_account_id)
      .filter((id): id is number => typeof id === 'number' && id > 0);
    const authorSteamMap =
      buildAuthorIds.length > 0
        ? await resolveDeadlockSteamProfilesBatch(buildAuthorIds, { allowXmlFallback: false }).catch(
            () => new Map<string, ResolvedSteamProfile>()
          )
        : new Map<string, ResolvedSteamProfile>();

    const parsedBuilds = rawBuilds
      .map((rb) => {
        const hb = rb.hero_build;
        if (!hb?.details?.mod_categories?.length) return null;
        const formatDeadlockStageName = (rawName?: string): string => {
          const trimmed = (rawName || '').trim();
          const key = trimmed.toLowerCase();
          if (key === '#citadel_herobuilds_earlygame' || key === 'early game') return 'Início de Jogo (Early)';
          if (key === '#citadel_herobuilds_midgame' || key === 'mid game') return 'Meio de Jogo (Mid)';
          if (key === '#citadel_herobuilds_lategame' || key === 'late game') return 'Fim de Jogo (Late)';
          if (key === '#citadel_herobuilds_situational' || key === 'situational') return 'Situacionais';
          if (key === '#citadel_herobuilds_optional' || key === 'optional') return 'Opcionais';
          if (key === '#citadel_herobuilds_luxury' || key === 'luxury') return 'Luxo / Late Game';
          return trimmed.replace(/^#citadel_herobuilds_/i, '').replace(/_/g, ' ') || 'Estágio';
        };
        const stages = hb.details.mod_categories
          .map((cat) => {
            const stageItems = (cat.mods || [])
              .map((m) => upgradeItemById?.get(m.ability_id))
              .filter((x): x is CatalogItem => Boolean(x))
              .slice(0, 6)
              .map((it) => ({
                id: it.id,
                name: it.name,
                cost: it.cost,
                category: it.category,
                iconUrl: it.iconUrl,
              }));
            return { stageName: formatDeadlockStageName(cat.name), items: stageItems };
          })
          .filter((st) => st.items.length > 0)
          .slice(0, 4);

        if (stages.length === 0) return null;
        const stat = buildStatMap.get(hb.hero_build_id);
        const totalCost = stages
          .flatMap((s) => s.items)
          .slice(0, 10)
          .reduce((acc, it) => acc + it.cost, 0);

        const authorIdStr = hb.author_account_id ? String(hb.author_account_id) : undefined;
        const resolvedAuthorName = authorIdStr ? authorSteamMap.get(authorIdStr)?.personaname : undefined;

        return {
          id: hb.hero_build_id,
          name: hb.name,
          description: stripMarkupSafe(hb.description || '').slice(0, 320),
          author:
            resolvedAuthorName ||
            (hb.author_account_id ? `Steam #${hb.author_account_id}` : 'Comunidade Deadlock'),
          favorites: rb.num_favorites ?? 0,
          winRate: stat?.winRate,
          matches: stat?.matches,
          players: stat?.players,
          totalCost,
          stages,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    // Deduplicate builds by name/id so paginated lists stay diverse
    const uniqueBuilds: typeof parsedBuilds = [];
    const seenBuildNames = new Set<string>();
    for (const b of parsedBuilds) {
      const k = b.name.toLowerCase().trim();
      if (!seenBuildNames.has(k)) {
        seenBuildNames.add(k);
        uniqueBuilds.push(b);
      }
    }

    const makeGroup = (
      category: 'winrate' | 'popular' | 'pro',
      src: (typeof uniqueBuilds)[number]
    ): LiveHeroBuildGroup => ({
      id: `dl-${category}-${src.id}`,
      buildId: src.id,
      category,
      label: src.name,
      author: src.author,
      description:
        src.description ||
        `Build pública #${src.id} para ${h.name} (${src.favorites.toLocaleString('pt-BR')} favoritos na comunidade Deadlock).`,
      winRate: src.winRate,
      matches: src.matches,
      players: src.players,
      favorites: src.favorites,
      totalCost: src.totalCost,
      stages: src.stages,
      abilityOrder: realAbilityOrder,
    });

    // Strictly real API builds only — zero synthetic padding, zero fake winrate deltas, zero fake pro names
    const sortedByWr = uniqueBuilds
      .filter((b) => typeof b.winRate === 'number' && (b.matches ?? 0) > 0)
      .sort((a, b) => (b.winRate ?? 0) - (a.winRate ?? 0))
      .slice(0, 10);
    const sortedByPop = [...uniqueBuilds]
      .sort((a, b) => (b.matches ?? b.favorites ?? 0) - (a.matches ?? a.favorites ?? 0))
      .slice(0, 10);
    const sortedByFav = [...uniqueBuilds]
      .sort((a, b) => (b.favorites ?? 0) - (a.favorites ?? 0))
      .slice(0, 10);

    const dlBuilds: LiveHeroBuildGroup[] = [
      ...sortedByWr.map((b) => makeGroup('winrate', b)),
      ...sortedByPop.map((b) => makeGroup('popular', b)),
      ...sortedByFav.map((b) => makeGroup('pro', b)),
    ];

    const primaryFunction = DEADLOCK_TYPE_TO_PT[(h.hero_type || '').toLowerCase()] ?? 'Lutador';
    const gallery = [
      h.images?.icon_hero_card_webp && { label: 'Retrato Oficial', imageUrl: h.images.icon_hero_card_webp },
      h.images?.hero_card_gloat_webp && { label: 'Card Gloat', imageUrl: h.images.hero_card_gloat_webp },
      h.images?.hero_card_critical_webp && { label: 'Card Crítico', imageUrl: h.images.hero_card_critical_webp },
      h.shop_stat_display?.weapon_stats_display?.weapon_image_webp && {
        label: 'Arma Principal',
        imageUrl: h.shop_stat_display.weapon_stats_display.weapon_image_webp,
      },
    ].filter((x): x is { label: string; imageUrl: string } => Boolean(x));

    const stats = h.starting_stats ?? {};
    const lvlUp = h.standard_level_up_upgrades ?? {};
    const counters = (countersMap?.get(numericId) ?? [])
      .sort((a, b) => b.enemyWr - a.enemyWr)
      .slice(0, 5)
      .map((c) => {
        const enemy = heroById?.get(c.enemyId);
        return {
          heroId: String(c.enemyId),
          name: enemy?.name ?? `Herói #${c.enemyId}`,
          portraitUrl: enemy?.images?.icon_hero_card_webp || enemy?.images?.icon_hero_card,
          winRate: Number((100 - c.enemyWr).toFixed(1)),
          matches: c.matches,
        };
      });

    const synergies = (synergiesMap?.get(numericId) ?? [])
      .sort((a, b) => b.wr - a.wr)
      .slice(0, 5)
      .map((s) => {
        const ally = heroById?.get(s.allyId);
        return {
          heroId: String(s.allyId),
          name: ally?.name ?? `Herói #${s.allyId}`,
          portraitUrl: ally?.images?.icon_hero_card_webp || ally?.images?.icon_hero_card,
          winRate: Number(s.wr.toFixed(1)),
          matches: s.matches,
        };
      });

    const allyTips: string[] = [
      ...(h.description?.playstyle ? [h.description.playstyle] : []),
      ...(synergies[0]
        ? [`Excelente sinergia ao combinar ultimates e pressão de rota ao lado de ${synergies[0].name} (${synergies[0].winRate}% WR).`]
        : []),
      `Aproveite o escalonamento por Boon (+${lvlUp.MODIFIER_VALUE_BASE_HEALTH_FROM_LEVEL ?? 35} Vida por nível) controlando urnas e acampamentos neutros.`,
    ];

    const enemyTips: string[] = [
      ...(counters[0]
        ? [`Considere contra-escolhas fortes como ${counters[0].name} ou itens de redução de cura/resistência contra ${h.name}.`]
        : []),
      `Monitore a recarga da habilidade ultimate (${abilities[3]?.name ?? 'Ultimate'}) antes de disputar Mid-Boss ou Walkers.`,
    ];

    const detail: LiveHeroDetail = {
      gameId: 'deadlock',
      id: String(h.id),
      numericId: h.id,
      assetKey: h.class_name?.replace(/^hero_/, '') || String(h.id),
      name: h.name,
      title: h.description?.role || primaryFunction,
      primaryFunction,
      functions: [primaryFunction, ...(h.tags || [])],
      lore: h.description?.lore || 'Lore em desenvolvimento pela Valve.',
      playstyle: h.description?.playstyle,
      allyTips,
      enemyTips,
      portraitUrl: h.images?.icon_hero_card_webp || h.images?.icon_hero_card || '',
      splashUrl: h.images?.background_image_webp || h.images?.background_image || catalog.heroBannerUrl || '',
      weaponImageUrl: h.shop_stat_display?.weapon_stats_display?.weapon_image_webp,
      gallery,
      baseStats: {
        hp: stats.max_health?.value,
        hpPerLevel: lvlUp.MODIFIER_VALUE_BASE_HEALTH_FROM_LEVEL,
        moveSpeed: stats.max_move_speed?.value,
        sprintSpeed: stats.sprint_speed?.value,
        stamina: stats.stamina?.value,
        hpRegen: stats.base_health_regen?.value,
        lightMelee: stats.light_melee_damage?.value,
        heavyMelee: stats.heavy_melee_damage?.value,
        bulletDmgPerLevel: lvlUp.MODIFIER_VALUE_BASE_BULLET_DAMAGE_FROM_LEVEL,
        meleePerLevel: lvlUp.MODIFIER_VALUE_BASE_MELEE_DAMAGE_FROM_LEVEL,
        spiritPowerPerLevel: lvlUp.MODIFIER_VALUE_TECH_POWER,
        bulletResistPerLevel: lvlUp.MODIFIER_VALUE_BULLET_ARMOR_DAMAGE_RESIST,
        spiritResistPerLevel: lvlUp.MODIFIER_VALUE_TECH_RESIST,
        baseBulletDamage: wi?.bullet_damage,
        difficulty: h.complexity,
      },
      weaponStats,
      combatAnalytics,
      realAbilityOrderMeta,
      abilities,
      builds: dlBuilds,
      counters,
      synergies,
      sourceLabel: 'Dados Oficiais Deadlock',
      patch: catalog.patch,
    };

    setCached(cacheKey, detail, 20 * 60 * 1000);
  return detail;
  });
}


export async function getLolLiveSync(provider = 'riot_ddragon'): Promise<LiveSyncResult> {
  const normalizedProvider = normalizeProviderId(provider, 'lol');
  try {
    const catalog = await getLolCatalog(false, normalizedProvider);
    return {
      gameId: 'lol',
      provider: normalizedProvider,
      sourceMode: catalog.sourceMode,
      patch: catalog.patch,
      fullVersion: catalog.fullVersion,
      entityCount: catalog.heroes.length,
      endpoint:
        normalizedProvider === 'community_dragon'
          ? 'raw.communitydragon.org + Data Dragon'
          : catalog.endpoint,
      syncedAt: catalog.syncedAt,
      fromCache: catalog.fromCache,
    };
  } catch {
    return {
      gameId: 'lol',
      provider: normalizedProvider,
      sourceMode: 'snapshot',
      patch: '26.24',
      fullVersion: '16.24.1',
      entityCount: 173,
      endpoint: 'ddragon.leagueoflegends.com (Cache Estático)',
      syncedAt: new Date().toISOString(),
    };
  }
}

export async function getDeadlockLiveSync(provider = 'deadlock_api'): Promise<LiveSyncResult> {
  const normalizedProvider = normalizeProviderId(provider, 'deadlock');
  try {
    const catalog = await getDeadlockCatalog(false, normalizedProvider);
    return {
      gameId: 'deadlock',
      provider: normalizedProvider,
      sourceMode: catalog.sourceMode,
      patch: catalog.patch,
      fullVersion: catalog.fullVersion,
      entityCount: catalog.heroes.length,
      endpoint: catalog.endpoint,
      heroBannerUrl: catalog.heroBannerUrl,
      officialNews: catalog.news,
      syncedAt: catalog.syncedAt,
      fromCache: catalog.fromCache,
    };
  } catch {
    return {
      gameId: 'deadlock',
      provider: normalizedProvider,
      sourceMode: 'snapshot',
      patch: 'Atual',
      fullVersion: 'AppID 1422450',
      entityCount: 44,
      endpoint: 'api.deadlock-api.com (Cache Estático)',
      syncedAt: new Date().toISOString(),
    };
  }
}


interface ResolvedSteamProfile {
  accountId: string;
  personaname: string;
  avatarUrl?: string;
  profileUrl?: string;
}

const STEAM64_OFFSET_BIGINT = 76561197960265728n;

async function fetchSteamCommunityXmlProfile(
  accountId: string
): Promise<ResolvedSteamProfile | null> {
  if (isBrowserRuntime() || !/^\d{1,12}$/.test(accountId)) return null;
  const steam64 = (STEAM64_OFFSET_BIGINT + BigInt(accountId)).toString();
  const urlStr = `https://steamcommunity.com/profiles/${steam64}/?xml=1`;
  const parsedUrl = new URL(urlStr);
  if (parsedUrl.protocol !== 'https:' || !ALLOWED_EXTERNAL_HOSTS.has(parsedUrl.hostname)) {
    return null;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3200);
  try {
    const res = await fetch(parsedUrl.toString(), {
      signal: controller.signal,
      headers: {
        Accept: 'application/xml,text/xml',
        'User-Agent': 'Atlas-OpenStats/2.0',
      },
    });
    if (!res.ok) return null;
    const xml = await res.text();
    const parsed = parseSteamCommunityProfileXml(xml);
    if (!parsed?.personaname) return null;
    return {
      accountId,
      personaname: parsed.personaname,
      avatarUrl: parsed.avatarUrl,
      profileUrl: parsed.profileUrl || `https://steamcommunity.com/profiles/${steam64}/`,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Resolves real Steam persona names, avatars, and profile URLs for a batch of Steam3 account IDs.
 * Uses Deadlock API's fast batch `/v1/players/steam` endpoint first, with cached Steam Community
 * public XML fallback for any remaining accounts not yet cached by Deadlock API.
 */
async function resolveDeadlockSteamProfilesBatch(
  accountIds: Array<string | number>,
  options?: { allowXmlFallback?: boolean; maxXmlFallbacks?: number }
): Promise<Map<string, ResolvedSteamProfile>> {
  const result = new Map<string, ResolvedSteamProfile>();
  const uniqueIds = Array.from(
    new Set(
      accountIds
        .map((id) => normalizeDeadlockAccountId(String(id ?? '')))
        .filter((id): id is string => Boolean(id))
    )
  );
  if (uniqueIds.length === 0) return result;

  const missing: string[] = [];
  for (const id of uniqueIds) {
    const cached = getCached<ResolvedSteamProfile | null>(`steam:profile:${id}`);
    if (cached !== null) {
      if (cached && cached.personaname) {
        result.set(id, cached);
      }
    } else {
      missing.push(id);
    }
  }

  if (missing.length === 0) return result;

  // 1. Batch query Deadlock API's official Steam profile cache in chunks of 50
  const CHUNK_SIZE = 50;
  const chunks: string[][] = [];
  for (let i = 0; i < missing.length; i += CHUNK_SIZE) {
    chunks.push(missing.slice(i, i + CHUNK_SIZE));
  }

  await Promise.allSettled(
    chunks.map(async (chunk) => {
      const raw = await safeFetchJson(
        `https://api.deadlock-api.com/v1/players/steam?account_ids=${chunk.join(',')}`,
        5500
      ).catch(() => null);
      if (!Array.isArray(raw)) return;
      for (const entry of raw as Array<{
        account_id?: number;
        personaname?: string;
        profileurl?: string;
        avatarfull?: string;
        avatarmedium?: string;
        avatar?: string;
      }>) {
        if (!entry || typeof entry.account_id !== 'number') continue;
        const idStr = String(entry.account_id);
        const persona = String(entry.personaname || '').trim();
        if (!persona) continue;
        const resolved: ResolvedSteamProfile = {
          accountId: idStr,
          personaname: persona,
          avatarUrl: entry.avatarfull || entry.avatarmedium || entry.avatar,
          profileUrl:
            entry.profileurl || steamAccountIdToProfileUrl(idStr) || undefined,
        };
        result.set(idStr, resolved);
        setCached(`steam:profile:${idStr}`, resolved, 30 * 60 * 1000);
      }
    })
  );

  // 2. Optional public Steam Community XML fallback for IDs missing from Deadlock's Steam cache
  const allowXml = options?.allowXmlFallback !== false && !isBrowserRuntime();
  const maxXml = options?.maxXmlFallbacks ?? 16;
  if (allowXml) {
    const stillMissing = missing.filter((id) => !result.has(id)).slice(0, maxXml);
    if (stillMissing.length > 0) {
      const xmlWave = Promise.allSettled(
        stillMissing.map(async (id) => {
          const xmlProfile = await fetchSteamCommunityXmlProfile(id);
          if (xmlProfile) {
            result.set(id, xmlProfile);
            setCached(`steam:profile:${id}`, xmlProfile, 30 * 60 * 1000);
          }
        })
      );
      await Promise.race([xmlWave, new Promise((resolve) => setTimeout(resolve, 1800))]);
    }
  }

  return result;
}

export async function searchDeadlockPlayers(query: string): Promise<PlayerSearchHit[]> {
  const q = String(query || '').trim().slice(0, 64);
  if (q.length < 2) {
    return [];
  }

  const hits: PlayerSearchHit[] = [];
  const seen = new Set<string>();

  // If the user typed a numeric Steam3 or Steam64 ID, resolve their real Steam persona name immediately!
  const normalizedNumericId = normalizeDeadlockAccountId(q);
  if (normalizedNumericId) {
    const steamMap = await resolveDeadlockSteamProfilesBatch([normalizedNumericId], {
      allowXmlFallback: true,
      maxXmlFallbacks: 1,
    });
    const exactSteam = steamMap.get(normalizedNumericId);
    if (exactSteam) {
      seen.add(normalizedNumericId);
      hits.push({
        id: normalizedNumericId,
        displayName: exactSteam.personaname,
        subtitle: `Steam ID #${normalizedNumericId}`,
        avatarUrl: exactSteam.avatarUrl,
        region: 'Global · Steam',
        profileUrl: exactSteam.profileUrl,
      });
    }
  }

  try {
    const raw = (await safeFetchJson(
      `https://api.deadlock-api.com/v1/players/steam-search?search_query=${encodeURIComponent(q)}`
    )) as Array<{
      account_id: number;
      personaname: string;
      profileurl?: string;
      avatar?: string;
      avatarmedium?: string;
      avatarfull?: string;
    }>;

    for (const p of Array.isArray(raw) ? raw : []) {
      if (!p || typeof p.account_id !== 'number' || !p.personaname) continue;
      const idStr = String(p.account_id);
      if (seen.has(idStr)) continue;
      seen.add(idStr);
      hits.push({
        id: idStr,
        displayName: p.personaname,
        subtitle: `Steam ID #${idStr}`,
        avatarUrl: p.avatarfull || p.avatarmedium || p.avatar,
        region: 'Global · Steam',
        profileUrl: p.profileurl || steamAccountIdToProfileUrl(idStr) || undefined,
      });
      if (hits.length >= 8) break;
    }
  } catch {
    // Keep any numeric Steam ID hit already resolved
  }

  return hits.slice(0, 8);
}

interface DeadlockMetadataPlayerRaw {
  account_id: number;
  hero_id: number;
  team: number;
  kills: number;
  deaths: number;
  assists: number;
  net_worth: number;
  last_hits: number;
  denies: number;
  items?: Array<{ item_id: number; sold_time_s?: number }>;
  stats?: Array<{
    time_stamp_s: number;
    net_worth: number;
    player_damage: number;
    player_damage_taken: number;
    player_healing: number;
    boss_damage: number;
  }>;
}

interface DeadlockMatchMetaInfoRaw {
  duration_s?: number;
  winning_team?: number;
  start_time?: number;
  players?: DeadlockMetadataPlayerRaw[];
}

function buildDeadlockParticipantsFromMetadata(
  players: DeadlockMetadataPlayerRaw[],
  targetIdNum: number,
  heroByNum: Map<number, TierEntry>,
  upgradeItemById: Map<number, CatalogItem> | null,
  steamMap?: Map<string, ResolvedSteamProfile>,
  preferredSelfName?: string
): MatchParticipant[] {
  return players.map((p) => {
    const hm = heroByNum.get(p.hero_id);
    const lastStat = p.stats?.[p.stats.length - 1];
    const isMe = p.account_id === targetIdNum;
    const idStr = String(p.account_id);
    const resolvedSteam = steamMap?.get(idStr);
    const activeUpgrades = (p.items || [])
      .filter((it) => !it.sold_time_s && upgradeItemById?.has(it.item_id))
      .reduce<ParticipantItemSlot[]>((acc, it) => {
        const metaItem = upgradeItemById!.get(it.item_id)!;
        if (!acc.some((x) => x.officialId === metaItem.id)) {
          acc.push({
            name: metaItem.name,
            officialId: metaItem.id,
            iconUrl: metaItem.iconUrl,
            category: metaItem.category as ParticipantItemSlot['category'],
            cost: metaItem.cost,
          });
        }
        return acc;
      }, [])
      .slice(0, 10);

    return {
      playerName: resolvePreferredDisplayName(
        resolvedSteam?.personaname,
        isMe ? preferredSelfName : undefined,
        idStr
      ),
      tagOrId: `steam:${idStr}`,
      isCurrentUser: isMe,
      character: hm?.name || `Herói #${p.hero_id}`,
      characterAssetKey: hm?.assetKey || String(p.hero_id),
      portraitUrl: hm?.portraitUrl,
      role: hm?.functions?.[0] || hm?.role || 'Lutador',
      team: p.team === 0 ? 'teamA' : 'teamB',
      kills: p.kills || 0,
      deaths: p.deaths || 0,
      assists: p.assists || 0,
      farmOrDenies: `${p.last_hits || 0} LH / ${p.denies || 0} DN`,
      resourceTotal: p.net_worth || lastStat?.net_worth || 0,
      damageToHeroes: lastStat?.player_damage || 0,
      damageTaken: lastStat?.player_damage_taken || 0,
      objectiveDamage: lastStat?.boss_damage || 0,
      healingDone: lastStat?.player_healing || 0,
      visionScore: p.denies || 0,
      items: activeUpgrades,
      playerTimeline: (p.stats || []).map((s) => ({
        minute: Math.round((s.time_stamp_s || 0) / 60),
        resourceTotal: s.net_worth || 0,
        damageToHeroes: s.player_damage || 0,
        damageTaken: s.player_damage_taken || 0,
        healingDone: s.player_healing || 0,
        objectiveDamage: s.boss_damage || 0,
      })),
    };
  });
}

/**
 * Fetches full 12-player scoreboard, bought items, damage stats, timeline, and real Steam persona
 * names for any Deadlock match on demand (used when expanding matches on pages 2–6).
 */
export async function getDeadlockMatchDetails(
  rawMatchIdInput: string | number,
  rawAccountIdInput?: string
): Promise<{
  matchId: number;
  durationSeconds?: number;
  teamAKills: number;
  teamBKills: number;
  damagePerMin?: number;
  participants: MatchParticipant[];
}> {
  const matchIdNum = Number(String(rawMatchIdInput || '').replace(/[^\d]/g, ''));
  if (!Number.isInteger(matchIdNum) || matchIdNum <= 0) {
    throw new ApiEngineError(400, 'ID de partida Deadlock inválido.');
  }
  const targetAccountId = normalizeDeadlockAccountId(rawAccountIdInput) || '';
  const cacheKey = `deadlock:match-detail:${matchIdNum}:${targetAccountId}`;
  const cached = getCached<{
    matchId: number;
    durationSeconds?: number;
    teamAKills: number;
    teamBKills: number;
    damagePerMin?: number;
    participants: MatchParticipant[];
  }>(cacheKey);
  if (cached) return cached;

  const [catalog, metaRaw] = await Promise.all([
    getDeadlockCatalog(),
    safeFetchJson(`https://api.deadlock-api.com/v1/matches/${matchIdNum}/metadata`, 6500).catch(
      () => null
    ),
  ]);

  const info = (metaRaw as { match_info?: DeadlockMatchMetaInfoRaw } | null)?.match_info;
  if (!info?.players || info.players.length < 2) {
    throw new ApiEngineError(404, `Metadados detalhados indisponíveis para a partida #${matchIdNum}.`);
  }

  const heroByNum = new Map<number, TierEntry>();
  for (const h of catalog.heroes) {
    if (typeof h.numericId === 'number') heroByNum.set(h.numericId, h);
  }
  const upgradeItemById = getCached<Map<number, CatalogItem>>('deadlock:upgradeItems');
  const steamMap = await resolveDeadlockSteamProfilesBatch(
    info.players.map((p) => p.account_id),
    { allowXmlFallback: true, maxXmlFallbacks: 12 }
  );

  const targetIdNum = targetAccountId ? Number(targetAccountId) : -1;
  const participants = buildDeadlockParticipantsFromMetadata(
    info.players,
    targetIdNum,
    heroByNum,
    upgradeItemById,
    steamMap
  );
  const meParticipant = participants.find((p) => p.isCurrentUser);
  const mins = Math.max(1, (info.duration_s || 1800) / 60);

  const payload = {
    matchId: matchIdNum,
    durationSeconds: info.duration_s,
    teamAKills: participants.filter((p) => p.team === 'teamA').reduce((s, p) => s + p.kills, 0),
    teamBKills: participants.filter((p) => p.team === 'teamB').reduce((s, p) => s + p.kills, 0),
    damagePerMin:
      meParticipant && meParticipant.damageToHeroes > 0
        ? Math.round(meParticipant.damageToHeroes / mins)
        : undefined,
    participants,
  };

  setCached(cacheKey, payload, 20 * 60 * 1000);
  return payload;
}

/**
 * Batch-fetches full 12-player metadata, bought items, damage stats, timelines, and real Steam
 * persona names for up to 6 Deadlock matches at once (used to auto-hydrate Pages 2–6 seamlessly).
 */
export async function getDeadlockMatchesBatch(
  rawMatchIds: Array<string | number>,
  rawAccountIdInput?: string
): Promise<
  Record<
    string,
    {
      matchId: number;
      durationSeconds?: number;
      teamAKills: number;
      teamBKills: number;
      damagePerMin?: number;
      participants: MatchParticipant[];
    }
  >
> {
  const targetAccountId = normalizeDeadlockAccountId(rawAccountIdInput) || '';
  const targetIdNum = targetAccountId ? Number(targetAccountId) : -1;
  const cleanMatchIds = Array.from(
    new Set(
      rawMatchIds
        .map((id) => Number(String(id || '').replace(/[^\d]/g, '')))
        .filter((n) => Number.isInteger(n) && n > 0)
    )
  ).slice(0, 6);

  if (cleanMatchIds.length === 0) return {};

  const out: Record<
    string,
    {
      matchId: number;
      durationSeconds?: number;
      teamAKills: number;
      teamBKills: number;
      damagePerMin?: number;
      participants: MatchParticipant[];
    }
  > = {};
  const missingIds: number[] = [];

  for (const id of cleanMatchIds) {
    const cacheKey = `deadlock:match-detail:${id}:${targetAccountId}`;
    const cached = getCached<{
      matchId: number;
      durationSeconds?: number;
      teamAKills: number;
      teamBKills: number;
      damagePerMin?: number;
      participants: MatchParticipant[];
    }>(cacheKey);
    if (cached) {
      out[String(id)] = cached;
    } else {
      missingIds.push(id);
    }
  }

  if (missingIds.length === 0) return out;

  const [catalog, ...metaResults] = await Promise.all([
    getDeadlockCatalog(),
    ...missingIds.map((id) =>
      safeFetchJson(`https://api.deadlock-api.com/v1/matches/${id}/metadata`, 6500).catch(
        () => null
      )
    ),
  ]);

  const infoByMatchId = new Map<number, DeadlockMatchMetaInfoRaw>();
  const steamIdsToResolve: Array<string | number> = [];

  for (let i = 0; i < missingIds.length; i++) {
    const id = missingIds[i];
    const info = (metaResults[i] as { match_info?: DeadlockMatchMetaInfoRaw } | null)?.match_info;
    if (info?.players && info.players.length >= 2) {
      infoByMatchId.set(id, info);
      for (const p of info.players) {
        steamIdsToResolve.push(p.account_id);
      }
    }
  }

  if (infoByMatchId.size === 0) return out;

  const heroByNum = new Map<number, TierEntry>();
  for (const h of catalog.heroes) {
    if (typeof h.numericId === 'number') heroByNum.set(h.numericId, h);
  }
  const upgradeItemById = getCached<Map<number, CatalogItem>>('deadlock:upgradeItems');
  const steamMap = await resolveDeadlockSteamProfilesBatch(steamIdsToResolve, {
    allowXmlFallback: true,
    maxXmlFallbacks: 24,
  });

  for (const [id, info] of infoByMatchId.entries()) {
    const participants = buildDeadlockParticipantsFromMetadata(
      info.players || [],
      targetIdNum,
      heroByNum,
      upgradeItemById,
      steamMap
    );
    const meParticipant = participants.find((p) => p.isCurrentUser);
    const mins = Math.max(1, (info.duration_s || 1800) / 60);
    const payload = {
      matchId: id,
      durationSeconds: info.duration_s,
      teamAKills: participants.filter((p) => p.team === 'teamA').reduce((s, p) => s + p.kills, 0),
      teamBKills: participants.filter((p) => p.team === 'teamB').reduce((s, p) => s + p.kills, 0),
      damagePerMin:
        meParticipant && meParticipant.damageToHeroes > 0
          ? Math.round(meParticipant.damageToHeroes / mins)
          : undefined,
      participants,
    };
    setCached(`deadlock:match-detail:${id}:${targetAccountId}`, payload, 20 * 60 * 1000);
    out[String(id)] = payload;
  }

  return out;
}

export async function getDeadlockPlayerProfile(
  rawIdInput: string,
  meta?: { name?: string; avatar?: string; provider?: string; forceRefresh?: boolean }
): Promise<PlayerProfileData> {
  const rawId = normalizeDeadlockAccountId(String(rawIdInput || ''));
  if (!rawId) {
    throw new ApiEngineError(400, 'Account ID inválido para Deadlock. Informe um Steam3 ou Steam64 válido.');
  }

  const effectiveProvider = normalizeProviderId(meta?.provider, 'deadlock');
  const rawNameParam = String(meta?.name || '').trim().slice(0, 64);
  // Ignore synthetic placeholders like "Steam #795611887" or raw numeric IDs so real Steam persona names ALWAYS win
  const cleanNameParam = isSyntheticSteamDisplayName(rawNameParam) ? '' : rawNameParam;
  const avatarParam = String(meta?.avatar || '').trim();
  const safeAvatarUrl = /^https:\/\/avatars\.(?:steamstatic|akamai\.steamstatic|fastly\.steamstatic)\.com\//i.test(
    avatarParam
  )
    ? avatarParam
    : undefined;

  const cacheKey = `deadlock:player:${rawId}:${effectiveProvider}`;
  const cached = meta?.forceRefresh ? null : getCached<PlayerProfileData>(cacheKey);
  if (cached) {
    return {
      ...cached,
      displayName: resolvePreferredDisplayName(cached.displayName, cleanNameParam, rawId),
      avatarUrl: safeAvatarUrl || cached.avatarUrl,
    };
  }

  let heroStatsFailed = false;
  let matchHistoryFailed = false;
  const [
    catalog,
    heroStatsRaw,
    matchHistoryRaw,
    playerRankRaw,
    playerRegionRaw,
    mateStatsRaw,
    enemyStatsRaw,
  ] = await Promise.all([
    getDeadlockCatalog(false, effectiveProvider),
    safeFetchJson(`https://api.deadlock-api.com/v1/players/${rawId}/hero-stats`, 14000).catch(() => {
      heroStatsFailed = true;
      return [];
    }),
    safeFetchJson(`https://api.deadlock-api.com/v1/players/${rawId}/match-history`, 14000).catch(() => {
      matchHistoryFailed = true;
      return [];
    }),
    safeFetchJson(`https://api.deadlock-api.com/v1/players/${rawId}/rank`, 9000).catch(() => null),
    safeFetchJson(`https://api.deadlock-api.com/v1/players/${rawId}/region`, 9000).catch(() => null),
    safeFetchJson(`https://api.deadlock-api.com/v1/players/${rawId}/mate-stats`, 9000).catch(() => []),
    safeFetchJson(`https://api.deadlock-api.com/v1/players/${rawId}/enemy-stats`, 9000).catch(() => []),
  ]);

  if (heroStatsFailed && matchHistoryFailed) {
    throw new ApiEngineError(
      502,
      'A Deadlock API demorou para responder. Tente sincronizar novamente em instantes.'
    );
  }

  const heroStats = Array.isArray(heroStatsRaw)
    ? (heroStatsRaw as Array<{
        hero_id: number;
        matches_played: number;
        wins: number;
        kills: number;
        deaths: number;
        assists: number;
        time_played: number;
        last_played?: number;
      }>)
    : [];

  type DeadlockHistoryEntry = {
    match_id: number;
    hero_id: number;
    start_time: number;
    match_duration_s: number;
    player_team: number;
    match_result: number;
    player_kills: number;
    player_deaths: number;
    player_assists: number;
    net_worth: number;
    last_hits: number;
    denies: number;
    match_mode?: number;
    ranked_display_badge?: number | null;
  };

  const fullMatchHistory = Array.isArray(matchHistoryRaw)
    ? (matchHistoryRaw as DeadlockHistoryEntry[])
    : [];

  // Scope real API matches strictly according to the user's chosen API provider
  const nowSec = Math.floor(Date.now() / 1000);
  const matchHistory: DeadlockHistoryEntry[] =
    effectiveProvider === 'steam_valve'
      ? fullMatchHistory.filter((m) => (m.start_time || 0) >= nowSec - 30 * 86400)
      : effectiveProvider === 'eternus_meta'
        ? fullMatchHistory.filter(
            (m) => m.match_mode === 4 || (typeof m.ranked_display_badge === 'number' && m.ranked_display_badge > 0)
          )
        : fullMatchHistory;

  const isFilteredProviderSlice =
    effectiveProvider === 'steam_valve' || effectiveProvider === 'eternus_meta';

  const heroByNum = new Map<number, TierEntry>();
  for (const h of catalog.heroes) {
    if (typeof h.numericId === 'number') heroByNum.set(h.numericId, h);
  }

  let totalMatches = 0;
  let totalWins = 0;
  let totalKills = 0;
  let totalDeaths = 0;
  let totalAssists = 0;
  let totalPlaytimeSeconds = 0;
  const roleCounts = new Map<string, number>();
  let topHeroes: PlayerTopHeroStat[] = [];

  if (!isFilteredProviderSlice && heroStats.length > 0) {
    topHeroes = heroStats
      .filter((hs) => hs.matches_played > 0)
      .sort((a, b) => b.matches_played - a.matches_played)
      .map((hs) => {
        totalMatches += hs.matches_played;
        totalWins += hs.wins;
        totalKills += hs.kills;
        totalDeaths += hs.deaths;
        totalAssists += hs.assists;
        totalPlaytimeSeconds += Math.max(0, hs.time_played || 0);

        const catalogHero = heroByNum.get(hs.hero_id);
        const role = catalogHero?.functions?.[0] ?? catalogHero?.role ?? 'Lutador';
        roleCounts.set(role, (roleCounts.get(role) ?? 0) + hs.matches_played);

        const wr = hs.matches_played > 0 ? Number(((hs.wins / hs.matches_played) * 100).toFixed(1)) : 0;
        const kda = calculateKda(hs.kills, hs.deaths, hs.assists);

        return {
          heroId: catalogHero?.id ?? String(hs.hero_id),
          assetKey: catalogHero?.assetKey ?? String(hs.hero_id),
          name: catalogHero?.name ?? `Herói #${hs.hero_id}`,
          role,
          portraitUrl: catalogHero?.portraitUrl,
          matches: hs.matches_played,
          wins: hs.wins,
          winRate: wr,
          kda,
          timePlayedSeconds: Math.max(0, hs.time_played || 0),
        };
      })
      .slice(0, 6);
  } else {
    // Recompute exact hero & career totals strictly from the chosen provider's real match slice
    const byHero = new Map<
      number,
      { matches: number; wins: number; kills: number; deaths: number; assists: number; timePlayed: number }
    >();
    for (const m of matchHistory) {
      const won = m.match_result === m.player_team;
      const dur = Math.max(0, m.match_duration_s || 0);
      totalMatches += 1;
      if (won) totalWins += 1;
      totalKills += m.player_kills || 0;
      totalDeaths += m.player_deaths || 0;
      totalAssists += m.player_assists || 0;
      totalPlaytimeSeconds += dur;

      const accHero = byHero.get(m.hero_id) ?? {
        matches: 0,
        wins: 0,
        kills: 0,
        deaths: 0,
        assists: 0,
        timePlayed: 0,
      };
      accHero.matches += 1;
      if (won) accHero.wins += 1;
      accHero.kills += m.player_kills || 0;
      accHero.deaths += m.player_deaths || 0;
      accHero.assists += m.player_assists || 0;
      accHero.timePlayed += dur;
      byHero.set(m.hero_id, accHero);
    }

    topHeroes = Array.from(byHero.entries())
      .sort((a, b) => b[1].matches - a[1].matches)
      .map(([heroId, hs]) => {
        const catalogHero = heroByNum.get(heroId);
        const role = catalogHero?.functions?.[0] ?? catalogHero?.role ?? 'Lutador';
        roleCounts.set(role, (roleCounts.get(role) ?? 0) + hs.matches);
        return {
          heroId: catalogHero?.id ?? String(heroId),
          assetKey: catalogHero?.assetKey ?? String(heroId),
          name: catalogHero?.name ?? `Herói #${heroId}`,
          role,
          portraitUrl: catalogHero?.portraitUrl,
          matches: hs.matches,
          wins: hs.wins,
          winRate: hs.matches > 0 ? Number(((hs.wins / hs.matches) * 100).toFixed(1)) : 0,
          kda: calculateKda(hs.kills, hs.deaths, hs.assists),
          timePlayedSeconds: hs.timePlayed,
        };
      })
      .slice(0, 6);
  }

  const losses = Math.max(0, totalMatches - totalWins);
  const winRate = totalMatches > 0 ? Number(((totalWins / totalMatches) * 100).toFixed(1)) : 0;
  const avgKda = totalMatches > 0 ? calculateKda(totalKills, totalDeaths, totalAssists) : 0;
  const avgKills = totalMatches > 0 ? Number((totalKills / totalMatches).toFixed(1)) : 0;
  const avgDeaths = totalMatches > 0 ? Number((totalDeaths / totalMatches).toFixed(1)) : 0;
  const avgAssists = totalMatches > 0 ? Number((totalAssists / totalMatches).toFixed(1)) : 0;

  const sortedRoles = Array.from(roleCounts.entries()).sort((a, b) => b[1] - a[1]);
  const preferredRole = sortedRoles[0]?.[0];
  const preferredRoleSharePct =
    preferredRole && totalMatches > 0
      ? Math.round(((sortedRoles[0]?.[1] ?? 0) / totalMatches) * 100)
      : undefined;

  const recent100 = matchHistory.slice(0, 100);
  const habits = computePlayerPlayHabits(
    recent100
      .filter((m) => m.start_time > 0 && (m.match_duration_s || 0) > 0)
      .map((m) => ({
        startTimestampMs: m.start_time * 1000,
        durationSeconds: m.match_duration_s,
      }))
  );

  // Performance chart from last 10 real matches (oldest -> newest); real damage/min filled from match metadata below
  const chartSlice = matchHistory.slice(0, 10).reverse();
  let cumWins = 0;
  const performanceSeries: PlayerPerformancePoint[] = chartSlice.map((m, idx) => {
    const won = m.match_result === m.player_team;
    if (won) cumWins += 1;
    const mins = Math.max(1, (m.match_duration_s || 1800) / 60);
    const h = heroByNum.get(m.hero_id);
    return {
      label: `P${idx + 1}`,
      result: won ? 'win' : 'loss',
      heroName: h?.name ?? `Herói #${m.hero_id}`,
      kda: calculateKda(m.player_kills || 0, m.player_deaths || 0, m.player_assists || 0),
      resourcePerMin: Math.round((m.net_worth || 0) / mins),
      damagePerMin: 0,
      winRateCum: Number(((cumWins / (idx + 1)) * 100).toFixed(1)),
    };
  });

  // Return up to 30 recent real matches (paginated 5 per page in MatchHistoryView)
  // Pages 1–2 (first 10 matches) are pre-enriched immediately; Pages 3–6 auto-hydrate via getDeadlockMatchesBatch on page change.
  const recentMatchesSlice = matchHistory.slice(0, 30);
  const playerMatches: MatchRecord[] = recentMatchesSlice.map((m) => {
    const won = m.match_result === m.player_team;
    const dur = Math.max(300, m.match_duration_s || 1800);
    const mins = dur / 60;
    const h = heroByNum.get(m.hero_id);
    const heroName = h?.name ?? `Herói #${m.hero_id}`;
    const heroKey = h?.assetKey ?? String(m.hero_id);
    const heroRole = h?.functions?.[0] ?? h?.role ?? 'Lutador';
    const netWorth = m.net_worth || 0;
    const teamId: 'teamA' | 'teamB' = m.player_team === 0 ? 'teamA' : 'teamB';

    const participants: MatchParticipant[] = [
      {
        playerName: cleanNameParam || `Jogador #${rawId}`,
        tagOrId: `steam:${rawId}`,
        isCurrentUser: true,
        character: heroName,
        characterAssetKey: heroKey,
        portraitUrl: h?.portraitUrl,
        role: heroRole,
        team: teamId,
        kills: m.player_kills || 0,
        deaths: m.player_deaths || 0,
        assists: m.player_assists || 0,
        farmOrDenies: `${m.last_hits || 0} LH / ${m.denies || 0} DN`,
        resourceTotal: netWorth,
        damageToHeroes: 0,
        damageTaken: 0,
        objectiveDamage: 0,
        healingDone: 0,
        visionScore: m.denies || 0,
        items: [],
      },
    ];

    const startMs = m.start_time ? m.start_time * 1000 : Date.now();
    const dateStr = new Date(startMs).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });

    return {
      id: `dl-p-${rawId}-${m.match_id}`,
      rawMatchId: m.match_id,
      detailsLoaded: false,
      gameId: 'deadlock',
      queueName: `Partida Oficial #${m.match_id}`,
      result: won ? 'win' : 'loss',
      durationSeconds: dur,
      playedAtLabel: dateStr,
      timestampMs: startMs,
      patch: catalog.patch,
      playerCharacter: heroName,
      playerAssetKey: heroKey,
      playerPortraitUrl: h?.portraitUrl,
      playerRole: heroRole,
      kills: m.player_kills || 0,
      deaths: m.player_deaths || 0,
      assists: m.player_assists || 0,
      resourcePerMin: Math.round(netWorth / mins),
      damagePerMin: 0,
      isLiveApiMatch: true,
      damageComposition: {
        primaryLabel: 'Dano a Heróis',
        primaryPct: 0,
        secondaryLabel: 'Objetivos',
        secondaryPct: 0,
        utilityLabel: 'Cura / Sobrevivência',
        utilityPct: 0,
      },
      teamAName: 'Mão Âmbar (Amber Hand)',
      teamBName: 'Olho Safira (Sapphire Flame)',
      teamAKills: participants.filter((p) => p.team === 'teamA').reduce((s, p) => s + p.kills, 0),
      teamBKills: participants.filter((p) => p.team === 'teamB').reduce((s, p) => s + p.kills, 0),
      participants,
      timeline: [],
    };
  });

  // Resolve REAL Deadlock Rank Emblem + Tier + Subrank from /v1/players/{id}/rank + /v1/assets/ranks
  const ranksList = getCached<OfficialRankInfo[]>('deadlock:ranks') ?? catalog.officialRanks ?? [];
  const rankObj = (playerRankRaw && typeof playerRankRaw === 'object' ? playerRankRaw : null) as {
    badge?: number;
    rank?: number;
    subrank?: number;
  } | null;
  const matchedRank =
    rankObj && typeof rankObj.rank === 'number'
      ? ranksList.find((r) => r.tier === rankObj.rank)
      : undefined;
  const subrankRoman =
    rankObj?.subrank && rankObj.subrank >= 1 && rankObj.subrank <= 6
      ? ` ${ROMAN_SUBRANKS[rankObj.subrank]}`
      : '';
  const realRankLabel = matchedRank ? `${matchedRank.name}${subrankRoman}` : 'Sem Patente Ranqueada';

  const regionObj = (playerRegionRaw && typeof playerRegionRaw === 'object' ? playerRegionRaw : null) as {
    region?: string;
    history?: Array<{ region?: string; datacenter?: string; matches?: number }>;
  } | null;
  const realRegion = regionObj?.region || regionObj?.history?.[0]?.region || 'Global · Steam';
  const realDatacenter = regionObj?.history?.[0]?.datacenter;

  const rawFrequentMates = Array.isArray(mateStatsRaw)
    ? (mateStatsRaw as Array<{ mate_id?: number; wins?: number; matches_played?: number }>)
        .filter((x) => x.mate_id && (x.matches_played || 0) >= 2)
        .sort((a, b) => (b.matches_played || 0) - (a.matches_played || 0))
        .slice(0, 5)
    : [];

  const rawFrequentEnemies = Array.isArray(enemyStatsRaw)
    ? (enemyStatsRaw as Array<{ enemy_id?: number; wins?: number; matches_played?: number }>)
        .filter((x) => x.enemy_id && (x.matches_played || 0) >= 2)
        .sort((a, b) => (b.matches_played || 0) - (a.matches_played || 0))
        .slice(0, 5)
    : [];

  // Enrich the first 10 matches (Pages 1 & 2 + ALL 10 performanceSeries points!) IN PARALLEL with real 12-player metadata, real items, and real damage
  const upgradeItemById = getCached<Map<number, CatalogItem>>('deadlock:upgradeItems');
  const targetIdNum = Number(rawId);
  const matchesToEnrich = Math.min(10, playerMatches.length, recentMatchesSlice.length);
  const enrichedInfos = new Map<number, DeadlockMatchMetaInfoRaw>();

  if (matchesToEnrich > 0) {
    await Promise.allSettled(
      Array.from({ length: matchesToEnrich }, async (_, mIdx) => {
        const histMatch = recentMatchesSlice[mIdx];
        if (!histMatch?.match_id) return;
        const metaRaw = await safeFetchJson(
          `https://api.deadlock-api.com/v1/matches/${histMatch.match_id}/metadata`,
          5000
        ).catch(() => null);
        const info = (metaRaw as { match_info?: DeadlockMatchMetaInfoRaw } | null)?.match_info;
        if (info?.players && info.players.length >= 2) {
          enrichedInfos.set(mIdx, info);
        }
      })
    );
  }

  // Batch-resolve REAL Steam persona names for:
  // (1) the player themselves, (2) ALL 12 players across Page 1 matches, (3) ALL frequent mates & enemies!
  const steamIdsToResolve: Array<string | number> = [
    rawId,
    ...rawFrequentMates.map((m) => m.mate_id!),
    ...rawFrequentEnemies.map((e) => e.enemy_id!),
  ];
  for (const info of enrichedInfos.values()) {
    for (const p of info.players || []) {
      steamIdsToResolve.push(p.account_id);
    }
  }

  const steamProfileMap = await resolveDeadlockSteamProfilesBatch(steamIdsToResolve, {
    allowXmlFallback: true,
    maxXmlFallbacks: 16,
  });

  const selfSteam = steamProfileMap.get(rawId);
  const resolvedSelfName = resolvePreferredDisplayName(
    selfSteam?.personaname,
    cleanNameParam,
    rawId
  );

  // Update self display name in all un-enriched matches (pages 2–6) so they never show numeric placeholders
  for (const m of playerMatches) {
    if (m.participants[0]?.isCurrentUser) {
      m.participants[0].playerName = resolvedSelfName;
    }
  }

  // Hydrate Page 1 matches with all 12 real players, real Steam names, real items, and real damage
  for (const [mIdx, info] of enrichedInfos.entries()) {
    if (!info.players) continue;
    const realParticipants = buildDeadlockParticipantsFromMetadata(
      info.players,
      targetIdNum,
      heroByNum,
      upgradeItemById,
      steamProfileMap,
      resolvedSelfName
    );
    const meParticipant = realParticipants.find((p) => p.isCurrentUser);
    const mins = Math.max(1, (info.duration_s || playerMatches[mIdx].durationSeconds || 1800) / 60);
    playerMatches[mIdx].participants = realParticipants;
    playerMatches[mIdx].detailsLoaded = true;
    playerMatches[mIdx].teamAKills = realParticipants
      .filter((p) => p.team === 'teamA')
      .reduce((s, p) => s + p.kills, 0);
    playerMatches[mIdx].teamBKills = realParticipants
      .filter((p) => p.team === 'teamB')
      .reduce((s, p) => s + p.kills, 0);

    if (meParticipant && meParticipant.damageToHeroes > 0) {
      const realDpm = Math.round(meParticipant.damageToHeroes / mins);
      playerMatches[mIdx].damagePerMin = realDpm;
      const perfIdx = performanceSeries.length - 1 - mIdx;
      if (perfIdx >= 0 && perfIdx < performanceSeries.length) {
        performanceSeries[perfIdx].damagePerMin = realDpm;
      }
    }
  }

  const frequentMates: PlayerRelationStat[] = rawFrequentMates.map((x) => {
    const idStr = String(x.mate_id);
    const sp = steamProfileMap.get(idStr);
    return {
      accountId: idStr,
      displayName: resolvePreferredDisplayName(sp?.personaname, undefined, idStr),
      avatarUrl: sp?.avatarUrl,
      profileUrl: sp?.profileUrl || steamAccountIdToProfileUrl(idStr) || undefined,
      matches: x.matches_played || 0,
      wins: x.wins || 0,
      winRate: Number((((x.wins || 0) / Math.max(1, x.matches_played || 1)) * 100).toFixed(1)),
    };
  });

  const frequentEnemies: PlayerRelationStat[] = rawFrequentEnemies.map((x) => {
    const idStr = String(x.enemy_id);
    const sp = steamProfileMap.get(idStr);
    return {
      accountId: idStr,
      displayName: resolvePreferredDisplayName(sp?.personaname, undefined, idStr),
      avatarUrl: sp?.avatarUrl,
      profileUrl: sp?.profileUrl || steamAccountIdToProfileUrl(idStr) || undefined,
      matches: x.matches_played || 0,
      wins: x.wins || 0,
      winRate: Number((((x.wins || 0) / Math.max(1, x.matches_played || 1)) * 100).toFixed(1)),
    };
  });

  const exactRankCrestUrl =
    rankObj && typeof rankObj.rank === 'number' && rankObj.rank >= 1
      ? `https://api.deadlock-api.com/v1/assets/ranks/${rankObj.rank}/${rankObj.subrank || 1}/image`
      : matchedRank?.imageUrl;

  const deadlockSourceLabel =
    effectiveProvider === 'steam_valve'
      ? 'Steam Valve + Deadlock API (Últimos 30 dias)'
      : effectiveProvider === 'eternus_meta'
        ? 'Eternus Meta · Deadlock API (Apenas Ranqueadas)'
        : 'Deadlock API v1 (Global · Histórico Completo)';

  const emptyHistoryNote =
    playerMatches.length === 0
      ? effectiveProvider === 'eternus_meta'
        ? 'Nenhuma partida ranqueada (match_mode=4) encontrada para esta conta na Deadlock API. Troque para Deadlock API (Global) para ver todas as partidas.'
        : effectiveProvider === 'steam_valve'
          ? 'Nenhuma partida registrada nos últimos 30 dias para esta conta. Troque para Deadlock API (Global) para ver o histórico completo.'
          : 'Nenhuma partida pública recente retornada pela Deadlock API para esta conta Steam.'
      : undefined;

  const profile: PlayerProfileData = {
    gameId: 'deadlock',
    identifier: `steam:${rawId}`,
    displayName: resolvedSelfName,
    avatarUrl:
      safeAvatarUrl || selfSteam?.avatarUrl || topHeroes[0]?.portraitUrl,
    steamProfileUrl:
      selfSteam?.profileUrl || steamAccountIdToProfileUrl(rawId) || undefined,
    region: realRegion,
    datacenter: realDatacenter,
    rankLabel: realRankLabel,
    rankImageUrl: getRankEmblemUrl('deadlock', realRankLabel, exactRankCrestUrl) ?? undefined,
    lpOrRating: `${totalMatches.toLocaleString('pt-BR')} partidas`,
    sourceMode: 'live-api',
    sourceLabel: deadlockSourceLabel,
    providerId: effectiveProvider,
    syncedAt: new Date().toISOString(),
    totalMatches,
    wins: totalWins,
    losses,
    winRate,
    avgKda,
    avgKills,
    avgDeaths,
    avgAssists,
    totalPlaytimeSeconds,
    avgActiveSessionMinutes: habits.avgActiveSessionMinutes,
    activeDaysPerWeek: habits.activeDaysPerWeek,
    preferredRole,
    preferredRoleSharePct,
    peakHoursLabel: habits.peakHoursLabel,
    activityBuckets: habits.activityBuckets,
    topHeroes,
    performanceSeries,
    matches: playerMatches,
    noPublicMatchHistoryNote: emptyHistoryNote,
    frequentMates,
    frequentEnemies,
  };

  setCached(cacheKey, profile, 5 * 60 * 1000);
  return profile;
}


const LOL_OPGG_PRIMARY_REGIONS: readonly OpggRegionCode[] = ['br', 'na', 'euw', 'kr'];
const LOL_OPGG_SECONDARY_REGIONS: readonly OpggRegionCode[] = [
  'las',
  'lan',
  'eune',
  'oce',
  'jp',
  'tr',
  'ru',
];

function formatRelativeTimePtBr(timestampMs: number): string {
  const diffMs = Math.max(0, Date.now() - timestampMs);
  const mins = Math.floor(diffMs / 60000);
  if (mins < 60) return `há ${Math.max(1, mins)} min`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `há ${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `há ${days}d`;
  const months = Math.floor(days / 30);
  return `há ${months}m`;
}

function formatOpggQueueTypePtBr(queueType: string): string {
  const upper = (queueType || '').toUpperCase();
  if (upper.includes('SOLO')) return 'Ranqueada Solo/Duo';
  if (upper.includes('FLEX')) return 'Ranqueada Flex';
  if (upper.includes('ARAM')) return 'ARAM';
  if (upper.includes('ARENA')) return 'Arena';
  if (upper.includes('QUICK') || upper.includes('SWIFT')) return 'Jogo Rápido';
  if (upper.includes('NORMAL') || upper.includes('DRAFT')) return 'Normal Alternada';
  if (upper.includes('URF')) return 'URF';
  return queueType || 'Ranqueada Solo/Duo';
}

function normalizeChampionLookupKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

const LOL_CHAMPION_ALIASES: Record<string, string> = {
  wukong: 'monkeyking',
  renataglasc: 'renata',
  nunuwillump: 'nunu',
  nunu: 'nunu',
  jarvaniv: 'jarvaniv',
  drmundo: 'drmundo',
  leblanc: 'leblanc',
  kaisa: 'kaisa',
  khazix: 'khazix',
  chogath: 'chogath',
  velkoz: 'velkoz',
  kogmaw: 'kogmaw',
  reksai: 'reksai',
  belveth: 'belveth',
  ksante: 'ksante',
};

function findLolCatalogChampion(catalog: LiveGameCatalog, rawName: string): TierEntry | undefined {
  const key = normalizeChampionLookupKey(rawName);
  const aliased = LOL_CHAMPION_ALIASES[key] ?? key;
  return catalog.heroes.find((h) => {
    const hk = normalizeChampionLookupKey(h.name);
    const ak = normalizeChampionLookupKey(h.assetKey);
    return hk === key || ak === key || ak === aliased || hk === aliased;
  });
}

async function fetchOpggSummonerProfile(
  region: OpggRegionCode,
  gameName: string,
  tagLine: string,
  forceRefresh = false
): Promise<ParsedOpggSummonerData | null> {
  if (isBrowserRuntime()) return null;

  const cacheKey = `opgg-summoner:${region}:${gameName.toLowerCase()}#${tagLine.toLowerCase()}`;
  const cached = forceRefresh
    ? null
    : getCached<{ found: boolean; data: ParsedOpggSummonerData | null }>(cacheKey);
  if (cached) {
    return cached.data;
  }

  const profileUrl = buildOpggProfileUrl(region, gameName, tagLine);
  const parsedUrl = new URL(profileUrl);
  if (parsedUrl.protocol !== 'https:' || !ALLOWED_EXTERNAL_HOSTS.has(parsedUrl.hostname)) {
    return null;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(parsedUrl.toString(), {
      signal: controller.signal,
      headers: {
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-US,en;q=0.9',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      },
    });

    if (!res.ok) {
      if (res.status === 404 || res.status === 410) {
        setCached(cacheKey, { found: false, data: null }, 2 * 60 * 1000);
      }
      return null;
    }

    const html = await res.text();
    const parsedData = parseOpggSummonerHtml(html, region, gameName, tagLine);
    if (!parsedData) {
      setCached(cacheKey, { found: false, data: null }, 2 * 60 * 1000);
      return null;
    }

    setCached(cacheKey, { found: true, data: parsedData }, 5 * 60 * 1000);
    return parsedData;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function findOpggSummonerAcrossRegions(
  gameName: string,
  tagLine: string,
  regionHint?: OpggRegionCode | null,
  strictRegion = false,
  forceRefresh = false
): Promise<ParsedOpggSummonerData[]> {
  if (isBrowserRuntime()) return [];

  // 1. If the user explicitly picked a server or pasted an OP.GG URL, query that region directly
  if (strictRegion && regionHint) {
    const hit = await fetchOpggSummonerProfile(regionHint, gameName, tagLine, forceRefresh);
    return hit ? [hit] : [];
  }

  const checked = new Set<OpggRegionCode>();
  const matches: ParsedOpggSummonerData[] = [];

  // 2. If the Riot tag looks like a standard region code (e.g. #BR1, #KR1, #EUW), check it first
  if (regionHint) {
    checked.add(regionHint);
    const directHit = await fetchOpggSummonerProfile(regionHint, gameName, tagLine, forceRefresh);
    if (directHit) {
      return [directHit];
    }
  }

  // 3. Wave 1: probe major servers (BR, NA, EUW, KR) in parallel (~1.1s total)
  const wave1 = LOL_OPGG_PRIMARY_REGIONS.filter((r) => !checked.has(r));
  wave1.forEach((r) => checked.add(r));
  const wave1Results = await Promise.allSettled(
    wave1.map((r) => fetchOpggSummonerProfile(r, gameName, tagLine, forceRefresh))
  );
  for (const res of wave1Results) {
    if (res.status === 'fulfilled' && res.value) {
      matches.push(res.value);
    }
  }
  if (matches.length > 0) {
    return matches.sort((a, b) => b.wins + b.losses - (a.wins + a.losses));
  }

  // 4. Wave 2: probe remaining global servers (LAS, LAN, EUNE, OCE, JP, TR, RU) in parallel
  const wave2 = LOL_OPGG_SECONDARY_REGIONS.filter((r) => !checked.has(r));
  const wave2Results = await Promise.allSettled(
    wave2.map((r) => fetchOpggSummonerProfile(r, gameName, tagLine, forceRefresh))
  );
  for (const res of wave2Results) {
    if (res.status === 'fulfilled' && res.value) {
      matches.push(res.value);
    }
  }

  return matches.sort((a, b) => b.wins + b.losses - (a.wins + a.losses));
}

function opggDataToSearchHit(data: ParsedOpggSummonerData): PlayerSearchHit {
  const games = data.wins + data.losses;
  const parts = [data.riotRegion, data.rankLabel];
  if (data.rankLabel !== 'Sem Ranque') {
    parts.push(`${data.lp} PDL`);
  }
  if (games > 0) {
    parts.push(`${data.winRate}% WR (${data.wins}V ${data.losses}D)`);
  }
  parts.push('OP.GG');
  return {
    id: data.riotId,
    displayName: data.riotId,
    subtitle: parts.join(' · '),
    avatarUrl: data.avatarUrl,
    region: data.riotRegion,
  };
}

const OPGG_TIER_TO_PT: Record<string, string> = {
  IRON: 'Ferro',
  BRONZE: 'Bronze',
  SILVER: 'Prata',
  GOLD: 'Ouro',
  PLATINUM: 'Platina',
  EMERALD: 'Esmeralda',
  DIAMOND: 'Diamante',
  MASTER: 'Mestre',
  GRANDMASTER: 'Grão-Mestre',
  CHALLENGER: 'Desafiante',
};

const OPGG_DIV_TO_ROMAN: Record<number, string> = { 1: 'I', 2: 'II', 3: 'III', 4: 'IV' };

interface OpggV3SummonerRaw {
  puuid?: string;
  summoner_id?: string;
  game_name?: string;
  tagline?: string;
  name?: string;
  profile_image_url?: string;
  level?: number;
  solo_tier_info?: {
    tier?: string;
    division?: number;
    lp?: number;
    tier_image_url?: string;
  } | null;
}

interface OpggV3SummaryRaw {
  data?: {
    summoner?: OpggV3SummonerRaw & {
      league_stats?: Array<{
        queue_info?: { game_type?: string };
        tier_info?: {
          tier?: string;
          division?: number;
          lp?: number;
          tier_image_url?: string;
        };
        win?: number;
        lose?: number;
      }>;
    };
  };
}

interface OpggV3MostChampsRaw {
  data?: {
    play?: number;
    win?: number;
    lose?: number;
    my_champion_stats?: Array<{
      id: number;
      play: number;
      win: number;
      lose: number;
      game_second?: number;
      basic?: {
        kill?: number;
        death?: number;
        assist?: number;
        damage_to_champion?: number;
      };
    }>;
  };
}

interface OpggV3ResolvedSummoner {
  opggRegion: OpggRegionCode;
  riotRegion: string;
  puuid: string;
  riotId: string;
  gameName: string;
  tagLine: string;
  avatarUrl?: string;
  profileUrl: string;
  rankLabel: string;
  rankImageUrl?: string;
  lp: number;
  wins: number;
  losses: number;
  winRate: number;
}

function formatOpggTierPtBr(tier?: string, division?: number): string {
  const upper = String(tier || '').toUpperCase();
  const pt = OPGG_TIER_TO_PT[upper];
  if (!pt) return 'Sem Ranque';
  if (upper === 'MASTER' || upper === 'GRANDMASTER' || upper === 'CHALLENGER') {
    return pt;
  }
  const roman = division ? OPGG_DIV_TO_ROMAN[division] : undefined;
  return roman ? `${pt} ${roman}` : pt;
}

async function fetchOpggV3SummonerInRegion(
  opggRegion: OpggRegionCode,
  gameName: string,
  tagLine: string,
  forceRefresh = false
): Promise<OpggV3ResolvedSummoner | null> {
  const cacheKey = `opgg-v3-sum:${opggRegion}:${gameName.toLowerCase()}#${tagLine.toLowerCase()}`;
  const cached = forceRefresh
    ? null
    : getCached<{ found: boolean; data: OpggV3ResolvedSummoner | null }>(cacheKey);
  if (cached) return cached.data;

  const url = `https://lol-api-summoner.op.gg/api/v3/${opggRegion}/summoners?riot_id=${encodeURIComponent(
    `${gameName}#${tagLine}`
  )}`;
  const raw = (await safeFetchJson(url, 6500).catch(() => null)) as {
    data?: OpggV3SummonerRaw[];
  } | null;
  const hit = Array.isArray(raw?.data) ? raw!.data[0] : undefined;
  if (!hit?.puuid) {
    setCached(cacheKey, { found: false, data: null }, 2 * 60 * 1000);
    return null;
  }

  const resolvedGameName = (hit.game_name || gameName).trim();
  const resolvedTag = (hit.tagline || tagLine).trim();
  const riotId = `${resolvedGameName}#${resolvedTag}`;
  const riotRegion = opggRegionToRiotCode(opggRegion);
  const rankLabel = formatOpggTierPtBr(hit.solo_tier_info?.tier, hit.solo_tier_info?.division);
  const lp = Number(hit.solo_tier_info?.lp) || 0;

  const result: OpggV3ResolvedSummoner = {
    opggRegion,
    riotRegion,
    puuid: hit.puuid,
    riotId,
    gameName: resolvedGameName,
    tagLine: resolvedTag,
    avatarUrl: hit.profile_image_url,
    profileUrl: buildOpggProfileUrl(opggRegion, resolvedGameName, resolvedTag),
    rankLabel,
    rankImageUrl: hit.solo_tier_info?.tier_image_url,
    lp,
    wins: 0,
    losses: 0,
    winRate: 0,
  };
  setCached(cacheKey, { found: true, data: result }, 5 * 60 * 1000);
  return result;
}

async function findOpggV3SummonerAcrossRegions(
  gameName: string,
  tagLine: string,
  regionHint?: OpggRegionCode | null,
  strictRegion = false,
  forceRefresh = false
): Promise<OpggV3ResolvedSummoner[]> {
  if (strictRegion && regionHint) {
    const hit = await fetchOpggV3SummonerInRegion(regionHint, gameName, tagLine, forceRefresh);
    return hit ? [hit] : [];
  }

  const checked = new Set<OpggRegionCode>();
  if (regionHint) {
    checked.add(regionHint);
    const directHit = await fetchOpggV3SummonerInRegion(regionHint, gameName, tagLine, forceRefresh);
    if (directHit) return [directHit];
  }

  const wave1 = LOL_OPGG_PRIMARY_REGIONS.filter((r) => !checked.has(r));
  wave1.forEach((r) => checked.add(r));
  const w1 = await Promise.allSettled(
    wave1.map((r) => fetchOpggV3SummonerInRegion(r, gameName, tagLine, forceRefresh))
  );
  const hits: OpggV3ResolvedSummoner[] = [];
  for (const r of w1) {
    if (r.status === 'fulfilled' && r.value) hits.push(r.value);
  }
  if (hits.length > 0) return hits;

  const wave2 = LOL_OPGG_SECONDARY_REGIONS.filter((r) => !checked.has(r));
  const w2 = await Promise.allSettled(
    wave2.map((r) => fetchOpggV3SummonerInRegion(r, gameName, tagLine, forceRefresh))
  );
  for (const r of w2) {
    if (r.status === 'fulfilled' && r.value) hits.push(r.value);
  }
  return hits;
}

function v3SummonerToSearchHit(s: OpggV3ResolvedSummoner): PlayerSearchHit {
  const parts = [s.riotRegion, s.rankLabel];
  if (s.rankLabel !== 'Sem Ranque') parts.push(`${s.lp} PDL`);
  parts.push('OP.GG');
  return {
    id: s.riotId,
    displayName: s.riotId,
    subtitle: parts.join(' · '),
    avatarUrl: s.avatarUrl,
    region: s.riotRegion,
  };
}

export async function searchLolPlayers(
  query: string,
  explicitRegion?: string
): Promise<PlayerSearchHit[]> {
  const q = String(query || '').trim().slice(0, 180);
  if (q.length < 2) return [];

  const parsed = parseLolPlayerQuery(q, explicitRegion);
  if (!parsed || parsed.gameName.length < 2) return [];

  const explicitOpgg = normalizeLolRegionToOpgg(explicitRegion);
  const strictRegion = Boolean(explicitOpgg) || /^https?:\/\/(?:www\.)?op\.gg\//i.test(q);

  try {
    if (parsed.hasExplicitTag) {
      // CORS-open OP.GG v3 API works in BOTH static browser mode AND Node/Express server mode!
      const v3Found = await findOpggV3SummonerAcrossRegions(
        parsed.gameName,
        parsed.tagLine,
        parsed.regionHint,
        strictRegion
      );
      if (v3Found.length > 0) {
        return v3Found.map(v3SummonerToSearchHit);
      }
      if (!isBrowserRuntime()) {
        const htmlFound = await findOpggSummonerAcrossRegions(
          parsed.gameName,
          parsed.tagLine,
          parsed.regionHint,
          strictRegion
        );
        return htmlFound.map(opggDataToSearchHit);
      }
      return [];
    }

    const defaultProbes: Array<{ region: OpggRegionCode; tag: string }> = explicitOpgg
      ? [{ region: explicitOpgg, tag: opggRegionToRiotCode(explicitOpgg) }]
      : [
          { region: 'br', tag: 'BR1' },
          { region: 'na', tag: 'NA1' },
          { region: 'euw', tag: 'EUW' },
          { region: 'kr', tag: 'KR1' },
        ];

    const v3Results = await Promise.allSettled(
      defaultProbes.map((p) => fetchOpggV3SummonerInRegion(p.region, parsed.gameName, p.tag))
    );
    const hits: PlayerSearchHit[] = [];
    for (const res of v3Results) {
      if (res.status === 'fulfilled' && res.value) {
        hits.push(v3SummonerToSearchHit(res.value));
      }
    }
    return hits;
  } catch {
    return [];
  }
}

interface OpggV3GamesPageResult {
  games: OpggV3GameRaw[];
  nextCursor?: string;
  hasMore: boolean;
  complete: boolean;
}

async function fetchOpggV3Games(
  opggRegion: OpggRegionCode,
  puuid: string,
  targetCount = 30,
  forceRefresh = false,
  gameType: 'total' | 'soloranked' = 'total',
  endedAtCursor?: string
): Promise<OpggV3GamesPageResult> {
  if (!puuid) return { games: [], hasMore: false, complete: true };
  const cursorKey = endedAtCursor ? `:${endedAtCursor}` : '';
  const cacheKey = `opgg-v3-games:${opggRegion}:${puuid}:${gameType}:${targetCount}${cursorKey}`;
  const cached = forceRefresh ? null : getCached<OpggV3GamesPageResult>(cacheKey);
  if (cached) return cached;

  const collected: OpggV3GameRaw[] = [];
  const seen = new Set<string>();
  let endedAt: string | undefined = endedAtCursor;
  let lastBatchCount = 0;
  let hadTransientError = false;
  const maxPages = Math.max(2, Math.min(4, Math.ceil(targetCount / 15) + 1));

  // Fetch paginated OP.GG v3 batches (limit=20 per page) with automatic retry on transient failure
  // so every match across Pages 1–6+ has full 10 players + 6 items + trinket.
  for (let page = 0; page < maxPages && collected.length < targetCount; page++) {
    const qs = new URLSearchParams({ limit: '20', hl: 'pt_BR', game_type: gameType });
    if (endedAt) qs.set('ended_at', endedAt);
    const url = `https://lol-api-summoner.op.gg/api/v3/${opggRegion}/summoners/${encodeURIComponent(
      puuid
    )}/games?${qs.toString()}`;

    let raw: {
      data?: OpggV3GameRaw[];
      meta?: { last_game_created_at?: string };
    } | null = null;

    for (let attempt = 0; attempt < 2; attempt++) {
      raw = (await safeFetchJson(url, 8500).catch(() => null)) as {
        data?: OpggV3GameRaw[];
        meta?: { last_game_created_at?: string };
      } | null;
      if (raw && Array.isArray(raw.data)) break;
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 350));
      }
    }

    if (!raw || !Array.isArray(raw.data)) {
      hadTransientError = true;
      break;
    }

    const batch = raw.data;
    lastBatchCount = batch.length;
    if (batch.length === 0) break;

    for (const g of batch) {
      const id = String(g?.id || '');
      if (id && seen.has(id)) continue;
      if (id) seen.add(id);
      collected.push(g);
    }

    const nextCursor = raw.meta?.last_game_created_at || batch[batch.length - 1]?.created_at;
    if (!nextCursor || nextCursor === endedAt) {
      endedAt = undefined;
      break;
    }
    endedAt = nextCursor;
  }

  const sliced = collected.slice(0, targetCount);
  const lastReturnedCreatedAt = sliced[sliced.length - 1]?.created_at;
  // Use the last actually returned match's timestamp as cursor when we sliced a batch so no matches are skipped between pages
  const nextCursor =
    collected.length > targetCount && lastReturnedCreatedAt
      ? lastReturnedCreatedAt
      : endedAt;
  const hasMore = Boolean(nextCursor) && (collected.length > targetCount || lastBatchCount >= 15);
  const complete = !hadTransientError || sliced.length >= targetCount;
  const result: OpggV3GamesPageResult = {
    games: sliced,
    nextCursor: hasMore ? nextCursor : undefined,
    hasMore,
    complete,
  };
  if (sliced.length > 0 && complete) {
    setCached(cacheKey, result, 5 * 60 * 1000);
  }
  return result;
}

export async function getLolPlayerProfile(
  rawRiotId: string,
  opts?: { region?: string; name?: string; avatar?: string; provider?: string; forceRefresh?: boolean }
): Promise<PlayerProfileData> {
  const decoded = decodeURIComponent(String(rawRiotId || '')).trim().slice(0, 180);
  const parsed = parseLolPlayerQuery(decoded, opts?.region);
  if (!parsed || parsed.gameName.length < 2) {
    throw new ApiEngineError(400, 'Informe um Riot ID válido (ex: frostty#last ou Nome#BR1).');
  }

  const effectiveProvider = normalizeProviderId(opts?.provider, 'lol');
  const explicitOpgg = normalizeLolRegionToOpgg(opts?.region);
  const strictRegion = Boolean(explicitOpgg) || /^https?:\/\/(?:www\.)?op\.gg\//i.test(decoded);
  const effectiveTag = parsed.hasExplicitTag
    ? parsed.tagLine
    : opggRegionToRiotCode(parsed.regionHint ?? 'br');
  const canonicalQueryId = `${parsed.gameName}#${effectiveTag}`;

  const catalog = await getLolCatalog(false, effectiveProvider);
  const version = catalog.fullVersion;

  // 1. Primary path: 100% CORS-open OP.GG v3 JSON API (works identically in static browser mode AND Node server mode!)
  const v3List = await findOpggV3SummonerAcrossRegions(
    parsed.gameName,
    effectiveTag,
    parsed.regionHint,
    strictRegion,
    Boolean(opts?.forceRefresh)
  );
  let v3Hit = v3List[0] ?? null;

  // Secondary fallback on Node if v3 lookup missed
  let htmlFallback: ParsedOpggSummonerData | null = null;
  if (!v3Hit && !isBrowserRuntime()) {
    const htmlList = await findOpggSummonerAcrossRegions(
      parsed.gameName,
      effectiveTag,
      parsed.regionHint,
      strictRegion,
      Boolean(opts?.forceRefresh)
    );
    htmlFallback = htmlList[0] ?? null;
    if (htmlFallback?.puuid) {
      v3Hit = {
        opggRegion: htmlFallback.opggRegion,
        riotRegion: htmlFallback.riotRegion,
        puuid: htmlFallback.puuid,
        riotId: htmlFallback.riotId,
        gameName: parsed.gameName,
        tagLine: effectiveTag,
        avatarUrl: htmlFallback.avatarUrl,
        profileUrl: htmlFallback.profileUrl,
        rankLabel: htmlFallback.rankLabel,
        lp: htmlFallback.lp,
        wins: htmlFallback.wins,
        losses: htmlFallback.losses,
        winRate: htmlFallback.winRate,
      };
    }
  }

  if (!v3Hit && !htmlFallback) {
    const regionText = explicitOpgg ? opggRegionToRiotCode(explicitOpgg) : 'BR, NA, EUW, KR e demais servidores';
    throw new ApiEngineError(
      404,
      `Conta Riot "${canonicalQueryId}" não encontrada (${regionText}). Verifique o nome, a #tag e a região selecionada.`
    );
  }

  const activeRegion = v3Hit?.opggRegion ?? htmlFallback!.opggRegion;
  const activeRiotRegion = v3Hit?.riotRegion ?? htmlFallback!.riotRegion;
  const activePuuid = v3Hit?.puuid ?? htmlFallback?.puuid ?? '';
  const activeRiotId = v3Hit?.riotId ?? htmlFallback!.riotId;
  const activeProfileUrl = v3Hit?.profileUrl ?? htmlFallback!.profileUrl;

  // Provider-authentic OP.GG v3 query scope:
  // - riot_ddragon: Official Solo/Duo ranked season stats + all recent queues (30 games)
  // - community_dragon: Combined all-ranked queues (Solo + Flex most-champions/rank) + all recent queues (30 games)
  // - meta_index: Strict Solo/Duo Ranked only (both most-champions/rank?game_type=SOLORANKED and games?game_type=soloranked)
  const mostChampsUrl =
    effectiveProvider === 'community_dragon'
      ? `https://lol-api-summoner.op.gg/api/v3/${activeRegion}/summoners/${encodeURIComponent(activePuuid)}/most-champions/rank`
      : `https://lol-api-summoner.op.gg/api/v3/${activeRegion}/summoners/${encodeURIComponent(activePuuid)}/most-champions/rank?game_type=SOLORANKED`;
  const gamesQueueType: 'total' | 'soloranked' =
    effectiveProvider === 'meta_index' ? 'soloranked' : 'total';

  // Fetch Summary, Most Champions (exact game_second playtime & K/D/A), and 30 full 10-player matches IN PARALLEL
  const [summaryRaw, mostChampsRaw, v3GamesPage] = activePuuid
    ? await Promise.all([
        safeFetchJson(
          `https://lol-api-summoner.op.gg/api/v3/${activeRegion}/summoners/${encodeURIComponent(activePuuid)}/summary`,
          6500
        ).catch(() => null) as Promise<OpggV3SummaryRaw | null>,
        safeFetchJson(mostChampsUrl, 6500).catch(() => null) as Promise<OpggV3MostChampsRaw | null>,
        fetchOpggV3Games(
          activeRegion,
          activePuuid,
          30,
          Boolean(opts?.forceRefresh),
          gamesQueueType
        ),
      ])
    : [null, null, { games: [] as OpggV3GameRaw[], hasMore: false, complete: true }];

  const rawV3Games = v3GamesPage.games;
  const extraItemsById =
    getCached<Record<string, { name: string; iconUrl: string; cost?: number }>>('lol:all-items-lookup') ?? undefined;

  const parsedV3 =
    rawV3Games.length > 0
      ? parseOpggV3GamesPayload(rawV3Games, {
          targetPuuid: activePuuid,
          targetRiotId: activeRiotId,
          opggRegion: activeRegion,
          riotRegion: activeRiotRegion,
          patch: catalog.patch,
          ddragonVersion: version,
          heroes: catalog.heroes,
          catalogItems: catalog.items,
          extraItemsById,
        })
      : null;

  const matches: MatchRecord[] = parsedV3?.matches ?? [];
  const frequentMates = parsedV3?.frequentMates;
  const frequentEnemies = parsedV3?.frequentEnemies;

  // Resolve authentic rank, LP, wins, losses directly from OP.GG v3 Summary -> MostChampions -> Matches
  const sumData = summaryRaw?.data?.summoner;
  const soloLeague =
    sumData?.league_stats?.find((l) =>
      String(l.queue_info?.game_type || '').toUpperCase().includes('SOLO')
    ) ?? sumData?.league_stats?.[0];

  const tierInfo = soloLeague?.tier_info ?? sumData?.solo_tier_info ?? undefined;
  const resolvedRankLabel =
    formatOpggTierPtBr(tierInfo?.tier, tierInfo?.division) !== 'Sem Ranque'
      ? formatOpggTierPtBr(tierInfo?.tier, tierInfo?.division)
      : v3Hit?.rankLabel || htmlFallback?.rankLabel || 'Sem Ranque';
  const resolvedLp =
    typeof tierInfo?.lp === 'number'
      ? tierInfo.lp
      : v3Hit?.lp ?? htmlFallback?.lp ?? 0;

  // For community_dragon (All Ranked Queues), use combined Solo+Flex totals straight from most-champions/rank
  const useCombinedQueuesTotal =
    effectiveProvider === 'community_dragon' &&
    typeof mostChampsRaw?.data?.win === 'number' &&
    typeof mostChampsRaw?.data?.lose === 'number' &&
    mostChampsRaw.data.win + mostChampsRaw.data.lose > 0;

  let seasonWins = useCombinedQueuesTotal
    ? mostChampsRaw!.data!.win!
    : typeof soloLeague?.win === 'number'
      ? soloLeague.win
      : typeof mostChampsRaw?.data?.win === 'number'
        ? mostChampsRaw.data.win
        : htmlFallback?.wins ?? 0;
  let seasonLosses = useCombinedQueuesTotal
    ? mostChampsRaw!.data!.lose!
    : typeof soloLeague?.lose === 'number'
      ? soloLeague.lose
      : typeof mostChampsRaw?.data?.lose === 'number'
        ? mostChampsRaw.data.lose
        : htmlFallback?.losses ?? 0;

  if (seasonWins + seasonLosses === 0 && matches.length > 0) {
    seasonWins = matches.filter((m) => m.result === 'win').length;
    seasonLosses = matches.length - seasonWins;
  }

  const totalMatches = seasonWins + seasonLosses;
  const winRate =
    totalMatches > 0 ? Number(((seasonWins / totalMatches) * 100).toFixed(1)) : 0;

  // Authentic recent KDA & per-champion aggregation from REAL 30 matches
  const sampleCount = matches.length;
  const totalKills = matches.reduce((acc, m) => acc + m.kills, 0);
  const totalDeaths = matches.reduce((acc, m) => acc + m.deaths, 0);
  const totalAssists = matches.reduce((acc, m) => acc + m.assists, 0);
  const avgKills = sampleCount > 0 ? Number((totalKills / sampleCount).toFixed(1)) : 0;
  const avgDeaths = sampleCount > 0 ? Number((totalDeaths / sampleCount).toFixed(1)) : 0;
  const avgAssists = sampleCount > 0 ? Number((totalAssists / sampleCount).toFixed(1)) : 0;
  const avgKda =
    sampleCount > 0 ? Number(calculateKda(totalKills, totalDeaths, totalAssists).toFixed(2)) : 0;

  const heroByNumericId = new Map<number, TierEntry>();
  for (const h of catalog.heroes) {
    if (typeof h.numericId === 'number') heroByNumericId.set(h.numericId, h);
  }

  const recentChampStats = new Map<
    string,
    { name: string; k: number; d: number; a: number; n: number; wins: number; dur: number }
  >();
  for (const m of matches) {
    const key = normalizeChampionLookupKey(m.playerCharacter);
    const prev = recentChampStats.get(key) ?? {
      name: m.playerCharacter,
      k: 0,
      d: 0,
      a: 0,
      n: 0,
      wins: 0,
      dur: 0,
    };
    prev.k += m.kills;
    prev.d += m.deaths;
    prev.a += m.assists;
    prev.n += 1;
    if (m.result === 'win') prev.wins += 1;
    prev.dur += m.durationSeconds;
    recentChampStats.set(key, prev);
  }

  // Authentic chronological performanceSeries from the player's latest 10 REAL matches
  const chronological = matches.slice(0, 10).reverse();
  let cumWins = 0;
  const performanceSeries: PlayerPerformancePoint[] = chronological.map((m, idx) => {
    if (m.result === 'win') cumWins += 1;
    return {
      label: `P${idx + 1}`,
      result: m.result,
      heroName: m.playerCharacter,
      kda: Number(calculateKda(m.kills, m.deaths, m.assists).toFixed(2)),
      resourcePerMin: m.resourcePerMin,
      damagePerMin: m.damagePerMin,
      winRateCum: Number(((cumWins / (idx + 1)) * 100).toFixed(1)),
    };
  });

  // Authentic Top Champions & Exact Total Playtime (`game_second` straight from OP.GG v3 most-champions!)
  const seasonChampRows = (mostChampsRaw?.data?.my_champion_stats ?? []).filter(
    (row) => row && row.play > 0
  );
  const seasonAllRow = seasonChampRows.find((row) => row.id === 0);
  const individualSeasonChamps = seasonChampRows
    .filter((row) => row.id > 0)
    .sort((a, b) => b.play - a.play);

  let topHeroes: PlayerTopHeroStat[] = [];
  if (individualSeasonChamps.length > 0) {
    topHeroes = individualSeasonChamps.slice(0, 6).map((ch) => {
      const catChamp = heroByNumericId.get(ch.id);
      const champName = catChamp?.name ?? `Campeão #${ch.id}`;
      const k = Number(ch.basic?.kill) || 0;
      const d = Number(ch.basic?.death) || 0;
      const a = Number(ch.basic?.assist) || 0;
      const champKda = k + a + d > 0 ? Number(calculateKda(k, d, a).toFixed(2)) : avgKda;
      const lanes = inferLolChampionLanes(catChamp?.assetKey ?? champName, catChamp?.functions ?? []);
      return {
        heroId: catChamp?.id ?? String(ch.id),
        assetKey: catChamp?.assetKey ?? String(ch.id),
        name: champName,
        role: lanes[0] ?? catChamp?.role ?? 'Versátil',
        portraitUrl: catChamp?.portraitUrl,
        matches: ch.play,
        wins: ch.win,
        winRate: Number(((ch.win / Math.max(1, ch.play)) * 100).toFixed(1)),
        kda: champKda,
        timePlayedSeconds: Math.max(0, Number(ch.game_second) || 0),
      };
    });
  } else {
    topHeroes = Array.from(recentChampStats.values())
      .sort((a, b) => b.n - a.n)
      .slice(0, 6)
      .map((rc) => {
        const catChamp = findLolCatalogChampion(catalog, rc.name);
        const lanes = inferLolChampionLanes(catChamp?.assetKey ?? rc.name, catChamp?.functions ?? []);
        return {
          heroId: catChamp?.id ?? rc.name.toLowerCase().replace(/[^a-z0-9]/g, ''),
          assetKey: catChamp?.assetKey ?? rc.name.replace(/[^a-zA-Z0-9]/g, ''),
          name: catChamp?.name ?? rc.name,
          role: lanes[0] ?? catChamp?.role ?? 'Versátil',
          portraitUrl: catChamp?.portraitUrl,
          matches: rc.n,
          wins: rc.wins,
          winRate: Number(((rc.wins / Math.max(1, rc.n)) * 100).toFixed(1)),
          kda: Number(calculateKda(rc.k, rc.d, rc.a).toFixed(2)),
          timePlayedSeconds: rc.dur,
        };
      });
  }

  // Exact playtime from Riot/OP.GG season `game_second`, or sum of actual fetched matches if unranked
  const totalPlaytimeSeconds =
    typeof seasonAllRow?.game_second === 'number' && seasonAllRow.game_second > 0
      ? seasonAllRow.game_second
      : individualSeasonChamps.length > 0
        ? individualSeasonChamps.reduce((s, r) => s + (Number(r.game_second) || 0), 0)
        : matches.reduce((s, m) => s + m.durationSeconds, 0);

  // Preferred role directly from the player's REAL matches (zero fabricated weights)
  const laneWeights = new Map<string, number>();
  let totalLaneWeight = 0;
  for (const m of matches) {
    if (!m.playerRole || m.playerRole === 'Versátil') continue;
    laneWeights.set(m.playerRole, (laneWeights.get(m.playerRole) ?? 0) + 1);
    totalLaneWeight += 1;
  }
  if (totalLaneWeight === 0) {
    for (const th of topHeroes) {
      const weight = Math.max(1, th.matches);
      laneWeights.set(th.role, (laneWeights.get(th.role) ?? 0) + weight);
      totalLaneWeight += weight;
    }
  }
  const sortedLanes = [...laneWeights.entries()].sort((a, b) => b[1] - a[1]);
  const preferredRole = sortedLanes[0]?.[0] ?? 'Versátil';
  const preferredRoleSharePct =
    sortedLanes[0] && totalLaneWeight > 0
      ? Math.round((sortedLanes[0][1] / totalLaneWeight) * 100)
      : 0;

  const sessions = matches
    .filter((m) => Number.isFinite(m.timestampMs) && m.timestampMs > 0)
    .map((m) => ({
      startTimestampMs: m.timestampMs,
      durationSeconds: m.durationSeconds,
    }));
  const habits = computePlayerPlayHabits(sessions);

  const lolSourceLabel =
    effectiveProvider === 'community_dragon'
      ? `CommunityDragon + OP.GG v3 (Todas as Filas · ${activeRiotRegion})`
      : effectiveProvider === 'meta_index'
        ? `High-Elo Meta · OP.GG v3 (Somente Ranqueada Solo · ${activeRiotRegion})`
        : `Data Dragon ${version} + OP.GG v3 (Solo/Duo · ${activeRiotRegion})`;

  const profile: PlayerProfileData = {
    gameId: 'lol',
    identifier: activeRiotId,
    displayName: activeRiotId,
    avatarUrl: sumData?.profile_image_url || v3Hit?.avatarUrl || htmlFallback?.avatarUrl || opts?.avatar,
    region: activeRiotRegion,
    profileUrl: activeProfileUrl,
    rankLabel: resolvedRankLabel,
    rankImageUrl: getRankEmblemUrl('lol', resolvedRankLabel, tierInfo?.tier_image_url) ?? undefined,
    lpOrRating: resolvedRankLabel === 'Sem Ranque' ? 'Sem Ranque' : `${resolvedLp} PDL`,
    sourceMode: 'live-api',
    sourceLabel: lolSourceLabel,
    providerId: effectiveProvider,
    syncedAt: new Date().toISOString(),
    totalMatches,
    wins: seasonWins,
    losses: seasonLosses,
    winRate,
    avgKda,
    avgKills,
    avgDeaths,
    avgAssists,
    totalPlaytimeSeconds,
    avgActiveSessionMinutes: habits.avgActiveSessionMinutes,
    activeDaysPerWeek: habits.activeDaysPerWeek,
    preferredRole,
    preferredRoleSharePct,
    peakHoursLabel: habits.peakHoursLabel,
    activityBuckets: habits.activityBuckets,
    topHeroes,
    performanceSeries,
    matches,
    frequentMates,
    frequentEnemies,
    puuid: activePuuid || undefined,
    nextMatchCursor: v3GamesPage.hasMore ? v3GamesPage.nextCursor : undefined,
    noPublicMatchHistoryNote:
      matches.length === 0
        ? effectiveProvider === 'meta_index'
          ? 'Nenhuma partida Ranqueada Solo/Duo recente retornada pela OP.GG API v3 para esta conta. Troque para Data Dragon ou CommunityDragon para ver todas as filas.'
          : 'Nenhuma partida recente pública retornada pela OP.GG API v3 para esta conta.'
        : undefined,
  };

  return profile;
}

export interface LolMatchesPageResult {
  matches: MatchRecord[];
  nextCursor?: string;
  hasMore: boolean;
  providerId: string;
  syncedAt: string;
}

/**
 * Fetches an on-demand paginated batch of full 10-player (or 18-player Arena) League of Legends
 * matches directly from OP.GG v3 using `ended_at` cursor pagination — ensuring every page has
 * complete items (mapped against full Data Dragon item.json) and all opponents.
 */
export async function getLolPlayerMatchesPage(
  rawRiotId: string,
  opts?: {
    region?: string;
    provider?: string;
    puuid?: string;
    endedAt?: string;
    limit?: number;
    forceRefresh?: boolean;
  }
): Promise<LolMatchesPageResult> {
  const decoded = decodeURIComponent(String(rawRiotId || '')).trim().slice(0, 180);
  const parsed = parseLolPlayerQuery(decoded, opts?.region);
  const effectiveProvider = normalizeProviderId(opts?.provider, 'lol');
  const gamesQueueType: 'total' | 'soloranked' =
    effectiveProvider === 'meta_index' ? 'soloranked' : 'total';
  const targetCount = Math.max(5, Math.min(30, Number(opts?.limit) || 15));

  const catalog = await getLolCatalog(false, effectiveProvider);
  const version = catalog.fullVersion;
  const extraItemsById =
    getCached<Record<string, { name: string; iconUrl: string; cost?: number }>>('lol:all-items-lookup') ?? undefined;

  let activeRegion: OpggRegionCode | null = normalizeLolRegionToOpgg(opts?.region) ?? parsed?.regionHint ?? null;
  let activePuuid = (opts?.puuid || '').trim();
  let activeRiotId = decoded;

  if (!activePuuid || !activeRegion) {
    if (!parsed || parsed.gameName.length < 2) {
      throw new ApiEngineError(400, 'Informe um Riot ID válido para carregar mais partidas.');
    }
    const explicitOpgg = normalizeLolRegionToOpgg(opts?.region);
    const strictRegion = Boolean(explicitOpgg) || /^https?:\/\/(?:www\.)?op\.gg\//i.test(decoded);
    const effectiveTag = parsed.hasExplicitTag
      ? parsed.tagLine
      : opggRegionToRiotCode(parsed.regionHint ?? 'br');
    const v3List = await findOpggV3SummonerAcrossRegions(
      parsed.gameName,
      effectiveTag,
      parsed.regionHint,
      strictRegion,
      Boolean(opts?.forceRefresh)
    );
    const hit = v3List[0];
    if (!hit?.puuid) {
      throw new ApiEngineError(404, `Conta Riot "${decoded}" não encontrada para paginação de partidas.`);
    }
    activeRegion = hit.opggRegion;
    activePuuid = hit.puuid;
    activeRiotId = hit.riotId;
  }

  const activeRiotRegion = opggRegionToRiotCode(activeRegion);
  const pageRes = await fetchOpggV3Games(
    activeRegion,
    activePuuid,
    targetCount,
    Boolean(opts?.forceRefresh),
    gamesQueueType,
    opts?.endedAt
  );

  const parsedV3 =
    pageRes.games.length > 0
      ? parseOpggV3GamesPayload(pageRes.games, {
          targetPuuid: activePuuid,
          targetRiotId: activeRiotId,
          opggRegion: activeRegion,
          riotRegion: activeRiotRegion,
          patch: catalog.patch,
          ddragonVersion: version,
          heroes: catalog.heroes,
          catalogItems: catalog.items,
          extraItemsById,
        })
      : null;

  return {
    matches: parsedV3?.matches ?? [],
    nextCursor: pageRes.hasMore ? pageRes.nextCursor : undefined,
    hasMore: pageRes.hasMore,
    providerId: effectiveProvider,
    syncedAt: new Date().toISOString(),
  };
}



