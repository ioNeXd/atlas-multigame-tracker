export const ALLOWED_EXTERNAL_HOSTS = new Set([
  'ddragon.leagueoflegends.com',
  'raw.communitydragon.org',
  'store.steampowered.com',
  'api.steampowered.com',
  'steamcommunity.com',
  'api.deadlock-api.com',
  'assets-bucket.deadlock-api.com',
  'op.gg',
  'lol-api-summoner.op.gg',
  'lol-api-champion.op.gg',
]);

/**
 * Subset of official public APIs that send `Access-Control-Allow-Origin: *`
 * and therefore work directly from a static browser deployment (e.g. GitHub Pages).
 */
export const BROWSER_CORS_SAFE_HOSTS = new Set([
  'ddragon.leagueoflegends.com',
  'raw.communitydragon.org',
  'api.deadlock-api.com',
  'assets-bucket.deadlock-api.com',
  'lol-api-summoner.op.gg',
  'lol-api-champion.op.gg',
]);

export function isBrowserCorsHost(hostname: string): boolean {
  return BROWSER_CORS_SAFE_HOSTS.has(hostname.toLowerCase());
}

/**
 * Resolves a public static asset path (e.g. "maps/lol-rift.json") against Vite's BASE_URL
 * so it works identically on root domains ("/"), GitHub Pages project subpaths ("/atlas/"),
 * and relative base builds ("./").
 */
export function resolveStaticAssetUrl(relativePath: string, baseUrl = '/'): string {
  const cleanPath = relativePath.replace(/^\/+/, '');
  const trimmedBase = (baseUrl || '/').trim();
  if (!trimmedBase || trimmedBase === '/') {
    return `/${cleanPath}`;
  }
  const normalizedBase = trimmedBase.endsWith('/') ? trimmedBase : `${trimmedBase}/`;
  return `${normalizedBase}${cleanPath}`;
}

/**
 * Resolves an internal `/api/...` route against an optional remote backend origin
 * (configured via `VITE_API_BASE_URL`, e.g. a Render or Cloud Run server).
 */
export function resolveApiEndpointUrl(apiPath: string, apiBaseUrl?: string): string {
  const cleanPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  const trimmedOrigin = (apiBaseUrl || '').trim().replace(/\/+$/, '');
  if (!trimmedOrigin) {
    return cleanPath;
  }
  return `${trimmedOrigin}${cleanPath}`;
}

/**
 * Returns true when the app was built specifically for 100% static hosting
 * (e.g. `VITE_STATIC_MODE=true` for GitHub Pages) and no remote `VITE_API_BASE_URL`
 * was provided. In that mode the client skips `/api/*` requests entirely (zero 404 noise)
 * and queries CORS-open official public APIs directly from the browser.
 */
export function shouldUseStaticClientFirst(env?: {
  staticMode?: string | boolean;
  apiBaseUrl?: string;
}): boolean {
  const hasRemoteApi = Boolean((env?.apiBaseUrl || '').trim());
  if (hasRemoteApi) return false;
  return env?.staticMode === true || String(env?.staticMode || '').toLowerCase() === 'true';
}

/**
 * Validates that a response actually returned JSON rather than a static host's
 * HTML 404/SPA fallback page (such as GitHub Pages returning `text/html`).
 */
export function isJsonContentType(contentType: string | null | undefined): boolean {
  if (!contentType) return false;
  return /\bapplication\/(?:[\w.+-]+\+)?json\b/i.test(contentType);
}
