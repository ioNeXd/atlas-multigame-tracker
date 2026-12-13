# Contributing to Atlas

Thank you for your interest in contributing to **Atlas**! This project is open-source under the MIT License, and contributions of all kinds — bug fixes, map precision improvements, new language translations, and new game adapters — are welcome.

---

## Getting Started

1. **Fork** this repository on GitHub.
2. **Clone** your fork locally:
   ```bash
   git clone https://github.com/YOUR-USERNAME/atlas.git
   cd atlas
   ```
3. **Install dependencies** (uses the committed `bun.lock`):
   ```bash
   bun install --frozen-lockfile
   ```
4. **Create a feature or fix branch** from `main`:
   ```bash
   git checkout -b feat/your-improvement
   # or
   git checkout -b fix/issue-description
   ```
5. **Run locally**:
   ```bash
   npm run dev
   ```

---

## Adding a New Language (i18n)

Atlas was designed so anyone can add a new language by editing or adding **a single file**:

### Option A — Use the Built-in Translation Studio (Easiest)
1. Run Atlas and click the **Translations** icon next to the language flags in the top bar (or sidebar).
2. Browse all English (`en`) and Portuguese (`pt-BR`) phrases side-by-side and type your translations directly in the **New Translation** column.
3. Click **Preview Live** to test your translation immediately across the entire site.
4. Enter your locale metadata (e.g., code `es`, name `Spanish`, native name `Español`) and click **Download `.ts` File** (or **Copy `.ts` Code**).
5. Save the downloaded file as `src/i18n/locales/<code>.ts` (for example `src/i18n/locales/es.ts`).
6. Register it in `src/i18n/index.ts` by importing it and adding it to `REGISTERED_LOCALES`:
   ```ts
   import { esLocale } from './locales/es';

   export const REGISTERED_LOCALES: LocaleDefinition[] = [
     ptBRLocale,
     enLocale,
     esLocale,
   ];
   ```

### Option B — Manual File Creation
1. Copy `src/i18n/locales/en.ts` to `src/i18n/locales/<your-code>.ts`.
2. Translate the string values (keep placeholder tokens like `{count}` or `{game}` intact).
3. Register the exported `LocaleDefinition` in `src/i18n/index.ts`.

---

## Adding a New Game

Atlas uses a registry-first architecture (`src/lib/gameRegistry.ts`):

1. Add a new `GameAdapter` entry to `BUILTIN_GAMES` with:
   - Accessible `dark` and `light` palettes (WCAG AA compliant).
   - Game-specific terminology (`characterLabel`, `resourceLabel`, `platformHint`, etc.).
   - Public API provider definitions in `apiProviders`.
   - Tactical map configuration and objective timers.
2. Add a crisp SVG launcher emblem in `src/components/GameIcons.tsx`.
3. Add a pure vector SVG map under `src/components/maps/` and wire any public API proxy endpoints in `server.ts`.
4. Add unit tests in `src/lib/analytics.test.ts`.

---

## Pull Request Checklist

Before opening a Pull Request, please verify:

- [ ] Unit tests pass:
  ```bash
  npm test
  ```
- [ ] TypeScript checks pass with zero errors:
  ```bash
  npm run lint
  ```
- [ ] Production build succeeds:
  ```bash
  npm run build
  ```
  *(Or run `npm run check` to execute all three checks at once — the same checks run automatically in GitHub Actions CI.)*
- [ ] New UI text uses `useI18n()` keys and works cleanly in both **Dark** and **Light** themes.
- [ ] No private API keys, personal accounts, or pre-seeded demo profiles are committed.

---

## Commit Convention

We recommend [Conventional Commits](https://www.conventionalcommits.org/):

- `feat(i18n): add Spanish (es) community translation`
- `feat(map): add vector lane markers for Deadlock Midtown`
- `fix(lol): update jungle camp respawn timer`
- `docs: clarify local setup instructions in README`

---

## Reporting Bugs or Suggesting Features

Open a GitHub **Issue** with:
- Expected behavior vs. actual behavior.
- Clear steps to reproduce (including active game, tab, and browser).
- Screenshots if relevant.

By contributing, you agree that your contributions will be licensed under the [MIT License](./LICENSE).
