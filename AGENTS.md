# AGENTS.md — Technical Guidelines for AI Agents & Engineers

This file documents the architecture, invariants, versioning rules, and verification commands for **Atlas**.

---

## Core Product & Architecture Invariants

- **Official Brand**: **Atlas** (never append `.gg` to the brand name, UI copy, or storage keys).
- **Versioning (`src/lib/version.ts` & `package.json`)**:
  - Current version starts at **`0.1`** (`ATLAS_VERSION = '0.1'`, displayed next to the Atlas logo).
  - For every small/non-major feature update or fix requested by the maintainer, increment the minor version (`0.1` -> `0.2`, `0.3`, etc.) in `src/lib/version.ts` and `package.json`. Only bump the major digit (`1.0`, `2.0`) when explicitly requested.
- **Runtime & Hybrid Hosting (`server.ts` + `src/lib/gameApiEngine.ts`)**:
  - Dev & Node Server mode (Render, Railway, Cloud Run): Express server (`server.ts`) mounts `vite.middlewares` in dev on port `3000` (`npm run dev`), or serves `dist/` in production (`npm run start:prod`) with `/api/health` and optional `CORS_ORIGIN`. Never mount Express inside `vite.config.ts`.
  - 100% Static mode (GitHub Pages): All game API normalization lives in the isomorphic `src/lib/gameApiEngine.ts`. `src/lib/gameRegistry.ts` queries `/api/*` first when a server is present and automatically falls back to (or starts directly in, when `VITE_STATIC_MODE=true`) direct CORS-open browser requests. Static public assets (e.g. `maps/*.json`) must always resolve through `resolveStaticAssetUrl(..., import.meta.env.BASE_URL)`.
- **Frontend Stack**: React 19 + TypeScript + Tailwind CSS v4 (`@import "tailwindcss";` with `@custom-variant dark` in `src/index.css`). Avoid heavy inline style hacks or separate CSS files.

---

## Architectural Rules

### 1. Modular Multi-Game Registry (`src/lib/gameRegistry.ts`)
- Every supported game is registered in `BUILTIN_GAMES` implementing `GameAdapter` (`src/lib/types.ts`).
- Shared shell components (`AtlasHub`, `CentralDashboard`, `Sidebar`, `GameHub`, `AccountModal`) must consume `Object.values(BUILTIN_GAMES)` dynamically rather than hardcoding game lists.
- Game launcher icons live in `src/components/GameIcons.tsx` as crisp inline SVGs.

### 2. Modular Internationalization (`src/i18n/`)
- All user-facing navigation, controls, modals, and HUD strings should route through `useI18n()` (`t('key')`).
- English (`src/i18n/locales/en.ts`) is the canonical base dictionary; `src/i18n/locales/pt-BR.ts` provides Brazilian Portuguese.
- Adding a new language requires only creating `src/i18n/locales/<code>.ts` and adding it to `REGISTERED_LOCALES` in `src/i18n/index.ts`.
- Documentation files (`README.md`, `CONTRIBUTING.md`, `AGENTS.md`, `LICENSE`) must remain in **English**.

### 3. Pure SVG Tactical Board & Unified HUD (`src/components/TacticalMapView.tsx`)
- Only a single unified **Tactical Board** mode exists (do **not** re-introduce a separate "Strategic Map" tab or split Move/Draw/Characters into separate sub-tabs).
- Base maps are pure vector SVGs (`src/components/maps/LolSvgMap.tsx` and `src/components/maps/DeadlockSvgMap.tsx`) so zooming (`1x`–`4x`) remains 100% sharp with zero raster blur.
- **League of Legends**: `14870 × 14870` unit scale with Patch 26.24 jungle camp timers and accurate turret/inhibitor/Nexus positions.
- **Deadlock**: Official Build 6711+ coordinates with unified Patron (Phase 1 & 2 on the same core), 4 flanking Shrines, Walkers, Guardians, Mid-Boss, and clean vector Mid/Underground tunnels (no excessive glow/fog).
- Mouse-wheel zoom over the map viewport must capture scroll events without scrolling the outer browser window.

### 4. Clean Zero-Profile Persistence (`src/lib/cookieStore.ts`)
- Atlas always starts completely clean (`profiles: []`, `linkedAccounts: []`, `activeProfileId: undefined`). Never seed personal or demo accounts by default.
- Persistence keys: `atlas_profile_v2` (cookie) and `atlas_profile_storage_v2` (`localStorage`).
- Linking an account when `profiles.length === 0` automatically creates the user's `main` profile.

### 5. Pure Logic & Unit Tests (`src/lib/analytics.ts` + `src/lib/analytics.test.ts`)
- Keep all calculations (tier scoring, profile comparison, map radius scaling, coordinate projection, cookie serialization, i18n translation/completion/export helpers) as pure functions with unit tests in `src/lib/analytics.test.ts`.

---

## Mandatory Verification Commands

Run all three checks before finishing any change (these exact checks also run in `.github/workflows/ci.yml` on Node 22 with `bun install --frozen-lockfile`):

```bash
# 1. Unit tests (node:test via tsx)
npm test

# 2. TypeScript type-check
npm run lint

# 3. Production Vite build
npm run build

# Or run all three together:
npm run check
```

---

## UI & Code Conventions

- Prefer modular functional components and strict TypeScript types.
- Maintain full Light & Dark mode parity using `--theme-canvas`, `--theme-surface`, `--theme-surface-alt`, `--theme-border`, `--game-accent`, and `--game-accent-fg`.
- Never use `window.alert`, `window.prompt`, or `window.open`.
- Never expose or request private API keys in the client UI; proxy all external calls through `/api/*` in `server.ts`.
