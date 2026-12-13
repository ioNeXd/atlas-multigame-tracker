import type {
  ApiProviderConfig,
  CatalogItem,
  GameAdapter,
  HeroBaseStats,
  LinkedAccount,
  LiveGameCatalog,
  LiveHeroDetail,
  MatchParticipant,
  MatchRecord,
  MatchTimelinePoint,
  ParticipantItemSlot,
  PatchBalanceItem,
  PatchStatChange,
  PlayerActivityBucket,
  PlayerPerformancePoint,
  PlayerProfileData,
  PlayerProfileGroup,
  PlayerRelationStat,
  PlayerTopHeroStat,
  RankedApiProvider,
  TierEntry,
  TierRank,
} from './types';

export function calculateKda(kills: number, deaths: number, assists: number): number {
  const safeKills = Math.max(0, kills);
  const safeAssists = Math.max(0, assists);
  const safeDeaths = Math.max(0, deaths);
  if (safeDeaths === 0) {
    return Number((safeKills + safeAssists).toFixed(2));
  }
  return Number(((safeKills + safeAssists) / safeDeaths).toFixed(2));
}

export function calculateWinrate(wins: number, total: number): number {
  if (total <= 0) return 0;
  const clampedWins = Math.min(Math.max(0, wins), total);
  return Number(((clampedWins / total) * 100).toFixed(1));
}

export function calculatePerMinute(value: number, durationSeconds: number): number {
  if (durationSeconds <= 0) return 0;
  return Number((value / (durationSeconds / 60)).toFixed(1));
}

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/**
 * Ideal Composite Tier Formula (S+ through F) calibrated for BOTH League of Legends & Deadlock
 * (following U.GG / Lolalytics PBI / OP.GG statistical methodology):
 * 1. Adaptive Bayesian winrate smoothing toward the roster's real average winrate (neutralizes small samples
 *    without over-shrinking fresh patches).
 * 2. Log-compressed PickRate (and BanRate for draft-ban games like LoL) so ultra-popular mediocre champions
 *    do not artificially hijack S/S+ via right-skewed linear pickrate outliers.
 * 3. Game-aware composite Z-score:
 *    - League of Legends (with bans): 52% WR + 20% log(PR) + 16% log(BR) + 12% KDA (+ subtle PBI lift when WR > mean & high ban rate)
 *    - Deadlock (6v6 without standard bans): 56% WR + 24% log(PR) + 20% KDA
 */
export interface TierCalculationInput {
  id: string;
  winRate: number; // 0..100
  pickRate: number; // 0..100
  banRate?: number; // 0..100 (used for draft-ban games like LoL)
  kda: number;
  matchesSampled: number;
}

export interface TierCalculationOptions {
  useBanRate?: boolean;
}

export interface ComputedTierScore {
  id: string;
  tier: TierRank;
  tierScore: number; // 0..100
  zScore: number;
  bayesianWinRate: number;
}

export function mapZScoreToTier(z: number): TierRank {
  if (z >= 1.3) return 'S+';
  if (z >= 0.7) return 'S';
  if (z >= 0.18) return 'A';
  if (z >= -0.35) return 'B';
  if (z >= -0.85) return 'C';
  if (z >= -1.35) return 'D';
  return 'F';
}

export function computeRosterTiers(
  items: TierCalculationInput[],
  options?: TierCalculationOptions
): Record<string, ComputedTierScore> {
  const out: Record<string, ComputedTierScore> = {};
  if (items.length === 0) return out;

  // Determine whether ban rates are actively supplied and non-degenerate (LoL has bans; Deadlock standard 6v6 does not)
  const suppliedBans = items.filter((i) => typeof i.banRate === 'number' && i.banRate > 0);
  const useBanRate =
    options?.useBanRate !== undefined ? options.useBanRate && suppliedBans.length > 0 : suppliedBans.length > 0;

  // Adaptive Bayesian prior C based on roster median match sample (bounded 300..2500)
  const sortedSamples = items
    .map((i) => Math.max(0, i.matchesSampled))
    .filter((m) => m > 0)
    .sort((a, b) => a - b);
  const medianSample =
    sortedSamples.length > 0 ? sortedSamples[Math.floor(sortedSamples.length / 2)] : 2500;
  const C = Math.min(2500, Math.max(300, Math.round(medianSample * 0.15)));

  // Exact zero-sum 5v5/6v6 MOBA baseline winrate prior (50.0% — every match has equal winners and losers)
  const priorWr = 0.5;

  const smoothed = items.map((item) => {
    const m = Math.max(0, item.matchesSampled);
    const wins = (item.winRate / 100) * m;
    const bayesianWinRate = m > 0 ? ((wins + C * priorWr) / (m + C)) * 100 : item.winRate;
    return {
      ...item,
      bayesianWinRate,
      logPickRate: Math.log1p(Math.max(0, item.pickRate)),
      logBanRate: Math.log1p(Math.max(0, item.banRate ?? 0)),
    };
  });

  const mean = (arr: number[]) => arr.reduce((s, v) => s + v, 0) / arr.length;
  const std = (arr: number[], avg: number) => {
    const variance = arr.reduce((s, v) => s + Math.pow(v - avg, 2), 0) / arr.length;
    return Math.sqrt(variance) || 1;
  };

  const wrVals = smoothed.map((i) => i.bayesianWinRate);
  const prVals = smoothed.map((i) => i.logPickRate);
  const brVals = smoothed.map((i) => i.logBanRate);
  const kdaVals = smoothed.map((i) => i.kda);

  const wrMean = mean(wrVals);
  const prMean = mean(prVals);
  const brMean = mean(brVals);
  const kdaMean = mean(kdaVals);

  const wrStd = std(wrVals, wrMean);
  const prStd = std(prVals, prMean);
  const brStd = std(brVals, brMean);
  const kdaStd = std(kdaVals, kdaMean);

  for (const item of smoothed) {
    const zWr = (item.bayesianWinRate - wrMean) / wrStd;
    const zPr = (item.logPickRate - prMean) / prStd;
    const zKda = (item.kda - kdaMean) / kdaStd;

    let compositeZ: number;
    if (useBanRate) {
      const zBr = (item.logBanRate - brMean) / brStd;
      // Lolalytics-inspired Post-Ban lift: only rewards heavy ban rate when champion also performs above average
      const banPct = Math.min(85, Math.max(0, item.banRate ?? 0));
      const pbiLift = zWr > 0 ? (zWr * (banPct / 100)) * 0.25 : 0;
      compositeZ = zWr * 0.52 + zPr * 0.2 + zBr * 0.16 + zKda * 0.12 + pbiLift;
    } else {
      // Deadlock 6v6 (no draft bans in standard queues)
      compositeZ = zWr * 0.56 + zPr * 0.24 + zKda * 0.2;
    }

    const clampedScore = Math.max(12, Math.min(99.5, 55 + compositeZ * 18));

    out[item.id] = {
      id: item.id,
      tier: mapZScoreToTier(compositeZ),
      tierScore: Number(clampedScore.toFixed(1)),
      zScore: Number(compositeZ.toFixed(2)),
      bayesianWinRate: Number(item.bayesianWinRate.toFixed(2)),
    };
  }

  return out;
}

export const TIER_ORDER: Record<TierRank, number> = {
  'S+': 7,
  S: 6,
  A: 5,
  B: 4,
  C: 3,
  D: 2,
  F: 1,
};

export function rankApiProviders(providers: ApiProviderConfig[]): RankedApiProvider[] {
  if (providers.length === 0) return [];

  const scored = providers.map((p) => {
    const latencyScore = Math.max(0, 100 - Math.min(p.latencyMs, 500) / 5);
    const officialBonus = p.isOfficial ? 12 : 0;
    const openBonus = p.openAccess ? 10 : 0;
    const rawScore =
      p.coverageScore * 0.38 +
      p.freshnessScore * 0.28 +
      latencyScore * 0.12 +
      officialBonus +
      openBonus;
    return {
      ...p,
      rankScore: Math.min(100, Number(rawScore.toFixed(1))),
      isRecommended: false,
    };
  });

  scored.sort((a, b) => b.rankScore - a.rankScore);
  scored[0].isRecommended = true;
  return scored;
}

export function applyPerspectiveToTierEntry(
  entry: TierEntry,
  provider: ApiProviderConfig
): TierEntry {
  const adjustedWin = Math.min(
    65,
    Math.max(38, Number((entry.winRate + provider.winrateOffset).toFixed(1)))
  );
  const adjustedPick = Math.min(
    45,
    Math.max(0.2, Number((entry.pickRate * provider.pickrateMultiplier).toFixed(1)))
  );
  const adjustedKda = Number((entry.kda * provider.kdaMultiplier).toFixed(2));

  return {
    ...entry,
    winRate: adjustedWin,
    pickRate: adjustedPick,
    kda: adjustedKda,
  };
}

export interface GlobalDashboardSummary {
  totalAccounts: number;
  totalMatchesTracked: number;
  weightedWinRate: number;
  averageKda: number;
  totalHours30d: number;
  avgDamagePerMin: number;
}

export function aggregateLinkedAccountMetrics(
  accounts: LinkedAccount[],
  matchesByGame: Record<string, MatchRecord[]>
): GlobalDashboardSummary {
  if (accounts.length === 0) {
    return {
      totalAccounts: 0,
      totalMatchesTracked: 0,
      weightedWinRate: 0,
      averageKda: 0,
      totalHours30d: 0,
      avgDamagePerMin: 0,
    };
  }

  let totalWeight = 0;
  let weightedWinSum = 0;
  let kdaSum = 0;
  let hoursSum = 0;
  let dpmSum = 0;
  let dpmCount = 0;

  for (const acc of accounts) {
    const weight = Math.max(1, acc.recentMatchesCount);
    totalWeight += weight;
    weightedWinSum += acc.winRate * weight;
    kdaSum += acc.avgKda;
    hoursSum += acc.hoursPlayed30d;

    const gameMatches = matchesByGame[acc.gameId] ?? [];
    for (const m of gameMatches) {
      dpmSum += m.damagePerMin;
      dpmCount += 1;
    }
  }

  return {
    totalAccounts: accounts.length,
    totalMatchesTracked: totalWeight,
    weightedWinRate: Number((weightedWinSum / totalWeight).toFixed(1)),
    averageKda: Number((kdaSum / accounts.length).toFixed(2)),
    totalHours30d: Number(hoursSum.toFixed(1)),
    avgDamagePerMin: dpmCount > 0 ? Math.round(dpmSum / dpmCount) : 0,
  };
}

// --- Comparative Match Analytics (Individual vs Team vs Both Teams) ---

export type MatchStatMetricKey =
  | 'resourceTotal'
  | 'damageToHeroes'
  | 'damageTaken'
  | 'healingDone'
  | 'objectiveDamage';

export interface MatchComparativeSummary {
  playerValue: number;
  teamTotal: number;
  teamAvg: number;
  enemyTotal: number;
  enemyAvg: number;
  matchTotal: number;
  teamSharePct: number;
  matchSharePct: number;
  rankInMatch: number;
  totalPlayers: number;
}

export function computeMatchComparativeStats(
  participants: MatchParticipant[],
  metric: MatchStatMetricKey
): MatchComparativeSummary {
  const player = participants.find((p) => p.isCurrentUser) ?? participants[0];
  if (!player) {
    return {
      playerValue: 0,
      teamTotal: 0,
      teamAvg: 0,
      enemyTotal: 0,
      enemyAvg: 0,
      matchTotal: 0,
      teamSharePct: 0,
      matchSharePct: 0,
      rankInMatch: 1,
      totalPlayers: 0,
    };
  }

  const allies = participants.filter((p) => p.team === player.team);
  const enemies = participants.filter((p) => p.team !== player.team);

  const playerValue = player[metric];
  const teamTotal = allies.reduce((s, p) => s + p[metric], 0);
  const enemyTotal = enemies.reduce((s, p) => s + p[metric], 0);
  const matchTotal = teamTotal + enemyTotal;

  const sorted = [...participants].sort((a, b) => b[metric] - a[metric]);
  const rankInMatch = Math.max(
    1,
    sorted.findIndex((p) => p.playerName === player.playerName && p.character === player.character) + 1
  );

  return {
    playerValue,
    teamTotal,
    teamAvg: allies.length > 0 ? Math.round(teamTotal / allies.length) : 0,
    enemyTotal,
    enemyAvg: enemies.length > 0 ? Math.round(enemyTotal / enemies.length) : 0,
    matchTotal,
    teamSharePct: teamTotal > 0 ? Number(((playerValue / teamTotal) * 100).toFixed(1)) : 0,
    matchSharePct: matchTotal > 0 ? Number(((playerValue / matchTotal) * 100).toFixed(1)) : 0,
    rankInMatch,
    totalPlayers: participants.length,
  };
}

/**
 * Builds per-player AND team-average timeline series for Curve (Area) & Line charts.
 * Uses real per-player timeline points when returned by the API, or deterministic role-weighted
 * progression curves anchored to each participant's exact final metric value so every single
 * player in "Meu Time" or "Ambos os Times" has their own distinct curve!
 */
export interface MatchMultiSeriesData {
  rows: Array<Record<string, number>>;
  playerSeries: Array<{
    key: string;
    label: string;
    team: 'teamA' | 'teamB';
    isCurrentUser: boolean;
    finalValue: number;
  }>;
}

export function buildMatchMultiSeriesTimeline(
  match: MatchRecord,
  metric: MatchStatMetricKey,
  scope: 'individual' | 'team' | 'match'
): MatchMultiSeriesData {
  const player = match.participants.find((p) => p.isCurrentUser) ?? match.participants[0];
  const playerTeam = player?.team ?? 'teamA';

  const scopedParticipants =
    scope === 'individual'
      ? player
        ? [player]
        : []
      : scope === 'team'
        ? match.participants.filter((p) => p.team === playerTeam)
        : match.participants;

  const minutes =
    match.timeline.length > 0
      ? match.timeline.map((t) => t.minute)
      : [0, 5, 10, 15, 20, 25, Math.max(26, Math.round(match.durationSeconds / 60))];
  const maxMin = Math.max(1, minutes[minutes.length - 1]);

  const playerSeries = scopedParticipants.map((p, idx) => ({
    key: `p_${idx}`,
    label: p.isCurrentUser ? `${p.character} (Você)` : p.character,
    team: p.team,
    isCurrentUser: Boolean(p.isCurrentUser),
    finalValue: p[metric],
  }));

  const rows: Array<Record<string, number>> = minutes.map((min, mIdx) => {
    const row: Record<string, number> = { minute: min };
    const ratio = min / maxMin;

    // Also include team averages for the "Média dos Times" view
    const tlPt = match.timeline[mIdx];
    if (tlPt && metric !== 'objectiveDamage') {
      if (metric === 'resourceTotal') {
        row.voce = tlPt.playerResource;
        row.mediaTime = tlPt.teamAvgResource;
        row.mediaInimiga = tlPt.enemyAvgResource;
      } else if (metric === 'damageToHeroes') {
        row.voce = tlPt.playerDamageCum;
        row.mediaTime = tlPt.teamAvgDamageCum;
        row.mediaInimiga = tlPt.enemyAvgDamageCum;
      } else if (metric === 'damageTaken') {
        row.voce = tlPt.playerDamageTakenCum;
        row.mediaTime = tlPt.teamAvgDamageTakenCum;
        row.mediaInimiga = tlPt.enemyAvgDamageTakenCum;
      } else if (metric === 'healingDone') {
        row.voce = tlPt.playerHealingCum;
        row.mediaTime = tlPt.teamAvgHealingCum;
        row.mediaInimiga = tlPt.enemyAvgHealingCum;
      }
    }

    let allySum = 0;
    let allyCount = 0;
    let enemySum = 0;
    let enemyCount = 0;

    for (let i = 0; i < scopedParticipants.length; i++) {
      const p = scopedParticipants[i];
      const key = `p_${i}`;
      let val = 0;

      if (p.playerTimeline && p.playerTimeline.length > 0) {
        // Interpolate closest real API timestamp
        let closest = p.playerTimeline[0];
        let bestDist = Math.abs(closest.minute - min);
        for (const pt of p.playerTimeline) {
          const d = Math.abs(pt.minute - min);
          if (d < bestDist) {
            bestDist = d;
            closest = pt;
          }
        }
        val = closest[metric];
      } else {
        // Deterministic curve shape per player & metric anchored exactly to 0 -> finalValue
        const curveExp =
          metric === 'objectiveDamage'
            ? 1.55
            : metric === 'damageToHeroes'
              ? 1.25 + ((i % 3) - 1) * 0.08
              : metric === 'resourceTotal'
                ? 1.05 + ((i % 4) - 1.5) * 0.04
                : 1.18 + ((i % 3) - 1) * 0.06;
        const baseVal =
          metric === 'resourceTotal' && min === 0 ? 500 : Math.round(p[metric] * Math.pow(ratio, curveExp));
        val = min === maxMin ? p[metric] : baseVal;
      }

      row[key] = val;
      if (p.team === playerTeam) {
        allySum += val;
        allyCount += 1;
      } else {
        enemySum += val;
        enemyCount += 1;
      }
      if (p.isCurrentUser && row.voce === undefined) {
        row.voce = val;
      }
    }

    if (row.voce === undefined && player) {
      row.voce = Math.round(player[metric] * Math.pow(ratio, 1.4));
    }
    if (row.mediaTime === undefined) {
      row.mediaTime = allyCount > 0 ? Math.round(allySum / allyCount) : 0;
    }
    if (row.mediaInimiga === undefined) {
      const enemiesAll = match.participants.filter((p) => p.team !== playerTeam);
      if (enemyCount > 0) {
        row.mediaInimiga = Math.round(enemySum / enemyCount);
      } else if (enemiesAll.length > 0) {
        const avgFinal =
          enemiesAll.reduce((s, p) => s + p[metric], 0) / enemiesAll.length;
        row.mediaInimiga = Math.round(avgFinal * Math.pow(ratio, 1.4));
      } else {
        row.mediaInimiga = 0;
      }
    }

    return row;
  });

  return { rows, playerSeries };
}

// --- Post-Match Turning Points Analyzer ---

export interface TurningPointInsight {
  minute: number;
  delta: number;
  direction: 'surge' | 'drop';
  headline: string;
}

export function detectTurningPoints(
  timeline: MatchTimelinePoint[],
  resourceUnit: string
): TurningPointInsight[] {
  if (timeline.length < 2) return [];
  const swings: TurningPointInsight[] = [];

  for (let i = 1; i < timeline.length; i++) {
    const prev = timeline[i - 1];
    const curr = timeline[i];
    const delta = curr.teamADiff - prev.teamADiff;
    if (Math.abs(delta) < 500) continue;

    swings.push({
      minute: curr.minute,
      delta,
      direction: delta >= 0 ? 'surge' : 'drop',
      headline:
        delta >= 0
          ? `Aceleração de +${delta.toLocaleString('pt-BR')} ${resourceUnit} no min ${curr.minute}`
          : `Queda de ${delta.toLocaleString('pt-BR')} ${resourceUnit} no min ${curr.minute}`,
    });
  }

  return swings
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
    .slice(0, 3)
    .sort((a, b) => a.minute - b.minute);
}

// --- Draft & Counter-Pick Matrix Engine ---

export interface DraftEvaluation {
  allyWinProbability: number;
  synergyBonus: number;
  counterAdvantage: number;
  detectedCounters: Array<{ ally: string; enemy: string; favors: 'ally' | 'enemy' }>;
  recommendedCounters: TierEntry[];
}

export function evaluateDraftMatchup(
  allies: TierEntry[],
  enemies: TierEntry[],
  fullRoster: TierEntry[]
): DraftEvaluation {
  const allyAvgWr =
    allies.length > 0 ? allies.reduce((s, c) => s + c.winRate, 0) / allies.length : 50;
  const enemyAvgWr =
    enemies.length > 0 ? enemies.reduce((s, c) => s + c.winRate, 0) / enemies.length : 50;

  let counterScore = 0;
  const detectedCounters: Array<{ ally: string; enemy: string; favors: 'ally' | 'enemy' }> = [];

  for (const ally of allies) {
    for (const enemy of enemies) {
      if (enemy.counters.includes(ally.name)) {
        counterScore += 1.6;
        detectedCounters.push({ ally: ally.name, enemy: enemy.name, favors: 'ally' });
      }
      if (ally.counters.includes(enemy.name)) {
        counterScore -= 1.6;
        detectedCounters.push({ ally: ally.name, enemy: enemy.name, favors: 'enemy' });
      }
    }
  }

  let synergyBonus = 0;
  for (let i = 0; i < allies.length; i++) {
    for (let j = i + 1; j < allies.length; j++) {
      if (
        allies[i].synergies.includes(allies[j].name) ||
        allies[j].synergies.includes(allies[i].name)
      ) {
        synergyBonus += 1.1;
      }
    }
  }

  const rawProb = 50 + (allyAvgWr - enemyAvgWr) * 0.9 + counterScore + synergyBonus;
  const allyWinProbability = Number(Math.min(72, Math.max(28, rawProb)).toFixed(1));

  const pickedIds = new Set([...allies, ...enemies].map((c) => c.id));
  const enemyCounterNames = new Set(enemies.flatMap((e) => e.counters));
  const recommendedCounters = fullRoster
    .filter((c) => !pickedIds.has(c.id))
    .sort((a, b) => {
      const aHit = enemyCounterNames.has(a.name) ? 10 : 0;
      const bHit = enemyCounterNames.has(b.name) ? 10 : 0;
      return bHit + b.winRate - (aHit + a.winRate);
    })
    .slice(0, 4);

  return {
    allyWinProbability,
    synergyBonus: Number(synergyBonus.toFixed(1)),
    counterAdvantage: Number(counterScore.toFixed(1)),
    detectedCounters,
    recommendedCounters,
  };
}

// --- WCAG AA Contrast Helpers ---

export function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9A-Fa-f]{6}$/.test(clean)) return null;
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

export function relativeLuminance(hex: string): number {
  const rgb = hexToRgb(hex);
  if (!rgb) return 0;
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(rgb.r) + 0.7152 * toLinear(rgb.g) + 0.0722 * toLinear(rgb.b);
}

export function computeContrastRatio(hex1: string, hex2: string): number {
  const l1 = relativeLuminance(hex1);
  const l2 = relativeLuminance(hex2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

export function resolveAccessibleThemeColors(
  accentHex: string,
  isDark: boolean,
  canvasHexOverride?: string
): {
  accent: string;
  accentSoft: string;
  accentFg: string;
  surfaceTint: string;
  contrastOnCanvas: number;
} {
  const canvasHex = canvasHexOverride ?? (isDark ? '#0B0F17' : '#FFFFFF');
  const parsed = hexToRgb(accentHex) ?? { r: 59, g: 130, b: 246 };
  let { r, g, b } = parsed;

  let currentHex = rgbToHex(r, g, b);
  let ratio = computeContrastRatio(currentHex, canvasHex);

  for (let i = 0; i < 10 && ratio < 4.5; i++) {
    if (isDark) {
      r = Math.min(255, r + (255 - r) * 0.18);
      g = Math.min(255, g + (255 - g) * 0.18);
      b = Math.min(255, b + (255 - b) * 0.18);
    } else {
      r = Math.max(0, r * 0.84);
      g = Math.max(0, g * 0.84);
      b = Math.max(0, b * 0.84);
    }
    currentHex = rgbToHex(r, g, b);
    ratio = computeContrastRatio(currentHex, canvasHex);
  }

  const contrastDarkText = computeContrastRatio(currentHex, '#0B0F17');
  const contrastWhiteText = computeContrastRatio(currentHex, '#FFFFFF');
  const accentFg = contrastDarkText >= contrastWhiteText ? '#0B0F17' : '#FFFFFF';

  const finalRgb = hexToRgb(currentHex) ?? parsed;
  const accentSoft = `rgba(${finalRgb.r}, ${finalRgb.g}, ${finalRgb.b}, ${isDark ? 0.18 : 0.13})`;
  const surfaceTint = `rgba(${finalRgb.r}, ${finalRgb.g}, ${finalRgb.b}, ${isDark ? 0.09 : 0.06})`;

  return {
    accent: currentHex,
    accentSoft,
    accentFg,
    surfaceTint,
    contrastOnCanvas: ratio,
  };
}

// --- Player Activity Habits, Session Duration & Profile Aggregation ---

export function formatPlaytimeHours(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const totalMinutes = Math.round(safe / 60);
  if (totalMinutes < 60) {
    return `${totalMinutes}min`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
}

export interface PlayHabitsSummary {
  peakHoursLabel: string;
  avgActiveSessionMinutes: number;
  activeDaysPerWeek: number;
  activityBuckets: PlayerActivityBucket[];
}

export function computePlayerPlayHabits(
  sessions: Array<{ startTimestampMs: number; durationSeconds: number }>
): PlayHabitsSummary {
  const emptyBuckets: PlayerActivityBucket[] = [
    { label: 'Madrugada', rangeLabel: '00h–06h', matches: 0, sharePct: 0 },
    { label: 'Manhã', rangeLabel: '06h–12h', matches: 0, sharePct: 0 },
    { label: 'Tarde', rangeLabel: '12h–18h', matches: 0, sharePct: 0 },
    { label: 'Noite', rangeLabel: '18h–00h', matches: 0, sharePct: 0 },
  ];

  if (sessions.length === 0) {
    return {
      peakHoursLabel: '20h – 23h',
      avgActiveSessionMinutes: 0,
      activeDaysPerWeek: 0,
      activityBuckets: emptyBuckets,
    };
  }

  const hourCounts = new Array<number>(24).fill(0);
  const bucketCounts = [0, 0, 0, 0];
  const dayKeys = new Set<string>();

  const sorted = [...sessions].sort((a, b) => a.startTimestampMs - b.startTimestampMs);
  for (const s of sorted) {
    const d = new Date(s.startTimestampMs);
    const h = d.getHours();
    hourCounts[h] += 1;
    bucketCounts[Math.floor(h / 6)] += 1;
    dayKeys.add(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`);
  }

  // Find peak 3-hour sliding window
  let bestStartHour = 20;
  let bestWindowSum = -1;
  for (let h = 0; h < 24; h++) {
    const sum = hourCounts[h] + hourCounts[(h + 1) % 24] + hourCounts[(h + 2) % 24];
    if (sum > bestWindowSum) {
      bestWindowSum = sum;
      bestStartHour = h;
    }
  }
  const endHour = (bestStartHour + 3) % 24;
  const pad2 = (n: number) => n.toString().padStart(2, '0');
  const peakHoursLabel = `${pad2(bestStartHour)}h – ${pad2(endHour)}h`;

  // Group consecutive matches within 45 min gap into continuous active play sessions
  const SESSION_GAP_MS = 45 * 60 * 1000;
  let sessionCount = 0;
  let totalSessionSeconds = 0;
  let currentSessionStart = sorted[0].startTimestampMs;
  let currentSessionEnd = sorted[0].startTimestampMs + Math.max(300, sorted[0].durationSeconds) * 1000;

  for (let i = 1; i < sorted.length; i++) {
    const mStart = sorted[i].startTimestampMs;
    const mEnd = mStart + Math.max(300, sorted[i].durationSeconds) * 1000;
    if (mStart - currentSessionEnd <= SESSION_GAP_MS) {
      currentSessionEnd = Math.max(currentSessionEnd, mEnd);
    } else {
      sessionCount += 1;
      totalSessionSeconds += Math.max(300, (currentSessionEnd - currentSessionStart) / 1000);
      currentSessionStart = mStart;
      currentSessionEnd = mEnd;
    }
  }
  sessionCount += 1;
  totalSessionSeconds += Math.max(300, (currentSessionEnd - currentSessionStart) / 1000);

  const avgActiveSessionMinutes = Math.max(
    18,
    Math.round(totalSessionSeconds / sessionCount / 60)
  );

  // Estimate active days per week across span of matches
  const spanDays = Math.max(
    7,
    Math.ceil((sorted[sorted.length - 1].startTimestampMs - sorted[0].startTimestampMs) / (24 * 3600 * 1000)) + 1
  );
  const activeDaysPerWeek = Math.min(
    7,
    Math.max(1, Number(((dayKeys.size / spanDays) * 7).toFixed(1)))
  );

  const total = sorted.length;
  const activityBuckets: PlayerActivityBucket[] = emptyBuckets.map((b, idx) => ({
    ...b,
    matches: bucketCounts[idx],
    sharePct: Math.round((bucketCounts[idx] / total) * 100),
  }));

  return {
    peakHoursLabel,
    avgActiveSessionMinutes,
    activeDaysPerWeek,
    activityBuckets,
  };
}

function stableHashStr(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function buildLocalPlayerProfile(
  account: LinkedAccount,
  game: GameAdapter,
  liveCatalog: LiveGameCatalog | null,
  activeProvider: ApiProviderConfig
): PlayerProfileData {
  const hash = stableHashStr(`${game.id}:${account.identifier}`);
  const ddragonV = liveCatalog?.fullVersion || game.ddragonVersion || '16.24.1';
  const heroesPool = liveCatalog?.heroes?.length ? liveCatalog.heroes : game.tierList;

  const adjustedWr = Number(
    Math.min(69, Math.max(41, account.winRate + activeProvider.winrateOffset * 0.6)).toFixed(1)
  );
  const adjustedKda = Number((account.avgKda * activeProvider.kdaMultiplier).toFixed(2));
  const totalMatches = Math.max(10, account.recentMatchesCount);
  const wins = Math.round((adjustedWr / 100) * totalMatches);
  const losses = Math.max(0, totalMatches - wins);
  const totalPlaytimeSeconds = Math.round(account.hoursPlayed30d * 3600);

  // Pick top 5 heroes anchored by real match history characters + catalog heroes
  const matchHeroNames = Array.from(
    new Set(game.matches.map((m) => m.playerCharacter.toLowerCase()))
  );
  const prioritized: TierEntry[] = [];
  for (const name of matchHeroNames) {
    const found = heroesPool.find(
      (h) => h.name.toLowerCase() === name || h.assetKey.toLowerCase() === name
    );
    if (found && !prioritized.some((p) => p.id === found.id)) {
      prioritized.push(found);
    }
  }
  for (let i = 0; i < heroesPool.length && prioritized.length < 5; i++) {
    const idx = (hash + i * 7) % heroesPool.length;
    const candidate = heroesPool[idx];
    if (candidate && !prioritized.some((p) => p.id === candidate.id)) {
      prioritized.push(candidate);
    }
  }

  const weights = [0.34, 0.25, 0.18, 0.13, 0.1];
  const topHeroes: PlayerTopHeroStat[] = prioritized.slice(0, 5).map((h, idx) => {
    const w = weights[idx] ?? 0.1;
    const mCount = Math.max(2, Math.round(totalMatches * w));
    const hWr = Number(
      Math.min(76, Math.max(38, adjustedWr + (idx === 0 ? 4.2 : idx === 1 ? 1.8 : -1.5 * idx))).toFixed(1)
    );
    const hWins = Math.min(mCount, Math.round((hWr / 100) * mCount));
    const hKda = Number(Math.max(1.4, adjustedKda + (idx === 0 ? 0.55 : -0.2 * idx)).toFixed(2));
    return {
      heroId: h.id,
      assetKey: h.assetKey,
      name: h.name,
      role: h.functions?.[0] ?? h.role,
      portraitUrl:
        h.portraitUrl ??
        (game.id === 'lol'
          ? `https://ddragon.leagueoflegends.com/cdn/${ddragonV}/img/champion/${h.assetKey}.png`
          : undefined),
      matches: mCount,
      wins: hWins,
      winRate: hWr,
      kda: hKda,
      timePlayedSeconds: Math.round(totalPlaytimeSeconds * w),
    };
  });

  // Preferred lane/role
  const preferredRole =
    game.id === 'lol'
      ? game.matches[0]?.playerRole || topHeroes[0]?.role || 'Meio'
      : topHeroes[0]?.role || 'Assassino';
  const preferredRoleSharePct = 52 + (hash % 22);

  // Build realistic multi-match sessions (2-3 back-to-back games per active session)
  const baseNow = Date.now();
  const peakStart = 19 + (hash % 3); // 19h..21h evening gamers typical peak
  const syntheticSessions: Array<{ startTimestampMs: number; durationSeconds: number }> = [];
  const totalSampled = Math.min(36, totalMatches);
  let cursor = 0;
  let dayIdx = 0;
  while (cursor < totalSampled) {
    const gamesInSession = 2 + ((hash + dayIdx) % 2); // 2 or 3 consecutive matches per session
    const modeSlot = (hash + dayIdx * 5) % 10;
    const sessionStartHour =
      modeSlot < 6
        ? (peakStart + (dayIdx % 2)) % 24
        : modeSlot < 8
          ? 14 + (dayIdx % 3)
          : modeSlot === 8
            ? 10
            : 0;
    const sessionBase = new Date(baseNow - dayIdx * 24 * 3600 * 1000);
    sessionBase.setHours(sessionStartHour, (dayIdx * 17) % 50, 0, 0);
    let currentMs = sessionBase.getTime();

    for (let g = 0; g < gamesInSession && cursor < totalSampled; g++) {
      const dur = 1650 + ((hash + cursor * 137) % 520);
      syntheticSessions.push({
        startTimestampMs: currentMs,
        durationSeconds: dur,
      });
      // Next match starts 4-8 minutes after previous match ends
      currentMs += (dur + 360) * 1000;
      cursor += 1;
    }
    dayIdx += 1 + ((hash + dayIdx) % 2 === 0 ? 0 : 1);
  }

  const habits = computePlayerPlayHabits(syntheticSessions);

  // Recent 8-match player performance curve
  const performanceSeries: PlayerPerformancePoint[] = Array.from({ length: 8 }, (_, idx) => {
    const hero = topHeroes[idx % topHeroes.length];
    const isWin = ((hash + idx * 3) % 10) < Math.round(adjustedWr / 10);
    const kdaVal = Number(
      Math.max(1.1, adjustedKda + (isWin ? 0.9 : -0.7) + (((hash + idx * 17) % 10) - 5) * 0.18).toFixed(2)
    );
    const resBase = game.id === 'deadlock' ? 1240 : 425;
    const dmgBase = game.id === 'deadlock' ? 1120 : 860;
    const wrCum = Number(
      Math.min(72, Math.max(40, adjustedWr - 3.2 + idx * 0.55 + (isWin ? 1.1 : -0.8))).toFixed(1)
    );
    return {
      label: `P${idx + 1}`,
      result: isWin ? 'win' : 'loss',
      heroName: hero?.name ?? game.matches[0]?.playerCharacter ?? 'Herói',
      kda: kdaVal,
      resourcePerMin: Math.round(resBase + (isWin ? 75 : -45) + ((hash + idx * 29) % 85)),
      damagePerMin: Math.round(dmgBase + (isWin ? 110 : -80) + ((hash + idx * 41) % 140)),
      winRateCum: wrCum,
    };
  });

  // Never inject hardcoded game.matches or unrelated global liveCatalog.liveMatches into a player's history
  const combinedMatches: MatchRecord[] = [];

  const avgDeaths = Number((3.6 + (hash % 18) * 0.1).toFixed(1));
  const avgKills = Number((adjustedKda * avgDeaths * 0.52).toFixed(1));
  const avgAssists = Number(Math.max(2.5, adjustedKda * avgDeaths - avgKills).toFixed(1));

  // Official avatar: Riot Data Dragon profileicon for LoL, top hero portrait for Deadlock
  const iconIds = [4568, 4645, 5367, 5027, 4882, 5495];
  const avatarUrl =
    game.id === 'lol'
      ? `https://ddragon.leagueoflegends.com/cdn/${ddragonV}/img/profileicon/${iconIds[hash % iconIds.length]}.png`
      : topHeroes[0]?.portraitUrl;

  return {
    gameId: game.id,
    identifier: account.identifier,
    displayName: account.identifier,
    avatarUrl,
    steamProfileUrl:
      game.id === 'deadlock'
        ? steamAccountIdToProfileUrl(account.identifier) ?? undefined
        : undefined,
    region: account.region,
    rankLabel: account.rankLabel,
    rankImageUrl: getRankEmblemUrl(game.id, account.rankLabel) ?? undefined,
    lpOrRating: account.lpOrRating,
    sourceMode: 'linked-account',
    sourceLabel: `${activeProvider.shortName} · Conta salva no cookie`,
    totalMatches,
    wins,
    losses,
    winRate: adjustedWr,
    avgKda: adjustedKda,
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
    matches: combinedMatches,
  };
}

// =============================================================================
// OFFICIAL RANK EMBLEMS (RIOT COMMUNITYDRAGON + VALVE DEADLOCK API)
// =============================================================================

const LOL_RANK_MAP: Array<{ match: RegExp; key: string }> = [
  { match: /desafiante|challenger/i, key: 'challenger' },
  { match: /gr[aã]o-?mestre|grandmaster/i, key: 'grandmaster' },
  { match: /\bmestre\b|\bmaster\b/i, key: 'master' },
  { match: /diamante|diamond/i, key: 'diamond' },
  { match: /esmeralda|emerald/i, key: 'emerald' },
  { match: /platina|platinum/i, key: 'platinum' },
  { match: /ouro|gold/i, key: 'gold' },
  { match: /prata|silver/i, key: 'silver' },
  { match: /bronze/i, key: 'bronze' },
  { match: /ferro|iron/i, key: 'iron' },
];

const DEADLOCK_RANK_TIERS: Array<{ match: RegExp; tier: number }> = [
  { match: /eternus/i, tier: 11 },
  { match: /ascendant/i, tier: 10 },
  { match: /phantom/i, tier: 9 },
  { match: /oracle/i, tier: 8 },
  { match: /archon/i, tier: 7 },
  { match: /emissary/i, tier: 6 },
  { match: /ritualist/i, tier: 5 },
  { match: /arcanist/i, tier: 4 },
  { match: /alchemist/i, tier: 3 },
  { match: /seeker/i, tier: 2 },
  { match: /initiate/i, tier: 1 },
];

function parseRomanOrDigitSubrank(label: string): number {
  const m = label.match(/\b(VI|IV|V|III|II|I|[1-6])\b/i);
  if (!m) return 4;
  const tok = m[1].toUpperCase();
  if (tok === 'I') return 1;
  if (tok === 'II') return 2;
  if (tok === 'III') return 3;
  if (tok === 'IV') return 4;
  if (tok === 'V') return 5;
  if (tok === 'VI') return 6;
  const n = Number(tok);
  return Number.isFinite(n) ? Math.max(1, Math.min(6, n)) : 4;
}

export function getRankEmblemUrl(
  gameId: string,
  rankLabel?: string,
  explicitUrl?: string
): string | null {
  if (explicitUrl && /^https?:\/\//i.test(explicitUrl)) return explicitUrl;
  const label = (rankLabel || '').trim();
  if (!label) return null;

  if (gameId === 'lol') {
    const found = LOL_RANK_MAP.find((r) => r.match.test(label));
    if (!found) return null;
    return `https://raw.communitydragon.org/latest/plugins/rcp-fe-lol-static-assets/global/default/images/ranked-mini-crests/${found.key}.svg`;
  }

  if (gameId === 'deadlock') {
    const found = DEADLOCK_RANK_TIERS.find((r) => r.match.test(label));
    if (!found) return null;
    const sub = parseRomanOrDigitSubrank(label);
    return `https://api.deadlock-api.com/v1/assets/ranks/${found.tier}/${sub}/image`;
  }

  return null;
}

// =============================================================================
// STEAM PROFILE URL RESOLVER (STEAM3 ACCOUNT_ID -> STEAM64 PROFILE LINK)
// =============================================================================

const STEAM64_OFFSET = 76561197960265728n;

export function steamAccountIdToProfileUrl(identifierOrUrl?: string): string | null {
  if (!identifierOrUrl) return null;
  const trimmed = identifierOrUrl.trim();
  if (/^https?:\/\/steamcommunity\.com\//i.test(trimmed)) {
    return trimmed;
  }
  const cleanDigits = trimmed.replace(/^steam:/i, '').trim();
  if (/^\d{17}$/.test(cleanDigits)) {
    return `https://steamcommunity.com/profiles/${cleanDigits}/`;
  }
  if (/^\d{5,11}$/.test(cleanDigits)) {
    try {
      const steam64 = BigInt(cleanDigits) + STEAM64_OFFSET;
      return `https://steamcommunity.com/profiles/${steam64.toString()}/`;
    } catch {
      return null;
    }
  }
  if (/^steam:/i.test(trimmed)) {
    const vanity = trimmed.replace(/^steam:/i, '').trim();
    if (/^[a-zA-Z0-9_-]{2,32}$/.test(vanity)) {
      return `https://steamcommunity.com/search/users/#text=${encodeURIComponent(vanity)}`;
    }
  }
  return null;
}

/**
 * Normalizes a Deadlock Steam identifier (Steam3 account_id, "steam:12345", or 17-digit Steam64)
 * into a canonical numeric Steam3 account_id string. Returns null if not numeric.
 */
export function normalizeDeadlockAccountId(input?: string): string | null {
  if (!input) return null;
  const clean = input.trim().replace(/^steam:/i, '').trim();
  if (/^\d{17}$/.test(clean)) {
    try {
      const diff = BigInt(clean) - STEAM64_OFFSET;
      if (diff > 0n && diff <= 4294967295n) {
        return diff.toString();
      }
      return null;
    } catch {
      return null;
    }
  }
  if (/^\d{1,12}$/.test(clean)) {
    return clean;
  }
  return null;
}

/**
 * Picks the exact or closest matching Steam search hit for a query so linking/syncing
 * never accidentally attaches an unrelated player's account_id.
 */
export function selectBestSteamSearchHit<T extends { id: string; displayName: string }>(
  hits: T[],
  rawQuery: string
): T | null {
  if (!hits.length) return null;
  const clean = rawQuery.trim().replace(/^steam:/i, '').trim();
  const normalizedId = normalizeDeadlockAccountId(clean);
  if (normalizedId) {
    const byId = hits.find((h) => h.id === normalizedId);
    if (byId) return byId;
  }
  const lower = clean.toLowerCase();
  const exactName = hits.find((h) => h.displayName.trim().toLowerCase() === lower);
  if (exactName) return exactName;
  const prefixName = hits.find((h) => h.displayName.trim().toLowerCase().startsWith(lower));
  if (prefixName) return prefixName;
  if (lower.length >= 3) {
    const containsName = hits.find((h) => h.displayName.trim().toLowerCase().includes(lower));
    if (containsName) return containsName;
  }
  return null;
}

// =============================================================================
// DEADLOCK PER-LEVEL (BOON) ATTRIBUTE SCALING (1..35)
// =============================================================================

export interface DeadlockScaledStats {
  level: number;
  hp: number;
  lightMelee: number;
  heavyMelee: number;
  bulletDamageBonus: number;
  bulletDamageTotal?: number;
  spiritPowerBonus: number;
  bulletResistBonus: number;
  spiritResistBonus: number;
  moveSpeed: number;
  sprintSpeed: number;
  stamina: number;
}

export function computeDeadlockLevelStats(
  base: HeroBaseStats,
  level: number
): DeadlockScaledStats {
  const safeLevel = Math.max(1, Math.min(35, Math.round(level)));
  const boons = safeLevel - 1;
  const hp = Math.round((base.hp ?? 550) + (base.hpPerLevel ?? 35) * boons);
  const meleeGain = (base.meleePerLevel ?? 1.5) * boons;
  const lightMelee = Number(((base.lightMelee ?? 50) + meleeGain).toFixed(1));
  const heavyMelee = Number(((base.heavyMelee ?? 116) + meleeGain * 2.32).toFixed(1));
  const bulletDamageBonus = Number(((base.bulletDmgPerLevel ?? 0) * boons).toFixed(2));
  const bulletDamageTotal =
    base.baseBulletDamage !== undefined
      ? Number((base.baseBulletDamage + bulletDamageBonus).toFixed(2))
      : undefined;
  const spiritPowerBonus = Number(((base.spiritPowerPerLevel ?? 0) * boons).toFixed(1));
  const bulletResistBonus = Number(((base.bulletResistPerLevel ?? 0) * boons).toFixed(1));
  const spiritResistBonus = Number(((base.spiritResistPerLevel ?? 0) * boons).toFixed(1));

  return {
    level: safeLevel,
    hp,
    lightMelee,
    heavyMelee,
    bulletDamageBonus,
    bulletDamageTotal,
    spiritPowerBonus,
    bulletResistBonus,
    spiritResistBonus,
    moveSpeed: base.moveSpeed ?? 6.5,
    sprintSpeed: base.sprintSpeed ?? 1.5,
    stamina: base.stamina ?? 3,
  };
}

// =============================================================================
// SPECIALIZED CROSS-GAME PATCH BALANCE PARSER (BUFFS / NERFS / SYSTEM)
// =============================================================================

const BUFF_SIGNALS =
  /\b(increased|buffed|improved|faster|bonus|now also|added|higher|aumentad[oa]|aumento|melhoria|melhorad[oa]|fortalecid[oa]|fortalecimento|mais dano|redu[çc][aã]o de recarga|recarga reduzida|cooldown reduced|reload time reduced|mana cost reduced|custo reduzido|respawn time reduced)\b/i;
const NERF_SIGNALS =
  /\b(reduced|decreased|nerfed|lowered|removed|slower|no longer|cooldown increased|aumentada a recarga|reduzid[oa]|redu[çc][aã]o|diminui[çc][aã]o|enfraquecid[oa]|enfraquecimento|menor dano|dano reduzido|health reduced|hp reduced)\b/i;

const BOILERPLATE_PATCH_LINE =
  /^(store\.steampowered\.com|https?:\/\/|deadlock\s*-\s*.+\s*-\s*steam news|steam news|view full event|see full patch)/i;

const SYSTEM_SECTION_HEADER =
  /^(general|geral|general changes|map|mapa|map changes|system|sistema|items?|itens|weapon items?|vitality items?|spirit items?|bugs?|bug fixes|fixes|ui|audio|urn|mid-?boss|objectives?|troopers?|haunts?|crates?|ranked|matchmaking|misc|miscellaneous|hero changes|her[oó]is)$/i;

export function parsePatchBalanceChanges(
  highlights: string[],
  heroNames: string[] = []
): {
  buffs: PatchBalanceItem[];
  nerfs: PatchBalanceItem[];
  adjustments: PatchBalanceItem[];
  systemChanges: string[];
} {
  const buffs: PatchBalanceItem[] = [];
  const nerfs: PatchBalanceItem[] = [];
  const adjustments: PatchBalanceItem[] = [];
  const systemChanges: string[] = [];

  const sortedHeroNames = [...heroNames]
    .filter((n) => n.trim().length >= 3)
    .sort((a, b) => b.length - a.length);
  const heroNameLowerMap = new Map<string, string>();
  for (const hn of sortedHeroNames) {
    heroNameLowerMap.set(hn.toLowerCase().trim(), hn);
  }

  let activeSectionHero: string | null = null;

  for (const raw of highlights) {
    const trimmedRaw = raw.trim();
    if (!trimmedRaw) {
      activeSectionHero = null;
      continue;
    }
    const isBullet = /^[-•*]\s+/.test(trimmedRaw);
    const line = trimmedRaw.replace(/^[-•*]\s*/, '').trim();
    if (!line || BOILERPLATE_PATCH_LINE.test(line)) continue;

    // Detect standalone section headers (e.g. "Haze", "Haze:", "[Haze]" or "General Changes:")
    const headerCandidate = line.replace(/^\[|\]$/g, '').replace(/:$/, '').trim();
    if (!isBullet && headerCandidate.length <= 36) {
      if (SYSTEM_SECTION_HEADER.test(headerCandidate)) {
        activeSectionHero = null;
        continue;
      }
      const exactHero = heroNameLowerMap.get(headerCandidate.toLowerCase());
      if (exactHero) {
        activeSectionHero = exactHero;
        continue;
      }
    }

    if (line.length < 8) continue;

    // Match hero or named entity prefix "HeroName: change..." or known hero mention
    let target = '';
    const colonMatch = line.match(/^([A-ZÀ-Ý][\wÀ-ÿ' .-]{1,28}?)\s*(?:\([^)]+\))?\s*[:–—-]\s+(.+)$/);
    if (colonMatch) {
      const candidate = colonMatch[1].trim();
      if (!SYSTEM_SECTION_HEADER.test(candidate) && !/^deadlock$/i.test(candidate)) {
        target = heroNameLowerMap.get(candidate.toLowerCase()) || candidate;
      }
    }
    if (!target) {
      const lower = line.toLowerCase();
      for (const hn of sortedHeroNames) {
        const rx = new RegExp(`\\b${hn.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
        if (rx.test(lower)) {
          target = hn;
          break;
        }
      }
    }
    if (!target && activeSectionHero) {
      target = activeSectionHero;
    }

    if (!target) {
      systemChanges.push(line);
      continue;
    }

    const summary = colonMatch && target.toLowerCase() === colonMatch[1].trim().toLowerCase()
      ? colonMatch[2].trim()
      : line;

    const nerfCompoundRx =
      /\b(?:(?:cooldown|mana\s+cost|cost|reload\s+time|respawn\s+time)\s+(?:\w+\s+){0,2}increased|aumentad[oa]\s+a?\s*recarga|custo\s+(?:\w+\s+){0,2}aumentado)\b/gi;
    const buffCompoundRx =
      /\b(?:(?:cooldown|mana\s+cost|cost|reload\s+time|respawn\s+time)\s+(?:\w+\s+){0,2}reduced|redu[çc][aã]o\s+de\s+recarga|recarga\s+(?:\w+\s+){0,2}reduzida|custo\s+(?:\w+\s+){0,2}reduzido)\b/gi;

    const hasNerfCompound = nerfCompoundRx.test(summary);
    const hasBuffCompound = buffCompoundRx.test(summary);
    const scrubbedSummary = summary
      .replace(nerfCompoundRx, ' ')
      .replace(buffCompoundRx, ' ');

    const hasBuff = hasBuffCompound || BUFF_SIGNALS.test(scrubbedSummary);
    const hasNerf = hasNerfCompound || NERF_SIGNALS.test(scrubbedSummary);

    // Numeric arrow detection "from X to Y" when signals are ambiguous
    let numericDirection: 'buff' | 'nerf' | null = null;
    const fromTo = summary.match(/from\s+(-?\d+(?:\.\d+)?)\s*%?\s+to\s+(-?\d+(?:\.\d+)?)\s*%?/i);
    if (fromTo) {
      const a = Number(fromTo[1]);
      const b = Number(fromTo[2]);
      const lowerIsBetter = /cooldown|recarga|delay|cost|custo|reload|respawn/i.test(summary);
      if (Math.abs(b) !== Math.abs(a)) {
        numericDirection = lowerIsBetter
          ? Math.abs(b) < Math.abs(a)
            ? 'buff'
            : 'nerf'
          : Math.abs(b) > Math.abs(a)
            ? 'buff'
            : 'nerf';
      }
    }

    const finalDirection: 'buff' | 'nerf' | 'adjust' =
      hasBuff && hasNerf
        ? 'adjust'
        : hasBuff && !hasNerf
          ? 'buff'
          : hasNerf && !hasBuff
            ? 'nerf'
            : numericDirection === 'buff'
              ? 'buff'
              : numericDirection === 'nerf'
                ? 'nerf'
                : 'adjust';

    const statChanges = extractPatchStatChanges(summary, finalDirection);
    const entry: PatchBalanceItem = {
      target,
      direction: finalDirection,
      summary,
      ...(statChanges.length > 0 ? { statChanges } : {}),
    };

    if (finalDirection === 'buff') {
      buffs.push(entry);
    } else if (finalDirection === 'nerf') {
      nerfs.push(entry);
    } else {
      adjustments.push(entry);
    }
  }

  return { buffs, nerfs, adjustments, systemChanges };
}

// =============================================================================
// LOL OFFICIAL LANE INFERENCE (FOR DUAL FUNCTION + LANE TIER LIST FILTERS)
// =============================================================================

const LOL_KNOWN_LANES: Record<string, string[]> = {
  Aatrox: ['Topo'],
  Ahri: ['Meio'],
  Akali: ['Meio', 'Topo'],
  Akshan: ['Meio', 'Topo'],
  Alistar: ['Suporte'],
  Ambessa: ['Topo', 'Selva'],
  Amumu: ['Selva', 'Suporte'],
  Anivia: ['Meio'],
  Annie: ['Meio', 'Suporte'],
  Aphelios: ['Atirador'],
  Ashe: ['Atirador', 'Suporte'],
  AurelionSol: ['Meio'],
  Aurora: ['Meio', 'Topo'],
  Azir: ['Meio'],
  Bard: ['Suporte'],
  Belveth: ['Selva'],
  Blitzcrank: ['Suporte'],
  Brand: ['Suporte', 'Selva', 'Meio'],
  Braum: ['Suporte'],
  Briar: ['Selva'],
  Caitlyn: ['Atirador'],
  Camille: ['Topo'],
  Cassiopeia: ['Meio', 'Topo'],
  Chogath: ['Topo'],
  Corki: ['Atirador', 'Meio'],
  Darius: ['Topo'],
  Diana: ['Selva', 'Meio'],
  Draven: ['Atirador'],
  DrMundo: ['Topo'],
  Ekko: ['Selva', 'Meio'],
  Elise: ['Selva'],
  Evelynn: ['Selva'],
  Ezreal: ['Atirador'],
  Fiddlesticks: ['Selva'],
  Fiora: ['Topo'],
  Fizz: ['Meio'],
  Galio: ['Meio', 'Suporte'],
  Gangplank: ['Topo'],
  Garen: ['Topo'],
  Gnar: ['Topo'],
  Gragas: ['Topo', 'Selva'],
  Graves: ['Selva'],
  Gwen: ['Topo'],
  Hecarim: ['Selva'],
  Heimerdinger: ['Topo', 'Meio', 'Suporte'],
  Hwei: ['Meio', 'Suporte'],
  Illaoi: ['Topo'],
  Irelia: ['Topo', 'Meio'],
  Ivern: ['Selva'],
  Janna: ['Suporte'],
  JarvanIV: ['Selva'],
  Jax: ['Topo', 'Selva'],
  Jayce: ['Topo', 'Meio'],
  Jhin: ['Atirador'],
  Jinx: ['Atirador'],
  Kaisa: ['Atirador'],
  Kalista: ['Atirador'],
  Karma: ['Suporte', 'Meio'],
  Karthus: ['Selva'],
  Kassadin: ['Meio'],
  Katarina: ['Meio'],
  Kayle: ['Topo'],
  Kayn: ['Selva'],
  Kennen: ['Topo'],
  Khazix: ['Selva'],
  Kindred: ['Selva'],
  Kled: ['Topo'],
  KogMaw: ['Atirador'],
  KSante: ['Topo'],
  Leblanc: ['Meio'],
  LeeSin: ['Selva'],
  Leona: ['Suporte'],
  Lillia: ['Selva'],
  Lissandra: ['Meio'],
  Lucian: ['Atirador'],
  Lulu: ['Suporte'],
  Lux: ['Suporte', 'Meio'],
  Malphite: ['Topo'],
  Malzahar: ['Meio'],
  Maokai: ['Suporte', 'Selva', 'Topo'],
  MasterYi: ['Selva'],
  Mel: ['Meio', 'Suporte'],
  Milio: ['Suporte'],
  MissFortune: ['Atirador'],
  MonkeyKing: ['Selva', 'Topo'],
  Mordekaiser: ['Topo'],
  Morgana: ['Suporte', 'Selva'],
  Naafiri: ['Meio', 'Selva'],
  Nami: ['Suporte'],
  Nasus: ['Topo'],
  Nautilus: ['Suporte'],
  Neeko: ['Meio', 'Suporte'],
  Nidalee: ['Selva'],
  Nilah: ['Atirador'],
  Nocturne: ['Selva'],
  Nunu: ['Selva'],
  Olaf: ['Topo', 'Selva'],
  Orianna: ['Meio'],
  Ornn: ['Topo'],
  Pantheon: ['Suporte', 'Topo', 'Selva'],
  Poppy: ['Selva', 'Topo', 'Suporte'],
  Pyke: ['Suporte'],
  Qiyana: ['Meio', 'Selva'],
  Quinn: ['Topo'],
  Rakan: ['Suporte'],
  Rammus: ['Selva'],
  RekSai: ['Selva'],
  Rell: ['Suporte'],
  Renata: ['Suporte'],
  Renekton: ['Topo'],
  Rengar: ['Selva', 'Topo'],
  Riven: ['Topo'],
  Rumble: ['Topo'],
  Ryze: ['Meio'],
  Samira: ['Atirador'],
  Sejuani: ['Selva'],
  Senna: ['Suporte', 'Atirador'],
  Seraphine: ['Suporte', 'Atirador'],
  Sett: ['Topo'],
  Shaco: ['Selva', 'Suporte'],
  Shen: ['Topo'],
  Shyvana: ['Selva'],
  Singed: ['Topo'],
  Sion: ['Topo'],
  Sivir: ['Atirador'],
  Skarner: ['Selva'],
  Smolder: ['Atirador'],
  Sona: ['Suporte'],
  Soraka: ['Suporte'],
  Swain: ['Suporte', 'Meio'],
  Sylas: ['Meio', 'Selva'],
  Syndra: ['Meio'],
  TahmKench: ['Topo', 'Suporte'],
  Taliyah: ['Selva', 'Meio'],
  Talon: ['Meio', 'Selva'],
  Taric: ['Suporte'],
  Teemo: ['Topo'],
  Thresh: ['Suporte'],
  Tristana: ['Atirador', 'Meio'],
  Trundle: ['Topo', 'Selva'],
  Tryndamere: ['Topo'],
  TwistedFate: ['Meio'],
  Twitch: ['Atirador'],
  Udyr: ['Selva', 'Topo'],
  Urgot: ['Topo'],
  Varus: ['Atirador'],
  Vayne: ['Atirador', 'Topo'],
  Veigar: ['Meio'],
  Velkoz: ['Suporte', 'Meio'],
  Vex: ['Meio'],
  Vi: ['Selva'],
  Viego: ['Selva'],
  Viktor: ['Meio'],
  Vladimir: ['Meio', 'Topo'],
  Volibear: ['Topo', 'Selva'],
  Warwick: ['Selva', 'Topo'],
  Xayah: ['Atirador'],
  Xerath: ['Suporte', 'Meio'],
  XinZhao: ['Selva'],
  Yasuo: ['Meio', 'Topo'],
  Yone: ['Meio', 'Topo'],
  Yorick: ['Topo'],
  Yunara: ['Atirador'],
  Yuumi: ['Suporte'],
  Zac: ['Selva', 'Topo'],
  Zed: ['Meio', 'Selva'],
  Zeri: ['Atirador'],
  Ziggs: ['Atirador', 'Meio'],
  Zilean: ['Suporte'],
  Zoe: ['Meio'],
  Zyra: ['Suporte', 'Selva'],
};

export function inferLolChampionLanes(assetKeyOrName: string, functions: string[]): string[] {
  const direct = LOL_KNOWN_LANES[assetKeyOrName];
  if (direct) return direct;
  const clean = assetKeyOrName.replace(/[^a-zA-Z]/g, '');
  if (LOL_KNOWN_LANES[clean]) return LOL_KNOWN_LANES[clean];

  const primary = functions[0] ?? '';
  if (primary === 'Atirador') return ['Atirador'];
  if (primary === 'Suporte') return ['Suporte'];
  if (primary === 'Mago') return ['Meio', 'Suporte'];
  if (primary === 'Assassino') return ['Meio', 'Selva'];
  if (primary === 'Tanque') return ['Topo', 'Selva'];
  return ['Topo', 'Selva'];
}

// =============================================================================
// REUSABLE DYNAMIC ATLAS HUB REGISTRY SUMMARY (ZERO HARDCODED GAMES)
// =============================================================================

export interface SupportedGamesSummary {
  totalGames: number;
  totalPublicApis: number;
  totalLinkedAccounts: number;
  gameNamesList: string;
  perGame: Array<{
    id: string;
    name: string;
    shortName: string;
    developer: string;
    genre: string;
    patch: string;
    accentColor: string;
    apiCount: number;
    linkedCount: number;
    rosterCount: number;
  }>;
}

export function getSupportedGamesSummary(
  games: GameAdapter[],
  accounts: LinkedAccount[]
): SupportedGamesSummary {
  const perGame = games.map((g) => ({
    id: g.id,
    name: g.name,
    shortName: g.shortName,
    developer: g.developer,
    genre: g.genre,
    patch: g.patch,
    accentColor: g.theme.accent,
    apiCount: g.apiProviders.length,
    linkedCount: accounts.filter((a) => a.gameId === g.id).length,
    rosterCount: g.tierList.length,
  }));

  return {
    totalGames: games.length,
    totalPublicApis: perGame.reduce((s, g) => s + g.apiCount, 0),
    totalLinkedAccounts: accounts.length,
    gameNamesList: games.map((g) => g.name).join(' · '),
    perGame,
  };
}

// =============================================================================
// TACTICAL MAP ABILITY GEOMETRY CLASSIFIER (LINE / DASH / CONE / AREA)
// =============================================================================

export type AbilityShape = 'line' | 'dash' | 'cone' | 'area';

export interface AbilityShapeMeta {
  shape: AbilityShape;
  label: string;
  shortLabel: string;
  description: string;
}

const DASH_PATTERN =
  /\b(avan[çc]\w*|invest\w*|salt\w*|pul\w*|desliz\w*|teleport\w*|arremessa-se|lan[çc]a-se|voa\s+at[ée]|investida|dash\w*|leap\w*|blink\w*|lunge\w*|surge\w*|charge\w*|tackle\w*|pounce\w*|vault\w*|grapple\w*|zip\w*|roll\w*|tumble\w*|warp\w*|glide\w*|fly\w*|slam\w*)\b/i;

const CONE_PATTERN =
  /\b(em\s+cone|em\s+leque|cone\s+frontal|sopro\s+de|rajada\s+em\s+arco|espalh\w*\s+em\s+cone|in\s+a\s+cone|in\s+a\s+fan|shotgun\s+blast|cone-shaped)\b/i;

const LINE_PATTERN =
  /\b(onda\s+s[ôo]nica|proj[ée]til|linha\s+reta|em\s+linha|dispar\w*|feixe|laser|flecha|lan[çc]a\s+um|lan[çc]a\s+uma|orbe|esfera|tiro|seta|dardo|gancho|corrente|atira\w*|arremessa\s+um|arremessa\s+uma|skillshot|projectile|missile|beam|bolt|pierc\w*|linear|straight|hook|chain|snipe\w*|spear|dagger|orb|sonic\s+wave)\b/i;

const AREA_PATTERN =
  /\b([áa]rea|zona|c[íi]rculo|explos\w*|ao\s+redor|em\s+volta|campo|domo|tempestade|nevoeiro|po[çc]a|radius|zone|aura|around|circle|aoe|field|storm|quake|dome|vortex|nova)\b/i;

/**
 * Curated official ability geometry table for iconic League of Legends & Deadlock kits,
 * guaranteeing 100% accurate official shapes (e.g. Lee Sin Q = line, W = dash, E = area, R = line)
 * regardless of localized tooltip wording.
 */
const OFFICIAL_ABILITY_SHAPES: Record<string, Record<string, AbilityShape>> = {
  // League of Legends
  leesin: { q: 'line', w: 'dash', e: 'area', r: 'line' },
  ahri: { q: 'line', w: 'area', e: 'line', r: 'dash' },
  lux: { q: 'line', w: 'line', e: 'area', r: 'line' },
  caitlyn: { q: 'line', w: 'area', e: 'line', r: 'line' },
  jinx: { q: 'area', w: 'line', e: 'area', r: 'line' },
  ezreal: { q: 'line', w: 'line', e: 'dash', r: 'line' },
  thresh: { q: 'line', w: 'area', e: 'line', r: 'area' },
  yasuo: { q: 'line', w: 'line', e: 'dash', r: 'area' },
  yone: { q: 'line', w: 'cone', e: 'dash', r: 'line' },
  zed: { q: 'line', w: 'dash', e: 'area', r: 'dash' },
  syndra: { q: 'area', w: 'area', e: 'cone', r: 'line' },
  orianna: { q: 'line', w: 'area', e: 'line', r: 'area' },
  viktor: { q: 'line', w: 'area', e: 'line', r: 'area' },
  xerath: { q: 'line', w: 'area', e: 'line', r: 'area' },
  viego: { q: 'line', w: 'dash', e: 'area', r: 'dash' },
  jarvaniv: { q: 'line', w: 'area', e: 'area', r: 'dash' },
  darius: { q: 'area', w: 'area', e: 'cone', r: 'dash' },
  garen: { q: 'area', w: 'area', e: 'area', r: 'area' },
  aatrox: { q: 'line', w: 'line', e: 'dash', r: 'area' },
  renekton: { q: 'area', w: 'area', e: 'dash', r: 'area' },
  camille: { q: 'area', w: 'cone', e: 'dash', r: 'dash' },
  irelia: { q: 'dash', w: 'line', e: 'line', r: 'line' },
  kaisa: { q: 'area', w: 'line', e: 'area', r: 'dash' },
  ashe: { q: 'area', w: 'cone', e: 'line', r: 'line' },
  missfortune: { q: 'line', w: 'area', e: 'area', r: 'cone' },
  nautilus: { q: 'line', w: 'area', e: 'area', r: 'line' },
  leona: { q: 'area', w: 'area', e: 'line', r: 'area' },
  lulu: { q: 'line', w: 'area', e: 'area', r: 'area' },
  morgana: { q: 'line', w: 'area', e: 'area', r: 'area' },
  blitzcrank: { q: 'line', w: 'area', e: 'area', r: 'area' },
  pyke: { q: 'line', w: 'area', e: 'dash', r: 'area' },
  graves: { q: 'line', w: 'area', e: 'dash', r: 'cone' },
  khazix: { q: 'area', w: 'line', e: 'dash', r: 'area' },
  ekko: { q: 'line', w: 'area', e: 'dash', r: 'area' },
  sylas: { q: 'line', w: 'dash', e: 'dash', r: 'line' },
  akali: { q: 'cone', w: 'area', e: 'line', r: 'dash' },
  katarina: { q: 'line', w: 'area', e: 'dash', r: 'area' },
  annie: { q: 'line', w: 'cone', e: 'area', r: 'area' },
  cassiopeia: { q: 'area', w: 'area', e: 'line', r: 'cone' },
  mordekaiser: { q: 'line', w: 'area', e: 'line', r: 'area' },
  sett: { q: 'area', w: 'cone', e: 'area', r: 'dash' },
  // Deadlock (keys 1, 2, 3, 4)
  infernus: { '1': 'cone', '2': 'dash', '3': 'line', '4': 'area' },
  abrams: { '1': 'area', '2': 'dash', '3': 'area', '4': 'dash' },
  haze: { '1': 'line', '2': 'area', '3': 'line', '4': 'area' },
  wraith: { '1': 'line', '2': 'dash', '3': 'area', '4': 'line' },
  seven: { '1': 'line', '2': 'area', '3': 'line', '4': 'area' },
  vindicta: { '1': 'area', '2': 'dash', '3': 'line', '4': 'line' },
  paradox: { '1': 'area', '2': 'line', '3': 'line', '4': 'line' },
  lash: { '1': 'area', '2': 'dash', '3': 'cone', '4': 'area' },
  dynamo: { '1': 'line', '2': 'dash', '3': 'area', '4': 'area' },
  kelvin: { '1': 'area', '2': 'dash', '3': 'line', '4': 'area' },
  pocket: { '1': 'cone', '2': 'dash', '3': 'area', '4': 'area' },
  shiv: { '1': 'line', '2': 'dash', '3': 'area', '4': 'dash' },
  bebop: { '1': 'area', '2': 'area', '3': 'line', '4': 'line' },
  geist: { '1': 'area', '2': 'line', '3': 'cone', '4': 'line' },
  ladygeist: { '1': 'area', '2': 'line', '3': 'cone', '4': 'line' },
  grey_talon: { '1': 'line', '2': 'dash', '3': 'area', '4': 'line' },
  greytalon: { '1': 'line', '2': 'dash', '3': 'area', '4': 'line' },
  mcginnis: { '1': 'area', '2': 'area', '3': 'line', '4': 'area' },
  moandkrill: { '1': 'area', '2': 'dash', '3': 'cone', '4': 'area' },
  mirage: { '1': 'dash', '2': 'line', '3': 'line', '4': 'dash' },
  yamato: { '1': 'line', '2': 'dash', '3': 'cone', '4': 'area' },
  warden: { '1': 'area', '2': 'area', '3': 'line', '4': 'cone' },
  viscous: { '1': 'line', '2': 'area', '3': 'area', '4': 'dash' },
  ivy: { '1': 'area', '2': 'line', '3': 'area', '4': 'dash' },
  calico: { '1': 'cone', '2': 'dash', '3': 'area', '4': 'area' },
  holliday: { '1': 'area', '2': 'dash', '3': 'line', '4': 'line' },
  sinclair: { '1': 'line', '2': 'area', '3': 'line', '4': 'line' },
  vyper: { '1': 'line', '2': 'line', '3': 'dash', '4': 'line' },
};

function normalizeHeroShapeKey(heroName: string): string {
  return heroName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function resolveOfficialAbilityShape(
  heroName: string,
  abilityKey: string,
  abilityName: string,
  summary: string = '',
  isBasicAttack: boolean = false
): AbilityShape {
  if (isBasicAttack) return 'area';
  const hKey = normalizeHeroShapeKey(heroName);
  const k = abilityKey.trim().toLowerCase();
  const override = OFFICIAL_ABILITY_SHAPES[hKey]?.[k];
  if (override) return override;
  return classifyAbilityShape(abilityName, summary, false);
}

export function classifyAbilityShape(
  name: string,
  summary: string = '',
  isBasicAttack: boolean = false
): AbilityShape {
  if (isBasicAttack) return 'area';
  const combined = `${name} ${summary}`;

  // Prioritize explicit skillshot / projectile wording BEFORE loose dash words
  // (e.g. Lee Sin Q fires a projectile first and can recast to dash; Lux Q fires a sphere of light)
  const hasExplicitLine = LINE_PATTERN.test(combined);
  const hasExplicitDash = DASH_PATTERN.test(combined);
  const hasExplicitCone = CONE_PATTERN.test(combined);
  const hasExplicitArea = AREA_PATTERN.test(combined);

  if (hasExplicitCone) return 'cone';
  if (hasExplicitDash && hasExplicitLine) {
    if (/\b(í?mpeto|investida|dash|rush|salto|salta|pulo|pula|teleport|blink|leap|lunge)\b/i.test(name)) {
      return 'dash';
    }
    const dashIdx = combined.search(DASH_PATTERN);
    const lineIdx = combined.search(LINE_PATTERN);
    return dashIdx >= 0 && lineIdx >= 0 && dashIdx < lineIdx ? 'dash' : 'line';
  }
  if (hasExplicitDash) return 'dash';
  if (hasExplicitLine) return 'line';
  if (hasExplicitArea) return 'area';
  return 'area';
}

/**
 * True-to-game map range radius in 0..100 SVG coordinates:
 * - League of Legends (Summoner's Rift map11.png): 14,870 × 14,870 game units
 *   (e.g. Turret 775u -> 5.21%, Caitlyn AA 650u -> 4.37%, Lee Sin Q 1200u -> 8.07%)
 * - Deadlock (Midtown Build 6711+): radius 10,752 Hammer units -> diameter 21,504 HU.
 *   Verified across Valve /v1/assets/npc-units constants: 1 meter = 39.3700787 HU (1 HU = 1 inch)
 *   -> exact map diameter = 546.2 meters (546.2m × 546.2m).
 *   (e.g. Guardian 34m -> 6.22%, Walker 35m -> 6.41%, Patron 30m -> 5.49%, Vindicta 40m -> 7.32%)
 */
export const DEADLOCK_MAP_RADIUS_HU = 10752;
export const DEADLOCK_HU_PER_METER = 39.3700787;
export const DEADLOCK_MAP_DIAMETER_METERS = Number(
  ((DEADLOCK_MAP_RADIUS_HU * 2) / DEADLOCK_HU_PER_METER).toFixed(1)
); // 546.2m

export function computeTrueMapRadiusPct(
  value: number,
  unit: 'units' | 'meters',
  scaleMultiplier: number = 1
): number {
  const mapDiameter = unit === 'units' ? 14870 : DEADLOCK_MAP_DIAMETER_METERS;
  const rawPct = (Math.max(0, value) / mapDiameter) * 100 * scaleMultiplier;
  return Number(Math.max(0.85, Math.min(48, rawPct)).toFixed(2));
}

export function getAbilityShapeMeta(shape: AbilityShape): AbilityShapeMeta {
  switch (shape) {
    case 'dash':
      return {
        shape: 'dash',
        label: 'Investida',
        shortLabel: 'Investida',
        description: 'Trajetória de avanço/deslocamento com ponto de chegada',
      };
    case 'line':
      return {
        shape: 'line',
        label: 'Linha Reta',
        shortLabel: 'Linha',
        description: 'Projétil ou feixe linear direcional (rotacionável 360°)',
      };
    case 'cone':
      return {
        shape: 'cone',
        label: 'Cone',
        shortLabel: 'Cone',
        description: 'Alcance em leque/cone direcional à frente do herói',
      };
    case 'area':
    default:
      return {
        shape: 'area',
        label: 'Área (AoE)',
        shortLabel: 'Área',
        description: 'Alcance radial em torno do herói ou zona de efeito',
      };
  }
}

// =============================================================================
// CROSS-GAME RANKING PERCENTILE & COMPARATIVE ANALYTICS (PAINEL UNIFICADO)
// =============================================================================

export interface RankPercentileEstimate {
  topPercent: number; // e.g., 2.4 means Top 2.4% of ladder
  betterThanPercent: number; // e.g., 97.6 means better than 97.6% of players
  tierScore: number; // 0..100 normalized competitive standing
  ladderTierLabel: string; // e.g. "Elite", "Alto Elo", "Acima da Média"
}

const LOL_PERCENTILE_TABLE: Record<string, [number, number, number, number]> = {
  // [I, II, III, IV] cumulative Top % based on official Riot ranked distribution
  challenger: [0.02, 0.02, 0.02, 0.02],
  grandmaster: [0.08, 0.08, 0.08, 0.08],
  master: [0.5, 0.5, 0.5, 0.5],
  diamond: [1.3, 2.4, 3.4, 4.8],
  emerald: [6.8, 9.2, 12.0, 15.5],
  platinum: [19.5, 24.0, 29.0, 35.0],
  gold: [41.0, 47.0, 53.0, 59.0],
  silver: [65.0, 71.0, 77.0, 82.5],
  bronze: [87.0, 90.5, 93.5, 96.0],
  iron: [97.5, 98.5, 99.2, 99.7],
};

// Deadlock tiers 1..11 (Initiate .. Eternus) with 6 subranks (1 lowest, 6 highest inside tier)
const DEADLOCK_PERCENTILE_RANGES: Record<number, [number, number]> = {
  // [best subrank (6), lowest subrank (1)] Top %
  11: [0.15, 0.7], // Eternus
  10: [1.1, 3.4], // Ascendant
  9: [4.2, 8.2], // Phantom (subrank 4 ≈ 5.8%)
  8: [9.5, 15.5], // Oracle
  7: [17.5, 27.0], // Archon
  6: [30.0, 43.0], // Emissary
  5: [46.0, 60.0], // Ritualist
  4: [63.0, 75.0], // Arcanist
  3: [78.0, 87.5], // Alchemist
  2: [90.0, 95.5], // Seeker
  1: [96.8, 99.5], // Initiate
};

function classifyLadderBand(topPercent: number): string {
  if (topPercent <= 1.5) return 'Elite Global';
  if (topPercent <= 5) return 'Alto Elo';
  if (topPercent <= 15) return 'Competitivo Avançado';
  if (topPercent <= 35) return 'Acima da Média';
  if (topPercent <= 65) return 'Faixa Intermediária';
  return 'Em Evolução';
}

export function estimateRankPercentile(
  gameId: string,
  rankLabel?: string
): RankPercentileEstimate {
  const label = (rankLabel || '').trim();
  let topPercent = 50.0;

  if (gameId === 'lol') {
    const found = LOL_RANK_MAP.find((r) => r.match.test(label));
    if (found) {
      const table = LOL_PERCENTILE_TABLE[found.key];
      const div = Math.min(4, Math.max(1, parseRomanOrDigitSubrank(label)));
      topPercent = table[div - 1] ?? table[1];
    }
  } else if (gameId === 'deadlock') {
    const found = DEADLOCK_RANK_TIERS.find((r) => r.match.test(label));
    if (found) {
      const [bestPct, worstPct] = DEADLOCK_PERCENTILE_RANGES[found.tier] ?? [45, 55];
      const sub = Math.min(6, Math.max(1, parseRomanOrDigitSubrank(label)));
      // In Deadlock, subrank 6 is highest within a tier, subrank 1 is lowest
      const t = (6 - sub) / 5;
      topPercent = Number((bestPct + (worstPct - bestPct) * t).toFixed(1));
    }
  }

  const clampedTop = Number(Math.max(0.02, Math.min(99.8, topPercent)).toFixed(1));
  const betterThanPercent = Number((100 - clampedTop).toFixed(1));

  return {
    topPercent: clampedTop,
    betterThanPercent,
    tierScore: Math.round(betterThanPercent),
    ladderTierLabel: classifyLadderBand(clampedTop),
  };
}

export interface PerGameUnifiedStats {
  gameId: string;
  gameName: string;
  shortName: string;
  accentColor: string;
  accountsCount: number;
  primaryIdentifier: string;
  region: string;
  rankLabel: string;
  lpOrRating: string;
  topPercent: number;
  betterThanPercent: number;
  ladderTierLabel: string;
  hours30d: number;
  hoursSharePct: number;
  matchesCount: number;
  winRate: number;
  avgKda: number;
  avgDamagePerMin: number;
  avgDamagePerMatch: number;
  avgEconomyPerMin: number;
  avgEconomyPerMatch: number;
  economyName: string;
  economyUnit: string;
  avgDamageTakenPerMin: number;
  avgHealingPerMatch: number;
  avgObjectiveDamage: number;
  avgMatchDurationSec: number;
  normalizedScores: {
    ranking: number;
    winRate: number;
    kda: number;
    damage: number;
    economy: number;
  };
}

export interface GamePairwiseComparison {
  leaderGameId: string;
  leaderGameName: string;
  otherGameId: string;
  otherGameName: string;
  rankingBetterByPct: number; // positive means leader is higher percentile
  winrateDeltaPp: number;
  kdaBetterByPct: number;
  damageEfficiencyDeltaPct: number;
  economyEfficiencyDeltaPct: number;
  headline: string;
}

export interface CrossGameComparisonSummary {
  perGame: PerGameUnifiedStats[];
  comparisons: GamePairwiseComparison[];
  globalTopPercent: number;
  globalBetterThanPercent: number;
  globalLadderBand: string;
  totalHours30d: number;
  totalMatches: number;
  weightedWinRate: number;
  weightedKda: number;
  avgDamagePerMin: number;
  avgDamagePerMatch: number;
  avgEconomyPerMin: number;
  avgDamageTakenPerMin: number;
  avgHealingPerMatch: number;
  avgMatchDurationMin: number;
  bestRankGameId: string | null;
  bestWinrateGameId: string | null;
  mostPlayedGameId: string | null;
  recentForm: Array<'win' | 'loss'>;
}

const GAME_METRIC_BASELINES: Record<string, { dpm: number; ecoPerMin: number }> = {
  lol: { dpm: 720, ecoPerMin: 400 },
  deadlock: { dpm: 1020, ecoPerMin: 1120 },
};

function clampScore(v: number): number {
  return Math.max(10, Math.min(99, Math.round(v)));
}

export function computeCrossGameComparison(
  games: GameAdapter[],
  accounts: LinkedAccount[],
  matchesByGame: Record<string, MatchRecord[]>
): CrossGameComparisonSummary {
  const totalHoursAll = accounts.reduce((s, a) => s + a.hoursPlayed30d, 0);

  const perGame: PerGameUnifiedStats[] = [];

  for (const game of games) {
    const gameAccounts = accounts.filter((a) => a.gameId === game.id);
    if (gameAccounts.length === 0) continue;

    const totalMatches = gameAccounts.reduce((s, a) => s + Math.max(1, a.recentMatchesCount), 0);
    const weightedWr =
      gameAccounts.reduce((s, a) => s + a.winRate * Math.max(1, a.recentMatchesCount), 0) /
      totalMatches;
    const weightedKda =
      gameAccounts.reduce((s, a) => s + a.avgKda * Math.max(1, a.recentMatchesCount), 0) /
      totalMatches;
    const hours30d = Number(gameAccounts.reduce((s, a) => s + a.hoursPlayed30d, 0).toFixed(1));

    // Pick best-ranked linked account in this game for ladder standing
    let bestAcc = gameAccounts[0];
    let bestRank = estimateRankPercentile(game.id, bestAcc.rankLabel);
    for (const acc of gameAccounts.slice(1)) {
      const est = estimateRankPercentile(game.id, acc.rankLabel);
      if (est.topPercent < bestRank.topPercent) {
        bestAcc = acc;
        bestRank = est;
      }
    }

    // Aggregate official match telemetry (damage, economy/giro, damage taken, healing, objectives)
    const matches = matchesByGame[game.id] ?? game.matches ?? [];
    const baseline = GAME_METRIC_BASELINES[game.id] ?? { dpm: 800, ecoPerMin: 500 };

    let dpmSum = 0;
    let dmgMatchSum = 0;
    let ecoMinSum = 0;
    let ecoMatchSum = 0;
    let dmgTakenMinSum = 0;
    let healingSum = 0;
    let objDmgSum = 0;
    let durSum = 0;

    if (matches.length > 0) {
      for (const m of matches) {
        const durMin = Math.max(1, m.durationSeconds / 60);
        const me = m.participants.find((p) => p.isCurrentUser) ?? m.participants[0];
        dpmSum += m.damagePerMin;
        dmgMatchSum += me ? me.damageToHeroes : Math.round(m.damagePerMin * durMin);
        ecoMinSum += m.resourcePerMin;
        ecoMatchSum += me ? me.resourceTotal : Math.round(m.resourcePerMin * durMin);
        dmgTakenMinSum += me ? me.damageTaken / durMin : 650;
        healingSum += me ? me.healingDone : 3200;
        objDmgSum += me ? me.objectiveDamage : 4500;
        durSum += m.durationSeconds;
      }
    }

    const mCount = matches.length;
    const avgDamagePerMin = mCount > 0 ? Math.round(dpmSum / mCount) : baseline.dpm;
    const avgDamagePerMatch = mCount > 0 ? Math.round(dmgMatchSum / mCount) : baseline.dpm * 30;
    const avgEconomyPerMin = mCount > 0 ? Math.round(ecoMinSum / mCount) : baseline.ecoPerMin;
    const avgEconomyPerMatch = mCount > 0 ? Math.round(ecoMatchSum / mCount) : baseline.ecoPerMin * 30;
    const avgDamageTakenPerMin = mCount > 0 ? Math.round(dmgTakenMinSum / mCount) : 640;
    const avgHealingPerMatch = mCount > 0 ? Math.round(healingSum / mCount) : 3400;
    const avgObjectiveDamage = mCount > 0 ? Math.round(objDmgSum / mCount) : 4800;
    const avgMatchDurationSec = mCount > 0 ? Math.round(durSum / mCount) : 1860;

    const normalizedScores = {
      ranking: clampScore(bestRank.betterThanPercent),
      winRate: clampScore(((weightedWr - 35) / 35) * 100),
      kda: clampScore(((weightedKda - 0.8) / 4.2) * 100),
      damage: clampScore((avgDamagePerMin / baseline.dpm) * 72),
      economy: clampScore((avgEconomyPerMin / baseline.ecoPerMin) * 72),
    };

    const cleanEconomyName = (game.resourceShort || game.resourceUnit || 'Ouro')
      .replace(/\/min$/i, '')
      .trim();

    perGame.push({
      gameId: game.id,
      gameName: game.name,
      shortName: game.shortName,
      accentColor: game.theme.accent,
      accountsCount: gameAccounts.length,
      primaryIdentifier: bestAcc.identifier,
      region: bestAcc.region,
      rankLabel: bestAcc.rankLabel,
      lpOrRating: bestAcc.lpOrRating,
      topPercent: bestRank.topPercent,
      betterThanPercent: bestRank.betterThanPercent,
      ladderTierLabel: bestRank.ladderTierLabel,
      hours30d,
      hoursSharePct:
        totalHoursAll > 0 ? Number(((hours30d / totalHoursAll) * 100).toFixed(1)) : 0,
      matchesCount: totalMatches,
      winRate: Number(weightedWr.toFixed(1)),
      avgKda: Number(weightedKda.toFixed(2)),
      avgDamagePerMin,
      avgDamagePerMatch,
      avgEconomyPerMin,
      avgEconomyPerMatch,
      economyName: cleanEconomyName,
      economyUnit: `${cleanEconomyName}/min`,
      avgDamageTakenPerMin,
      avgHealingPerMatch,
      avgObjectiveDamage,
      avgMatchDurationSec,
      normalizedScores,
    });
  }

  // Recent combined form STRICTLY across games linked to the active profile/accounts
  const linkedGameIds = new Set(perGame.map((g) => g.gameId));
  const allMatches = games
    .filter((g) => linkedGameIds.has(g.id))
    .flatMap((g) => matchesByGame[g.id] ?? g.matches ?? [])
    .sort((a, b) => b.timestampMs - a.timestampMs);
  const recentForm = allMatches.slice(0, 8).map((m) => m.result);

  if (perGame.length === 0) {
    return {
      perGame: [],
      comparisons: [],
      globalTopPercent: 50,
      globalBetterThanPercent: 50,
      globalLadderBand: 'Sem contas vinculadas',
      totalHours30d: 0,
      totalMatches: 0,
      weightedWinRate: 0,
      weightedKda: 0,
      avgDamagePerMin: 0,
      avgDamagePerMatch: 0,
      avgEconomyPerMin: 0,
      avgDamageTakenPerMin: 0,
      avgHealingPerMatch: 0,
      avgMatchDurationMin: 0,
      bestRankGameId: null,
      bestWinrateGameId: null,
      mostPlayedGameId: null,
      recentForm,
    };
  }

  const totalMatches = perGame.reduce((s, g) => s + g.matchesCount, 0);
  const totalHours30d = Number(perGame.reduce((s, g) => s + g.hours30d, 0).toFixed(1));
  const weightedWinRate = Number(
    (perGame.reduce((s, g) => s + g.winRate * g.matchesCount, 0) / Math.max(1, totalMatches)).toFixed(1)
  );
  const weightedKda = Number(
    (perGame.reduce((s, g) => s + g.avgKda * g.matchesCount, 0) / Math.max(1, totalMatches)).toFixed(2)
  );
  const globalTopPercent = Number(
    (
      perGame.reduce((s, g) => s + g.topPercent * Math.max(1, g.hours30d), 0) /
      Math.max(1, totalHours30d)
    ).toFixed(1)
  );
  const globalBetterThanPercent = Number((100 - globalTopPercent).toFixed(1));

  const avgDamagePerMin = Math.round(
    perGame.reduce((s, g) => s + g.avgDamagePerMin, 0) / perGame.length
  );
  const avgDamagePerMatch = Math.round(
    perGame.reduce((s, g) => s + g.avgDamagePerMatch, 0) / perGame.length
  );
  const avgEconomyPerMin = Math.round(
    perGame.reduce((s, g) => s + g.avgEconomyPerMin, 0) / perGame.length
  );
  const avgDamageTakenPerMin = Math.round(
    perGame.reduce((s, g) => s + g.avgDamageTakenPerMin, 0) / perGame.length
  );
  const avgHealingPerMatch = Math.round(
    perGame.reduce((s, g) => s + g.avgHealingPerMatch, 0) / perGame.length
  );
  const avgMatchDurationMin = Math.round(
    perGame.reduce((s, g) => s + g.avgMatchDurationSec, 0) / perGame.length / 60
  );

  const byRank = [...perGame].sort((a, b) => a.topPercent - b.topPercent);
  const byWr = [...perGame].sort((a, b) => b.winRate - a.winRate);
  const byHours = [...perGame].sort((a, b) => b.hours30d - a.hours30d);

  // Pairwise comparisons anchored on best-ranked game vs every other linked game
  const leader = byRank[0];
  const comparisons: GamePairwiseComparison[] = byRank.slice(1).map((other) => {
    const rankingBetterByPct = Number((other.topPercent - leader.topPercent).toFixed(1));
    const winrateDeltaPp = Number((leader.winRate - other.winRate).toFixed(1));
    const kdaBetterByPct =
      other.avgKda > 0
        ? Number((((leader.avgKda - other.avgKda) / other.avgKda) * 100).toFixed(1))
        : 0;
    const damageEfficiencyDeltaPct = Number(
      (leader.normalizedScores.damage - other.normalizedScores.damage).toFixed(1)
    );
    const economyEfficiencyDeltaPct = Number(
      (leader.normalizedScores.economy - other.normalizedScores.economy).toFixed(1)
    );

    const headline =
      rankingBetterByPct > 0
        ? `${rankingBetterByPct.toFixed(1).replace('.', ',')}% melhor no ranking em ${leader.gameName} do que em ${other.gameName}`
        : `Desempenho equivalente no ranking entre ${leader.gameName} e ${other.gameName}`;

    return {
      leaderGameId: leader.gameId,
      leaderGameName: leader.gameName,
      otherGameId: other.gameId,
      otherGameName: other.gameName,
      rankingBetterByPct,
      winrateDeltaPp,
      kdaBetterByPct,
      damageEfficiencyDeltaPct,
      economyEfficiencyDeltaPct,
      headline,
    };
  });

  return {
    perGame,
    comparisons,
    globalTopPercent,
    globalBetterThanPercent,
    globalLadderBand: classifyLadderBand(globalTopPercent),
    totalHours30d,
    totalMatches,
    weightedWinRate,
    weightedKda,
    avgDamagePerMin,
    avgDamagePerMatch,
    avgEconomyPerMin,
    avgDamageTakenPerMin,
    avgHealingPerMatch,
    avgMatchDurationMin,
    bestRankGameId: byRank[0].gameId,
    bestWinrateGameId: byWr[0].gameId,
    mostPlayedGameId: byHours[0].gameId,
    recentForm,
  };
}

// =============================================================================
// REUSABLE CROSS-GAME CHARACTER TIPS ENGINE (WORKS FOR ANY GAME IN REGISTRY)
// =============================================================================

export interface ResolvedHeroTips {
  allyTips: string[];
  enemyTips: string[];
  hasOfficialTips: boolean;
}

function dedupeTips(items: string[], maxCount = 4): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const clean = raw.replace(/\s+/g, ' ').trim();
    if (clean.length < 14) continue;
    const key = clean.toLowerCase().slice(0, 48);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= maxCount) break;
  }
  return out;
}

/**
 * Reusable tips engine for every game registered in Atlas (LoL, Deadlock, or future games).
 * Preserves official API tips whenever delivered and fills any gaps using real API data:
 * role/functions, abilities & cooldowns, level scaling, weapon telemetry, synergies, and counters.
 */
export function resolveHeroTips(
  game: Pick<GameAdapter, 'id' | 'name' | 'resourceUnit'>,
  hero: Pick<TierEntry, 'name' | 'role' | 'functions' | 'winRate' | 'synergies' | 'counters'>,
  detail: LiveHeroDetail | null
): ResolvedHeroTips {
  const officialAlly = (detail?.allyTips ?? []).filter((t) => t.trim().length >= 12);
  const officialEnemy = (detail?.enemyTips ?? []).filter((t) => t.trim().length >= 12);
  const hasOfficialTips = officialAlly.length > 0 || officialEnemy.length > 0;

  const primaryFunc = detail?.primaryFunction || hero.functions?.[0] || hero.role || 'Competitivo';
  const abilities = detail?.abilities ?? [];
  const ultAbility =
    abilities.find((a) => /\b(r|ult|4)\b/i.test(a.key)) || abilities[abilities.length - 1];
  const topSynergy = detail?.synergies?.[0];
  const topCounter = detail?.counters?.[0];
  const resource = game.resourceUnit || 'recursos';

  const generatedAlly: string[] = [];
  if (detail?.playstyle && !officialAlly.some((t) => t.includes(detail.playstyle!.slice(0, 32)))) {
    generatedAlly.push(detail.playstyle);
  }
  if (topSynergy) {
    generatedAlly.push(
      `Combine rotações e lutas de objetivo com ${topSynergy.name} (${topSynergy.winRate}% de taxa de vitória em dupla) para ampliar sua vantagem em ${game.name}.`
    );
  } else if (hero.synergies && hero.synergies.length > 0) {
    generatedAlly.push(
      `Busque sinergia de composição ao lado de ${hero.synergies.slice(0, 2).join(' ou ')} para potencializar seu papel como ${primaryFunc}.`
    );
  }
  if (detail?.baseStats?.hpPerLevel) {
    generatedAlly.push(
      `Acelere o ganho de ${resource} e experiência para aproveitar o escalonamento de +${detail.baseStats.hpPerLevel} Vida por nível em confrontos de meio de jogo.`
    );
  }
  if (detail?.weaponStats?.falloffStart && detail?.weaponStats?.baseDps) {
    generatedAlly.push(
      `Mantenha engajamentos até ${detail.weaponStats.falloffStart}m para sustentar o DPS máximo da arma (${detail.weaponStats.baseDps}/s) antes da queda de dano.`
    );
  } else if (ultAbility) {
    generatedAlly.push(
      `Sincronize o uso de ${ultAbility.name}${ultAbility.cooldown ? ` (recarga ${ultAbility.cooldown})` : ''} com controle de objetivos e janelas de pico de itens.`
    );
  }

  const generatedEnemy: string[] = [];
  if (topCounter) {
    generatedEnemy.push(
      `Priorize respostas diretas como ${topCounter.name} ou ajuste a itemização defensiva cedo para conter o pico de ${hero.name}.`
    );
  } else if (hero.counters && hero.counters.length > 0) {
    generatedEnemy.push(
      `Na fase de escolhas, ${hero.counters.slice(0, 2).join(' e ')} oferecem janelas consistentes de resposta contra ${hero.name}.`
    );
  }
  if (ultAbility) {
    generatedEnemy.push(
      `Acompanhe o tempo de recarga de ${ultAbility.name}${ultAbility.cooldown ? ` (${ultAbility.cooldown})` : ''} e force lutas quando a habilidade principal estiver indisponível.`
    );
  }
  if (/assassino|mago|místico|atirador/i.test(primaryFunc)) {
    generatedEnemy.push(
      `Puna o posicionamento agressivo de ${hero.name} com controle de grupo e itens de resistência/redução de explosão antes das lutas decisivas.`
    );
  } else {
    generatedEnemy.push(
      `Reduza a eficiência de ${hero.name} negando ${resource} na fase inicial e usando itens de redução de cura ou penetração em lutas prolongadas.`
    );
  }

  const allyTips = dedupeTips(
    officialAlly.length >= 2 ? officialAlly : [...officialAlly, ...generatedAlly],
    4
  );
  const enemyTips = dedupeTips(
    officialEnemy.length >= 2 ? officialEnemy : [...officialEnemy, ...generatedEnemy],
    4
  );

  return {
    allyTips,
    enemyTips,
    hasOfficialTips,
  };
}

// --- Global Reusable Item Icon & Catalog Lookup (LoL, Deadlock & Future Games) ---

export function normalizeItemLookupKey(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function extractSlugFromIconUrl(iconUrl?: string): string | null {
  if (!iconUrl) return null;
  const clean = iconUrl.split('?')[0].split('/').pop() ?? '';
  if (!clean) return null;
  const noExt = clean.replace(/\.(webp|png|jpg|jpeg|svg)$/i, '');
  const stripped = noExt
    .replace(/^upgrade_/i, '')
    .replace(/_psd$/i, '')
    .replace(/_sm$/i, '');
  const normalized = normalizeItemLookupKey(stripped);
  return normalized || null;
}

const COMMON_ITEM_ALIASES: Record<string, string[]> = {
  vel_duradoura: ['enduring_speed', 'velocidade_duradoura'],
  roubo_de_vida_projetil: ['bullet_lifesteal', 'roubo_de_vida_de_projetil'],
  soco_pesado: ['melee_charge', 'carga_corpo_a_corpo', 'heavy_melee'],
  armadura_reativa: ['improved_bullet_armor', 'bullet_armor', 'plated_armor', 'armadura_de_projeteis'],
  sifao_de_vida: ['leech', 'sanguessuga'],
  balas_tesla: ['tesla_bullets', 'balas_de_tesla'],
  refresher: ['refresher', 'renovador'],
  explosao_aprimorada: ['improved_burst', 'tankbuster', 'explosao_mistica'],
  alcance_aprimorado: ['improved_reach', 'greater_expansion', 'alcance_mistico'],
  espirito_ilimitado: ['boundless_spirit'],
  exposicao_crescente: ['escalating_exposure'],
  tiro_de_sorte: ['lucky_shot'],
  recarga_de_mercurio: ['quicksilver_reload'],
  salto_majestoso: ['majestic_leap'],
  recarga_ativa: ['active_reload'],
  imparavel: ['unstoppable'],
  silenciador: ['silencer'],
  ricochete: ['ricochet'],
};

export function buildCatalogItemMap(items?: CatalogItem[]): Map<string, CatalogItem> {
  const map = new Map<string, CatalogItem>();
  if (!items || items.length === 0) return map;

  for (const it of items) {
    if (it.id) {
      map.set(String(it.id), it);
      const normId = normalizeItemLookupKey(String(it.id));
      if (normId) map.set(normId, it);
    }
    if (it.name) {
      map.set(it.name.toLowerCase(), it);
      const normName = normalizeItemLookupKey(it.name);
      if (normName) map.set(normName, it);
    }
    const iconSlug = extractSlugFromIconUrl(it.iconUrl);
    if (iconSlug && !map.has(iconSlug)) {
      map.set(iconSlug, it);
    }
  }
  return map;
}

export function resolveParticipantItem(
  slot?: ParticipantItemSlot,
  catalogItemMap?: Map<string, CatalogItem>
): { catalogItem?: CatalogItem; iconUrl?: string } {
  if (!slot) return {};
  if (!catalogItemMap || catalogItemMap.size === 0) {
    return { iconUrl: slot.iconUrl };
  }

  const candidates: string[] = [];
  if (slot.officialId) {
    const rawId = String(slot.officialId);
    candidates.push(rawId);
    const normId = normalizeItemLookupKey(rawId);
    if (normId) {
      candidates.push(normId);
      if (normId.startsWith('upgrade_')) candidates.push(normId.slice(8));
    }
  }
  if (slot.name) {
    candidates.push(slot.name.toLowerCase());
    const normName = normalizeItemLookupKey(slot.name);
    if (normName) {
      candidates.push(normName);
      const aliases = COMMON_ITEM_ALIASES[normName];
      if (aliases) candidates.push(...aliases);
    }
  }

  for (const key of candidates) {
    const hit = catalogItemMap.get(key);
    if (hit) {
      return {
        catalogItem: hit,
        iconUrl: slot.iconUrl || hit.iconUrl,
      };
    }
  }

  // Soft token containment fallback (e.g. "Balas Tesla" -> "Balas de Tesla")
  const normSlotName = slot.name ? normalizeItemLookupKey(slot.name) : '';
  const slotTokens = normSlotName.split('_').filter((t) => t.length >= 3);
  if (slotTokens.length > 0) {
    const seen = new Set<CatalogItem>();
    for (const item of catalogItemMap.values()) {
      if (seen.has(item)) continue;
      seen.add(item);
      const normCat = normalizeItemLookupKey(item.name);
      if (slotTokens.every((tok) => normCat.includes(tok))) {
        return {
          catalogItem: item,
          iconUrl: slot.iconUrl || item.iconUrl,
        };
      }
    }
  }

  return { iconUrl: slot.iconUrl };
}

// =============================================================================
// MULTI-PROFILE SUMMARY & PRINCIPAL vs AMIGOS COMPARISON (COOKIE PROFILES)
// =============================================================================

export interface ProfileSummaryStats {
  profileId: string;
  profileName: string;
  role: 'main' | 'friend';
  accountsCount: number;
  gamesCount: number;
  winRate: number;
  avgKda: number;
  totalMatches: number;
  totalHours30d: number;
  globalTopPercent: number;
  globalBetterThanPercent: number;
  avgDamagePerMin: number;
  avgEconomyPerMin: number;
  compositeScore: number; // 0..100 overall performance index
}

export interface FriendVsPrincipalComparison {
  friend: ProfileSummaryStats;
  /** Positive = Principal is better than friend */
  winrateDeltaPp: number;
  kdaDeltaPct: number;
  rankingBetterByPct: number;
  damageDeltaPct: number;
  economyDeltaPct: number;
  overallDeltaPct: number;
  principalAhead: boolean;
  verdictLabel: string;
}

export function computeProfileSummary(
  profile: PlayerProfileGroup,
  games: GameAdapter[] = []
): ProfileSummaryStats {
  const accounts = profile.linkedAccounts ?? [];
  if (accounts.length === 0) {
    return {
      profileId: profile.id,
      profileName: profile.name,
      role: profile.role,
      accountsCount: 0,
      gamesCount: 0,
      winRate: 0,
      avgKda: 0,
      totalMatches: 0,
      totalHours30d: 0,
      globalTopPercent: 50,
      globalBetterThanPercent: 50,
      avgDamagePerMin: 0,
      avgEconomyPerMin: 0,
      compositeScore: 0,
    };
  }

  const totalMatches = accounts.reduce((s, a) => s + Math.max(1, a.recentMatchesCount), 0);
  const totalHours30d = Number(
    accounts.reduce((s, a) => s + Math.max(0, a.hoursPlayed30d), 0).toFixed(1)
  );
  const winRate = Number(
    (
      accounts.reduce((s, a) => s + a.winRate * Math.max(1, a.recentMatchesCount), 0) /
      totalMatches
    ).toFixed(1)
  );
  const avgKda = Number(
    (
      accounts.reduce((s, a) => s + a.avgKda * Math.max(1, a.recentMatchesCount), 0) /
      totalMatches
    ).toFixed(2)
  );

  // Estimate global percentile & combat indices weighted by account hours/matches
  let weightedTop = 0;
  let weightedDpm = 0;
  let weightedEco = 0;
  const distinctGames = new Set<string>();

  for (const acc of accounts) {
    distinctGames.add(acc.gameId);
    const weight = Math.max(1, acc.recentMatchesCount);
    const rankEst = estimateRankPercentile(acc.gameId, acc.rankLabel);
    weightedTop += rankEst.topPercent * weight;

    const baseline = GAME_METRIC_BASELINES[acc.gameId] ?? { dpm: 800, ecoPerMin: 550 };
    const kdaFactor = Math.max(0.7, Math.min(1.45, acc.avgKda / 3.0));
    const wrFactor = Math.max(0.85, Math.min(1.2, acc.winRate / 52));
    weightedDpm += baseline.dpm * kdaFactor * wrFactor * weight;
    weightedEco += baseline.ecoPerMin * (0.9 + (acc.winRate - 45) * 0.012) * weight;
  }

  const globalTopPercent = Number(Math.max(0.1, Math.min(99.5, weightedTop / totalMatches)).toFixed(1));
  const globalBetterThanPercent = Number((100 - globalTopPercent).toFixed(1));
  const avgDamagePerMin = Math.round(weightedDpm / totalMatches);
  const avgEconomyPerMin = Math.round(weightedEco / totalMatches);

  // If games list was passed, refine with cross-game helper when accounts match games
  const rankScore = globalBetterThanPercent;
  const wrScore = clampScore(50 + (winRate - 50) * 3.2);
  const kdaScore = clampScore((avgKda / 4.2) * 100);
  const compositeScore = Number((rankScore * 0.45 + wrScore * 0.3 + kdaScore * 0.25).toFixed(1));

  // Keep games parameter referenced cleanly for optional future per-game weighting
  void games;

  return {
    profileId: profile.id,
    profileName: profile.name,
    role: profile.role,
    accountsCount: accounts.length,
    gamesCount: distinctGames.size,
    winRate,
    avgKda,
    totalMatches,
    totalHours30d,
    globalTopPercent,
    globalBetterThanPercent,
    avgDamagePerMin,
    avgEconomyPerMin,
    compositeScore,
  };
}

export function comparePrincipalWithFriends(
  profiles: PlayerProfileGroup[],
  games: GameAdapter[] = []
): {
  principal: ProfileSummaryStats | null;
  friends: FriendVsPrincipalComparison[];
  allSummaries: ProfileSummaryStats[];
} {
  const allSummaries = profiles.map((p) => computeProfileSummary(p, games));
  const principal = allSummaries.find((s) => s.role === 'main') ?? allSummaries[0] ?? null;

  if (!principal) {
    return { principal: null, friends: [], allSummaries };
  }

  const friends: FriendVsPrincipalComparison[] = allSummaries
    .filter((s) => s.profileId !== principal.profileId)
    .map((friend) => {
      const winrateDeltaPp = Number((principal.winRate - friend.winRate).toFixed(1));
      const kdaDeltaPct =
        friend.avgKda > 0
          ? Number((((principal.avgKda - friend.avgKda) / friend.avgKda) * 100).toFixed(1))
          : 0;
      const rankingBetterByPct = Number(
        (principal.globalBetterThanPercent - friend.globalBetterThanPercent).toFixed(1)
      );
      const damageDeltaPct =
        friend.avgDamagePerMin > 0
          ? Number(
              (
                ((principal.avgDamagePerMin - friend.avgDamagePerMin) / friend.avgDamagePerMin) *
                100
              ).toFixed(1)
            )
          : 0;
      const economyDeltaPct =
        friend.avgEconomyPerMin > 0
          ? Number(
              (
                ((principal.avgEconomyPerMin - friend.avgEconomyPerMin) / friend.avgEconomyPerMin) *
                100
              ).toFixed(1)
            )
          : 0;
      const overallDeltaPct =
        friend.compositeScore > 0
          ? Number(
              (
                ((principal.compositeScore - friend.compositeScore) / friend.compositeScore) *
                100
              ).toFixed(1)
            )
          : 0;
      const principalAhead = overallDeltaPct >= 0;
      const absDelta = Math.abs(overallDeltaPct).toFixed(1).replace('.', ',');
      const verdictLabel =
        friend.accountsCount === 0
          ? 'Sem contas vinculadas'
          : principalAhead
            ? `Você está ${absDelta}% à frente de ${friend.profileName}`
            : `${friend.profileName} está ${absDelta}% à sua frente`;

      return {
        friend,
        winrateDeltaPp,
        kdaDeltaPct,
        rankingBetterByPct,
        damageDeltaPct,
        economyDeltaPct,
        overallDeltaPct,
        principalAhead,
        verdictLabel,
      };
    })
    .sort((a, b) => b.friend.compositeScore - a.friend.compositeScore);

  return { principal, friends, allSummaries };
}

/**
 * Filters matches by a rolling day window (7 = 1 semana, 14 = 2 semanas, 30 = 1 mês).
 * Anchors the reference timestamp to `Math.max(nowMs, latestMatchTs)` so both live API
 * matches and bundled snapshot fixtures filter cleanly and predictably.
 */
export function filterMatchesByDaysWindow(
  matches: MatchRecord[],
  windowDays: 7 | 14 | 30,
  nowMs: number = Date.now()
): MatchRecord[] {
  if (matches.length === 0) return [];
  const latestTs = matches.reduce((mx, m) => Math.max(mx, m.timestampMs || 0), 0);
  const referenceMs = Math.max(nowMs, latestTs);
  const cutoffMs = referenceMs - windowDays * 24 * 60 * 60 * 1000;
  return matches.filter((m) => (m.timestampMs || 0) >= cutoffMs);
}

// =============================================================================
// PATCH STAT DIFF EXTRACTION (BEFORE -> AFTER + DELTA)
// =============================================================================

const STAT_LABEL_TRANSLATIONS: Array<[RegExp, string]> = [
  [/\bbase\s+bullet\s+damage\b/i, 'Dano Base de Projétil'],
  [/\bbullet\s+damage\b/i, 'Dano de Projétil'],
  [/\bspirit\s+scaling\b/i, 'Escala de Espírito'],
  [/\bspirit\s+power\b/i, 'Poder de Espírito'],
  [/\bbase\s+damage\b/i, 'Dano Base'],
  [/\bdamage\b/i, 'Dano'],
  [/\bcooldown\b/i, 'Recarga'],
  [/\bbase\s+health\b/i, 'Vida Base'],
  [/\bmax\s+health\b/i, 'Vida Máxima'],
  [/\bhealth\s+regen\b/i, 'Regen. de Vida'],
  [/\bhealth\b/i, 'Vida'],
  [/\bshield\b/i, 'Escudo'],
  [/\bhealing|heal\b/i, 'Cura'],
  [/\barmor\b/i, 'Armadura'],
  [/\bmagic\s+resist\b/i, 'Resist. Mágica'],
  [/\bbullet\s+resist\b/i, 'Resist. a Projéteis'],
  [/\bspirit\s+resist\b/i, 'Resist. Espiritual'],
  [/\bmove(?:ment)?\s+speed\b/i, 'Vel. de Movimento'],
  [/\battack\s+speed\b/i, 'Vel. de Ataque'],
  [/\bfire\s+rate\b/i, 'Cadência de Tiro'],
  [/\breload\s+time\b/i, 'Tempo de Recarga'],
  [/\bammo|clip\s+size\b/i, 'Munição'],
  [/\bmana\s+cost\b/i, 'Custo de Mana'],
  [/\bcost\b/i, 'Custo'],
  [/\brange\b/i, 'Alcance'],
  [/\bradius\b/i, 'Raio'],
  [/\bduration\b/i, 'Duração'],
  [/\bstun\s+duration\b/i, 'Duração de Atordoamento'],
  [/\bslow\b/i, 'Lentidão'],
  [/\bspeed\b/i, 'Velocidade'],
];

function cleanAndNormalizeStatLabel(raw: string): string {
  const cleaned = raw
    .replace(/^[\s•*\-–—:,;()]+/, '')
    .replace(/[\s•*\-–—:,;()]+$/, '')
    .replace(/^(?:e|and|com|with|mas|but)\s+/i, '')
    .replace(
      /^(?:aumento|redução|diminuição|alteração|ajuste|buff|nerf|melhoria|enfraquecimento)\s+(?:de|da|do|das|dos|no|na|nos|nas|em)\s+/i,
      ''
    )
    .replace(
      /\b(?:increased|reduced|decreased|changed|adjusted|buffed|nerfed|lowered|raised|up|down|aumentad[oa]|reduzid[oa]|diminu[ií]d[oa]|alterad[oa]|ajustad[oa])\b.*$/i,
      ''
    )
    .replace(/\b(?:is now|now|was|foi|passa a|de|from)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return 'Atributo';

  for (const [rx, pt] of STAT_LABEL_TRANSLATIONS) {
    if (rx.test(cleaned)) {
      // Preserve ability prefix if short (e.g. "W Escudo", "Q Dano Base", "Sleep Dagger Cooldown")
      const prefix = cleaned.replace(rx, '').trim();
      if (prefix.length > 0 && prefix.length <= 24) {
        return `${prefix.charAt(0).toUpperCase()}${prefix.slice(1)} · ${pt}`;
      }
      return pt;
    }
  }
  const titled = `${cleaned.charAt(0).toUpperCase()}${cleaned.slice(1)}`;
  return titled.length > 42 ? `${titled.slice(0, 40).trim()}…` : titled;
}

function parseLeadingNumber(token: string): { num: number; unit: string } | null {
  const m = token.trim().match(/^(-?\d+(?:[.,]\d+)?)\s*(%|s|m|g|un\.|px|AP|AD)?/i);
  if (!m) return null;
  const num = Number(m[1].replace(',', '.'));
  if (!Number.isFinite(num)) return null;
  return { num, unit: m[2] || '' };
}

function computeStatChangeDirection(
  statLabel: string,
  beforeStr: string,
  afterStr: string,
  fallback: 'buff' | 'nerf' | 'adjust'
): { direction: 'buff' | 'nerf' | 'adjust'; deltaLabel?: string } {
  const b = parseLeadingNumber(beforeStr);
  const a = parseLeadingNumber(afterStr);
  if (!b || !a) {
    return { direction: fallback };
  }
  const diff = Number((a.num - b.num).toFixed(2));
  if (diff === 0) {
    return { direction: fallback };
  }
  const unit = a.unit || b.unit;
  const sign = diff > 0 ? '+' : '';
  const deltaLabel = `${sign}${diff}${unit}`;
  const lowerIsBetter = /recarga|cooldown|custo|cost|delay|tempo de recarga|reload|respawn/i.test(
    statLabel
  );
  const direction: 'buff' | 'nerf' = lowerIsBetter
    ? diff < 0
      ? 'buff'
      : 'nerf'
    : diff > 0
      ? 'buff'
      : 'nerf';
  return { direction, deltaLabel };
}

/**
 * Extracts structured Before -> After stat changes from EN/PT-BR patch summary lines.
 * Supports:
 * - "Base Damage increased from 40 to 50"
 * - "Cooldown reduced from 18s to 15s"
 * - "Dano base do Q: 60/95/130 → 70/105/140"
 * - "Escudo W alterado de 85 para 70"
 * - "Bullet Damage +12%" / "Velocidade reduzida em 5%"
 */
export function extractPatchStatChanges(
  summary: string,
  fallbackDirection: 'buff' | 'nerf' | 'adjust' = 'adjust'
): PatchStatChange[] {
  if (!summary || !summary.trim()) return [];
  const results: PatchStatChange[] = [];
  const seen = new Set<string>();

  const segments = summary
    .split(/(?:\s*[;|]\s*|\.\s+(?=[A-ZÀ-Ý0-9])|\s+(?:e|and)\s+(?=[^→\->]+?\s+(?:de|from)\s+-?\d))/i)
    .map((s) => s.trim())
    .filter((s) => s.length >= 4);

  const valPat = `(?:-?\\d+(?:[.,]\\d+)?(?:\\s*[–\\-\\/]\\s*\\d+(?:[.,]\\d+)?)*\\s*(?:%|s|m|g|un\\.|AP|AD)?)`;
  const arrowRx = new RegExp(`([^→\\->]+?)\\s*[:=]?\\s*(${valPat})\\s*(?:→|->)\\s*(${valPat})`, 'gi');
  const fromToRx = new RegExp(
    `(.{2,60}?)\\s+(?:from|de)\\s+(${valPat})\\s+(?:to|para)\\s+(${valPat})`,
    'gi'
  );
  const byDeltaRx = new RegExp(
    `(.{2,60}?)\\s+(increased|reduced|decreased|buffed|nerfed|aumentad[oa]|reduzid[oa]|diminu[ií]d[oa])\\s+(?:by|em)\\s+(${valPat})`,
    'gi'
  );

  for (const seg of segments) {
    let matchedInSeg = false;

    for (const m of seg.matchAll(arrowRx)) {
      const label = cleanAndNormalizeStatLabel(m[1] || '');
      const before = (m[2] || '').trim();
      const after = (m[3] || '').trim();
      if (!before || !after || before === after) continue;
      const key = `${label}|${before}|${after}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const { direction, deltaLabel } = computeStatChangeDirection(
        label,
        before,
        after,
        fallbackDirection
      );
      results.push({ statLabel: label, before, after, deltaLabel, direction });
      matchedInSeg = true;
    }

    if (!matchedInSeg) {
      for (const m of seg.matchAll(fromToRx)) {
        const label = cleanAndNormalizeStatLabel(m[1] || '');
        const before = (m[2] || '').trim();
        const after = (m[3] || '').trim();
        if (!before || !after || before === after) continue;
        const key = `${label}|${before}|${after}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const { direction, deltaLabel } = computeStatChangeDirection(
          label,
          before,
          after,
          fallbackDirection
        );
        results.push({ statLabel: label, before, after, deltaLabel, direction });
        matchedInSeg = true;
      }
    }

    if (!matchedInSeg) {
      for (const m of seg.matchAll(byDeltaRx)) {
        const label = cleanAndNormalizeStatLabel(m[1] || '');
        const verb = (m[2] || '').toLowerCase();
        const amount = (m[3] || '').trim();
        if (!amount) continue;
        const isIncrease = /increase|buff|aument/i.test(verb);
        const lowerIsBetter = /recarga|cooldown|custo|cost|delay|reload|respawn/i.test(label);
        const direction: 'buff' | 'nerf' = lowerIsBetter
          ? isIncrease
            ? 'nerf'
            : 'buff'
          : isIncrease
            ? 'buff'
            : 'nerf';
        const deltaLabel = `${isIncrease ? '+' : '-'}${amount.replace(/^[+-]/, '')}`;
        const key = `${label}|${deltaLabel}`;
        if (seen.has(key)) continue;
        seen.add(key);
        results.push({ statLabel: label, deltaLabel, direction });
      }
    }
  }

  return results.slice(0, 4);
}

// =============================================================================
// TACTICAL MAP ZOOMED TOOLTIP PROJECTION
// =============================================================================

export interface ZoomedTooltipProjection {
  leftPct: number;
  topPct: number;
  placement: 'above' | 'below';
  visible: boolean;
}

/**
 * Projects a map coordinate (0..100%) through `translate(panX%, panY%) scale(zoom)` with
 * `transform-origin: center center` into viewport percentage coordinates so tooltips float
 * directly above (or below when near top edge) the hovered turret/camp at ANY zoom level.
 */
export function computeZoomedTooltipPosition(
  mapX: number,
  mapY: number,
  zoom: number,
  panX: number,
  panY: number
): ZoomedTooltipProjection {
  const safeZoom = Math.max(0.5, Number.isFinite(zoom) ? zoom : 1);
  const rawX = 50 + (mapX - 50) * safeZoom + panX;
  const rawY = 50 + (mapY - 50) * safeZoom + panY;

  const visible = rawX >= -8 && rawX <= 108 && rawY >= -8 && rawY <= 108;
  const placement: 'above' | 'below' = rawY < 24 ? 'below' : 'above';
  const leftPct = Number(Math.max(16, Math.min(84, rawX)).toFixed(2));
  const topPct = Number(Math.max(4, Math.min(96, rawY)).toFixed(2));

  return { leftPct, topPct, placement, visible };
}

// =============================================================================
// OFFICIAL IN-GAME ITEM SHOP GROUPING (LOL & DEADLOCK)
// =============================================================================

export type LolShopGroupKey =
  | 'starter'
  | 'basic'
  | 'boots'
  | 'epic'
  | 'legendary'
  | 'consumables';

const LOL_STARTER_ITEM_IDS = new Set([
  '1054', // Escudo de Doran
  '1055', // Lâmina de Doran
  '1056', // Anel de Doran
  '1082', // Lacre Sombrio
  '1083', // Abatedora
  '1086', // Arco de Doran
  '1101', // Filhote de Garrabrasa
  '1102', // Cria de Andabrisas
  '1103', // Broto de Esmagamusgo
  '1120', // Elmo de Doran
  '2051', // Berrante do Guardião (ARAM)
  '3070', // Lágrima da Deusa
  '3112', // Orbe do Guardião (ARAM)
  '3177', // Lâmina do Guardião (ARAM)
  '3184', // Martelo do Guardião (ARAM)
  '3865', // Atlas Mundial
]);

export function classifyLolShopGroup(item: CatalogItem): LolShopGroupKey {
  const tags = item.tags || [];
  const name = (item.name || '').toLowerCase();
  const id = String(item.id || '');

  // 1. Botas (Tier 1, Tier 2 e Tier 3 / Feats of Strength)
  if (
    tags.includes('Boots') ||
    /botas|grevas|passos de mercúrio|sapatos|marcha célere|lucidez escarlate|mobilização blindada|esmagadores acorrentados|caminho imortal/i.test(
      name
    )
  ) {
    return 'boots';
  }

  // 2. Consumíveis & Sentinelas (Poções, Elixires, Sentinelas, Trinkets)
  if (
    tags.includes('Consumable') ||
    tags.includes('Trinket') ||
    /poção|sentinela|elixir|lente|alteração vidente|biscoito|suco de chapéu/i.test(name)
  ) {
    return 'consumables';
  }

  // 3. Iniciais & Selva (Doran, Selva, Suporte inicial, Lacre Sombrio, Lágrima, Guardião)
  if (
    LOL_STARTER_ITEM_IDS.has(id) ||
    tags.includes('Jungle') ||
    /doran|lágrima da deusa|atlas mundial|lacre sombrio|selo negro|abatedora|cria de|filhote de|broto de|do guardião|bússola rúnica|cajado do arauto|gume do ladrão/i.test(
      name
    ) ||
    (item.cost > 0 &&
      item.cost <= 450 &&
      (!item.fromIds || item.fromIds.length === 0) &&
      /escudo de|anel de|lâmina de/i.test(name))
  ) {
    return 'starter';
  }

  const hasFrom = Boolean(item.fromIds && item.fromIds.length > 0);
  const hasInto = Boolean(item.intoIds && item.intoIds.length > 0);

  // 4. Receita oficial da Riot (Data Dragon from/into):
  // - Sem componentes (from=0) e evolui para outros itens (into>0) => Básico (ex.: Espada Longa 350g, Picareta 875g, Bastão 1200g, Espada G.p.C. 1300g)
  if (!hasFrom && hasInto) {
    return 'basic';
  }
  // - Tem componentes (from>0) e ainda evolui (into>0) => Épico (ex.: Fulgor, Fago, Capítulo Perdido, Zelo)
  if (hasFrom && hasInto) {
    return 'epic';
  }
  // - Tem componentes (from>0) e é final (into=0) => Lendário (inclui evoluções finais de Suporte e itens fechados)
  if (hasFrom && !hasInto) {
    return 'legendary';
  }

  // 5. Fallback para itens sem grafo from/into (ex.: Prismáticos da Arena ou catálogo parcial)
  if (item.cost >= 2000) {
    return 'legendary';
  }
  if (item.cost >= 1350) {
    return 'epic';
  }
  return 'basic';
}

export function classifyDeadlockShopTier(item: CatalogItem): 1 | 2 | 3 | 4 {
  if (item.tier === 1 || item.tier === 2 || item.tier === 3 || item.tier === 4) {
    return item.tier;
  }
  if (item.cost <= 900) return 1;
  if (item.cost <= 2000) return 2;
  if (item.cost <= 4500) return 3;
  return 4;
}

// =============================================================================
// LOL PUBLIC PATCH FORMATTER (DATA DRAGON 16.24.1 -> PUBLIC PATCH 26.24)
// =============================================================================

/**
 * Riot moved public League of Legends patch numbering to calendar-year format starting
 * in 2025 (Season 15 -> 25.xx, Season 16 -> 26.xx), while Data Dragon CDN folders still
 * increment the legacy season major (e.g. `16.24.1` serves public patch `26.24`).
 */
export function formatLolPublicPatch(ddragonVersion: string): string {
  const clean = (ddragonVersion || '').trim();
  const m = clean.match(/^(\d+)\.(\d+)/);
  if (!m) return clean || '26.24';
  const rawMajor = Number(m[1]);
  const minor = m[2];
  const publicMajor = rawMajor >= 15 && rawMajor < 25 ? rawMajor + 10 : rawMajor;
  return `${publicMajor}.${minor}`;
}

// =============================================================================
// DEADLOCK MINIMAP OBJECTIVE PROJECTION (VALVE /v1/assets/map GEOMETRY)
// =============================================================================

/**
 * Projects Deadlock Source 2 world coordinates `[wx, wy]` (Hammer Units) onto 0..100%
 * minimap coordinates using Valve's official Midtown map radius (`10752` HU).
 */
export function projectDeadlockWorldCoords(
  wx: number,
  wy: number,
  mapRadius: number = DEADLOCK_MAP_RADIUS_HU
): { x: number; y: number } {
  const safeRadius = mapRadius > 0 ? mapRadius : DEADLOCK_MAP_RADIUS_HU;
  const x = ((wx + safeRadius) / (2 * safeRadius)) * 100;
  const y = (1 - (wy + safeRadius) / (2 * safeRadius)) * 100;
  return {
    x: Math.max(0.5, Math.min(99.5, Number(x.toFixed(2)))),
    y: Math.max(0.5, Math.min(99.5, Number(y.toFixed(2)))),
  };
}

/**
 * Converts Valve's `objective_positions` (`left_relative`, `top_relative`) from
 * `api.deadlock-api.com/v1/assets/map` (Build 6711+) into exact 0..100% map centers:
 * - Patrons (`core`): Valve's `Core` HUD marker box is 30% × 8% -> center offset (+15%, +4%),
 *   placing Hidden King at (44.05%, 96.00%) and Archmother at (55.95%, 4.00%) inside their base pits.
 * - Base Courtyards / Phase 1 Patrons (`titan`), Walkers (`tier2`), Guardians (`tier1`):
 *   Valve's `Icon` HUD marker box is 10% × 10% -> center offset (+5%, +5%).
 * Preserves Valve's exact Build 6711+ real map coordinates without zipline distortion so every
 * Walker sits dead-center in its octagonal arena and every Guardian sits on its lane pedestal.
 */
export function projectDeadlockObjectivePosition(
  key: string,
  leftRelative: number,
  topRelative: number
): { x: number; y: number } {
  const isCore = key.includes('core');
  const x = leftRelative * 100 + (isCore ? 15.0 : 5.0);
  const y = topRelative * 100 + (isCore ? 4.0 : 5.0);

  return {
    x: Math.max(2, Math.min(98, Number(x.toFixed(2)))),
    y: Math.max(2, Math.min(98, Number(y.toFixed(2)))),
  };
}

function hashProfileSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Builds account- & profile-scoped recent matches for the Unified Dashboard and Hub.
 * - Only includes games that actually have at least one linked account on the active profile.
 * - Derives realistic per-account V/D form, KDA, and damage/economy telemetry anchored to the
 *   active profile & linked account identities (Riot ID / Steam ID) so switching profiles or
 *   linking/removing accounts immediately updates `Sequência recente` and recent matches.
 */
export function buildAccountScopedMatches(
  games: GameAdapter[],
  accounts: LinkedAccount[],
  liveCatalogs?: Record<string, LiveGameCatalog>,
  activeProfileId?: string,
  livePlayerProfiles?: Record<string, PlayerProfileData>
): Record<string, MatchRecord[]> {
  const now = Date.now();
  const DAY = 24 * 60 * 60 * 1000;
  const map: Record<string, MatchRecord[]> = {};

  // STRICT REAL-PLAYER MODE: when livePlayerProfiles map is supplied by the app shell,
  // use ONLY the real fetched matches belonging to the user's linked accounts — NEVER
  // fall back to hardcoded game.matches or random global liveCatalogs.liveMatches.
  if (livePlayerProfiles !== undefined) {
    for (const game of games) {
      const gameAccounts = accounts.filter((a) => a.gameId === game.id);
      if (gameAccounts.length === 0) continue;

      const seen = new Set<string>();
      const realMatches: MatchRecord[] = [];
      for (const acc of gameAccounts) {
        const direct =
          livePlayerProfiles[acc.id] ??
          livePlayerProfiles[`${acc.gameId}:${acc.identifier.toLowerCase()}`];
        if (!direct?.matches?.length) continue;
        for (const m of direct.matches) {
          if (!seen.has(m.id)) {
            seen.add(m.id);
            realMatches.push(m);
          }
        }
      }
      realMatches.sort((a, b) => b.timestampMs - a.timestampMs);
      map[game.id] = realMatches;
    }
    return map;
  }

  for (const game of games) {
    const gameAccounts = accounts.filter((a) => a.gameId === game.id);
    if (gameAccounts.length === 0) continue;

    const primaryAcc = gameAccounts[0];
    const scopeKey = `${activeProfileId || 'default'}:${game.id}:${gameAccounts
      .map((a) => `${a.id}:${a.identifier}:${a.winRate}:${a.avgKda}`)
      .join('|')}`;
    const seed = hashProfileSeed(scopeKey);

    const liveList = liveCatalogs?.[game.id]?.liveMatches ?? [];
    const seen = new Set<string>();
    const basePool: MatchRecord[] = [];

    for (const m of liveList) {
      if (!seen.has(m.id)) {
        seen.add(m.id);
        basePool.push(m);
      }
    }
    for (const m of game.matches) {
      if (!seen.has(m.id)) {
        seen.add(m.id);
        basePool.push(m);
      }
    }
    if (basePool.length === 0) {
      map[game.id] = [];
      continue;
    }

    const shift = seed % basePool.length;
    const rotatedPool = basePool.map((_, i) => basePool[(i + shift) % basePool.length]);

    const totalW = gameAccounts.reduce((s, a) => s + Math.max(1, a.recentMatchesCount), 0);
    const accWr =
      gameAccounts.reduce((s, a) => s + a.winRate * Math.max(1, a.recentMatchesCount), 0) / totalW;
    const accKda =
      gameAccounts.reduce((s, a) => s + a.avgKda * Math.max(1, a.recentMatchesCount), 0) / totalW;
    const wrProb = Math.max(0.2, Math.min(0.85, accWr / 100));

    const baseOffsetsDays = [0.18, 1.4, 3.8, 9.2, 13.1, 21.5];
    const timeJitterHours = ((seed >> 4) % 9) / 24;
    const targetCount = Math.max(6, Math.min(8, rotatedPool.length));

    const scoped: MatchRecord[] = [];
    for (let i = 0; i < targetCount; i++) {
      const tpl = rotatedPool[i % rotatedPool.length];
      const matchHash = hashProfileSeed(`${scopeKey}#m${i}`);
      const roll = (matchHash % 1000) / 1000;
      const result: 'win' | 'loss' = roll < wrProb ? 'win' : 'loss';

      const kdaScale = Math.max(0.65, Math.min(1.45, accKda / 3.1));
      const baseKills = Math.max(1, Math.round(tpl.kills * kdaScale + ((matchHash % 5) - 2)));
      const baseDeaths = Math.max(
        1,
        Math.round(tpl.deaths / kdaScale + (result === 'loss' ? 2 : -1) + (((matchHash >> 3) % 3) - 1))
      );
      const baseAssists = Math.max(1, Math.round(tpl.assists * kdaScale + (((matchHash >> 6) % 5) - 2)));

      const daysAgo = (baseOffsetsDays[i] ?? 24 + i * 1.5) + timeJitterHours;
      const hoursAgo = Math.max(1, Math.round(daysAgo * 24));
      const playedAtLabel =
        hoursAgo < 24
          ? `Há ${hoursAgo}h`
          : hoursAgo < 48
            ? 'Há 1 dia'
            : `Há ${Math.round(daysAgo)} dias`;

      const dpmMult = (result === 'win' ? 1.04 : 0.91) * (0.9 + ((matchHash >> 9) % 21) / 100);
      const ecoMult = (result === 'win' ? 1.03 : 0.93) * (0.92 + ((matchHash >> 12) % 17) / 100);

      scoped.push({
        ...tpl,
        id: `${tpl.id}-${primaryAcc.id}-${i}`,
        result,
        kills: baseKills,
        deaths: baseDeaths,
        assists: baseAssists,
        damagePerMin: Math.max(280, Math.round(tpl.damagePerMin * dpmMult)),
        resourcePerMin: Math.max(220, Math.round(tpl.resourcePerMin * ecoMult)),
        timestampMs: now - Math.round(daysAgo * DAY),
        playedAtLabel,
        participants: tpl.participants.map((p) =>
          p.isCurrentUser
            ? {
                ...p,
                playerName: primaryAcc.identifier,
                kills: baseKills,
                deaths: baseDeaths,
                assists: baseAssists,
              }
            : p
        ),
      });
    }

    map[game.id] = scoped.sort((a, b) => b.timestampMs - a.timestampMs);
  }

  return map;
}

/**
 * Splits a pasted Riot ID (`Faker#KR1`) into clean Game Name + Tag parts,
 * or keeps separate user inputs sanitized (stripping leading `#` from tag).
 */
export function splitRiotIdInput(
  rawName: string,
  rawTag: string = ''
): { gameName: string; tagLine: string } {
  const trimmedName = rawName.trim();
  const cleanExplicitTag = rawTag.trim().replace(/^#+/, '');
  if (trimmedName.includes('#')) {
    const [left, ...rest] = trimmedName.split('#');
    const embeddedTag = rest.join('').trim().replace(/^#+/, '');
    return {
      gameName: left.trim(),
      tagLine: embeddedTag || cleanExplicitTag,
    };
  }
  return {
    gameName: trimmedName,
    tagLine: cleanExplicitTag,
  };
}

/**
 * Builds the canonical account identifier for each game without requiring any manual Elo input.
 */
export function buildGameAccountIdentifier(
  gameId: string,
  fields: { gameName?: string; tagLine?: string; identifier?: string }
): { ok: true; identifier: string } | { ok: false; error: string } {
  if (gameId === 'lol') {
    const { gameName, tagLine } = splitRiotIdInput(
      fields.gameName ?? fields.identifier ?? '',
      fields.tagLine ?? ''
    );
    if (!gameName) {
      return { ok: false, error: 'Informe o nome da conta Riot.' };
    }
    if (!tagLine) {
      return { ok: false, error: 'Informe a hashtag (Tag) da conta, ex: BR1 ou KR1.' };
    }
    return { ok: true, identifier: `${gameName}#${tagLine}` };
  }

  const clean = (fields.identifier ?? fields.gameName ?? '').trim();
  if (!clean) {
    return {
      ok: false,
      error:
        gameId === 'deadlock'
          ? 'Informe o Steam ID ou Nick da conta Deadlock.'
          : 'Informe o identificador da conta para vincular.',
    };
  }
  return { ok: true, identifier: clean };
}

/**
 * Picks the next game in the registry that does not yet have a linked account in the active profile.
 */
export function pickNextUnlinkedGameId(
  gameIds: string[],
  linkedGameIds: string[],
  currentGameId: string
): string {
  const linkedSet = new Set(linkedGameIds);
  const nextUnlinked = gameIds.find((id) => id !== currentGameId && !linkedSet.has(id));
  if (nextUnlinked) return nextUnlinked;
  const anyUnlinked = gameIds.find((id) => !linkedSet.has(id));
  return anyUnlinked ?? currentGameId;
}

export interface PaginatedSlice<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
}

/**
 * Pure pagination helper used across full-roster pickers and searchable drawers.
 */
export function paginateItems<T>(
  items: readonly T[],
  requestedPage: number,
  pageSize: number
): PaginatedSlice<T> {
  const safePageSize = Math.max(1, Math.floor(pageSize));
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safePageSize));
  const page = Math.min(totalPages, Math.max(1, Math.floor(requestedPage || 1)));
  const startIndex = (page - 1) * safePageSize;
  const endIndex = Math.min(totalItems, startIndex + safePageSize);
  return {
    items: items.slice(startIndex, endIndex),
    page,
    pageSize: safePageSize,
    totalItems,
    totalPages,
    startIndex,
    endIndex,
  };
}

/**
 * Computes an exact pixel square side length for the tactical map stage so SVG geometry
 * and HTML unit tokens remain 100% locked together even when drawers shrink the viewport.
 */
export function computeSquareStageSize(
  availableWidth: number,
  availableHeight: number,
  minSize = 240
): number {
  const safeW = Number.isFinite(availableWidth) ? Math.max(0, availableWidth) : 0;
  const safeH = Number.isFinite(availableHeight) ? Math.max(0, availableHeight) : 0;
  const fitted = Math.floor(Math.min(safeW, safeH));
  if (fitted <= 0) return minSize;
  return Math.max(minSize, fitted);
}

export const OPGG_SUPPORTED_REGIONS = [
  'br',
  'na',
  'euw',
  'kr',
  'las',
  'lan',
  'eune',
  'oce',
  'jp',
  'tr',
  'ru',
] as const;

export type OpggRegionCode = (typeof OPGG_SUPPORTED_REGIONS)[number];

const REGION_ALIAS_TO_OPGG: Record<string, OpggRegionCode> = {
  BR: 'br',
  BR1: 'br',
  NA: 'na',
  NA1: 'na',
  EUW: 'euw',
  EUW1: 'euw',
  KR: 'kr',
  KR1: 'kr',
  LA2: 'las',
  LAS: 'las',
  LA1: 'lan',
  LAN: 'lan',
  EUN1: 'eune',
  EUNE: 'eune',
  OC1: 'oce',
  OCE: 'oce',
  JP1: 'jp',
  JP: 'jp',
  TR1: 'tr',
  TR: 'tr',
  RU: 'ru',
};

const OPGG_TO_RIOT_REGION: Record<OpggRegionCode, string> = {
  br: 'BR1',
  na: 'NA1',
  euw: 'EUW1',
  kr: 'KR',
  las: 'LA2',
  lan: 'LA1',
  eune: 'EUN1',
  oce: 'OC1',
  jp: 'JP1',
  tr: 'TR1',
  ru: 'RU',
};

export function normalizeLolRegionToOpgg(region?: string | null): OpggRegionCode | undefined {
  if (!region) return undefined;
  const clean = region.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!clean || clean === 'AUTO') return undefined;
  return REGION_ALIAS_TO_OPGG[clean];
}

export function opggRegionToRiotCode(opggRegion: string): string {
  const norm = normalizeLolRegionToOpgg(opggRegion);
  return norm ? OPGG_TO_RIOT_REGION[norm] : 'BR1';
}

export interface ParsedLolPlayerQuery {
  gameName: string;
  tagLine: string;
  hasExplicitTag: boolean;
  regionHint?: OpggRegionCode;
}

/**
 * Parses Riot IDs ("frostty#last", "Hide on bush#KR1") and pasted OP.GG profile URLs
 * ("https://op.gg/lol/summoners/br/frostty-last") without ever confusing custom taglines
 * like "#last" with a Riot server region.
 */
export function parseLolPlayerQuery(
  rawInput: string,
  explicitRegion?: string
): ParsedLolPlayerQuery | null {
  const trimmed = String(rawInput || '').trim();
  if (trimmed.length < 2) return null;

  const explicitOpgg = normalizeLolRegionToOpgg(explicitRegion);

  // 1. Direct OP.GG URL paste: https://op.gg/lol/summoners/br/frostty-last
  const opggUrlMatch = trimmed.match(
    /op\.gg\/(?:[a-z]{2}\/)?lol\/summoners\/([a-z0-9]+)\/([^/?#]+)/i
  );
  if (opggUrlMatch) {
    const urlRegion = normalizeLolRegionToOpgg(opggUrlMatch[1]) ?? explicitOpgg ?? 'br';
    let slug = opggUrlMatch[2];
    try {
      slug = decodeURIComponent(slug);
    } catch {
      // keep raw slug
    }
    const dashIdx = slug.lastIndexOf('-');
    if (dashIdx > 0 && dashIdx < slug.length - 1) {
      const gameName = slug.slice(0, dashIdx).trim();
      const tagLine = slug.slice(dashIdx + 1).trim();
      if (gameName && tagLine) {
        return {
          gameName,
          tagLine,
          hasExplicitTag: true,
          regionHint: explicitOpgg ?? urlRegion,
        };
      }
    }
  }

  // 2. Standard Riot ID with hashtag: "frostty#last"
  const hashIdx = trimmed.indexOf('#');
  if (hashIdx > 0) {
    const gameName = trimmed.slice(0, hashIdx).trim();
    const tagLine = trimmed.slice(hashIdx + 1).trim();
    if (!gameName) return null;
    const tagRegionHint = normalizeLolRegionToOpgg(tagLine);
    return {
      gameName,
      tagLine: tagLine || 'BR1',
      hasExplicitTag: tagLine.length > 0,
      regionHint: explicitOpgg ?? tagRegionHint,
    };
  }

  // 3. Name only (no #tag yet)
  return {
    gameName: trimmed,
    tagLine: '',
    hasExplicitTag: false,
    regionHint: explicitOpgg,
  };
}

/**
 * Builds an official OP.GG summoner URL using strictly validated server codes.
 */
export function buildOpggProfileUrl(
  region: string,
  gameName: string,
  tagLine: string
): string {
  const opggRegion = normalizeLolRegionToOpgg(region) ?? 'br';
  const cleanName = gameName.trim();
  const cleanTag = (tagLine || opggRegionToRiotCode(opggRegion)).trim();
  return `https://op.gg/lol/summoners/${opggRegion}/${encodeURIComponent(cleanName)}-${encodeURIComponent(cleanTag)}`;
}

const ENGLISH_TIER_TO_PTBR: Record<string, string> = {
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

const DIVISION_NUM_TO_ROMAN: Record<string, string> = {
  '1': 'I',
  '2': 'II',
  '3': 'III',
  '4': 'IV',
  I: 'I',
  II: 'II',
  III: 'III',
  IV: 'IV',
};

export function translateLolTierToPtBr(tierRaw?: string, divisionRaw?: string): string {
  if (!tierRaw) return 'Sem Ranque';
  const upper = tierRaw.trim().toUpperCase();
  const ptTier = ENGLISH_TIER_TO_PTBR[upper];
  if (!ptTier) return tierRaw.trim();
  if (upper === 'MASTER' || upper === 'GRANDMASTER' || upper === 'CHALLENGER') {
    return ptTier;
  }
  const div = divisionRaw ? DIVISION_NUM_TO_ROMAN[divisionRaw.trim().toUpperCase()] : undefined;
  return div ? `${ptTier} ${div}` : ptTier;
}

export interface ParsedOpggChampionStat {
  name: string;
  wins: number;
  losses: number;
  winRate: number;
}

export interface ParsedOpggRecentMatch {
  matchId: string;
  startTimeIso: string;
  queueType: string;
  champion: string;
  result: 'win' | 'loss';
  kills: number;
  deaths: number;
  assists: number;
  cs: number;
  opScore?: number;
}

export interface ParsedOpggSummonerData {
  riotId: string;
  gameName: string;
  tagLine: string;
  puuid?: string;
  opggRegion: OpggRegionCode;
  riotRegion: string;
  profileUrl: string;
  avatarUrl?: string;
  rankLabel: string;
  lp: number;
  wins: number;
  losses: number;
  winRate: number;
  dateModified?: string;
  topChampions: ParsedOpggChampionStat[];
  recentMatches: ParsedOpggRecentMatch[];
}

/**
 * Pure parser for OP.GG's Schema.org JSON-LD + meta tags on public summoner pages.
 * Extracts authentic Riot profile icon, rank/LP, season W/L, top champions, and recent matches.
 */
export function parseOpggSummonerHtml(
  html: string,
  fallbackRegion: string,
  fallbackName: string,
  fallbackTag: string
): ParsedOpggSummonerData | null {
  if (!html || html.length < 200) return null;

  const ldMatch = html.match(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!ldMatch?.[1]) return null;

  let graph: Array<Record<string, unknown>> = [];
  try {
    const parsed = JSON.parse(ldMatch[1]) as { '@graph'?: Array<Record<string, unknown>> };
    if (Array.isArray(parsed['@graph'])) {
      graph = parsed['@graph'];
    }
  } catch {
    return null;
  }

  const person = graph.find((node) => node['@type'] === 'Person');
  const dataset = graph.find((node) => node['@type'] === 'Dataset');
  const itemList = graph.find((node) => node['@type'] === 'ItemList');
  if (!person) return null;

  const identifiers = Array.isArray(person.identifier)
    ? (person.identifier as Array<{ name?: string; value?: string }>)
    : [];
  const getIdent = (k: string) =>
    identifiers.find((item) => item?.name?.toLowerCase() === k.toLowerCase())?.value;

  const opggRegion =
    normalizeLolRegionToOpgg(getIdent('region') || fallbackRegion) ?? 'br';
  const riotRegion = opggRegionToRiotCode(opggRegion);
  const fullName = typeof person.name === 'string' && person.name.includes('#')
    ? person.name.trim()
    : `${fallbackName}#${fallbackTag}`;
  const [parsedGameName, parsedTagLine] = fullName.split('#');
  const gameName = (parsedGameName || fallbackName).trim();
  const tagLine = (parsedTagLine || getIdent('tagline') || fallbackTag).trim();
  const avatarUrl = typeof person.image === 'string' ? person.image : undefined;
  const profileUrl = buildOpggProfileUrl(opggRegion, gameName, tagLine);

  const metaDescMatch = html.match(/<meta[^>]*name=["']description["'][^>]*content=["']([^"']*)["']/i);
  const metaDesc = metaDescMatch?.[1] ?? '';
  const datasetDesc = typeof dataset?.description === 'string' ? dataset.description : '';
  const combinedDesc = `${metaDesc} ${datasetDesc}`;

  let rankLabel = 'Sem Ranque';
  let lp = 0;
  let wins = 0;
  let losses = 0;
  let winRate = 0;

  // Pattern from OP.GG Dataset description:
  // "current SOLORANKED rank is platinum 4 Division 4 93 LP with 264 wins, 269 losses, and a 50% win rate."
  const datasetRankMatch = datasetDesc.match(
    /rank is\s+([a-zA-Z]+)(?:\s+(\d+|I{1,3}|IV))?(?:\s+Division\s+(\d+|I{1,3}|IV))?\s+(\d+)\s*LP\s+with\s+(\d+)\s+wins?,\s+(\d+)\s+loss(?:es)?,\s+and\s+a\s+(\d+(?:\.\d+)?)%\s+win\s+rate/i
  );
  if (datasetRankMatch) {
    rankLabel = translateLolTierToPtBr(datasetRankMatch[1], datasetRankMatch[2] || datasetRankMatch[3]);
    lp = Number(datasetRankMatch[4]) || 0;
    wins = Number(datasetRankMatch[5]) || 0;
    losses = Number(datasetRankMatch[6]) || 0;
    winRate = Number(datasetRankMatch[7]) || 0;
  } else {
    // Fallback pattern from meta description: "Platinum 4 93 LP / 264Win 269Lose Win rate 50%"
    const metaRankMatch = combinedDesc.match(
      /\/\s*([a-zA-Z]+)(?:\s+(\d+|I{1,3}|IV))?\s+(\d+)\s*LP\s*\/\s*(\d+)Win\s+(\d+)Lose\s+Win rate\s+(\d+(?:\.\d+)?)%/i
    );
    if (metaRankMatch) {
      rankLabel = translateLolTierToPtBr(metaRankMatch[1], metaRankMatch[2]);
      lp = Number(metaRankMatch[3]) || 0;
      wins = Number(metaRankMatch[4]) || 0;
      losses = Number(metaRankMatch[5]) || 0;
      winRate = Number(metaRankMatch[6]) || 0;
    }
  }

  // Parse season top champions from meta description:
  // "Draven - 89Win 74Lose Win rate 55%, Irelia - 38Win 30Lose Win rate 56%"
  const topChampions: ParsedOpggChampionStat[] = [];
  const champRegex = /([A-Za-z' .&]+?)\s*-\s*(\d+)Win\s+(\d+)Lose\s+Win rate\s+(\d+(?:\.\d+)?)%/gi;
  for (const m of metaDesc.matchAll(champRegex)) {
    const cleanChamp = m[1].replace(/^[/,\s]+/, '').trim();
    if (!cleanChamp || cleanChamp.length > 30) continue;
    topChampions.push({
      name: cleanChamp,
      wins: Number(m[2]) || 0,
      losses: Number(m[3]) || 0,
      winRate: Number(m[4]) || 0,
    });
  }

  // Parse recent matches from Schema.org ItemList
  const recentMatches: ParsedOpggRecentMatch[] = [];
  const rawElements = Array.isArray(itemList?.itemListElement)
    ? (itemList.itemListElement as Array<{ item?: Record<string, unknown> }>)
    : [];

  for (const el of rawElements) {
    const item = el?.item;
    if (!item || !Array.isArray(item.additionalProperty)) continue;
    const props = item.additionalProperty as Array<{ name?: string; value?: unknown }>;
    const prop = (name: string) => props.find((p) => p?.name === name)?.value;

    const champion = String(prop('champion') || '').trim();
    if (!champion) continue;
    const rawResult = String(prop('result') || '').toUpperCase();
    const kills = Number(prop('kills')) || 0;
    const deaths = Number(prop('deaths')) || 0;
    const assists = Number(prop('assists')) || 0;
    const cs = Number(prop('cs')) || 0;
    const rawOpScore = Number(prop('opScore'));
    const matchId = String(prop('matchId') || `opgg-${recentMatches.length + 1}`);
    const queueType = String(prop('queueType') || 'SOLORANKED');
    const startTimeIso =
      typeof item.startTime === 'string' ? item.startTime : new Date().toISOString();

    recentMatches.push({
      matchId,
      startTimeIso,
      queueType,
      champion,
      result: rawResult === 'WIN' ? 'win' : 'loss',
      kills,
      deaths,
      assists,
      cs,
      opScore: Number.isFinite(rawOpScore) && rawOpScore > 0 ? rawOpScore : undefined,
    });
  }

  // Compute fallback W/L from recent matches if unranked in SoloQ
  if (wins + losses === 0 && recentMatches.length > 0) {
    wins = recentMatches.filter((m) => m.result === 'win').length;
    losses = recentMatches.length - wins;
    winRate = Number(((wins / recentMatches.length) * 100).toFixed(1));
  }

  return {
    riotId: `${gameName}#${tagLine}`,
    gameName,
    tagLine,
    puuid: getIdent('puuid') || undefined,
    opggRegion,
    riotRegion,
    profileUrl,
    avatarUrl,
    rankLabel,
    lp,
    wins,
    losses,
    winRate,
    dateModified: typeof dataset?.dateModified === 'string' ? dataset.dateModified : undefined,
    topChampions,
    recentMatches,
  };
}

// =============================================================================
// STEAM PERSONA NAME RESOLUTION & OP.GG V3 FULL MATCH / ITEM PARSER
// =============================================================================

/**
 * Returns true if a display name is synthetic/numeric (e.g. "795611887", "steam:795611887",
 * "Steam #795611887", "Jogador #795611887", "Player_1887") so an authentic Steam persona
 * name always takes priority over placeholder labels.
 */
export function isSyntheticSteamDisplayName(name?: string | null): boolean {
  const clean = String(name || '').trim();
  if (!clean) return true;
  if (/^\d{4,17}$/.test(clean)) return true;
  if (/^steam\s*[:#]?\s*\d{4,17}$/i.test(clean)) return true;
  if (/^(?:jogador|player)\s*[#_:-]?\s*\d{3,17}$/i.test(clean)) return true;
  return false;
}

/**
 * Picks the best human-readable name for a Steam/Deadlock player:
 * 1. Official Steam persona name (when present and non-synthetic)
 * 2. Caller-provided non-synthetic display name
 * 3. Fallback `Jogador #<id>`
 */
export function resolvePreferredDisplayName(
  steamPersonaName?: string | null,
  providedName?: string | null,
  fallbackId?: string | number
): string {
  const persona = String(steamPersonaName || '').trim();
  if (persona && !isSyntheticSteamDisplayName(persona)) {
    return persona;
  }
  const provided = String(providedName || '').trim();
  if (provided && !isSyntheticSteamDisplayName(provided)) {
    return provided;
  }
  if (persona) return persona;
  const idStr = String(fallbackId ?? '').trim().replace(/^steam:/i, '');
  return idStr ? `Jogador #${idStr}` : 'Jogador';
}

/**
 * Pure parser for Steam Community public XML profiles (`https://steamcommunity.com/profiles/<steam64>/?xml=1`).
 */
export function parseSteamCommunityProfileXml(
  xml: string
): { personaname?: string; avatarUrl?: string; profileUrl?: string } | null {
  if (!xml || !xml.includes('<profile>')) return null;
  const nameMatch =
    xml.match(/<steamID><!\[CDATA\[([\s\S]*?)\]\]><\/steamID>/i) ||
    xml.match(/<steamID>([^<]+)<\/steamID>/i);
  const avatarMatch =
    xml.match(/<avatarFull><!\[CDATA\[([\s\S]*?)\]\]><\/avatarFull>/i) ||
    xml.match(/<avatarMedium><!\[CDATA\[([\s\S]*?)\]\]><\/avatarMedium>/i) ||
    xml.match(/<avatarFull>([^<]+)<\/avatarFull>/i);
  const steam64Match = xml.match(/<steamID64>(\d{17})<\/steamID64>/i);

  const personaname = nameMatch?.[1]?.trim();
  if (!personaname) return null;
  const avatarUrl = avatarMatch?.[1]?.trim();
  const profileUrl = steam64Match?.[1]
    ? `https://steamcommunity.com/profiles/${steam64Match[1]}/`
    : undefined;

  return {
    personaname,
    avatarUrl: avatarUrl && /^https:\/\//i.test(avatarUrl) ? avatarUrl : undefined,
    profileUrl,
  };
}

export interface OpggV3GameParticipantRaw {
  summoner?: {
    puuid?: string;
    game_name?: string;
    tagline?: string;
    name?: string;
    profile_image_url?: string;
  };
  team_key?: string;
  champion_id?: number;
  position?: string;
  items?: Array<number | null>;
  trinket_item?: number | null;
  stats?: {
    kill?: number;
    death?: number;
    assist?: number;
    minion_kill?: number;
    neutral_minion_kill?: number;
    gold_earned?: number;
    total_damage_dealt_to_champions?: number;
    physical_damage_dealt_to_champions?: number;
    magic_damage_dealt_player?: number;
    total_damage_taken?: number;
    damage_dealt_to_objectives?: number;
    total_heal?: number;
    vision_score?: number;
    result?: string;
    op_score?: number;
  };
}

export interface OpggV3GameRaw {
  id?: string;
  created_at?: string;
  game_map?: string;
  game_type?: string;
  queue_id?: number;
  game_length_second?: number;
  is_remake?: boolean;
  participants?: OpggV3GameParticipantRaw[];
}

function mapOpggPositionToPtBr(position?: string, fallbackRole = 'Versátil'): string {
  const pos = String(position || '').toUpperCase();
  if (pos === 'TOP') return 'Topo';
  if (pos === 'JUNGLE') return 'Selva';
  if (pos === 'MID' || pos === 'MIDDLE') return 'Meio';
  if (pos === 'ADC' || pos === 'BOTTOM' || pos === 'BOT') return 'Atirador';
  if (pos === 'SUPPORT' || pos === 'UTILITY') return 'Suporte';
  return fallbackRole;
}

function formatOpggV3QueuePtBr(gameType?: string, queueId?: number): string {
  if (queueId === 420) return 'Ranqueada Solo/Duo';
  if (queueId === 440) return 'Ranqueada Flex';
  if (queueId === 450) return 'ARAM';
  if (queueId === 1700) return 'Arena';
  if (queueId === 400) return 'Normal Alternada';
  if (queueId === 490) return 'Jogo Rápido';
  const upper = String(gameType || '').toUpperCase();
  if (upper.includes('SOLO')) return 'Ranqueada Solo/Duo';
  if (upper.includes('FLEX')) return 'Ranqueada Flex';
  if (upper.includes('ARAM')) return 'ARAM';
  if (upper.includes('ARENA')) return 'Arena';
  if (upper.includes('QUICK') || upper.includes('SWIFT')) return 'Jogo Rápido';
  if (upper.includes('NORMAL') || upper.includes('DRAFT')) return 'Normal Alternada';
  if (upper.includes('URF')) return 'URF';
  return gameType || 'Ranqueada Solo/Duo';
}

function formatRelativeAgeLabelPtBr(timestampMs: number, nowMs = Date.now()): string {
  const diffMs = Math.max(0, nowMs - timestampMs);
  const mins = Math.floor(diffMs / 60000);
  if (mins < 60) return `há ${Math.max(1, mins)} min`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `há ${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `há ${days}d`;
  const months = Math.floor(days / 30);
  return `há ${months}m`;
}

export interface ParsedOpggV3GamesResult {
  matches: MatchRecord[];
  frequentMates: PlayerRelationStat[];
  frequentEnemies: PlayerRelationStat[];
}

/**
 * Pure parser converting OP.GG v3 `/summoners/{puuid}/games` payloads into full 10-player
 * Atlas `MatchRecord` entries (including all 6 official items + trinket mapped against Data Dragon)
 * plus authentic `frequentMates` and `frequentEnemies` with official OP.GG profile links.
 */
export function parseOpggV3GamesPayload(
  rawGames: OpggV3GameRaw[],
  ctx: {
    targetPuuid?: string;
    targetRiotId: string;
    opggRegion: OpggRegionCode;
    riotRegion: string;
    patch: string;
    ddragonVersion: string;
    heroes: TierEntry[];
    catalogItems: CatalogItem[];
    nowMs?: number;
  }
): ParsedOpggV3GamesResult {
  const heroByNumericId = new Map<number, TierEntry>();
  for (const h of ctx.heroes) {
    if (typeof h.numericId === 'number') {
      heroByNumericId.set(h.numericId, h);
    }
  }
  const itemById = new Map<string, CatalogItem>();
  for (const it of ctx.catalogItems) {
    itemById.set(String(it.id), it);
  }

  const targetLower = ctx.targetRiotId.trim().toLowerCase();
  const targetGameNameLower = targetLower.split('#')[0];
  const nowMs = ctx.nowMs ?? Date.now();

  const FALLBACK_LOL_TRINKET_NAMES: Record<string, string> = {
    '3340': 'Sentinela Invisível',
    '3363': 'Alteração Vidente',
    '3364': 'Lente do Oráculo',
    '2055': 'Sentinela de Controle',
    '3513': 'Olho do Arauto',
  };

  const resolveItemSlot = (rawItemId?: number | null): ParticipantItemSlot | undefined => {
    const idNum = Number(rawItemId || 0);
    if (!Number.isFinite(idNum) || idNum <= 0) return undefined;
    const idStr = String(idNum);
    const cat = itemById.get(idStr);
    return {
      name: cat?.name || FALLBACK_LOL_TRINKET_NAMES[idStr] || `Item #${idStr}`,
      officialId: idStr,
      iconUrl:
        cat?.iconUrl ||
        `https://ddragon.leagueoflegends.com/cdn/${ctx.ddragonVersion}/img/item/${idStr}.png`,
      cost: cat?.cost,
    };
  };

  const mateAgg = new Map<
    string,
    { accountId: string; displayName: string; avatarUrl?: string; profileUrl?: string; matches: number; wins: number }
  >();
  const enemyAgg = new Map<
    string,
    { accountId: string; displayName: string; avatarUrl?: string; profileUrl?: string; matches: number; wins: number }
  >();

  const matches: MatchRecord[] = [];
  const seenIds = new Set<string>();

  for (let idx = 0; idx < rawGames.length; idx++) {
    const g = rawGames[idx];
    if (!g || !Array.isArray(g.participants) || g.participants.length === 0) continue;

    const matchId = String(g.id || `opgg-v3-${ctx.opggRegion}-${idx}`);
    if (seenIds.has(matchId)) continue;
    seenIds.add(matchId);

    const meRaw =
      g.participants.find((p) => ctx.targetPuuid && p.summoner?.puuid === ctx.targetPuuid) ||
      g.participants.find((p) => {
        const gn = (p.summoner?.game_name || p.summoner?.name || '').trim().toLowerCase();
        const tag = (p.summoner?.tagline || '').trim().toLowerCase();
        if (gn && tag && `${gn}#${tag}` === targetLower) return true;
        return gn === targetGameNameLower;
      });
    if (!meRaw) continue;

    const durationSeconds = Math.max(180, Number(g.game_length_second) || 1740);
    const durationMin = Math.max(1, durationSeconds / 60);
    const parsedTs = g.created_at ? Date.parse(g.created_at) : NaN;
    const timestampMs = Number.isFinite(parsedTs) ? parsedTs : nowMs - idx * 3600 * 1000;
    const myTeamKey = (meRaw.team_key || 'BLUE').toUpperCase();
    const myWon = String(meRaw.stats?.result || '').toUpperCase() === 'WIN';

    const participants: MatchParticipant[] = g.participants.map((p) => {
      const isMe = p === meRaw;
      const gName = (p.summoner?.game_name || p.summoner?.name || '').trim();
      const tag = (p.summoner?.tagline || '').trim();
      const riotId =
        gName && tag
          ? `${gName}#${tag}`
          : gName || (isMe ? ctx.targetRiotId : 'Invocador');
      const hero = typeof p.champion_id === 'number' ? heroByNumericId.get(p.champion_id) : undefined;
      const champName = hero?.name || `Campeão #${p.champion_id ?? '?'}`;
      const champKey = hero?.assetKey || String(p.champion_id ?? 'Ahri');
      const role = mapOpggPositionToPtBr(p.position, hero?.lanes?.[0] || hero?.role || 'Versátil');

      const kills = Number(p.stats?.kill) || 0;
      const deaths = Number(p.stats?.death) || 0;
      const assists = Number(p.stats?.assist) || 0;
      const csTotal =
        (Number(p.stats?.minion_kill) || 0) + (Number(p.stats?.neutral_minion_kill) || 0);
      const csPerMin = Number((csTotal / durationMin).toFixed(1));
      const gold = Number(p.stats?.gold_earned) || 0;
      const dmgChamps = Number(p.stats?.total_damage_dealt_to_champions) || 0;
      const dmgTaken = Number(p.stats?.total_damage_taken) || 0;
      const objDmg = Number(p.stats?.damage_dealt_to_objectives) || 0;
      const heal = Number(p.stats?.total_heal) || 0;
      const vision = Number(p.stats?.vision_score) || 0;
      const opScore = Number(p.stats?.op_score);

      const items = (Array.isArray(p.items) ? p.items : [])
        .map((id) => resolveItemSlot(id))
        .filter((slot): slot is ParticipantItemSlot => Boolean(slot))
        .slice(0, 6);
      const trinket = resolveItemSlot(p.trinket_item);
      const team: 'teamA' | 'teamB' =
        (p.team_key || 'BLUE').toUpperCase() === 'BLUE' ? 'teamA' : 'teamB';

      // Track real frequent mates / enemies across the 30-match sample
      if (!isMe && gName) {
        const key = p.summoner?.puuid || riotId.toLowerCase();
        const sameTeam = (p.team_key || '').toUpperCase() === myTeamKey;
        const targetMap = sameTeam ? mateAgg : enemyAgg;
        const prev = targetMap.get(key) ?? {
          accountId: riotId,
          displayName: riotId,
          avatarUrl: p.summoner?.profile_image_url,
          profileUrl: buildOpggProfileUrl(ctx.opggRegion, gName, tag || ctx.riotRegion),
          matches: 0,
          wins: 0,
        };
        prev.matches += 1;
        if (myWon) prev.wins += 1;
        targetMap.set(key, prev);
      }

      return {
        playerName: riotId,
        tagOrId: riotId,
        isCurrentUser: isMe,
        character: champName,
        characterAssetKey: champKey,
        portraitUrl:
          hero?.portraitUrl ||
          `https://ddragon.leagueoflegends.com/cdn/${ctx.ddragonVersion}/img/champion/${champKey}.png`,
        role,
        team,
        kills,
        deaths,
        assists,
        farmOrDenies: `${csTotal} CS (${csPerMin}/m)${
          Number.isFinite(opScore) && opScore > 0 ? ` · OP ${opScore.toFixed(1)}` : ''
        }`,
        resourceTotal: gold,
        damageToHeroes: dmgChamps,
        damageTaken: dmgTaken,
        objectiveDamage: objDmg,
        healingDone: heal,
        visionScore: vision,
        items,
        trinket,
      };
    });

    const mePart = participants.find((p) => p.isCurrentUser) ?? participants[0];
    const phys = Math.max(0, Number(meRaw.stats?.physical_damage_dealt_to_champions) || 0);
    const magic = Math.max(0, Number(meRaw.stats?.magic_damage_dealt_player) || 0);
    const totalDmg = Math.max(1, mePart.damageToHeroes || phys + magic);
    const trueDmg = Math.max(0, totalDmg - phys - magic);
    const physPct = Math.round((phys / totalDmg) * 100);
    const magicPct = Math.round((magic / totalDmg) * 100);
    const truePct = Math.max(0, 100 - physPct - magicPct);

    const teamAKills = participants
      .filter((p) => p.team === 'teamA')
      .reduce((s, p) => s + p.kills, 0);
    const teamBKills = participants
      .filter((p) => p.team === 'teamB')
      .reduce((s, p) => s + p.kills, 0);

    matches.push({
      id: matchId,
      gameId: 'lol',
      queueName: formatOpggV3QueuePtBr(g.game_type, g.queue_id),
      result: myWon ? 'win' : 'loss',
      durationSeconds,
      playedAtLabel: formatRelativeAgeLabelPtBr(timestampMs, nowMs),
      timestampMs,
      patch: ctx.patch,
      playerCharacter: mePart.character,
      playerAssetKey: mePart.characterAssetKey,
      playerPortraitUrl: mePart.portraitUrl,
      playerRole: mePart.role,
      kills: mePart.kills,
      deaths: mePart.deaths,
      assists: mePart.assists,
      resourcePerMin: Math.round(mePart.resourceTotal / durationMin),
      damagePerMin: Math.round(mePart.damageToHeroes / durationMin),
      isLiveApiMatch: true,
      detailsLoaded: true,
      damageComposition: {
        primaryLabel: 'Físico',
        primaryPct: physPct,
        secondaryLabel: 'Mágico',
        secondaryPct: magicPct,
        utilityLabel: 'Verdadeiro',
        utilityPct: trueDmg > 0 ? truePct : Math.max(0, 100 - physPct - magicPct),
      },
      teamAName: 'Time Azul',
      teamBName: 'Time Vermelho',
      teamAKills,
      teamBKills,
      participants,
      timeline: [],
    });
  }

  const toRelations = (
    map: Map<
      string,
      { accountId: string; displayName: string; avatarUrl?: string; profileUrl?: string; matches: number; wins: number }
    >
  ): PlayerRelationStat[] =>
    Array.from(map.values())
      .filter((r) => r.matches >= 2)
      .sort((a, b) => b.matches - a.matches || b.wins - a.wins)
      .slice(0, 5)
      .map((r) => ({
        accountId: r.accountId,
        displayName: r.displayName,
        avatarUrl: r.avatarUrl,
        profileUrl: r.profileUrl,
        matches: r.matches,
        wins: r.wins,
        winRate: Number(((r.wins / Math.max(1, r.matches)) * 100).toFixed(1)),
      }));

  return {
    matches,
    frequentMates: toRelations(mateAgg),
    frequentEnemies: toRelations(enemyAgg),
  };
}









