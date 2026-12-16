import type {
  GameAdapter,
  LeaderboardEntryInfo,
  LiveGameCatalog,
  LiveHeroDetail,
  LiveSyncResult,
  MatchParticipant,
  MatchRecord,
  PlayerProfileData,
  PlayerSearchHit,
} from './types';
import { coalesceInFlight, createBoundedTtlCache, normalizeProviderId } from './analytics';
import {
  isJsonContentType,
  resolveApiEndpointUrl,
  shouldUseStaticClientFirst,
} from './runtimeMode';

export const DEFAULT_DDRAGON_VERSION = '16.24.1';

const LOL_ADAPTER: GameAdapter = {
  id: 'lol',
  name: 'League of Legends',
  shortName: 'LoL',
  developer: 'Riot Games',
  genre: 'MOBA 5v5',
  platformHint: 'Riot ID',
  accountPlaceholder: 'Nome#BR1 (ex: Faker#KR1)',
  // 100% Official Riot Games Data Dragon Splash Art & Official LoL Vector Logo
  heroBannerPath: 'https://ddragon.leagueoflegends.com/cdn/img/champion/splash/Viktor_0.jpg',
  cardBannerPath: 'https://ddragon.leagueoflegends.com/cdn/img/champion/splash/Ahri_0.jpg',
  logoUrl: 'https://upload.wikimedia.org/wikipedia/commons/d/d8/League_of_Legends_2019_vector.svg',
  ddragonVersion: DEFAULT_DDRAGON_VERSION,
  teamSize: 5,
  itemSlotCount: 6,
  resourceUnit: 'Ouro',
  resourceShort: 'Ouro/min',
  secondaryMetricLabel: 'Visão',
  banColumnLabel: 'Ban %',
  liveApiRoute: '/api/games/lol/live',
  patch: '26.24',
  roles: ['Todas', 'Assassino', 'Atirador', 'Lutador', 'Mago', 'Suporte', 'Tanque'],
  // Official Riot Runeterra / Hextech Full-Interface Palette
  theme: {
    accent: '#C89B3C',
    accentHover: '#A87D28',
    secondary: '#0AC8B9',
    paletteName: 'Hextec Ouro & Azul Runeterra',
    rationale: 'Paleta oficial do cliente League of Legends: azul-noite profundo Runeterra, ouro Hextec e ciano Arcano.',
    dark: {
      canvas: '#07101E',
      surface: '#0D192B',
      surfaceAlt: '#091322',
      border: '#1D3250',
    },
    light: {
      canvas: '#DCE8F8',
      surface: '#ECF3FC',
      surfaceAlt: '#D0E0F5',
      border: '#A0BCE0',
    },
  },
  apiProviders: [
    {
      id: 'riot_ddragon',
      name: 'Riot Data Dragon + OP.GG (Esmeralda+)',
      shortName: 'Data Dragon',
      endpointLabel: 'ddragon.leagueoflegends.com + lol-api-champion.op.gg (emerald_plus)',
      isOfficial: true,
      openAccess: true,
      coverageScore: 96,
      freshnessScore: 98,
      latencyMs: 62,
      perspectiveSummary: 'Catálogo oficial Riot Data Dragon combinado às taxas ranqueadas globais Esmeralda+ ao vivo via OP.GG API.',
      metricLens: 'official-raw',
      winrateOffset: 0,
      pickrateMultiplier: 1.0,
      kdaMultiplier: 1.0,
    },
    {
      id: 'community_dragon',
      name: 'CommunityDragon + OP.GG (Platina+)',
      shortName: 'CommunityDragon',
      endpointLabel: 'raw.communitydragon.org + lol-api-champion.op.gg (platinum_plus)',
      isOfficial: false,
      openAccess: true,
      coverageScore: 92,
      freshnessScore: 95,
      latencyMs: 108,
      perspectiveSummary: 'Ativos CommunityDragon combinados ao recorte ranqueado real Platina+ ao vivo via OP.GG API.',
      metricLens: 'community-weighted',
      winrateOffset: 0,
      pickrateMultiplier: 1.0,
      kdaMultiplier: 1.0,
    },
    {
      id: 'meta_index',
      name: 'High-Elo Meta (OP.GG Mestre+)',
      shortName: 'High-Elo Meta',
      endpointLabel: 'lol-api-champion.op.gg (master_plus)',
      isOfficial: false,
      openAccess: true,
      coverageScore: 84,
      freshnessScore: 90,
      latencyMs: 140,
      perspectiveSummary: 'Dados ranqueados reais ao vivo do recorte Mestre+ (Master+) direto da OP.GG Champion API.',
      metricLens: 'high-elo-meta',
      winrateOffset: 0,
      pickrateMultiplier: 1.0,
      kdaMultiplier: 1.0,
    },
  ],
  tierList: [
    { id: 'ahri', assetKey: 'Ahri', name: 'Ahri', subtitle: 'A Raposa de Nove Caudas', role: 'Mago', functions: ['Mago', 'Assassino'], tier: 'S+', tierScore: 86.2, winRate: 52.8, pickRate: 13.4, banOrPriorityRate: 9.2, kda: 3.42, avgDamage: 24800, avgResourcePerMin: 428, matchesSampled: 142890, trend: 1.4, counters: ['Viktor', 'Sylas', 'Orianna'], synergies: ['Vi', 'Viego', 'Thresh'], avatarHue: 206, initials: 'AH' },
    { id: 'jinx', assetKey: 'Jinx', name: 'Jinx', subtitle: 'O Gatilho Desenfreado', role: 'Atirador', functions: ['Atirador'], tier: 'S+', tierScore: 85.4, winRate: 53.1, pickRate: 18.6, banOrPriorityRate: 6.4, kda: 3.15, avgDamage: 28900, avgResourcePerMin: 465, matchesSampled: 198420, trend: 1.9, counters: ["Kai'Sa", 'Thresh'], synergies: ['Lulu', 'Thresh', 'Vi'], avatarHue: 324, initials: 'JX' },
    { id: 'viego', assetKey: 'Viego', name: 'Viego', subtitle: 'O Rei Destruído', role: 'Lutador', functions: ['Lutador', 'Assassino'], tier: 'S', tierScore: 76.1, winRate: 51.6, pickRate: 15.2, banOrPriorityRate: 11.8, kda: 3.21, avgDamage: 21400, avgResourcePerMin: 412, matchesSampled: 164200, trend: 0.8, counters: ['Vi', 'Lee Sin'], synergies: ['Ahri', 'Ambessa', 'Lulu'], avatarHue: 168, initials: 'VG' },
    { id: 'ambessa', assetKey: 'Ambessa', name: 'Ambessa', subtitle: 'Matriarca da Guerra', role: 'Lutador', functions: ['Lutador', 'Assassino'], tier: 'S', tierScore: 74.5, winRate: 51.9, pickRate: 9.8, banOrPriorityRate: 24.5, kda: 2.74, avgDamage: 25100, avgResourcePerMin: 438, matchesSampled: 96400, trend: 2.1, counters: ['Darius', 'Aatrox'], synergies: ['Viego', 'Orianna'], avatarHue: 18, initials: 'AM' },
    { id: 'thresh', assetKey: 'Thresh', name: 'Thresh', subtitle: 'O Guardião das Correntes', role: 'Suporte', functions: ['Suporte', 'Tanque'], tier: 'S', tierScore: 73.8, winRate: 51.4, pickRate: 14.1, banOrPriorityRate: 8.7, kda: 3.68, avgDamage: 9200, avgResourcePerMin: 274, matchesSampled: 153100, trend: 0.6, counters: ['Lulu'], synergies: ['Jinx', 'Ahri', 'Lee Sin'], avatarHue: 174, initials: 'TH' },
    { id: 'viktor', assetKey: 'Viktor', name: 'Viktor', subtitle: 'O Arauto das Máquinas', role: 'Mago', functions: ['Mago'], tier: 'S', tierScore: 72.9, winRate: 52.2, pickRate: 11.3, banOrPriorityRate: 12.1, kda: 3.28, avgDamage: 27600, avgResourcePerMin: 441, matchesSampled: 118700, trend: -0.4, counters: ['Sylas', 'Ahri'], synergies: ['Aatrox', 'Vi'], avatarHue: 42, initials: 'VK' },
    { id: 'vi', assetKey: 'Vi', name: 'Vi', subtitle: 'A Defensora de Piltover', role: 'Lutador', functions: ['Lutador', 'Assassino'], tier: 'A', tierScore: 65.2, winRate: 51.2, pickRate: 8.4, banOrPriorityRate: 4.1, kda: 3.12, avgDamage: 18900, avgResourcePerMin: 392, matchesSampled: 89300, trend: 0.9, counters: ['Viego'], synergies: ['Ahri', 'Orianna', 'Jinx'], avatarHue: 344, initials: 'VI' },
    { id: 'kaisa', assetKey: 'Kaisa', name: "Kai'Sa", subtitle: 'Filha do Vazio', role: 'Atirador', functions: ['Atirador', 'Mago'], tier: 'A', tierScore: 64.8, winRate: 50.6, pickRate: 21.4, banOrPriorityRate: 7.9, kda: 3.04, avgDamage: 26300, avgResourcePerMin: 452, matchesSampled: 229100, trend: -0.2, counters: ['Jinx'], synergies: ['Thresh', 'Vi'], avatarHue: 272, initials: 'KS' },
    { id: 'darius', assetKey: 'Darius', name: 'Darius', subtitle: 'A Mão de Noxus', role: 'Lutador', functions: ['Lutador', 'Tanque'], tier: 'A', tierScore: 62.1, winRate: 51.3, pickRate: 9.1, banOrPriorityRate: 16.4, kda: 2.55, avgDamage: 23400, avgResourcePerMin: 424, matchesSampled: 102500, trend: 0.3, counters: ['Aatrox'], synergies: ['Lulu', 'Orianna'], avatarHue: 4, initials: 'DR' },
    { id: 'lulu', assetKey: 'Lulu', name: 'Lulu', subtitle: 'A Fada Feiticeira', role: 'Suporte', functions: ['Suporte', 'Mago'], tier: 'A', tierScore: 61.7, winRate: 51.7, pickRate: 11.9, banOrPriorityRate: 13.2, kda: 3.94, avgDamage: 8100, avgResourcePerMin: 268, matchesSampled: 124900, trend: 1.1, counters: ['Thresh'], synergies: ['Jinx', 'Viego', 'Darius'], avatarHue: 288, initials: 'LU' },
    { id: 'sylas', assetKey: 'Sylas', name: 'Sylas', subtitle: 'O Abjugado', role: 'Mago', functions: ['Mago', 'Assassino'], tier: 'A', tierScore: 59.4, winRate: 50.4, pickRate: 12.6, banOrPriorityRate: 14.0, kda: 2.86, avgDamage: 25400, avgResourcePerMin: 416, matchesSampled: 138400, trend: -0.7, counters: ['Ahri', 'Orianna'], synergies: ['Lee Sin', 'Ambessa'], avatarHue: 226, initials: 'SY' },
    { id: 'leesin', assetKey: 'LeeSin', name: 'Lee Sin', subtitle: 'O Monge Cego', role: 'Lutador', functions: ['Lutador', 'Assassino'], tier: 'B', tierScore: 53.0, winRate: 49.6, pickRate: 14.8, banOrPriorityRate: 8.3, kda: 3.08, avgDamage: 17600, avgResourcePerMin: 386, matchesSampled: 161200, trend: -0.5, counters: ['Vi', 'Viego'], synergies: ['Sylas', 'Thresh'], avatarHue: 28, initials: 'LS' },
    { id: 'aatrox', assetKey: 'Aatrox', name: 'Aatrox', subtitle: 'A Espada Darkin', role: 'Lutador', functions: ['Lutador'], tier: 'B', tierScore: 51.4, winRate: 49.9, pickRate: 10.4, banOrPriorityRate: 9.5, kda: 2.48, avgDamage: 24100, avgResourcePerMin: 418, matchesSampled: 113800, trend: -0.9, counters: ['Ambessa', 'Darius'], synergies: ['Viktor', 'Orianna'], avatarHue: 355, initials: 'AA' },
    { id: 'orianna', assetKey: 'Orianna', name: 'Orianna', subtitle: 'A Donzela Mecânica', role: 'Mago', functions: ['Mago', 'Suporte'], tier: 'B', tierScore: 50.2, winRate: 49.7, pickRate: 6.2, banOrPriorityRate: 2.1, kda: 3.31, avgDamage: 24200, avgResourcePerMin: 422, matchesSampled: 64100, trend: 0.2, counters: ['Viktor'], synergies: ['Vi', 'Ambessa', 'Aatrox'], avatarHue: 192, initials: 'OR' },
  ],
  builds: [
    {
      characterId: 'ahri',
      characterAssetKey: 'Ahri',
      characterName: 'Ahri',
      role: 'Meio',
      patch: '26.24',
      variants: [
        {
          id: 'ahri-malignance',
          label: 'Maior Winrate · Controle de Luta',
          winRate: 54.6,
          pickRate: 58.2,
          matches: 83140,
          totalCost: 14950,
          dpsIndex: 86,
          burstIndex: 91,
          survivabilityIndex: 68,
          items: [
            { id: 'doran-ring', officialId: '1056', name: 'Anel de Doran', cost: 400, category: 'Inicial', stage: 'Início', statHighlight: '+18 PdH · Mana' },
            { id: 'sorc-shoes', officialId: '3020', name: 'Sapatos do Feiticeiro', cost: 1100, category: 'Bota', stage: 'Início', statHighlight: '+15 Pen. Mágica' },
            { id: 'malignance', officialId: '3118', name: 'Malevolência', cost: 2700, category: 'Core', stage: 'Meio', statHighlight: 'Redução de CD na Ult' },
            { id: 'horizon-focus', officialId: '4628', name: 'Foco do Horizonte', cost: 2750, category: 'Core', stage: 'Meio', statHighlight: '+10% Dano à Distância' },
            { id: 'rabadon', officialId: '3089', name: 'Capuz da Morte de Rabadon', cost: 3600, category: 'Core', stage: 'Fim', statHighlight: '+130 PdH · +30% PdH' },
            { id: 'zhonya', officialId: '3157', name: 'Ampulheta de Zhonya', cost: 3250, category: 'Situacional', stage: 'Situacional', statHighlight: 'Estase · +50 Armadura' },
          ],
          runesOrFlex: {
            primaryTree: 'Dominação',
            keystone: 'Eletrocutar',
            secondaryTree: 'Feitiçaria (Faixa de Fluxo + Transcendência)',
            notes: ['+9 Força Adaptativa', '+9 Força Adaptativa', '+65–180 Vida'],
          },
          spellsOrActives: ['Flash', 'Incendiar'],
          abilityLabels: { Q: 'Orbe da Ilusão', W: 'Fogo de Raposa', E: 'Encanto', R: 'Ímpeto Espiritual' },
          skillOrder: [
            { level: 1, key: 'Q' }, { level: 2, key: 'W' }, { level: 3, key: 'E' }, { level: 4, key: 'Q' }, { level: 5, key: 'Q' }, { level: 6, key: 'R' },
            { level: 7, key: 'Q' }, { level: 8, key: 'W' }, { level: 9, key: 'Q' }, { level: 10, key: 'W' }, { level: 11, key: 'R' }, { level: 12, key: 'W' },
            { level: 13, key: 'W' }, { level: 14, key: 'E' }, { level: 15, key: 'E' }, { level: 16, key: 'R' }, { level: 17, key: 'E' }, { level: 18, key: 'E' },
          ],
        },
        {
          id: 'ahri-blackfire',
          label: 'Dano Contínuo · Anti-Tank',
          winRate: 53.1,
          pickRate: 24.7,
          matches: 35210,
          totalCost: 15300,
          dpsIndex: 94,
          burstIndex: 79,
          survivabilityIndex: 74,
          items: [
            { id: 'doran-ring', officialId: '1056', name: 'Anel de Doran', cost: 400, category: 'Inicial', stage: 'Início', statHighlight: '+18 PdH · Mana' },
            { id: 'ionian-boots', officialId: '3158', name: 'Botas Ionianas da Lucidez', cost: 900, category: 'Bota', stage: 'Início', statHighlight: '+15 Aceleração' },
            { id: 'blackfire', officialId: '2503', name: 'Tocha de Chamas Negras', cost: 2800, category: 'Core', stage: 'Meio', statHighlight: 'Queimadura em Área' },
            { id: 'liandry', officialId: '6653', name: 'Tormento de Liandry', cost: 3000, category: 'Core', stage: 'Meio', statHighlight: 'Dano % Vida Máxima' },
            { id: 'shadowflame', officialId: '4645', name: 'Chama Sombria', cost: 3200, category: 'Core', stage: 'Fim', statHighlight: 'Crítico Mágico em Alvos Baixos' },
            { id: 'rabadon', officialId: '3089', name: 'Capuz da Morte de Rabadon', cost: 3600, category: 'Situacional', stage: 'Situacional', statHighlight: 'Escala Máxima PdH' },
          ],
          runesOrFlex: {
            primaryTree: 'Feitiçaria',
            keystone: 'Invocar Aery',
            secondaryTree: 'Inspiração (Entrega de Biscoitos + Perspicácia Cósmica)',
            notes: ['+10% Vel. Ataque', '+9 Força Adaptativa', '+65–180 Vida'],
          },
          spellsOrActives: ['Flash', 'Teleporte'],
          abilityLabels: { Q: 'Orbe da Ilusão', W: 'Fogo de Raposa', E: 'Encanto', R: 'Ímpeto Espiritual' },
          skillOrder: [
            { level: 1, key: 'W' }, { level: 2, key: 'Q' }, { level: 3, key: 'E' }, { level: 4, key: 'Q' }, { level: 5, key: 'Q' }, { level: 6, key: 'R' },
            { level: 7, key: 'Q' }, { level: 8, key: 'W' }, { level: 9, key: 'Q' }, { level: 10, key: 'W' }, { level: 11, key: 'R' }, { level: 12, key: 'W' },
            { level: 13, key: 'W' }, { level: 14, key: 'E' }, { level: 15, key: 'E' }, { level: 16, key: 'R' }, { level: 17, key: 'E' }, { level: 18, key: 'E' },
          ],
        },
      ],
    },
    {
      characterId: 'jinx',
      characterAssetKey: 'Jinx',
      characterName: 'Jinx',
      role: 'Atirador',
      patch: '26.24',
      variants: [
        {
          id: 'jinx-crit',
          label: 'Hypercarry Crítico · 100% Crit',
          winRate: 54.9,
          pickRate: 66.4,
          matches: 131750,
          totalCost: 15800,
          dpsIndex: 98,
          burstIndex: 82,
          survivabilityIndex: 56,
          items: [
            { id: 'doran-blade', officialId: '1055', name: 'Lâmina de Doran', cost: 450, category: 'Inicial', stage: 'Início', statHighlight: '+10 DdA · Roubo de Vida' },
            { id: 'berserker', officialId: '3006', name: 'Grevas do Berserker', cost: 1100, category: 'Bota', stage: 'Início', statHighlight: '+25% Vel. Ataque' },
            { id: 'yuntal', officialId: '3032', name: 'Flechatroz de Yun Tal', cost: 3000, category: 'Core', stage: 'Meio', statHighlight: 'Crit Acumulativo + AS' },
            { id: 'ie', officialId: '3031', name: 'Gume do Infinito', cost: 3600, category: 'Core', stage: 'Meio', statHighlight: '+40% Dano Crítico' },
            { id: 'runaan', officialId: '3085', name: 'Furacão de Runaan', cost: 2650, category: 'Core', stage: 'Fim', statHighlight: 'Disparo Triplo em Área' },
            { id: 'ldr', officialId: '3036', name: 'Lembranças do Lorde Dominik', cost: 3000, category: 'Situacional', stage: 'Situacional', statHighlight: '+35% Pen. de Armadura' },
          ],
          runesOrFlex: {
            primaryTree: 'Precisão',
            keystone: 'Ritmo Fatal',
            secondaryTree: 'Inspiração (Calçados Mágicos + Entrega de Biscoitos)',
            notes: ['+10% Vel. Ataque', '+9 Força Adaptativa', '+65–180 Vida'],
          },
          spellsOrActives: ['Flash', 'Barreira'],
          abilityLabels: { Q: 'Trocando!', W: 'Zap!', E: 'Mordidinha Flamejante!', R: 'Super Mega Míssil da Morte!' },
          skillOrder: [
            { level: 1, key: 'Q' }, { level: 2, key: 'W' }, { level: 3, key: 'E' }, { level: 4, key: 'Q' }, { level: 5, key: 'Q' }, { level: 6, key: 'R' },
            { level: 7, key: 'Q' }, { level: 8, key: 'W' }, { level: 9, key: 'Q' }, { level: 10, key: 'W' }, { level: 11, key: 'R' }, { level: 12, key: 'W' },
            { level: 13, key: 'W' }, { level: 14, key: 'E' }, { level: 15, key: 'E' }, { level: 16, key: 'R' }, { level: 17, key: 'E' }, { level: 18, key: 'E' },
          ],
        },
      ],
    },
    {
      characterId: 'viego',
      characterAssetKey: 'Viego',
      characterName: 'Viego',
      role: 'Selva',
      patch: '26.24',
      variants: [
        {
          id: 'viego-trinity',
          label: 'Skirmisher Reset · Trindade + Coletora',
          winRate: 53.2,
          pickRate: 48.1,
          matches: 78980,
          totalCost: 15250,
          dpsIndex: 90,
          burstIndex: 88,
          survivabilityIndex: 76,
          items: [
            { id: 'gustwalker', officialId: '1102', name: 'Cria de Andabrisas', cost: 450, category: 'Inicial', stage: 'Início', statHighlight: 'Vel. Movimento na Selva' },
            { id: 'steelcaps', officialId: '3047', name: 'Botas Galvanizadas de Aço', cost: 1200, category: 'Bota', stage: 'Início', statHighlight: 'Redução Dano Ataques' },
            { id: 'trinity', officialId: '3078', name: 'Força da Trindade', cost: 3333, category: 'Core', stage: 'Meio', statHighlight: 'Lâmina Arcana + Vida' },
            { id: 'collector', officialId: '6676', name: 'A Coletora', cost: 3000, category: 'Core', stage: 'Meio', statHighlight: 'Execução < 5% Vida' },
            { id: 'sterak', officialId: '3053', name: 'Sinal de Sterak', cost: 3200, category: 'Core', stage: 'Fim', statHighlight: 'Escudo Salva-Vidas' },
            { id: 'deaths-dance', officialId: '6333', name: 'Dança da Morte', cost: 3300, category: 'Situacional', stage: 'Situacional', statHighlight: 'Mitigação de Burst' },
          ],
          runesOrFlex: {
            primaryTree: 'Precisão',
            keystone: 'Conquistador',
            secondaryTree: 'Inspiração (Calçados Mágicos + Perspicácia Cósmica)',
            notes: ['+10% Vel. Ataque', '+9 Força Adaptativa', '+65–180 Vida'],
          },
          spellsOrActives: ['Flash', 'Golpear'],
          abilityLabels: { Q: 'Espada do Rei Destruído', W: 'Fauces Espectrais', E: 'Domínio Atormentado', R: 'Destruidor de Corações' },
          skillOrder: [
            { level: 1, key: 'Q' }, { level: 2, key: 'W' }, { level: 3, key: 'E' }, { level: 4, key: 'Q' }, { level: 5, key: 'Q' }, { level: 6, key: 'R' },
            { level: 7, key: 'Q' }, { level: 8, key: 'E' }, { level: 9, key: 'Q' }, { level: 10, key: 'E' }, { level: 11, key: 'R' }, { level: 12, key: 'E' },
            { level: 13, key: 'E' }, { level: 14, key: 'W' }, { level: 15, key: 'W' }, { level: 16, key: 'R' }, { level: 17, key: 'W' }, { level: 18, key: 'W' },
          ],
        },
      ],
    },
  ],
  matches: [
    {
      id: 'lol-m-101',
      gameId: 'lol',
      queueName: 'Ranqueada Solo/Duo',
      result: 'win',
      durationSeconds: 1894,
      playedAtLabel: 'Há 28 min',
      timestampMs: 1796942000000,
      patch: '26.24',
      playerCharacter: 'Ahri',
      playerAssetKey: 'Ahri',
      playerRole: 'Meio',
      kills: 11,
      deaths: 2,
      assists: 9,
      resourcePerMin: 468,
      damagePerMin: 984,
      damageComposition: {
        primaryLabel: 'Mágico',
        primaryPct: 78,
        secondaryLabel: 'Verdadeiro',
        secondaryPct: 16,
        utilityLabel: 'Físico',
        utilityPct: 6,
      },
      teamAName: 'Equipe Azul',
      teamBName: 'Equipe Vermelha',
      teamAKills: 34,
      teamBKills: 21,
      participants: [
        {
          playerName: 'VortexTop', tagOrId: '#BR1', character: 'Ambessa', characterAssetKey: 'Ambessa', role: 'Topo', team: 'teamA',
          kills: 7, deaths: 4, assists: 8, farmOrDenies: '231 CS', resourceTotal: 13420, damageToHeroes: 26800, damageTaken: 32100, objectiveDamage: 14200, healingDone: 6400, visionScore: 24,
          items: [
            { name: 'Eclipse', officialId: '6692' },
            { name: 'Cutelo Negro', officialId: '3071' },
            { name: 'Dança da Morte', officialId: '6333' },
            { name: 'Botas Galvanizadas de Aço', officialId: '3047' },
            { name: 'Sinal de Sterak', officialId: '3053' },
          ],
          trinket: { name: 'Sentinela Invisível', officialId: '3340' },
        },
        {
          playerName: 'NoxusJG', tagOrId: '#BR1', character: 'Viego', characterAssetKey: 'Viego', role: 'Selva', team: 'teamA',
          kills: 8, deaths: 5, assists: 11, farmOrDenies: '198 CS', resourceTotal: 13910, damageToHeroes: 22900, damageTaken: 28400, objectiveDamage: 24600, healingDone: 8900, visionScore: 31,
          items: [
            { name: 'Força da Trindade', officialId: '3078' },
            { name: 'A Coletora', officialId: '6676' },
            { name: 'Sinal de Sterak', officialId: '3053' },
            { name: 'Passos de Mercúrio', officialId: '3111' },
            { name: 'Dança da Morte', officialId: '6333' },
          ],
          trinket: { name: 'Lente do Oráculo', officialId: '3364' },
        },
        {
          playerName: 'Kaelen', tagOrId: '#BR1', isCurrentUser: true, character: 'Ahri', characterAssetKey: 'Ahri', role: 'Meio', team: 'teamA',
          kills: 11, deaths: 2, assists: 9, farmOrDenies: '248 CS', resourceTotal: 14780, damageToHeroes: 31060, damageTaken: 16800, objectiveDamage: 11400, healingDone: 5200, visionScore: 36,
          items: [
            { name: 'Malevolência', officialId: '3118' },
            { name: 'Foco do Horizonte', officialId: '4628' },
            { name: 'Capuz da Morte de Rabadon', officialId: '3089' },
            { name: 'Ampulheta de Zhonya', officialId: '3157' },
            { name: 'Sapatos do Feiticeiro', officialId: '3020' },
            { name: 'Anel de Doran', officialId: '1056' },
          ],
          trinket: { name: 'Lente do Oráculo', officialId: '3364' },
        },
        {
          playerName: 'LiraADC', tagOrId: '#BR1', character: 'Jinx', characterAssetKey: 'Jinx', role: 'Atirador', team: 'teamA',
          kills: 7, deaths: 5, assists: 10, farmOrDenies: '274 CS', resourceTotal: 14510, damageToHeroes: 29400, damageTaken: 15200, objectiveDamage: 18900, healingDone: 3100, visionScore: 22,
          items: [
            { name: 'Flechatroz de Yun Tal', officialId: '3032' },
            { name: 'Gume do Infinito', officialId: '3031' },
            { name: 'Furacão de Runaan', officialId: '3085' },
            { name: 'Lembranças do Lorde Dominik', officialId: '3036' },
            { name: 'Grevas do Berserker', officialId: '3006' },
          ],
          trinket: { name: 'Sentinela Invisível', officialId: '3340' },
        },
        {
          playerName: 'SoraSup', tagOrId: '#BR1', character: 'Thresh', characterAssetKey: 'Thresh', role: 'Suporte', team: 'teamA',
          kills: 1, deaths: 5, assists: 21, farmOrDenies: '38 CS', resourceTotal: 8940, damageToHeroes: 8600, damageTaken: 21900, objectiveDamage: 3200, healingDone: 4100, visionScore: 74,
          items: [
            { name: 'Medalhão dos Solari de Ferro', officialId: '3190' },
            { name: 'Juramento do Cavaleiro', officialId: '3109' },
            { name: 'Botas Ionianas da Lucidez', officialId: '3158' },
            { name: 'Sentinela de Controle', officialId: '2055' },
          ],
          trinket: { name: 'Lente do Oráculo', officialId: '3364' },
        },
        {
          playerName: 'DariusMain', tagOrId: '#BR1', character: 'Darius', characterAssetKey: 'Darius', role: 'Topo', team: 'teamB',
          kills: 5, deaths: 7, assists: 3, farmOrDenies: '204 CS', resourceTotal: 11200, damageToHeroes: 21300, damageTaken: 35600, objectiveDamage: 8100, healingDone: 7800, visionScore: 18,
          items: [
            { name: 'Quebrapassos', officialId: '6631' },
            { name: 'Sinal de Sterak', officialId: '3053' },
            { name: 'Couraça do Defunto', officialId: '3742' },
            { name: 'Botas Galvanizadas de Aço', officialId: '3047' },
          ],
          trinket: { name: 'Sentinela Invisível', officialId: '3340' },
        },
        {
          playerName: 'ShadowKick', tagOrId: '#BR1', character: 'Lee Sin', characterAssetKey: 'LeeSin', role: 'Selva', team: 'teamB',
          kills: 6, deaths: 7, assists: 6, farmOrDenies: '176 CS', resourceTotal: 11540, damageToHeroes: 18700, damageTaken: 27900, objectiveDamage: 15300, healingDone: 5900, visionScore: 29,
          items: [
            { name: 'Eclipse', officialId: '6692' },
            { name: 'Céu Dividido', officialId: '6610' },
            { name: 'Cutelo Negro', officialId: '3071' },
            { name: 'Passos de Mercúrio', officialId: '3111' },
          ],
          trinket: { name: 'Sentinela Invisível', officialId: '3340' },
        },
        {
          playerName: 'HexCore', tagOrId: '#BR1', character: 'Viktor', characterAssetKey: 'Viktor', role: 'Meio', team: 'teamB',
          kills: 4, deaths: 7, assists: 7, farmOrDenies: '219 CS', resourceTotal: 11890, damageToHeroes: 24900, damageTaken: 18900, objectiveDamage: 6400, healingDone: 1800, visionScore: 25,
          items: [
            { name: 'Tocha de Chamas Negras', officialId: '2503' },
            { name: 'Tormento de Liandry', officialId: '6653' },
            { name: 'Ampulheta de Zhonya', officialId: '3157' },
            { name: 'Sapatos do Feiticeiro', officialId: '3020' },
          ],
          trinket: { name: 'Sentinela Invisível', officialId: '3340' },
        },
        {
          playerName: 'VoidMarks', tagOrId: '#BR1', character: "Kai'Sa", characterAssetKey: 'Kaisa', role: 'Atirador', team: 'teamB',
          kills: 5, deaths: 6, assists: 6, farmOrDenies: '246 CS', resourceTotal: 12640, damageToHeroes: 24100, damageTaken: 17100, objectiveDamage: 9200, healingDone: 2600, visionScore: 19,
          items: [
            { name: 'Faca de Statikk', officialId: '3087' },
            { name: 'Lâmina da Fúria de Guinsoo', officialId: '3124' },
            { name: "Dente de Na'Shor", officialId: '3115' },
            { name: 'Grevas do Berserker', officialId: '3006' },
          ],
          trinket: { name: 'Sentinela Invisível', officialId: '3340' },
        },
        {
          playerName: 'PixShield', tagOrId: '#BR1', character: 'Lulu', characterAssetKey: 'Lulu', role: 'Suporte', team: 'teamB',
          kills: 1, deaths: 7, assists: 13, farmOrDenies: '29 CS', resourceTotal: 7820, damageToHeroes: 7400, damageTaken: 16400, objectiveDamage: 2100, healingDone: 11200, visionScore: 61,
          items: [
            { name: 'Turíbulo Ardente', officialId: '3504' },
            { name: 'Redenção', officialId: '3107' },
            { name: 'Botas Ionianas da Lucidez', officialId: '3158' },
          ],
          trinket: { name: 'Lente do Oráculo', officialId: '3364' },
        },
      ],
      timeline: [
        { minute: 0, teamADiff: 0, playerResource: 500, teamAvgResource: 500, enemyAvgResource: 500, playerDamageCum: 0, teamAvgDamageCum: 0, enemyAvgDamageCum: 0, playerDamageTakenCum: 0, teamAvgDamageTakenCum: 0, enemyAvgDamageTakenCum: 0, playerHealingCum: 0, teamAvgHealingCum: 0, enemyAvgHealingCum: 0 },
        { minute: 5, teamADiff: 420, playerResource: 1920, teamAvgResource: 1740, enemyAvgResource: 1656, playerDamageCum: 2600, teamAvgDamageCum: 2100, enemyAvgDamageCum: 2050, playerDamageTakenCum: 1950, teamAvgDamageTakenCum: 2400, enemyAvgDamageTakenCum: 2510, playerHealingCum: 520, teamAvgHealingCum: 490, enemyAvgHealingCum: 510 },
        { minute: 10, teamADiff: 1150, playerResource: 4280, teamAvgResource: 3820, enemyAvgResource: 3590, playerDamageCum: 7400, teamAvgDamageCum: 5900, enemyAvgDamageCum: 5450, playerDamageTakenCum: 4800, teamAvgDamageTakenCum: 5900, enemyAvgDamageTakenCum: 6200, playerHealingCum: 1350, teamAvgHealingCum: 1280, enemyAvgHealingCum: 1420 },
        { minute: 15, teamADiff: 890, playerResource: 6650, teamAvgResource: 6010, enemyAvgResource: 5832, playerDamageCum: 12900, teamAvgDamageCum: 10200, enemyAvgDamageCum: 9850, playerDamageTakenCum: 7900, teamAvgDamageTakenCum: 9800, enemyAvgDamageTakenCum: 10150, playerHealingCum: 2240, teamAvgHealingCum: 2190, enemyAvgHealingCum: 2480 },
        { minute: 20, teamADiff: 2840, playerResource: 9420, teamAvgResource: 8450, enemyAvgResource: 7882, playerDamageCum: 19400, teamAvgDamageCum: 15100, enemyAvgDamageCum: 13400, playerDamageTakenCum: 11200, teamAvgDamageTakenCum: 14200, enemyAvgDamageTakenCum: 15600, playerHealingCum: 3420, teamAvgHealingCum: 3480, enemyAvgHealingCum: 3720 },
        { minute: 25, teamADiff: 5410, playerResource: 12150, teamAvgResource: 10940, enemyAvgResource: 9858, playerDamageCum: 25600, teamAvgDamageCum: 19800, enemyAvgDamageCum: 16900, playerDamageTakenCum: 14100, teamAvgDamageTakenCum: 18600, enemyAvgDamageTakenCum: 20100, playerHealingCum: 4380, teamAvgHealingCum: 4610, enemyAvgHealingCum: 4810 },
        { minute: 31, teamADiff: 8420, playerResource: 14780, teamAvgResource: 13112, enemyAvgResource: 11018, playerDamageCum: 31060, teamAvgDamageCum: 23752, enemyAvgDamageCum: 19280, playerDamageTakenCum: 16800, teamAvgDamageTakenCum: 22880, enemyAvgDamageTakenCum: 23180, playerHealingCum: 5200, teamAvgHealingCum: 5540, enemyAvgHealingCum: 5860 },
      ],
    },
    {
      id: 'lol-m-102',
      gameId: 'lol',
      queueName: 'Ranqueada Solo/Duo',
      result: 'loss',
      durationSeconds: 1640,
      playedAtLabel: 'Há 2 horas',
      timestampMs: 1796935000000,
      patch: '26.24',
      playerCharacter: 'Viktor',
      playerAssetKey: 'Viktor',
      playerRole: 'Meio',
      kills: 6,
      deaths: 5,
      assists: 7,
      resourcePerMin: 412,
      damagePerMin: 892,
      damageComposition: {
        primaryLabel: 'Mágico',
        primaryPct: 89,
        secondaryLabel: 'Físico',
        secondaryPct: 8,
        utilityLabel: 'Verdadeiro',
        utilityPct: 3,
      },
      teamAName: 'Equipe Azul',
      teamBName: 'Equipe Vermelha',
      teamAKills: 19,
      teamBKills: 29,
      participants: [
        {
          playerName: 'Kaelen', tagOrId: '#BR1', isCurrentUser: true, character: 'Viktor', characterAssetKey: 'Viktor', role: 'Meio', team: 'teamA',
          kills: 6, deaths: 5, assists: 7, farmOrDenies: '228 CS', resourceTotal: 11260, damageToHeroes: 24380, damageTaken: 17100, objectiveDamage: 7400, healingDone: 2200, visionScore: 28,
          items: [
            { name: 'Tocha de Chamas Negras', officialId: '2503' },
            { name: 'Tormento de Liandry', officialId: '6653' },
            { name: 'Sapatos do Feiticeiro', officialId: '3020' },
            { name: 'Bastão Desnecessariamente Grande', officialId: '1058' },
          ],
          trinket: { name: 'Sentinela Invisível', officialId: '3340' },
        },
        {
          playerName: 'RiftBlade', tagOrId: '#BR1', character: 'Aatrox', characterAssetKey: 'Aatrox', role: 'Topo', team: 'teamA',
          kills: 4, deaths: 6, assists: 4, farmOrDenies: '189 CS', resourceTotal: 9840, damageToHeroes: 18900, damageTaken: 29400, objectiveDamage: 6200, healingDone: 9100, visionScore: 16,
          items: [
            { name: 'Céu Dividido', officialId: '6610' },
            { name: 'Eclipse', officialId: '6692' },
            { name: 'Botas Galvanizadas de Aço', officialId: '3047' },
          ],
          trinket: { name: 'Sentinela Invisível', officialId: '3340' },
        },
        {
          playerName: 'PiltEnforce', tagOrId: '#BR1', character: 'Vi', characterAssetKey: 'Vi', role: 'Selva', team: 'teamA',
          kills: 3, deaths: 7, assists: 9, farmOrDenies: '154 CS', resourceTotal: 9120, damageToHeroes: 14100, damageTaken: 26300, objectiveDamage: 11900, healingDone: 4200, visionScore: 27,
          items: [
            { name: 'Céu Dividido', officialId: '6610' },
            { name: 'Cutelo Negro', officialId: '3071' },
            { name: 'Passos de Mercúrio', officialId: '3111' },
          ],
          trinket: { name: 'Lente do Oráculo', officialId: '3364' },
        },
        {
          playerName: 'RocketPow', tagOrId: '#BR1', character: 'Jinx', characterAssetKey: 'Jinx', role: 'Atirador', team: 'teamA',
          kills: 5, deaths: 6, assists: 5, farmOrDenies: '234 CS', resourceTotal: 11420, damageToHeroes: 21600, damageTaken: 14800, objectiveDamage: 8900, healingDone: 2800, visionScore: 19,
          items: [
            { name: 'Flechatroz de Yun Tal', officialId: '3032' },
            { name: 'Gume do Infinito', officialId: '3031' },
            { name: 'Grevas do Berserker', officialId: '3006' },
          ],
          trinket: { name: 'Sentinela Invisível', officialId: '3340' },
        },
        {
          playerName: 'HookLantern', tagOrId: '#BR1', character: 'Thresh', characterAssetKey: 'Thresh', role: 'Suporte', team: 'teamA',
          kills: 1, deaths: 5, assists: 11, farmOrDenies: '31 CS', resourceTotal: 7110, damageToHeroes: 6200, damageTaken: 19800, objectiveDamage: 1800, healingDone: 3400, visionScore: 58,
          items: [
            { name: 'Medalhão dos Solari de Ferro', officialId: '3190' },
            { name: 'Botas Ionianas da Lucidez', officialId: '3158' },
          ],
          trinket: { name: 'Lente do Oráculo', officialId: '3364' },
        },
        {
          playerName: 'ChainBreak', tagOrId: '#BR1', character: 'Sylas', characterAssetKey: 'Sylas', role: 'Meio', team: 'teamB',
          kills: 10, deaths: 3, assists: 8, farmOrDenies: '202 CS', resourceTotal: 13200, damageToHeroes: 27400, damageTaken: 24200, objectiveDamage: 9100, healingDone: 8400, visionScore: 22,
          items: [
            { name: 'Perdição de Lich', officialId: '3100' },
            { name: 'Chama Sombria', officialId: '4645' },
            { name: 'Ampulheta de Zhonya', officialId: '3157' },
            { name: 'Sapatos do Feiticeiro', officialId: '3020' },
          ],
          trinket: { name: 'Lente do Oráculo', officialId: '3364' },
        },
        {
          playerName: 'IronMatriarch', tagOrId: '#BR1', character: 'Ambessa', characterAssetKey: 'Ambessa', role: 'Topo', team: 'teamB',
          kills: 7, deaths: 4, assists: 6, farmOrDenies: '218 CS', resourceTotal: 12450, damageToHeroes: 23800, damageTaken: 27100, objectiveDamage: 16200, healingDone: 5200, visionScore: 20,
          items: [
            { name: 'Eclipse', officialId: '6692' },
            { name: 'Cutelo Negro', officialId: '3071' },
            { name: 'Dança da Morte', officialId: '6333' },
          ],
          trinket: { name: 'Sentinela Invisível', officialId: '3340' },
        },
        {
          playerName: 'MistKing', tagOrId: '#BR1', character: 'Viego', characterAssetKey: 'Viego', role: 'Selva', team: 'teamB',
          kills: 6, deaths: 4, assists: 11, farmOrDenies: '188 CS', resourceTotal: 11900, damageToHeroes: 19200, damageTaken: 23100, objectiveDamage: 22400, healingDone: 7600, visionScore: 30,
          items: [
            { name: 'Força da Trindade', officialId: '3078' },
            { name: 'A Coletora', officialId: '6676' },
            { name: 'Botas Galvanizadas de Aço', officialId: '3047' },
          ],
          trinket: { name: 'Lente do Oráculo', officialId: '3364' },
        },
        {
          playerName: 'VoidHunter', tagOrId: '#BR1', character: "Kai'Sa", characterAssetKey: 'Kaisa', role: 'Atirador', team: 'teamB',
          kills: 5, deaths: 4, assists: 9, farmOrDenies: '240 CS', resourceTotal: 12180, damageToHeroes: 22900, damageTaken: 13900, objectiveDamage: 14100, healingDone: 2900, visionScore: 21,
          items: [
            { name: 'Faca de Statikk', officialId: '3087' },
            { name: 'Lâmina da Fúria de Guinsoo', officialId: '3124' },
            { name: 'Grevas do Berserker', officialId: '3006' },
          ],
          trinket: { name: 'Sentinela Invisível', officialId: '3340' },
        },
        {
          playerName: 'WhimsyBot', tagOrId: '#BR1', character: 'Lulu', characterAssetKey: 'Lulu', role: 'Suporte', team: 'teamB',
          kills: 1, deaths: 4, assists: 18, farmOrDenies: '26 CS', resourceTotal: 8140, damageToHeroes: 7100, damageTaken: 14600, objectiveDamage: 2400, healingDone: 12400, visionScore: 66,
          items: [
            { name: 'Turíbulo Ardente', officialId: '3504' },
            { name: 'Hino Bélico de Shurelya', officialId: '2065' },
            { name: 'Botas Ionianas da Lucidez', officialId: '3158' },
          ],
          trinket: { name: 'Lente do Oráculo', officialId: '3364' },
        },
      ],
      timeline: [
        { minute: 0, teamADiff: 0, playerResource: 500, teamAvgResource: 500, enemyAvgResource: 500, playerDamageCum: 0, teamAvgDamageCum: 0, enemyAvgDamageCum: 0, playerDamageTakenCum: 0, teamAvgDamageTakenCum: 0, enemyAvgDamageTakenCum: 0, playerHealingCum: 0, teamAvgHealingCum: 0, enemyAvgHealingCum: 0 },
        { minute: 5, teamADiff: 310, playerResource: 1850, teamAvgResource: 1690, enemyAvgResource: 1628, playerDamageCum: 2400, teamAvgDamageCum: 1980, enemyAvgDamageCum: 1920, playerDamageTakenCum: 1700, teamAvgDamageTakenCum: 2150, enemyAvgDamageTakenCum: 2210, playerHealingCum: 280, teamAvgHealingCum: 520, enemyAvgHealingCum: 640 },
        { minute: 10, teamADiff: -680, playerResource: 3920, teamAvgResource: 3480, enemyAvgResource: 3616, playerDamageCum: 6800, teamAvgDamageCum: 5200, enemyAvgDamageCum: 5800, playerDamageTakenCum: 4600, teamAvgDamageTakenCum: 5600, enemyAvgDamageTakenCum: 5300, playerHealingCum: 650, teamAvgHealingCum: 1320, enemyAvgHealingCum: 1880 },
        { minute: 15, teamADiff: -1950, playerResource: 6180, teamAvgResource: 5420, enemyAvgResource: 5810, playerDamageCum: 11900, teamAvgDamageCum: 8900, enemyAvgDamageCum: 10400, playerDamageTakenCum: 8200, teamAvgDamageTakenCum: 10200, enemyAvgDamageTakenCum: 9400, playerHealingCum: 1120, teamAvgHealingCum: 2290, enemyAvgHealingCum: 3450 },
        { minute: 20, teamADiff: -3620, playerResource: 8540, teamAvgResource: 7460, enemyAvgResource: 8184, playerDamageCum: 17800, teamAvgDamageCum: 12900, enemyAvgDamageCum: 15200, playerDamageTakenCum: 12400, teamAvgDamageTakenCum: 15600, enemyAvgDamageTakenCum: 14600, playerHealingCum: 1650, teamAvgHealingCum: 3310, enemyAvgHealingCum: 5210 },
        { minute: 27, teamADiff: -6140, playerResource: 11260, teamAvgResource: 9750, enemyAvgResource: 11574, playerDamageCum: 24380, teamAvgDamageCum: 17036, enemyAvgDamageCum: 20080, playerDamageTakenCum: 17100, teamAvgDamageTakenCum: 21480, enemyAvgDamageTakenCum: 20580, playerHealingCum: 2200, teamAvgHealingCum: 4340, enemyAvgHealingCum: 7300 },
      ],
    },
  ],
  tacticalMap: {
    mapName: "Summoner's Rift",
    mapSubtitle: 'Mapa oficial via Riot Data Dragon com objetivos, temporizadores ao vivo, visão e rotas competitivas',
    styleVariant: 'summoners-rift',
    officialMapUrl: `https://ddragon.leagueoflegends.com/cdn/${DEFAULT_DDRAGON_VERSION}/img/map/map11.png`,
    maxMinutes: 35,
    layerLabels: {
      objectives: 'Objetivos & Timers',
      heatmap: 'Hotspots de Abate',
      vision: 'Controle de Visão',
      routes: 'Rotas de Selva',
    },
    timerPresets: [
      { id: 'lol-dragon', label: 'Dragão Elemental', durationSeconds: 300, note: 'Spawn 5:00 · Respawn 5:00' },
      { id: 'lol-grubs', label: 'Larvas do Vazio', durationSeconds: 480, note: 'Spawn 8:00 (Season 2026)' },
      { id: 'lol-baron', label: "Barão Na'Shor", durationSeconds: 360, note: 'Spawn 20:00 · Respawn 6:00' },
    ],
    nodes: [
      { id: 'baron', label: 'Covil do Barão / Larvas', layer: 'objectives', x: 34, y: 28, minMinute: 8, maxMinute: 35, priority: 'Alta', timing: 'Larvas 8:00 · Arauto 15:00 · Barão 20:00', description: 'Controle obrigatório de visão 60s antes do spawn. Na Temporada 2026, Atakhan foi removido e o Barão retornou aos 20:00.', metricBadge: '71% WR c/ Barão' },
      { id: 'dragon', label: 'Covil do Dragão', layer: 'objectives', x: 66, y: 72, minMinute: 5, maxMinute: 35, priority: 'Alta', timing: 'Spawn 5:00 · Respawn 5:00', description: 'Alma do Dragão encerra 78% das partidas em Esmeralda+. Puxe wave do Bot antes de rotacionar.', metricBadge: '78% WR c/ Alma' },
      { id: 'mid-skirmish', label: 'Corredor Central (Mid)', layer: 'heatmap', x: 50, y: 50, minMinute: 3, maxMinute: 35, priority: 'Alta', timing: 'Pico entre 10:00 e 22:00', description: 'Zona de maior densidade de abates (38% das eliminações). Controle da rota central libera ambos os rios.', metricBadge: '38% dos Abates' },
      { id: 'bot-dive', label: 'Tri-Bush Inferior', layer: 'heatmap', x: 78, y: 80, minMinute: 4, maxMinute: 18, priority: 'Média', timing: 'Ganks nível 3–6', description: 'Ponto crítico de contra-gank e mergulho de torre. Sentinela de Controle essencial para o suporte.', metricBadge: '2.4 Abates/Jogo' },
      { id: 'ward-raptor', label: 'Visão Profunda · Acuâminas', layer: 'vision', x: 56, y: 42, minMinute: 1, maxMinute: 28, priority: 'Tática', timing: '0:55–14:00 (Rastreio JG)', description: 'Revela a direção de rotação do caçador inimigo desde o primeiro clear (0:55) com 25s de antecedência para Mid e Bot.', metricBadge: '+14% Sobrevivência' },
      { id: 'ward-pixel', label: 'Arbusto Pixel · Rio Superior', layer: 'vision', x: 42, y: 38, minMinute: 2, maxMinute: 35, priority: 'Tática', timing: 'Ativo o jogo todo', description: 'Conecta visão de rotações do Mid para Larvas/Barão e protege a entrada da selva azul.', metricBadge: '89% Uptime Pro' },
      { id: 'jg-clear-blue', label: 'Full Clear Azul → Aronguejo', layer: 'routes', x: 26, y: 58, minMinute: 1, maxMinute: 12, priority: 'Média', timing: '0:55 → 2:55 (Patch 26.x)', description: 'Rota padrão de nível 4 começando às 0:55 (Grompe/Krugues 1:07) para contestar o Aronguejo às 2:55.', metricBadge: '2:50 Tempo Alvo' },
    ],
    routes: [
      { id: 'r-jg-top', label: 'Clear Selva Azul → Top/Rio', layer: 'routes', color: '#C89B3C', points: '24,78 24,62 28,44 38,34 45,38', minMinute: 1 },
      { id: 'r-roam-mid', label: 'Roam Mid → Dragão', layer: 'routes', color: '#0AC8B9', points: '50,50 58,58 64,68 72,76', minMinute: 6 },
    ],
  },
  patchNotes: [
    {
      version: 'Patch 26.24',
      dateLabel: 'Dez 2026',
      headline: 'Ajustes de ritmo de selva, itens de penetração mágica e equilíbrio de rotas solo.',
      changes: [
        { target: 'Ahri', category: 'Buff', summary: 'Dano base do W aumentado nos níveis finais para premiar trocas curtas.', delta: 'W: 45–145 → 50–160' },
        { target: 'Ambessa', category: 'Nerf', summary: 'Escudo do W reduzido no início de jogo para abrir janela de punição na rota.', delta: 'Escudo W: 85–245 → 70–230' },
        { target: 'Malevolência', category: 'Item', summary: 'Custo reduzido em 100 de ouro mantendo a zona de redução de resistência mágica.', delta: '2800g → 2700g' },
        { target: 'Lee Sin', category: 'Ajuste', summary: 'Regeneração de energia na passiva mais consistente em lutas estendidas.', delta: 'Passiva: 20/10 → 20/15' },
      ],
    },
  ],
  news: [
    { id: 'lol-n1', title: 'Patch 26.24 (Riot Data Dragon 16.24.1) atualizado com novos ícones e balanceamentos', category: 'Riot Oficial', dateLabel: 'Recente', summary: 'Versão pública sincronizada diretamente do CDN oficial Data Dragon sem necessidade de chave.', readTime: '2 min' },
    { id: 'lol-n2', title: 'Larvas do Vazio elevam prioridade de controle da rota central', category: 'Meta Competitivo', dateLabel: '4 dias atrás', summary: 'Equipes que convertem prioridade de Mid nos 6 minutos iniciais lideram em ouro aos 15 min.', readTime: '3 min' },
  ],
};

const DEADLOCK_ADAPTER: GameAdapter = {
  id: 'deadlock',
  name: 'Deadlock',
  shortName: 'Deadlock',
  developer: 'Valve',
  genre: 'Hero Shooter MOBA 6v6',
  platformHint: 'Steam ID',
  accountPlaceholder: 'SteamID64 ou Vanity (ex: steam:kaelen_ny)',
  // 100% Official Valve Steam CDN Artwork for Deadlock (AppID 1422450)
  heroBannerPath: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1422450/fa25560cf85debe669f5d4acd76cf81b0943019b/ss_fa25560cf85debe669f5d4acd76cf81b0943019b.1920x1080.jpg',
  cardBannerPath: 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1422450/header.jpg',
  logoUrl: 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1422450/logo_2x.png',
  teamSize: 6,
  itemSlotCount: 10,
  resourceUnit: 'Almas',
  resourceShort: 'Almas/min',
  secondaryMetricLabel: 'Cura',
  banColumnLabel: 'Prioridade %',
  liveApiRoute: '/api/games/deadlock/live',
  patch: 'Ao vivo',
  roles: ['Todas', 'Atirador', 'Lutador', 'Místico', 'Assassino', 'Curandeiro'],
  // Official Valve Deadlock Cursed Apple Occult Noir Full-Interface Palette
  theme: {
    accent: '#E2A23B',
    accentHover: '#C68524',
    secondary: '#38B2AC',
    paletteName: 'Mão Âmbar & Olho Safira (Noir NY)',
    rationale: 'Paleta oficial de Deadlock (Valve): carvão ocultista quente, latão âmbar e verde-jade espectral das almas.',
    dark: {
      canvas: '#120F0D',
      surface: '#1C1714',
      surfaceAlt: '#16120F',
      border: '#352B23',
    },
    light: {
      canvas: '#EFE0C8',
      surface: '#F8EFE0',
      surfaceAlt: '#E5CFAF',
      border: '#C8AE86',
    },
  },
  apiProviders: [
    {
      id: 'deadlock_api',
      name: 'Deadlock API Oficial (Global)',
      shortName: 'Deadlock API',
      endpointLabel: 'api.deadlock-api.com/v1',
      isOfficial: true,
      openAccess: true,
      coverageScore: 98,
      freshnessScore: 99,
      latencyMs: 68,
      perspectiveSummary: 'Telemetria global ao vivo da Deadlock API: todos os heróis, itens, partidas 6v6, counters, sinergias e mapa Midtown.',
      metricLens: 'official-raw',
      winrateOffset: 0,
      pickrateMultiplier: 1.0,
      kdaMultiplier: 1.0,
    },
    {
      id: 'steam_valve',
      name: 'Deadlock Competitivo (Badge 60+ · Valve)',
      shortName: 'Steam Valve',
      endpointLabel: 'api.deadlock-api.com (min_average_badge=60) + Steam',
      isOfficial: true,
      openAccess: true,
      coverageScore: 91,
      freshnessScore: 96,
      latencyMs: 74,
      perspectiveSummary: 'Recorte real de partidas intermediárias/competitivas (Badge 60+) combinado ao feed oficial Valve Steam.',
      metricLens: 'community-weighted',
      winrateOffset: 0,
      pickrateMultiplier: 1.0,
      kdaMultiplier: 1.0,
    },
    {
      id: 'eternus_meta',
      name: 'Eternus / Phantom Meta (Badge 90+)',
      shortName: 'Eternus Meta',
      endpointLabel: 'api.deadlock-api.com (min_average_badge=90)',
      isOfficial: false,
      openAccess: true,
      coverageScore: 86,
      freshnessScore: 92,
      latencyMs: 112,
      perspectiveSummary: 'Estatísticas reais ao vivo filtradas diretamente na Deadlock API para lobbies Phantom e Eternus (Badge 90+).',
      metricLens: 'high-elo-meta',
      winrateOffset: 0,
      pickrateMultiplier: 1.0,
      kdaMultiplier: 1.0,
    },
  ],
  tierList: [
    { id: '13', numericId: 13, assetKey: 'haze', name: 'Haze', subtitle: 'Assassina · Emboscada', role: 'Assassino', functions: ['Assassino', 'Furtividade'], portraitUrl: 'https://assets-bucket.deadlock-api.com/assets-api-res/images/heroes/haze_card.webp', tier: 'S+', tierScore: 84.6, winRate: 53.4, pickRate: 24.8, banOrPriorityRate: 31.2, kda: 3.45, avgDamage: 38400, avgResourcePerMin: 1245, matchesSampled: 94200, trend: 1.6, counters: ['Abrams', 'Dynamo'], synergies: ['Dynamo', 'Kelvin', 'Lash'], avatarHue: 36, initials: 'HZ' },
    { id: '2', numericId: 2, assetKey: 'gigawatt', name: 'Seven', subtitle: 'Condutor Voltaico · Espírito', role: 'Místico', functions: ['Místico', 'Área'], portraitUrl: 'https://assets-bucket.deadlock-api.com/assets-api-res/images/heroes/gigawatt_card.webp', tier: 'S+', tierScore: 83.2, winRate: 54.1, pickRate: 22.1, banOrPriorityRate: 26.8, kda: 3.62, avgDamage: 42100, avgResourcePerMin: 1310, matchesSampled: 88900, trend: 1.2, counters: ['Paradox', 'Lash'], synergies: ['Dynamo', 'Abrams', 'Kelvin'], avatarHue: 186, initials: 'SV' },
    { id: '6', numericId: 6, assetKey: 'atlas', name: 'Abrams', subtitle: 'Detetive Demoníaco · Corpo a Corpo', role: 'Lutador', functions: ['Lutador', 'Iniciação'], portraitUrl: 'https://assets-bucket.deadlock-api.com/assets-api-res/images/heroes/bull_card.webp', tier: 'S', tierScore: 76.0, winRate: 52.6, pickRate: 17.4, banOrPriorityRate: 19.5, kda: 3.18, avgDamage: 31200, avgResourcePerMin: 1090, matchesSampled: 76300, trend: 0.9, counters: ['Infernus', 'Vindicta'], synergies: ['Seven', 'Dynamo', 'Paradox'], avatarHue: 215, initials: 'AB' },
    { id: '31', numericId: 31, assetKey: 'lash', name: 'Lash', subtitle: 'Aéreo & Engajamento', role: 'Assassino', functions: ['Assassino', 'Mobilidade'], portraitUrl: 'https://assets-bucket.deadlock-api.com/assets-api-res/images/heroes/lash_card.webp', tier: 'S', tierScore: 74.8, winRate: 52.3, pickRate: 15.9, banOrPriorityRate: 22.4, kda: 3.54, avgDamage: 35600, avgResourcePerMin: 1120, matchesSampled: 68100, trend: 2.0, counters: ['Dynamo', 'Kelvin'], synergies: ['Haze', 'Pocket', 'Infernus'], avatarHue: 24, initials: 'LA' },
    { id: '1', numericId: 1, assetKey: 'inferno', name: 'Infernus', subtitle: 'Piromante Acelerado', role: 'Atirador', functions: ['Atirador', 'Dano Contínuo'], portraitUrl: 'https://assets-bucket.deadlock-api.com/assets-api-res/images/heroes/inferno_card.webp', tier: 'S', tierScore: 73.1, winRate: 51.8, pickRate: 19.2, banOrPriorityRate: 17.1, kda: 3.29, avgDamage: 39800, avgResourcePerMin: 1215, matchesSampled: 82400, trend: 0.4, counters: ['Paradox', 'Shiv'], synergies: ['Lash', 'Kelvin', 'Abrams'], avatarHue: 10, initials: 'IN' },
    { id: '11', numericId: 11, assetKey: 'dynamo', name: 'Dynamo', subtitle: 'Singularidade & Cura', role: 'Curandeiro', functions: ['Curandeiro', 'Controle'], portraitUrl: 'https://assets-bucket.deadlock-api.com/assets-api-res/images/heroes/sumo_card.webp', tier: 'S', tierScore: 72.4, winRate: 53.0, pickRate: 14.3, banOrPriorityRate: 21.0, kda: 4.12, avgDamage: 22400, avgResourcePerMin: 980, matchesSampled: 61500, trend: 1.3, counters: ['Seven'], synergies: ['Haze', 'Seven', 'Lash'], avatarHue: 172, initials: 'DY' },
    { id: '10', numericId: 10, assetKey: 'chrono', name: 'Paradox', subtitle: 'Controle Temporal', role: 'Místico', functions: ['Místico', 'Pickoff'], portraitUrl: 'https://assets-bucket.deadlock-api.com/assets-api-res/images/heroes/chrono_card.webp', tier: 'A', tierScore: 63.5, winRate: 51.1, pickRate: 11.6, banOrPriorityRate: 18.4, kda: 3.38, avgDamage: 29800, avgResourcePerMin: 1075, matchesSampled: 51200, trend: 0.7, counters: ['Abrams'], synergies: ['Abrams', 'Vindicta', 'Haze'], avatarHue: 274, initials: 'PX' },
    { id: '50', numericId: 50, assetKey: 'synth', name: 'Pocket', subtitle: 'Burst de Maleta', role: 'Místico', functions: ['Místico', 'Mobilidade'], portraitUrl: 'https://assets-bucket.deadlock-api.com/assets-api-res/images/heroes/synth_card.webp', tier: 'A', tierScore: 61.9, winRate: 50.9, pickRate: 12.8, banOrPriorityRate: 16.2, kda: 3.22, avgDamage: 34900, avgResourcePerMin: 1140, matchesSampled: 55400, trend: -0.5, counters: ['Haze', 'Wraith'], synergies: ['Lash', 'Dynamo'], avatarHue: 155, initials: 'PK' },
    { id: '7', numericId: 7, assetKey: 'wraith', name: 'Wraith', subtitle: 'Cartas Telecinéticas', role: 'Atirador', functions: ['Atirador', 'Duelo'], portraitUrl: 'https://assets-bucket.deadlock-api.com/assets-api-res/images/heroes/wraith_card.webp', tier: 'A', tierScore: 61.2, winRate: 51.4, pickRate: 16.5, banOrPriorityRate: 15.8, kda: 3.19, avgDamage: 36700, avgResourcePerMin: 1260, matchesSampled: 71900, trend: 0.5, counters: ['Abrams', 'Kelvin'], synergies: ['Paradox', 'Kelvin'], avatarHue: 288, initials: 'WR' },
    { id: '12', numericId: 12, assetKey: 'kelvin', name: 'Kelvin', subtitle: 'Domo Glacial & Mobilidade', role: 'Curandeiro', functions: ['Curandeiro', 'Utilidade'], portraitUrl: 'https://assets-bucket.deadlock-api.com/assets-api-res/images/heroes/kelvin_card.webp', tier: 'A', tierScore: 60.4, winRate: 51.9, pickRate: 10.7, banOrPriorityRate: 12.9, kda: 3.88, avgDamage: 24100, avgResourcePerMin: 1010, matchesSampled: 48600, trend: 0.8, counters: ['Lash'], synergies: ['Haze', 'Seven', 'Wraith'], avatarHue: 196, initials: 'KV' },
    { id: '19', numericId: 19, assetKey: 'shiv', name: 'Shiv', subtitle: 'Sangramento & Fúria', role: 'Lutador', functions: ['Lutador', 'Execução'], portraitUrl: 'https://assets-bucket.deadlock-api.com/assets-api-res/images/heroes/shiv_card.webp', tier: 'B', tierScore: 52.8, winRate: 49.8, pickRate: 11.2, banOrPriorityRate: 11.4, kda: 2.94, avgDamage: 33100, avgResourcePerMin: 1105, matchesSampled: 49300, trend: -1.1, counters: ['Infernus', 'Vindicta'], synergies: ['Dynamo', 'Abrams'], avatarHue: 350, initials: 'SH' },
    { id: '3', numericId: 3, assetKey: 'hornet', name: 'Vindicta', subtitle: 'Atiradora Aérea', role: 'Atirador', functions: ['Atirador', 'Longo Alcance'], portraitUrl: 'https://assets-bucket.deadlock-api.com/assets-api-res/images/heroes/hornet_card.webp', tier: 'B', tierScore: 51.5, winRate: 49.4, pickRate: 13.8, banOrPriorityRate: 10.6, kda: 3.41, avgDamage: 34200, avgResourcePerMin: 1165, matchesSampled: 59700, trend: -0.6, counters: ['Lash', 'Paradox'], synergies: ['Paradox', 'Abrams'], avatarHue: 230, initials: 'VN' },
  ],
  builds: [
    {
      characterId: 'haze',
      characterAssetKey: 'haze',
      characterName: 'Haze',
      role: 'Carry',
      patch: 'Build 5420',
      variants: [
        {
          id: 'haze-bullet-dance',
          label: 'Maior Winrate · Fixation DPS + Ricochet',
          winRate: 55.2,
          pickRate: 61.8,
          matches: 58200,
          totalCost: 26750,
          dpsIndex: 97,
          burstIndex: 84,
          survivabilityIndex: 66,
          items: [
            { id: 'basic-mag', officialId: 'basic_magazine', name: 'Carregador Básico', cost: 500, category: 'Arma', stage: 'Início', statHighlight: '+24% Munição · +15% Dano Arma' },
            { id: 'sprint-boots', officialId: 'sprint_boots', name: 'Botas de Corrida', cost: 500, category: 'Vitalidade', stage: 'Início', statHighlight: '+2m/s Sprint · Regen Vida' },
            { id: 'ammo-scav', officialId: 'ammo_scavenger', name: 'Coletor de Munição', cost: 500, category: 'Espírito', stage: 'Início', statHighlight: 'Espírito por Almas Coletadas' },
            { id: 'active-reload', officialId: 'active_reload', name: 'Recarga Ativa', cost: 1250, category: 'Arma', stage: 'Meio', statHighlight: '+20% Cadência + Roubo de Vida' },
            { id: 'tesla-bullets', officialId: 'tesla_bullets', name: 'Balas Tesla', cost: 3000, category: 'Arma', stage: 'Meio', statHighlight: 'Raio em Cadeia p/ Farm & Luta' },
            { id: 'bullet-lifesteal', officialId: 'bullet_lifesteal', name: 'Roubo de Vida de Projétil', cost: 1250, category: 'Vitalidade', stage: 'Meio', statHighlight: '+28% Lifesteal em Tiros' },
            { id: 'ricochet', officialId: 'ricochet', name: 'Ricochete', cost: 6200, category: 'Arma', stage: 'Fim', statHighlight: 'Projéteis ricocheteiam em 2 alvos' },
            { id: 'unstoppable', officialId: 'unstoppable', name: 'Imparável', cost: 6200, category: 'Vitalidade', stage: 'Fim', statHighlight: 'Imune a CC durante Bullet Dance' },
            { id: 'lucky-shot', officialId: 'lucky_shot', name: 'Tiro de Sorte', cost: 6200, category: 'Flex', stage: 'Situacional', statHighlight: '35% Chance de +90% Dano + Slow' },
          ],
          runesOrFlex: {
            primaryTree: 'Foco em Arma (8 Slots + 2 Flex)',
            keystone: 'Fixation (Passiva 3) — Max Primeiro',
            secondaryTree: 'Vitalidade Defensiva (Imparável + Lifesteal)',
            notes: ['Desbloquear 1º Flex no 2º Guardião', 'Desbloquear 2º Flex nos 2 Walkers', 'Priorizar Balas Tesla aos 10 min para acelerar Almas/min'],
          },
          spellsOrActives: ['Imparável (Ativo)', 'Vampiric Burst (Situacional)'],
          abilityLabels: { '1': 'Adaga do Sono', '2': 'Bomba de Fumaça', '3': 'Fixação', '4': 'Dança de Balas' },
          skillOrder: [
            { level: 1, key: '3' }, { level: 2, key: '1' }, { level: 3, key: '2' }, { level: 4, key: '4' },
            { level: 5, key: '3' }, { level: 6, key: '3' }, { level: 7, key: '2' }, { level: 8, key: '4' },
            { level: 9, key: '1' }, { level: 10, key: '4' }, { level: 11, key: '2' }, { level: 12, key: '1' },
          ],
        },
        {
          id: 'haze-assassin',
          label: 'Pickoff Furtivo · Silenciador',
          winRate: 52.7,
          pickRate: 23.4,
          matches: 21800,
          totalCost: 24900,
          dpsIndex: 88,
          burstIndex: 96,
          survivabilityIndex: 70,
          items: [
            { id: 'headshot-booster', officialId: 'headshot_booster', name: 'Impulsionador de Headshot', cost: 500, category: 'Arma', stage: 'Início', statHighlight: '+40 Dano Crítico na Cabeça' },
            { id: 'extra-stamina', officialId: 'extra_stamina', name: 'Vigor Extra', cost: 500, category: 'Vitalidade', stage: 'Início', statHighlight: '+1 Barra de Stamina' },
            { id: 'quicksilver', officialId: 'quicksilver_reload', name: 'Recarga de Mercúrio', cost: 1250, category: 'Espírito', stage: 'Meio', statHighlight: 'Recarrega ao usar Adaga do Sono' },
            { id: 'silencer', officialId: 'silencer', name: 'Silenciador', cost: 6200, category: 'Arma', stage: 'Fim', statHighlight: 'Silencia habilidades por 2s' },
            { id: 'shadow-weave', officialId: 'shadow_weave', name: 'Trama Sombria', cost: 6200, category: 'Flex', stage: 'Fim', statHighlight: 'Emboscada +30% Cadência' },
            { id: 'metal-skin', officialId: 'metal_skin', name: 'Pele Metálica', cost: 3000, category: 'Vitalidade', stage: 'Situacional', statHighlight: 'Imune a dano de projéteis' },
          ],
          runesOrFlex: {
            primaryTree: 'Emboscada & Mobilidade (Arma + Espírito)',
            keystone: 'Adaga do Sono + Silenciador',
            secondaryTree: 'Sobrevivência em Duelo 1v1',
            notes: ['Ideal contra Seven, Pocket e Dynamo', 'Rotacionar pelas Zip-lines externas após 12 min'],
          },
          spellsOrActives: ['Trama Sombria', 'Pele Metálica'],
          abilityLabels: { '1': 'Adaga do Sono', '2': 'Bomba de Fumaça', '3': 'Fixação', '4': 'Dança de Balas' },
          skillOrder: [
            { level: 1, key: '1' }, { level: 2, key: '3' }, { level: 3, key: '2' }, { level: 4, key: '4' },
            { level: 5, key: '1' }, { level: 6, key: '3' }, { level: 7, key: '3' }, { level: 8, key: '2' },
            { level: 9, key: '4' }, { level: 10, key: '1' }, { level: 11, key: '2' }, { level: 12, key: '4' },
          ],
        },
      ],
    },
    {
      characterId: 'seven',
      characterAssetKey: 'seven',
      characterName: 'Seven',
      role: 'Carry',
      patch: 'Build 5420',
      variants: [
        {
          id: 'seven-spirit',
          label: 'Maior Winrate · Nuvem de Tempestade Espírito',
          winRate: 55.6,
          pickRate: 64.0,
          matches: 56890,
          totalCost: 27400,
          dpsIndex: 94,
          burstIndex: 92,
          survivabilityIndex: 74,
          items: [
            { id: 'extra-spirit', officialId: 'extra_spirit', name: 'Espírito Extra', cost: 500, category: 'Espírito', stage: 'Início', statHighlight: '+10 Poder de Espírito' },
            { id: 'infuser', officialId: 'infuser', name: 'Infusor', cost: 500, category: 'Espírito', stage: 'Início', statHighlight: '+16 Espírito + Lifesteal Ativo' },
            { id: 'enduring-speed', officialId: 'enduring_speed', name: 'Velocidade Duradoura', cost: 1250, category: 'Vitalidade', stage: 'Meio', statHighlight: 'Escala de Vel. Movimento' },
            { id: 'improved-reach', officialId: 'improved_reach', name: 'Alcance Aprimorado', cost: 3000, category: 'Espírito', stage: 'Meio', statHighlight: '+35% Raio da Tempestade' },
            { id: 'boundless-spirit', officialId: 'boundless_spirit', name: 'Espírito Ilimitado', cost: 6200, category: 'Espírito', stage: 'Fim', statHighlight: '+60 Espírito · +300 Vida' },
            { id: 'escalating-exposure', officialId: 'escalating_exposure', name: 'Exposição Crescente', cost: 6200, category: 'Flex', stage: 'Fim', statHighlight: 'Amplifica Dano Espiritual Contínuo' },
          ],
          runesOrFlex: {
            primaryTree: 'Escala de Espírito & Área',
            keystone: 'Power Surge (3) + Storm Cloud (4)',
            secondaryTree: 'Sustentação Espiritual (Leech)',
            notes: ['Limpar acampamentos T2/T3 com Esfera Relâmpago', 'Usar Tempestade em altura elevada sobre Walkers'],
          },
          spellsOrActives: ['Infusor', 'Imparável (Late)'],
          abilityLabels: { '1': 'Esfera Relâmpago', '2': 'Carga Estática', '3': 'Surto de Poder', '4': 'Nuvem de Tempestade' },
          skillOrder: [
            { level: 1, key: '1' }, { level: 2, key: '3' }, { level: 3, key: '2' }, { level: 4, key: '4' },
            { level: 5, key: '3' }, { level: 6, key: '1' }, { level: 7, key: '3' }, { level: 8, key: '4' },
            { level: 9, key: '2' }, { level: 10, key: '4' }, { level: 11, key: '1' }, { level: 12, key: '2' },
          ],
        },
      ],
    },
  ],
  matches: [
    {
      id: 'dl-m-201',
      gameId: 'deadlock',
      queueName: 'Partida Ranqueada 6v6',
      result: 'win',
      durationSeconds: 2142,
      playedAtLabel: 'Há 45 min',
      timestampMs: 1796940500000,
      patch: 'Build 5420',
      playerCharacter: 'Haze',
      playerAssetKey: 'haze',
      playerPortraitUrl: 'https://assets-bucket.deadlock-api.com/assets-api-res/images/heroes/haze_card.webp',
      playerRole: 'Assassino',
      kills: 14,
      deaths: 4,
      assists: 11,
      resourcePerMin: 1320,
      damagePerMin: 1218,
      damageComposition: {
        primaryLabel: 'Arma (Projétil)',
        primaryPct: 72,
        secondaryLabel: 'Espírito',
        secondaryPct: 18,
        utilityLabel: 'Objetivos',
        utilityPct: 10,
      },
      teamAName: 'Mão Âmbar',
      teamBName: 'Olho Safira',
      teamAKills: 46,
      teamBKills: 34,
      participants: [
        {
          playerName: 'kaelen_ny', tagOrId: 'steam', isCurrentUser: true, character: 'Haze', characterAssetKey: 'haze', portraitUrl: 'https://assets-bucket.deadlock-api.com/assets-api-res/images/heroes/haze_card.webp', role: 'Assassino', team: 'teamA',
          kills: 14, deaths: 4, assists: 11, farmOrDenies: '142 LH / 29 DN', resourceTotal: 47120, damageToHeroes: 43480, damageTaken: 21200, objectiveDamage: 16800, healingDone: 9400, visionScore: 0,
          items: [
            { name: 'Ricochete', officialId: 'ricochet', category: 'Arma', cost: 6400 },
            { name: 'Balas Tesla', officialId: 'tesla_bullets', category: 'Arma', cost: 3200 },
            { name: 'Recarga Ativa', officialId: 'active_reload', category: 'Arma', cost: 1600 },
            { name: 'Tiro de Sorte', officialId: 'lucky_shot', category: 'Arma', cost: 6400 },
            { name: 'Imparável', officialId: 'unstoppable', category: 'Vitalidade', cost: 6400 },
            { name: 'Roubo de Vida Projétil', officialId: 'bullet_lifesteal', category: 'Vitalidade', cost: 1600 },
            { name: 'Vel. Duradoura', officialId: 'enduring_speed', category: 'Vitalidade', cost: 1600 },
            { name: 'Recarga de Mercúrio', officialId: 'quicksilver_reload', category: 'Espírito', cost: 1600 },
            { name: 'Silenciador', officialId: 'silencer', category: 'Arma', cost: 6400 },
            { name: 'Sanguessuga', officialId: 'leech', category: 'Vitalidade', cost: 6400 },
          ],
        },
        {
          playerName: 'VoltGrid', tagOrId: 'steam', character: 'Seven', characterAssetKey: 'seven', role: 'Carry', team: 'teamA',
          kills: 10, deaths: 6, assists: 14, farmOrDenies: '156 LH / 18 DN', resourceTotal: 45890, damageToHeroes: 41200, damageTaken: 24900, objectiveDamage: 19400, healingDone: 6100, visionScore: 0,
          items: [
            { name: 'Espírito Ilimitado', officialId: 'boundless_spirit', category: 'Espírito', cost: 6200 },
            { name: 'Exposição Crescente', officialId: 'escalating_exposure', category: 'Espírito', cost: 6200 },
            { name: 'Alcance Aprimorado', officialId: 'improved_reach', category: 'Espírito', cost: 3000 },
            { name: 'Vel. Duradoura', officialId: 'enduring_speed', category: 'Vitalidade', cost: 1250 },
          ],
        },
        {
          playerName: 'DetAbrams', tagOrId: 'steam', character: 'Abrams', characterAssetKey: 'abrams', role: 'Solo Lane', team: 'teamA',
          kills: 7, deaths: 6, assists: 16, farmOrDenies: '112 LH / 21 DN', resourceTotal: 39400, damageToHeroes: 29800, damageTaken: 46800, objectiveDamage: 12100, healingDone: 14200, visionScore: 0,
          items: [
            { name: 'Soco Pesado', officialId: 'melee_charge', category: 'Arma', cost: 1250 },
            { name: 'Armadura Reativa', officialId: 'improved_bullet_armor', category: 'Vitalidade', cost: 3000 },
            { name: 'Sifão de Vida', officialId: 'leech', category: 'Vitalidade', cost: 6200 },
            { name: 'Imparável', officialId: 'unstoppable', category: 'Vitalidade', cost: 6200 },
          ],
        },
        {
          playerName: 'SkyWhip', tagOrId: 'steam', character: 'Lash', characterAssetKey: 'lash', role: 'Roam', team: 'teamA',
          kills: 8, deaths: 7, assists: 13, farmOrDenies: '104 LH / 16 DN', resourceTotal: 38600, damageToHeroes: 35100, damageTaken: 27400, objectiveDamage: 8900, healingDone: 5200, visionScore: 0,
          items: [
            { name: 'Salto Majestoso', officialId: 'majestic_leap', category: 'Vitalidade', cost: 3000 },
            { name: 'Explosão Aprimorada', officialId: 'improved_burst', category: 'Espírito', cost: 3000 },
            { name: 'Alcance Aprimorado', officialId: 'improved_reach', category: 'Espírito', cost: 3000 },
          ],
        },
        {
          playerName: 'GravityProf', tagOrId: 'steam', character: 'Dynamo', characterAssetKey: 'dynamo', role: 'Suporte', team: 'teamA',
          kills: 3, deaths: 5, assists: 24, farmOrDenies: '82 LH / 14 DN', resourceTotal: 34200, damageToHeroes: 19400, damageTaken: 28100, objectiveDamage: 7200, healingDone: 26800, visionScore: 0,
          items: [
            { name: 'Refresher', officialId: 'refresher', category: 'Espírito', cost: 6200 },
            { name: 'Feixe de Resgate', officialId: 'rescue_beam', category: 'Vitalidade', cost: 3000 },
            { name: 'Alcance Aprimorado', officialId: 'improved_reach', category: 'Espírito', cost: 3000 },
          ],
        },
        {
          playerName: 'ChronoSwap', tagOrId: 'steam', character: 'Paradox', characterAssetKey: 'paradox', role: 'Duo Lane', team: 'teamA',
          kills: 4, deaths: 6, assists: 15, farmOrDenies: '96 LH / 19 DN', resourceTotal: 36100, damageToHeroes: 27900, damageTaken: 22400, objectiveDamage: 9400, healingDone: 4800, visionScore: 0,
          items: [
            { name: 'Carabina Aprimorada', officialId: 'pristine_emblem', category: 'Arma', cost: 3000 },
            { name: 'Bola de Distorção', officialId: 'warp_stone', category: 'Arma', cost: 3000 },
            { name: 'Armadura Espiritual', officialId: 'improved_spirit_armor', category: 'Vitalidade', cost: 3000 },
          ],
        },
        {
          playerName: 'PyroDash', tagOrId: 'steam', character: 'Infernus', characterAssetKey: 'infernus', role: 'Duo Lane', team: 'teamB',
          kills: 9, deaths: 7, assists: 8, farmOrDenies: '138 LH / 17 DN', resourceTotal: 42900, damageToHeroes: 39600, damageTaken: 29100, objectiveDamage: 11200, healingDone: 11400, visionScore: 0,
          items: [
            { name: 'Balas Tóxicas', officialId: 'toxic_bullets', category: 'Arma', cost: 3000 },
            { name: 'Ricochete', officialId: 'ricochet', category: 'Arma', cost: 6200 },
            { name: 'Sanguessuga', officialId: 'leech', category: 'Vitalidade', cost: 6200 },
          ],
        },
        {
          playerName: 'AceCards', tagOrId: 'steam', character: 'Wraith', characterAssetKey: 'wraith', role: 'Solo Lane', team: 'teamB',
          kills: 8, deaths: 8, assists: 7, farmOrDenies: '132 LH / 22 DN', resourceTotal: 41800, damageToHeroes: 36200, damageTaken: 23800, objectiveDamage: 14100, healingDone: 6400, visionScore: 0,
          items: [
            { name: 'Balas Tesla', officialId: 'tesla_bullets', category: 'Arma', cost: 3000 },
            { name: 'Espírito Ilimitado', officialId: 'boundless_spirit', category: 'Espírito', cost: 6200 },
            { name: 'Recarga de Mercúrio', officialId: 'quicksilver_reload', category: 'Espírito', cost: 1250 },
          ],
        },
        {
          playerName: 'BriefcaseGG', tagOrId: 'steam', character: 'Pocket', characterAssetKey: 'pocket', role: 'Roam', team: 'teamB',
          kills: 6, deaths: 8, assists: 10, farmOrDenies: '108 LH / 15 DN', resourceTotal: 37200, damageToHeroes: 34100, damageTaken: 26900, objectiveDamage: 7100, healingDone: 4200, visionScore: 0,
          items: [
            { name: 'Salto Majestoso', officialId: 'majestic_leap', category: 'Vitalidade', cost: 3000 },
            { name: 'Explosão Mística', officialId: 'mystic_burst', category: 'Espírito', cost: 500 },
            { name: 'Barreira Etérea', officialId: 'ethereal_shift', category: 'Espírito', cost: 3000 },
          ],
        },
        {
          playerName: 'FrostDome', tagOrId: 'steam', character: 'Kelvin', characterAssetKey: 'kelvin', role: 'Suporte', team: 'teamB',
          kills: 3, deaths: 7, assists: 16, farmOrDenies: '84 LH / 12 DN', resourceTotal: 33400, damageToHeroes: 21800, damageTaken: 31200, objectiveDamage: 6500, healingDone: 21400, visionScore: 0,
          items: [
            { name: 'Feixe de Resgate', officialId: 'rescue_beam', category: 'Vitalidade', cost: 3000 },
            { name: 'Nova Curativa', officialId: 'healing_nova', category: 'Vitalidade', cost: 1250 },
            { name: 'Alcance Aprimorado', officialId: 'improved_reach', category: 'Espírito', cost: 3000 },
          ],
        },
        {
          playerName: 'KnifeRage', tagOrId: 'steam', character: 'Shiv', characterAssetKey: 'shiv', role: 'Duo Lane', team: 'teamB',
          kills: 5, deaths: 8, assists: 9, farmOrDenies: '98 LH / 11 DN', resourceTotal: 35600, damageToHeroes: 29400, damageTaken: 38200, objectiveDamage: 8300, healingDone: 9100, visionScore: 0,
          items: [
            { name: 'Decaimento', officialId: 'decay', category: 'Espírito', cost: 1250 },
            { name: 'Sanguessuga', officialId: 'leech', category: 'Vitalidade', cost: 6200 },
            { name: 'Armadura Aprimorada', officialId: 'improved_bullet_armor', category: 'Vitalidade', cost: 3000 },
          ],
        },
        {
          playerName: 'SkySniper', tagOrId: 'steam', character: 'Vindicta', characterAssetKey: 'vindicta', role: 'Carry', team: 'teamB',
          kills: 3, deaths: 8, assists: 11, farmOrDenies: '116 LH / 20 DN', resourceTotal: 36900, damageToHeroes: 31100, damageTaken: 18400, objectiveDamage: 9600, healingDone: 3800, visionScore: 0,
          items: [
            { name: 'Tiro Perfurante', officialId: 'sharpshooter', category: 'Arma', cost: 3000 },
            { name: 'Dano à Distância', officialId: 'long_range', category: 'Arma', cost: 1250 },
            { name: 'Alcance Aprimorado', officialId: 'improved_reach', category: 'Espírito', cost: 3000 },
          ],
        },
      ],
      timeline: [
        { minute: 0, teamADiff: 0, playerResource: 0, teamAvgResource: 0, enemyAvgResource: 0, playerDamageCum: 0, teamAvgDamageCum: 0, enemyAvgDamageCum: 0, playerDamageTakenCum: 0, teamAvgDamageTakenCum: 0, enemyAvgDamageTakenCum: 0, playerHealingCum: 0, teamAvgHealingCum: 0, enemyAvgHealingCum: 0 },
        { minute: 6, teamADiff: -1100, playerResource: 5400, teamAvgResource: 5100, enemyAvgResource: 5280, playerDamageCum: 4800, teamAvgDamageCum: 4200, enemyAvgDamageCum: 4550, playerDamageTakenCum: 2600, teamAvgDamageTakenCum: 3400, enemyAvgDamageTakenCum: 3200, playerHealingCum: 950, teamAvgHealingCum: 1250, enemyAvgHealingCum: 1180 },
        { minute: 12, teamADiff: 1450, playerResource: 13200, teamAvgResource: 11800, enemyAvgResource: 11550, playerDamageCum: 11900, teamAvgDamageCum: 9800, enemyAvgDamageCum: 9500, playerDamageTakenCum: 5900, teamAvgDamageTakenCum: 8100, enemyAvgDamageTakenCum: 8400, playerHealingCum: 2400, teamAvgHealingCum: 3100, enemyAvgHealingCum: 2850 },
        { minute: 18, teamADiff: 4800, playerResource: 22400, teamAvgResource: 19600, enemyAvgResource: 18800, playerDamageCum: 20400, teamAvgDamageCum: 16200, enemyAvgDamageCum: 15100, playerDamageTakenCum: 9800, teamAvgDamageTakenCum: 13600, enemyAvgDamageTakenCum: 14200, playerHealingCum: 4200, teamAvgHealingCum: 5400, enemyAvgHealingCum: 4900 },
        { minute: 24, teamADiff: 9200, playerResource: 31900, teamAvgResource: 27800, enemyAvgResource: 26260, playerDamageCum: 29800, teamAvgDamageCum: 23400, enemyAvgDamageCum: 21800, playerDamageTakenCum: 14100, teamAvgDamageTakenCum: 19800, enemyAvgDamageTakenCum: 20400, playerHealingCum: 6300, teamAvgHealingCum: 7900, enemyAvgHealingCum: 6900 },
        { minute: 30, teamADiff: 14900, playerResource: 40600, teamAvgResource: 34900, enemyAvgResource: 32410, playerDamageCum: 37400, teamAvgDamageCum: 29100, enemyAvgDamageCum: 27400, playerDamageTakenCum: 18200, teamAvgDamageTakenCum: 24900, enemyAvgDamageTakenCum: 25100, playerHealingCum: 8100, teamAvgHealingCum: 9900, enemyAvgHealingCum: 8400 },
        { minute: 35, teamADiff: 18400, playerResource: 47120, teamAvgResource: 40218, enemyAvgResource: 37966, playerDamageCum: 43480, teamAvgDamageCum: 32813, enemyAvgDamageCum: 32033, playerDamageTakenCum: 21200, teamAvgDamageTakenCum: 28466, enemyAvgDamageTakenCum: 27933, playerHealingCum: 9400, teamAvgHealingCum: 11083, enemyAvgHealingCum: 9383 },
      ],
    },
  ],
  tacticalMap: {
    mapName: 'Midtown — The Cursed Apple (Nova York)',
    mapSubtitle: 'Mapa oficial via Deadlock API com rotas, túneis subterrâneos, posições reais de objetivos e temporizadores ao vivo',
    styleVariant: 'cursed-apple',
    officialMapUrl: 'https://assets-bucket.deadlock-api.com/assets-api-res/images/maps/minimap_midtown_mid.png',
    maxMinutes: 40,
    layerLabels: {
      objectives: 'Mid Boss & Walkers',
      heatmap: 'Zonas de Teamfight',
      vision: 'Urna & Lojas Secretas',
      routes: 'Zip-lines & Selva',
    },
    timerPresets: [
      { id: 'dl-urn', label: 'Urna de Almas', durationSeconds: 300, note: 'Ciclo 5:00' },
      { id: 'dl-midboss', label: 'Mid Boss (Rejuv)', durationSeconds: 420, note: 'Respawn 7:00' },
      { id: 'dl-t3', label: 'Acampamentos T3', durationSeconds: 360, note: 'Respawn 6:00' },
    ],
    nodes: [
      { id: 'mid-boss', label: 'Templo do Mid Boss (Rejuvenator)', layer: 'objectives', x: 50, y: 50, minMinute: 10, maxMinute: 40, priority: 'Alta', timing: 'Spawn 10:00 · Respawn 7:00', description: 'Garante Rejuvenator (respawn rápido + tropas fortalecidas). Sempre dispute o cristal no momento do golpe corpo a corpo.', metricBadge: '76% WR c/ Rejuv' },
      { id: 'walker-blue', label: 'Walker · Broadway / Azul (Olho Safira)', layer: 'objectives', x: 55.99, y: 33.85, minMinute: 8, maxMinute: 28, priority: 'Alta', timing: 'Alvo prioritário pós-10 min', description: 'Derrubar os dois primeiros Walkers libera o 2º Slot Flex para todo o time.', metricBadge: 'Libera Flex Slot' },
      { id: 'urn-spawn', label: 'Altar da Urna de Almas (Oeste · York)', layer: 'vision', x: 19.35, y: 50.04, minMinute: 10, maxMinute: 38, priority: 'Alta', timing: 'Spawn 10:00 · A cada 5 min', description: 'Entrega concede bônus global de Almas e +1 Ponto de Habilidade (AP) ao carregador.', metricBadge: '+3.5k Almas Time' },
      { id: 'secret-shop-east', label: 'Loja Secreta Subterrânea (Leste)', layer: 'vision', x: 68.23, y: 55.21, minMinute: 5, maxMinute: 40, priority: 'Tática', timing: 'Aberta permanentemente', description: 'Permite fechar itens de 3.200 e 6.400 Almas sem voltar à base, mantendo pressão nas rotas laterais.', metricBadge: 'Economia 22s/volta' },
      { id: 'fight-green', label: 'Arena Walker · Greenwich / Verde', layer: 'heatmap', x: 79.97, y: 27.79, minMinute: 12, maxMinute: 35, priority: 'Média', timing: 'Pico 14:00–26:00', description: 'Terreno elevado favorece ultimates em área (Lash, Dynamo, Seven). Evite lutar sem visão dos telhados.', metricBadge: '31% Teamfights' },
      { id: 't3-camp', label: 'Acampamento Forte T3 (Oeste Sul)', layer: 'routes', x: 24.4, y: 74.1, minMinute: 8, maxMinute: 35, priority: 'Média', timing: 'Spawn 8:00 · Respawn 6:00', description: 'Fonte principal de aceleração de Almas/min para Haze e Seven com Balas Tesla ou Esfera.', metricBadge: '+1.150 Almas/Clear' },
    ],
    routes: [
      { id: 'dl-zip-yellow', label: 'Zip-line York · Amarela (Esquerda)', layer: 'routes', color: '#F1CC30', points: '43.15,96 20.83,72.02 11.9,58.63 17.26,40.77 24.81,26.64 55.66,4', minMinute: 0 },
      { id: 'dl-zip-blue', label: 'Zip-line Broadway · Azul (Centro)', layer: 'routes', color: '#29B1CC', points: '44.05,96 44.01,66.15 50.0,58.33 50.0,50.0 50.0,41.67 55.99,33.85 55.95,4', minMinute: 0 },
      { id: 'dl-zip-green', label: 'Zip-line Greenwich · Verde (Direita)', layer: 'routes', color: '#59B247', points: '44.94,96 76.17,73.53 82.74,59.23 87.8,41.37 79.97,27.79 56.2,4', minMinute: 0 },
      { id: 'dl-urn-path', label: 'Rota Segura da Urna (Oeste → Leste)', layer: 'vision', color: '#2DD4BF', points: '19.35,50.04 31.7,57 50,60 68.3,57 79.32,50.45', minMinute: 10 },
    ],
  },
  patchNotes: [
    {
      version: 'Build 5420',
      dateLabel: 'Dez 2026',
      headline: 'Refino no ritmo da Urna de Almas, escalamento de Espírito no Mid Game e telemetria pública Valve.',
      changes: [
        { target: 'Haze', category: 'Ajuste', summary: 'Fixation escala mais suavemente no Early e ganha bônus adicional contra alvos isolados.', delta: 'Max Stacks: 40 → 44' },
        { target: 'Seven', category: 'Nerf', summary: 'Raio inicial da Nuvem de Tempestade reduzido em 1,5m antes de itens de Alcance.', delta: 'Raio Base: 25m → 23.5m' },
        { target: 'Ricochete', category: 'Item', summary: 'Transferência de efeitos de acerto ajustada para equilibrar builds de 6.200 Almas.', delta: 'Dano Ricochete: 60% → 56%' },
        { target: 'Lash', category: 'Buff', summary: 'Tempo de recarga do Ground Strike reduzido em 2s no upgrade de 2 AP.', delta: 'CD Upgrade 2: -2s' },
      ],
    },
  ],
  news: [
    { id: 'dl-n1', title: 'Notícias oficiais Valve sincronizadas via Steam API (AppID 1422450)', category: 'Steam Oficial', dateLabel: 'Ao vivo', summary: 'Atualizações oficiais da Valve carregadas diretamente sem exigir API key.', readTime: 'Oficial Valve' },
  ],
};

export const BUILTIN_GAMES: Record<string, GameAdapter> = {
  lol: LOL_ADAPTER,
  deadlock: DEADLOCK_ADAPTER,
};

const VITE_ENV = (import.meta as { env?: { VITE_STATIC_MODE?: string; VITE_API_BASE_URL?: string } })
  .env;
const API_BASE_URL = VITE_ENV?.VITE_API_BASE_URL;

// 'unknown': probe /api/* on first call (server-first for Render/Cloud Run/local dev)
// 'available': Node/Express backend confirmed
// 'unavailable': 100% static hosting (GitHub Pages / Cloudflare Pages / static preview) — skip /api/* directly
let backendState: 'unknown' | 'available' | 'unavailable' = shouldUseStaticClientFirst({
  staticMode: VITE_ENV?.VITE_STATIC_MODE,
  apiBaseUrl: API_BASE_URL,
})
  ? 'unavailable'
  : 'unknown';

let staticEnginePromise: Promise<typeof import('./gameApiEngine')> | null = null;
function loadStaticEngine() {
  if (!staticEnginePromise) {
    staticEnginePromise = import('./gameApiEngine');
  }
  return staticEnginePromise;
}

async function fetchBackendJson<T>(apiPath: string): Promise<T | null> {
  if (backendState === 'unavailable') {
    return null;
  }
  try {
    const res = await fetch(resolveApiEndpointUrl(apiPath, API_BASE_URL), {
      headers: { Accept: 'application/json' },
    });
    const isJson = isJsonContentType(res.headers.get('content-type'));
    if (isJson) {
      backendState = 'available';
      if (res.ok) {
        return (await res.json()) as T;
      }
      return null;
    }
    // Static hosts (e.g. GitHub Pages) return HTML 404/405 fallback pages for /api/* routes
    if (res.status === 404 || res.status === 405 || !isJson) {
      backendState = 'unavailable';
    }
  } catch {
    if (backendState === 'unknown') {
      backendState = 'unavailable';
    }
  }
  return null;
}

// Bounded client-side LRU+TTL caches & single-flight coalescing for instant navigation with zero duplicate fetches
const catalogClientCache = createBoundedTtlCache<LiveGameCatalog>(16);
const heroDetailClientCache = createBoundedTtlCache<LiveHeroDetail>(120);
const liveSyncClientCache = createBoundedTtlCache<LiveSyncResult>(16);
const leaderboardClientCache = createBoundedTtlCache<{
  region: string;
  entries: LeaderboardEntryInfo[];
}>(32);
const searchClientCache = createBoundedTtlCache<PlayerSearchHit[]>(80);
const deadlockMatchClientCache = createBoundedTtlCache<DeadlockMatchDetailResponse>(120);

const catalogInFlight = new Map<string, Promise<LiveGameCatalog | null>>();
const heroDetailInFlight = new Map<string, Promise<LiveHeroDetail | null>>();
const liveSyncInFlight = new Map<string, Promise<LiveSyncResult>>();
const leaderboardInFlight = new Map<
  string,
  Promise<{ region: string; entries: LeaderboardEntryInfo[] } | null>
>();
const deadlockMatchInFlight = new Map<string, Promise<DeadlockMatchDetailResponse | null>>();

export async function syncLiveGameMetadata(
  adapter: GameAdapter,
  providerId: string
): Promise<LiveSyncResult> {
  const effectiveProvider = normalizeProviderId(providerId, adapter.id);
  const cacheKey = `${adapter.id}:${effectiveProvider}`;
  const cached = liveSyncClientCache.get(cacheKey);
  if (cached) {
    return { ...cached, fromCache: true };
  }

  return coalesceInFlight(liveSyncInFlight, cacheKey, async () => {
    if (adapter.liveApiRoute) {
      const data = await fetchBackendJson<Record<string, unknown>>(
        `${adapter.liveApiRoute}?provider=${encodeURIComponent(effectiveProvider)}`
      );
      if (data) {
        const res: LiveSyncResult = {
          gameId: adapter.id,
          provider: effectiveProvider,
          sourceMode: data.sourceMode === 'live' ? 'live' : 'snapshot',
          patch: String(data.patch || adapter.patch),
          fullVersion: String(data.fullVersion || adapter.patch),
          entityCount: Number(data.entityCount ?? adapter.tierList.length),
          endpoint: String(data.endpoint || 'API Oficial'),
          heroBannerUrl: typeof data.heroBannerUrl === 'string' ? data.heroBannerUrl : undefined,
          officialNews: Array.isArray(data.officialNews)
            ? (data.officialNews as LiveSyncResult['officialNews'])
            : undefined,
          syncedAt: String(data.syncedAt || new Date().toISOString()),
          fromCache: Boolean(data.fromCache),
        };
        if (res.sourceMode === 'live' && res.entityCount > 0) {
          liveSyncClientCache.set(cacheKey, res, 5 * 60 * 1000);
        }
        return res;
      }
    }

    // 100% static browser mode: run the isomorphic CORS-safe API engine directly
    try {
      const engine = await loadStaticEngine();
      if (adapter.id === 'lol') {
        const res = await engine.getLolLiveSync(effectiveProvider);
        if (res.sourceMode === 'live' && res.entityCount > 0) {
          liveSyncClientCache.set(cacheKey, res, 5 * 60 * 1000);
        }
        return res;
      }
      if (adapter.id === 'deadlock') {
        const res = await engine.getDeadlockLiveSync(effectiveProvider);
        if (res.sourceMode === 'live' && res.entityCount > 0) {
          liveSyncClientCache.set(cacheKey, res, 5 * 60 * 1000);
        }
        return res;
      }
    } catch {
      // Final snapshot fallback below
    }

    return {
      gameId: adapter.id,
      provider: effectiveProvider,
      sourceMode: 'snapshot',
      patch: adapter.patch,
      fullVersion: adapter.ddragonVersion ?? adapter.patch,
      entityCount: adapter.tierList.length,
      endpoint: 'Cache estático otimizado',
      syncedAt: new Date().toISOString(),
    };
  });
}

export async function fetchLiveGameCatalog(
  gameId: string,
  forceRefresh = false,
  providerId?: string
): Promise<LiveGameCatalog | null> {
  const effectiveProvider = normalizeProviderId(providerId, gameId);
  const cacheKey = `${gameId}:${effectiveProvider}`;
  if (!forceRefresh) {
    const cached = catalogClientCache.get(cacheKey);
    if (cached) {
      return cached;
    }
  } else {
    catalogClientCache.delete(cacheKey);
  }

  const flightKey = forceRefresh ? `${cacheKey}:refresh` : cacheKey;
  return coalesceInFlight(catalogInFlight, flightKey, async () => {
    const qs = new URLSearchParams();
    if (forceRefresh) qs.set('refresh', '1');
    if (effectiveProvider) qs.set('provider', effectiveProvider);
    const querySuffix = qs.toString() ? `?${qs.toString()}` : '';

    const backendData = await fetchBackendJson<LiveGameCatalog>(
      `/api/games/${encodeURIComponent(gameId)}/catalog${querySuffix}`
    );
    if (backendData) {
      if (backendData.sourceMode === 'live' && backendData.heroes.length > 0) {
        catalogClientCache.set(cacheKey, backendData, 5 * 60 * 1000);
      }
      return backendData;
    }

    try {
      const engine = await loadStaticEngine();
      const staticData =
        gameId === 'lol'
          ? await engine.getLolCatalog(forceRefresh, effectiveProvider)
          : gameId === 'deadlock'
            ? await engine.getDeadlockCatalog(forceRefresh, effectiveProvider)
            : null;
      if (staticData) {
        if (staticData.sourceMode === 'live' && staticData.heroes.length > 0) {
          catalogClientCache.set(cacheKey, staticData, 5 * 60 * 1000);
        }
        return staticData;
      }
    } catch {
      // Graceful fallback handled by caller
    }

    return null;
  });
}

export async function fetchLiveHeroDetail(
  gameId: string,
  heroKeyOrId: string,
  provider?: string
): Promise<LiveHeroDetail | null> {
  const effectiveProvider = normalizeProviderId(provider, gameId);
  const key = `${gameId}:${effectiveProvider}:${heroKeyOrId.toLowerCase()}`;
  const cached = heroDetailClientCache.get(key);
  if (cached) {
    return cached;
  }

  return coalesceInFlight(heroDetailInFlight, key, async () => {
    const qs = effectiveProvider ? `?provider=${encodeURIComponent(effectiveProvider)}` : '';
    const backendData = await fetchBackendJson<LiveHeroDetail>(
      `/api/games/${encodeURIComponent(gameId)}/hero/${encodeURIComponent(heroKeyOrId)}${qs}`
    );
    if (backendData) {
      heroDetailClientCache.set(key, backendData, 10 * 60 * 1000);
      return backendData;
    }

    try {
      const engine = await loadStaticEngine();
      const staticData =
        gameId === 'lol'
          ? await engine.getLolHeroDetail(heroKeyOrId, effectiveProvider)
          : gameId === 'deadlock'
            ? await engine.getDeadlockHeroDetail(heroKeyOrId, effectiveProvider)
            : null;
      if (staticData) {
        heroDetailClientCache.set(key, staticData, 10 * 60 * 1000);
        return staticData;
      }
    } catch {
      // Fallback handled gracefully by HeroDetailView
    }

    return null;
  });
}

export async function searchGamePlayers(
  gameId: string,
  query: string,
  region?: string
): Promise<PlayerSearchHit[]> {
  const clean = query.trim();
  if (clean.length < 2) return [];

  const searchCacheKey = `${gameId}:${(region || 'auto').toLowerCase()}:${clean.toLowerCase()}`;
  const cached = searchClientCache.get(searchCacheKey);
  if (cached) {
    return cached;
  }

  const qs = new URLSearchParams({ q: clean });
  if (region && region.toLowerCase() !== 'auto') {
    qs.set('region', region);
  }

  const backendData = await fetchBackendJson<{ results?: PlayerSearchHit[] }>(
    `/api/games/${encodeURIComponent(gameId)}/player-search?${qs.toString()}`
  );
  if (backendData) {
    const results = backendData.results ?? [];
    if (results.length > 0) {
      searchClientCache.set(searchCacheKey, results, 2 * 60 * 1000);
    }
    return results;
  }

  try {
    const engine = await loadStaticEngine();
    if (gameId === 'lol') {
      const results = await engine.searchLolPlayers(clean, region);
      if (results.length > 0) {
        searchClientCache.set(searchCacheKey, results, 2 * 60 * 1000);
      }
      return results;
    }
    if (gameId === 'deadlock') {
      const results = await engine.searchDeadlockPlayers(clean);
      if (results.length > 0) {
        searchClientCache.set(searchCacheKey, results, 2 * 60 * 1000);
      }
      return results;
    }
  } catch {
    // Graceful fallback handled by caller
  }
  return [];
}

export async function fetchGamePlayerProfile(
  gameId: string,
  playerId: string,
  meta?: {
    name?: string;
    avatar?: string;
    region?: string;
    provider?: string;
    forceRefresh?: boolean;
  }
): Promise<PlayerProfileData | null> {
  const effectiveProvider = normalizeProviderId(meta?.provider, gameId);
  const qs = new URLSearchParams();
  if (meta?.name) qs.set('name', meta.name);
  if (meta?.avatar) qs.set('avatar', meta.avatar);
  if (meta?.region && meta.region.toLowerCase() !== 'auto') qs.set('region', meta.region);
  if (effectiveProvider) qs.set('provider', effectiveProvider);
  if (meta?.forceRefresh) qs.set('refresh', '1');
  const suffix = qs.toString() ? `?${qs.toString()}` : '';

  const backendData = await fetchBackendJson<PlayerProfileData>(
    `/api/games/${encodeURIComponent(gameId)}/player/${encodeURIComponent(playerId)}${suffix}`
  );
  if (backendData) {
    return backendData;
  }

  // If the live Express backend is available and returned a real JSON 404/error,
  // respect that result instead of falling back to static browser-only mode.
  if (backendState === 'available') {
    return null;
  }

  try {
    const engine = await loadStaticEngine();
    if (gameId === 'lol') {
      return await engine.getLolPlayerProfile(playerId, {
        region: meta?.region,
        provider: effectiveProvider,
        forceRefresh: meta?.forceRefresh,
      });
    }
    if (gameId === 'deadlock') {
      return await engine.getDeadlockPlayerProfile(playerId, {
        ...meta,
        provider: effectiveProvider,
      });
    }
  } catch {
    // Graceful fallback
  }
  return null;
}

export interface LolMatchesPageResponse {
  matches: MatchRecord[];
  nextCursor?: string;
  hasMore: boolean;
  providerId: string;
  syncedAt: string;
}

export async function fetchLolPlayerMatchesPage(
  riotId: string,
  opts?: {
    region?: string;
    provider?: string;
    puuid?: string;
    endedAt?: string;
    limit?: number;
    forceRefresh?: boolean;
  }
): Promise<LolMatchesPageResponse | null> {
  const effectiveProvider = normalizeProviderId(opts?.provider, 'lol');
  const qs = new URLSearchParams();
  if (opts?.region && opts.region.toLowerCase() !== 'auto') qs.set('region', opts.region);
  if (effectiveProvider) qs.set('provider', effectiveProvider);
  if (opts?.puuid) qs.set('puuid', opts.puuid);
  if (opts?.endedAt) qs.set('endedAt', opts.endedAt);
  if (opts?.limit) qs.set('limit', String(opts.limit));
  if (opts?.forceRefresh) qs.set('refresh', '1');
  const suffix = qs.toString() ? `?${qs.toString()}` : '';

  const backendData = await fetchBackendJson<LolMatchesPageResponse>(
    `/api/games/lol/player/${encodeURIComponent(riotId)}/matches${suffix}`
  );
  if (backendData) {
    return backendData;
  }

  if (backendState === 'available') {
    return null;
  }

  try {
    const engine = await loadStaticEngine();
    return await engine.getLolPlayerMatchesPage(riotId, {
      ...opts,
      provider: effectiveProvider,
    });
  } catch {
    return null;
  }
}

export interface DeadlockMatchDetailResponse {
  matchId: number;
  durationSeconds?: number;
  teamAKills: number;
  teamBKills: number;
  damagePerMin?: number;
  participants: MatchParticipant[];
}

export async function fetchDeadlockMatchDetails(
  matchId: number | string,
  accountId?: string
): Promise<DeadlockMatchDetailResponse | null> {
  const cacheKey = `${matchId}:${accountId || ''}`;
  const cached = deadlockMatchClientCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  return coalesceInFlight(deadlockMatchInFlight, cacheKey, async () => {
    const qs = new URLSearchParams();
    if (accountId) qs.set('accountId', accountId);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';

    const backendData = await fetchBackendJson<DeadlockMatchDetailResponse>(
      `/api/games/deadlock/match/${encodeURIComponent(String(matchId))}${suffix}`
    );
    if (backendData) {
      deadlockMatchClientCache.set(cacheKey, backendData, 15 * 60 * 1000);
      return backendData;
    }

    if (backendState === 'available') {
      return null;
    }

    try {
      const engine = await loadStaticEngine();
      const staticData = await engine.getDeadlockMatchDetails(matchId, accountId);
      if (staticData) {
        deadlockMatchClientCache.set(cacheKey, staticData, 15 * 60 * 1000);
      }
      return staticData;
    } catch {
      return null;
    }
  });
}

export async function fetchDeadlockMatchesBatch(
  matchIds: Array<number | string>,
  accountId?: string
): Promise<Record<string, DeadlockMatchDetailResponse>> {
  const cleanIds = Array.from(
    new Set(
      matchIds
        .map((id) => String(id).replace(/[^\d]/g, ''))
        .filter((id) => id.length > 0)
    )
  ).slice(0, 6);
  if (cleanIds.length === 0) return {};

  const resolved: Record<string, DeadlockMatchDetailResponse> = {};
  const missingIds: string[] = [];
  for (const id of cleanIds) {
    const hit = deadlockMatchClientCache.get(`${id}:${accountId || ''}`);
    if (hit) {
      resolved[id] = hit;
    } else {
      missingIds.push(id);
    }
  }
  if (missingIds.length === 0) {
    return resolved;
  }

  const qs = new URLSearchParams({ ids: missingIds.join(',') });
  if (accountId) qs.set('accountId', accountId);

  const backendData = await fetchBackendJson<{
    matches?: Record<string, DeadlockMatchDetailResponse>;
  }>(`/api/games/deadlock/matches-batch?${qs.toString()}`);
  if (backendData?.matches) {
    for (const [id, detail] of Object.entries(backendData.matches)) {
      deadlockMatchClientCache.set(`${id}:${accountId || ''}`, detail, 15 * 60 * 1000);
      resolved[id] = detail;
    }
    return resolved;
  }

  if (backendState === 'available') {
    return resolved;
  }

  try {
    const engine = await loadStaticEngine();
    const fetched = await engine.getDeadlockMatchesBatch(missingIds, accountId);
    for (const [id, detail] of Object.entries(fetched)) {
      deadlockMatchClientCache.set(`${id}:${accountId || ''}`, detail, 15 * 60 * 1000);
      resolved[id] = detail;
    }
    return resolved;
  } catch {
    return resolved;
  }
}

export async function fetchDeadlockLeaderboard(
  region: string
): Promise<{ region: string; entries: LeaderboardEntryInfo[] } | null> {
  return fetchGameLeaderboard('deadlock', region);
}

export async function fetchGameLeaderboard(
  gameId: string,
  region: string
): Promise<{ region: string; entries: LeaderboardEntryInfo[] } | null> {
  const cacheKey = `${gameId}:${region.toLowerCase()}`;
  const cached = leaderboardClientCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  return coalesceInFlight(leaderboardInFlight, cacheKey, async () => {
    const backendData = await fetchBackendJson<{ region: string; entries: LeaderboardEntryInfo[] }>(
      `/api/games/${encodeURIComponent(gameId)}/leaderboard/${encodeURIComponent(region)}`
    );
    if (backendData) {
      leaderboardClientCache.set(cacheKey, backendData, 5 * 60 * 1000);
      return backendData;
    }

    try {
      const engine = await loadStaticEngine();
      const staticData =
        gameId === 'lol'
          ? await engine.getLolLeaderboard(region)
          : gameId === 'deadlock'
            ? await engine.getDeadlockLeaderboard(region)
            : null;
      if (staticData) {
        leaderboardClientCache.set(cacheKey, staticData, 5 * 60 * 1000);
        return staticData;
      }
    } catch {
      // Graceful fallback
    }
    return null;
  });
}



