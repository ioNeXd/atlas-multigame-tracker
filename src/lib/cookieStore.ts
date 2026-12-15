import { normalizeProviderId } from './analytics';
import type {
  CookieProfile,
  LinkedAccount,
  PlayerProfileGroup,
  PlayerProfileRole,
} from './types';

export const PROFILE_COOKIE_NAME = 'atlas_profile_v2';
export const PROFILE_STORAGE_KEY = 'atlas_profile_storage_v2';
const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365; // 1 year

export const DEFAULT_LINKED_ACCOUNTS: LinkedAccount[] = [];

export const DEFAULT_FRIEND_ACCOUNTS: LinkedAccount[] = [];

export const DEFAULT_PROFILES: PlayerProfileGroup[] = [];

export function createDefaultProfile(): CookieProfile {
  return {
    version: 2,
    themeMode: 'dark',
    linkedAccounts: [],
    preferredApis: {
      lol: 'riot_ddragon',
      deadlock: 'deadlock_api',
    },
    profiles: [],
    activeProfileId: undefined,
  };
}

function sanitizeAccount(raw: Partial<LinkedAccount>, fallbackIdx: number): LinkedAccount {
  return {
    id: String(raw.id || `acc-${Date.now()}-${fallbackIdx}`),
    gameId: String(raw.gameId || 'lol'),
    gameName: String(raw.gameName || (raw.gameId === 'deadlock' ? 'Deadlock' : 'League of Legends')),
    identifier: String(raw.identifier || 'Jogador'),
    displayName:
      typeof raw.displayName === 'string' && raw.displayName.trim()
        ? raw.displayName.trim()
        : undefined,
    platform: raw.platform === 'Steam' || raw.platform === 'Outro' ? raw.platform : 'Riot ID',
    region: String(raw.region || 'BR1'),
    rankLabel: String(raw.rankLabel || 'Unranked'),
    lpOrRating: String(raw.lpOrRating || '0 PDL'),
    winRate: Number.isFinite(Number(raw.winRate)) ? Number(raw.winRate) : 50,
    avgKda: Number.isFinite(Number(raw.avgKda)) ? Number(raw.avgKda) : 2.5,
    recentMatchesCount: Number.isFinite(Number(raw.recentMatchesCount))
      ? Number(raw.recentMatchesCount)
      : 20,
    hoursPlayed30d: Number.isFinite(Number(raw.hoursPlayed30d))
      ? Number(raw.hoursPlayed30d)
      : 10,
    addedAt: String(raw.addedAt || new Date().toISOString()),
  };
}

/**
 * Ensures any legacy v1 or v2 CookieProfile has a clean `profiles` list
 * (which may be empty on a fresh session), enforces exactly one `main`
 * profile whenever at least one profile exists, and syncs top-level
 * `linkedAccounts` with the active profile.
 */
export function normalizeCookieProfile(raw?: Partial<CookieProfile> | null): CookieProfile {
  const defaults = createDefaultProfile();
  if (!raw || typeof raw !== 'object') return defaults;

  const themeMode: 'dark' | 'light' = raw.themeMode === 'light' ? 'light' : 'dark';
  const rawPreferred: Record<string, string> = {
    ...defaults.preferredApis,
    ...(raw.preferredApis && typeof raw.preferredApis === 'object' ? raw.preferredApis : {}),
  };
  const preferredApis: Record<string, string> = {};
  for (const [gId, pId] of Object.entries(rawPreferred)) {
    preferredApis[gId] = normalizeProviderId(pId, gId);
  }

  let profiles: PlayerProfileGroup[] = [];

  if (Array.isArray(raw.profiles)) {
    profiles = raw.profiles
      .filter((p): p is PlayerProfileGroup => Boolean(p && typeof p === 'object' && p.id && p.name))
      .map((p, idx) => ({
        id: String(p.id),
        name: String(p.name).trim() || `Perfil ${idx + 1}`,
        role: (p.role === 'main' ? 'main' : 'friend') as PlayerProfileRole,
        linkedAccounts: Array.isArray(p.linkedAccounts)
          ? p.linkedAccounts.map((a, aIdx) => sanitizeAccount(a, aIdx))
          : [],
        createdAt: String(p.createdAt || new Date().toISOString()),
      }));
  } else if (Array.isArray(raw.linkedAccounts) && raw.linkedAccounts.length > 0) {
    // Migrate legacy v1 profile seamlessly into main profile
    const migratedAccounts = raw.linkedAccounts.map((a, idx) => sanitizeAccount(a, idx));
    const firstHandle = (
      migratedAccounts[0]?.displayName || migratedAccounts[0]?.identifier || ''
    )
      .replace(/^steam:/i, '')
      .split('#')[0];
    profiles = [
      {
        id: 'profile-main',
        name: firstHandle ? `${firstHandle} (Principal)` : 'Meu Perfil',
        role: 'main',
        linkedAccounts: migratedAccounts,
        createdAt: new Date().toISOString(),
      },
    ];
  }

  if (profiles.length === 0) {
    return {
      version: 2,
      themeMode,
      linkedAccounts: [],
      preferredApis,
      profiles: [],
      activeProfileId: undefined,
    };
  }

  // Guarantee exactly one 'main' profile when at least one profile exists
  const mainIdx = profiles.findIndex((p) => p.role === 'main');
  if (mainIdx === -1) {
    profiles[0] = { ...profiles[0], role: 'main' };
  } else {
    profiles = profiles.map((p, idx) => ({
      ...p,
      role: idx === mainIdx ? 'main' : 'friend',
    }));
  }

  const activeProfileId =
    raw.activeProfileId && profiles.some((p) => p.id === raw.activeProfileId)
      ? raw.activeProfileId
      : profiles[mainIdx >= 0 ? mainIdx : 0].id;

  const activeProfile = profiles.find((p) => p.id === activeProfileId) ?? profiles[0];

  return {
    version: 2,
    themeMode,
    linkedAccounts: activeProfile.linkedAccounts,
    preferredApis,
    profiles,
    activeProfileId,
  };
}

interface CompactAccountPayload {
  id: string;
  g: string;
  gn: string;
  i: string;
  dn?: string;
  p: LinkedAccount['platform'];
  r: string;
  rk: string;
  lp: string;
  wr: number;
  k: number;
  m: number;
  h: number;
}

interface CompactProfileGroupPayload {
  id: string;
  n: string;
  rl: PlayerProfileRole;
  a: CompactAccountPayload[];
}

function compactAccount(a: LinkedAccount): CompactAccountPayload {
  return {
    id: a.id,
    g: a.gameId,
    gn: a.gameName,
    i: a.identifier,
    ...(a.displayName && a.displayName !== a.identifier ? { dn: a.displayName.slice(0, 48) } : {}),
    p: a.platform,
    r: a.region,
    rk: a.rankLabel,
    lp: a.lpOrRating,
    wr: a.winRate,
    k: a.avgKda,
    m: a.recentMatchesCount,
    h: a.hoursPlayed30d,
  };
}

function expandAccount(a: CompactAccountPayload): LinkedAccount {
  return {
    id: a.id,
    gameId: a.g,
    gameName: a.gn,
    identifier: a.i,
    ...(a.dn ? { displayName: a.dn } : {}),
    platform: a.p,
    region: a.r,
    rankLabel: a.rk,
    lpOrRating: a.lp,
    winRate: a.wr,
    avgKda: a.k,
    recentMatchesCount: a.m,
    hoursPlayed30d: a.h,
    addedAt: new Date().toISOString(),
  };
}

/**
 * Pure serializer so cookie encoding can be unit-tested independently from document.cookie
 */
export function serializeProfileCookie(profile: CookieProfile): string {
  const normalized = normalizeCookieProfile(profile);
  const compact = {
    v: normalized.version,
    t: normalized.themeMode,
    pa: normalized.preferredApis,
    ap: normalized.activeProfileId,
    pr: (normalized.profiles ?? []).slice(0, 10).map(
      (pg): CompactProfileGroupPayload => ({
        id: pg.id,
        n: pg.name.slice(0, 32),
        rl: pg.role,
        a: pg.linkedAccounts.slice(0, 8).map(compactAccount),
      })
    ),
  };
  return encodeURIComponent(JSON.stringify(compact));
}

export function parseProfileCookie(rawEncoded: string): CookieProfile | null {
  try {
    const decoded = decodeURIComponent(rawEncoded);
    const parsed = JSON.parse(decoded) as {
      v?: number;
      t?: 'dark' | 'light';
      pa?: Record<string, string>;
      ap?: string;
      pr?: CompactProfileGroupPayload[];
      a?: CompactAccountPayload[];
    };
    if (!parsed || typeof parsed !== 'object') return null;

    if (Array.isArray(parsed.pr)) {
      const profiles: PlayerProfileGroup[] = parsed.pr.map((pg) => ({
        id: pg.id,
        name: pg.n,
        role: pg.rl === 'main' ? 'main' : 'friend',
        linkedAccounts: Array.isArray(pg.a) ? pg.a.map(expandAccount) : [],
        createdAt: new Date().toISOString(),
      }));
      return normalizeCookieProfile({
        version: 2,
        themeMode: parsed.t === 'light' ? 'light' : 'dark',
        preferredApis: parsed.pa ?? {},
        profiles,
        activeProfileId: parsed.ap,
      });
    }

    // Legacy v1 cookie migration
    if (Array.isArray(parsed.a)) {
      const accounts: LinkedAccount[] = parsed.a.map(expandAccount);
      return normalizeCookieProfile({
        version: 1,
        themeMode: parsed.t === 'light' ? 'light' : 'dark',
        linkedAccounts: accounts,
        preferredApis: parsed.pa ?? {},
      });
    }

    return null;
  } catch {
    return null;
  }
}

export function encodeProfileSyncHash(profile: CookieProfile): string {
  const payload = serializeProfileCookie(profile);
  return `#sync=${payload}`;
}

export function decodeProfileSyncHash(hash: string): CookieProfile | null {
  if (!hash || !hash.includes('sync=')) return null;
  const idx = hash.indexOf('sync=');
  const raw = hash.slice(idx + 5).split('&')[0];
  if (!raw) return null;
  return parseProfileCookie(raw);
}

export function readCookieValue(cookieHeader: string, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(`${name}=`)) {
      return trimmed.slice(name.length + 1);
    }
  }
  return null;
}

export const readCookieFromString = readCookieValue;

export function loadPersistedProfile(): CookieProfile {
  if (typeof window === 'undefined') {
    return createDefaultProfile();
  }

  // 1. Check cross-device #sync= hash link first
  if (window.location.hash && window.location.hash.includes('sync=')) {
    const synced = decodeProfileSyncHash(window.location.hash);
    if (synced) {
      savePersistedProfile(synced);
      try {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      } catch {
        // ignore history error in sandboxed iframes
      }
      return synced;
    }
  }

  // 2. Check full localStorage snapshot (preserves arbitrary number of friend profiles if cookie hit 4KB)
  let storageProfile: CookieProfile | null = null;
  try {
    const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CookieProfile>;
      if (parsed && (Array.isArray(parsed.profiles) || Array.isArray(parsed.linkedAccounts))) {
        storageProfile = normalizeCookieProfile(parsed);
      }
    }
  } catch {
    // ignore storage errors
  }

  // 3. Check primary browser cookie
  const rawCookie = readCookieValue(document.cookie, PROFILE_COOKIE_NAME);
  if (rawCookie) {
    const parsed = parseProfileCookie(rawCookie);
    if (parsed) {
      // If localStorage has more profiles than cookie (e.g. cookie > 3.8KB overflow fallback), prefer localStorage
      if (
        storageProfile &&
        (storageProfile.profiles?.length ?? 0) > (parsed.profiles?.length ?? 0)
      ) {
        return storageProfile;
      }
      return parsed;
    }
  }

  if (storageProfile) return storageProfile;

  // 4. First visit: start completely clean (0 profiles, 0 linked accounts)
  return createDefaultProfile();
}

export function savePersistedProfile(profile: CookieProfile): void {
  if (typeof window === 'undefined') return;
  const normalized = normalizeCookieProfile(profile);
  const encoded = serializeProfileCookie(normalized);
  try {
    // Keep cookie under 3900 bytes for universal browser safety
    if (encoded.length <= 3900) {
      document.cookie = `${PROFILE_COOKIE_NAME}=${encoded}; max-age=${COOKIE_MAX_AGE_SECONDS}; path=/; SameSite=Lax`;
    } else {
      // Compact fallback in cookie: active profile + main profile
      const activeId = normalized.activeProfileId;
      const essential = (normalized.profiles ?? []).filter(
        (p) => p.role === 'main' || p.id === activeId
      );
      const compactEncoded = serializeProfileCookie({
        ...normalized,
        profiles: essential,
      });
      document.cookie = `${PROFILE_COOKIE_NAME}=${compactEncoded}; max-age=${COOKIE_MAX_AGE_SECONDS}; path=/; SameSite=Lax`;
    }
  } catch {
    // ignore cookie write errors in restricted contexts
  }
  try {
    window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // ignore storage quota errors
  }
}
