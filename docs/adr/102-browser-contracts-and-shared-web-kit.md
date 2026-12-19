# ADR-102: A browser entry for the contracts, route-level splitting with a size budget, and one web kit for Studio and Back Office

**Status:** accepted (2026-12-13). Eyad wrote "Approve both".
**Owner input:** Eyad's quality gates (`docs/quality-gates.md`, 2026-12-13): every page and module reaches 9/10 on Performance and DRY with evidence. An audit of `main` at 457f8860 scored both web apps 6.7.

**Changes:**
- `packages/contracts` gains a second public entry, `@wakeel/contracts/browser`, and declares itself free of import side effects.
- A new package, `packages/web` (`@wakeel/web`), joins the repository layout in `CLAUDE.md` §4: the browser runtime both web apps share (API client, query defaults, locale core).
- `packages/ui` gains presentational pieces both apps rebuilt on their own (screen states, the top bar's controls, the rail's folded state).
- `pnpm check` gains a bundle-size budget (`pnpm bundle:budget`), listed in `CLAUDE.md` §5.
- ADR-066's choice to keep the authentication screens in the Studio's entry is reversed (§2).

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

### 2. Route-level splitting, animation on demand, and a budget

- **Back Office routes.** Every screen is a `lazyRouteComponent`; once the administrator is known, the shell fetches the rest in idle time (`useIdleCallback`, shared with the Studio's frame), so moving between modules never waits. `useMe` moves to `api/session.ts`: the shell needs only it, and importing it from `queries.ts` brought every screen's response schemas, and zod, onto the first screen.
- **Studio routes.** The authentication screens and the security screen become lazy routes too. ADR-066 kept the authentication screens in the entry to save an anonymous visitor one round trip; that charged every signed-in reload for six screens, the channel marks and a Radix select it never shows. The first screen of every visit now costs the entry plus one route chunk, which signed-in visitors already paid. The QR encoder loads with the security screen. `useAgencies` moves to `api/queries.ts`, so the sidebar no longer imports the agency screen (the `INEFFECTIVE_DYNAMIC_IMPORT` warning is gone, and the budget check fails if one comes back).
- **Animation on demand.** Animated elements are `m` components inside a `MotionScope` (`@wakeel/ui`), a strict `LazyMotion` whose features (`domMax`, 33 KB gzip) are fetched once, the first time something that animates mounts. A scope at each app's root was measured and rejected: `LazyMotion` alone costs 11 KB on the first screen, so the scope sits in the components that animate (Dialog, Sheet, the transcript, the knowledge lists). Biome refuses importing `motion` itself from `motion/react` in app code.
- **The budget.** `tools/bundle-budget.ts` (`pnpm bundle:budget`, run by `pnpm check`) builds both apps, reads Vite's manifest and fails when a budget is exceeded or a module is both statically and dynamically imported. It prints a per-chunk table for before/after notes.

| Budget (gzip) | Studio | Back Office | Measured when set |
|---|---|---|---|
| First-load JS: the entry chunk plus every chunk it imports statically | ≤ 197 KB | ≤ 135 KB | 181.7 KB, 124.5 KB |
| Largest lazy chunk | ≤ 80 KB | ≤ 80 KB | 67.0 KB (`test-chat`: the canvas), 33.3 KB |
| CSS | ≤ 50 KB | ≤ 40 KB | 42.5 KB, 31.7 KB |

The budgets sit a few percent above the measurement so growth is noticed while it is small. Raising one is a design change and amends this ADR.

**Amendment, 2026-12-17 (Studio first load 190 → 196 KB).** The inbox, contacts, channels, deals, tasks and pipeline screens (ADR-112 to 115) add their English strings (about 2 KB gzip for the CRM, similar for the inbox) and about 2 KB of error texts to the entry, because English ships with the app. Measured 192.2 KB with both. The screens themselves are lazy routes and cost nothing here. The follow-up that brings the number down is to load a screen's English catalogue with its route, as Arabic already loads; the budget then returns to the new measurement.

**Amendment, 2026-12-19 (Studio first load 196 → 197 KB, Eyad's decision).** The grouped sidebar of ADR-125 puts two navigation levels, their group labels and Web chat's page rows in the entry, because every screen shows the sidebar. The web chat screen's own copy already loads with its route. The sidebar reuses icons already in the entry and drops the unused "This agent" label. Measured 196.2 KB. A lazy chunk for the sub-rows measured worse (196.6 KB), because of the dynamic-import preload code. Eyad chose to raise the budget by 1 KB rather than cut further.

**The Studio is above the 150 KB goal, and why.** Its first screen (the agents home, or sign-in) needs React DOM (62 KB), zod (25 KB: the router's search validation and the session queries parse with the contracts), TanStack Router (24 KB) and Query (10 KB): 124 KB before any Wakeelk code. On top: phosphor icons 16 KB (each icon ships all six weights), the two message catalogues 12 KB, the contracts error catalogue 5 KB, the shell and sidebar about 15 KB. What brings it down, in order:
1. one icon library: lucide icons cost about 0.5 KB each; the parallel Studio-polish task is unifying the icons (about −14 KB);
2. the shared screen states use the message catalogue instead of the contracts error catalogue (p33-1-3, about −5 KB);
3. lowering the budget to the new measurement each time.

Getting under 150 KB beyond that means taking zod or the router off the first screen, which is an architecture change this ADR does not propose.

### 3. One web kit

`packages/web` (`@wakeel/web`), browser-only, `sideEffects: false`; depends on `@wakeel/contracts/browser` and `@wakeel/ui`; React and TanStack Query are peers:

| Entry | What moves into it | Replaces |
|---|---|---|
| `@wakeel/web/api` | `ApiError` over the contracts `Problem` type, `api(method, path, body?, headers?)` with the CSRF header, `ifMatch(rev)`, `problemFrom(status, body)`, `networkProblem`, `isUnreachable`, `isCode`, `fieldErrors`, `csrfHeaders` | `apps/studio/src/api/client.ts`, `apps/back-office/src/api/client.ts` and the Back Office's own `Problem` interface |
| `@wakeel/web/query` | `createQueryClient()` and `shouldRetry`: a problem from the api below 500 is an answer and is not retried | the two `QueryClient` blocks in `main.tsx` |
| `@wakeel/web/i18n` | locale identity and persistence (`LOCALES`, `detectLocale`, `persistLocale`, `applyLocaleToDocument`, …), `interpolate`, and `createI18n(catalogues, { format? })` returning the provider and hooks typed by each app's message keys | both `i18n/locales.ts` and `i18n/provider.tsx` |
| `@wakeel/web/i18n-check` | `catalogueIssues(en, ar)`: missing or extra keys, empty messages, placeholders that differ, copy left in English, exclamation marks | the two apps' hand-written catalogue tests |
| `@wakeel/web/app-utilities` | `AppUtilities`: theme, language and the person's menu, taking each app's words, icons and menu entries | the Back Office's `Utilities` and the body of the Studio's `StudioUtilities` |

`AppUtilities` is here rather than in `packages/ui` because it binds the locale list to the ui controls; `packages/ui` stays free of app state.

**Problem documents are read field by field, not with the zod schema.** Both shells call the client on their first screen; parsing failures with `Problem.safeParse` put zod (25 KB gzip) back on the Back Office's first screen, which §2 had just taken it off. The api writes problem documents from that schema; what the client guards against is something else answering (a proxy's HTML, a gateway's JSON), and for that it keeps the HTTP status and shows a generic sentence. The Studio's streamed test chat uses the same `problemFrom`.

`createI18n`'s `format` option runs on a message before its placeholders are filled: the slot for the Studio's plural blocks, which the parallel Studio-polish task adds.

Presentational pieces go to `packages/ui` and take their words as props:

| Piece | Replaces |
|---|---|
| `LoadingCard`, `ProblemCard`, `EmptyCard` | the card markup in the Back Office's `shell/States.tsx`, which keeps only the binding to its catalogue; available to the Studio's screens |
| `createRail(storageKey)` returning `useRail(autoFold?)`, with `railCollapsed`, `toggleRail`, `crossAutoFold` | the Studio's `rail-state.ts` store and the Back Office's `useRailCollapsed`; the Studio keeps only `isWorkbench` |

Each app keeps its message catalogue, its routes and its queries. The two apps keep separate storage keys for the rail, as today; the locale key stays shared (`wakeel-studio-locale`) so a choice carries between them.

The Studio's router-level `NotFoundState` and `ErrorState` (whole-page states with a way out) stay in the Studio: they are a different pattern from the in-page cards, and the Back Office has no equivalent.

## Consequences

- Browser bundles lose acorn (116 KB raw) at once, and every unused contracts module.
- A screen added to either app loads with its route; the budget check fails the build when someone imports something heavy on the first screen.
- Fixing the API client, the retry rule or the locale rules happens once.
- `pnpm check` builds both apps (about two seconds each on an M-series laptop), which it did not before.
- An `m` element shows its initial state for the few milliseconds before motion's features first arrive on a page; after that, animation is as before.
- Anonymous visitors to the sign-in page wait one more round trip for the auth chunk; signed-in reloads download 47 KB gzip less.
- A new contracts module must be added to both entries; the export-parity test says so when it is not.
- Not addressed here: the Studio's phosphor icons (each icon ships all six weights, 16 KB gzip on the first screen). A parallel task is unifying the icon libraries; the budget then comes down to the new measurement.
