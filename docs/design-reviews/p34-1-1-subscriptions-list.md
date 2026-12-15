# Review: p34-1 PR 1, the Subscriptions list (search and paging)

No screen changes: this PR changes one statement under `GET /v1/admin/subscriptions`. The response shape is the same `SubscriptionList`.

## Subscriptions list query
- Scope: `packages/db/src/repos/subscriptions.ts` (`listSubscriptions`, new `subscriptionListSql`, `candidates`), `packages/db/test/subscriptions.test.ts`.
- What was changed:
  - The search uses `workspaceSearchFilter` (the Workspaces list's filter, built on `ilikeContains`). Before, it was `ilike '%' || term || '%'` with the term unescaped, so `_` matched any character and `%` matched everything.
  - The statement is one `select` with no intermediate CTE result and no second join back to `subscriptions` to fetch the row: `row_to_json` reads the lateral row directly. The cursor (`w.id > $after`) and the search sit on `workspaces` itself.
  - A `state` or `plan` filter first narrows the workspaces to those that can match (`candidates`): a subscription in the right stored status and period through `subscriptions_period_idx` / `subscriptions_live_owner_idx`, or a live trial. It is a necessary condition only; the computed state still decides, so the rule shared with `subscriptionPhase` is unchanged.
- Dead code removed: the `listed` CTE, the extra `left join subscriptions s on s.id = l.sub_id`, `sub_status` and `current_period_end` columns nobody read.
- Shared code/components improved: the Subscriptions search now shares one escaped, trigram-servable filter with the Workspaces list (ADR-103 §6) instead of a third hand-written `ilike`.
- Functional fixes: searching `50%_off` finds only `50%_off`, not `50xxoff`; `_` and `%` match only rows that contain them; a trailing `\` no longer errors.
- Security checks: the term is still a bound parameter (no SQL injection before or after); the fix is about pattern semantics. Nothing about who may call the route changed (`requireAdmin` + `subscriptions.read`).
- Performance checks (EXPLAIN ANALYZE, 2 025 workspaces, page size 25; the test asserts these numbers):

| Query | Before: workspaces read / newest-subscription lookups | After |
|---|---|---|
| First page, no filter | 26 / 26 (Index Scan `workspaces_pkey`) | 26 / 26 (same) |
| Page after a cursor | 26 / 26 (`Index Cond: id > cursor`) | 26 / 26 (same) |
| `state=suspended` (4 suspended) | 2 000 / 2 000 (Seq Scan, then filter removed 2 000) | 4 / 4 (HashAggregate over `subscriptions_live_owner_idx`, then `workspaces_pkey`) |
| `plan=<unused key>` | 2 000 / 2 000 | 0 / 0 (lookup never executed) |
| `search=bulk workspace 19` | 111 / 111 | 111 / 111 |

  - Honest note on the audit finding: with no filter the old statement already stopped after a page, because Postgres 12+ inlines a CTE used once. The waste was in the filters: every `state` or `plan` filter ran the lateral lookup for every workspace. That is what changed.
  - At 2 000 rows the planner prefers a sequential scan for the search; the filter is now the same one the trigram indexes serve (0037), so at scale the plan can use them, as `admin-search.test.ts` shows for the Workspaces list.
- Notes: `state=none` has no candidate narrowing (most workspaces can be "none"), so it pages through `workspaces_pkey` as before.

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | 9 | Escaping, Arabic search, and a filtered list that pages without skipping or repeating are tested (`the Subscriptions list search and paging`, 7 tests). |
| Best Practices | 9 | Tests first: the escaping test and both filter-plan tests failed on the old statement (2 000 lookups); keyset paging and bound parameters only. |
| Performance | 9 | Measured with EXPLAIN ANALYZE above; filtered lookups 2 000 → 4 and 2 000 → 0, unfiltered unchanged at 26; asserted in tests so it cannot regress silently. |
| Security | 9 | Search is a parameter with LIKE metacharacters escaped; admin-only route unchanged; no new data exposed. |
| DRY | 9 | Reuses `workspaceSearchFilter`/`ilikeContains`; the state rule exists once in SQL and is still checked against `subscriptionPhase`. |
| Clean Code | 9 | One statement, filters built as a list joined with `and`; the narrowing has a doc comment saying it is necessary-only; unused columns and the second join removed. |
| Shareable / Shared | 9 | `subscriptionListSql` is exported for plan tests the same way `userSearchFilter` is. |

Verdict: PASS.
