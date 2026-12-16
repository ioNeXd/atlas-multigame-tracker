import test from 'node:test';
import assert from 'node:assert/strict';
import { ATLAS_VERSION, ATLAS_VERSION_LABEL } from './version';
import {
  isBrowserCorsHost,
  isJsonContentType,
  resolveApiEndpointUrl,
  resolveStaticAssetUrl,
  shouldUseStaticClientFirst,
} from './runtimeMode';
import {
  buildDiagnosticsReport,
  classifyApiProbeHealth,
} from './apiDiagnostics';
import {
  TRANSLATION_KEYS,
  REGISTERED_LOCALES,
  generateLocaleFileSource,
  getLocaleCompletion,
  translate,
} from '../i18n';
import {
  aggregateLinkedAccountMetrics,
  applyPerspectiveToTierEntry,
  buildAccountScopedMatches,
  buildCatalogItemMap,
  buildGameAccountIdentifier,
  buildLocalPlayerProfile,
  buildMatchMultiSeriesTimeline,
  buildOpggProfileUrl,
  coalesceInFlight,
  createBoundedTtlCache,
  parseOpggChampionMetaDetail,
  parseOpggLadderPayload,
  pickNextUnlinkedGameId,
  splitRiotIdInput,
  calculateKda,
  calculatePerMinute,
  calculateWinrate,
  classifyAbilityShape,
  classifyDeadlockShopTier,
  classifyLolShopGroup,
  comparePrincipalWithFriends,
  computeAdaptiveSharpnessKernel,
  computeBoomerangGeometry,
  computeContrastRatio,
  computeCrossGameComparison,
  computeCurvedArcGeometry,
  computeDeadlockLevelStats,
  computeMatchComparativeStats,
  computePlayerPlayHabits,
  computeProfileSummary,
  computeRealWinrateTrend,
  computeRosterTiers,
  computeSquareStageSize,
  computeTrueLineHalfWidthPct,
  computeTrueMapRadiusPct,
  computeVectorLineGeometry,
  computeZoomedTooltipPosition,
  detectTurningPoints,
  estimateRankPercentile,
  evaluateDraftMatchup,
  extractPatchStatChanges,
  filterMatchesByDaysWindow,
  formatDuration,
  formatLolPublicPatch,
  formatPlaytimeHours,
  getAbilityShapeMeta,
  getDefaultProviderIdForGame,
  getProfileSyncCacheKey,
  getRankEmblemUrl,
  getSupportedGamesSummary,
  inferLolChampionLanes,
  isProfileSyncedWithProvider,
  isSyntheticSteamDisplayName,
  mapZScoreToTier,
  mergeEnrichedMatches,
  mergePaginatedMatches,
  DEADLOCK_MAP_DIAMETER_METERS,
  normalizeDeadlockAccountId,
  normalizeLolRegionToOpgg,
  normalizeProviderId,
  opggRegionToRiotCode,
  paginateItems,
  parseLolPlayerQuery,
  parseOpggSummonerHtml,
  parseOpggV3GamesPayload,
  parsePatchBalanceChanges,
  parseSteamCommunityProfileXml,
  partitionMatchParticipants,
  selectBestSteamSearchHit,
  selectMatchesNeedingHydration,
  shouldCacheDeadlockCatalog,
  projectDeadlockObjectivePosition,
  projectDeadlockWorldCoords,
  rankApiProviders,
  resolveAccessibleThemeColors,
  resolveDeadlockAbilityMapRange,
  resolveHeroTips,
  resolveLolAbilityMapRange,
  resolveOfficialAbilityShape,
  resolveParticipantItem,
  resolvePreferredDisplayName,
  steamAccountIdToProfileUrl,
  translateLolTierToPtBr,
} from './analytics';
import {
  PROFILE_COOKIE_NAME,
  createDefaultProfile,
  decodeProfileSyncHash,
  encodeProfileSyncHash,
  normalizeCookieProfile,
  parseProfileCookie,
  readCookieFromString,
  serializeProfileCookie,
} from './cookieStore';
import { BUILTIN_GAMES } from './gameRegistry';
import type { CookieProfile } from './types';

function createSampleMultiProfile(): CookieProfile {
  return normalizeCookieProfile({
    version: 2,
    themeMode: 'dark',
    preferredApis: {
      lol: 'riot-ddragon',
      deadlock: 'deadlock-api',
    },
    activeProfileId: 'profile-main',
    profiles: [
      {
        id: 'profile-main',
        name: 'PlayerOne (Meu Perfil)',
        role: 'main',
        createdAt: '2026-01-01T14:00:00Z',
        linkedAccounts: [
          {
            id: 'acc-lol-1',
            gameId: 'lol',
            gameName: 'League of Legends',
            identifier: 'PlayerOne#BR1',
            platform: 'Riot ID',
            region: 'BR1',
            rankLabel: 'Diamante II',
            lpOrRating: '64 PDL',
            winRate: 56.4,
            avgKda: 3.42,
            recentMatchesCount: 48,
            hoursPlayed30d: 34.5,
            addedAt: '2026-01-01T14:00:00Z',
          },
          {
            id: 'acc-dl-1',
            gameId: 'deadlock',
            gameName: 'Deadlock',
            identifier: 'steam:player_one',
            platform: 'Steam',
            region: 'SA-East',
            rankLabel: 'Phantom IV',
            lpOrRating: '2.185 MMR',
            winRate: 55.2,
            avgKda: 3.25,
            recentMatchesCount: 38,
            hoursPlayed30d: 26.8,
            addedAt: '2026-01-02T18:30:00Z',
          },
        ],
      },
      {
        id: 'profile-friend-1',
        name: 'FriendOne (Squad)',
        role: 'friend',
        createdAt: '2026-01-03T12:00:00Z',
        linkedAccounts: [
          {
            id: 'acc-friend-lol-1',
            gameId: 'lol',
            gameName: 'League of Legends',
            identifier: 'FriendOne#BR1',
            platform: 'Riot ID',
            region: 'BR1',
            rankLabel: 'Esmeralda I',
            lpOrRating: '42 PDL',
            winRate: 52.8,
            avgKda: 2.95,
            recentMatchesCount: 42,
            hoursPlayed30d: 28.0,
            addedAt: '2026-01-03T12:00:00Z',
          },
          {
            id: 'acc-friend-dl-1',
            gameId: 'deadlock',
            gameName: 'Deadlock',
            identifier: 'steam:friend_one',
            platform: 'Steam',
            region: 'SA-East',
            rankLabel: 'Oracle V',
            lpOrRating: '1.940 MMR',
            winRate: 53.6,
            avgKda: 3.04,
            recentMatchesCount: 31,
            hoursPlayed30d: 21.4,
            addedAt: '2026-01-03T12:15:00Z',
          },
        ],
      },
    ],
  });
}

test('calculateKda handles normal deaths and zero-death perfect games', () => {
  assert.equal(calculateKda(10, 2, 8), 9);
  assert.equal(calculateKda(7, 0, 5), 12);
  assert.equal(calculateKda(0, 4, 0), 0);
});

test('calculateWinrate and calculatePerMinute guard against zero division', () => {
  assert.equal(calculateWinrate(0, 0), 0);
  assert.equal(calculateWinrate(11, 20), 55);
  assert.equal(calculatePerMinute(15000, 1800), 500);
  assert.equal(calculatePerMinute(1000, 0), 0);
  assert.equal(formatDuration(1894), '31:34');
});

test('rankApiProviders deterministically selects the optimal keyless official API per game', () => {
  const lolRanked = rankApiProviders(BUILTIN_GAMES.lol.apiProviders);
  assert.equal(lolRanked.length, 3);
  assert.equal(lolRanked[0].id, 'riot_ddragon');
  assert.equal(lolRanked[0].isRecommended, true);
  assert.equal(lolRanked[1].isRecommended, false);
  assert.ok(lolRanked[0].rankScore > lolRanked[1].rankScore);

  const dlRanked = rankApiProviders(BUILTIN_GAMES.deadlock.apiProviders);
  assert.equal(dlRanked[0].id, 'deadlock_api');
  assert.equal(dlRanked[0].isRecommended, true);
});

test('applyPerspectiveToTierEntry preserves raw API metrics for neutral providers and never invents fake offsets', () => {
  const baseEntry = BUILTIN_GAMES.lol.tierList[0];
  for (const provider of [
    ...BUILTIN_GAMES.lol.apiProviders,
    ...BUILTIN_GAMES.deadlock.apiProviders,
  ]) {
    assert.equal(provider.winrateOffset, 0);
    assert.equal(provider.pickrateMultiplier, 1);
    assert.equal(provider.kdaMultiplier, 1);
    const unchanged = applyPerspectiveToTierEntry(baseEntry, provider);
    assert.equal(unchanged.winRate, baseEntry.winRate);
    assert.equal(unchanged.pickRate, baseEntry.pickRate);
    assert.equal(unchanged.kda, baseEntry.kda);
  }
});

test('cookie serialization and portable PC <-> Mobile #sync= hash roundtrip cleanly', () => {
  const emptyDefault = createDefaultProfile();
  assert.equal(emptyDefault.profiles?.length, 0);
  assert.equal(emptyDefault.linkedAccounts.length, 0);
  assert.equal(emptyDefault.activeProfileId, undefined);

  const emptyRestored = parseProfileCookie(serializeProfileCookie(emptyDefault));
  assert.ok(emptyRestored);
  assert.equal(emptyRestored.profiles?.length, 0);
  assert.equal(emptyRestored.linkedAccounts.length, 0);

  const profile = createSampleMultiProfile();
  profile.themeMode = 'light';
  profile.preferredApis.lol = 'community_dragon';

  const serialized = serializeProfileCookie(profile);
  const fakeHeader = `other=123; ${PROFILE_COOKIE_NAME}=${serialized}; foo=bar`;
  const extracted = readCookieFromString(fakeHeader, PROFILE_COOKIE_NAME);
  assert.ok(extracted);

  const restored = parseProfileCookie(extracted);
  assert.ok(restored);
  assert.equal(restored.themeMode, 'light');
  assert.equal(restored.preferredApis?.lol, 'community_dragon');
  assert.equal(restored.linkedAccounts?.length, 2);
  assert.equal(restored.linkedAccounts?.[0].identifier, 'PlayerOne#BR1');

  // Verify portable URL hash encoding/decoding
  const hash = encodeProfileSyncHash(profile);
  assert.ok(hash.startsWith('#sync='));
  const decodedHash = decodeProfileSyncHash(hash);
  assert.ok(decodedHash);
  assert.equal(decodedHash.themeMode, 'light');
  assert.equal(decodedHash.linkedAccounts?.length, 2);
  assert.equal(decodedHash.preferredApis?.lol, 'community_dragon');
});

test('computeMatchComparativeStats computes Individual vs Team vs Match shares and rank accurately', () => {
  const lolMatch = BUILTIN_GAMES.lol.matches[0];
  const dmgStats = computeMatchComparativeStats(lolMatch.participants, 'damageToHeroes');
  assert.equal(dmgStats.totalPlayers, 10);
  assert.equal(dmgStats.rankInMatch, 1);
  assert.ok(dmgStats.teamSharePct > 20 && dmgStats.teamSharePct < 45);
  assert.ok(dmgStats.matchSharePct > 10 && dmgStats.matchSharePct < 25);
  assert.ok(dmgStats.playerValue > dmgStats.teamAvg);

  const dlMatch = BUILTIN_GAMES.deadlock.matches[0];
  const soulStats = computeMatchComparativeStats(dlMatch.participants, 'resourceTotal');
  assert.equal(soulStats.totalPlayers, 12);
  assert.ok(soulStats.teamTotal > 0 && soulStats.enemyTotal > 0);
});

test('detectTurningPoints identifies top resource swings in match timeline', () => {
  const swings = detectTurningPoints(BUILTIN_GAMES.lol.matches[0].timeline, 'Ouro');
  assert.ok(swings.length >= 1 && swings.length <= 3);
  assert.equal(swings[swings.length - 1].direction, 'surge');
});

test('evaluateDraftMatchup computes win probability, counter advantage, and counter recommendations', () => {
  const roster = BUILTIN_GAMES.lol.tierList;
  const allies = [roster[0], roster[1]];
  const enemies = [roster[2], roster[3]];
  const result = evaluateDraftMatchup(allies, enemies, roster);

  assert.ok(result.allyWinProbability >= 28 && result.allyWinProbability <= 72);
  assert.equal(result.recommendedCounters.length, 4);
  for (const rec of result.recommendedCounters) {
    assert.ok(!allies.some((a) => a.id === rec.id));
    assert.ok(!enemies.some((e) => e.id === rec.id));
  }
});

test('resolveAccessibleThemeColors enforces WCAG AA contrast on custom game surfaces', () => {
  const lolDark = resolveAccessibleThemeColors(
    BUILTIN_GAMES.lol.theme.accent,
    true,
    BUILTIN_GAMES.lol.theme.dark.canvas
  );
  assert.ok(lolDark.contrastOnCanvas >= 4.5, `Expected >= 4.5, got ${lolDark.contrastOnCanvas}`);

  const dlLight = resolveAccessibleThemeColors(
    BUILTIN_GAMES.deadlock.theme.accent,
    false,
    BUILTIN_GAMES.deadlock.theme.light.canvas
  );
  assert.ok(dlLight.contrastOnCanvas >= 4.5, `Expected >= 4.5, got ${dlLight.contrastOnCanvas}`);

  assert.ok(computeContrastRatio('#FFFFFF', '#0B0F17') > 15);
});

test('aggregateLinkedAccountMetrics aggregates weighted winrate across LoL and Deadlock', () => {
  const profile = createSampleMultiProfile();
  const summary = aggregateLinkedAccountMetrics(profile.linkedAccounts, {
    lol: BUILTIN_GAMES.lol.matches,
    deadlock: BUILTIN_GAMES.deadlock.matches,
  });

  assert.equal(summary.totalAccounts, 2);
  assert.equal(
    summary.totalMatchesTracked,
    profile.linkedAccounts.reduce((s, a) => s + a.recentMatchesCount, 0)
  );
  assert.ok(summary.weightedWinRate > 54 && summary.weightedWinRate < 58);
  assert.ok(summary.avgDamagePerMin > 900);
});

test('computeRosterTiers maps S+ through F tiers using Bayesian-smoothed composite Z-scores', () => {
  assert.equal(mapZScoreToTier(1.5), 'S+');
  assert.equal(mapZScoreToTier(0.85), 'S');
  assert.equal(mapZScoreToTier(0.3), 'A');
  assert.equal(mapZScoreToTier(-0.1), 'B');
  assert.equal(mapZScoreToTier(-0.6), 'C');
  assert.equal(mapZScoreToTier(-1.1), 'D');
  assert.equal(mapZScoreToTier(-1.7), 'F');

  const computed = computeRosterTiers([
    { id: 'meta_king', winRate: 56.5, pickRate: 18.0, kda: 3.9, matchesSampled: 50000 },
    { id: 'strong', winRate: 53.2, pickRate: 12.0, kda: 3.2, matchesSampled: 40000 },
    { id: 'solid', winRate: 51.0, pickRate: 8.5, kda: 2.8, matchesSampled: 35000 },
    { id: 'average', winRate: 49.8, pickRate: 6.0, kda: 2.5, matchesSampled: 30000 },
    { id: 'weak', winRate: 46.8, pickRate: 3.0, kda: 2.1, matchesSampled: 25000 },
    { id: 'bottom', winRate: 43.2, pickRate: 1.2, kda: 1.6, matchesSampled: 25000 },
    { id: 'tiny_sample', winRate: 64.0, pickRate: 0.4, kda: 2.5, matchesSampled: 10 },
  ]);

  assert.equal(computed.meta_king.tier, 'S+');
  assert.equal(computed.bottom.tier, 'F');
  assert.ok(computed.meta_king.tierScore > computed.strong.tierScore);
  assert.ok(computed.tiny_sample.bayesianWinRate < 51, 'Tiny samples should shrink toward 50%');
});

test('buildMatchMultiSeriesTimeline produces individual curves for every player in Meu Time and Ambos os Times', () => {
  const lolMatch = BUILTIN_GAMES.lol.matches[0];
  const allLoL = buildMatchMultiSeriesTimeline(lolMatch, 'damageToHeroes', 'match');
  assert.equal(allLoL.playerSeries.length, 10);
  assert.ok(allLoL.rows.length >= 6);
  const lastRow = allLoL.rows[allLoL.rows.length - 1];
  for (const ps of allLoL.playerSeries) {
    assert.equal(lastRow[ps.key], ps.finalValue);
  }
  assert.ok(typeof lastRow.mediaTime === 'number' && lastRow.mediaTime > 0);
  assert.ok(typeof lastRow.mediaInimiga === 'number' && lastRow.mediaInimiga > 0);

  const teamLoL = buildMatchMultiSeriesTimeline(lolMatch, 'damageToHeroes', 'team');
  assert.equal(teamLoL.playerSeries.length, 5);

  const dlMatch = BUILTIN_GAMES.deadlock.matches[0];
  const allDl = buildMatchMultiSeriesTimeline(dlMatch, 'resourceTotal', 'match');
  assert.equal(allDl.playerSeries.length, 12);
});

test('computePlayerPlayHabits computes peak playing window, active session duration, and 4 period buckets', () => {
  assert.equal(formatPlaytimeHours(2700), '45min');
  assert.equal(formatPlaytimeHours(9000), '2h 30m');

  // Create two 2-match evening sessions (20:00 + 20:35 on day 1; 21:00 + 21:40 on day 2)
  const day1 = new Date(2026, 11, 1, 20, 0, 0).getTime();
  const day2 = new Date(2026, 11, 2, 21, 0, 0).getTime();
  const habits = computePlayerPlayHabits([
    { startTimestampMs: day1, durationSeconds: 1800 },
    { startTimestampMs: day1 + 35 * 60 * 1000, durationSeconds: 1800 },
    { startTimestampMs: day2, durationSeconds: 1800 },
    { startTimestampMs: day2 + 40 * 60 * 1000, durationSeconds: 1800 },
  ]);

  assert.equal(habits.activityBuckets.length, 4);
  const nightBucket = habits.activityBuckets.find((b) => b.label === 'Noite');
  assert.equal(nightBucket?.sharePct, 100);
  assert.ok(habits.avgActiveSessionMinutes >= 60 && habits.avgActiveSessionMinutes <= 80);
  assert.ok(/19h|20h|21h/.test(habits.peakHoursLabel));
});

test('buildLocalPlayerProfile returns strictly honest linked-account snapshot with zero synthetic sessions or fake matches', () => {
  const profile = createSampleMultiProfile();
  const lolAcc = profile.linkedAccounts[0];
  const built = buildLocalPlayerProfile(
    lolAcc,
    BUILTIN_GAMES.lol,
    null,
    BUILTIN_GAMES.lol.apiProviders[0]
  );

  assert.equal(built.gameId, 'lol');
  assert.equal(built.displayName, 'PlayerOne#BR1');
  assert.deepEqual(built.matches, []);
  assert.deepEqual(built.topHeroes, []);
  assert.deepEqual(built.performanceSeries, []);
  assert.equal(built.avgActiveSessionMinutes, 0);
  assert.ok(built.rankImageUrl?.includes('ranked-mini-crests/diamond.svg'));
});

test('getRankEmblemUrl resolves official Riot CommunityDragon and Valve Deadlock rank crests', () => {
  assert.equal(
    getRankEmblemUrl('lol', 'Diamante II'),
    'https://raw.communitydragon.org/latest/plugins/rcp-fe-lol-static-assets/global/default/images/ranked-mini-crests/diamond.svg'
  );
  assert.equal(
    getRankEmblemUrl('lol', 'Desafiante'),
    'https://raw.communitydragon.org/latest/plugins/rcp-fe-lol-static-assets/global/default/images/ranked-mini-crests/challenger.svg'
  );
  assert.equal(
    getRankEmblemUrl('deadlock', 'Phantom IV'),
    'https://api.deadlock-api.com/v1/assets/ranks/9/4/image'
  );
  assert.equal(
    getRankEmblemUrl('deadlock', 'Eternus 6'),
    'https://api.deadlock-api.com/v1/assets/ranks/11/6/image'
  );
  assert.equal(getRankEmblemUrl('lol', 'Unranked'), null);
});

test('steamAccountIdToProfileUrl converts Steam3 account IDs and Steam64 IDs to direct profile URLs', () => {
  assert.equal(
    steamAccountIdToProfileUrl('123456'),
    'https://steamcommunity.com/profiles/76561197960389184/'
  );
  assert.equal(
    steamAccountIdToProfileUrl('steam:76561198000000001'),
    'https://steamcommunity.com/profiles/76561198000000001/'
  );
  assert.equal(
    steamAccountIdToProfileUrl('https://steamcommunity.com/id/testplayer'),
    'https://steamcommunity.com/id/testplayer'
  );
  assert.equal(steamAccountIdToProfileUrl('PlayerOne#BR1'), null);
});

test('computeDeadlockLevelStats scales HP, melee, bullet damage, and spirit power across Boon levels 1..35', () => {
  const base = {
    hp: 600,
    hpPerLevel: 40,
    lightMelee: 60,
    heavyMelee: 116,
    meleePerLevel: 2,
    bulletDmgPerLevel: 0.5,
    baseBulletDamage: 12,
    spiritPowerPerLevel: 1.5,
    bulletResistPerLevel: 0.4,
    spiritResistPerLevel: 0.3,
    moveSpeed: 7.1,
    sprintSpeed: 2.0,
    stamina: 3,
  };
  const lv1 = computeDeadlockLevelStats(base, 1);
  assert.equal(lv1.hp, 600);
  assert.equal(lv1.bulletDamageBonus, 0);
  assert.equal(lv1.bulletDamageTotal, 12);

  const lv15 = computeDeadlockLevelStats(base, 15);
  assert.equal(lv15.hp, 600 + 40 * 14);
  assert.equal(lv15.lightMelee, 60 + 2 * 14);
  assert.equal(lv15.bulletDamageBonus, 7);
  assert.equal(lv15.bulletDamageTotal, 19);
  assert.equal(lv15.spiritPowerBonus, 21);

  const clamped = computeDeadlockLevelStats(base, 99);
  assert.equal(clamped.level, 35);
});

test('parsePatchBalanceChanges separates Buffs, Nerfs, Adjustments, and System notes cleanly', () => {
  const parsed = parsePatchBalanceChanges(
    [
      'Ahri: Base damage increased from 40 to 50',
      'Haze: Bullet dance cooldown increased from 90 to 110',
      'Viktor: Damage increased but mana cost also increased',
      'Mid Boss respawn timer reduced by 15 seconds',
    ],
    ['Ahri', 'Haze', 'Viktor']
  );

  assert.equal(parsed.buffs.length, 1);
  assert.equal(parsed.buffs[0].target, 'Ahri');
  assert.equal(parsed.nerfs.length, 1);
  assert.equal(parsed.nerfs[0].target, 'Haze');
  assert.equal(parsed.adjustments.length, 1);
  assert.equal(parsed.adjustments[0].target, 'Viktor');
  assert.equal(parsed.systemChanges.length, 1);
});

test('inferLolChampionLanes returns official multi-lane mappings and graceful role fallbacks', () => {
  assert.deepEqual(inferLolChampionLanes('Ahri', ['Mago']), ['Meio']);
  assert.deepEqual(inferLolChampionLanes('Lux', ['Mago', 'Suporte']), ['Suporte', 'Meio']);
  assert.deepEqual(inferLolChampionLanes('LeeSin', ['Lutador']), ['Selva']);
  assert.deepEqual(inferLolChampionLanes('FutureChamp', ['Atirador']), ['Atirador']);
});

test('getSupportedGamesSummary dynamically summarizes all registered games without hardcoding', () => {
  const games = Object.values(BUILTIN_GAMES);
  const profile = createSampleMultiProfile();
  const summary = getSupportedGamesSummary(games, profile.linkedAccounts);
  assert.equal(summary.totalGames, games.length);
  assert.equal(summary.perGame.length, games.length);
  assert.equal(summary.totalLinkedAccounts, profile.linkedAccounts.length);
  assert.ok(summary.totalPublicApis >= 4);
});

test('classifyAbilityShape distinguishes Line, Dash, Cone, and Area abilities across PT-BR and EN', () => {
  assert.equal(
    classifyAbilityShape('Ímpeto Espiritual', 'Ahri avança para frente e dispara essência.'),
    'dash'
  );
  assert.equal(
    classifyAbilityShape('Orbe da Ilusão', 'Lança um projétil em linha reta que causa dano.'),
    'line'
  );
  assert.equal(
    classifyAbilityShape('Sopro Flamejante', 'Dispara fogo em cone à frente.'),
    'cone'
  );
  assert.equal(
    classifyAbilityShape('Tempestade Arcana', 'Cria uma zona de explosão em área ao redor.'),
    'area'
  );
  assert.equal(classifyAbilityShape('Ataque Básico', 'Dispara flecha', true), 'area');
  assert.equal(getAbilityShapeMeta('dash').label, 'Investida');
  assert.equal(getAbilityShapeMeta('line').label, 'Linha Reta');
});

test('estimateRankPercentile maps official LoL and Deadlock ladder ranks to accurate top % standings', () => {
  const d2 = estimateRankPercentile('lol', 'Diamante II');
  assert.equal(d2.topPercent, 2.4);
  assert.equal(d2.betterThanPercent, 97.6);
  assert.equal(d2.ladderTierLabel, 'Alto Elo');

  const chall = estimateRankPercentile('lol', 'Desafiante');
  assert.ok(chall.topPercent < 0.2);
  assert.equal(chall.ladderTierLabel, 'Elite Global');

  const phantom4 = estimateRankPercentile('deadlock', 'Phantom IV');
  assert.ok(phantom4.topPercent > 4 && phantom4.topPercent < 7);
  assert.ok(phantom4.betterThanPercent > 93);

  const eternus6 = estimateRankPercentile('deadlock', 'Eternus VI');
  assert.ok(eternus6.topPercent < 0.5);
});

test('computeCrossGameComparison computes hours share, damage, economy/giro, and % advantage between games', () => {
  const games = Object.values(BUILTIN_GAMES);
  const profile = createSampleMultiProfile();
  const res = computeCrossGameComparison(games, profile.linkedAccounts, {
    lol: BUILTIN_GAMES.lol.matches,
    deadlock: BUILTIN_GAMES.deadlock.matches,
  });

  assert.equal(res.perGame.length, 2);
  assert.ok(res.totalHours30d > 50);
  const hoursShareSum = res.perGame.reduce((s, g) => s + g.hoursSharePct, 0);
  assert.ok(hoursShareSum >= 99.5 && hoursShareSum <= 100.5);
  assert.ok(res.avgDamagePerMin > 800);
  assert.ok(res.avgEconomyPerMin > 500);
  assert.equal(res.bestRankGameId, 'lol');
  assert.equal(res.comparisons.length, 1);
  assert.ok(res.comparisons[0].rankingBetterByPct > 0);
  assert.ok(res.comparisons[0].headline.includes('League of Legends'));
  assert.ok(res.recentForm.length >= 2);
});

test('parsePatchBalanceChanges supports multi-line hero headers and filters Steam boilerplate', () => {
  const lines = [
    'Deadlock - Minor Update - 11-29-2026 - Steam News',
    'store.steampowered.com',
    'Haze:',
    '- Bullet Dance damage increased from 12 to 15',
    '- Smoke Bomb cooldown increased from 25s to 30s',
    'General Changes:',
    '- Medium Haunts bounty increased from 71 to 85',
  ];
  const parsed = parsePatchBalanceChanges(lines, ['Haze', 'Abrams', 'Kelvin']);
  assert.equal(parsed.buffs.length, 1);
  assert.equal(parsed.buffs[0].target, 'Haze');
  assert.equal(parsed.nerfs.length, 1);
  assert.equal(parsed.nerfs[0].target, 'Haze');
  assert.equal(parsed.systemChanges.length, 1);
  assert.ok(!parsed.systemChanges.some((s) => s.includes('store.steampowered.com')));
});

test('resolveHeroTips works across any game in registry and fills missing official tips', () => {
  // Future game with zero official API tips
  const genericTips = resolveHeroTips(
    { id: 'valorant', name: 'Valorant', resourceUnit: 'Créditos' },
    {
      name: 'Jett',
      role: 'Duelista',
      functions: ['Assassino'],
      winRate: 51.2,
      synergies: ['Sova', 'Omen'],
      counters: ['Cypher', 'Killjoy'],
    },
    null
  );
  assert.equal(genericTips.hasOfficialTips, false);
  assert.ok(genericTips.allyTips.length >= 1);
  assert.ok(genericTips.enemyTips.length >= 2);
  assert.ok(genericTips.allyTips.some((t) => t.includes('Sova')));
  assert.ok(genericTips.enemyTips.some((t) => t.includes('Cypher')));

  // Official tips preserved when delivered by API
  const officialTips = resolveHeroTips(
    { id: 'lol', name: 'League of Legends', resourceUnit: 'Ouro' },
    {
      name: 'Ahri',
      role: 'Meio',
      functions: ['Mago'],
      winRate: 51.8,
      synergies: [],
      counters: [],
    },
    {
      gameId: 'lol',
      id: 'Ahri',
      assetKey: 'Ahri',
      name: 'Ahri',
      title: 'A Raposa de Nove Caudas',
      primaryFunction: 'Mago',
      functions: ['Mago'],
      lore: '',
      allyTips: [
        'Use Encanto para preparar seus combos de dano explosivo.',
        'Ative Ímpeto Espiritual para reposicionar durante lutas.',
      ],
      enemyTips: [
        'Fique atrás das tropas para bloquear o Encanto da Ahri.',
        'Puna Ahri quando a ultimate estiver em tempo de recarga.',
      ],
      portraitUrl: '',
      splashUrl: '',
      gallery: [],
      baseStats: {},
      abilities: [],
      builds: [],
      counters: [],
      synergies: [],
      sourceLabel: 'Riot',
      patch: '16.24',
    }
  );
  assert.equal(officialTips.hasOfficialTips, true);
  assert.equal(officialTips.allyTips.length, 2);
  assert.equal(officialTips.enemyTips.length, 2);
  assert.ok(officialTips.allyTips[0].includes('Encanto'));
});

test('buildCatalogItemMap & resolveParticipantItem resolve real item icons across LoL and Deadlock', () => {
  const map = buildCatalogItemMap([
    {
      id: '3078',
      name: 'Força da Trindade',
      cost: 3333,
      category: 'Dano / Combate',
      summary: 'Lâmina Arcana',
      tags: ['Damage'],
      iconUrl: 'https://ddragon.leagueoflegends.com/cdn/16.24.1/img/item/3078.png',
    },
    {
      id: '1549111',
      name: 'Balas de Tesla',
      cost: 3200,
      category: 'Arma',
      summary: 'Dispara raios em cadeia',
      tags: ['Arma'],
      iconUrl: 'https://assets-bucket.deadlock-api.com/assets-api-res/images/items/weapon/tesla_bullets_psd.webp',
    },
    {
      id: '9881223',
      name: 'Velocidade Duradoura',
      cost: 1600,
      category: 'Vitalidade',
      summary: 'Resistência a lentidão',
      tags: ['Vitalidade'],
      iconUrl: 'https://assets-bucket.deadlock-api.com/assets-api-res/images/items/vitality/upgrade_enduring_speed.webp',
    },
  ]);

  // Exact numeric Riot officialId match
  const lolHit = resolveParticipantItem({ name: 'Força da Trindade', officialId: '3078' }, map);
  assert.equal(lolHit.catalogItem?.id, '3078');
  assert.ok(lolHit.iconUrl?.includes('/3078.png'));

  // Deadlock iconUrl slug match via officialId (even when PT-BR name differs slightly)
  const dlSlugHit = resolveParticipantItem({ name: 'Balas Tesla', officialId: 'tesla_bullets' }, map);
  assert.equal(dlSlugHit.catalogItem?.id, '1549111');
  assert.ok(dlSlugHit.iconUrl?.includes('tesla_bullets'));

  // Deadlock abbreviated PT-BR alias match ("Vel. Duradoura" -> "Velocidade Duradoura")
  const dlAliasHit = resolveParticipantItem({ name: 'Vel. Duradoura' }, map);
  assert.equal(dlAliasHit.catalogItem?.id, '9881223');
  assert.ok(dlAliasHit.iconUrl?.includes('enduring_speed'));
});

test('multi-profile cookie serialization, v1 legacy migration, and principal enforcement', () => {
  const cleanDefaults = createDefaultProfile();
  assert.equal(cleanDefaults.profiles?.length, 0);
  assert.equal(cleanDefaults.linkedAccounts.length, 0);

  const sampleMulti = createSampleMultiProfile();
  assert.ok(sampleMulti.profiles && sampleMulti.profiles.length >= 2);
  assert.equal(sampleMulti.profiles.filter((p) => p.role === 'main').length, 1);

  const serialized = serializeProfileCookie(sampleMulti);
  assert.ok(serialized.length < 3900);
  const parsed = parseProfileCookie(serialized);
  assert.ok(parsed?.profiles && parsed.profiles.length >= 2);
  assert.equal(parsed?.activeProfileId, sampleMulti.activeProfileId);

  // Legacy v1 cookie without `profiles` array migrates seamlessly into a single main profile
  const migrated = normalizeCookieProfile({
    themeMode: 'light',
    linkedAccounts: [
      {
        id: 'legacy-1',
        gameId: 'lol',
        gameName: 'League of Legends',
        identifier: 'LegacyPlayer#BR1',
        platform: 'Riot ID',
        region: 'BR1',
        rankLabel: 'Ouro II',
        lpOrRating: '30 PDL',
        winRate: 52.4,
        avgKda: 2.9,
        hoursPlayed30d: 18,
        recentMatchesCount: 20,
        addedAt: '2026-01-01T00:00:00Z',
      },
    ],
  });
  assert.equal(migrated.profiles?.length, 1);
  assert.equal(migrated.profiles?.[0].role, 'main');
  assert.equal(migrated.linkedAccounts[0].identifier, 'LegacyPlayer#BR1');
});

test('computeProfileSummary and comparePrincipalWithFriends calculate exact deltas and rankings', () => {
  const profile = createSampleMultiProfile();
  const normalized = normalizeCookieProfile(profile);
  const comparison = comparePrincipalWithFriends(
    normalized.profiles ?? [],
    Object.values(BUILTIN_GAMES)
  );

  assert.ok(comparison.principal);
  assert.equal(comparison.principal.role, 'main');
  assert.ok(comparison.principal.winRate > 50);
  assert.ok(comparison.principal.avgKda > 2.5);
  assert.equal(comparison.friends.length, 1);

  const friendDelta = comparison.friends[0];
  assert.equal(friendDelta.friend.role, 'friend');
  assert.ok(typeof friendDelta.winrateDeltaPp === 'number');
  assert.ok(typeof friendDelta.kdaDeltaPct === 'number');
  assert.ok(typeof friendDelta.overallDeltaPct === 'number');
  assert.ok(friendDelta.verdictLabel.length > 5);

  const emptySummary = computeProfileSummary({
    id: 'empty',
    name: 'Vazio',
    role: 'friend',
    linkedAccounts: [],
    createdAt: '2026-01-01T00:00:00Z',
  });
  assert.equal(emptySummary.accountsCount, 0);
  assert.equal(emptySummary.winRate, 0);
});

test('filterMatchesByDaysWindow filters matches accurately across 7d, 14d, and 30d windows', () => {
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const baseMatch = BUILTIN_GAMES.lol.matches[0];
  const sample = [
    { ...baseMatch, id: 'm1', timestampMs: now - 2 * dayMs },
    { ...baseMatch, id: 'm2', timestampMs: now - 10 * dayMs },
    { ...baseMatch, id: 'm3', timestampMs: now - 22 * dayMs },
    { ...baseMatch, id: 'm4', timestampMs: now - 45 * dayMs },
  ];

  assert.equal(filterMatchesByDaysWindow(sample, 7, now).length, 1);
  assert.equal(filterMatchesByDaysWindow(sample, 14, now).length, 2);
  assert.equal(filterMatchesByDaysWindow(sample, 30, now).length, 3);
});

test('resolveOfficialAbilityShape fixes Lee Sin Q and maps curated LoL & Deadlock abilities accurately', () => {
  assert.equal(
    resolveOfficialAbilityShape(
      'Lee Sin',
      'Q',
      'Onda Sônica / Ataque Ressonante',
      'Dispara onda sônica e pode reconjurar para avançar ao inimigo.'
    ),
    'line'
  );
  assert.equal(resolveOfficialAbilityShape('Lee Sin', 'W', 'Proteger', 'Avança até aliado.'), 'dash');
  assert.equal(resolveOfficialAbilityShape('Lee Sin', 'E', 'Tempestade', 'Atinge o chão em área.'), 'area');
  assert.equal(resolveOfficialAbilityShape('Lee Sin', 'R', 'Fúria do Dragão', 'Chuta o alvo em linha reta.'), 'line');
  assert.equal(resolveOfficialAbilityShape('Lux', 'Q', 'Ligação da Luz', 'Dispara esfera de luz.'), 'line');
  assert.equal(resolveOfficialAbilityShape('Infernus', '2', 'Flame Dash', 'Deixa rastro de fogo.'), 'dash');
  assert.equal(resolveOfficialAbilityShape('Caitlyn', 'AA', 'Ataque Básico', '', true), 'area');
});

test('computeTrueMapRadiusPct computes true-to-game Summoner Rift (14870u) and Midtown (546.2m) radii', () => {
  // Exact Valve Source 2 Midtown diameter: 2 * 10752 / 39.3700787 = 546.2m
  assert.equal(DEADLOCK_MAP_DIAMETER_METERS, 546.2);
  // LoL Turret: 775 / 14870 * 100 = 5.21%
  assert.equal(computeTrueMapRadiusPct(775, 'units'), 5.21);
  // LoL Caitlyn AA: 650 / 14870 * 100 = 4.37%
  assert.equal(computeTrueMapRadiusPct(650, 'units'), 4.37);
  // Deadlock Guardian (npc_boss_tier1 sight_range_players 1338.58 HU = 34m): 34 / 546.2 * 100 = 6.22%
  assert.equal(computeTrueMapRadiusPct(34, 'meters'), 6.22);
  // Deadlock Walker (laser/rockets 35m): 35 / 546.2 * 100 = 6.41%
  assert.equal(computeTrueMapRadiusPct(35, 'meters'), 6.41);
  // Deadlock Patron (laser 30m): 30 / 546.2 * 100 = 5.49%
  assert.equal(computeTrueMapRadiusPct(30, 'meters'), 5.49);
  // Clamps very small values cleanly
  assert.equal(computeTrueMapRadiusPct(5, 'units'), 0.85);
});

test('extractPatchStatChanges parses EN/PT-BR before -> after stats and computes directional deltas', () => {
  const en = extractPatchStatChanges('Base Damage increased from 40 to 50; Cooldown reduced from 18s to 15s');
  assert.equal(en.length, 2);
  assert.equal(en[0].before, '40');
  assert.equal(en[0].after, '50');
  assert.equal(en[0].deltaLabel, '+10');
  assert.equal(en[0].direction, 'buff');
  assert.equal(en[1].before, '18s');
  assert.equal(en[1].after, '15s');
  assert.equal(en[1].deltaLabel, '-3s');
  assert.equal(en[1].direction, 'buff');

  const pt = extractPatchStatChanges('Armadura base reduzida de 36 para 33; Recarga da Ultimate aumentada de 90s para 100s');
  assert.equal(pt.length, 2);
  assert.equal(pt[0].before, '36');
  assert.equal(pt[0].after, '33');
  assert.equal(pt[0].direction, 'nerf');
  assert.equal(pt[1].direction, 'nerf');

  const arrow = extractPatchStatChanges('Dano base do W: 60/105/150 → 70/115/160');
  assert.equal(arrow.length, 1);
  assert.equal(arrow[0].before, '60/105/150');
  assert.equal(arrow[0].after, '70/115/160');
  assert.equal(arrow[0].direction, 'buff');

  const compound = extractPatchStatChanges(
    'Aumento de dano base de 64 para 67 e redução de recarga do Q de 7s para 6s.'
  );
  assert.equal(compound.length, 2);
  assert.equal(compound[0].statLabel, 'Dano base');
  assert.equal(compound[0].deltaLabel, '+3');
  assert.equal(compound[1].statLabel, 'Recarga do Q');
  assert.equal(compound[1].deltaLabel, '-1s');
  assert.equal(compound[1].direction, 'buff');
});

test('computeZoomedTooltipPosition projects map coordinates accurately across zoom and pan', () => {
  // At zoom=1, pan=0, center stays center and places above
  const c = computeZoomedTooltipPosition(50, 50, 1, 0, 0);
  assert.equal(c.leftPct, 50);
  assert.equal(c.topPct, 50);
  assert.equal(c.placement, 'above');
  assert.equal(c.visible, true);

  // Near top edge flips placement to below so tooltip is never clipped
  const topObj = computeZoomedTooltipPosition(50, 10, 1, 0, 0);
  assert.equal(topObj.placement, 'below');
  assert.equal(topObj.topPct, 10);

  // At zoom=2, mapX=60 projects to 50 + (60-50)*2 = 70%
  const zoomed = computeZoomedTooltipPosition(60, 60, 2, -5, 5);
  assert.equal(zoomed.leftPct, 65);
  assert.equal(zoomed.topPct, 75);
});

test('classifyLolShopGroup and classifyDeadlockShopTier categorize items into official in-game shop tiers', () => {
  assert.equal(
    classifyLolShopGroup({ id: '1', name: 'Lâmina de Doran', cost: 450, category: 'Dano', iconUrl: '', summary: '', tags: ['Lane'] }),
    'starter'
  );
  assert.equal(
    classifyLolShopGroup({ id: '1036', name: 'Espada Longa', cost: 350, category: 'Dano', iconUrl: '', summary: '', tags: ['Damage', 'Lane'], intoIds: ['3133'] }),
    'basic'
  );
  assert.equal(
    classifyLolShopGroup({ id: '2', name: 'Grevas do Berserker', cost: 1100, category: 'Botas', iconUrl: '', summary: '', tags: ['Boots'] }),
    'boots'
  );
  assert.equal(
    classifyLolShopGroup({ id: '3', name: 'Poção de Vida', cost: 50, category: 'Consumível', iconUrl: '', summary: '', tags: ['Consumable'] }),
    'consumables'
  );
  assert.equal(
    classifyLolShopGroup({ id: '4', name: 'Gume do Infinito', cost: 3600, category: 'Crítico', iconUrl: '', summary: '', tags: ['CriticalStrike'], fromIds: ['1038'] }),
    'legendary'
  );
  assert.equal(
    classifyLolShopGroup({ id: '1082', name: 'Lacre Sombrio', cost: 350, category: 'AP', iconUrl: '', summary: '', tags: ['Health', 'SpellDamage', 'Lane'], intoIds: ['3041'] }),
    'starter'
  );
  assert.equal(
    classifyLolShopGroup({ id: '1038', name: 'Espada G. p. C.', cost: 1300, category: 'Dano', iconUrl: '', summary: '', tags: ['Damage'], intoIds: ['3031'] }),
    'basic'
  );
  assert.equal(
    classifyLolShopGroup({ id: '1058', name: 'Bastão Desnecessariamente Grande', cost: 1200, category: 'AP', iconUrl: '', summary: '', tags: ['SpellDamage'], intoIds: ['3089'] }),
    'basic'
  );
  assert.equal(
    classifyLolShopGroup({ id: '1037', name: 'Picareta', cost: 875, category: 'Dano', iconUrl: '', summary: '', tags: ['Damage'], intoIds: ['3031'] }),
    'basic'
  );
  assert.equal(
    classifyLolShopGroup({ id: '3172', name: 'Grevas Bélicas', cost: 1100, category: 'Botas', iconUrl: '', summary: '', tags: ['AttackSpeed', 'NonbootsMovement'], fromIds: ['3006'] }),
    'boots'
  );
  assert.equal(
    classifyLolShopGroup({ id: '3877', name: 'Canção de Sangue', cost: 400, category: 'Utilidade', iconUrl: '', summary: '', tags: ['Vision', 'GoldPer'], fromIds: ['3867'] }),
    'legendary'
  );
  assert.equal(
    classifyLolShopGroup({ id: '5', name: 'Fulgor', cost: 900, category: 'Dano', iconUrl: '', summary: '', tags: ['AbilityHaste'], fromIds: ['2022'], intoIds: ['3078'] }),
    'epic'
  );

  assert.equal(
    classifyDeadlockShopTier({ id: 'dl1', name: 'Basic Mag', cost: 800, category: 'Arma', iconUrl: '', summary: '', tags: [] }),
    1
  );
  assert.equal(
    classifyDeadlockShopTier({ id: 'dl2', name: 'Active Reload', cost: 1600, category: 'Arma', iconUrl: '', summary: '', tags: [] }),
    2
  );
  assert.equal(
    classifyDeadlockShopTier({ id: 'dl3', name: 'Tesla Bullets', cost: 3200, category: 'Arma', iconUrl: '', summary: '', tags: [] }),
    3
  );
  assert.equal(
    classifyDeadlockShopTier({ id: 'dl4', name: 'Ricochet', cost: 6400, category: 'Arma', iconUrl: '', summary: '', tags: [] }),
    4
  );
});

test('formatLolPublicPatch converts Riot Data Dragon 16.24.1 into public patch 26.24 while keeping legacy and >=25 versions intact', () => {
  assert.equal(formatLolPublicPatch('16.24.1'), '26.24');
  assert.equal(formatLolPublicPatch('16.23.1'), '26.23');
  assert.equal(formatLolPublicPatch('15.10.1'), '25.10');
  assert.equal(formatLolPublicPatch('26.24.1'), '26.24');
  assert.equal(formatLolPublicPatch('14.23.1'), '14.23');
});

test('projectDeadlockObjectivePosition and projectDeadlockWorldCoords preserve exact Valve Build 6711+ positions', () => {
  // Patrons: +15% X, +4% Y -> exact 180-deg symmetry around (50, 50)
  const southPatron = projectDeadlockObjectivePosition('team0_core', 0.2905, 0.92);
  const northPatron = projectDeadlockObjectivePosition('team1_core', 0.4095, 0);
  assert.deepEqual(southPatron, { x: 44.05, y: 96 });
  assert.deepEqual(northPatron, { x: 55.95, y: 4 });
  assert.equal(Number((southPatron.x + northPatron.x).toFixed(2)), 100);
  assert.equal(Number((southPatron.y + northPatron.y).toFixed(2)), 100);

  // Patron Phase 1 / Base Courtyard: +5% X, +5% Y
  const southTitan = projectDeadlockObjectivePosition('team0_titan', 0.3905, 0.8236);
  const northTitan = projectDeadlockObjectivePosition('team1_titan', 0.5095, 0.0757);
  assert.deepEqual(southTitan, { x: 44.05, y: 87.36 });
  assert.deepEqual(northTitan, { x: 55.95, y: 12.57 });

  // Walkers keep exact Build 6711+ arena centers (zero zipline distortion)
  assert.deepEqual(projectDeadlockObjectivePosition('team0_tier2_1', 0.1583, 0.6702), { x: 20.83, y: 72.02 });
  assert.deepEqual(projectDeadlockObjectivePosition('team0_tier2_4', 0.7117, 0.6853), { x: 76.17, y: 73.53 });
  assert.deepEqual(projectDeadlockObjectivePosition('team1_tier2_4', 0.7497, 0.2279), { x: 79.97, y: 27.79 });

  // World Hammer units -> 0..100% minimap projection (verified against Valve soul_urn_pads)
  assert.deepEqual(projectDeadlockWorldCoords(0, 0), { x: 50, y: 50 });
  assert.deepEqual(projectDeadlockWorldCoords(-6592, -8), { x: 19.35, y: 50.04 });
  assert.deepEqual(projectDeadlockWorldCoords(6304, -96), { x: 79.32, y: 50.45 });
});

test('computeRosterTiers applies LoL BanRate/PBI when useBanRate is enabled and pure WR/log(PR)/KDA for Deadlock', () => {
  const lolRoster = [
    { id: 'op-banned', winRate: 53.2, pickRate: 9.0, banRate: 38.0, kda: 3.1, matchesSampled: 35000 },
    { id: 'same-no-ban', winRate: 53.2, pickRate: 9.0, banRate: 1.0, kda: 3.1, matchesSampled: 35000 },
    { id: 'mid-champ', winRate: 50.0, pickRate: 6.0, banRate: 5.0, kda: 2.6, matchesSampled: 30000 },
    { id: 'weak-champ', winRate: 46.2, pickRate: 2.5, banRate: 0.6, kda: 2.0, matchesSampled: 25000 },
  ];
  const lolTiers = computeRosterTiers(lolRoster, { useBanRate: true });
  assert.ok(
    lolTiers['op-banned'].tierScore > lolTiers['same-no-ban'].tierScore,
    'High ban rate + above-average WR must lift LoL tierScore'
  );

  // Deadlock explicitly ignores banRate even if provided
  const dlTiers = computeRosterTiers(lolRoster, { useBanRate: false });
  assert.equal(dlTiers['op-banned'].tierScore, dlTiers['same-no-ban'].tierScore);
});

test('buildAccountScopedMatches strictly uses real fetched livePlayerProfiles and never fabricates synthetic matches', () => {
  const games = Object.values(BUILTIN_GAMES);
  const state = createSampleMultiProfile();
  const profiles = state.profiles ?? [];
  const mainProfile = profiles[0];
  const friendProfile = profiles[1];
  assert.ok(mainProfile && friendProfile);

  // Without livePlayerProfiles, MUST return empty match lists (zero synthetic jitter or hardcoded game.matches)
  const unsyncedMain = buildAccountScopedMatches(games, mainProfile.linkedAccounts, undefined, mainProfile.id);
  assert.deepEqual(unsyncedMain.lol, []);
  assert.deepEqual(unsyncedMain.deadlock, []);

  // With distinct real fetched matches per profile, Sequência recente reflects each profile's real games
  const makeLiveProfile = (
    accId: string,
    gameId: string,
    results: Array<'win' | 'loss'>
  ) => ({
    ...buildLocalPlayerProfile(
      mainProfile.linkedAccounts[0],
      BUILTIN_GAMES[gameId as 'lol' | 'deadlock'],
      null,
      BUILTIN_GAMES[gameId as 'lol' | 'deadlock'].apiProviders[0]
    ),
    gameId,
    matches: results.map((result, idx) => ({
      ...BUILTIN_GAMES[gameId as 'lol' | 'deadlock'].matches[0],
      id: `${accId}-real-${idx}`,
      result,
      timestampMs: Date.now() - idx * 3600_000,
      isLiveApiMatch: true,
    })),
  });

  const mainLiveMap = {
    [mainProfile.linkedAccounts[0].id]: makeLiveProfile('main-lol', 'lol', ['win', 'win', 'loss', 'win']),
    [mainProfile.linkedAccounts[1].id]: makeLiveProfile('main-dl', 'deadlock', ['win', 'loss', 'win', 'win']),
  };
  const friendLiveMap = {
    [friendProfile.linkedAccounts[0].id]: makeLiveProfile('friend-lol', 'lol', ['loss', 'loss', 'win', 'loss']),
    [friendProfile.linkedAccounts[1].id]: makeLiveProfile('friend-dl', 'deadlock', ['loss', 'win', 'loss', 'loss']),
  };

  const mainMatches = buildAccountScopedMatches(games, mainProfile.linkedAccounts, undefined, mainProfile.id, mainLiveMap);
  const friendMatches = buildAccountScopedMatches(games, friendProfile.linkedAccounts, undefined, friendProfile.id, friendLiveMap);

  const mainComp = computeCrossGameComparison(games, mainProfile.linkedAccounts, mainMatches);
  const friendComp = computeCrossGameComparison(games, friendProfile.linkedAccounts, friendMatches);

  assert.equal(mainComp.recentForm.length, 8);
  assert.equal(friendComp.recentForm.length, 8);
  assert.notEqual(mainComp.recentForm.join(''), friendComp.recentForm.join(''));

  // If a profile only links Deadlock (no LoL account), LoL matches must NEVER leak into recentForm or matchesByGame
  const dlOnlyAccounts = mainProfile.linkedAccounts.filter((a) => a.gameId === 'deadlock');
  const dlOnlyMatches = buildAccountScopedMatches(games, dlOnlyAccounts, undefined, 'dl-only-profile', mainLiveMap);
  assert.equal(dlOnlyMatches.lol, undefined);
  assert.equal(dlOnlyMatches.deadlock?.length, 4);
  const dlComp = computeCrossGameComparison(games, dlOnlyAccounts, dlOnlyMatches);
  assert.equal(dlComp.perGame.length, 1);
  assert.equal(dlComp.perGame[0].gameId, 'deadlock');
  assert.equal(dlComp.recentForm.length, 4);
});

test('Atlas exposes semantic version v0.8.13 and modular i18n registry with 100% EN & PT-BR coverage', () => {
  assert.equal(ATLAS_VERSION, '0.8.13');
  assert.equal(ATLAS_VERSION_LABEL, 'v0.8.13');

  const codes = REGISTERED_LOCALES.map((l) => l.code);
  assert.ok(codes.includes('pt-BR'));
  assert.ok(codes.includes('en'));

  for (const locale of REGISTERED_LOCALES) {
    const completion = getLocaleCompletion(locale);
    assert.equal(
      completion.percent,
      100,
      `Built-in locale ${locale.code} must have 100% translation coverage`
    );
    assert.equal(completion.translated, TRANSLATION_KEYS.length);
  }

  // Exact translation, interpolation & live custom draft override
  assert.equal(translate('en', 'sidebar.games'), 'Games');
  assert.equal(translate('pt-BR', 'sidebar.games'), 'Jogos');
  assert.equal(
    translate('en', 'hub.manageAccountsBtn', { count: 2 }),
    'Manage Accounts (2)'
  );
  assert.equal(
    translate('pt-BR', 'hub.manageAccountsBtn', { count: 2 }),
    'Gerenciar Contas (2)'
  );
  assert.equal(
    translate('en', 'map.title', undefined, { 'map.title': 'Tablero Táctico' }),
    'Tablero Táctico'
  );

  // Contributor single-file generator outputs valid TS containing every key
  const generated = generateLocaleFileSource(
    {
      code: 'es',
      name: 'Spanish',
      nativeName: 'Español',
      flagCode: 'es',
      author: 'Community',
    },
    { 'map.title': 'Tablero Táctico' }
  );
  assert.ok(generated.includes("code: 'es'"));
  assert.ok(generated.includes("'map.title': 'Tablero Táctico'"));
  assert.ok(generated.includes("export const esLocale: LocaleDefinition"));
});

test('splitRiotIdInput, buildGameAccountIdentifier, and pickNextUnlinkedGameId power icon-based multi-game linking without manual Elo', () => {
  assert.deepEqual(splitRiotIdInput('Faker#KR1', 'BR1'), { gameName: 'Faker', tagLine: 'KR1' });
  assert.deepEqual(splitRiotIdInput('Brione', '#BR1'), { gameName: 'Brione', tagLine: 'BR1' });

  const lolOk = buildGameAccountIdentifier('lol', { gameName: 'Brione', tagLine: '#BR1' });
  assert.deepEqual(lolOk, { ok: true, identifier: 'Brione#BR1' });

  const lolMissingTag = buildGameAccountIdentifier('lol', { gameName: 'Brione', tagLine: '' });
  assert.equal(lolMissingTag.ok, false);

  const dlOk = buildGameAccountIdentifier('deadlock', { identifier: '76561198012345678' });
  assert.deepEqual(dlOk, { ok: true, identifier: '76561198012345678' });

  // After linking LoL, automatically advance selection to unlinked Deadlock
  assert.equal(pickNextUnlinkedGameId(['lol', 'deadlock'], ['lol'], 'lol'), 'deadlock');
  // Once all games are linked, keep current game selected
  assert.equal(pickNextUnlinkedGameId(['lol', 'deadlock'], ['lol', 'deadlock'], 'deadlock'), 'deadlock');
});

test('runtimeMode resolves GitHub Pages subpaths, remote server origins, static-first detection, and CORS hosts', () => {
  // Static asset path resolution across root, GitHub Pages subpath, and relative ./ builds
  assert.equal(resolveStaticAssetUrl('maps/lol-rift.json', '/'), '/maps/lol-rift.json');
  assert.equal(resolveStaticAssetUrl('/maps/lol-rift.json', '/atlas/'), '/atlas/maps/lol-rift.json');
  assert.equal(resolveStaticAssetUrl('maps/deadlock-surface.json', './'), './maps/deadlock-surface.json');
  assert.equal(resolveStaticAssetUrl('maps/deadlock-surface.json', '/atlas'), '/atlas/maps/deadlock-surface.json');

  // API endpoint resolution for same-origin Express vs remote Render/Cloud Run origin
  assert.equal(resolveApiEndpointUrl('/api/games/lol/catalog'), '/api/games/lol/catalog');
  assert.equal(
    resolveApiEndpointUrl('/api/games/lol/catalog', 'https://atlas.onrender.com/'),
    'https://atlas.onrender.com/api/games/lol/catalog'
  );

  // Static-first mode enabled on build:gh-pages unless an explicit remote API origin is provided
  assert.equal(shouldUseStaticClientFirst({ staticMode: 'true' }), true);
  assert.equal(shouldUseStaticClientFirst({ staticMode: 'false' }), false);
  assert.equal(shouldUseStaticClientFirst({}), false);
  assert.equal(
    shouldUseStaticClientFirst({ staticMode: 'true', apiBaseUrl: 'https://atlas.onrender.com' }),
    false
  );

  // JSON vs HTML 404 detection (prevents parsing static host HTML fallbacks as API JSON)
  assert.equal(isJsonContentType('application/json; charset=utf-8'), true);
  assert.equal(isJsonContentType('application/problem+json'), true);
  assert.equal(isJsonContentType('text/html; charset=utf-8'), false);
  assert.equal(isJsonContentType(null), false);

  // Browser CORS-safe public hosts vs server-only hosts
  assert.equal(isBrowserCorsHost('ddragon.leagueoflegends.com'), true);
  assert.equal(isBrowserCorsHost('raw.communitydragon.org'), true);
  assert.equal(isBrowserCorsHost('api.deadlock-api.com'), true);
  assert.equal(isBrowserCorsHost('api.steampowered.com'), false);
  assert.equal(isBrowserCorsHost('store.steampowered.com'), false);
});

test('paginateItems covers complete game rosters (173 LoL champions, 44 Deadlock heroes) with boundary clamping', () => {
  const lolRoster = Array.from({ length: 173 }, (_, i) => `Champ-${i + 1}`);
  const page1 = paginateItems(lolRoster, 1, 24);
  assert.equal(page1.totalItems, 173);
  assert.equal(page1.totalPages, 8);
  assert.equal(page1.items.length, 24);
  assert.equal(page1.startIndex, 0);
  assert.equal(page1.endIndex, 24);

  const lastPage = paginateItems(lolRoster, 99, 24);
  assert.equal(lastPage.page, 8);
  assert.equal(lastPage.items.length, 5);
  assert.equal(lastPage.startIndex, 168);
  assert.equal(lastPage.endIndex, 173);
  assert.equal(lastPage.items[4], 'Champ-173');

  const empty = paginateItems([], 2, 24);
  assert.equal(empty.page, 1);
  assert.equal(empty.totalPages, 1);
  assert.equal(empty.items.length, 0);
});

test('computeSquareStageSize locks tactical map stage to a 1:1 pixel square when drawers shrink width', () => {
  // Full viewport with no drawers open: height limits square side
  assert.equal(computeSquareStageSize(1180, 740, 240), 740);
  // Both left (300px) and right (336px) drawers open: width shrinks below height, stage stays strictly square
  assert.equal(computeSquareStageSize(544, 740, 240), 544);
  // Respects minimum stage floor on narrow viewports
  assert.equal(computeSquareStageSize(180, 500, 240), 240);
});

test('LoL and Deadlock Light Modes invert their dark game color identities (cool blue for LoL, warm amber-brown for Deadlock)', () => {
  const parseRgb = (hex: string) => ({
    r: parseInt(hex.slice(1, 3), 16),
    g: parseInt(hex.slice(3, 5), 16),
    b: parseInt(hex.slice(5, 7), 16),
  });

  const lolLight = parseRgb(BUILTIN_GAMES.lol.theme.light.canvas);
  const dlLight = parseRgb(BUILTIN_GAMES.deadlock.theme.light.canvas);

  // LoL light canvas must be cool blue-dominant (B > R) and bright
  assert.ok(lolLight.b > lolLight.r + 15, 'LoL light mode canvas should clearly lean cool Runeterra blue');
  assert.ok(lolLight.b > 220, 'LoL light mode canvas should remain light and readable');

  // Deadlock light canvas must be warm amber-brown (R > B) and bright
  assert.ok(dlLight.r > dlLight.b + 20, 'Deadlock light mode canvas should clearly lean warm amber-brown');
  assert.ok(dlLight.r > 220, 'Deadlock light mode canvas should remain light and readable');

  // Accessible accent contrast holds on both light game canvases
  const lolLightAccent = resolveAccessibleThemeColors(
    BUILTIN_GAMES.lol.theme.accent,
    false,
    BUILTIN_GAMES.lol.theme.light.canvas
  );
  const dlLightAccent = resolveAccessibleThemeColors(
    BUILTIN_GAMES.deadlock.theme.accent,
    false,
    BUILTIN_GAMES.deadlock.theme.light.canvas
  );
  assert.ok(computeContrastRatio(lolLightAccent.accent, BUILTIN_GAMES.lol.theme.light.canvas) >= 4.0);
  assert.ok(computeContrastRatio(dlLightAccent.accent, BUILTIN_GAMES.deadlock.theme.light.canvas) >= 4.0);
});

test('parseLolPlayerQuery & buildOpggProfileUrl handle custom tags like frostty#last and pasted OP.GG URLs', () => {
  // Custom Riot tag "#last" must NOT be mistaken for a server region
  const customTag = parseLolPlayerQuery('frostty#last');
  assert.deepEqual(customTag, {
    gameName: 'frostty',
    tagLine: 'last',
    hasExplicitTag: true,
    regionHint: undefined,
  });

  // Explicit region dropdown overrides cleanly
  const withExplicitRegion = parseLolPlayerQuery('frostty#last', 'BR1');
  assert.equal(withExplicitRegion?.regionHint, 'br');

  // Regional default tag "#KR1" still yields a helpful region hint
  const regionalTag = parseLolPlayerQuery('Hide on bush#KR1');
  assert.deepEqual(regionalTag, {
    gameName: 'Hide on bush',
    tagLine: 'KR1',
    hasExplicitTag: true,
    regionHint: 'kr',
  });

  // Pasted OP.GG URL extracts exact region, name, and tag
  const fromUrl = parseLolPlayerQuery('https://op.gg/lol/summoners/br/frostty-last');
  assert.deepEqual(fromUrl, {
    gameName: 'frostty',
    tagLine: 'last',
    hasExplicitTag: true,
    regionHint: 'br',
  });

  // Exact OP.GG profile URL builder & region normalizers
  assert.equal(
    buildOpggProfileUrl('BR1', 'frostty', 'last'),
    'https://op.gg/lol/summoners/br/frostty-last'
  );
  assert.equal(normalizeLolRegionToOpgg('last'), undefined);
  assert.equal(normalizeLolRegionToOpgg('BR1'), 'br');
  assert.equal(opggRegionToRiotCode('br'), 'BR1');
  assert.equal(translateLolTierToPtBr('platinum', '4'), 'Platina IV');
  assert.equal(translateLolTierToPtBr('CHALLENGER', '1'), 'Desafiante');
});

test('parseOpggSummonerHtml extracts authentic rank, LP, W/L, top champions, and recent matches', () => {
  const sampleHtml = `
    <html>
      <head>
        <meta name="description" content="frostty#last / Platinum 4 93 LP / 264Win 269Lose Win rate 50% / Draven - 89Win 74Lose Win rate 55%, Irelia - 38Win 30Lose Win rate 56%, Caitlyn - 28Win 15Lose Win rate 65%" />
        <script type="application/ld+json">
          {
            "@context": "https://schema.org",
            "@graph": [
              {
                "@type": "Person",
                "name": "frostty#last",
                "image": "https://opgg-static.akamaized.net/meta/images/profile_icons/profileIcon4076.jpg",
                "identifier": [
                  { "@type": "PropertyValue", "name": "region", "value": "br" },
                  { "@type": "PropertyValue", "name": "tagline", "value": "last" },
                  { "@type": "PropertyValue", "name": "puuid", "value": "puuid-frostty-123" }
                ]
              },
              {
                "@type": "Dataset",
                "description": "frostty#last current SOLORANKED rank is platinum 4 Division 4 93 LP with 264 wins, 269 losses, and a 50% win rate.",
                "dateModified": "2026-12-13T10:00:00Z"
              },
              {
                "@type": "ItemList",
                "itemListElement": [
                  {
                    "@type": "ListItem",
                    "position": 1,
                    "item": {
                      "@type": "PlayAction",
                      "startTime": "2026-12-13T08:15:00Z",
                      "additionalProperty": [
                        { "name": "matchId", "value": "BR1_3011223344" },
                        { "name": "queueType", "value": "SOLORANKED" },
                        { "name": "champion", "value": "Draven" },
                        { "name": "result", "value": "WIN" },
                        { "name": "kills", "value": 12 },
                        { "name": "deaths", "value": 4 },
                        { "name": "assists", "value": 8 },
                        { "name": "cs", "value": 241 },
                        { "name": "opScore", "value": 8.7 }
                      ]
                    }
                  }
                ]
              }
            ]
          }
        </script>
      </head>
    </html>
  `;

  const parsed = parseOpggSummonerHtml(sampleHtml, 'br', 'frostty', 'last');
  assert.ok(parsed);
  assert.equal(parsed.riotId, 'frostty#last');
  assert.equal(parsed.puuid, 'puuid-frostty-123');
  assert.equal(parsed.riotRegion, 'BR1');
  assert.equal(parsed.profileUrl, 'https://op.gg/lol/summoners/br/frostty-last');
  assert.equal(parsed.rankLabel, 'Platina IV');
  assert.equal(parsed.lp, 93);
  assert.equal(parsed.wins, 264);
  assert.equal(parsed.losses, 269);
  assert.equal(parsed.winRate, 50);
  assert.equal(parsed.topChampions.length, 3);
  assert.equal(parsed.topChampions[0].name, 'Draven');
  assert.equal(parsed.topChampions[0].wins, 89);
  assert.equal(parsed.recentMatches.length, 1);
  assert.equal(parsed.recentMatches[0].champion, 'Draven');
  assert.equal(parsed.recentMatches[0].result, 'win');
  assert.equal(parsed.recentMatches[0].kills, 12);
  assert.equal(parsed.recentMatches[0].cs, 241);
});

test('normalizeDeadlockAccountId and selectBestSteamSearchHit prevent mismatched player bindings', () => {
  // Steam3 plain & prefixed
  assert.equal(normalizeDeadlockAccountId('123456789'), '123456789');
  assert.equal(normalizeDeadlockAccountId('steam:98765432'), '98765432');
  // 17-digit Steam64 -> exact Steam3 conversion (76561197960265728 base)
  assert.equal(normalizeDeadlockAccountId('76561198083722517'), '123456789');
  // Non-numeric nickname returns null so caller searches safely
  assert.equal(normalizeDeadlockAccountId('frostty'), null);
  assert.equal(normalizeDeadlockAccountId(''), null);

  const hits = [
    { id: '111111', displayName: 'RandomPro' },
    { id: '222222', displayName: 'FrosttyBR' },
    { id: '333333', displayName: 'Frostty' },
  ];
  // Exact ID match wins
  assert.equal(selectBestSteamSearchHit(hits, '222222')?.id, '222222');
  // Exact case-insensitive display name wins over prefix
  assert.equal(selectBestSteamSearchHit(hits, 'frostty')?.id, '333333');
  // Prefix match works when no exact match exists
  assert.equal(selectBestSteamSearchHit(hits, 'frosttyb')?.id, '222222');
  // Unrelated query returns null instead of randomly binding hits[0]
  assert.equal(selectBestSteamSearchHit(hits, 'completely-different-user'), null);
});

test('strict real-player mode never leaks hardcoded game.matches or unrelated liveCatalog matches', () => {
  const games = Object.values(BUILTIN_GAMES);
  const sampleAccount = createSampleMultiProfile().linkedAccounts[0];

  // buildLocalPlayerProfile must NEVER populate matches from hardcoded game.matches
  const localBuilt = buildLocalPlayerProfile(
    sampleAccount,
    BUILTIN_GAMES.lol,
    null,
    BUILTIN_GAMES.lol.apiProviders[0]
  );
  assert.deepEqual(localBuilt.matches, []);

  // Passing livePlayerProfiles = {} (empty live map) must return empty matches rather than game.matches
  const strictEmpty = buildAccountScopedMatches(
    games,
    [sampleAccount],
    undefined,
    'main-profile',
    {}
  );
  assert.deepEqual(strictEmpty.lol, []);

  // Passing a live PlayerProfileData with real matches returns ONLY that player's fetched matches
  const realMatch = {
    ...BUILTIN_GAMES.lol.matches[0],
    id: 'BR1_REAL_FROSTTY_1',
    playerCharacter: 'Draven',
    isLiveApiMatch: true,
  };
  const strictPopulated = buildAccountScopedMatches(
    games,
    [sampleAccount],
    undefined,
    'main-profile',
    {
      [sampleAccount.id]: {
        ...localBuilt,
        matches: [realMatch],
      },
    }
  );
  assert.equal(strictPopulated.lol?.length, 1);
  assert.equal(strictPopulated.lol?.[0].id, 'BR1_REAL_FROSTTY_1');
  assert.equal(strictPopulated.lol?.[0].playerCharacter, 'Draven');
});

test('Steam persona name resolution never lets synthetic IDs overwrite real Steam names and parses Steam XML', () => {
  assert.equal(isSyntheticSteamDisplayName('795611887'), true);
  assert.equal(isSyntheticSteamDisplayName('Steam #795611887'), true);
  assert.equal(isSyntheticSteamDisplayName('Player_1887'), true);
  assert.equal(isSyntheticSteamDisplayName('Jogador #795611887'), true);
  assert.equal(isSyntheticSteamDisplayName('Shroud'), false);

  assert.equal(resolvePreferredDisplayName('Shroud', 'Steam #795611887', '795611887'), 'Shroud');
  assert.equal(resolvePreferredDisplayName(undefined, 'Shroud', '795611887'), 'Shroud');
  assert.equal(resolvePreferredDisplayName('Player_1234', '153072540', '153072540'), 'Player_1234');
  assert.equal(resolvePreferredDisplayName(undefined, 'Steam #153072540', '153072540'), 'Jogador #153072540');

  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
    <profile>
      <steamID64>76561198755877615</steamID64>
      <steamID><![CDATA[Shroud]]></steamID>
      <avatarFull><![CDATA[https://avatars.steamstatic.com/shroud_full.jpg]]></avatarFull>
    </profile>`;
  const parsedXml = parseSteamCommunityProfileXml(xml);
  assert.ok(parsedXml);
  assert.equal(parsedXml.personaname, 'Shroud');
  assert.equal(parsedXml.avatarUrl, 'https://avatars.steamstatic.com/shroud_full.jpg');
  assert.equal(parsedXml.profileUrl, 'https://steamcommunity.com/profiles/76561198755877615/');

  // Cookie serialization preserves displayName alongside numeric Steam3 identifier
  const profileWithDisplayName = normalizeCookieProfile({
    version: 2,
    themeMode: 'dark',
    preferredApis: {},
    activeProfileId: 'p1',
    profiles: [
      {
        id: 'p1',
        name: 'Shroud',
        role: 'main',
        createdAt: '2026-12-13T00:00:00Z',
        linkedAccounts: [
          {
            id: 'acc-dl-1',
            gameId: 'deadlock',
            gameName: 'Deadlock',
            identifier: '795611887',
            displayName: 'Shroud',
            platform: 'Steam',
            region: 'NAmerica',
            rankLabel: 'Eternus',
            lpOrRating: 'Badge 11',
            winRate: 56.4,
            avgKda: 3.12,
            recentMatchesCount: 30,
            hoursPlayed30d: 18.5,
            addedAt: '2026-12-13T00:00:00Z',
          },
        ],
      },
    ],
  });
  const encoded = serializeProfileCookie(profileWithDisplayName);
  const decoded = parseProfileCookie(encoded);
  assert.ok(decoded);
  assert.equal(decoded.linkedAccounts[0].identifier, '795611887');
  assert.equal(decoded.linkedAccounts[0].displayName, 'Shroud');
});

test('parseOpggV3GamesPayload extracts real LoL items, trinket, 10 participants, and frequent mates/enemies with pagination at 5/page', () => {
  const heroes = [
    { ...BUILTIN_GAMES.lol.tierList[0], id: 'draven', numericId: 119, name: 'Draven', assetKey: 'Draven', role: 'Atirador' },
    { ...BUILTIN_GAMES.lol.tierList[4], id: 'thresh', numericId: 412, name: 'Thresh', assetKey: 'Thresh', role: 'Suporte' },
    { ...BUILTIN_GAMES.lol.tierList[1], id: 'jinx', numericId: 222, name: 'Jinx', assetKey: 'Jinx', role: 'Atirador' },
  ];
  const catalogItems = [
    { id: '3031', name: 'Gume do Infinito', cost: 3600, category: 'Crítico', iconUrl: 'https://ddragon.leagueoflegends.com/cdn/16.24.1/img/item/3031.png', summary: 'Dano Crítico', tags: [] },
    { id: '3006', name: 'Grevas do Berserker', cost: 1100, category: 'Botas', iconUrl: 'https://ddragon.leagueoflegends.com/cdn/16.24.1/img/item/3006.png', summary: 'Vel. Ataque', tags: [] },
    { id: '3340', name: 'Sentinela Invisível', cost: 0, category: 'Visão', iconUrl: 'https://ddragon.leagueoflegends.com/cdn/16.24.1/img/item/3340.png', summary: 'Sentinela', tags: [] },
  ];

  const rawGames = Array.from({ length: 30 }, (_, i) => ({
    id: `BR1_GAME_${i + 1}`,
    created_at: new Date(Date.now() - i * 3600_000).toISOString(),
    game_length_second: 1800,
    game_type: 'SOLORANKED',
    participants: [
      {
        summoner: { game_name: 'frostty', tagline: 'last', puuid: 'puuid-frostty' },
        team_key: 'BLUE',
        champion_id: 119,
        position: 'ADC',
        items: [3031, 3006, 0, 0, 0, 0],
        trinket_item: 3340,
        stats: {
          result: i % 2 === 0 ? 'WIN' : 'LOSE',
          kill: 10,
          death: 3,
          assist: 7,
          minion_kill: 210,
          neutral_minion_kill: 12,
          gold_earned: 14200,
          total_damage_dealt_to_champions: 28500,
          physical_damage_dealt_to_champions: 26000,
          magic_damage_dealt_player: 1000,
          total_damage_taken: 16200,
          total_heal: 4100,
          damage_dealt_to_objectives: 12000,
          vision_score: 26,
        },
      },
      {
        summoner: { game_name: 'DuoPartner', tagline: 'BR1', puuid: 'puuid-duo' },
        team_key: 'BLUE',
        champion_id: 412,
        position: 'SUPPORT',
        items: [3006],
        trinket_item: 3340,
        stats: {
          result: i % 2 === 0 ? 'WIN' : 'LOSE',
          kill: 1,
          death: 4,
          assist: 19,
          minion_kill: 32,
          gold_earned: 8900,
          total_damage_dealt_to_champions: 7400,
          total_damage_taken: 18900,
          total_heal: 3200,
          vision_score: 68,
        },
      },
      {
        summoner: { game_name: 'RivalADC', tagline: 'BR1', puuid: 'puuid-rival' },
        team_key: 'RED',
        champion_id: 222,
        position: 'ADC',
        items: [3031],
        trinket_item: 3340,
        stats: {
          result: i % 2 === 0 ? 'LOSE' : 'WIN',
          kill: 6,
          death: 8,
          assist: 4,
          minion_kill: 195,
          gold_earned: 11200,
          total_damage_dealt_to_champions: 21100,
          total_damage_taken: 15400,
          total_heal: 2100,
          vision_score: 20,
        },
      },
    ],
  }));

  const parsed = parseOpggV3GamesPayload(rawGames, {
    targetPuuid: 'puuid-frostty',
    targetRiotId: 'frostty#last',
    opggRegion: 'br',
    riotRegion: 'BR1',
    patch: '26.24',
    ddragonVersion: '16.24.1',
    heroes,
    catalogItems,
  });

  assert.equal(parsed.matches.length, 30);
  const first = parsed.matches[0];
  const me = first.participants.find((p) => p.isCurrentUser);
  assert.ok(me);
  assert.equal(me.playerName, 'frostty#last');
  assert.equal(me.items.length, 2);
  assert.equal(me.items[0].officialId, '3031');
  assert.equal(me.items[0].name, 'Gume do Infinito');
  assert.equal(me.trinket?.officialId, '3340');

  assert.equal(parsed.frequentMates[0].displayName, 'DuoPartner#BR1');
  assert.equal(parsed.frequentMates[0].matches, 30);
  assert.equal(parsed.frequentMates[0].profileUrl, 'https://op.gg/lol/summoners/br/DuoPartner-BR1');

  assert.equal(parsed.frequentEnemies[0].displayName, 'RivalADC#BR1');
  assert.equal(parsed.frequentEnemies[0].profileUrl, 'https://op.gg/lol/summoners/br/RivalADC-BR1');

  // 30 matches paginated at 5 per page -> 6 clean pages
  const p1 = paginateItems(parsed.matches, 1, 5);
  const p6 = paginateItems(parsed.matches, 6, 5);
  assert.equal(p1.totalPages, 6);
  assert.equal(p1.items.length, 5);
  assert.equal(p1.startIndex, 0);
  assert.equal(p1.endIndex, 5);
  assert.equal(p6.items.length, 5);
  assert.equal(p6.startIndex, 25);
  assert.equal(p6.endIndex, 30);
});

test('selectMatchesNeedingHydration and mergeEnrichedMatches automatically detect & merge Page 2-6 unhydrated matches', () => {
  const base = BUILTIN_GAMES.deadlock.matches[0];
  const hydrated = { ...base, id: 'dl-1', rawMatchId: 1001, detailsLoaded: true };
  const stubA = {
    ...base,
    id: 'dl-11',
    rawMatchId: 1011,
    detailsLoaded: false,
    participants: [base.participants[0]],
  };
  const stubB = {
    ...base,
    id: 'dl-12',
    rawMatchId: 1012,
    detailsLoaded: false,
    participants: [{ ...base.participants[0], items: [] }],
  };

  const needed = selectMatchesNeedingHydration([hydrated, stubA, stubB], new Set(['dl-12']));
  assert.equal(needed.length, 1);
  assert.equal(needed[0].id, 'dl-11');

  const enrichedStubA = { ...stubA, detailsLoaded: true, participants: base.participants };
  const merged = mergeEnrichedMatches([hydrated, stubA, stubB], { 'dl-11': enrichedStubA });
  assert.equal(merged[1].detailsLoaded, true);
  assert.equal(merged[1].participants.length, base.participants.length);
  assert.equal(merged[2].detailsLoaded, false);
});

test('computeAdaptiveSharpnessKernel scales smoothly from 1x to 4x zoom while preserving unit luminance gain', () => {
  const k1 = computeAdaptiveSharpnessKernel(1);
  assert.equal(k1.active, false);
  assert.equal(k1.strength, 0);

  const k2 = computeAdaptiveSharpnessKernel(2.2);
  const k4 = computeAdaptiveSharpnessKernel(4.0);
  assert.equal(k2.active, true);
  assert.equal(k4.active, true);
  assert.ok(k4.strength > k2.strength);

  // Sum of every 3x3 sharpening kernel must equal 1.0 so map brightness never shifts
  for (const k of [k1, k2, k4]) {
    const nums = k.kernelMatrix.split(/\s+/).map(Number);
    assert.equal(nums.length, 9);
    const sum = nums.reduce((acc, n) => acc + n, 0);
    assert.ok(Math.abs(sum - 1) < 0.005, `Kernel sum must be ~1.0, got ${sum}`);
  }
});

test('isBrowserCorsHost permits live static-mode LoL OP.GG v3 & Deadlock CDN hosts while blocking unknown hosts', () => {
  assert.equal(isBrowserCorsHost('lol-api-summoner.op.gg'), true);
  assert.equal(isBrowserCorsHost('lol-api-champion.op.gg'), true);
  assert.equal(isBrowserCorsHost('assets-bucket.deadlock-api.com'), true);
  assert.equal(isBrowserCorsHost('api.deadlock-api.com'), true);
  assert.equal(isBrowserCorsHost('evil.example.com'), false);
});

test('provider-scoped profile sync keys invalidate stale provider snapshots on API switch', () => {
  assert.equal(getDefaultProviderIdForGame('lol'), 'riot_ddragon');
  assert.equal(getDefaultProviderIdForGame('deadlock'), 'deadlock_api');

  const keyDdragon = getProfileSyncCacheKey('lol', 'acc-1', 'riot_ddragon');
  const keyMeta = getProfileSyncCacheKey('lol', 'acc-1', 'meta_index');
  assert.notEqual(keyDdragon, keyMeta);
  assert.equal(getProfileSyncCacheKey('lol', 'acc-1'), keyDdragon);

  const emptyHabits = computePlayerPlayHabits([]);
  const mockProfile = {
    gameId: 'lol',
    identifier: 'frostty#last',
    displayName: 'frostty#last',
    region: 'BR1',
    rankLabel: 'Platina IV',
    lpOrRating: '93 PDL',
    sourceMode: 'live-api' as const,
    sourceLabel: 'Data Dragon + OP.GG v3',
    providerId: 'riot_ddragon',
    totalMatches: 30,
    wins: 16,
    losses: 14,
    winRate: 53.3,
    avgKda: 3.1,
    avgKills: 8.2,
    avgDeaths: 4.5,
    avgAssists: 5.8,
    totalPlaytimeSeconds: 54000,
    avgActiveSessionMinutes: 60,
    activeDaysPerWeek: 4,
    preferredRole: 'Atirador',
    peakHoursLabel: emptyHabits.peakHoursLabel,
    activityBuckets: emptyHabits.activityBuckets,
    topHeroes: [],
    performanceSeries: [],
    matches: [],
  };

  assert.equal(isProfileSyncedWithProvider(mockProfile, 'lol', 'riot_ddragon'), true);
  assert.equal(isProfileSyncedWithProvider(mockProfile, 'lol', undefined), true);
  assert.equal(isProfileSyncedWithProvider(mockProfile, 'lol', 'meta_index'), false);
  assert.equal(isProfileSyncedWithProvider(mockProfile, 'lol', 'community_dragon'), false);
  assert.equal(isProfileSyncedWithProvider(undefined, 'lol', 'riot_ddragon'), false);
});

test('computeRealWinrateTrend computes strictly real daily/weekly winrates with zero synthetic waves', () => {
  const nowMs = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const baseLol = BUILTIN_GAMES.lol.matches[0];
  const baseDl = BUILTIN_GAMES.deadlock.matches[0];

  // Empty matches -> honest empty state (hasData = false, all null series)
  const empty7d = computeRealWinrateTrend({}, ['lol', 'deadlock'], '7d', nowMs);
  assert.equal(empty7d.hasData, false);
  assert.equal(empty7d.totalSampledMatches, 0);
  assert.equal(empty7d.rows.length, 7);
  assert.ok(empty7d.rows.every((p) => p.lol === null && p.deadlock === null));

  // Real matches across 7 days -> exact winrates per day bucket
  const matchesByGame = {
    lol: [
      { ...baseLol, id: 'l1', result: 'win' as const, timestampMs: nowMs - 600_000 },
      { ...baseLol, id: 'l2', result: 'loss' as const, timestampMs: nowMs - 1_200_000 },
      { ...baseLol, id: 'l3', result: 'win' as const, timestampMs: nowMs - 2 * dayMs },
    ],
    deadlock: [
      { ...baseDl, id: 'd1', result: 'win' as const, timestampMs: nowMs - 900_000 },
      { ...baseDl, id: 'd2', result: 'win' as const, timestampMs: nowMs - 1_500_000 },
    ],
  };

  const trend7d = computeRealWinrateTrend(matchesByGame, ['lol', 'deadlock'], '7d', nowMs);
  assert.equal(trend7d.hasData, true);
  assert.equal(trend7d.totalSampledMatches, 5);
  const todayBucket = trend7d.rows[trend7d.rows.length - 1];
  assert.equal(todayBucket.periodo, 'Hoje');
  assert.equal(todayBucket.lol, 50); // 1W 1L today
  assert.equal(todayBucket.deadlock, 100); // 2W 0L today

  // 30d window aggregates into 5 real 6-day buckets
  const trend30d = computeRealWinrateTrend(matchesByGame, ['lol', 'deadlock'], '30d', nowMs);
  assert.equal(trend30d.hasData, true);
  assert.equal(trend30d.rows.length, 5);
  assert.equal(trend30d.totalSampledMatches, 5);
});

test('dashboard & profile summaries never fabricate hardcoded DPM, economy, or peak hours when live API matches are empty', () => {
  const emptyHabits = computePlayerPlayHabits([]);
  assert.equal(emptyHabits.peakHoursLabel, 'Sem dados');
  assert.equal(emptyHabits.avgActiveSessionMinutes, 0);
  assert.equal(emptyHabits.activeDaysPerWeek, 0);

  const games = Object.values(BUILTIN_GAMES);
  const linked = [
    {
      id: 'acc-lol-empty',
      gameId: 'lol',
      gameName: 'League of Legends',
      platform: 'Riot ID' as const,
      displayName: 'frostty#last',
      identifier: 'frostty#last',
      region: 'BR1',
      rankLabel: 'Platina IV',
      lpOrRating: '93 PDL',
      winRate: 52.4,
      avgKda: 3.1,
      hoursPlayed30d: 120,
      recentMatchesCount: 200,
      addedAt: '2026-12-01T00:00:00.000Z',
    },
  ];

  // Passing empty matchesByGame must NOT fall back to BUILTIN_GAMES.lol.matches or hardcoded baselines
  const cross = computeCrossGameComparison(games, linked, {});
  assert.equal(cross.perGame.length, 1);
  assert.equal(cross.perGame[0].avgDamagePerMin, 0);
  assert.equal(cross.perGame[0].avgEconomyPerMin, 0);
  assert.equal(cross.recentForm.length, 0);

  // computeProfileSummary without live matches returns 0 DPM/economy; with live matches computes exact real averages
  const profile = {
    id: 'main',
    name: 'Principal',
    role: 'main' as const,
    linkedAccounts: linked,
    createdAt: '2026-12-01T00:00:00.000Z',
  };
  const summaryNoLive = computeProfileSummary(profile, games, {});
  assert.equal(summaryNoLive.avgDamagePerMin, 0);
  assert.equal(summaryNoLive.avgEconomyPerMin, 0);

  const realMatch = {
    ...BUILTIN_GAMES.lol.matches[0],
    durationSec: 1800,
    damagePerMin: 1000,
    resourcePerMin: 500,
  };
  const matchHabits = computePlayerPlayHabits([
    { startTimestampMs: realMatch.timestampMs, durationSeconds: realMatch.durationSec },
  ]);
  const liveProfile = {
    gameId: 'lol',
    identifier: 'frostty#last',
    displayName: 'frostty#last',
    region: 'BR1',
    rankLabel: 'Platina IV',
    lpOrRating: '93 PDL',
    sourceMode: 'live-api' as const,
    sourceLabel: 'Data Dragon + OP.GG v3',
    providerId: 'riot_ddragon',
    totalMatches: 1,
    wins: 1,
    losses: 0,
    winRate: 100,
    avgKda: 4.0,
    avgKills: 10,
    avgDeaths: 2,
    avgAssists: 6,
    totalPlaytimeSeconds: 1800,
    avgActiveSessionMinutes: matchHabits.avgActiveSessionMinutes,
    activeDaysPerWeek: matchHabits.activeDaysPerWeek,
    preferredRole: 'Atirador',
    peakHoursLabel: matchHabits.peakHoursLabel,
    activityBuckets: matchHabits.activityBuckets,
    topHeroes: [],
    performanceSeries: [],
    matches: [realMatch],
  };
  const summaryWithLive = computeProfileSummary(profile, games, {
    'acc-lol-empty': liveProfile,
  });
  assert.equal(summaryWithLive.avgDamagePerMin, 1000);
  assert.equal(summaryWithLive.avgEconomyPerMin, 500);

  const friendProfile = {
    id: 'friend-1',
    name: 'Amigo',
    role: 'friend' as const,
    createdAt: '2026-12-01T00:00:00.000Z',
    linkedAccounts: [
      {
        ...linked[0],
        id: 'acc-friend-lol',
        displayName: 'Amigo#BR1',
        identifier: 'Amigo#BR1',
        winRate: 49.0,
        avgKda: 2.5,
      },
    ],
  };
  const comparison = comparePrincipalWithFriends([profile, friendProfile], games, {
    'acc-lol-empty': liveProfile,
  });
  assert.equal(comparison.principal?.avgDamagePerMin, 1000);
  assert.equal(comparison.friends[0].friend.avgDamagePerMin, 0);
});

test('parseOpggV3GamesPayload resolves evolved/quest/Arena items via extraItemsById, item0..item6 fallback, and Arena multi-team opponents', () => {
  const heroes = [
    { ...BUILTIN_GAMES.lol.tierList[0], id: 'aatrox', numericId: 266, name: 'Aatrox', assetKey: 'Aatrox', role: 'Topo' },
    { ...BUILTIN_GAMES.lol.tierList[1], id: 'ahri', numericId: 103, name: 'Ahri', assetKey: 'Ahri', role: 'Meio' },
    { ...BUILTIN_GAMES.lol.tierList[2], id: 'ezreal', numericId: 81, name: 'Ezreal', assetKey: 'Ezreal', role: 'Atirador' },
    { ...BUILTIN_GAMES.lol.tierList[3], id: 'yasuo', numericId: 157, name: 'Yasuo', assetKey: 'Yasuo', role: 'Meio' },
  ];
  const extraItemsById = {
    '3040': { name: 'Abraço de Seraph', iconUrl: 'https://ddragon.leagueoflegends.com/cdn/16.24.1/img/item/3040.png', cost: 2900 },
    '3042': { name: 'Muramana', iconUrl: 'https://ddragon.leagueoflegends.com/cdn/16.24.1/img/item/3042.png', cost: 2900 },
    '2010': { name: 'Biscoito da Eternidade', iconUrl: 'https://ddragon.leagueoflegends.com/cdn/16.24.1/img/item/2010.png', cost: 0 },
    '3340': { name: 'Sentinela Invisível', iconUrl: 'https://ddragon.leagueoflegends.com/cdn/16.24.1/img/item/3340.png', cost: 0 },
  };

  const games = [
    // Arena multi-team game (team_key = SENTINEL vs PORO & KRUG) + Arena 22xxxx item IDs + stats.item0..item6 fallback
    {
      id: 'KR_ARENA_999',
      created_at: '2026-12-10T18:00:00Z',
      game_length_second: 1120,
      game_type: 'ARENA',
      participants: [
        {
          summoner: { game_name: 'Hide on bush', tagline: 'KR1', puuid: 'puuid-faker' },
          team_key: 'SENTINEL',
          champion_id: 103,
          position: 'NONE',
          items: [223040, 2010, 0, 0, 0, 0],
          trinket_item: 3340,
          stats: { kill: 10, death: 2, assist: 5, total_damage_dealt_to_champions: 32000, gold_earned: 15000, result: 'WIN' },
        },
        {
          summoner: { game_name: 'AllyDuo', tagline: 'KR1', puuid: 'puuid-ally' },
          team_key: 'SENTINEL',
          champion_id: 266,
          position: 'NONE',
          // Exercise stats.item0..item6 fallback when p.items is empty
          items: [],
          stats: { kill: 5, death: 3, assist: 8, total_damage_dealt_to_champions: 24000, gold_earned: 14500, item0: 3042, item6: 3340, result: 'WIN' },
        },
        {
          summoner: { game_name: 'EnemyOne', tagline: 'KR1', puuid: 'puuid-e1' },
          team_key: 'PORO',
          champion_id: 81,
          position: 'NONE',
          items: [3042],
          trinket_item: 3340,
          stats: { kill: 9, death: 4, assist: 3, total_damage_dealt_to_champions: 27000, gold_earned: 13800, result: 'LOSE' },
        },
        {
          summoner: { game_name: 'EnemyTwo', tagline: 'KR1', puuid: 'puuid-e2' },
          team_key: 'KRUG',
          champion_id: 157,
          position: 'NONE',
          items: [3040],
          trinket_item: 3340,
          stats: { kill: 6, death: 5, assist: 4, total_damage_dealt_to_champions: 21000, gold_earned: 12900, result: 'LOSE' },
        },
      ],
    },
  ];

  const parsed = parseOpggV3GamesPayload(games, {
    targetRiotId: 'Hideonbush#KR1', // verifies whitespace-normalized Riot ID matching even without PUUID
    opggRegion: 'kr',
    riotRegion: 'KR',
    patch: '26.24',
    ddragonVersion: '16.24.1',
    heroes,
    catalogItems: [],
    extraItemsById,
  });

  assert.equal(parsed.matches.length, 1);
  const match = parsed.matches[0];
  assert.equal(match.detailsLoaded, true);
  assert.equal(match.rawMatchId, 'KR_ARENA_999');
  assert.equal(match.teamAName, 'Seu Time');
  assert.equal(match.teamBName, 'Adversários');

  const teamA = match.participants.filter((p) => p.team === 'teamA');
  const teamB = match.participants.filter((p) => p.team === 'teamB');
  assert.equal(teamA.length, 2, 'Arena squad must contain the player and ally');
  assert.equal(teamB.length, 2, 'Arena opponents from PORO and KRUG must populate teamB');

  const me = teamA.find((p) => p.isCurrentUser);
  assert.ok(me);
  assert.equal(me.items[0].name, 'Abraço de Seraph');
  assert.equal(me.items[1].name, 'Biscoito da Eternidade');
  assert.equal(me.trinket?.name, 'Sentinela Invisível');

  const ally = teamA.find((p) => !p.isCurrentUser);
  assert.ok(ally);
  assert.equal(ally.items[0].name, 'Muramana');
  assert.equal(ally.trinket?.name, 'Sentinela Invisível');
});

test('mergePaginatedMatches and selectMatchesNeedingHydration keep paginated LoL matches complete and deduplicated', () => {
  const base = BUILTIN_GAMES.lol.matches[0];
  const p1 = { ...base, id: 'lol-live-1', rawMatchId: 'BR1_1', detailsLoaded: true };
  const stubP2 = {
    ...base,
    id: 'lol-live-2',
    rawMatchId: 'BR1_2',
    detailsLoaded: false,
    participants: [base.participants[0]],
  };
  const hydratedP2 = {
    ...base,
    id: 'lol-live-2',
    rawMatchId: 'BR1_2',
    detailsLoaded: true,
    participants: base.participants,
  };
  const p7 = { ...base, id: 'lol-live-31', rawMatchId: 'BR1_31', detailsLoaded: true };

  // selectMatchesNeedingHydration catches LoL string rawMatchId stubs with <2 participants
  const needs = selectMatchesNeedingHydration([p1, stubP2], new Set());
  assert.deepEqual(
    needs.map((m) => m.id),
    ['lol-live-2']
  );

  // mergePaginatedMatches upgrades incomplete stubs and appends older pages without duplicating IDs
  const merged = mergePaginatedMatches([p1, stubP2], [hydratedP2, p7]);
  assert.deepEqual(
    merged.map((m) => m.id),
    ['lol-live-1', 'lol-live-2', 'lol-live-31']
  );
  assert.equal(merged[1].participants.length, base.participants.length);
  assert.equal(merged[1].detailsLoaded, true);
});

test('parseOpggLadderPayload maps live OP.GG Challenger ladder entries accurately and returns [] on empty input', () => {
  const heroes = [
    { ...BUILTIN_GAMES.lol.tierList[0], id: 'ahri', numericId: 103, name: 'Ahri', portraitUrl: 'https://ddragon.example/Ahri.png' },
    { ...BUILTIN_GAMES.lol.tierList[0], id: 'sylas', numericId: 517, name: 'Sylas', portraitUrl: 'https://ddragon.example/Sylas.png' },
  ];

  const entries = parseOpggLadderPayload(
    {
      data: [
        {
          rank: 1,
          summoner: {
            game_name: 'RealChallenger',
            tagline: 'BR1',
            league_stats: [
              {
                game_type: 'SOLORANKED',
                tier_info: { tier: 'CHALLENGER', division: 1, lp: 1945 },
                win: 140,
                lose: 80,
              },
            ],
            most_champions: {
              champion_stats: [
                { id: 103, play: 42, win: 28, lose: 14 },
                { id: 517, play: 30, win: 19, lose: 11 },
              ],
            },
          },
        },
      ],
    },
    'BR1',
    heroes
  );

  assert.equal(entries.length, 1);
  assert.equal(entries[0].rank, 1);
  assert.equal(entries[0].accountName, 'RealChallenger#BR1');
  assert.equal(entries[0].rankLabel, 'Desafiante');
  assert.equal(entries[0].badgeLevel, 10);
  assert.equal(entries[0].winRate, 63.6);
  assert.equal(entries[0].lpOrRating, '1.945 PDL');
  assert.deepEqual(entries[0].topHeroNames, ['Ahri', 'Sylas']);

  assert.deepEqual(parseOpggLadderPayload(null, 'BR1', heroes), []);
});

test('parseOpggChampionMetaDetail builds 100% real builds, runes, skill order, and lane counters with zero fabrication', () => {
  const itemsById = new Map([
    ['1056', { id: '1056', name: 'Anel de Doran', cost: 400, category: 'Inicial', tags: [], summary: '', stats: {}, iconUrl: 'https://ddragon.example/1056.png' }],
    ['3020', { id: '3020', name: 'Sapatos do Feiticeiro', cost: 1100, category: 'Botas', tags: ['Boots'], summary: '', stats: {}, iconUrl: 'https://ddragon.example/3020.png' }],
    ['3118', { id: '3118', name: 'Malevolência', cost: 2700, category: 'Lendário', tags: [], summary: '', stats: {}, iconUrl: 'https://ddragon.example/3118.png' }],
    ['4645', { id: '4645', name: 'Chama Sombria', cost: 3200, category: 'Lendário', tags: [], summary: '', stats: {}, iconUrl: 'https://ddragon.example/4645.png' }],
    ['3157', { id: '3157', name: 'Ampulheta de Zhonya', cost: 3250, category: 'Lendário', tags: [], summary: '', stats: {}, iconUrl: 'https://ddragon.example/3157.png' }],
    ['3089', { id: '3089', name: 'Capuz da Morte de Rabadon', cost: 3600, category: 'Lendário', tags: [], summary: '', stats: {}, iconUrl: 'https://ddragon.example/3089.png' }],
  ]);

  const runeTrees = [
    {
      id: 8100,
      key: 'Domination',
      icon: 'perk-images/Styles/7200_Domination.png',
      name: 'Dominação',
      slots: [
        { runes: [{ id: 8112, name: 'Eletrocutar', icon: 'perk-images/Styles/Domination/Electrocute/Electrocute.png', shortDesc: 'Dano explosivo' }] },
        { runes: [{ id: 8139, name: 'Gosto de Sangue', icon: 'perk-images/Styles/Domination/TasteOfBlood/GreenTerror_TasteOfBlood.png', shortDesc: 'Cura' }] },
        { runes: [{ id: 8140, name: 'Sexto Sentido', icon: 'perk-images/Styles/Domination/SixthSense/SixthSense.png', shortDesc: 'Visão' }] },
        { runes: [{ id: 8106, name: 'Caça Suprema', icon: 'perk-images/Styles/Domination/UltimateHunter/UltimateHunter.png', shortDesc: 'CDR ult' }] },
      ],
    },
    {
      id: 8200,
      key: 'Sorcery',
      icon: 'perk-images/Styles/7202_Sorcery.png',
      name: 'Feitiçaria',
      slots: [
        { runes: [] },
        { runes: [{ id: 8226, name: 'Faixa de Fluxo de Mana', icon: 'perk-images/Styles/Sorcery/ManaflowBand/ManaflowBand.png', shortDesc: 'Mana' }] },
        { runes: [{ id: 8210, name: 'Transcendência', icon: 'perk-images/Styles/Sorcery/Transcendence/Transcendence.png', shortDesc: 'Aceleração' }] },
      ],
    },
  ];

  const heroesByNumericId = new Map([
    [711, { ...BUILTIN_GAMES.lol.tierList[0], id: 'vex', numericId: 711, name: 'Vex', portraitUrl: 'https://ddragon.example/Vex.png' }],
    [55, { ...BUILTIN_GAMES.lol.tierList[0], id: 'katarina', numericId: 55, name: 'Katarina', portraitUrl: 'https://ddragon.example/Katarina.png' }],
  ]);

  const parsed = parseOpggChampionMetaDetail(
    {
      data: {
        starter_items: [{ ids: [1056], play: 8000, win: 4100 }],
        boots: [{ ids: [3020], play: 7000, win: 3650 }],
        core_items: [
          { ids: [3118, 4645, 3157], play: 6000, win: 3180, pick_rate: 0.14 },
          { ids: [3118, 4645, 3089], play: 2000, win: 1120, pick_rate: 0.05 },
        ],
        last_items: [{ ids: [3089], play: 3500, win: 1950 }, { ids: [3157], play: 3200, win: 1700 }],
        runes: [
          {
            id: 8112,
            primary_page_id: 8100,
            primary_rune_ids: [8112, 8139, 8140, 8106],
            secondary_page_id: 8200,
            secondary_rune_ids: [8226, 8210],
            stat_mod_ids: [5005, 5008, 5001],
            play: 5000,
            win: 2650,
          },
        ],
        skills: [
          { order: ['W', 'Q', 'E', 'Q', 'Q', 'R', 'Q', 'W', 'Q', 'W', 'R', 'W', 'W', 'E', 'E'], play: 4500, win: 2450 },
        ],
        counters: [
          { champion_id: 55, play: 1200, win: 612 }, // 51.0%
          { champion_id: 711, play: 900, win: 414 }, // 46.0% (harder counter)
        ],
      },
    },
    {
      championName: 'Ahri',
      position: 'mid',
      patch: '26.24',
      itemsById,
      runeTrees,
      heroesByNumericId,
    }
  );

  // Highest winrate core (1120/2000 = 56.0%) must rank #1 in winrate category; most played (6000) #1 in popular
  const wrBuilds = parsed.builds.filter((b) => b.category === 'winrate');
  const popBuilds = parsed.builds.filter((b) => b.category === 'popular');
  assert.equal(wrBuilds.length, 2);
  assert.equal(popBuilds.length, 2);
  assert.equal(wrBuilds[0].winRate, 56.0);
  assert.equal(wrBuilds[0].matches, 2000);
  assert.equal(popBuilds[0].matches, 6000);
  assert.equal(popBuilds[0].winRate, 53.0);
  assert.equal(wrBuilds[0].runes?.keystone, 'Eletrocutar');
  assert.deepEqual(wrBuilds[0].runes?.shards, ['+10% Vel. de Ataque', '+9 Força Adaptativa', '+10–180 Vida Escalável']);
  assert.equal(wrBuilds[0].abilityOrder?.[0], 'W');

  // Hardest counter (lowest winrate = Vex 46.0%) must appear first
  assert.equal(parsed.counters.length, 2);
  assert.equal(parsed.counters[0].name, 'Vex');
  assert.equal(parsed.counters[0].winRate, 46.0);
  assert.equal(parsed.counters[0].matches, 900);

  // Empty payload must honestly return empty builds & counters
  const emptyParsed = parseOpggChampionMetaDetail(null, {
    championName: 'Ahri',
    position: 'mid',
    patch: '26.24',
    itemsById,
    runeTrees,
    heroesByNumericId,
  });
  assert.deepEqual(emptyParsed.builds, []);
  assert.deepEqual(emptyParsed.counters, []);
});

test('createBoundedTtlCache enforces LRU eviction and TTL expiry cleanly', () => {
  const cache = createBoundedTtlCache<string>(2);
  cache.set('a', 'alpha', 1000, 100);
  cache.set('b', 'beta', 1000, 100);
  // Touch 'a' so 'b' becomes least-recently used
  assert.equal(cache.get('a', 200), 'alpha');
  cache.set('c', 'gamma', 1000, 200);
  assert.equal(cache.size(), 2);
  assert.equal(cache.get('b', 250), undefined);
  assert.equal(cache.get('a', 250), 'alpha');
  assert.equal(cache.get('c', 250), 'gamma');

  // Expired entries are purged on read
  assert.equal(cache.get('a', 1500), undefined);
  assert.equal(cache.size(), 1);
  cache.clear();
  assert.equal(cache.size(), 0);
});

test('coalesceInFlight deduplicates concurrent async work and cleans up on resolve and reject', async () => {
  const registry = new Map<string, Promise<number>>();
  let calls = 0;

  const task = () =>
    new Promise<number>((resolve) => {
      calls += 1;
      setTimeout(() => resolve(42), 15);
    });

  const [r1, r2, r3] = await Promise.all([
    coalesceInFlight(registry, 'catalog:lol', task),
    coalesceInFlight(registry, 'catalog:lol', task),
    coalesceInFlight(registry, 'catalog:lol', task),
  ]);

  assert.equal(calls, 1);
  assert.equal(r1, 42);
  assert.equal(r2, 42);
  assert.equal(r3, 42);
  assert.equal(registry.size, 0);

  // Subsequent call after completion runs fresh
  const r4 = await coalesceInFlight(registry, 'catalog:lol', task);
  assert.equal(calls, 2);
  assert.equal(r4, 42);

  // Rejecting task also cleans up the registry slot
  const errRegistry = new Map<string, Promise<string>>();
  await assert.rejects(
    () => coalesceInFlight(errRegistry, 'fail-key', async () => Promise.reject(new Error('boom'))),
    /boom/
  );
  assert.equal(errRegistry.size, 0);
});

test('normalizeProviderId canonicalizes legacy hyphenated provider IDs and migrates stored cookie profiles', () => {
  assert.equal(normalizeProviderId('deadlock-api', 'deadlock'), 'deadlock_api');
  assert.equal(normalizeProviderId('steam-valve', 'deadlock'), 'steam_valve');
  assert.equal(normalizeProviderId('eternus-meta', 'deadlock'), 'eternus_meta');
  assert.equal(normalizeProviderId('riot-ddragon', 'lol'), 'riot_ddragon');
  assert.equal(normalizeProviderId('community-dragon', 'lol'), 'community_dragon');
  assert.equal(normalizeProviderId('meta-index', 'lol'), 'meta_index');
  assert.equal(normalizeProviderId('', 'deadlock'), 'deadlock_api');
  assert.equal(normalizeProviderId(undefined, 'lol'), 'riot_ddragon');

  // Legacy cookie with hyphenated preferredApis auto-migrates so Deadlock never stalls on sync mismatch
  const migrated = normalizeCookieProfile({
    version: 2,
    themeMode: 'dark',
    preferredApis: {
      lol: 'riot-ddragon',
      deadlock: 'deadlock-api',
    },
    profiles: [],
  });
  assert.equal(migrated.preferredApis.lol, 'riot_ddragon');
  assert.equal(migrated.preferredApis.deadlock, 'deadlock_api');

  // Fresh default cookie already uses canonical underscore IDs
  const fresh = createDefaultProfile();
  assert.equal(fresh.preferredApis.lol, 'riot_ddragon');
  assert.equal(fresh.preferredApis.deadlock, 'deadlock_api');

  // Sync key & provider match treat legacy hyphenated and canonical underscore IDs identically
  assert.equal(
    getProfileSyncCacheKey('deadlock', '795611887', 'deadlock-api'),
    getProfileSyncCacheKey('deadlock', '795611887', 'deadlock_api')
  );
  assert.equal(
    isProfileSyncedWithProvider(
      { gameId: 'deadlock', providerId: 'deadlock-api' } as Parameters<typeof isProfileSyncedWithProvider>[0],
      'deadlock',
      'deadlock_api'
    ),
    true
  );
});

test('normalizeDeadlockAccountId handles Steam Community profile URLs and Steam3 brackets', () => {
  assert.equal(
    normalizeDeadlockAccountId('https://steamcommunity.com/profiles/76561198755877615/'),
    '795611887'
  );
  assert.equal(normalizeDeadlockAccountId('[U:1:795611887]'), '795611887');
  assert.equal(normalizeDeadlockAccountId('76561198755877615'), '795611887');
});

test('shouldCacheDeadlockCatalog prevents poisoning cache with empty static catalog responses', () => {
  assert.equal(shouldCacheDeadlockCatalog(0, 0), false);
  assert.equal(shouldCacheDeadlockCatalog(38, 0), false);
  assert.equal(shouldCacheDeadlockCatalog(0, 120), false);
  assert.equal(shouldCacheDeadlockCatalog(38, 120), true);
});

test('partitionMatchParticipants splits teamA/teamB and computes exact maxDamage floor', () => {
  const sample = BUILTIN_GAMES.deadlock.matches[0].participants;
  const partitioned = partitionMatchParticipants(sample);
  assert.equal(partitioned.teamA.length + partitioned.teamB.length, sample.length);
  assert.ok(partitioned.teamA.every((p) => p.team === 'teamA'));
  assert.ok(partitioned.teamB.every((p) => p.team === 'teamB'));
  assert.equal(
    partitioned.maxDamage,
    Math.max(1, ...sample.map((p) => p.damageToHeroes))
  );
  assert.deepEqual(partitionMatchParticipants([]), { teamA: [], teamB: [], maxDamage: 1 });
});

test('all registered API providers enforce zero artificial offsets and preserve raw live metrics', () => {
  for (const game of Object.values(BUILTIN_GAMES)) {
    assert.ok(game.apiProviders.length >= 3, `${game.id} should expose multiple live API providers`);
    const sampleEntry = game.tierList[0];
    for (const provider of game.apiProviders) {
      assert.equal(provider.winrateOffset, 0, `${game.id}:${provider.id} must have zero winrateOffset`);
      assert.equal(provider.pickrateMultiplier, 1, `${game.id}:${provider.id} must have 1.0 pickrateMultiplier`);
      assert.equal(provider.kdaMultiplier, 1, `${game.id}:${provider.id} must have 1.0 kdaMultiplier`);
      const projected = applyPerspectiveToTierEntry(sampleEntry, provider);
      assert.strictEqual(projected, sampleEntry, 'applyPerspectiveToTierEntry must be an exact no-op with zero offsets');
    }
  }
  assert.equal(normalizeProviderId('meta_index', 'lol'), 'meta_index');
  assert.equal(normalizeProviderId('community_dragon', 'lol'), 'community_dragon');
  assert.equal(normalizeProviderId('eternus_meta', 'deadlock'), 'eternus_meta');
  assert.equal(normalizeProviderId('steam_valve', 'deadlock'), 'steam_valve');
});

test('resolveLolAbilityMapRange and resolveDeadlockAbilityMapRange produce accurate 1:1 tactical map ranges across edge cases', () => {
  // LoL: Riot sentinel corrections (Janna W uint32, TF Q 10000, Jhin R 25000, Darius Q 1)
  assert.equal(resolveLolAbilityMapRange('Janna', 'W', '4294967295', [4294967295]).rangeNumeric, 550);
  assert.equal(resolveLolAbilityMapRange('TwistedFate', 'Q', '10000', [10000]).rangeNumeric, 1450);
  assert.equal(resolveLolAbilityMapRange('Jhin', 'R', '25000', [25000]).rangeNumeric, 3500);
  assert.equal(resolveLolAbilityMapRange('Darius', 'Q', '1', [1]).rangeNumeric, 425);

  // LoL: Multi-rank scaling uses max rank (never concatenates digits or clips to rank 1)
  assert.equal(resolveLolAbilityMapRange('Nocturne', 'R', '2500/3250/4000', [2500, 3250, 4000]).rangeNumeric, 4000);
  assert.equal(resolveLolAbilityMapRange('Swain', 'W', '5500/6000/6500/7000/7500').rangeNumeric, 7500);

  // LoL: True globals flagged as isGlobal; tiny self-buffs (<=50u) & self-cast sentinels omitted
  const karthusR = resolveLolAbilityMapRange('Karthus', 'R', '10000', [10000]);
  assert.equal(karthusR.isGlobal, true);
  assert.equal(karthusR.rangeDisplay, 'Global');
  assert.equal(resolveLolAbilityMapRange('Blitzcrank', 'W', '1', [1]).rangeNumeric, undefined);
  assert.equal(resolveLolAbilityMapRange('Aatrox', 'R', '25000', [25000]).rangeNumeric, undefined);

  // Deadlock: Rejects CameraDistance, DistanceAboveGround, percentage postfixes, and unlimited aim sentinels
  assert.equal(
    resolveDeadlockAbilityMapRange({
      DistanceAboveGround: { value: '1.0m' },
      StompRange: { value: '16m', postfix: 'm' },
    }).rangeNumeric,
    16
  );
  assert.equal(
    resolveDeadlockAbilityMapRange({
      CameraDistance: { value: '250' },
      PathLength: { value: '25m', postfix: 'm' },
    }).rangeNumeric,
    25
  );
  assert.equal(
    resolveDeadlockAbilityMapRange({
      CameraDistance: { value: '400' },
      VacuumRadius: { value: '7m', postfix: 'm' },
    }).rangeNumeric,
    7
  );
  assert.equal(
    resolveDeadlockAbilityMapRange({
      FlyingItemCastRange: { value: '50', postfix: '%' },
    }).rangeNumeric,
    undefined
  );
  assert.equal(
    resolveDeadlockAbilityMapRange({
      AbilityCastRange: { value: '500m', postfix: 'm' },
      Radius: { value: '4m', postfix: 'm' },
    }).rangeNumeric,
    4
  );
  const assassinate = resolveDeadlockAbilityMapRange({
    Range: { value: '1000m', postfix: 'm' },
    MaxSoundDistance: { value: '2000' },
  });
  assert.equal(assassinate.isGlobal, true);
  assert.equal(assassinate.rangeDisplay, 'Global');

  // True map radius scaling: no artificial 1.8% floor on 4m/7m Deadlock radii, and no 48% truncation on Swain W / Briar R
  assert.equal(computeTrueMapRadiusPct(4, 'meters'), 0.73);
  assert.equal(computeTrueMapRadiusPct(7, 'meters'), 1.28);
  assert.equal(computeTrueMapRadiusPct(7500, 'units'), 50.44);
  assert.equal(computeTrueMapRadiusPct(12000, 'units'), 80.7);
});

test('classifyApiProbeHealth and buildDiagnosticsReport accurately classify operational, slow, fallback, and offline APIs', () => {
  assert.equal(classifyApiProbeHealth({ ok: true, httpStatus: 200, latencyMs: 145 }), 'operational');
  assert.equal(classifyApiProbeHealth({ ok: true, httpStatus: 200, latencyMs: 1820 }), 'degraded');
  assert.equal(classifyApiProbeHealth({ ok: false, httpStatus: 429, latencyMs: 210 }), 'offline');
  assert.equal(classifyApiProbeHealth({ ok: true, httpStatus: 429, latencyMs: 210 }), 'degraded');
  assert.equal(classifyApiProbeHealth({ ok: false, httpStatus: 503, latencyMs: 500 }), 'offline');
  assert.equal(
    classifyApiProbeHealth({ ok: false, httpStatus: null, latencyMs: null, isCorsFallback: true }),
    'cors-fallback'
  );

  const report = buildDiagnosticsReport('server-proxy', [
    {
      id: 'riot_ddragon',
      name: 'Riot Data Dragon',
      providerGroup: 'Riot',
      gameId: 'lol',
      host: 'ddragon.leagueoflegends.com',
      roleSummary: 'Patch',
      status: 'operational',
      httpStatus: 200,
      latencyMs: 100,
      corsOpen: true,
      checkedAt: '2026-12-15T00:00:00Z',
      detail: 'HTTP 200',
    },
    {
      id: 'deadlock_api',
      name: 'Deadlock API',
      providerGroup: 'Deadlock',
      gameId: 'deadlock',
      host: 'api.deadlock-api.com',
      roleSummary: 'Analytics',
      status: 'degraded',
      httpStatus: 200,
      latencyMs: 1600,
      corsOpen: true,
      checkedAt: '2026-12-15T00:00:00Z',
      detail: 'Slow',
    },
  ]);

  assert.equal(report.totalApis, 2);
  assert.equal(report.operationalCount, 1);
  assert.equal(report.degradedCount, 1);
  assert.equal(report.avgLatencyMs, 850);
  assert.equal(report.overallStatus, 'degraded');
});

test('Deadlock hero ability resolver accurately handles Vindicta, globals, dual-range AoE, walls, tethers, and PT-BR aliases', () => {
  // Vindicta 1 — Stake: thrown cast range (32m) + 9m capture/tether AoE (target-aoe)
  const stake = resolveDeadlockAbilityMapRange(
    { ChainLength: { value: '9m' }, CaptureRadius: { value: '9m' } },
    'Vindicta',
    '1'
  );
  assert.equal(stake.officialShape, 'target-aoe');
  assert.equal(stake.rangeNumeric, 32);
  assert.equal(stake.secondaryRadius, 9);

  // Vindicta 2 — Flight: vertical mobility self-buff omitted from horizontal range rings
  const flight = resolveDeadlockAbilityMapRange(
    { FlyingItemCastRange: { value: '50', postfix: '%' } },
    'hero_hornet',
    '2'
  );
  assert.equal(flight.rangeNumeric, undefined);

  // Vindicta 3 — Crow Familiar: selectable 45m line-aoe projectile with 4m bounce splash
  const crow = resolveDeadlockAbilityMapRange(
    { VisualSplashRadius: { value: '4m' } },
    'Vindicta',
    '3'
  );
  assert.equal(crow.officialShape, 'line-aoe');
  assert.equal(crow.rangeNumeric, 45);
  assert.equal(crow.secondaryRadius, 4);

  // Vindicta 4 — Assassinate: true thin global sniper line (never a 24m-wide brick)
  const snipe = resolveDeadlockAbilityMapRange(
    { Range: { value: '1000m', postfix: 'm' } },
    'Vindicta',
    '4 (ULT)'
  );
  assert.equal(snipe.isGlobal, true);
  assert.equal(snipe.officialShape, 'global-line');
  assert.ok(computeTrueLineHalfWidthPct(snipe.widthNumeric, 'meters', true) <= 0.45);

  // Mirage (PT-BR "Miragem" / class_name "hero_mirage") 4 — Traveler: Global minimap teleport
  const traveler = resolveDeadlockAbilityMapRange(
    { SearchRadius: { value: '30m' } },
    'Miragem',
    '4 (ULT)'
  );
  assert.equal(traveler.isGlobal, true);
  assert.equal(traveler.officialShape, 'global-target');

  // Grey Talon (PT-BR "Garra Cinza" / "hero_orion") 4 — Guided Owl: Global target + 12m explosion
  const owl = resolveDeadlockAbilityMapRange(
    { ExplosionRadius: { value: '12m' } },
    'Garra Cinza',
    '4 (ULT)'
  );
  assert.equal(owl.isGlobal, true);
  assert.equal(owl.officialShape, 'global-target');
  assert.equal(owl.secondaryRadius, 12);

  // Paige (PT-BR "Gina" / "hero_bookworm") 4 — Rallying Charge: Global cavalry wave
  const charge = resolveDeadlockAbilityMapRange(
    { AbilityCastRange: { value: '600m' }, AllyRadius: { value: '4m' } },
    'Gina',
    '4 (ULT)'
  );
  assert.equal(charge.isGlobal, true);
  assert.equal(charge.officialShape, 'global-line');

  // Paradox ("Paradoxa") 2 — Time Wall: 12m cast + 8m perpendicular wall
  const timeWall = resolveDeadlockAbilityMapRange(
    { AbilityCastRange: { value: '200[m]' }, TimeWallWidth: { value: '8m' } },
    'Paradoxa',
    '2'
  );
  assert.equal(timeWall.officialShape, 'wall');
  assert.equal(timeWall.rangeNumeric, 12);
  assert.equal(timeWall.secondaryRadius, 8);

  // Lady Geist 2 — Life Drain: 18m cast + 28m tether break
  const drain = resolveDeadlockAbilityMapRange(
    { AbilityCastRange: { value: '18m' }, MaxRange: { value: '28m' } },
    'Lady Geist',
    '2'
  );
  assert.equal(drain.officialShape, 'tether');
  assert.equal(drain.rangeNumeric, 18);
  assert.equal(drain.secondaryRadius, 28);

  // Haze ("Bruma") 1 — Sleep Dagger: selectable 40m line despite empty API props
  const sleepDagger = resolveDeadlockAbilityMapRange({}, 'Bruma', '1');
  assert.equal(sleepDagger.officialShape, 'line');
  assert.equal(sleepDagger.rangeNumeric, 40);

  // Silver ("Prata") 1 — Slam Fire: bogus 1m self-buff omitted
  assert.equal(
    resolveDeadlockAbilityMapRange({ AbilityCastRange: { value: '1[m]' } }, 'Prata', '1').rangeNumeric,
    undefined
  );
});

test('League of Legends ability resolver accurately maps globals, dual-range AoE, rings, walls, tethers, cones, and sniper widths', () => {
  // True globals
  const gpR = resolveLolAbilityMapRange('Gangplank', 'R', '30000', [30000]);
  assert.equal(gpR.isGlobal, true);
  assert.equal(gpR.officialShape, 'global-target');
  assert.equal(gpR.secondaryRadius, 580);

  const asheR = resolveLolAbilityMapRange('Ashe', 'R', '25000', [25000]);
  assert.equal(asheR.isGlobal, true);
  assert.equal(asheR.officialShape, 'global-line');

  const melR = resolveLolAbilityMapRange('Mel', 'R', '25000', [25000]);
  assert.equal(melR.isGlobal, true);
  assert.equal(melR.officialShape, 'global-target');

  // Rings, Walls, Tethers, Target-AoE, Cones, and Patch 26.24 Zaahen
  const dariusQ = resolveLolAbilityMapRange('Darius', 'Q', '1', [1]);
  assert.equal(dariusQ.officialShape, 'ring');
  assert.equal(dariusQ.rangeNumeric, 425);
  assert.equal(dariusQ.secondaryRadius, 220);

  const luxE = resolveLolAbilityMapRange('Lux', 'E', '1100', [1100]);
  assert.equal(luxE.officialShape, 'target-aoe');
  assert.equal(luxE.rangeNumeric, 1100);
  assert.equal(luxE.secondaryRadius, 310);

  const aniviaW = resolveLolAbilityMapRange('Anivia', 'W', '1000', [1000]);
  assert.equal(aniviaW.officialShape, 'wall');
  assert.equal(aniviaW.secondaryRadius, 800);

  const karmaW = resolveLolAbilityMapRange('Karma', 'W', '675', [675]);
  assert.equal(karmaW.officialShape, 'tether');
  assert.equal(karmaW.secondaryRadius, 1000);

  const jhinR = resolveLolAbilityMapRange('Jhin', 'R', '25000', [25000]);
  assert.equal(jhinR.officialShape, 'cone');
  assert.equal(jhinR.rangeNumeric, 3500);
  assert.equal(jhinR.coneAngleDeg, 60);

  const mfR = resolveLolAbilityMapRange('MissFortune', 'R', '400', [400]);
  assert.equal(mfR.officialShape, 'cone');
  assert.equal(mfR.rangeNumeric, 1450);
  assert.equal(mfR.coneAngleDeg, 30);

  const zaahenE = resolveLolAbilityMapRange('Zaahen', 'E', '25000', [25000]);
  assert.equal(zaahenE.officialShape, 'dash');
  assert.equal(zaahenE.rangeNumeric, 375);

  // True narrow sniper width (Caitlyn R 90u -> 0.30% half-width, NOT inflated 2.2%)
  const caitR = resolveLolAbilityMapRange('Caitlyn', 'R', '3500', [3500]);
  assert.equal(computeTrueLineHalfWidthPct(caitR.widthNumeric, 'units', false), 0.3);
  // Every shape metadata label exists
  assert.equal(getAbilityShapeMeta('target-aoe').shortLabel, 'Alvo+AoE');
  assert.equal(getAbilityShapeMeta('line-aoe').shortLabel, 'Linha+AoE');
  assert.equal(getAbilityShapeMeta('vector-line').shortLabel, 'Vetorial');
  assert.equal(getAbilityShapeMeta('arc').shortLabel, 'Arco');
  assert.equal(getAbilityShapeMeta('boomerang').shortLabel, 'Ida/Volta');
  assert.equal(getAbilityShapeMeta('global-line').shortLabel, 'Global Linha');
  assert.equal(getAbilityShapeMeta('global-target').shortLabel, 'Global Mapa');
  assert.equal(getAbilityShapeMeta('wall').shortLabel, 'Muro');
  assert.equal(getAbilityShapeMeta('ring').shortLabel, 'Anel');
  assert.equal(getAbilityShapeMeta('tether').shortLabel, 'Vínculo');
});

test('Complex directional SVG geometry builders produce valid deterministic paths for arc, vector-line, and boomerang', () => {
  // Curved Arc (Diana Q / Wraith Card Trick)
  const arc = computeCurvedArcGeometry(50, 50, 70, 50, 1.0, 0.34);
  assert.ok(arc.ribbonPath.startsWith('M ') && arc.ribbonPath.endsWith('Z'));
  assert.ok(arc.centerPath.includes(' Q '));
  assert.equal(arc.controlX, 60);
  assert.ok(Math.abs(arc.controlY - 56.8) < 0.05);

  // Vector-Cast Beam (Viktor E / Rumble R / Graves DL 2 / Doorman 2)
  const vec = computeVectorLineGeometry(40, 40, 10, 0, 0.8, 12, 90, 1.2);
  assert.ok(Math.abs(vec.startX - 48) < 0.01);
  assert.ok(Math.abs(vec.startY - 40) < 0.01);
  assert.ok(Math.abs(vec.endX - 48) < 0.01);
  assert.ok(Math.abs(vec.endY - 52) < 0.01);
  assert.equal(vec.polygonPoints.split(' ').length, 4);

  // Boomerang Out-and-Back (Sivir Q / Ahri Q / Ekko Q / Ornn R)
  const boom = computeBoomerangGeometry(50, 50, 10, 0, 1.0);
  assert.equal(boom.corridorPoints.split(' ').length, 4);
  assert.ok(boom.turnCapPath.includes(' A '));
  assert.ok(boom.outboundStart.y > 50 && boom.returnStart.y < 50);
  assert.ok(Math.abs(boom.outboundEnd.x - 60) < 0.01);
  assert.ok(Math.abs(boom.returnEnd.x - 50) < 0.01);
});

test('Full LoL and Deadlock ability audit fixes globals, vector casts, arcs, boomerangs, line-aoe, charged ranges, and omits self-buffs', () => {
  // LoL audited globals, self-buff omits & charged max ranges
  const lilliaR = resolveLolAbilityMapRange('Lillia', 'R', '1600', [1600]);
  assert.equal(lilliaR.isGlobal, true);
  assert.equal(lilliaR.officialShape, 'global-target');

  assert.equal(resolveLolAbilityMapRange('TahmKench', 'E', '2400', [2400]).rangeNumeric, undefined);
  assert.equal(resolveLolAbilityMapRange('Karma', 'R', '1100', [1100]).rangeNumeric, undefined);
  assert.equal(resolveLolAbilityMapRange('Draven', 'Q', '300', [300]).rangeNumeric, undefined);

  const xerathQ = resolveLolAbilityMapRange('Xerath', 'Q', '750', [750]);
  assert.equal(xerathQ.rangeNumeric, 1450);
  const varusQ = resolveLolAbilityMapRange('Varus', 'Q', '895', [895]);
  assert.equal(varusQ.rangeNumeric, 1595);

  // LoL new complex directional geometries
  const viktorE = resolveLolAbilityMapRange('Viktor', 'E', '525', [525]);
  assert.equal(viktorE.officialShape, 'vector-line');
  assert.equal(viktorE.secondaryRadius, 500);

  const rumbleR = resolveLolAbilityMapRange('Rumble', 'R', '1750', [1750]);
  assert.equal(rumbleR.officialShape, 'vector-line');
  assert.equal(rumbleR.secondaryRadius, 1000);

  const dianaQ = resolveLolAbilityMapRange('Diana', 'Q', '900', [900]);
  assert.equal(dianaQ.officialShape, 'arc');
  assert.equal(dianaQ.secondaryRadius, 195);

  const sivirQ = resolveLolAbilityMapRange('Sivir', 'Q', '1250', [1250]);
  assert.equal(sivirQ.officialShape, 'boomerang');
  assert.equal(sivirQ.rangeNumeric, 1250);

  const fizzR = resolveLolAbilityMapRange('Fizz', 'R', '1300', [1300]);
  assert.equal(fizzR.officialShape, 'line-aoe');
  assert.equal(fizzR.secondaryRadius, 450);

  const briarR = resolveLolAbilityMapRange('Briar', 'R', '12000', [12000]);
  assert.equal(briarR.officialShape, 'line-aoe');
  assert.equal(briarR.secondaryRadius, 575);

  const namiR = resolveLolAbilityMapRange('Nami', 'R', '2550', [2550]);
  assert.equal(namiR.officialShape, 'line');
  assert.equal(namiR.widthNumeric, 520);

  // Deadlock audited refinements (Wraith arc, Graves vector-line, Kelvin ring, Holliday omit, Billy cone, Paige wide wave)
  const wraithCard = resolveDeadlockAbilityMapRange({}, 'Espectra', '1');
  assert.equal(wraithCard.officialShape, 'arc');
  assert.equal(wraithCard.rangeNumeric, 40);
  assert.equal(wraithCard.secondaryRadius, 4);

  const gravesFissure = resolveDeadlockAbilityMapRange({}, 'Mortícia', '2');
  assert.equal(gravesFissure.officialShape, 'vector-line');
  assert.equal(gravesFissure.rangeNumeric, 24);
  assert.equal(gravesFissure.secondaryRadius, 14);

  const kelvinDome = resolveDeadlockAbilityMapRange({ AbilityCastRange: { value: '8m' } }, 'Kelvin', '4 (ULT)');
  assert.equal(kelvinDome.officialShape, 'ring');
  assert.equal(kelvinDome.rangeNumeric, 10);

  const hollidayPassive = resolveDeadlockAbilityMapRange({ Radius: { value: '2m' } }, 'Holliday', '3');
  assert.equal(hollidayPassive.rangeNumeric, undefined);

  const billyCone = resolveDeadlockAbilityMapRange({ AbilityCastRange: { value: '4m' } }, 'Billy', '1');
  assert.equal(billyCone.officialShape, 'cone');
  assert.equal(billyCone.rangeNumeric, 10);

  const paigeUlt = resolveDeadlockAbilityMapRange({ KnightChargeWidth: { value: '1.7m' } }, 'Gina', '4 (ULT)');
  assert.equal(paigeUlt.isGlobal, true);
  assert.equal(paigeUlt.officialShape, 'global-line');
  assert.equal(paigeUlt.widthNumeric, 6);
});






