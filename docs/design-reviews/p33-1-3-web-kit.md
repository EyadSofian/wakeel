# Design review: p33-1-3, one web kit for the Studio and the Back Office (ADR-102 §3)

**Request:** the DRY half of the 2026-12-13 audit: one shared home for the API client with the contracts `Problem` type, the i18n provider and locale helpers, the screen states, the top bar's controls, the rail's folded state and the query-client defaults; delete the copies in both apps, and move the tests with the code.

## What moved where

| Was (Studio / Back Office) | Now | Notes |
|---|---|---|
| `api/client.ts` ×2 (the Back Office with its own `Problem` interface and `api.get/post/put/del`) | `@wakeel/web/api` | One `api(method, path, body?, headers?)`, `ifMatch(rev)`, `problemFrom`, `isUnreachable`, `isCode`, `fieldErrors`, `csrfHeaders`, `networkProblem`. The Back Office's 30 call sites now use the Studio's call style; `Problem` is the contracts type in both. |
| Two `QueryClient` blocks in `main.tsx` | `@wakeel/web/query` (`createQueryClient`, `shouldRetry`) | Same rule: an api answer below 500 is not retried. |
| `i18n/provider.tsx` ×2 (byte-identical), `i18n/locales.ts` ×2 (differing by a comment) | `@wakeel/web/i18n` (`LocaleProvider`, `useLocaleOf`, `interpolate`, the locale rules) | Each app's `i18n/index.ts` binds `useLocale`/`useT` to its own `MessageKey` and exports its `CATALOGUES`. A `format` option is the slot for the Studio's plural blocks (Studio-polish task). |
| Two catalogue test files with overlapping rules | `@wakeel/web/i18n-check` (`catalogueIssues`) | Each app's catalogue test is one call; the Back Office's shouted-label rule now covers the Studio too (it allows `API`, `HTTP`, `MCP`). |
| Back Office `Utilities` and Studio `StudioUtilities` (same three controls, built twice) | `@wakeel/web/app-utilities` (`AppUtilities`) | Each app passes its words, icons and menu entries. |
| Studio `rail-state.ts` store and Back Office `useRailCollapsed` | `@wakeel/ui` (`useRail(storageKey, autoFold)`, `railCollapsed`, `toggleRail`, `crossAutoFold`) | The Studio keeps `isWorkbench`; storage keys unchanged (`wakeel-studio-sidebar`, `wakeel-admin-sidebar`). |
| Back Office `shell/States.tsx` card markup | `@wakeel/ui` (`LoadingCard`, `ProblemCard`, `EmptyCard`) | The Back Office file keeps only the binding to its catalogue. |

**Totals:** the apps lose 1,195 lines and gain 242; the packages gain 1,153, of which about 560 are tests.

**Changed behaviour, on purpose:**
- A failed response's problem document is read field by field (`problemFrom`), not with `Problem.safeParse` (ADR-102 §3): with the zod parse the Back Office's first screen would get zod (25 KB gzip) back. The HTTP status now always wins over the body's, and a proxy's HTML keeps its status instead of becoming "status 0".
- The Studio's streamed test chat uses the same `problemFrom` instead of its own zod parse.
- The Back Office shows its own translated "That did not load" when the api could not be reached, instead of an English sentence the client made up.

**Kept apart, on purpose:** the Studio's router-level `NotFoundState`/`ErrorState` (whole-page states with a way out, no Back Office equivalent); the Studio's `ProblemBanner` (a banner above content, a different pattern from the card).

**Doc corrections:** the Studio's `index.html` comment now names `packages/web/src/i18n/locales.ts` as the other reader of the locale key.

## Tests (moved with the code, and new)

- `packages/web/test/locales.test.ts`: the Studio's locale tests (detection, storage that throws, interpolation), moved; the Arabic interpolation case now uses its own Arabic string.
- `packages/web/test/api.test.ts`, 19: headers, CSRF, `If-Match`, 204 and empty bodies, problem documents, network failure, HTML answers (502 and a 200), field errors, revision conflicts, status-to-code fallbacks, Arabic problem text passed through.
- `packages/web/test/query.test.ts`: no retry for 400–422, two retries for 5xx, network and unknown errors; the client's defaults.
- `packages/web/test/i18n.test.ts`: English and Arabic rendering with locale-formatted numbers, the `format` hook, the outside-provider error, and every `catalogueIssues` rule.
- `packages/ui/test/rail.test.ts`: the Studio's fold-and-visit tests, moved.
- Totals: `packages/web` 63, `packages/ui` 233, Studio 196, Back Office 22 (its per-key catalogue cases are now one shared check), demo 63.

## Measurements

| First-load JS (gzip) | After p33-1-2 | After this PR |
|---|---:|---:|
| Studio | 181.7 KB | 182.7 KB |
| Back Office | 124.5 KB | 125.2 KB |

`problemFrom` and `AppUtilities` cost about 1 KB; zod stays off the Back Office's first screen (source-map attribution: no zod in its first-load chunks). Budgets unchanged and passing.

## Screens

Nothing is meant to look different. Studio shots, the Studio motion review and Back Office shots were run on private ports; results in the PR description.

## Seven gates

## Shared web kit
- Scope: both apps' API client, query defaults, locale machinery, catalogue checks, top-bar controls, rail state and screen-state cards.
- What was changed: a new package, `@wakeel/web`, and three additions to `@wakeel/ui`; both apps rewired; six app files deleted.
- Dead code removed: two API clients, two providers, two locale files, the Back Office's `Problem` interface, its rail store and its utilities composition.
- Shared code/components improved: everything in the table above.
- Functional fixes: problem documents keep their HTTP status; the Back Office's unreachable message is translated; the Studio's catalogue now gets the shouted-label check.
- Security checks: the CSRF header is still sent on every non-GET request and never on GET (tested); requests stay same-origin with `credentials: "same-origin"`; no client-side permission decision was added; the Back Office gate (`useMe`) is unchanged.
- Performance checks: +1 KB gzip per app, budgets passing, zod kept off the Back Office's first screen.
- Notes: Studio copy that is still hard-coded English in `create.ts` and `TableGrid.tsx` (problem titles the client makes up) belongs to the Studio-polish task.

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | 9 | One client with one error model across both apps; behaviour pinned by 63 tests including proxy and offline cases. |
| Best Practices | 9 | No component or hook factories (Biome's rule); typed message keys per app over one context; the problem type comes from the contracts. |
| Performance | 9 | Neutral (+1 KB); the parse choice is measured and recorded in ADR-102. |
| Security | 9 | CSRF and same-origin behaviour unchanged and now tested in one place. |
| DRY | 9 | Every duplicate the audit named is gone or reduced to a binding of words; apps −953 net lines. |
| Clean Code | 9 | Each app's `i18n/index.ts` is 15 lines; `States.tsx` and `Utilities.tsx` hold words, not markup. |
| Shareable / Shared | 9 | Studio and Back Office now share the client, the locale core, the top bar, the rail and the cards. |

Verdict: PASS.
