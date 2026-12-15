# Design review: p32-5 the public pricing page and the Studio plan card read the catalogue (ADR-098 §3)

This PR changes where the numbers come from, not how anything looks. So the review checks that nothing visible moved, and that the live path behaves.

## Evidence

| Surface | Check | Result |
|---|---|---|
| Public pricing sheet | `tests/.shots/pricing-sheet-1440.png`, `pricing-annual-390.png` (site e2e) | Same layout, figures and copy as before. The sheet renders from the seeded catalogue. |
| Public pricing sheet | e2e: a catalogue answer with Starter at $250 and 12,000 turns | The sheet shows $250 and 12,000. Annual reads "$2,700 a year, you save $300." and the toggle says 10%. Plans the catalogue does not publish are not shown. |
| Public pricing sheet | e2e: the api cannot be reached | The seeded $200, $400 and $600 stay. Nothing is shown to the visitor. |
| Public pricing sheet | e2e: live prices arrive after the page has rendered | The sheet's height is identical before and after: no layout shift. The price label reserves two lines, and figures use tabular numerals. |
| Whole site | e2e crawl of all 88 pages at 320, 390 and 1440 | No console errors, one h1 per page, no overflow (22 of 22 site tests). |
| Arabic site | existing `/ar/pricing/` e2e | Passes. Arabic plan names stay the site's own words. |
| Studio home plan card | `agents-home` shots: default, empty, loading, error and RTL, light and dark, 1440 and 1280 | All 20 match their baselines. The card reads its name and chips from `/v1/plans` and its limits from the workspace's quota. |

## Checklist (design system §8)

Questions 1–14 and 17–18 are unchanged from the screens' last reviews. No component, token, spacing, icon or state was added, and every baseline above still matches.
- 15 (RTL): Pass. The Arabic pricing page and the Studio RTL home are unchanged.
- 16 (copy): Pass. The annual toggle's saving is now computed ("save 10%") instead of the fixed "save 5%"; it shows the seeded 5% until the catalogue says otherwise.
- 19: Pass. Nothing visible changed. The risk was layout shift from a late price, and the e2e above measures it.

## Quality gates

## Live pricing (public site, Studio card)
- Scope: `apps/marketing/src/content/{live-plans,plan-view,plans,pricing}.ts`, `PricingPlans.tsx`, `pages/Pricing.tsx`, the vite proxy; `apps/studio/src/agents/home-model.ts`, `AgentsHome.tsx`, `api/queries.ts`; `packages/contracts/src/plan-catalog.ts`.
- What was changed:
  - The site fetches `/v1/plans` once per page over the pre-rendered seeded catalogue, and the figures update in place if the answer differs.
  - Words stay in the site's content, keyed by plan key; numbers, order and the set of plans come from the catalogue.
  - The Studio plan card takes its name and capabilities from `/v1/plans` and its limits from the workspace's exact version (quota).
- Dead code removed: the three hand-typed `usd(200/400/600)` prices and the hand-typed allowance numbers in `plans.ts`. `PLAN_CATALOG_V1` is no longer read by any screen. It is now the seed's reference and the site's fallback only, in a zod-free module.
- Shared code/components improved:
  - One fetch per page, shared by the sheet and the comparison table.
  - `formatUsd` now delegates to `formatMoney`.
  - `featuresOf` moved next to the plan view.
- Functional fixes: the annual saving shown is the catalogue's real saving, not an assumed 5%.
- Security checks:
  - The site reads a public endpoint on its own origin, so CORS does not change.
  - The answer is checked against the contract before use. Ten malformed fixtures are refused, and a test proves the hand check agrees with zod on all of them.
  - Nothing is rendered as HTML.
- Performance checks:
  - zod is kept out of the site bundle: the response check is about 40 lines, and the fallback data module imports nothing.
  - One request per page, with a 4-second cap; the API answer is cacheable for 60 seconds.
  - The Studio query has a 5-minute stale time.
- Notes:
  - Prices quoted in prose (pricing FAQ, the page description) are pre-rendered from the seed, and a test ties them to it. A newly published price updates the sheet at once; the prose changes with the next site deploy.
  - Add-on prices are not in the catalogue and stay in the site's copy.

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | 9 | Fallback, timeout, no hydration mismatch, no layout shift (measured). Unknown plans render; unpublished ones hide. |
| Best Practices | 9 | The SSR first render equals the fallback, and the live list is applied in an effect. The contract agreement is tested. The api and site stay same-origin. |
| Performance | 9 | No zod in the site bundle, one request per page, cache headers on the api. |
| Security | 9 | Same origin, a validated answer, text only. |
| DRY | 9 | The hand-typed prices are gone; one source (the catalogue) and one fallback (the seed). |
| Clean Code | 9 | Words and numbers are separated by module, with each module's role documented. |
| Shareable / Shared | 9 | `SEEDED_CATALOG` is shared by the contracts, the seed test and the site. The Studio uses `PublicPlansResponse` from contracts. |

Verdict: PASS.
