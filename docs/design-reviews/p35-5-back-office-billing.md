# Design review — p35-5 Back Office: demos and Polar payments

Three changes in the Back Office (`apps/back-office`):

1. **Subscriptions list.** A workspace on a trial reads as **Demo** (badge with the Lucide flask, so it is told apart from "No plan" without a second colour), shows when the demo ends as a date and as time left ("in 19 hours", "in 5 days", "Ended"), and carries **Extend demo** and **End demo** on its row. A segmented control (All · Demos · Active) sits above the filters and writes `?state=` into the address, so `/admin/subscriptions?state=trialing` lists every demo. A paid row says "Paid through Polar" under the plan and "Renews on …" or "Cancels on …" under Ends; an administrator's subscription says "No payment" and "Runs until …".
2. **Workspace page.** The subscription card gains "Payment" (Paid through Polar / Set by an administrator, no payment) and "At period end" (Renews on / Cancels on / Ended / Runs until). For a live Polar subscription, an info banner says admin changes are not sent to Polar. A new **Payments** card lists Polar orders (date, description, amount, refund, status, invoice number, Download link to `/v1/admin/workspaces/:id/billing/orders/:orderId/invoice.pdf`). `billing_not_configured` is an info banner, not an error. Extend demo / End demo use the same dialogs as the list.
3. **Overview.** "Trials running" now reads "Demos running". There is no paid-subscriber count to show beside it (see the report: `PlatformOverview` has no such field).

Shots: `apps/back-office/tests/shots.spec.ts`, light and dark, 1440 and 1280, run with `BACK_OFFICE_SHOTS_PORT=5937`.

| Screen id | What it shows | States |
|---|---|---|
| `subscriptions` | 7 rows: Polar renewing, Polar cancelling, admin suspended, two demos (19 hours and 5 days left, one Arabic name), lapsed, a long name | default, empty, loading, error, rtl |
| `subscriptions-demos` | `?state=trialing`: Demos pressed, State filter reads Demo | default, empty, rtl |
| `subscriptions-extend` | Extend demo dialog for Delta Foods: amount, days or hours, current end and new end | default, rtl |
| `subscriptions-end` | End demo dialog with a reason typed | default, rtl |
| `workspace` | Polar-paid workspace, top of the page | default, loading, error, rtl |
| `workspace-payments` | Scrolled to Payments: paid, partly refunded, refunded orders | default, rtl |
| `workspace-demo` | Running demo, no subscription: Extend demo, End demo, Payments empty | default, rtl |
| `workspace-payments-off` | `billing_not_configured`: quiet info banner | default, rtl |
| `workspace-payments-error` | Orders read fails (500 after retries): error banner inside the card, request id, Try again | default, rtl |
| `workspace-suspend`, `workspaces`, `overview` | Baselines refreshed for the copy and layout changes | existing states |

## Pass 1

PNGs opened: `subscriptions/default-light-1440`, `subscriptions/default-light-1280`, `subscriptions-extend/default-light-1280`, `workspace-payments/default-light-1280`, `workspace-demo/rtl-light-1440`, `workspace-payments-off/default-dark-1440`.

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | The only accent fills are "Extend demo" in its dialog (the dialog's primary) and the existing "Start a demo"; links are accent text on hover only. |
| 2 | No gradient, glow, decorative blur | pass | The dialog scrim blur is the shared Dialog's; nothing new adds one. |
| 3 | Status colour only for status | pass | Paid (success), Partly refunded and Pending (warning), Refunded and Demo neutral; "End demo" is the danger variant because it is destructive. |
| 4 | Dark keeps hierarchy | pass | `workspace-payments-off/default-dark-1440`: card, banner and table keep their surface steps. |
| 5 | Weights, sizes, no caps | pass | Only text-body/small/micro and font-medium; invoice numbers are data, not labels. |
| 6 | Sentence case | pass | "Extend demo", "End demo", "Paid through Polar", "At period end", "Invoice number". |
| 7 | Nothing clipped | **fail** | At 1280 the Subscriptions table ran past the card: "Extend demo" was cut and the "Open" column was off-screen (at 1440 too, "Open" showed only its first letter), because the long workspace name could not wrap. |
| 8 | Radii | pass | Shared Table, Card, Dialog and Button; the end-date summary is `rounded-md`. |
| 9 | Shadows | pass | None added. |
| 10 | 4 px grid, even spacing | **fail** | The end-date summary in the Extend dialog had padding but no edge, so on the dialog's surface it looked like stray indentation. |
| 11 | Table over cards | pass | Payments are a table in a card, like the Studio's billing page. |
| 12 | One icon set | pass | Lucide FlaskConical, Receipt, Download, CreditCard at 1.5 stroke. |
| 13 | Selection and primary in one second | pass | The pressed segment shows the current view; each dialog has one primary. |
| 14 | Meaningless space / cramped | **fail** | On the workspace page the Payments card sat between the subscription and the Extend demo / End demo row, so the demo's actions were a screen away from the demo they act on (`workspace-demo/rtl-light-1440`). |
| 15 | RTL | **fail** | `subscriptions/rtl-dark-1280`: the slug under each name sat at the column's far left (its `dir="ltr"` span aligned to its own start) once names could wrap. |
| 16 | Copy and errors | **fail** | (a) "Extended 1 times, by 24 hours in total" on a demo extended once. (b) The Grants note on the workspace page said payments "are listed on each workspace's page" while on that page. (c) The workspace-payments-off mock showed a Polar subscription on a platform without payments, which cannot happen. |
| 17 | Empty, loading, error, long content | **fail** | `workspace-payments-error`: the problem was a ProblemCard nested inside the Payments card (a card in a card). |
| 18 | Focus ring | pass | `subscriptions-extend`: the amount field has the focus ring and its text selected. |
| 19 | What would look unconsidered beside Linear | **fail** | The "Open" link column. With the demo actions it pushed every row past the card at 1280, and the workspace name is the natural link. |

Fixes made:
- 7, 19: the workspace name is now the row's link to its page (the "Open" column is gone), names wrap, and a demo's end date drops the year ("Dec 11, 11:00 AM"); "Set by an administrator" in the list became "No payment". The table fits at 1280 with both actions (`subscriptions/default-light-1280`, pass 2).
- 10: the summary has a hairline border.
- 14: Payments moved below the actions row, above Grants.
- 15: the slug is a `<bdi dir="ltr">` inside a normal span, so it sits under the name at the column's start in both directions.
- 16: "Extended once, by {hours} hours" for one extension; the Grants note now reads "A grant gives a plan without a payment. Payments through Polar are listed above."; the mock gives `ws_off` an administrator's subscription.
- 17: a failed read is an error Banner inside the card (title, fix, request id) with a compact "Try again" under it.

## Pass 2

PNGs opened: `subscriptions/default-light-1280`, `subscriptions/rtl-light-1440`, `subscriptions/rtl-dark-1280`, `subscriptions-demos/empty-dark-1280`, `subscriptions-extend/rtl-dark-1440`, `workspace-payments/rtl-dark-1280`, `workspace-payments-error/rtl-dark-1280`, `workspace-payments-error/default-light-1440`, `workspace-demo/default-dark-1280`, `overview/rtl-light-1280`.

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | Same as pass 1; no new accent. |
| 2 | No gradient, glow, decorative blur | pass | None added. |
| 3 | Status colour only for status | pass | Error banner red only for the failed read; info banners neutral. |
| 4 | Dark keeps hierarchy | pass | `subscriptions-extend/rtl-dark-1440`: summary box, fields and dialog surface are distinct steps. |
| 5 | Weights, sizes, no caps | pass | Unchanged. |
| 6 | Sentence case | pass | Unchanged. |
| 7 | Nothing clipped | pass | `subscriptions/default-light-1280`: "Extend demo" and "End demo" sit inside the card; the long name wraps to two lines. |
| 8 | Radii | pass | Unchanged. |
| 9 | Shadows | pass | Unchanged. |
| 10 | 4 px grid, even spacing | pass | The summary reads as one bordered block under the fields. |
| 11 | Table over cards | pass | Unchanged. |
| 12 | One icon set | pass | Unchanged; the error banner uses the shared Banner icon. |
| 13 | Selection and primary in one second | pass | `subscriptions-demos/empty-dark-1280`: Demos pressed and the State filter reads Demo. |
| 14 | Meaningless space / cramped | pass | `workspace-demo/default-dark-1280`: Extend demo / End demo directly under the subscription card, then Payments. The empty Payments card's height comes from the shared EmptyState padding. |
| 15 | RTL | pass | `subscriptions/rtl-light-1440`: slugs under names at the right; dates "11 ديسمبر، 11:00 ص" over "خلال 19 ساعة"; actions at the row's end. `workspace-payments/rtl-dark-1280`: amounts LTR, "استُرد $100" isolated, Download at the end. |
| 16 | Copy and errors | pass | The error banner shows the api's title, fix and request id; payments-off says what is true and that nothing needs fixing. |
| 17 | Empty, loading, error, long content | pass | List empty/loading/error shot; demos empty shot; Payments empty, off and error shot; long name wraps. The Payments card's own skeleton is not shot (see "Not covered"). |
| 18 | Focus ring | pass | Unchanged from pass 1. |
| 19 | What would look unconsidered | pass | The English problem text in the Arabic error shot comes from the mock api, as the api's problem documents do; nothing on this screen is the screen's own fault. |

Result: pass (all 19) on pass 2.

## Not covered

- The Payments card's skeleton (loading while the rest of the page has answered) has no shot; the mock cannot hold one request open while the page waits for network idle.
- The step-up code dialog over Extend demo or End demo is not shot; it is the shared gate already shot as `step-up` on the user screen.
- No motion recording: nothing here adds motion beyond the shared Dialog.

## Addendum: paying subscribers on the Overview

A sixth figure, "Paying subscribers", joined the Overview (live subscriptions paid through Polar). Re-shot `overview` (20 shots). First pass at 1280: the sixth tile fell onto a row of its own (fail, check 5 alignment). Fixed with a Back Office grid of three per row below 1400 px and six above; second pass: 1280 shows two even rows of three in English and Arabic, 1440 one row of six.
