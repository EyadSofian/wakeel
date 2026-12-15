# Design review — p35-4 Pay first, then sign up (ADR-106 amendment 9)

Two surfaces: the new page `/billing/welcome`, where Polar sends someone who paid from the public pricing page, and a Payments card in Settings → Billing.

Shots:
- `apps/studio/tests/billing-welcome-shots.spec.ts`: 21 shots on the auth shell sizes (1440, 1280, 390) and 2 desktop-only shots that end on the billing page, each in light and dark. That is 134 PNGs.
- `apps/studio/tests/billing-shots.spec.ts`: 8 new Payments shots at 1440 and 1280, light and dark (32 PNGs). The `billing-polar*` and `billing-checkout-done` baselines were also updated, because they now show the Payments card.

| Screen id | What it shows | States |
|---|---|---|
| `billing-welcome-signed-out` | Paid, no session: "Payment received", "Create an account" and "Sign in", both with `?redirect=/billing/welcome` | default, rtl |
| `billing-welcome-loading` | The claim has not answered | default |
| `billing-welcome-error` | The claim read failed (after the query's retries): problem title and fix, "Try again" | default, rtl |
| `billing-welcome-waiting` | `waiting`: "Confirming your payment…", polls every 3 s | default, rtl |
| `billing-welcome-late` | 2 minutes on the fake clock without Polar: warning with contact@wakeelk.org, "Check again" | default, rtl |
| `billing-welcome-ready` | `ready`, 2 owned workspaces and 1 builder workspace. Nothing is chosen, "Start my plan" is off, and the page says only owned workspaces are listed | default, rtl |
| `billing-welcome-ready-chosen` | The long-named workspace chosen | default |
| `billing-welcome-ready-one` | 1 owned workspace, already chosen | default, rtl |
| `billing-welcome-ready-none` | 0 workspaces: the name and address form directly | default, rtl |
| `billing-welcome-ready-new` | "Create a new workspace" chosen next to existing ones, with a name typed (Arabic and English mixed in `rtl`) | default, rtl |
| `billing-welcome-claim-error` | `billing_claim_taken` after "Start my plan": title and fix above the button | default, rtl |
| `billing-welcome-none` | `none`: "We could not find a purchase in this browser" with the contact address | default, rtl |
| `billing-welcome-claimed` | `claimed`: straight to `/w/<id>/settings/billing` (URL asserted) | default |
| `billing-welcome-started` | "Start my plan" on the only workspace leads to the claim POST and then the billing page (URL asserted) | default |
| `billing-payments` | Polar plan, 5 orders: pending, paid, partially refunded, refunded, paid | default, rtl |
| `billing-payments-empty` | Polar plan, no orders: "No payments yet" | default, rtl |
| `billing-payments-loading` | Orders not answered: the table's shape | default |
| `billing-payments-error` | Orders read failed: problem title and fix | default |
| `billing-invoice-pending` | `billing_invoice_pending` on "Download invoice": the fix on its own row under that order | default, rtl |

Mock data:
- `apps/studio/tests/billing-fixtures.ts` (`orders`, `mockWelcome`).
- Arabic and code-switched workspace names ("الواحة للجملة Wholesale").
- Arabic order descriptions with English plan names ("باقة الأعمال (Business) — شهري").
- A typed workspace name "مطاعم الشام Express".

## Pass 1

PNGs opened:
- `billing-welcome-signed-out/default-light-1440`
- `billing-welcome-ready/default-light-1440`
- `billing-welcome-ready-chosen/default-dark-1280`
- `billing-welcome-claim-error/rtl-light-1440`
- `billing-welcome-waiting/default-light-1280`
- `billing-welcome-late/rtl-dark-390`
- `billing-welcome-ready-new/rtl-light-390`
- `billing-welcome-none/default-dark-390`
- `billing-welcome-error/default-light-1440`
- `billing-payments/default-light-1280`
- `billing-invoice-pending/rtl-dark-1440`
- `billing-polar-ending/default-light-1440` (zoomed into the table corner)

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | Accent appears on the one primary button per view, the chosen option's border and radio, and the active Billing tab. |
| 2 | Gradient, glow, blur | fail | The Payments table used the bare `Table`, whose `wk-panel` carries a glass `backdrop-filter`. It left a stray red pixel outside the rounded corner (`billing-polar-ending/default-light-1440`, zoomed). |
| 3 | Status colour only for status | pass | Success on "Paid", warning on "Pending" and the late banner, neutral on refunds, error only on problems. |
| 4 | Dark hierarchy | pass | `billing-welcome-ready-chosen/default-dark-1280`: option cards sit on the canvas with hairlines, and the chosen card reads by its border. |
| 5 | Weights and sizes, caps | pass | Auth heading and subtitle tokens, body for option names, small for slugs and help. No caps. |
| 6 | Sentence case | pass | "Create an account", "Start my plan", "Download invoice", "Partially refunded". |
| 7 | Truncation, overlap | pass | "Oasis Wholesale and Distribution Partners" fits at 1280 and wraps nowhere. Slugs truncate in their own line. |
| 8 | Radii | pass | Options use the control-card radius and buttons the control radius. |
| 9 | Shadow on non-floating | fail | Same as 2: `wk-panel` adds `--shadow-node` to a table that does not float. |
| 10 | 4 px grid, equal spacing | pass | Form gap tokens (`gap-4`/`gap-6`). Option padding is `px-6 py-5`. |
| 11 | Grid of identical cards | pass | Workspaces are a vertical radio list, not a grid. A list reads names best, and the choice is one of a few. |
| 12 | One icon set | pass | lucide only (`Download`, `Receipt`, `LoaderCircle`) at `size-icon`. |
| 13 | Selection and primary action in one second | pass | The chosen option has an accent border and a filled radio. "Start my plan" is the only primary. |
| 14 | Meaningless space, cramped | fail | `billing-welcome-waiting`: a full-width grey skeleton bar under the subtitle looked like an empty field and promised content that never comes. |
| 15 | RTL fixtures | fail | `billing-welcome-error/rtl`: the problem fix stayed English. The fixture's fix sentence did not match the contract template, so `localiseProblem` kept the English. |
| 16 | Names, buttons, errors | pass | `billing-welcome-claim-error/rtl-light-1440`: the Arabic `billing_claim_taken` title and fix sit above "بدء باقتي". The invoice error sits under the order that was pressed. |
| 17 | Empty, loading, error designed | fail | `billing-welcome-error/default-light-1440` showed "Checking your purchase". The shot was taken before React Query's retries ended, so the error state was never actually reviewed. |
| 18 | Focus ring | pass | Native radios and inputs keep the global focus ring (the input halo is visible in `ready-new/rtl-light-390`). |
| 19 | What looks unconsidered | fail | Same as 14. Also, the welcome-page shots that end on the billing page would have shot the old Payments look, so the payments fix had to be re-checked there. |

Fixes made:
1. Payments is now a `Card` with its own title and a `Receipt` icon. It is `flush` when it holds a table, so `wk-card--flush` turns off the panel's glass, shadow and border, as the agent secrets table does. It keeps padding for the empty and error states. The loading skeleton keeps the table as a direct child of the card body, so the same rule applies, and the card is `aria-busy`.
2. The waiting state replaces the skeleton bar with a status line: a `LoaderCircle` spinning with the existing `wk-spin` class (stopped under reduced motion) and "Waiting for Polar to confirm the payment" (`role="status"`).
3. The welcome fixture's 500 now uses the contract's `internal_error` fix text, as the api writes it, so the Arabic interface translates it.
4. The error shot waits for the alert (up to 15 s) before shooting.

## Pass 2

All 264 billing shots were regenerated. PNGs opened:
- `billing-invoice-pending/default-light-1280`
- `billing-payments-empty/rtl-dark-1440`
- `billing-payments-loading/default-dark-1280`
- `billing-welcome-waiting/rtl-light-1440`
- `billing-welcome-error/rtl-dark-1280`
- `billing-welcome-error/rtl-light-390`
- `billing-welcome-ready-none/default-light-1280`
- `billing-welcome-signed-out/rtl-light-390`
- `billing-welcome-started/default-dark-1280`

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | Unchanged from pass 1. The waiting spinner is `text-tertiary`, not accent. |
| 2 | Gradient, glow, blur | pass | The Payments card is a plain `wk-card`, and the table inside is flush with no backdrop filter. No stray pixel at the corners. |
| 3 | Status colour only for status | pass | `billing-payments-*`: badges as in pass 1. The empty and loading states use no colour. |
| 4 | Dark hierarchy | pass | `billing-payments-loading/default-dark-1280`: the card on the canvas, header row and skeleton rows one step down, and the ink tile inverted like "Current plan". |
| 5 | Weights and sizes, caps | pass | The card title matches "Current plan". Table headers are small and secondary. |
| 6 | Sentence case | pass | Unchanged. |
| 7 | Truncation, overlap | pass | `billing-invoice-pending/rtl-dark-1440`: "$200" over "استُرد $50" stays in order (U+2066/2069 isolate, `dir="ltr"` figure), and mixed descriptions read right to left. |
| 8 | Radii | pass | The Payments card has the widget radius like "Current plan", and the flush table follows it. |
| 9 | Shadow on non-floating | pass | No shadow on the table or the options. Only the auth brand panel's own art casts one, which is unchanged. |
| 10 | 4 px grid, equal spacing | pass | The two billing cards stack with the page's `gap-7`. The welcome form, status line and banners use `gap-4`/`gap-6`. |
| 11 | Grid of identical cards | pass | Unchanged. |
| 12 | One icon set | pass | Unchanged. |
| 13 | Selection and primary action in one second | pass | `billing-welcome-ready-one`: the only workspace is preselected and "Start my plan" is live. With several, nothing is preselected and the help line says "Choose a workspace to continue." |
| 14 | Meaningless space, cramped | pass | `billing-welcome-waiting/rtl-light-1440`: heading, subtitle and one status line with a spinner. Nothing pretends to be a field. |
| 15 | RTL fixtures | pass | `billing-welcome-error/rtl-light-390` reads the Arabic internal-error fix with the request id isolated. Arabic names, Arabic and English descriptions and the typed Arabic and English workspace name all render right-aligned. |
| 16 | Names, buttons, errors | pass | "Create an account", "Sign in", "Start my plan", "Check again", "Download invoice", "Go to my workspaces": one verb each. Every problem shows a title and a fix. |
| 17 | Empty, loading, error designed | pass | Welcome: loading (two option-shaped skeletons), error with "Try again", none with a way out. Payments: empty card with what will appear, table-shaped loading, error banner. |
| 18 | Focus ring | pass | Unchanged. |
| 19 | What looks unconsidered | pass | One nit is left on purpose. In Arabic, a sentence that ends with an email shows the full stop on the left of the address. That is correct bidi for an RTL paragraph, and the shared `ProblemBanner` does the same on every error. |

Result: pass (all 19) on pass 2. A clean run against the baselines passed 264/264.

Motion: there is no new animation value. The spinner reuses `wk-spin` and `--run-loop` (already reviewed for the Architect), and it stops under reduced motion. `studio:motion` was not run.

## Quality gates

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise quality | 9 | Every `BillingClaim` state has a screen: none, waiting, late, ready with 0, 1 or many workspaces, claimed. Claim errors use the api's codes. `billing_claim_waiting` sends the page back to polling. Nothing is preselected when the buyer owns several workspaces, because a claim cannot be moved from here. |
| Best practices | 9 | Logic sits in `welcome-model.ts` and `billing-model.ts` (`orderStatus`, `showsPayments`) with table-driven tests. Responses are parsed with the contract schemas. Mutations go through `api()` (CSRF). The claim POST has no body because the HttpOnly cookie carries it. |
| Performance | 9 | The route is lazy. The claim polls only while waiting, every 3 s for 2 minutes. Orders are fetched only for a Polar plan and a reader with `workspace.update`. `pnpm bundle:budget`: Studio first load is 180.5 / 190 KB. |
| Security | 9 | Polar's redirect grants nothing: only `GET /v1/billing/claim` moves the page. Sign-in and sign-up get `redirect=/billing/welcome`, which goes through `safeRedirect`. Invoices open with `noopener` and the short-lived address is never stored. The owner check stays the api's (`billing.manage`). |
| DRY | 9 | Reuses `AuthLayout`, `ProblemBanner`, `useWorkspaces`, `useCreateWorkspace`, `slugFrom`, the new-workspace field strings, `formatMoney`, `planName`, `Card` and `Table`. |
| Clean code | 9 | Each phase is a small component. Doc comments say why: the cookie, the missing preselection, retries and the flush card. |
| Shareable / shared | 9 | `billingKeys.claim` and `billingKeys.orders`, `useBillingClaim`, `useClaimPurchase`, `useBillingOrders` and `useOrderInvoice` are exported for later surfaces. |

Not run here: `pnpm e2e` against a live stack with Polar sandbox keys.
