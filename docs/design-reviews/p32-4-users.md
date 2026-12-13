# Design review: p32-4 users (ADR-098 §5)

Screens: `users` (list, now with last sign-in, status and a link), `user` (detail), `user-suspended` (the same page for a suspended person), `user-suspend` (the suspend confirmation).
States shot: list in default, empty, loading, error and RTL; detail in default, loading, error and RTL; suspended in default and RTL; dialog in default and RTL. Every state in light and dark, at 1440 and 1280.

## First pass: what was wrong

| # | Found | Fix |
|---|---|---|
| 1 | RTL: the email subtitle, a bare Latin string, aligned left beside the buttons. | It reads "Email: …" / "البريد: …", so it follows the paragraph direction, like the plan and workspace pages. |
| 2 | RTL: sign-in methods were joined with an English comma ("كلمة المرور, حساب Google"). | Joined with `Intl.ListFormat` for the locale: "كلمة المرور وحساب Google". |
| 3 | The catalogue test refused "Google" as an untranslated string. | The label is "Google account" / "حساب Google", which also says what the method is. |
| 4 | The "no secrets" check in the API test was a regex that matched the method name "password". | It is now an allow-list of the response's keys, so a new field cannot appear without the test changing. |

## Second pass: checklist

| # | Question | Result | Evidence |
|---|---|---|---|
| 1 | Accent only for primary, active, links, focus | Pass | "Restore account" is the only filled button, and only when suspended. "Open" links and the active rail item are the other accents. |
| 2 | No decorative effects | Pass | Flat cards, the shared banner, and the dialog scrim. |
| 3 | Status colours only for status | Pass | A red banner and badge for suspended, green for two-factor on, a neutral badge for off. |
| 4 | Dark keeps the hierarchy | Pass | `user/rtl-dark-1280`. |
| 5 | Type scale | Pass | Shared sizes only. |
| 6 | Sentence case | Pass | "Sign out everywhere", "Suspend account", "Restore account". |
| 7 | Nothing clipped | Pass | The fact grid wraps into two rows at 1280. The Arabic workspace name is isolated with `<bdi>`. |
| 8 | Radii | Pass | Shared Card, Banner, Badge, Table and Dialog. |
| 9 | Shadows | Pass | Dialog only. |
| 10 | Spacing | Pass | The fact grid uses `gap-6`, the same as the subscription card. |
| 11 | Tables over card grids | Pass | Workspaces are a table. |
| 12 | Icons | Pass | lucide UserRound and Building2 on TypeTiles. |
| 13 | Primary action clear | Pass | One danger action and one secondary. Sign-out is disabled with no open sessions. |
| 14 | Space | Pass | Two cards, no filler. |
| 15 | RTL | Pass | Fixed above (#1, #2). Dates, the email and counts read correctly. |
| 16 | Copy | Pass | The suspend dialog says sessions end, sign-in by password or Google is refused, and nothing in the workspaces is touched. A refused sign-in shows "This account is suspended" with who to contact. |
| 17 | States | Pass | Loading and error use the shared states. A person in no workspace shows a one-line empty state. |
| 18 | Focus ring | Pass | `user-suspend/*`: the reason field is focused. |
| 19 | Unconsidered element | Pass (second pass) | First pass: the misplaced subtitle (#1) and the comma (#2). Now: none. |

## Quality gates

## Users (suspend, unsuspend, force sign-out, detail)
- Scope: migration 0036, `packages/db/src/repos/user-admin.ts`, better-auth session hooks, `apps/api/src/routes/admin-users.ts`, the Back Office user detail and list.
- What was changed:
  - Suspending marks the account and deletes every session in one transaction.
  - better-auth's `session.create.before` refuses a suspended person on every sign-in path (password, Google, the two-factor step), mapped to `account_suspended`.
  - `getSession` drops a suspended person's session as a second line of defence.
  - `session.create.after` records the last sign-in.
  - Force sign-out ends sessions without blocking.
  - The detail shows workspaces with roles (read under RLS per workspace), sign-in methods, two-factor, sessions and last sign-in.
- Dead code removed: none was there to remove; the Users list gained a link instead of a dead end.
- Shared code/components improved: `deleteSessionsForUser` is reused for force sign-out. `usePlanLabel`, `Banner` and the dialog pattern come from PR 3.
- Functional fixes: the Users list now says who is suspended and when each person last signed in.
- Security checks:
  - `users.read` / `users.write` gating is tested for customer, support and readonly.
  - Nobody can act on themselves; a live administrator must lose the grant first, so the platform cannot lose its last superadmin through this page.
  - Every change is audited with the permission used.
  - The response is an allow-list with no token, secret or session id.
  - Sessions end in the same transaction as the suspension.
- Performance checks:
  - The detail is a handful of indexed reads plus one scoped read per workspace the person belongs to.
  - The session check adds one primary-key read per authenticated request. That is the deliberate cost of defence in depth; the hook already blocks new sessions.
- Notes: API keys belong to workspaces, not people, so they are untouched (ADR-098 §5).

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | 9 | Every sign-in path is blocked in one hook. Sessions end atomically. State errors (`user_state`, `user_is_admin`). 7 HTTP tests and 4 DB tests. |
| Best Practices | 9 | better-auth's documented hook API (1.7.23, read from the installed types and the admin plugin). zod in and out. Problem documents. |
| Performance | 9 | One primary-key read per session check; the detail is bounded by the number of workspaces. |
| Security | 9 | Server-enforced at session create and read. No self-action. The admin guard. An allow-listed response. Audited. |
| DRY | 9 | Reused session deletion, plan labels, dialog and fact patterns. |
| Clean Code | 9 | One repository file and one route file, each documented. |
| Shareable / Shared | 9 | Only `@wakeel/ui` primitives. Contracts schemas are parsed in the Back Office. |

Verdict: PASS.
