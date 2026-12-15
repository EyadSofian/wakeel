# Review: p33-2 PR 5, the audit screen and the placeholder modules (ADR-103 §7)

Screens: `audit` (default, empty, loading, error, RTL), `audit-filtered` (an action and a date range chosen), `audit-no-match` (a filter with no entries), `audit-bad-workspace` (a half-typed workspace id). Every state in light and dark at 1440 and 1280, in English and Arabic.

## First pass: what was wrong

| # | Found | Fix |
|---|---|---|
| 1 | The Workspace column was cut off at the right edge at 1440 and 1280: the shared `Td` never wraps, and a workspace id is 29 characters. | The target and workspace cells opt out of no-wrap (`whitespace-normal!`) and break long ids. |
| 2 | The From and To date boxes sat in one cell and clipped `dd/mm/yyyy`. | The filters are a three-column grid with each date in its own cell. |
| 3 | The target cell put the type and a 29-character id on one line, so it wrapped to three tight lines. | The type is the first line and the id a small second line. The Workspace link is small too. |
| 4 | The help text said "UTC", which the catalogue test rejects as a shouted label, and which is jargon in an Arabic sentence. | "Whole days, universal time", and its Arabic. |

Known and accepted: at 1280 the id in the target and workspace cells still wraps onto two lines. Nothing is cut and both are readable.

## Second pass: checklist

| # | Question | Result | Evidence |
|---|---|---|---|
| 1 | Accent only for primary, active, links, focus | Pass | `audit-filtered/default-light-1280`: the focus ring on the date box and the active rail item are the only accents. |
| 2 | No decorative effects | Pass | Shared Field, Select, Table and Button. |
| 3 | Status colours only for status | Pass | The only red is the workspace-id error, `audit-bad-workspace/rtl-dark-1280`. |
| 4 | Dark keeps the hierarchy | Pass | `audit/rtl-dark-1280`. |
| 5 | Type scale | Pass | Shared sizes; ids and emails use `text-micro`. |
| 6 | Sentence case | Pass | "Clear filters", "Every action", "Workspace id". |
| 7 | Nothing clipped | Pass (after fixes 1–3) | `audit/default-light-1280`, `audit/rtl-dark-1280`. |
| 8 | Radii | Pass | Shared components only. |
| 9 | Shadows | Pass | None added. |
| 10 | Spacing | Pass | The filter grid uses the same `gap-6` as the Subscriptions filters. |
| 11 | Tables over card grids | Pass | A table, as before, with a Who column. |
| 12 | Icons | Pass | None needed. |
| 13 | Primary action clear | Pass | There is no primary action on a read-only log. "Clear filters" appears only when a filter is set. |
| 14 | Space | Pass | The filters take two rows; the table starts under them. |
| 15 | RTL | Pass | The filter grid and the pager mirror. The ids, emails and dates stay left to right inside their cells. |
| 16 | Copy | Pass | The no-match line says what is true ("No entries match these filters"). The invalid-id line says what the id looks like. |
| 17 | States | Pass | Loading, error and RTL are shot. Empty with no filter says nothing yet; empty with a filter says no match. A half-typed workspace id shows its message and sends nothing. |
| 18 | Focus ring | Pass | `audit-filtered/default-light-1280`: the To date. `audit-bad-workspace/*`: the workspace box. |
| 19 | Unconsidered element | Pass (second pass) | First pass: #1–#4. |

## Audit screen and placeholder modules
- Scope: `GET /v1/admin/audit` and `/audit/facets`, `listAdminAudit`, `listAdminAuditFacets`, migration 0038, `AdminAuditQuery` and `AdminAuditFacets` in contracts, the Audit screen, the router, the shell and the catalogue.
- What was changed:
  - The audit list pages by cursor and filters by person, workspace, action and date. The cursor is the id of the last entry, resumed in `(created_at, id)` order: a page boundary inside a tie loses and repeats nothing (a test ends a page inside a three-way tie). A timestamp cursor, which the old `before` was, skipped the rest of a tie and cannot hold the database's microseconds.
  - Entries carry the actor's name and address, so the log reads as people.
  - The person and action boxes are populated from what the log holds (facets). The workspace is a validated id, and the date range is whole UTC days.
  - Migration 0038 indexes the newest page and the action filter; a test checks both are used.
  - `/integrations` and `/settings` are **removed** (routes, nav entries, `Pending.tsx`, `NotBuilt`, their catalogue strings, their shots).
- Decision on Settings: removed, not built. `platform_settings` holds the default trial length and the extension caps, but those are constants in the engine today, so a Settings screen would either do nothing or need the engine to read them: a behaviour change that needs its own ADR. The `integrations.*` and `settings.*` permissions stay in the catalogue, so roles that list them keep parsing.
- Dead code removed: `Pending.tsx`, `NotBuilt`, 18 catalogue entries, the `integrations` shot and baselines, the per-screen `before`/`actorUserId` query, and the stale mock note about a disabled module.
- Shared code/components improved: the audit screen uses the `Pager` and `useCursorPaging` from the search PR, and `useAudit` now takes the api's own filter shape.
- Functional fixes: the screen showed only the newest 50 with no way further; the API already supported more but had no cursor that was safe at ties.
- Security checks:
  - Every filter is validated by `AdminAuditQuery` (workspace and person ids by their id schemas, the action by a pattern, the cursor by its id schema) and an unknown cursor is a 400. All of this is tested over HTTP.
  - The route still needs `audit.read`, and a customer gets `admin_forbidden` on both routes.
  - The response is parsed with its contract, and no address, only the keyed hash, is in an entry.
- Performance checks: both list orders are index-backed (0038 and the existing actor and workspace indexes); facets are bounded to 200 each and cached for a minute in the client. Not measured: timing on a large log. The log is small today, and I did not generate one.
- Notes: the 1280 wrapping above.

## Scores

| Gate | Score | Evidence |
|---|---|---|
| Enterprise Quality | 9 | A cursor that cannot lose rows, real filters, every state shot, and a clear decision on the placeholders. |
| Best Practices | 9 | Keyset paging on the exact tie-break, validated inputs, derived paging state, tests at DB, API and browser levels. |
| Performance | 9 | Indexed in both directions; bounded facets. Not measured at scale (stated). |
| Security | 9 | Inputs validated, permission and customer tests, an unknown cursor refused, nothing sensitive in the response. |
| DRY | 9 | Reuses Pager, useCursorPaging, Field, Select and the contract schemas. |
| Clean Code | 9 | Dead module code removed, filter logic in a tested pure file. |
| Shareable | 9 | `audit-filters.ts` and the filter grid pattern are reusable. |
