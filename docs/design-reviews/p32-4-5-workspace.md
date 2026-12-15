# Design review: p32-4-5, Audit log, Usage and account security (ADR-099 §5–6)

**Request:** Eyad, 2026-12-13: the full audit log with filters and cursor pages; a usage overview, with a tenant read endpoint added through `withWorkspace` and RLS, a two-tenant test, and tests first; turning two-step verification off with a recent sign-in; signing out other sessions.

**API (tests first):**
- `usageByDay` (db) sums consumption per UTC day, bot, kind and mode from `usage_events`.
  - The range is 1–92 days.
  - Occupancy is excluded: it is a level, not a sum.
  - Two-tenant tests pass both ways (A → B, B → A). The new tests failed before the function existed.
- `GET /v1/workspaces/:id/usage?days=7|30|90`:
  - needs `usage.read` (owner, admin);
  - returns every day of the range (zeros included), with live apart from test (emulator + eval), and each agent's live share;
  - `usage.test.ts`, 4/4 (they failed before the route): live and test are never added together, range validation, builder 403, stranger 404, two tenants.
- `GET …/audit-log` gains `action=` (up to six prefixes, matched with `starts_with`, not LIKE, so an underscore is not a wildcard) and `actor=`, under the same cursor pages.
  - `audit-filters.test.ts`, 4/4: 3 failed before the change.
  - The existing `audit.test.ts` still passes.

**Shots:** `tests/features-shots.spec.ts`, 48 images:
- `settings-audit`: default, empty, loading, error and rtl;
- `settings-audit-filtered`: default and rtl;
- `usage`: default, empty, loading, error and rtl;
- `account-security-on`: default and rtl.

The rail's new Usage row moves every workspace page's baselines; they were refreshed after the diffs were checked.

## Pass 1

| # | Check | Result | Evidence |
|---|---|---|---|
| 7 | Overlap | fail | The 30-day chart drew 30 pills and 30 date labels into each other. Ranges over 14 days are now charted by week (the last week ends today), and the weekly totals are unit-tested. |
| 17 | States | fail | Every usage shot showed "Only owners and admins…": the mock workspace lacked `usage.read`, which owners have. The mock was corrected. The forbidden state stays as the screen's answer for builders and viewers. |
| 10 | Layout | fail | The Person filter stretched to the longest member name. It now has the picker width token (`w-picker`). |
| 17 | States | fail | The loading shots waited for a breadcrumb that workspace pages do not have. They now wait for the page heading. |

## Pass 2

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent | pass | The accent is used for the chart line, the active range, the active tab and the active rail row. |
| 2 | Decoration | pass | Only the stat card's one corner shape, which ADR-092 allows. |
| 3 | Status colours | pass | Danger red is used only for "Turn it off". |
| 4 | Dark | pass | `usage/rtl-dark-1440`: the stat tones (accent, ink, neutral) stay distinct. |
| 5 | Weights | pass | Action names are in mono, as a secondary line. No all-caps text. |
| 6 | Sentence case | pass | "Kind of change", "Sign out other devices", "Model tokens, tests". |
| 7 | Truncation | pass | Audit sentences wrap. Week labels are spaced. |
| 8 | Radii | pass | Only shared components are used. |
| 9 | Shadows | pass | None added. |
| 10 | Grid | pass | Stat cards sit in `WidgetGrid`, and cards use the 20 px rhythm. |
| 11 | Cards vs list | pass | The audit log is a table, and each agent's usage is a table. |
| 12 | Icons | pass | Phosphor `ChartLineUp`, `ChatsCircle`, `Lightning` and `Flask`. |
| 13 | One-second read | pass | Live is first and accented; test is neutral and labelled "tests". |
| 14 | Empty space | pass | The usage empty state explains when numbers appear. The audit no-match state says how to widen the filter. |
| 15 | RTL | pass | The chart, stats and tables are mirrored. Arabic agent names in English audit sentences use `dir="auto"`. Dates are in the reader's locale. |
| 16 | Copy | pass | The security texts say what changes ("You cannot open the Back Office without two-step verification"; "This one stays signed in"). |
| 17 | States | pass | Loading, empty, error, filtered-empty, forbidden, two-step on and two-step off (with the "turned off" banner). |
| 18 | Focus | pass | Native selects and buttons keep the shared focus ring. |
| 19 | Weakest element | pass | The audit sentences come from the shared English `describeActivity`, as on the home page. Translating that describer is a cross-screen follow-up. The column headings and filters are translated. |

## Seven gates

## Workspace: Audit log, Usage, account security
- Scope:
  - the Settings → Audit log tab, shown only with `audit.read`;
  - the Usage rail row and page;
  - two new sections in Account → Security.
- What was changed:
  - API: `routes/usage.ts`, `repos/usage.ts` (`usageByDay`), and audit filters in the route and in `listAudit`;
  - contracts: `UsageCounts` and `UsageOverview`, mirrored in `docs/04-contracts/usage.ts`;
  - Studio:
    - `AuditLog.tsx` and `audit-model.ts`;
    - `UsageScreen.tsx`;
    - `SecurityActions.tsx`;
    - `describeActivity` gains rollback, restore, import and secret entries.
- Dead code removed: the SettingsLayout comment that promised the missing tabs.
- Shared code/components improved:
  - `describeActivity` serves both the home activity list and the audit log;
  - the stat, chart, card and table widgets come from `@wakeel/ui`.
- Functional fixes: `api_key.` and the other prefixes are filtered literally, with `starts_with` instead of LIKE.
- Security checks:
  - `usage.read` and `audit.read` are enforced by the API;
  - both reads go through `withWorkspace`, with two-tenant tests;
  - the filters are validated by regex and bounded;
  - turning off two-step proves identity the same way enrolment does (password, or a sign-in from the last ten minutes);
  - "sign out other devices" keeps this session.
- Performance checks:
  - usage reads are one grouped query over at most 92 days, with `no-store`;
  - the audit log pages 50 at a time;
  - both screens are lazy routes.

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | 9 | Filtered, paginated audit; usage with live and test apart and per-agent shares; security actions with clear consequences. |
| Best Practices | 9 | Tests first at the db and API layers. Typed contracts. Query keys per filter and range. |
| Performance | 9 | Bounded ranges, one query per screen state, and weekly points for long ranges. |
| Security | 9 | Server-side permissions, RLS reads, two-tenant tests, and test traffic never counted as live. |
| DRY | 9 | One describer for audit sentences. One filter model, tested, for the query string. |
| Clean Code | 9 | The models (`audit-model`, `usageDays`) are separate from the screens and unit-tested. |
| Shareable / Shared | 9 | The usage page is built from the same dashboard widgets as the home page. |

Verdict: PASS.
