import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import {
  ApiEngineError,
  getDeadlockCatalog,
  getDeadlockHeroDetail,
  getDeadlockLeaderboard,
  getDeadlockLiveSync,
  getDeadlockMatchDetails,
  getDeadlockMatchesBatch,
  getDeadlockPlayerProfile,
  getLolCatalog,
  getLolHeroDetail,
  getLolLeaderboard,
  getLolLiveSync,
  getLolPlayerMatchesPage,
  getLolPlayerProfile,
  searchDeadlockPlayers,
  searchLolPlayers,
} from './src/lib/gameApiEngine.ts';
import { probeAllUpstreamApis } from './src/lib/apiDiagnostics.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const CORS_ORIGIN = (process.env.CORS_ORIGIN || '').trim();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

/**
 * Zero-dependency Brotli/Gzip response compression for `/api/*` JSON payloads (>1 KB).
 * Slashes 1.2 MB catalog JSON responses down to ~150 KB (~85% transfer reduction).
 */
app.use('/api', (req, res, next) => {
  const originalJson = res.json.bind(res);
  res.json = ((body: unknown) => {
    const acceptEnc = String(req.headers['accept-encoding'] || '');
    const raw = Buffer.from(JSON.stringify(body), 'utf8');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.vary('Accept-Encoding');

    if (raw.length < 1024 || req.method === 'HEAD') {
      res.setHeader('Content-Length', String(raw.length));
      return res.send(raw);
    }

    if (acceptEnc.includes('br')) {
      zlib.brotliCompress(
        raw,
        {
          params: {
            [zlib.constants.BROTLI_PARAM_QUALITY]: 4,
            [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT,
          },
        },
        (err, compressed) => {
          if (err || compressed.length >= raw.length) {
            res.setHeader('Content-Length', String(raw.length));
            res.send(raw);
            return;
          }
          res.setHeader('Content-Encoding', 'br');
          res.setHeader('Content-Length', String(compressed.length));
          res.send(compressed);
        }
      );
      return res;
    }

    if (acceptEnc.includes('gzip')) {
      zlib.gzip(raw, { level: 6 }, (err, compressed) => {
        if (err || compressed.length >= raw.length) {
          res.setHeader('Content-Length', String(raw.length));
          res.send(raw);
          return;
        }
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Content-Length', String(compressed.length));
        res.send(compressed);
      });
      return res;
    }

    return originalJson(body);
  }) as express.Response['json'];
  next();
});

function setApiCacheHeaders(
  res: express.Response,
  opts: { maxAge: number; swr?: number; isPrivate?: boolean; bypass?: boolean }
) {
  if (opts.bypass) {
    res.setHeader('Cache-Control', 'no-store');
    return;
  }
  const scope = opts.isPrivate ? 'private' : 'public';
  const swrPart = opts.swr ? `, stale-while-revalidate=${opts.swr}` : '';
  res.setHeader('Cache-Control', `${scope}, max-age=${opts.maxAge}${swrPart}`);
}

// Optional CORS support when hosting a static frontend (e.g. GitHub Pages)
// pointed at this Node/Express server via VITE_API_BASE_URL.
if (CORS_ORIGIN) {
  const allowedOrigins = CORS_ORIGIN.split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  const allowAll = allowedOrigins.includes('*');

  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (allowAll) {
      res.setHeader('Access-Control-Allow-Origin', '*');
    } else if (origin && allowedOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Accept');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });
}

function sendApiError(res: express.Response, err: unknown, fallbackMessage: string) {
  if (err instanceof ApiEngineError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }
  res.status(502).json({ error: fallbackMessage, detail: String(err) });
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    mode: IS_PROD ? 'production-server' : 'dev-server',
    keylessOfficialApis: true,
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/diagnostics/status', async (_req, res) => {
  try {
    const report = await probeAllUpstreamApis('server-proxy');
    res.setHeader('Cache-Control', 'no-store');
    res.json(report);
  } catch (err) {
    sendApiError(res, err, 'Falha ao executar diagnóstico das APIs');
  }
});

// =============================================================================
// LEAGUE OF LEGENDS API ROUTES
// =============================================================================

app.get('/api/games/lol/catalog', async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === '1';
    const provider = typeof req.query.provider === 'string' ? req.query.provider : 'riot_ddragon';
    const catalog = await getLolCatalog(forceRefresh, provider);
    setApiCacheHeaders(res, { maxAge: 120, swr: 300, bypass: forceRefresh });
    res.json(catalog);
  } catch (err) {
    sendApiError(res, err, 'Falha ao consultar Riot Data Dragon');
  }
});

app.get('/api/games/lol/leaderboard/:region', async (req, res) => {
  try {
    const payload = await getLolLeaderboard(String(req.params.region || 'BR1'));
    setApiCacheHeaders(res, { maxAge: 120, swr: 300 });
    res.json(payload);
  } catch (err) {
    sendApiError(res, err, 'Falha ao carregar ranking regional do LoL');
  }
});

app.get('/api/games/lol/hero/:key', async (req, res) => {
  try {
    const provider = typeof req.query.provider === 'string' ? req.query.provider : 'riot_ddragon';
    const detail = await getLolHeroDetail(String(req.params.key || ''), provider);
    setApiCacheHeaders(res, { maxAge: 300, swr: 600 });
    res.json(detail);
  } catch (err) {
    sendApiError(res, err, 'Falha ao carregar detalhes do campeão');
  }
});

app.get('/api/games/lol/live', async (req, res) => {
  const provider = String(req.query.provider || 'riot_ddragon');
  const sync = await getLolLiveSync(provider);
  setApiCacheHeaders(res, { maxAge: 120, swr: 300 });
  res.json(sync);
});

app.get('/api/games/lol/player-search', async (req, res) => {
  const q = String(req.query.q || '');
  const region = typeof req.query.region === 'string' ? req.query.region : undefined;
  const results = await searchLolPlayers(q, region);
  setApiCacheHeaders(res, { maxAge: 60, swr: 120 });
  res.json({ results });
});

app.get('/api/games/lol/player/:riotId', async (req, res) => {
  try {
    const region = typeof req.query.region === 'string' ? req.query.region : undefined;
    const provider = typeof req.query.provider === 'string' ? req.query.provider : undefined;
    const forceRefresh = req.query.refresh === '1';
    const profile = await getLolPlayerProfile(String(req.params.riotId || ''), {
      region,
      provider,
      forceRefresh,
    });
    setApiCacheHeaders(res, { maxAge: 30, isPrivate: true, bypass: forceRefresh });
    res.json(profile);
  } catch (err) {
    sendApiError(res, err, 'Falha ao buscar perfil de League of Legends');
  }
});

app.get('/api/games/lol/player/:riotId/matches', async (req, res) => {
  try {
    const region = typeof req.query.region === 'string' ? req.query.region : undefined;
    const provider = typeof req.query.provider === 'string' ? req.query.provider : undefined;
    const puuid = typeof req.query.puuid === 'string' ? req.query.puuid : undefined;
    const endedAt = typeof req.query.endedAt === 'string' ? req.query.endedAt : undefined;
    const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined;
    const forceRefresh = req.query.refresh === '1';
    const payload = await getLolPlayerMatchesPage(String(req.params.riotId || ''), {
      region,
      provider,
      puuid,
      endedAt,
      limit,
      forceRefresh,
    });
    setApiCacheHeaders(res, { maxAge: 45, isPrivate: true, bypass: forceRefresh });
    res.json(payload);
  } catch (err) {
    sendApiError(res, err, 'Falha ao carregar página de partidas de League of Legends');
  }
});

// =============================================================================
// DEADLOCK API ROUTES
// =============================================================================

app.get('/api/games/deadlock/catalog', async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === '1';
    const provider = typeof req.query.provider === 'string' ? req.query.provider : 'deadlock_api';
    const catalog = await getDeadlockCatalog(forceRefresh, provider);
    setApiCacheHeaders(res, { maxAge: 120, swr: 300, bypass: forceRefresh });
    res.json(catalog);
  } catch (err) {
    sendApiError(res, err, 'Falha ao consultar Deadlock API');
  }
});

app.get('/api/games/deadlock/leaderboard/:region', async (req, res) => {
  try {
    const payload = await getDeadlockLeaderboard(String(req.params.region || 'SAmerica'));
    setApiCacheHeaders(res, { maxAge: 120, swr: 300 });
    res.json(payload);
  } catch (err) {
    sendApiError(res, err, 'Falha ao carregar ranking regional');
  }
});

app.get('/api/games/deadlock/hero/:id', async (req, res) => {
  try {
    const provider = typeof req.query.provider === 'string' ? req.query.provider : 'deadlock_api';
    const detail = await getDeadlockHeroDetail(String(req.params.id || ''), provider);
    setApiCacheHeaders(res, { maxAge: 300, swr: 600 });
    res.json(detail);
  } catch (err) {
    sendApiError(res, err, 'Falha ao carregar detalhes do herói Deadlock');
  }
});

app.get('/api/games/deadlock/live', async (req, res) => {
  const provider = String(req.query.provider || 'deadlock_api');
  const sync = await getDeadlockLiveSync(provider);
  setApiCacheHeaders(res, { maxAge: 120, swr: 300 });
  res.json(sync);
});

app.get('/api/games/deadlock/player-search', async (req, res) => {
  const q = String(req.query.q || '');
  const results = await searchDeadlockPlayers(q);
  setApiCacheHeaders(res, { maxAge: 60, swr: 120 });
  res.json({ results });
});

app.get('/api/games/deadlock/player/:accountId', async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === '1';
    const profile = await getDeadlockPlayerProfile(String(req.params.accountId || ''), {
      name: typeof req.query.name === 'string' ? req.query.name : undefined,
      avatar: typeof req.query.avatar === 'string' ? req.query.avatar : undefined,
      provider: typeof req.query.provider === 'string' ? req.query.provider : undefined,
      forceRefresh,
    });
    setApiCacheHeaders(res, { maxAge: 30, isPrivate: true, bypass: forceRefresh });
    res.json(profile);
  } catch (err) {
    sendApiError(res, err, 'Falha ao consultar perfil na Deadlock API');
  }
});

app.get('/api/games/deadlock/match/:matchId', async (req, res) => {
  try {
    const accountId = typeof req.query.accountId === 'string' ? req.query.accountId : undefined;
    const details = await getDeadlockMatchDetails(String(req.params.matchId || ''), accountId);
    setApiCacheHeaders(res, { maxAge: 600, swr: 1800 });
    res.json(details);
  } catch (err) {
    sendApiError(res, err, 'Falha ao consultar detalhes da partida Deadlock');
  }
});

app.get('/api/games/deadlock/matches-batch', async (req, res) => {
  try {
    const rawIds = String(req.query.ids || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 6);
    const accountId = typeof req.query.accountId === 'string' ? req.query.accountId : undefined;
    const matches = await getDeadlockMatchesBatch(rawIds, accountId);
    setApiCacheHeaders(res, { maxAge: 600, swr: 1800 });
    res.json({ matches });
  } catch (err) {
    sendApiError(res, err, 'Falha ao consultar lote de partidas Deadlock');
  }
});

const VITE_CLIENT_NO_WS_SHIM = `
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function injectQuery(url) {
  return url;
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export class ErrorOverlay extends HTMLElement {}
`;

async function startServer() {
  const httpServer = http.createServer(app);
  const distDir = path.resolve(__dirname, 'dist');
  const serveStaticDist = IS_PROD && fs.existsSync(path.join(distDir, 'index.html'));

  if (!serveStaticDist) {
    const { createServer: createViteServer } = await import('vite');
    const enableHmr = process.env.DISABLE_HMR === 'false';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: enableHmr ? { server: httpServer } : false,
        ws: enableHmr ? undefined : false,
      },
      appType: 'spa',
    });
    if (!enableHmr) {
      app.get('/@vite/client', (_req, res) => {
        res.type('application/javascript').send(VITE_CLIENT_NO_WS_SHIM);
      });
    }
    app.use(vite.middlewares);
  } else {
    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        maxAge: '1y',
        immutable: true,
      })
    );
    app.use(express.static(distDir, { maxAge: '1h' }));
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Atlas server running on http://0.0.0.0:${PORT} (${serveStaticDist ? 'production' : 'development'})`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
