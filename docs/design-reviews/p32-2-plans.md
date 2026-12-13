# Design review: p32-2 Back Office plans and pricing (ADR-098 §1)

Screens: `plans` (list), `plan-new` (create dialog), `plan` (detail: draft editor, preview, version history), `plan-publish` (publish confirmation).
States shot: list in default, empty, loading, error and RTL; detail in default, loading, error and RTL; both dialogs in default and RTL. Every state in light and dark, at 1440 and 1280: 52 images in `apps/back-office/.shots/`, baselines in `apps/back-office/tests/__baselines__/`.

## First pass: what was wrong

| # | Found | Fix |
|---|---|---|
| 1 | The detail page stayed on its skeleton. The mock's plan ids had 27 characters, and the screen parses responses with the contract schema, so the parse failed. | Valid ADR-012 ids in the mock. The failure was itself correct behaviour: a drifted response fails loudly rather than rendering blanks. |
| 2 | The publish dialog listed raw field paths and JSON (`prices.monthly {"amountCents":40000,…} → …`). | A "Field / On sale now / After publishing" table with labels in the interface language and formatted values (money, GB, tiers, included / not included). No arrow, so nothing flips in RTL. |
| 3 | RTL: the plan key (a bare Latin subtitle) aligned left, next to the action buttons. | The subtitle is now "Key: business" / "المفتاح: business", so it follows the paragraph direction. |
| 4 | RTL: the annual line read "$US 5,130 سنويًا" and storage read "GB 10". | Money and storage figures are wrapped in a left-to-right isolate (U+2066…U+2069) in the shared formatters. |
| 5 | The preview read "Storage (GB) … 10 GB": the unit appeared twice. | The preview label is "Storage"; the editor field keeps "Storage (GB)" because it takes a number. |
| 6 | The Arabic description box was taller than the English one beside it, because Arabic lines are taller. | Both textareas have the same minimum height. |

## Second pass: checklist

| # | Question | Result | Evidence |
|---|---|---|---|
| 1 | Accent only for selection, focus, the primary action, the active item or links | Pass | Turquoise appears on "New plan" / "Publish" / "Save draft" (one primary per surface), the active rail item, the "Open" links, the focus ring in `plan-new` and the checkbox ticks. |
| 2 | No gradient, glow, blur or decorative colour beyond ADR-033 | Pass | Flat cards; the only blur is the dialog scrim. |
| 3 | Status colours only where there is a status | Pass | Green "On sale", amber "Draft", grey "Retired" badges, and the amber "Not on the pricing page" chip in the preview. Nothing else is coloured. |
| 4 | Dark has the same hierarchy as light | Pass | `plan/default-dark-1440`: the title, card headers, field labels and preview figures keep their order of emphasis. |
| 5 | Three weights and defined sizes only; no all-caps | Pass | Only `text-stat`, `heading`, `title`, `body`, `small` and `micro` are used. Tracked capitals: none. |
| 6 | Sentence case everywhere | Pass | "New plan", "Save draft", "Offer annual billing", "Version history". |
| 7 | Nothing truncated, clipped or overlapping | Pass | Long help text wraps under its checkbox at 1280. Every table column fits at 1280 (`plans/default-light-1280`). |
| 8 | Radii follow the hierarchy | Pass | All radii come from the shared Card, Table, Dialog and Input. No new radius. |
| 9 | Shadows only on floating things | Pass | Only the dialogs carry a shadow. |
| 10 | Spacing on the 4 px grid, similar things alike | Pass | Fieldsets use `gap-6` and sections `gap-8`. The preview's rows use `gap-3`, the same as the dashboard progress rows. |
| 11 | No grid of identical cards where a table is denser | Pass | The catalogue is a table, and so is the version history. The two cards on the detail page do different jobs (edit, preview). |
| 12 | One icon set, same stroke and size | Pass | lucide only: Plus, PencilLine, Eye, History, on the shared TypeTile. |
| 13 | Selection and primary action clear in one second | Pass | "Publish" is the only filled button in the header and "Save draft" the only one in the editor. Save is disabled until something changes. Publish is disabled while edits are unsaved, with a line saying why. |
| 14 | No meaningless space, nothing cramped | Pass | The preview card is shorter than the editor and its card stretches to match. The empty area at its foot is the grid's equal-height row, not a gap. |
| 15 | RTL correct | Pass | `plan/rtl-*`, `plans/rtl-*`, `plan-publish/rtl-*`, `plan-new/rtl-*`: the rail on the right, labels right-aligned, the Arabic-name inputs `dir="rtl"`, keys and amounts `dir="ltr"`, money isolated inside Arabic sentences. |
| 16 | Names and labels match §3; errors say what and how | Pass | Field errors are localised per rule ("Enter a whole number, 0 or more."). API failures show the server's title and fix (ErrorState). Retiring asks for a reason with the same 8-character rule as trials. |
| 17 | Empty, loading, error and long content designed | Pass | `plans/empty-*` says how to start, `plans/loading-*` and `plan/loading-*` use the shared skeleton, `*/error-*` show the problem and request id with a retry. Long content: the Agency plan's nine limits fit the preview. |
| 18 | Focus ring visible in the focused shot | Pass | `plan-new/*`: the key field has focus on open and shows the turquoise ring. |
| 19 | What would look unconsidered beside Linear or Figma | Pass (second pass) | First pass: the publish dialog's raw JSON (fixed, #2) and the unequal description boxes (fixed, #6). Now: none. |

## Motion

There is no new animation. The dialogs use the shared Dialog's existing enter and exit, and no animation value is written in a component.

## Quality gates

## Back Office: plans and pricing
- Scope: `apps/back-office/src/screens/plans/*`, router, queries, client (If-Match), shared `Checkbox` in `@wakeel/ui`, the shots mock.
- What was changed: the "not built" placeholder became a list, a detail page with a draft editor and a live preview, version history, and create, new version, save, publish, retire and delete-draft flows.
- Dead code removed: the `Plans` placeholder and its `plans.notBuilt*` strings.
- Shared code/components improved: `Checkbox` in `@wakeel/ui` (Studio has three hand-rolled copies that can adopt it); `api.put` and If-Match support in the Back Office client.
- Functional fixes: none were broken; this is new.
- Security checks: buttons render only with the matching permission, but the server re-checks every action (#283 tests). Nothing user-written goes through `dangerouslySetInnerHTML`. Every name and description renders with `dir="auto"`, `rtl` or `ltr` as fits.
- Performance checks: the list is 1 request, the detail page 1 request. The preview is computed from form state with no request. No new dependency: zod and contracts were already in the bundle.
- Notes: the field limits for Arabic copy match the server's (100 and 1000).

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | 9 | Every state is shot. Concurrent edits are refused (If-Match) with a retry path. Publish confirms exactly what changes and says that existing customers keep their version. Unsaved edits block publishing. |
| Best Practices | 9 | Responses are parsed with the contract schemas. Mutations invalidate exactly `plans` and `audit`. Forms are validated with the server's own zod schema, and errors are localised per field. Real `<form>`, `<fieldset>` and `<legend>` semantics. |
| Performance | 9 | Two endpoints, cached by React Query. The editor re-renders only itself and the preview. No new packages. |
| Security | 9 | No client-side authority. No HTML injection. Keys and amounts are forced LTR so a bidi trick cannot disguise them. |
| DRY | 9 | One status badge, price, money and limit formatter for the list, detail, preview and dialog. One draft↔form model with unit tests. Shared Checkbox. |
| Clean Code | 9 | Pure model (`model.ts`, 15 tests). Each component has one job. The placeholder and its strings are removed. |
| Shareable / Shared | 9 | ui Card, Table, Dialog, Field, Badge and WidgetGrid only, no new CSS. Checkbox goes to ui for Studio to adopt. |

Verdict: PASS.
