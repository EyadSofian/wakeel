# Design review — p35-1 Settings → Billing (ADR-106)

Screens (`apps/studio/tests/billing-shots.spec.ts`, 23 shots × light + dark × 1440, 1280 = 92 PNGs):

| Screen id | What it shows | States |
|---|---|---|
| `billing` | Owner, payments on, nothing paid yet | default, empty (no plans on sale), loading, error, rtl |
| `billing-focus` | Keyboard focus on "Choose Business" | default |
| `billing-yearly` | Yearly toggle: a saving, a plan sold monthly only, a yearly quote with "Contact sales" | default, rtl |
| `billing-viewer` | A viewer: plans visible, buttons off, who can pay | default, rtl |
| `billing-not-configured` | `configured: false`: buttons off, the note and the contact address | default, rtl |
| `billing-polar` | Paid through Polar: plan, renewal, "Manage billing", no buy buttons | default, rtl |
| `billing-polar-ending` | Cancelled in Polar's portal: "Ends on …" | default |
| `billing-manual` | Plan set in the Back Office (provider null): shown, "Current plan" badge, buying still allowed | default, rtl |
| `billing-checkout-waiting` | Back from Polar, webhook not in yet: calm wait, buying paused | default, rtl |
| `billing-checkout-done` | Back from Polar, api says Polar: success, `?checkout` dropped from the address | default |
| `billing-checkout-late` | A minute (fake clock) without the webhook: warning with the contact address, param dropped | default |
| `billing-checkout-failed` | `billing_provider_failed` on "Choose Business": title and fix beside that button, English and Arabic | default, rtl |

Mock data: `apps/studio/tests/billing-fixtures.ts` (Arabic and code-switched plan names and descriptions for `rtl`, a quota per scenario so the frame names the same plan).

## Pass 1

PNGs opened: `billing/default-light-1440`, `billing-yearly/rtl-light-1440`, `billing-polar/default-light-1440`, `billing-viewer/rtl-light-1440`, `billing-checkout-failed/rtl-light-1440`.

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | fail | "Save 5%" was drawn in `text-accent-text` (decoration, not a link or selection); I also gave the current plan card an `border-accent-border` that did not even render. |
| 2 | Gradient, glow, blur | pass | Flat cards and banners only; nothing decorative. |
| 3 | Status colour only for status | pass | Green only on the "Active" badge; red only on the error banner. |
| 4 | Dark hierarchy | pass | Not shot in pass 1 at full set; checked in pass 2. |
| 5 | Weights and sizes, caps | pass | Title, heading, stat and body tokens; no caps. |
| 6 | Sentence case | pass | "Current plan", "Choose Business", "Manage billing". |
| 7 | Truncation, overlap | fail | In Arabic the price rendered "$US 4,560": `ar` number format plus bidi reordered the currency. |
| 8 | Radii | pass | Cards use the widget radius, buttons the control radius. |
| 9 | Shadow on non-floating | pass | None added. |
| 10 | 4 px grid, equal spacing | fail | Prices sat at different heights across the three cards because the one-line Starter description pushed it up; monthly cards also kept an empty reserved line under the price. |
| 11 | Grid of identical cards | pass | Three plans side by side is a comparison the reader makes across columns (price, limits); a table would hide the per-plan call to action. Kept at three columns. |
| 12 | One icon set | pass | lucide `CreditCard`, `Check` at 1.5 stroke, `size-icon`. |
| 13 | Selection and primary action in one second | pass | Polar state: one accent "Manage billing"; buy state: the period toggle shows the pressed option and every plan has one button. |
| 14 | Meaningless space, cramped | fail | `billing/empty`: the period toggle stayed with nothing to toggle, and "Choose a plan below" pointed at nothing. |
| 15 | RTL fixtures | fail | Same as 7: money reordered. Names, descriptions with `WhatsApp` / `evaluations`, limits and the Arabic error read correctly. |
| 16 | Names, buttons, errors | fail | A failed checkout's error showed above the plans, away from the button pressed (off-screen after scrolling at 720). Viewer and not-configured both said "Choose a plan below to pay online" though they cannot. |
| 17 | Empty, loading, error designed | fail | Loading was the generic `LoadingCard`, not the screen's shape. |
| 18 | Focus ring | pass | Not in pass 1; `billing-focus` added for pass 2. |
| 19 | What looks unconsidered | fail | The waiting and late states left the buy buttons live: a buyer could pay twice before the webhook arrives. Also the frame said "Agency plan" while the screen said "No paid plan yet" (fixture). |

Fixes made:
1. "Save 5%" is secondary text; the unused accent border is removed; "Current plan" is a neutral badge.
2. Money is formatted `en-US` in every language (`formatMoney`, the same "$200" the public site and Polar show) inside `dir="ltr"`, and isolated (U+2066/2069) inside the yearly sentence.
3. Card order is name, price, description, limits, button, so names and prices line up across cards; the empty reserved line is gone.
4. The period toggle hides when no plans are on sale; the current-plan line reads "This workspace does not pay online for a plan yet." for non-owners, when payments are off, when nothing is on sale, and while a return from Polar is unconfirmed.
5. A failed checkout shows its title and fix inside the plan card, above the button that was pressed.
6. Loading draws the current-plan card (with its title) and three plan card skeletons.
7. Buying pauses (`buyingPaused`) while waiting or late after Polar's redirect, and the late text says why.
8. The fixtures answer `/quota` per scenario, so the frame's plan matches the screen.

## Pass 2

All 92 PNGs regenerated; opened: `billing/default-dark-1280`, `billing/loading-dark-1440`, `billing/error-light-1440`, `billing/empty-light-1440`, `billing-focus/default-light-1280`, `billing-yearly/rtl-light-1440`, `billing-yearly/default-light-1280`, `billing-viewer/default-light-1280`, `billing-not-configured/default-dark-1440`, `billing-polar-ending/default-dark-1280`, `billing-manual/default-light-1440`, `billing-checkout-waiting/rtl-dark-1440`, `billing-checkout-done/default-light-1440`, `billing-checkout-late/default-light-1440`, `billing-checkout-failed/default-light-1440`.

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | Accent appears only on the active "Billing" tab, the focus ring and the single primary "Manage billing" (`billing-polar`); plan buttons are secondary. |
| 2 | Gradient, glow, blur | pass | None in any shot, light or dark. |
| 3 | Status colour only for status | pass | Success green on "Active" and the "plan is active" banner, warning on the late banner, error on the failed checkout; info banners are neutral. |
| 4 | Dark hierarchy | pass | `billing/default-dark-1280`: card surfaces sit above the canvas, the ink tile inverts to a light tile, secondary text stays one step down from the price. |
| 5 | Weights and sizes, caps | pass | Plan name title, price stat, "/ month" body secondary, limits body; no all-caps or letter-spacing. |
| 6 | Sentence case | pass | Every label and button, e.g. "Sold monthly only", "Contact sales", "Only an owner can change the plan". |
| 7 | Truncation, overlap | pass | `billing-yearly/rtl-light-1440` reads "$4,560 / سنويًا" and "$380 شهريًا، تُدفع سنويًا"; long descriptions wrap at 1280 without clipping. |
| 8 | Radii | pass | Unchanged from pass 1. |
| 9 | Shadow on non-floating | pass | None. |
| 10 | 4 px grid, equal spacing | pass | Names and prices align across the three cards (`billing-manual/default-light-1440`); buttons pin to the card bottom; gaps are `gap-2/3/6/7` tokens. |
| 11 | Grid of identical cards | pass | Same reasoning as pass 1; the loading state mirrors it so the layout does not jump. |
| 12 | One icon set | pass | Unchanged. |
| 13 | Selection and primary action in one second | pass | Pressed period has the filled segment (`billing-manual` shows "Yearly" pressed for a yearly plan, with "Current plan" on Starter). |
| 14 | Meaningless space, cramped | pass | `billing/empty-light-1440`: no toggle, one empty card with what to do; buttons are full-width controls, not mis-clickable. |
| 15 | RTL fixtures | pass | Arabic plan names, code-switched descriptions ("WhatsApp", "evaluations"), plural limits and the Arabic `billing_provider_failed` text render right-aligned in `billing-*/rtl-*`. |
| 16 | Names, buttons, errors | pass | `billing-checkout-failed`: "The payment provider did not answer / Nothing was charged. Try again in a minute." beside "Choose Business"; one verb per button. |
| 17 | Empty, loading, error designed | pass | Loading keeps the screen's shape (`billing/loading-dark-1440`); empty says what to do; error is the api's title and fix. |
| 18 | Focus ring | pass | `billing-focus/default-light-1280`: 2 px accent ring with offset on "Choose Business". |
| 19 | What looks unconsidered | pass | Remaining nit, left on purpose: the Settings header copy ("…and the models its bots use") predates Billing and Audit log; changing it would move every settings baseline, so it is out of this task's scope. |

Result: pass (all 19) on pass 2. Baselines: `apps/studio/tests/__baselines__/billing*.png` (92). A second run against them passed 92/92, including the polling and fake-clock states.

Motion: no new animation. The page uses the shared segment control and buttons; nothing was added to `motion.ts`, so `studio:motion` was not run for this screen.

## Quality gates

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | 9 | Every api answer has a state: unpaid, admin-set, Polar, ending, cancelled (`periodLine`), payments off, not an owner, waiting, late, done, failed; buying pauses after a checkout so nobody pays twice. |
| Best Practices | 9 | Logic in `billing-model.ts` with 23 table-driven unit tests (fixed times, no real clock); responses parsed with the contract's zod schemas; mutations through the shared `api()` helper (CSRF header). |
| Performance | 9 | Lazy route chunk, preloaded with the other screens; polling only while waiting, every 3 s, for at most a minute; `pnpm bundle:budget` passes (Studio first load 179.6 / 190 KB). |
| Security | 9 | Nothing granted on the redirect: only `provider: "polar"` from the api ends the wait; Polar opened with `location.assign`, never framed; owner check is the api's `billing.manage`, the UI only mirrors it. |
| DRY | 9 | Reuses `usePublicPlans`, `SettingsLayout`, `ProblemBanner` (localised problem text), `Card`, segment control, plan limit strings from the home plan card. |
| Clean Code | 9 | Pure model functions with doc comments; screen split into skeleton, notice, current plan, plans and plan card. |
| Shareable / Shared | 9 | `formatMoney`, `priceView` and the checkout phase are exported from the model for any later billing surface. |

Not run here: `pnpm e2e` against a live stack with real Polar sandbox keys.
