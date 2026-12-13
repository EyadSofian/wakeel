# ADR-102: A browser entry for the contracts, route-level splitting with a size budget, and one web kit for Studio and Back Office

**Status:** accepted (2026-12-13). Eyad wrote "Approve both".
**Owner input:** Eyad's quality gates (`docs/quality-gates.md`, 2026-12-13): every page and module reaches 9/10 on Performance and DRY with evidence. An audit of `main` at 457f8860 scored both web apps 6.7.

**Changes:**
- `packages/contracts` gains a second public entry, `@wakeel/contracts/browser`, and declares itself free of import side effects.
- A new package, `packages/web` (`@wakeel/web`), joins the repository layout in `CLAUDE.md` §4: the browser runtime both web apps share (API client, query defaults, locale core).
- `packages/ui` gains presentational pieces both apps rebuilt on their own (screen states, the top bar's controls, the rail's folded state).
- `pnpm check` gains a bundle-size budget.

**Keeps:**
- `@wakeel/contracts` (the root entry) is unchanged for the api, worker, engine and tests. No schema, error code or field changes.
- `packages/ui` still fetches nothing (`CLAUDE.md` §4).
- The Back Office stays a separate bundle under `/admin` on the Studio's origin (ADR-078 §10).

## Context

Measured on `main` at 457f8860 (`vite build`, gzip level as Vite reports it):

| Bundle | Raw | Gzip | Notes |
|---|---|---|---|
| Studio entry `index-*.js` | 960 KB | 287 KB | acorn 116 KB, zod 94 KB, phosphor icons 97 KB, `uqr` 10 KB, AgencyScreen 13 KB |
| Studio `test-chat-*.js` | 211 KB | 69 KB | `@xyflow/react` + d3 |
| Studio `Widgets-*.js` | 164 KB | 56 KB | `motion` (motion-dom 121 KB) |
| Studio CSS | 199 KB | 43 KB | |
| Back Office (one chunk) | 942 KB | 288 KB | no code-splitting; acorn 116 KB, motion-dom 121 KB, zod 94 KB |
| Back Office CSS | 124 KB | 32 KB | |

Byte attribution comes from the production source maps (each mapped segment's generated length summed by source package).

Three causes:

1. **acorn in the browser.** `packages/contracts/src/index.ts` re-exports `references` and `validate`, which parse builder expressions with acorn for the api's definition checks. Neither web app calls them (the Studio's `renameReference` is its own, in `apps/studio/src/agents/model.ts`), but acorn's module has top-level code the bundler cannot prove pure, so importing anything from the barrel ships all 116 KB.
2. **No route splitting in the Back Office.** `apps/back-office/src/router.tsx` imports all twelve screens, and with them `motion` through the dashboard widgets. The Studio splits its routes, but its sidebar imports `AgencyScreen` statically (Rolldown warns `INEFFECTIVE_DYNAMIC_IMPORT`) and its security screen's QR encoder is on the first screen.
3. **Two copies of the same web plumbing.** `apps/back-office/src/i18n/provider.tsx` is byte-identical to the Studio's; `locales.ts` differs by a comment; the Back Office has its own `Problem` interface and API client next to the Studio's (which uses the contracts schema); the Back Office's `useRailCollapsed` re-implements the Studio's `rail-state.ts`; its `Utilities` repeats the Studio's `StudioUtilities`; the query client's retry rule is copied in both `main.tsx`; the in-page loading, error and empty states exist only in the Back Office while the Studio repeats them by hand.

## Options

### Contracts in the browser

| Option | For | Against |
|---|---|---|
| A. `sideEffects: false` only | One line | acorn still reachable from the barrel; one bundler change from coming back; nothing states which code is browser-safe |
| B. Move `references` and `validate` to a server subpath | The root becomes browser-safe | Changes every server import site; the api, worker and tests use the barrel |
| **C. Add `@wakeel/contracts/browser`, keep the root as it is, and declare `sideEffects: false`** | No server change; the browser entry is checked by a test that walks its import graph and fails if acorn (or any `node:` module) is reachable; a lint rule keeps browser code on it | Two entries to keep aligned; a second test checks the browser entry exports everything the root does except the two parser modules |

### Where the shared web code lives

| Option | For | Against |
|---|---|---|
| A. Everything in `packages/ui` | No new package | `packages/ui` has no data fetching (`CLAUDE.md` §4); an API client and query defaults would break the rule |
| **B. `packages/web` for the browser runtime, `packages/ui` for presentational pieces** | Keeps the ui rule; one obvious home for "the code every web app runs at boot" | One more package |
| C. A package per concern (`api-client`, `i18n`, …) | Narrow | Four tiny packages with the same consumers and the same release cadence |

## Decision

### 1. `@wakeel/contracts/browser`

- `packages/contracts/src/browser.ts` re-exports every module the root does **except** `references` and `validate` (the acorn parsers, used only by the api's definition checks).
- `packages/contracts/package.json` adds the `./browser` export and `"sideEffects": false`. No contracts module registers anything at import time (checked: no `z.config`, no global registry writes), so unused modules can be dropped whole.
- Tests in `packages/contracts/test/browser.test.ts`:
  - the browser entry's runtime exports equal the root's minus those of `references` and `validate`, so a new contracts module cannot be forgotten in one entry;
  - the static import graph from `browser.ts` reaches neither `acorn` nor any `node:` module.
- Biome `noRestrictedImports` refuses the root `@wakeel/contracts` in `apps/studio/src`, `apps/back-office/src`, `apps/demo/src/client` and `packages/ui/src` outside test files, with the message naming `@wakeel/contracts/browser`.

### 2. Route-level splitting and a budget

- The Back Office lazy-loads every screen (TanStack Router `lazyRouteComponent`), so `motion` and each screen's code load with the screen that uses them.
- The Studio lazy-loads its QR encoder on the security screen and its agency screen from the sidebar; no module is both statically and dynamically imported (the build warning becomes an error in the budget check).
- `tools/bundle-budget.ts` builds both apps and fails `pnpm check` when a budget is exceeded:

| Budget (gzip) | Studio | Back Office |
|---|---|---|
| First-load JS: the entry chunk plus every chunk it imports statically | ≤ 150 KB | ≤ 150 KB |
| Largest lazy chunk | ≤ 80 KB | ≤ 80 KB |
| CSS | ≤ 50 KB | ≤ 40 KB |

  It prints a per-chunk table, so a review can paste before and after numbers. Raising a budget is a design change and needs this ADR amended.

### 3. One web kit

`packages/web` (`@wakeel/web`), browser-only, depends on `@wakeel/contracts/browser`; React and TanStack Query are peers:

| Module | What moves into it | Replaces |
|---|---|---|
| `@wakeel/web/api` | `ApiError` over the contracts `Problem`, `api(method, path, body?, options?)` with the CSRF header and `If-Match`, `networkProblem`, `fieldErrors`, `isCode` | `apps/studio/src/api/client.ts`, `apps/back-office/src/api/client.ts` and the Back Office's own `Problem` |
| `@wakeel/web/query` | `createQueryClient()`: a problem from the api below 500 is an answer and is not retried | the two `QueryClient` blocks in `main.tsx` |
| `@wakeel/web/i18n` | locale identity and persistence (`LOCALES`, `detectLocale`, `persistLocale`, `applyLocaleToDocument`, …) and `createI18n(catalogues)` returning the provider and hooks typed by each app's message keys | both `i18n/locales.ts` and `i18n/provider.tsx` |

Presentational pieces go to `packages/ui` and take their words as props:

| Piece | Replaces |
|---|---|
| `LoadingCard`, `ProblemCard`, `EmptyCard` | the Back Office's `shell/States.tsx` card states, for the Studio's screens too |
| `AppUtilities` (theme, language, person's menu) | the Back Office's `Utilities` and the Studio's `StudioUtilities` composition |
| `useRail(storageKey, { autoFold })` | the Back Office's `useRailCollapsed`; the Studio keeps only its workbench rule |

Each app keeps its message catalogue, its routes and its queries. The two apps keep separate storage keys for the rail, as today; the locale key stays shared (`wakeel-studio-locale`) so a choice carries between them.

## Consequences

- Browser bundles lose acorn (116 KB raw) at once, and every unused contracts module.
- A screen added to either app loads with its route; the budget check fails the build when someone imports something heavy on the first screen.
- Fixing the API client, the retry rule or the locale rules happens once.
- `pnpm check` builds both apps (about two seconds each on an M-series laptop), which it did not before.
- A new contracts module must be added to both entries; the export-parity test says so when it is not.
- Not addressed here: the Studio's phosphor icons (each icon ships all six weights, 97 KB raw on the first screen). A parallel task is unifying the icon libraries; the budget will hold whatever it chooses to account.
