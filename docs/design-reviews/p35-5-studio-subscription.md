# Design review — p35-5 Studio: subscription and invoices (ADR-106 amendment 10)

Owner's ask (Eyad, 2026-12-14): a customer reaches their subscription from their own menu, sees every
payment and whether it is paid, sees whether the plan is active, and downloads a Wakeelk invoice PDF
right after paying and any time later.

What changed on screen:

- The person's menu (top bar avatar) has "Subscription and invoices" / "الاشتراك والفواتير" after
  "Account security". It opens `/w/<current>/settings/billing`; outside a workspace, the first one;
  with no workspace the entry is left out (`shell/account-billing.ts`).
- Current plan card: one badge says the state plainly — Active, Cancels on <date>, Ended, Suspended
  (`planState`). The line under it: "Renews on …", "Does not renew", "Ended on …", "Runs until …".
- Payments: each paid row's main action is "Download invoice", an `<a href download>` to the api's
  same-origin `GET …/orders/:id/invoice.pdf` (Wakeelk's own PDF). Polar's document stays beside it as
  a ghost "Polar tax invoice" / "فاتورة Polar الضريبية" (the old POST flow).
- After a payment (back from Polar with `?checkout=`, or from `/billing/welcome` with
  `?claimed=true`): the "Your Business plan is active" banner adds "Your invoice is ready" with a
  Download invoice link for the newest order, or "Your invoice will appear here in a moment." until
  Polar lists a paid order from the last 24 hours (the list is asked again every 3 s for a minute).
- Demo/trial state: not built. Neither `GET …/billing`, `GET …/quota` nor `GET /v1/workspaces/:id`
  tells the Studio that a workspace is on a trial (`quota.planKey` is the plan a trial entitles, with
  no source), so the card cannot say "Demo" without a contract change.

Shots (`pnpm exec playwright test` with the shots project on a private port; 301 tests):

| Screen id | What it shows | States |
|---|---|---|
| `account/menu-*` | The avatar menu with the new entry, column expanded and collapsed | ltr, rtl × light, dark |
| `billing-polar` | Active Polar plan, payments with both invoice actions | default, rtl |
| `billing-polar-ending` | Cancelled in Polar's portal: "Cancels on Jan 10, 2027", "Does not renew" | default, rtl (new) |
| `billing-polar-ended` | Ended Polar plan, payments still listed | default, rtl (new) |
| `billing-checkout-done` | Back from Polar, newest order still pending: "will appear here in a moment" | default, rtl (rtl new) |
| `billing-checkout-invoice` | Back from Polar, order listed: "Your invoice is ready" + Download invoice | default, rtl (new) |
| `billing-payments`, `-empty`, `-loading`, `-error` | Table states | as before |
| `billing-invoice-pending` | Polar's invoice not ready: error on that row after "Polar tax invoice" | default, rtl |
| `billing-welcome-claimed`, `-started` | Pay-first claim lands on Billing with the done banner and invoice line | default |

Each at 1440 and 1280, light and dark. The empty, loading and error states of the page and of the
payments table are unchanged by this task and still pass against their baselines.

## Pass 1

PNGs opened: `account/menu-expanded-ltr-light`, `account/menu-collapsed-rtl-dark`,
`billing-checkout-invoice/default-light-1440`, `billing-payments/rtl-dark-1280`,
`billing-polar-ending/default-dark-1280`, `billing-polar-ended/rtl-light-1440`,
`billing-checkout-done/rtl-dark-1280`, `billing-checkout-invoice/rtl-light-1280`,
`billing-invoice-pending/default-light-1280`, `billing-welcome-started/default-light-1280`.

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | Accent only on the Billing tab underline and the one primary "Manage billing"; the new Download invoice is a secondary button, Polar tax invoice a ghost. |
| 2 | Gradient, glow, blur | pass | None; the invoice line sits inside the existing flat success banner. |
| 3 | Status colour only for status | pass | Green "Active", amber "Cancels on …" (a plan that will stop), neutral "Ended"; amber "Pending" and green "Paid" in the table. |
| 4 | Dark hierarchy | pass | `billing-polar-ending/default-dark-1280`: the amber badge reads on the dark card, the ghost "Polar tax invoice" is one step quieter than the bordered "Download invoice". |
| 5 | Weights and sizes, caps | pass | "Your invoice is ready" is body medium next to a compact button; no caps anywhere. |
| 6 | Sentence case | pass | "Subscription and invoices", "Download invoice", "Polar tax invoice", "Cancels on Jan 10, 2027". |
| 7 | Truncation, overlap | pass | At 1280 the two row actions fit beside "Partially refunded" without wrapping (`billing-payments/rtl-dark-1280`); the long Arabic "فاتورة Polar الضريبية" stays on one line. |
| 8 | Radii | pass | Link-as-button uses `buttonClasses`, same control radius as the buttons. |
| 9 | Shadow on non-floating | pass | Only the avatar menu, which floats, has a shadow. |
| 10 | 4 px grid, equal spacing | pass | Banner body uses `gap-4` between the sentence and the invoice line; row actions `gap-2`. |
| 11 | Grid of identical cards | pass | No new cards; payments stay a table. |
| 12 | One icon set | pass | lucide `Receipt` (menu), `Download`, `ExternalLink` (flipped in RTL with `wk-flip-rtl`), all `size-icon`. |
| 13 | Selection and primary action in one second | pass | In each paid row the bordered "Download invoice" reads first; after paying, the banner's one button is the invoice. |
| 14 | Meaningless space, cramped | pass | `billing-checkout-done`: one quiet sentence instead of a disabled button while the order is not listed. |
| 15 | RTL fixtures | pass | Arabic product names with "(Business)" code-switching, "تُلغى في …", "منتهية", "فاتورتك جاهزة" render right-aligned; the menu opens top left in Arabic. |
| 16 | Names, buttons, errors | fail | The ended plan's footnote still said "Change plan, update the card or cancel in Polar's customer portal." — there is nothing left to cancel. |
| 17 | Empty, loading, error designed | pass | Table empty/loading/error unchanged; the not-yet-listed order is its own designed line. |
| 18 | Focus ring | pass | The new link uses the shared button classes, so it takes the same focus ring as the buttons (`billing-focus` baseline unchanged). |
| 19 | What looks unconsidered | fail | Same root as 16: the ended state copied the active state's wording. Also noted, not fixed (outside the Studio's say): an ended Polar plan offers no plans to buy again, because `canCheckout` hides them for any `provider: "polar"` subscription. |

Fix made: an ended Polar plan's footnote is only "Paid online through Polar." (no cancel/change
help). The buy-again gap is reported to the caller instead of being changed here.

## Pass 2

Re-shot every billing, welcome and account shot (301 tests, 0 failed) and opened
`billing-polar-ended/default-light-1280`, `billing-polar-ended/rtl-light-1440`,
`billing-checkout-invoice/default-light-1440`, `billing-payments/rtl-dark-1280`,
`account/menu-collapsed-rtl-dark`.

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | Unchanged from pass 1. |
| 2 | Gradient, glow, blur | pass | None. |
| 3 | Status colour only for status | pass | Neutral "Ended" badge; nothing red on a normal state. |
| 4 | Dark hierarchy | pass | Dark shots as in pass 1. |
| 5 | Weights and sizes, caps | pass | Unchanged. |
| 6 | Sentence case | pass | Unchanged. |
| 7 | Truncation, overlap | pass | Unchanged at 1280 and 1440. |
| 8 | Radii | pass | Unchanged. |
| 9 | Shadow on non-floating | pass | Unchanged. |
| 10 | 4 px grid, equal spacing | pass | The ended card is one line shorter and keeps its spacing. |
| 11 | Grid of identical cards | pass | Unchanged. |
| 12 | One icon set | pass | Unchanged. |
| 13 | Selection and primary action in one second | pass | Unchanged. |
| 14 | Meaningless space, cramped | pass | Unchanged. |
| 15 | RTL fixtures | pass | `billing-polar-ended/rtl-light-1440`: "منتهية", "انتهت في 10 نوفمبر 2026", the table with both actions. |
| 16 | Names, buttons, errors | pass | `billing-polar-ended/default-light-1280`: "Ended", "Ended on November 10, 2026", "Paid online through Polar." |
| 17 | Empty, loading, error designed | pass | Unchanged. |
| 18 | Focus ring | pass | Unchanged. |
| 19 | What looks unconsidered | pass | Ended state now reads as over. Remaining known limits are listed below, not hidden. |

Known limits:

- No Demo badge: no Studio-facing contract says a workspace is on a trial.
- A failed PDF download (the api answering 404/500) is the browser's own failed-download, not an
  in-page problem banner, because the link is a plain `<a download>` as asked.
- `billing-invoice-pending`'s message ("The invoice is being prepared") is the api's for Polar's
  invoice; it now sits under "Polar tax invoice", which is where it applies.
- An ended Polar plan shows no plans to buy again (pre-existing `canCheckout` rule).

## Addendum — Demo badge (contract now carries `WorkspaceBilling.trial`)

The api now sends `trial: { planKey, endsAt } | null` with the workspace's billing. The card shows a
demo when the trial is still running and there is no live paid plan (`shownDemo`): a paid,
arranged, or cancelled-but-still-paid-for plan wins; an ended plan gives way to a running demo.
It reads: the plan's name, a neutral "Demo" / "تجريبي" badge, "Demo ends on <date and time> ·
1 day left" (whole days, then whole hours, then "Less than an hour left", rounded down by
`demoLeft`), and for an owner "Choose a plan below to keep your agents running after the demo."
(a non-owner is told to ask an owner). The plans stay buyable, since nothing is paid.

New shots: `billing-demo` default and rtl, light and dark, 1440 and 1280 (8 PNGs). Fixture: no
subscription, Business demo ending 2026-12-11T22:00Z (36 hours after the shots' clock).

PNGs opened: `billing-demo/default-light-1440`, `billing-demo/rtl-dark-1280`.

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | No accent on the card; the plan buttons stay secondary. |
| 2 | Gradient, glow, blur | pass | None. |
| 3 | Status colour only for status | pass | The demo badge is neutral: a demo is neither a problem nor a payment. |
| 4 | Dark hierarchy | pass | `rtl-dark-1280`: name, then secondary ends line, then tertiary hint, three clear steps. |
| 5 | Weights and sizes, caps | pass | Same heading/body/small scale as the paid card. |
| 6 | Sentence case | pass | "Demo", "Demo ends on …", "1 day left". |
| 7 | Truncation, overlap | pass | The ends line fits on one line at 1280 in both languages. |
| 8 | Radii | pass | Unchanged card and badge radii. |
| 9 | Shadow on non-floating | pass | None. |
| 10 | 4 px grid, equal spacing | pass | Same `gap-3` stack as the paid card, so switching state does not shift the plans. |
| 11 | Grid of identical cards | pass | Plans unchanged. |
| 12 | One icon set | pass | No new icons. |
| 13 | Selection and primary action in one second | pass | No paid plan, so no "Manage billing"; the next step is a plan button. |
| 14 | Meaningless space, cramped | pass | No empty space; the hint points at the plans right below. |
| 15 | RTL fixtures | pass | "الأعمال" with "تجريبي", "تنتهي التجربة في 12 ديسمبر 2026 في 12:00 ص · يتبقى يوم واحد" (Arabic dual/plural forms used). |
| 16 | Names, buttons, errors | pass | One sentence each, saying what to do next. |
| 17 | Empty, loading, error designed | pass | The demo is a branch of the loaded card; loading and error shots unchanged and passing. |
| 18 | Focus ring | pass | No new focusable element on the card. |
| 19 | What looks unconsidered | pass | Noted, not changed: the fixture's end falls at local midnight, which the locale prints as "12:00 AM" / "12:00 ص". That is the locale's correct format, and a real demo can end at any time. |
