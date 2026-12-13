# Atlas

**Atlas** (`v0.8.2`) is an open-source, multi-game competitive analytics platform for meta tracking, builds, real-scale SVG tactical planning, match history, performance trends, and friend profile comparisons — with zero sign-up required and zero paid API keys.

Atlas natively supports **League of Legends (Patch 26.24)** and **Deadlock**, built on a modular game-adapter registry (`src/lib/gameRegistry.ts`) and a pluggable community translation system (`src/i18n/`) so contributors can add new games or new languages with minimal boilerplate.

---

## Key Features

- **Atlas Hub & Unified Dashboard**: Cross-reference playtime, weighted win rate, average KDA, damage/min, economy/min, and recent match streaks across all linked games in one unified dashboard.
- **Browser Cookie Profiles (Main + Friends)**: Create separate profiles for yourself (`Main`) and your squad (`Friends`), switch cleanly without account conflicts, compare your relative stats against friends, and sync between desktop and mobile via `#sync=` URLs or JSON export.
- **Live Tier Lists & Multi-API Perspectives**: Bayesian-smoothed tier rankings (`S+` to `F`), selectable public API sources (Riot Data Dragon, CommunityDragon, Deadlock Assets API, Deadlock Analytics API), and full Champion/Hero detail pages.
- **Builds, Runes & Ability Leveling**:
  - **League of Legends**: Authentic 2026 Runes Reforged page with official API stat shards, in-game shop categorization (`Starter & Jungle`, `Basic`, `Boots`, `Epic`, `Legendary`, `Consumables`), Summoner Spells with numeric effects & exact range units, and single-row or 4-row skill order views.
  - **Deadlock**: Full ability details with `T1`, `T2`, and `T3` upgrade tiers, Spirit/Weapon/Vitality scaling, one-click **Build ID** clipboard copy, and categorized items.
- **Pure SVG Tactical Board & Unified Game HUD**:
  - **Zero-blur vector maps** at any zoom level (`1x`–`4x`) with mouse-wheel zoom locked cleanly to the canvas and a strictly square, dynamically resized stage that keeps every character token locked to its exact map coordinates even when drawers open.
  - **Single unified workspace** combining drawing tools (Pen, Arrow, Text, Eraser), draggable Champion/Hero tokens, full searchable & paginated character roster drawer for every game, official ability range projections (`Line`, `Cone`, `Dash`, `Area`) at exact `1:1` in-game scale, and toggleable structures/jungle/tunnel layers.
  - **League of Legends**: Summoner's Rift SVG (`14870 × 14870` units) with Nexus, Inhibitors, Turrets, Dragon/Baron/Grubs pits, and Patch 26.24 jungle camp icons.
  - **Deadlock**: Midtown SVG with Amber Hand & Sapphire Flame bases, 3 official lanes (York, Broadway, Greenwich), unified Patron (Phase 1 & 2), 4 flanking Shrines, Walkers, Guardians, Mid-Boss temple, and crisp vector Mid/Underground tunnels.
- **Built-in Multilingual System & Translation Studio**:
  - Instant flag switcher (**Português (BR)** / **English**) plus an in-app **Translation Studio** listing every UI phrase side-by-side so anyone can preview a new language live and export a ready-to-PR `.ts` locale file.
- **Adaptive Dual-Theme UI (Dark & Light)**: Automatically adapts the interface palette to the active game in both Dark and Light modes (cool Runeterra blue for LoL, warm amber-brown parchment for Deadlock) while maintaining WCAG AA contrast.

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons, Recharts
- **Backend / API Proxy**: Express + TypeScript (`server.ts`) with in-memory TTL caching and public API normalization
- **Testing**: Node Test Runner (`node:test`) via `tsx`
- **Persistence**: Browser Cookies (`atlas_profile_v2`) + `localStorage` + portable `#sync=` links & JSON backup

---

## Public APIs Used

Atlas consumes free public APIs and works out of the box with no private API keys:

| Game | Public Data Sources |
| :--- | :--- |
| **League of Legends** | Riot Data Dragon (`ddragon.leagueoflegends.com`), CommunityDragon (`raw.communitydragon.org`) |
| **Deadlock** | Deadlock Assets API (`assets.deadlock-api.com`), Deadlock Analytics API (`api.deadlock-api.com`), Steam News API |

---

## Local Development

### Prerequisites

- **Node.js** 22+
- **Bun** 1.2+ (the repository tracks dependencies with `bun.lock`)

### Setup & Run

```bash
# 1. Clone the repository
git clone https://github.com/YOUR-USERNAME/atlas.git
cd atlas

# 2. Install dependencies (uses bun.lock)
bun install --frozen-lockfile

# 3. (Optional) Copy environment template
cp .env.example .env

# 4. Start the development server (Express + Vite on port 3000)
npm run dev
```

Open `http://localhost:3000` in your browser. Atlas starts completely empty (0 pre-linked accounts) — click **Link Account** to create your Main profile or add friend profiles.

---

## Available Scripts

```bash
npm run dev              # Start Express + Vite dev server (port 3000)
npm run start:prod       # Start production Express server serving built dist/
npm run lint             # Run TypeScript type check (tsc --noEmit)
npm test                 # Run unit test suite (node:test via tsx)
npm run build            # Build hybrid production bundle to dist/ (server-first + auto static fallback)
npm run build:gh-pages   # Build 100% static GitHub Pages bundle (relative paths + direct browser CORS APIs)
npm run check            # Run lint + test + production build in sequence
```

---

## Deployment & GitHub Actions

Atlas runs cleanly in **both 100% static hosting and Node.js server hosting** with **zero required secrets** (all APIs are public):

### Option 1 — 100% Static on GitHub Pages (Free, Zero Server)
Atlas shares an isomorphic API engine (`src/lib/gameApiEngine.ts`) that queries CORS-open official APIs (`ddragon.leagueoflegends.com`, `raw.communitydragon.org`, `api.deadlock-api.com`) directly in the browser when no Node server is present, and resolves SVG tactical map JSONs via Vite's `BASE_URL`.
1. Push the repository to GitHub (`main`).
2. Open **Settings → Pages → Build and deployment** and select **Source: GitHub Actions**.
3. Open **Actions → Deploy to GitHub Pages** and click **Run workflow** (or uncomment the `push` block in `.github/workflows/deploy-pages.yml` for automatic deploys on every push).

### Option 2 — Full-Stack Node.js Server (Render, Railway, Fly.io, Cloud Run)
Deploying the Express server (`server.ts`) adds server-side TTL caching across users and Steam News proxying:
- **Render**: A ready-to-use `render.yaml` Blueprint is included at the repository root (**New → Blueprint → connect repo**).
- **Railway / Fly.io / Cloud Run**: Build with `npm run build` and start with `npm run start:prod` (automatically binds `0.0.0.0:$PORT`, serves `dist/`, and exposes `/api/health`).
- **Split Hosting (Optional)**: Set `CORS_ORIGIN=https://<your-user>.github.io` on your server and `VITE_API_BASE_URL=https://<your-server>` when building the static frontend.

### Continuous Integration (`.github/workflows/ci.yml`)
Runs automatically on every `push` and `pull_request` to `main` using `bun install --frozen-lockfile` on Node.js 22 to verify `npm run lint`, `npm test`, `npm run build`, and `npm run build:gh-pages`.

---

## Project Structure

```text
├── server.ts                          # Express server + public API proxy/cache (LoL & Deadlock)
├── src/
│   ├── App.tsx                        # Main shell, dynamic theming, profiles & i18n wiring
│   ├── i18n/
│   │   ├── types.ts                   # Strictly typed translation keys & locale metadata
│   │   ├── index.ts                   # Locale registry, translate() & .ts template exporter
│   │   ├── I18nContext.tsx            # React language provider & live custom-draft preview
│   │   └── locales/
│   │       ├── en.ts                  # English (base canonical dictionary)
│   │       └── pt-BR.ts               # Brazilian Portuguese dictionary
│   ├── components/
│   │   ├── maps/
│   │   │   ├── LolSvgMap.tsx          # Zero-blur vector Summoner's Rift SVG
│   │   │   └── DeadlockSvgMap.tsx     # Zero-blur vector Deadlock Midtown SVG
│   │   ├── TacticalMapView.tsx        # Unified SVG tactical board + game HUD
│   │   ├── TranslationPanelModal.tsx  # Community Translation Studio (view/edit/export locales)
│   │   ├── GameIcons.tsx              # Vector game launcher emblems
│   │   └── ...                        # Hub, Unified Dashboard, Tier List, Runes, Items, etc.
│   └── lib/
│       ├── version.ts                 # Centralized Atlas version (v0.6)
│       ├── types.ts                   # Shared TypeScript interfaces
│       ├── runtimeMode.ts             # Hybrid static/server asset & transport helpers
│       ├── gameApiEngine.ts           # Isomorphic LoL & Deadlock API engine (Node + Browser)
│       ├── gameRegistry.ts            # Modular game adapter registry & hybrid client
│       ├── analytics.ts               # Pure domain calculations (tiers, KDA, map scales, profiles)
│       ├── cookieStore.ts             # Cookie/localStorage persistence & #sync= links
│       └── analytics.test.ts          # Unit tests for domain logic & i18n
├── AGENTS.md                          # Engineering & AI agent guidelines
├── CONTRIBUTING.md                    # Open-source contribution & translation guide
└── LICENSE                            # MIT License
```

---

## Contributing & Translations

Contributions are welcome — whether fixing bugs, improving map geometry, adding a new game, or translating Atlas into your language! See [CONTRIBUTING.md](./CONTRIBUTING.md) for the full guide.

---

## License

Distributed under the **MIT License**. See [LICENSE](./LICENSE) for details.
