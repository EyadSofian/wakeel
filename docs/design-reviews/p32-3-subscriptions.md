# Design review: p32-3 subscriptions (ADR-098 §4, §6)

Screens: `subscriptions` (list with state and plan filters), `workspace` (detail, with the new subscription card and plan pickers), `workspace-suspend` (the suspend confirmation). The other subscription dialogs use the same component with different fields.
States shot: list in default, empty, loading, error and RTL; detail in default, loading, error and RTL; suspend dialog in default and RTL. Every state in light and dark, at 1440 and 1280: 44 new or changed images. `overview` was re-shot because its plan names now come from the catalogue.

## First pass: what was wrong

| # | Found | Fix |
|---|---|---|
| 1 | The workspace detail parsed the subscription with the contract schema, and the mock's `ws_0` is not a valid id, so the page would have failed. | The mock uses valid ADR-012 ids (`ws_…`, `sub_…`). |
| 2 | List: the Arabic workspace name ("عيادة الرياض") right-aligned in its cell, away from its slug. `dir="auto"` on a block aligns it by its own direction. | The name is in a `<bdi>`: it keeps its own direction but takes the column's alignment. |
| 3 | Detail: two buttons read "Extend" (the subscription's, and the trial's below it), and "End now" did not say what it ends. | The trial actions are now "Extend trial" and "End trial now" in both languages. |
| 4 | Arabic grammar: "تتوقف وكلاؤها" and "تعود وكلاؤها". | Corrected to "يتوقف وكلاؤها" and "يعود وكلاؤها إلى الرد". |
| 5 | The "not billing" line said everything was a trial or a grant, which is no longer true. | Reworded: subscriptions, trials and grants are set by administrators, and none of them is a payment. |

## Second pass: checklist

| # | Question | Result | Evidence |
|---|---|---|---|
| 1 | Accent only for selection, focus, primary, active, links | Pass | Turquoise on the active rail item, the "Open" links, the focus ring on the reason field, and "Start subscription" when there is none. Suspend and cancel are not primary. |
| 2 | No decorative gradient, glow or blur | Pass | Only the dialog scrim. |
| 3 | Status colours only for status | Pass | State badges: green active; amber ends soon and in grace; red suspended and lapsed; neutral cancelled, trialing and no plan. |
| 4 | Dark keeps the hierarchy | Pass | `subscriptions/default-dark-1440`, `workspace/default-dark-1440`. |
| 5 | Three weights, defined sizes, no caps | Pass | Only shared type sizes are used. |
| 6 | Sentence case | Pass | "Start subscription", "Change plan", "Cancel subscription", "Billing interval". |
| 7 | Nothing truncated or overlapping | Pass | The long workspace name wraps in its cell at 1280, and the card's four facts fit at 1280. |
| 8 | Radii | Pass | Only shared Card, Table, Dialog, Badge and Select. |
| 9 | Shadows only on floating things | Pass | Only the dialog. |
| 10 | 4 px grid, consistent spacing | Pass | The filter grid uses `gap-6` like the plan editor's fieldsets; the card facts use `gap-6`. |
| 11 | Tables over card grids | Pass | The list is a table; the subscription is one card of facts. |
| 12 | One icon set | Pass | lucide CreditCard on the shared TypeTile. |
| 13 | Primary action clear | Pass | Each dialog has one confirm button; it is red for suspend and cancel, and disabled until the reason has 8 characters. |
| 14 | No meaningless space, nothing cramped | Pass | The filters take half the width on purpose, so the selects stay readable rather than stretched. |
| 15 | RTL | Pass | `subscriptions/rtl-*`, `workspace/rtl-*`, `workspace-suspend/rtl-*`: mirrored layout, the date range reads "من … إلى …", Arabic names isolated. |
| 16 | Labels and errors | Pass | API refusals show the server's title and fix, e.g. `workspace_suspended`: "This workspace is suspended" with who to contact and that nothing is deleted. |
| 17 | Empty, loading, error, long content | Pass | `subscriptions/empty-*` says nothing matches the filters; loading and error use the shared states; the long workspace name is in the fixture. |
| 18 | Focus ring visible | Pass | `workspace-suspend/*`: the reason field is focused with the ring. |
| 19 | What would look unconsidered | Pass (second pass) | First pass: the duplicate "Extend" (#3) and the misaligned Arabic name (#2), both fixed. Now: none. |

## Quality gates

## Subscriptions (API, enforcement, Back Office)
- Scope: migration 0035, `packages/contracts/src/subscriptions.ts`, `packages/db/src/repos/subscriptions.ts`, admin routes, Bridge admission, worker admission, the Back Office list and workspace card, plan pickers, and the RLS-blind counts.
- What was changed:
  - Subscriptions as a platform table, with create, change plan, extend, suspend, resume and cancel, each audited and needing If-Match plus a reason.
  - Entitlement order is grant > subscription > trial > cached plan.
  - A suspended or lapsed workspace runs no turns: the Bridge and emulator refuse new messages, and the worker refuses queued ones with the code in the trace.
  - The Subscriptions placeholder is now a filtered list.
  - The free-text "standard" plan field is replaced by a picker of plans on sale, and the server refuses a trial or grant that names no real plan.
- Dead code removed: the `Subscriptions` placeholder, `PLAN_CATALOG_V1` in the Back Office (Overview and WorkspaceDetail now read the catalogue), and the dead `memberships`/`trials` subqueries.
- Shared code/components improved:
  - `PlanPicker` is used by trial, grant, create and change plan.
  - `StateBadge` and `usePlanLabel` are used by the list, the card and the Overview.
  - One `mutate` helper holds the revision and state rules for all five changes.
- Functional fixes:
  - The Back Office's member counts, workspace counts, trial columns and active-trial count read 0 or null in production, because forced RLS hid them on the platform connection. They now go through `lookup.*` functions owned by app_lookup.
  - The worker's quota refusal now carries `plan_limit_reached` with a title in the trace instead of `turn_failed`.
- Security checks:
  - Every route is gated by `subscriptions.read` or `subscriptions.write`; customer, support and readonly are tested.
  - A tenant transaction reads only its own subscription (`currentWorkspace`), with a two-workspace test.
  - The lookups return ids, counts, plan keys and dates only.
  - The application role still has no BYPASSRLS.
- Performance checks:
  - The list is one statement: a lateral join for the newest subscription and one `active_trials()` scan.
  - Admission adds one indexed select to each turn and each inbound message.
  - The Back Office lists replaced N correlated subqueries with one grouped lookup per page.
- Notes: a Studio banner for suspended workspaces comes with PR 5, which touches the Studio home. Today the Studio shows the refusal's title and fix wherever a message is sent.

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | 9 | Stored states are minimal and derived states come from the clock. Grace is 14 days. Every action needs If-Match and a reason. One live subscription per workspace is enforced by the database. 14 DB tests, 7 HTTP tests and 1 worker test. |
| Best Practices | 9 | zod in and out; problem documents; keyset pagination. SQL state and `subscriptionPhase` are checked to agree at seven boundaries. |
| Performance | 9 | One-statement list; one indexed read on admission; the lookups are grouped per page. |
| Security | 9 | The suspension is enforced on the server (Bridge, emulator and worker), not in the interface. There is a two-workspace isolation test. The audit is tied to the workspace. Nothing new is readable cross-tenant except counts. |
| DRY | 9 | One state rule in contracts, shared by API, worker and Back Office. One picker, one badge, one mutate path. |
| Clean Code | 9 | Doc comments on every repository function, no dead placeholders, and tests named after the behaviour they pin. |
| Shareable / Shared | 9 | Only `@wakeel/ui` primitives. Contracts types are parsed in the Back Office, so a drifted response fails loudly. |

Verdict: PASS.
