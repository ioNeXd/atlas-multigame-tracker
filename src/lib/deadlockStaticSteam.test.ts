import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeDeadlockAccountId,
  selectBestSteamSearchHit,
  steamAccountIdToProfileUrl,
} from './analytics';
import {
  clearGameApiCache,
  getDeadlockPlayerProfile,
  searchDeadlockPlayers,
} from './gameApiEngine';
import { probeAllUpstreamApis } from './apiDiagnostics';
import { isBrowserCorsHost, shouldUseStaticClientFirst } from './runtimeMode';

/**
 * Helper to execute an async test body inside a simulated static browser runtime
 * (equivalent to GitHub Pages `VITE_STATIC_MODE=true`), with a strict `fetch` spy
 * that FAILS immediately if any CORS-blocked Steam host is requested.
 */
async function withStaticBrowserFetchMock(
  handler: (url: string, init?: RequestInit) => Response | Promise<Response>,
  fn: (requestedUrls: string[]) => Promise<void>
): Promise<void> {
  const globalObj = globalThis as unknown as Record<string, unknown>;
  const prevWindow = globalObj.window;
  const prevFetch = globalThis.fetch;
  const requestedUrls: string[] = [];

  globalObj.window = {
    location: { origin: 'https://atlas.github.io', pathname: '/atlas/' },
  };
  clearGameApiCache();

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    requestedUrls.push(urlStr);
    const host = new URL(urlStr).hostname.toLowerCase();
    // Hard invariant: static browser mode MUST NEVER call non-CORS Steam endpoints directly
    if (host === 'steamcommunity.com' || host === 'api.steampowered.com' || host === 'store.steampowered.com') {
      throw new Error(`CORS violation in static mode: attempted direct fetch to blocked host ${host}`);
    }
    return handler(urlStr, init);
  }) as typeof fetch;

  try {
    await fn(requestedUrls);
  } finally {
    clearGameApiCache();
    globalThis.fetch = prevFetch;
    if (prevWindow === undefined) {
      Reflect.deleteProperty(globalObj, 'window');
    } else {
      globalObj.window = prevWindow;
    }
  }
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

test('Static Deadlock Steam ID normalization handles Steam64, Steam3, Steam2, AccountID32, URLs, and rejects vanity text', () => {
  // Known conversion: 76561198755877615 - 76561197960265728 = 795611887
  assert.equal(normalizeDeadlockAccountId('76561198755877615'), '795611887');
  assert.equal(normalizeDeadlockAccountId('795611887'), '795611887');
  assert.equal(normalizeDeadlockAccountId('[U:1:795611887]'), '795611887');
  assert.equal(normalizeDeadlockAccountId('steam:795611887'), '795611887');
  assert.equal(
    normalizeDeadlockAccountId('https://steamcommunity.com/profiles/76561198755877615/'),
    '795611887'
  );
  // Steam2 format: STEAM_0:1:397805943 -> 397805943 * 2 + 1 = 795611887
  assert.equal(normalizeDeadlockAccountId('STEAM_0:1:397805943'), '795611887');
  assert.equal(normalizeDeadlockAccountId('STEAM_1:0:26039975'), '52079950');

  // Vanity handles and custom URLs return null so searchDeadlockPlayers resolves via steam-search
  assert.equal(normalizeDeadlockAccountId('MikaelS'), null);
  assert.equal(normalizeDeadlockAccountId('https://steamcommunity.com/id/mikaels/'), null);
  assert.equal(normalizeDeadlockAccountId(''), null);

  // Canonical Steam profile URL reconstruction
  assert.equal(
    steamAccountIdToProfileUrl('795611887'),
    'https://steamcommunity.com/profiles/76561198755877615/'
  );

  // Runtime CORS invariants for GitHub Pages static mode
  assert.equal(shouldUseStaticClientFirst({ staticMode: 'true' }), true);
  assert.equal(isBrowserCorsHost('api.deadlock-api.com'), true);
  assert.equal(isBrowserCorsHost('steamcommunity.com'), false);
  assert.equal(isBrowserCorsHost('api.steampowered.com'), false);
});

test('Static-mode searchDeadlockPlayers resolves Steam64/Steam3/Steam2 via Deadlock API fallback without touching blocked Steam XML', async () => {
  await withStaticBrowserFetchMock(
    (url) => {
      if (url.includes('/v1/players/steam?account_ids=795611887')) {
        return jsonResponse([
          {
            account_id: 795611887,
            personaname: 'BrioneDL',
            avatarfull: 'https://avatars.steamstatic.com/brione_full.jpg',
            profileurl: 'https://steamcommunity.com/profiles/76561198755877615/',
          },
        ]);
      }
      if (url.includes('/v1/players/steam-search?search_query=')) {
        return jsonResponse([]);
      }
      return jsonResponse({}, 404);
    },
    async (requestedUrls) => {
      const hitsFromSteam64 = await searchDeadlockPlayers('76561198755877615');
      assert.equal(hitsFromSteam64.length, 1);
      assert.equal(hitsFromSteam64[0].id, '795611887');
      assert.equal(hitsFromSteam64[0].displayName, 'BrioneDL');
      assert.equal(hitsFromSteam64[0].avatarUrl, 'https://avatars.steamstatic.com/brione_full.jpg');
      assert.ok(
        requestedUrls.some((u) => u.startsWith('https://api.deadlock-api.com/v1/players/steam?account_ids=795611887')),
        'Must resolve numeric Steam64 via Deadlock API batch Steam endpoint in static mode'
      );
      assert.ok(
        requestedUrls.every((u) => !u.includes('steamcommunity.com')),
        'Must never call CORS-blocked steamcommunity.com XML in static browser mode'
      );

      // Verify Steam2 format resolves identically
      clearGameApiCache();
      const hitsFromSteam2 = await searchDeadlockPlayers('STEAM_0:1:397805943');
      assert.equal(hitsFromSteam2[0]?.id, '795611887');
      assert.equal(hitsFromSteam2[0]?.displayName, 'BrioneDL');
    }
  );
});

test('Static-mode searchDeadlockPlayers falls back cleanly to /v1/players/steam-search when batch cache misses or vanity name is searched', async () => {
  await withStaticBrowserFetchMock(
    (url) => {
      if (url.includes('/v1/players/steam?account_ids=')) {
        // Simulate uncached numeric ID in /v1/players/steam
        return jsonResponse([]);
      }
      if (url.includes('/v1/players/steam-search?search_query=MikaelS')) {
        return jsonResponse([
          {
            account_id: 999111,
            personaname: 'MikaelS_Fan',
            avatarfull: 'https://avatars.steamstatic.com/fan.jpg',
          },
          {
            account_id: 12345678,
            personaname: 'MikaelS',
            avatarfull: 'https://avatars.steamstatic.com/mikaels_full.jpg',
            profileurl: 'https://steamcommunity.com/id/mikaels/',
          },
        ]);
      }
      if (url.includes('/v1/players/steam-search?search_query=76561198012345678')) {
        return jsonResponse([
          {
            account_id: 52079950,
            personaname: 'FallbackPlayer',
            avatarfull: 'https://avatars.steamstatic.com/fallback.jpg',
          },
        ]);
      }
      return jsonResponse([]);
    },
    async (requestedUrls) => {
      // 1. Vanity persona lookup
      const vanityHits = await searchDeadlockPlayers('MikaelS');
      assert.equal(vanityHits.length, 2);
      const best = selectBestSteamSearchHit(vanityHits, 'MikaelS');
      assert.ok(best, 'Exact vanity match must be selected over substring fan account');
      assert.equal(best.id, '12345678');
      assert.equal(best.displayName, 'MikaelS');

      // 2. Numeric Steam64 fallback when /v1/players/steam misses -> /v1/players/steam-search recovers
      const fallbackHits = await searchDeadlockPlayers('76561198012345678');
      assert.equal(fallbackHits.length, 1);
      assert.equal(fallbackHits[0].id, '52079950');
      assert.equal(fallbackHits[0].displayName, 'FallbackPlayer');
      assert.ok(
        requestedUrls.every((u) => !u.includes('steamcommunity.com') && !u.includes('api.steampowered.com'))
      );
    }
  );
});

test('Static-mode getDeadlockPlayerProfile syncs full profile from Steam64 with zero CORS-blocked Steam calls', async () => {
  const nowSec = Math.floor(Date.now() / 1000);
  await withStaticBrowserFetchMock(
    (url) => {
      if (url.includes('/v1/assets/heroes')) {
        return jsonResponse([
          {
            id: 1,
            name: 'Infernus',
            class_name: 'hero_inferno',
            player_selectable: true,
            disabled: false,
            in_development: false,
            complexity: 1,
            images: { icon_hero_card_webp: 'https://assets-bucket.deadlock-api.com/infernus.webp' },
            starting_stats: { max_health: { value: 650 }, max_move_speed: { value: 6.7 } },
          },
        ]);
      }
      if (url.includes('/v1/assets/items/by-type/upgrade')) {
        return jsonResponse([
          {
            id: 101,
            name: 'Active Reload',
            class_name: 'upgrade_active_reload',
            type: 'upgrade',
            item_slot_type: 'weapon',
            item_tier: 2,
            cost: 1600,
            shopable: true,
            shop_image_webp: 'https://assets-bucket.deadlock-api.com/item101.webp',
          },
        ]);
      }
      if (url.includes('/v1/assets/map')) return jsonResponse({ radius: 10752, images: {} });
      if (url.includes('/v1/patches')) return jsonResponse([]);
      if (url.includes('/v1/assets/ranks')) {
        return jsonResponse([{ tier: 8, name: 'Phantom', images: { small_webp: 'https://assets-bucket.deadlock-api.com/rank8.webp' } }]);
      }
      if (url.includes('/v1/leaderboard/')) return jsonResponse({ entries: [] });
      if (url.includes('/v1/matches/active')) return jsonResponse([]);
      if (url.includes('/v1/analytics/hero-stats')) return jsonResponse([]);
      if (url.includes('/v1/analytics/item-stats')) return jsonResponse([]);
      if (url.includes('/v1/analytics/hero-counter-stats')) return jsonResponse([]);
      if (url.includes('/v1/analytics/hero-synergy-stats')) return jsonResponse([]);
      if (url.includes('/v1/players/795611887/hero-stats')) {
        return jsonResponse([
          {
            hero_id: 1,
            matches_played: 10,
            wins: 7,
            kills: 80,
            deaths: 30,
            assists: 70,
            time_played: 18000,
          },
        ]);
      }
      if (url.includes('/v1/players/795611887/match-history')) {
        return jsonResponse([
          {
            match_id: 555001,
            hero_id: 1,
            start_time: nowSec - 3600,
            match_duration_s: 1920,
            player_team: 0,
            match_result: 0,
            player_kills: 9,
            player_deaths: 3,
            player_assists: 8,
            net_worth: 38500,
            last_hits: 145,
            denies: 14,
          },
        ]);
      }
      if (url.includes('/v1/players/795611887/rank')) return jsonResponse({ badge_level: 83 });
      if (url.includes('/v1/players/795611887/region')) return jsonResponse({ region_mode: 'SAmerica' });
      if (url.includes('/v1/players/795611887/mate-stats')) return jsonResponse([]);
      if (url.includes('/v1/players/795611887/enemy-stats')) return jsonResponse([]);
      if (url.includes('/v1/matches/555001/metadata')) return jsonResponse({ match_info: null });
      if (url.includes('/v1/players/steam?account_ids=')) {
        return jsonResponse([
          {
            account_id: 795611887,
            personaname: 'BrioneStaticVerified',
            avatarfull: 'https://avatars.steamstatic.com/verified_full.jpg',
          },
        ]);
      }
      return jsonResponse([]);
    },
    async (requestedUrls) => {
      const profile = await getDeadlockPlayerProfile('76561198755877615', {
        provider: 'deadlock_api',
        forceRefresh: true,
      });

      assert.equal(profile.gameId, 'deadlock');
      assert.equal(profile.identifier, 'steam:795611887');
      assert.equal(profile.displayName, 'BrioneStaticVerified');
      assert.equal(profile.totalMatches, 10);
      assert.equal(profile.wins, 7);
      assert.equal(profile.winRate, 70);
      assert.equal(profile.matches.length, 1);
      assert.equal(profile.matches[0].playerCharacter, 'Infernus');
      assert.equal(profile.matches[0].result, 'win');
      assert.ok(
        requestedUrls.every((u) => !u.includes('steamcommunity.com') && !u.includes('api.steampowered.com')),
        'Static-mode Deadlock profile sync must strictly avoid CORS-blocked Steam endpoints'
      );
    }
  );
});

test('Static-mode API diagnostics probes CORS-open APIs directly and reports Steam as cors-fallback without network errors', async () => {
  await withStaticBrowserFetchMock(
    () => jsonResponse({ ok: true }, 200),
    async (requestedUrls) => {
      const report = await probeAllUpstreamApis('static-browser');
      assert.equal(report.mode, 'static-browser');
      assert.equal(report.totalApis, 5);
      assert.equal(report.operationalCount, 4);
      assert.equal(report.fallbackCount, 1);
      assert.equal(report.offlineCount, 0);
      assert.equal(report.overallStatus, 'operational');

      const steamRow = report.results.find((r) => r.id === 'steam_valve');
      assert.ok(steamRow);
      assert.equal(steamRow.status, 'cors-fallback');
      assert.equal(steamRow.corsOpen, false);
      assert.ok(
        requestedUrls.every((u) => !u.includes('api.steampowered.com')),
        'Static diagnostics must never attempt CORS-blocked Steam Web API fetch'
      );
    }
  );
});
