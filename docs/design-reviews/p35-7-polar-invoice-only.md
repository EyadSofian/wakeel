# Design review: p35-7, Polar's invoice is the only invoice (ADR-106 amendment 11)

Scope: the Studio's Billing page (payments table and the notice after a checkout) and the Back Office's workspace payments card. Nothing else is visible. The change is one button where the Studio had two ("Download invoice", a same-origin PDF, and "Polar tax invoice"). Every download now asks the api for Polar's invoice and opens it in a new tab. The Back Office link became a button with the same label.

Shots, at 1280 and 1440, light and dark:
- Studio `billing-*` (156 shots), with RTL where the screen has it. Re-shot with `--update-snapshots=all`, then run again from scratch: 156 passed.
- Back Office `workspace-payments*` (24 shots): 24 passed after the update.

I opened the shots and looked at them. Findings:

| # | Question | Result | Evidence |
|---|---|---|---|
| 1 | Does the screen still say what it is for? | pass | The Billing description and the Payments title are unchanged. |
| 2 | One primary action per area? | pass | Each paid row has one secondary "Download invoice". The second button is gone. |
| 3 | Labels follow §3, sentence case, one verb? | pass | "Download invoice" / "تنزيل الفاتورة"; "Opening…" while Polar answers. |
| 4 | Tokens only, no raw values? | pass | The Button component's own sizes and variants. No new class has a value. |
| 5 | Spacing on the grid? | pass | The table reflowed. The actions column narrowed and the status column moved right (`billing-polar-*` diff). |
| 6 | Alignment in RTL? | pass | `billing-invoice-pending-rtl-light-1440`: the button sits at the inline end, and the Arabic error spans the row under it. |
| 7 | Text from users and bots uses `dir="auto"`? | pass | Order descriptions are unchanged (`dir="auto"`). Polar's problem fix renders `dir="auto"` in the Back Office. |
| 8 | Contrast? | pass | Same variants as before (secondary in the Studio, ghost in the Back Office). |
| 9 | Icons from Lucide, sized by the component? | pass | `Download`. In the Back Office it now takes the Button's icon size instead of a hand-set `size-icon`, so it is a little larger and matches the Studio. |
| 10 | Empty state? | pass | `billing-payments-empty` unchanged. |
| 11 | Loading state? | pass | `billing-payments-loading` unchanged. The button reads "Opening…" and the other rows' buttons are disabled while one opens. |
| 12 | Error state? | pass | `billing-invoice-pending`: the api's title and fix appear on the row under the button. The Back Office has the same row (`InvoiceFailed`). |
| 13 | RTL state? | pass | `billing-checkout-invoice-rtl` and `billing-invoice-pending-rtl` were checked by eye. |
| 14 | Dark theme? | pass | The dark shots were re-shot, and the diffs show only the column move. |
| 15 | No gradient, glow, glass, emoji or all-caps? | pass | None added. |
| 16 | No shadow on things that do not float? | pass | None added. |
| 17 | Focus and keyboard? | pass | A `<button>` with an `aria-label` that carries the date, as the link had. |
| 18 | Motion values from `motion.ts` only? | pass | No motion added. |
| 19 | Copy says what happened and how to fix it? | pass | New error `billing_invoice_needs_address`: "Polar needs a billing name and address…", fix "Add them under Manage billing…". It has an Arabic translation in the Studio. |

Not checked by shots: the new needs-address error has no scenario of its own. It renders through the same `ProblemBanner` row as `billing_invoice_pending`. Its wording is covered by `apps/api/test/polar-invoice.test.ts`.
