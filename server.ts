import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const CORS_ORIGIN = (process.env.CORS_ORIGIN || '').trim();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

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

// =============================================================================
// LEAGUE OF LEGENDS API ROUTES
// =============================================================================

app.get('/api/games/lol/catalog', async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === '1';
    const provider = typeof req.query.provider === 'string' ? req.query.provider : 'riot_ddragon';
    const catalog = await getLolCatalog(forceRefresh, provider);
    res.json(catalog);
  } catch (err) {
    sendApiError(res, err, 'Falha ao consultar Riot Data Dragon');
  }
});

app.get('/api/games/lol/leaderboard/:region', async (req, res) => {
  try {
    const payload = await getLolLeaderboard(String(req.params.region || 'BR1'));
    res.json(payload);
  } catch (err) {
    sendApiError(res, err, 'Falha ao carregar ranking regional do LoL');
  }
});

app.get('/api/games/lol/hero/:key', async (req, res) => {
  try {
    const detail = await getLolHeroDetail(String(req.params.key || ''));
    res.json(detail);
  } catch (err) {
    sendApiError(res, err, 'Falha ao carregar detalhes do campeão');
  }
});

app.get('/api/games/lol/live', async (req, res) => {
  const provider = String(req.query.provider || 'riot_ddragon');
  const sync = await getLolLiveSync(provider);
  res.json(sync);
});

app.get('/api/games/lol/player-search', async (req, res) => {
  const q = String(req.query.q || '');
  const region = typeof req.query.region === 'string' ? req.query.region : undefined;
  const results = await searchLolPlayers(q, region);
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
    res.json(catalog);
  } catch (err) {
    sendApiError(res, err, 'Falha ao consultar Deadlock API');
  }
});

app.get('/api/games/deadlock/leaderboard/:region', async (req, res) => {
  try {
    const payload = await getDeadlockLeaderboard(String(req.params.region || 'SAmerica'));
    res.json(payload);
  } catch (err) {
    sendApiError(res, err, 'Falha ao carregar ranking regional');
  }
});

app.get('/api/games/deadlock/hero/:id', async (req, res) => {
  try {
    const detail = await getDeadlockHeroDetail(String(req.params.id || ''));
    res.json(detail);
  } catch (err) {
    sendApiError(res, err, 'Falha ao carregar detalhes do herói Deadlock');
  }
});

app.get('/api/games/deadlock/live', async (req, res) => {
  const provider = String(req.query.provider || 'deadlock_api');
  const sync = await getDeadlockLiveSync(provider);
  res.json(sync);
});

app.get('/api/games/deadlock/player-search', async (req, res) => {
  const q = String(req.query.q || '');
  const results = await searchDeadlockPlayers(q);
  res.json({ results });
});

app.get('/api/games/deadlock/player/:accountId', async (req, res) => {
  try {
    const profile = await getDeadlockPlayerProfile(String(req.params.accountId || ''), {
      name: typeof req.query.name === 'string' ? req.query.name : undefined,
      avatar: typeof req.query.avatar === 'string' ? req.query.avatar : undefined,
      provider: typeof req.query.provider === 'string' ? req.query.provider : undefined,
      forceRefresh: req.query.refresh === '1',
    });
    res.json(profile);
  } catch (err) {
    sendApiError(res, err, 'Falha ao consultar perfil na Deadlock API');
  }
});

app.get('/api/games/deadlock/match/:matchId', async (req, res) => {
  try {
    const accountId = typeof req.query.accountId === 'string' ? req.query.accountId : undefined;
    const details = await getDeadlockMatchDetails(String(req.params.matchId || ''), accountId);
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
    app.use(express.static(distDir, { maxAge: '1h' }));
    app.get('*', (_req, res) => {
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
