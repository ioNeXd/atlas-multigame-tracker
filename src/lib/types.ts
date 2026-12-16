export interface GameThemePalette {
  accent: string;
  accentHover: string;
  secondary: string;
  paletteName: string;
  rationale: string;
  dark: {
    canvas: string;
    surface: string;
    surfaceAlt: string;
    border: string;
  };
  light: {
    canvas: string;
    surface: string;
    surfaceAlt: string;
    border: string;
  };
}

export interface ApiProviderConfig {
  id: string;
  name: string;
  shortName: string;
  endpointLabel: string;
  isOfficial: boolean;
  openAccess: boolean;
  coverageScore: number;
  freshnessScore: number;
  latencyMs: number;
  perspectiveSummary: string;
  metricLens: 'official-raw' | 'community-weighted' | 'high-elo-meta';
  winrateOffset: number;
  pickrateMultiplier: number;
  kdaMultiplier: number;
}

export interface RankedApiProvider extends ApiProviderConfig {
  rankScore: number;
  isRecommended: boolean;
}

export type TierRank = 'S+' | 'S' | 'A' | 'B' | 'C' | 'D' | 'F';

export interface HeroBaseStats {
  partype?: string;
  hp?: number;
  hpPerLevel?: number;
  mp?: number;
  mpPerLevel?: number;
  moveSpeed?: number;
  sprintSpeed?: number;
  armor?: number;
  armorPerLevel?: number;
  magicResist?: number;
  magicResistPerLevel?: number;
  attackDamage?: number;
  attackDamagePerLevel?: number;
  attackSpeed?: number;
  attackSpeedPerLevel?: number;
  attackRange?: number;
  hpRegen?: number;
  hpRegenPerLevel?: number;
  mpRegen?: number;
  mpRegenPerLevel?: number;
  crit?: number;
  critPerLevel?: number;
  stamina?: number;
  lightMelee?: number;
  heavyMelee?: number;
  spiritPowerPerLevel?: number;
  bulletDmgPerLevel?: number;
  meleePerLevel?: number;
  bulletResistPerLevel?: number;
  spiritResistPerLevel?: number;
  baseBulletDamage?: number;
  difficulty?: number;
}

export interface TierEntry {
  id: string;
  numericId?: number;
  assetKey: string;
  name: string;
  subtitle: string;
  /** Official function/class directly from the API (e.g. Mago, Lutador, Místico, Atirador) */
  role: string;
  functions: string[];
  /** Optional lanes/routes (e.g. Topo, Selva, Meio, Atirador, Suporte for LoL) */
  lanes?: string[];
  portraitUrl?: string;
  splashUrl?: string;
  tier: TierRank;
  tierScore?: number;
  winRate: number;
  pickRate: number;
  banOrPriorityRate: number;
  kda: number;
  avgDamage: number;
  avgDamageTaken?: number;
  avgBossDamage?: number;
  avgLastHits?: number;
  avgDenies?: number;
  accuracyPct?: number;
  avgResourcePerMin: number;
  matchesSampled: number;
  trend: number;
  counters: string[];
  synergies: string[];
  avatarHue: number;
  initials: string;
  baseStats?: HeroBaseStats;
  /** Indicates whether winrate/matches came live from analytics API or derived from official static attributes */
  statsSource?: 'live-analytics' | 'official-static';
}

export interface CatalogItemEffect {
  title?: string;
  description: string;
  cooldown?: string;
  stats?: Array<{ label: string; value: string }>;
}

export interface CatalogItem {
  id: string;
  name: string;
  cost: number;
  sellCost?: number;
  category: string; // e.g. Arma / Vitalidade / Espírito or Data Dragon Tag
  tier?: number;
  iconUrl: string;
  summary: string;
  fullDescription?: string;
  lore?: string;
  gameMode?: 'official' | 'for-fun';
  modeLabel?: string;
  stats?: Record<string, number>;
  /** Clean base/innate attributes granted by the item (with optional official icon URL or stat kind) */
  baseAttributes?: Array<{ label: string; value: string; iconUrl?: string; statKind?: string }>;
  /** Structured passive effects parsed from official API tooltip_sections / <passive> */
  passives?: CatalogItemEffect[];
  /** Structured active effects parsed from official API tooltip_sections / <active> */
  actives?: CatalogItemEffect[];
  isActive?: boolean;
  cooldown?: string;
  propertyList?: Array<{ label: string; value: string; iconUrl?: string }>;
  fromIds?: string[];
  intoIds?: string[];
  tags: string[];
  winRate?: number;
  matches?: number;
  players?: number;
  avgBuyTimeS?: number;
  avgSellTimeS?: number;
}

export interface LiveAbilityStat {
  label: string;
  value: string;
  scaling?: string;
  iconUrl?: string;
}

export interface LiveAbilityUpgradeTier {
  tier: number;
  summary: string;
  changes: string[];
}

export type AbilityShape =
  | 'area'
  | 'target-aoe'
  | 'line'
  | 'line-aoe'
  | 'vector-line'
  | 'arc'
  | 'boomerang'
  | 'global-line'
  | 'global-target'
  | 'dash'
  | 'cone'
  | 'ring'
  | 'wall'
  | 'tether';

export interface LiveAbilityInfo {
  key: string; // Passiva, Q, W, E, R or 1, 2, 3, 4
  name: string;
  iconUrl?: string;
  cooldown?: string;
  cost?: string;
  range?: string;
  rangeNumeric?: number;
  rangeUnit?: 'units' | 'meters';
  isGlobalRange?: boolean;
  /** Secondary gameplay dimension in same unit (impact/tether AoE radius at landing point, wall width, tether break radius, or inner ring radius) */
  secondaryRadius?: number;
  /** Compact secondary badge label (e.g. "9m área", "8m muro", "28m quebra", "220–425 un.") */
  secondaryLabel?: string;
  /** True projectile/beam width in units or meters for proportional line/global-line rendering */
  widthNumeric?: number;
  /** True cone spread angle in degrees (e.g. 30 for MF R, 60 for Jhin R, 115 for Warden R) */
  coneAngleDeg?: number;
  /** Official tactical shape derived from live API properties + verified hero mechanics */
  officialShape?: AbilityShape;
  videoUrl?: string;
  summary: string;
  stats?: LiveAbilityStat[];
  scalingNotes?: string[];
  upgradeTiers?: LiveAbilityUpgradeTier[];
  upgrades?: string[];
}

export interface LiveHeroRuneEntry {
  name: string;
  iconUrl?: string;
  description: string;
  slotLabel?: string;
}

export interface LiveHeroBuildGroup {
  id?: string;
  /** Official Deadlock numeric hero_build_id for in-game Build Browser import */
  buildId?: number;
  category: 'winrate' | 'popular' | 'pro';
  label: string;
  author: string;
  authorTeam?: string;
  description: string;
  winRate?: number;
  matches?: number;
  players?: number;
  favorites?: number;
  totalCost: number;
  stages: Array<{
    stageName: string;
    items: Array<{
      id: string;
      name: string;
      cost: number;
      category: string;
      iconUrl?: string;
    }>;
  }>;
  abilityOrder: string[];
  runes?: {
    primaryTree: string;
    primaryIcon?: string;
    keystone: string;
    keystoneIcon?: string;
    keystoneDesc?: string;
    primaryRunes?: LiveHeroRuneEntry[];
    secondaryTree: string;
    secondaryIcon?: string;
    secondaryRunes?: LiveHeroRuneEntry[];
    shards: string[];
    shardDetails?: Array<{ label: string; description: string }>;
  };
}

export interface LiveHeroMatchupStat {
  heroId: string;
  name: string;
  portraitUrl?: string;
  winRate: number;
  matches: number;
}

export interface LiveHeroDetail {
  gameId: string;
  id: string;
  numericId?: number;
  assetKey: string;
  name: string;
  title: string;
  primaryFunction: string;
  functions: string[];
  lore: string;
  playstyle?: string;
  allyTips: string[];
  enemyTips: string[];
  portraitUrl: string;
  splashUrl: string;
  weaponImageUrl?: string;
  gallery: Array<{ label: string; imageUrl: string }>;
  baseStats: HeroBaseStats;
  infoRatings?: { attack: number; defense: number; magic: number; difficulty: number };
  tacticalInfo?: {
    damageType: string;
    attackType: string;
    style?: number;
  };
  playstyleInfo?: {
    damage: number;
    durability: number;
    crowdControl: number;
    mobility: number;
    utility: number;
  };
  weaponStats?: {
    name?: string;
    bulletDamage?: number;
    bulletsPerShot?: number;
    clipSize?: number;
    roundsPerSec?: number;
    baseDps?: number;
    reloadTime?: number;
    bulletSpeed?: number;
    falloffStart?: number;
    falloffEnd?: number;
    attributes?: string[];
  };
  combatAnalytics?: {
    winRate: number;
    matches: number;
    avgKills: number;
    avgDeaths: number;
    avgAssists: number;
    avgDamage: number;
    avgDamageTaken: number;
    avgBossDamage: number;
    avgLastHits: number;
    avgDenies: number;
    accuracyPct: number;
    avgNetWorth: number;
  };
  realAbilityOrderMeta?: {
    winRate: number;
    matches: number;
  };
  abilities: LiveAbilityInfo[];
  builds: LiveHeroBuildGroup[];
  counters: LiveHeroMatchupStat[];
  synergies: LiveHeroMatchupStat[];
  sourceLabel: string;
  patch: string;
}

export interface LiveMapObjective {
  id: string;
  label: string;
  x: number; // 0..100 percentage
  y: number; // 0..100 percentage
  team: 'team0' | 'team1' | 'neutral';
  category:
    | 'core'
    | 'titan'
    | 'inhibitor'
    | 'tier2'
    | 'tier1'
    | 'boss'
    | 'buff'
    | 'camp'
    | 'casino'
    | 'breakable'
    | 'bridge_buff';
  /** True-to-game turret / guardian / walker attack range for hover overlay */
  attackRange?: number;
  attackRangeUnit?: 'units' | 'meters';
  /** Official first spawn time label (e.g. '1:30', '5:00', '8:00') */
  spawnLabel?: string;
  /** Official respawn interval label (e.g. '2:15', '5:00', '6:00') */
  respawnLabel?: string;
  /** Optional custom hex color for distinct camp/spawn coding */
  colorHex?: string;
  /** Short tactical note shown on hover */
  detailNote?: string;
}

export interface LiveMapNeutralCamp {
  id: string;
  name: string;
  kind:
    | 'vault'
    | 'strong'
    | 'medium'
    | 'weak'
    | 'blue'
    | 'red'
    | 'raptors'
    | 'wolves'
    | 'gromp'
    | 'krugs'
    | 'scuttle'
    | 'bridge_buff'
    | 'breakable'
    | string;
  x: number; // 0..100
  y: number; // 0..100
  iconUrl?: string;
  colorHex?: string;
  spawnLabel?: string;
  respawnLabel?: string;
  detailNote?: string;
}

export interface LiveMapZiplinePath {
  id: string;
  label: string;
  color: string;
  points: string; // SVG polyline points in 0..100 space
}

export interface LiveMapData {
  mapName: string;
  primaryImageUrl: string;
  alternateImages?: Array<{ id: string; label: string; url: string }>;
  objectives: LiveMapObjective[];
  neutralCamps?: LiveMapNeutralCamp[];
  ziplinePaths?: LiveMapZiplinePath[];
}

export interface SummonerSpellInfo {
  id: string;
  name: string;
  cooldown: string;
  range: string;
  /** Explicit range formatted with "unidades do jogo" or "Pessoal (no campeão)" */
  rangeUnitsLabel?: string;
  modes: string[];
  iconUrl: string;
  description: string;
  /** Exact numeric effect breakdown (heal amount, shield value, damage, duration) */
  effectDetails?: string;
  /** Compact structured stat pills/rows shown on hover and pinned view */
  effectHighlights?: Array<{ label: string; value: string }>;
}

export interface RuneTreeInfo {
  id: number;
  key: string;
  name: string;
  iconUrl: string;
  slots: Array<{
    runes: Array<{
      id: number;
      name: string;
      iconUrl: string;
      shortDesc: string;
    }>;
  }>;
}

export interface OfficialRankInfo {
  tier: number;
  name: string;
  color?: string;
  imageUrl?: string;
}

export interface LeaderboardEntryInfo {
  rank: number;
  accountName: string;
  accountId?: number;
  topHeroIds: number[];
  topHeroNames: string[];
  topHeroPortraits: string[];
  badgeLevel?: number;
  lpOrRating?: string;
  winRate?: number;
  rankLabel?: string;
  region?: string;
}

export interface ActiveMatchInfo {
  matchId: number;
  startTimeMs: number;
  durationMinutes: number;
  spectators?: number;
  queueLabel?: string;
  avgRankLabel?: string;
  /** Origin of this live match entry (e.g. 'Deadlock API Ao Vivo' or 'Referência Meta (Spectator Riot requer chave privada)') */
  sourceLabel?: string;
  /** Documentation or API endpoint URL for full transparency */
  sourceUrl?: string;
  /** True when the game's official spectator API requires a private key and cards show reference high-elo comps */
  isSimulated?: boolean;
  /** Direct external URL where the user can watch live gameplay (e.g. Twitch directory / LoL Esports) */
  watchUrl?: string;
  watchLabel?: string;
  team0Heroes: Array<{ name: string; portraitUrl?: string }>;
  team1Heroes: Array<{ name: string; portraitUrl?: string }>;
}

export interface PatchStatChange {
  statLabel: string;
  before?: string;
  after?: string;
  deltaLabel?: string;
  direction: 'buff' | 'nerf' | 'adjust';
}

export interface PatchBalanceItem {
  target: string;
  direction: 'buff' | 'nerf' | 'adjust';
  summary: string;
  statChanges?: PatchStatChange[];
}

export interface LivePatchDetail {
  id: string;
  version: string;
  dateLabel: string;
  author?: string;
  headline: string;
  url?: string;
  highlights: string[];
  balanceBreakdown?: {
    buffs: PatchBalanceItem[];
    nerfs: PatchBalanceItem[];
    adjustments: PatchBalanceItem[];
    systemChanges: string[];
  };
}

export interface LiveGameCatalog {
  gameId: string;
  sourceMode: 'live' | 'snapshot';
  patch: string;
  fullVersion: string;
  endpoint: string;
  syncedAt: string;
  heroBannerUrl?: string;
  logoUrl?: string;
  heroes: TierEntry[];
  items: CatalogItem[];
  functions: string[];
  mapData?: LiveMapData;
  patches: LivePatchDetail[];
  news: GameNewsItem[];
  liveMatches?: MatchRecord[];
  summonerSpells?: SummonerSpellInfo[];
  runeTrees?: RuneTreeInfo[];
  officialRanks?: OfficialRankInfo[];
  leaderboard?: LeaderboardEntryInfo[];
  leaderboardRegion?: string;
  activeMatches?: ActiveMatchInfo[];
  fromCache?: boolean;
}

export type ItemCategory =
  | 'Core'
  | 'Inicial'
  | 'Bota'
  | 'Situacional'
  | 'Arma'
  | 'Vitalidade'
  | 'Espírito'
  | 'Flex';

export interface BuildItem {
  id: string;
  officialId?: string;
  name: string;
  cost: number;
  category: ItemCategory;
  stage: 'Início' | 'Meio' | 'Fim' | 'Situacional';
  statHighlight: string;
}

export interface BuildVariant {
  id: string;
  label: string;
  winRate: number;
  pickRate: number;
  matches: number;
  totalCost: number;
  dpsIndex: number;
  burstIndex: number;
  survivabilityIndex: number;
  items: BuildItem[];
  runesOrFlex: {
    primaryTree: string;
    keystone: string;
    secondaryTree: string;
    notes: string[];
  };
  spellsOrActives: string[];
  skillOrder: Array<{
    level: number;
    key: string;
  }>;
  abilityLabels: Record<string, string>;
}

export interface CharacterBuildProfile {
  characterId: string;
  characterAssetKey: string;
  characterName: string;
  role: string;
  patch: string;
  variants: BuildVariant[];
}

export interface ParticipantItemSlot {
  name: string;
  officialId?: string;
  iconUrl?: string;
  category?: ItemCategory;
  cost?: number;
}

export interface ParticipantTimelinePoint {
  minute: number;
  resourceTotal: number;
  damageToHeroes: number;
  damageTaken: number;
  healingDone: number;
  objectiveDamage: number;
}

export interface MatchParticipant {
  playerName: string;
  tagOrId: string;
  isCurrentUser?: boolean;
  character: string;
  characterAssetKey: string;
  portraitUrl?: string;
  role: string;
  team: 'teamA' | 'teamB';
  kills: number;
  deaths: number;
  assists: number;
  farmOrDenies: string;
  resourceTotal: number;
  damageToHeroes: number;
  damageTaken: number;
  objectiveDamage: number;
  healingDone: number;
  visionScore: number;
  items: ParticipantItemSlot[];
  trinket?: ParticipantItemSlot;
  /** Real or per-player timeline points when delivered by live match metadata */
  playerTimeline?: ParticipantTimelinePoint[];
}

export interface MatchTimelinePoint {
  minute: number;
  teamADiff: number;
  playerResource: number;
  teamAvgResource: number;
  enemyAvgResource: number;
  playerDamageCum: number;
  teamAvgDamageCum: number;
  enemyAvgDamageCum: number;
  playerDamageTakenCum: number;
  teamAvgDamageTakenCum: number;
  enemyAvgDamageTakenCum: number;
  playerHealingCum: number;
  teamAvgHealingCum: number;
  enemyAvgHealingCum: number;
}

export interface MatchRecord {
  id: string;
  gameId: string;
  queueName: string;
  result: 'win' | 'loss';
  durationSeconds: number;
  playedAtLabel: string;
  timestampMs: number;
  patch: string;
  playerCharacter: string;
  playerAssetKey: string;
  playerPortraitUrl?: string;
  playerRole: string;
  kills: number;
  deaths: number;
  assists: number;
  resourcePerMin: number;
  damagePerMin: number;
  isLiveApiMatch?: boolean;
  /** Official match ID (Deadlock numeric match_id or LoL OP.GG game ID) for lazy full-scoreboard hydration */
  rawMatchId?: number | string;
  /** Indicates whether full multi-player scoreboard & items have already been loaded for this match */
  detailsLoaded?: boolean;
  damageComposition: {
    primaryLabel: string;
    primaryPct: number;
    secondaryLabel: string;
    secondaryPct: number;
    utilityLabel: string;
    utilityPct: number;
  };
  teamAName: string;
  teamBName: string;
  teamAKills: number;
  teamBKills: number;
  participants: MatchParticipant[];
  timeline: MatchTimelinePoint[];
}

export interface TacticalMapNode {
  id: string;
  label: string;
  layer: 'objectives' | 'heatmap' | 'vision' | 'routes';
  x: number;
  y: number;
  minMinute: number;
  maxMinute: number;
  priority: 'Alta' | 'Média' | 'Tática';
  timing: string;
  description: string;
  metricBadge: string;
  isImported?: boolean;
}

export interface TacticalMapRoute {
  id: string;
  label: string;
  layer: 'routes' | 'vision';
  color: string;
  points: string;
  minMinute: number;
}

export interface CompanionTimerPreset {
  id: string;
  label: string;
  durationSeconds: number;
  note: string;
}

export interface TacticalMapConfig {
  mapName: string;
  mapSubtitle: string;
  styleVariant: 'summoners-rift' | 'cursed-apple';
  officialMapUrl?: string;
  maxMinutes: number;
  layerLabels: {
    objectives: string;
    heatmap: string;
    vision: string;
    routes: string;
  };
  timerPresets: CompanionTimerPreset[];
  nodes: TacticalMapNode[];
  routes: TacticalMapRoute[];
}

export interface PatchChange {
  target: string;
  category: 'Buff' | 'Nerf' | 'Ajuste' | 'Item';
  summary: string;
  delta: string;
}

export interface PatchNote {
  version: string;
  dateLabel: string;
  headline: string;
  changes: PatchChange[];
}

export interface GameNewsItem {
  id: string;
  title: string;
  category: string;
  dateLabel: string;
  summary: string;
  readTime: string;
  url?: string;
}

export interface GameAdapter {
  id: string;
  name: string;
  shortName: string;
  developer: string;
  genre: string;
  platformHint: 'Riot ID' | 'Steam ID' | 'ID do Jogo';
  accountPlaceholder: string;
  heroBannerPath: string;
  cardBannerPath: string;
  logoUrl?: string;
  ddragonVersion?: string;
  teamSize: number;
  itemSlotCount: number; // 6 for LoL (+trinket), 10 for Deadlock
  resourceUnit: string;
  resourceShort: string;
  secondaryMetricLabel: string;
  banColumnLabel: string;
  liveApiRoute?: string;
  patch: string;
  roles: string[];
  theme: GameThemePalette;
  apiProviders: ApiProviderConfig[];
  tierList: TierEntry[];
  builds: CharacterBuildProfile[];
  matches: MatchRecord[];
  tacticalMap: TacticalMapConfig;
  patchNotes: PatchNote[];
  news: GameNewsItem[];
}

export interface LinkedAccount {
  id: string;
  gameId: string;
  gameName: string;
  identifier: string;
  /** Resolved human-readable display name (e.g. Steam persona name when identifier is a numeric Steam ID) */
  displayName?: string;
  platform: 'Riot ID' | 'Steam' | 'Outro';
  region: string;
  rankLabel: string;
  lpOrRating: string;
  winRate: number;
  avgKda: number;
  recentMatchesCount: number;
  hoursPlayed30d: number;
  addedAt: string;
}

export type PlayerProfileRole = 'main' | 'friend';

export interface PlayerProfileGroup {
  id: string;
  name: string;
  role: PlayerProfileRole;
  linkedAccounts: LinkedAccount[];
  createdAt: string;
}

export interface CookieProfile {
  version: number;
  themeMode: 'dark' | 'light';
  /** Active profile's linked accounts (kept in sync with activeProfileId for backward compatibility) */
  linkedAccounts: LinkedAccount[];
  preferredApis: Record<string, string>;
  /** Multiple named profiles saved in cookie (Principal + Amigos) */
  profiles?: PlayerProfileGroup[];
  /** Currently active profile ID */
  activeProfileId?: string;
}

export interface LiveSyncResult {
  gameId: string;
  provider: string;
  sourceMode: 'live' | 'snapshot';
  patch: string;
  fullVersion: string;
  entityCount: number;
  endpoint: string;
  heroBannerUrl?: string;
  officialNews?: GameNewsItem[];
  syncedAt: string;
  fromCache?: boolean;
}

export interface PlayerSearchHit {
  id: string;
  displayName: string;
  subtitle: string;
  avatarUrl?: string;
  region?: string;
  profileUrl?: string;
}

export interface PlayerTopHeroStat {
  heroId: string;
  assetKey: string;
  name: string;
  role: string;
  portraitUrl?: string;
  matches: number;
  wins: number;
  winRate: number;
  kda: number;
  timePlayedSeconds: number;
}

export interface PlayerActivityBucket {
  label: string;
  rangeLabel: string;
  matches: number;
  sharePct: number;
}

export interface PlayerPerformancePoint {
  label: string;
  result: 'win' | 'loss';
  heroName: string;
  kda: number;
  resourcePerMin: number;
  damagePerMin: number;
  winRateCum: number;
}

export interface PlayerRelationStat {
  accountId: string;
  displayName?: string;
  avatarUrl?: string;
  profileUrl?: string;
  matches: number;
  wins: number;
  winRate: number;
}

export interface PlayerProfileData {
  gameId: string;
  identifier: string;
  displayName: string;
  avatarUrl?: string;
  steamProfileUrl?: string;
  profileUrl?: string;
  region: string;
  datacenter?: string;
  rankLabel: string;
  rankImageUrl?: string;
  lpOrRating: string;
  sourceMode: 'live-api' | 'linked-account';
  sourceLabel: string;
  /** Exact API provider ID chosen by the user that produced this profile snapshot */
  providerId?: string;
  /** ISO timestamp when this profile snapshot was fetched from the chosen API */
  syncedAt?: string;
  totalMatches: number;
  wins: number;
  losses: number;
  winRate: number;
  avgKda: number;
  avgKills: number;
  avgDeaths: number;
  avgAssists: number;
  totalPlaytimeSeconds: number;
  avgActiveSessionMinutes: number;
  activeDaysPerWeek: number;
  preferredRole?: string;
  preferredRoleSharePct?: number;
  peakHoursLabel: string;
  activityBuckets: PlayerActivityBucket[];
  topHeroes: PlayerTopHeroStat[];
  performanceSeries: PlayerPerformancePoint[];
  matches: MatchRecord[];
  frequentMates?: PlayerRelationStat[];
  frequentEnemies?: PlayerRelationStat[];
  /** Optional provider PUUID (LoL) for fast cursor-based match pagination */
  puuid?: string;
  /** Optional cursor (e.g. OP.GG v3 ended_at ISO timestamp) to load older match history pages in real time */
  nextMatchCursor?: string;
  noPublicMatchHistoryNote?: string;
}

