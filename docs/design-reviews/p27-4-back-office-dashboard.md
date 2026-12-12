# Design review: p27-4, the Back Office on the ADR-092 dashboard system

**Screens:** overview, users, workspaces, workspace, admins, audit, plans, subscriptions, integrations.
- The default, empty, loading, error and Arabic (rtl) states are shot where the page loads data.
- Each is shot in light and dark, at 1440 and 1280.

**Shots:** `apps/back-office/.shots/` from `pnpm back-office:shots`. The baselines are in `apps/back-office/tests/__baselines__/`: 112 shots, all passing.

**Mock data:** this is the first screenshot suite for the Back Office. It runs on a deterministic mock api with synthetic people (`tests/mock-api.ts`) and no customer data.

## Pass 1

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | The accent is only on the active row's icon, the accent stat tiles and the focus ring. Primary buttons are unchanged. |
| 2 | Decoration | pass | The only decoration is the stat-card corner shape. There are no gradients. |
| 3 | Status colour | pass | Status colours appear only on the trial and grant badges, as before. |
| 4 | Dark hierarchy | pass | In dark the column is `--neutral-850`, lighter than the canvas, so the notch still reads (`overview/rtl-dark-1440.png`). |
| 5 | Weights and sizes | pass | Tokens only. The stat numbers use the stat size. |
| 6 | Sentence case | pass | "Platform", "Business", "System", "Good afternoon, Layla". |
| 7 | Truncation | fail | The theme row read "Switch to the dark t…" (the long aria label was used as the visible label). |
| 8 | Radii | pass | Cards and tables use 18; the pills are full. |
| 9 | Shadows | pass | No shadows on resting cards. |
| 10 | Grid | pass | Five stat cards wrap evenly at 1280 (four, then one). That is the honest count of the overview api's figures. |
| 11 | Card grid vs table | pass | Lists stay as tables. |
| 12 | Icons | fail | The brand mark rendered as a broken image in the shots, because the preview has no `/brand`; production serves it from the Studio. The lucide set is consistent inside the app. |
| 13 | Selected and primary | pass | The notch marks the module. A module the role lacks stays listed in the muted style with `aria-disabled` (Settings in the mock). |
| 14 | Empty space | pass | The empty and error states are cards, not floating text. |
| 15 | RTL | pass | The column, the notch, the stat-card corners and the search mirror. Arabic labels come from the catalogue. |
| 16 | Names and copy | fail | The workspace stat showed the raw plan key "business". |
| 17 | States | pass | Each state is designed: a loading skeleton card, an error card with the api's title, fix and request id, and an empty card. |
| 18 | Focus ring | pass | Rows use the shared inset accent ring. |
| 19 | Weakest element | fail | The theme and language controls were form controls, foreign to a dark column. |

**Fixes made:**
- The column now uses short labels ("Dark theme", "المظهر الداكن"). The full sentence stays as the button's aria label.
- The shot mock serves `/brand` from the Studio's public folder.
- The plan name now comes from `PLAN_CATALOG_V1`.
- Theme and language are now frame rows that use the shared `useTheme` hook, and the language row names the other language in itself. `LanguageSwitcher.tsx` is deleted.

## Pass 2

All 19 pass on the re-shot set.

## Pass 3: peer review (2026-12-13)

A teammate session reviewed the `overview` baseline: five stat cards and then an empty page, which is not a dashboard.

**Fix:** Overview is now an operator dashboard built only from data the platform can count without reading customer content.

- **The API:** a new `GET /v1/admin/overview/activity`.
  - It reads the platform tables `users` and `workspaces`: sign-ups and new workspaces per day for 14 days, and workspaces per plan.
  - It is behind `overview.read`, like the other overview read, and is not written to the audit log.
  - API tests: a customer gets 403, a reader gets 200 with `no-store`, today's new sign-up and workspace show up in the counts, the response carries only counts and plan keys, and the read writes no audit entry. `apps/api` admin suite: 23 of 23.
- **The page:**
  - a sign-ups chart (last 7 days, with the week's sign-up and workspace totals);
  - "Workspaces by plan" bars (shares with no warning colour, a new `status={false}` on `ProgressRow`);
  - the latest five administrative actions, shown only for a role with `audit.read`, linking to the audit log.
- **States:** the empty state says "No sign-ups in the last 7 days". When the platform counts fail, the page shows one error, not three.
- **Arabic:** all strings are in the catalogue (the catalogue test passes).

**Left out, on purpose:**
- *Trials ending soon.* `trials` is a tenant table under RLS, so the platform handle cannot list it across workspaces. It needs a security definer lookup (the ADR-015 pattern) with its own migration and review. This also means the existing "Trials running" figure and the Workspaces list's trial column, which read `trials` through the platform handle, probably always show 0 or empty in production. That was already true before this work, and I've proposed it as a follow-up.
- *An open problem list* (failed ingestion or payments). Failed ingestion is tenant data, and there are no payments yet.

**Evidence:** `p27-4/overview-before-review-light-1440.png` against `overview-after-review-light-1440.png` and `overview-after-review-ar-dark-1440.png`. Back Office shots: 112 of 112.

## Seven gates

| Gate | Score | Evidence |
|---|---|---|
| Enterprise quality | 9 | 112 of 112 shots pass, across light, dark, Arabic, empty, loading and error. After the peer review, Overview is a working dashboard (chart, plan shares, latest actions), not a row of numbers. |
| Best practices | 9 | The permission gate is unchanged: nothing renders before `/v1/admin/me` answers, and every screen's data is re-checked on the server. Rows are links with `aria-current`. Disabled modules stay visible, as the original design required. |
| Performance | not measured | No profiling was run. The app's own CSS is now 15 lines, down from 152. |
| Security | 9 | The new route reads platform tables only, behind `overview.read`, with no names or ids from inside a workspace; a test asserts the response's keys. The new data is the operator's name and email, from the session the app already fetched. No other new data is read. No inline styles remain. Light is pinned by default, like the Studio. |
| DRY | 9 | The frame, header, cards, `StatCard`, empty, error and loading states, and the theme hook are all shared with the Studio. `bo-shell`, `bo-sidebar`, `bo-nav`, `bo-tile` and the rest are deleted. |
| Clean code | 9 | The catalogue test passes (en and ar keys match, with matching placeholders). The Back Office has 330 tests, all passing. |
| Shared components and design | 9 | The app draws nothing of its own: `styles.css` only imports the shared layers. |
