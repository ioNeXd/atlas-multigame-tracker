import {
  ALLOWED_EXTERNAL_HOSTS,
  isBrowserCorsHost,
  isJsonContentType,
  resolveApiEndpointUrl,
  shouldUseStaticClientFirst,
} from './runtimeMode';

export type ApiProbeStatus = 'operational' | 'degraded' | 'offline' | 'cors-fallback';

export type DiagnosticsExecutionMode = 'server-proxy' | 'static-browser';

export interface ApiProbeDefinition {
  id: 'riot_ddragon' | 'riot_cdragon' | 'opgg_lol' | 'deadlock_api' | 'steam_valve';
  name: string;
  providerGroup: 'Riot' | 'OP.GG' | 'Deadlock' | 'Steam';
  gameId: 'lol' | 'deadlock';
  host: string;
  url: string;
  roleSummary: string;
  staticFallbackNote?: string;
}

export interface ApiProbeResult {
  id: ApiProbeDefinition['id'];
  name: string;
  providerGroup: ApiProbeDefinition['providerGroup'];
  gameId: ApiProbeDefinition['gameId'];
  host: string;
  roleSummary: string;
  status: ApiProbeStatus;
  httpStatus: number | null;
  latencyMs: number | null;
  corsOpen: boolean;
  checkedAt: string;
  detail: string;
}

export interface ApiDiagnosticsReport {
  mode: DiagnosticsExecutionMode;
  checkedAt: string;
  totalApis: number;
  operationalCount: number;
  degradedCount: number;
  offlineCount: number;
  fallbackCount: number;
  avgLatencyMs: number | null;
  overallStatus: 'operational' | 'degraded' | 'offline';
  results: ApiProbeResult[];
}

export const API_PROBE_DEFINITIONS: readonly ApiProbeDefinition[] = [
  {
    id: 'riot_ddragon',
    name: 'Riot Data Dragon',
    providerGroup: 'Riot',
    gameId: 'lol',
    host: 'ddragon.leagueoflegends.com',
    url: 'https://ddragon.leagueoflegends.com/api/versions.json',
    roleSummary: 'Patch oficial, campeões, itens, runas e mapa Summoner’s Rift',
  },
  {
    id: 'riot_cdragon',
    name: 'CommunityDragon (Riot)',
    providerGroup: 'Riot',
    gameId: 'lol',
    host: 'raw.communitydragon.org',
    url: 'https://raw.communitydragon.org/latest/content-metadata.json',
    roleSummary: 'Metadados de habilidades, coeficientes, vídeos e emblemas de elo',
  },
  {
    id: 'opgg_lol',
    name: 'OP.GG Public API',
    providerGroup: 'OP.GG',
    gameId: 'lol',
    host: 'lol-api-champion.op.gg',
    url: 'https://lol-api-champion.op.gg/api/meta/champions?hl=pt_BR',
    roleSummary: 'Tier list meta, win/pick/ban rate, histórico e perfis de invocador',
  },
  {
    id: 'deadlock_api',
    name: 'Deadlock API',
    providerGroup: 'Deadlock',
    gameId: 'deadlock',
    host: 'api.deadlock-api.com',
    url: 'https://api.deadlock-api.com/v1/patches',
    roleSummary: 'Heróis, builds, analytics, partidas, leaderboard e cache Steam',
  },
  {
    id: 'steam_valve',
    name: 'Steam Web API (Valve)',
    providerGroup: 'Steam',
    gameId: 'deadlock',
    host: 'api.steampowered.com',
    url: 'https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=1422450&count=1',
    roleSummary: 'Notas oficiais do Deadlock (AppID 1422450) e perfis Steam',
    staticFallbackNote:
      'Sem CORS no navegador estático — fallback automático ativo via Deadlock API (/v1/players/steam)',
  },
];

export const DEGRADED_LATENCY_THRESHOLD_MS = 1500;

/**
 * Pure health classifier for any HTTP probe response + measured latency.
 */
export function classifyApiProbeHealth(input: {
  ok: boolean;
  httpStatus: number | null;
  latencyMs: number | null;
  isCorsFallback?: boolean;
}): ApiProbeStatus {
  if (input.isCorsFallback) return 'cors-fallback';
  if (!input.ok || input.httpStatus === null || input.httpStatus >= 500 || input.httpStatus === 404) {
    return 'offline';
  }
  if (input.httpStatus === 429 || (input.latencyMs !== null && input.latencyMs >= DEGRADED_LATENCY_THRESHOLD_MS)) {
    return 'degraded';
  }
  return 'operational';
}

/**
 * Pure summary aggregator for a diagnostics snapshot.
 */
export function buildDiagnosticsReport(
  mode: DiagnosticsExecutionMode,
  results: ApiProbeResult[],
  checkedAt = new Date().toISOString()
): ApiDiagnosticsReport {
  let operationalCount = 0;
  let degradedCount = 0;
  let offlineCount = 0;
  let fallbackCount = 0;
  const latencies: number[] = [];

  for (const r of results) {
    if (r.status === 'operational') operationalCount += 1;
    else if (r.status === 'degraded') degradedCount += 1;
    else if (r.status === 'cors-fallback') fallbackCount += 1;
    else offlineCount += 1;

    if (typeof r.latencyMs === 'number' && Number.isFinite(r.latencyMs) && r.latencyMs >= 0) {
      latencies.push(r.latencyMs);
    }
  }

  const avgLatencyMs =
    latencies.length > 0
      ? Math.round(latencies.reduce((sum, ms) => sum + ms, 0) / latencies.length)
      : null;

  let overallStatus: 'operational' | 'degraded' | 'offline' = 'operational';
  if (offlineCount > 0 && operationalCount === 0) {
    overallStatus = 'offline';
  } else if (offlineCount > 0 || degradedCount > 0) {
    overallStatus = 'degraded';
  }

  return {
    mode,
    checkedAt,
    totalApis: results.length,
    operationalCount,
    degradedCount,
    offlineCount,
    fallbackCount,
    avgLatencyMs,
    overallStatus,
    results,
  };
}

async function probeSingleUpstreamApi(
  def: ApiProbeDefinition,
  mode: DiagnosticsExecutionMode,
  timeoutMs = 6500
): Promise<ApiProbeResult> {
  const checkedAt = new Date().toISOString();
  const parsed = new URL(def.url);
  const corsOpen = isBrowserCorsHost(parsed.hostname);

  if (parsed.protocol !== 'https:' || !ALLOWED_EXTERNAL_HOSTS.has(parsed.hostname)) {
    return {
      id: def.id,
      name: def.name,
      providerGroup: def.providerGroup,
      gameId: def.gameId,
      host: def.host,
      roleSummary: def.roleSummary,
      status: 'offline',
      httpStatus: null,
      latencyMs: null,
      corsOpen,
      checkedAt,
      detail: 'Host bloqueado pela lista de segurança',
    };
  }

  if (mode === 'static-browser' && !corsOpen) {
    return {
      id: def.id,
      name: def.name,
      providerGroup: def.providerGroup,
      gameId: def.gameId,
      host: def.host,
      roleSummary: def.roleSummary,
      status: 'cors-fallback',
      httpStatus: null,
      latencyMs: null,
      corsOpen: false,
      checkedAt,
      detail:
        def.staticFallbackNote ||
        'Modo estático: fallback ativo via endpoints públicos com CORS liberado',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt =
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();

  try {
    const headers: Record<string, string> =
      mode === 'static-browser'
        ? { Accept: 'application/json' }
        : { Accept: 'application/json', 'User-Agent': 'Atlas-OpenStats/2.0' };
    const res = await fetch(parsed.toString(), {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
      headers,
    });
    const endedAt =
      typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now();
    const latencyMs = Math.max(1, Math.round(endedAt - startedAt));
    const status = classifyApiProbeHealth({
      ok: res.ok,
      httpStatus: res.status,
      latencyMs,
    });
    const detail =
      status === 'operational'
        ? `HTTP ${res.status} · Respondendo normalmente`
        : status === 'degraded'
          ? res.status === 429
            ? 'HTTP 429 · Limite temporário de requisições'
            : `HTTP ${res.status} · Latência elevada (${latencyMs}ms)`
          : `HTTP ${res.status} · Falha temporária no upstream`;

    return {
      id: def.id,
      name: def.name,
      providerGroup: def.providerGroup,
      gameId: def.gameId,
      host: def.host,
      roleSummary: def.roleSummary,
      status,
      httpStatus: res.status,
      latencyMs,
      corsOpen,
      checkedAt: new Date().toISOString(),
      detail,
    };
  } catch (err) {
    const endedAt =
      typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now();
    const latencyMs = Math.max(1, Math.round(endedAt - startedAt));
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      id: def.id,
      name: def.name,
      providerGroup: def.providerGroup,
      gameId: def.gameId,
      host: def.host,
      roleSummary: def.roleSummary,
      status: 'offline',
      httpStatus: null,
      latencyMs,
      corsOpen,
      checkedAt: new Date().toISOString(),
      detail: isAbort ? `Timeout após ${timeoutMs}ms` : 'Erro de conexão com o endpoint',
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Probes all registered official upstream APIs in parallel (Riot, CommunityDragon, OP.GG, Deadlock, Steam).
 */
export async function probeAllUpstreamApis(
  mode: DiagnosticsExecutionMode = 'server-proxy'
): Promise<ApiDiagnosticsReport> {
  const results = await Promise.all(
    API_PROBE_DEFINITIONS.map((def) => probeSingleUpstreamApi(def, mode))
  );
  return buildDiagnosticsReport(mode, results);
}

/**
 * Client-side diagnostics entry point:
 * - Queries `/api/diagnostics/status` when a Node/Express backend is active (can probe Steam directly too).
 * - Automatically falls back to direct browser probing in 100% static mode (GitHub Pages).
 */
export async function fetchLiveApiDiagnostics(): Promise<ApiDiagnosticsReport> {
  const env = (import.meta as { env?: Record<string, string | boolean | undefined> }).env;
  const staticFirst = shouldUseStaticClientFirst({
    staticMode: env?.VITE_STATIC_MODE,
    apiBaseUrl: typeof env?.VITE_API_BASE_URL === 'string' ? env.VITE_API_BASE_URL : undefined,
  });

  if (!staticFirst) {
    const apiBase =
      typeof env?.VITE_API_BASE_URL === 'string' ? env.VITE_API_BASE_URL : undefined;
    const url = resolveApiEndpointUrl('/api/diagnostics/status', apiBase);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const res = await fetch(url, {
        cache: 'no-store',
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (res.ok && isJsonContentType(res.headers.get('content-type'))) {
        const data = (await res.json()) as ApiDiagnosticsReport;
        if (data && Array.isArray(data.results) && data.results.length > 0) {
          return data;
        }
      }
    } catch {
      // Fall through to direct browser probes when running statically
    } finally {
      clearTimeout(timer);
    }
  }

  return probeAllUpstreamApis('static-browser');
}
