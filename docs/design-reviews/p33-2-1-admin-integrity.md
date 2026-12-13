# Review: p33-2 PR 1, Back Office integrity (ADR-103 §§1–4)

No screen changes in this PR: it is the API, the database layer and the contracts under the Back Office. Nothing the Back Office renders changed shape: the wire format is the same JSON, and every field a screen reads is in the new schemas. Screens and their states are reviewed in the later p33-2 reviews (`p33-2-2-step-up.md` onwards), which change what is visible.

## Back Office API integrity
- Scope: `apps/api/src/admin.ts`, `apps/api/src/params.ts`, `apps/api/src/routes/{admin,admin-users,plans,subscriptions}.ts`, the Studio routes that cast a path id, `packages/db/src/repos/{admin,user-admin,sessions,plans,subscriptions}.ts`, `packages/contracts/src/{admin,admin-api,admin-users,errors}.ts`, `packages/config/src/variables.ts`.
- What was changed:
  - Every administrative mutation (22 routes: trials, grants, administrators, people, plans, subscriptions) runs through `adminChange` or `adminWorkspaceChange`, which write the audit entry in the change's own transaction. The bootstrap grant does the same. `auditAdmin`, which wrote on a separate connection after the commit, is gone.
  - Platform repositories that change rows take `PlatformDb` (pool or transaction). Their own transactions become savepoints, so nothing else about them changed.
  - `ip_hash` is HMAC-SHA256 under `ADMIN_AUDIT_IP_KEY`, or an HKDF key derived from `AUTH_SECRET` when that is unset. The source is logged at boot, never the key.
  - `roleWithin` (contracts) is the ceiling for `admins.write`. `grantAdmin` and `revokeAdmin` check it inside the transaction, with the live grant row locked (`for update of platform_admins`). A refusal is the new `admin_role_ceiling`.
  - Every admin path id is parsed with zod (`pathParams`). Every admin response is parsed with its contract (`AdminMe`, `PlatformOverview`, `PlatformActivity`, `PlatformUserList`, `PlatformWorkspaceList`, `AdminWorkspaceState`, `AdminTrial`, `AdminList`, `AdminAuditPage`, `AdminCreated`, `SessionsEnded`; plans and subscriptions already were).
  - `listPlatformWorkspaces` takes the injected clock for `trialStatus` instead of `Date.now()`.
- Dead code removed:
  - `auditAdmin`;
  - the bare `ipHashOf`;
  - three copies of the `ListQuery` / audit-query zod objects, now named once;
  - four hand-rolled param helpers (`workspaceParam` in admin.ts and studio.ts, `userParam`, `subscriptionParam`'s cast);
  - three copies of the test helper `adminWith` (now `test/admin-helpers.ts`).
- Shared code/components improved:
  - `pathParams` is used by 21 call sites across admin and Studio routes (from 41 casts to 20).
  - The 20 left are Bridge, emulator, connections, models and OAuth routes that already parse right after the cast and answer `validation_failed`; changing them would change the published Bridge contract.
- Functional fixes:
  - A failed audit write now rolls back the change, where before the change stood unrecorded.
  - `PUT /v1/admin/plans/versions/:id` read its "before" outside the transaction it changed in, so a concurrent edit could be misreported. It now reads it inside.
  - The public plans cache is dropped only after the commit.
- Security checks:
  - Tests first. `test/admin-hardening.test.ts` was run against the old code before the change: 7 of 11 failed, covering:
    - the rollbacks (suspension, workspace grant, administrator grant);
    - the keyed hash;
    - both ceiling cases;
    - malformed ids.
  - With the change, 11 of 11 pass.
  - The rollback test installs a failing trigger on `admin_audit_log` as superuser and checks the user row, the session, the tenant grant row and the `platform_admins` row are untouched.
  - Contracts unit tests cover `roleWithin` (superadmin, subset, superset, copied superadmin key, no role).
  - `test/audit-ip-key.test.ts` covers the configured key, the HKDF fallback (stable, distinct from the secret, changes with it) and the hash.
  - The key is a `secret: true` config variable, never logged; `.env.example` and the Railway runbook name it.
  - Existing suites (admin, admin-users, plans, subscriptions, auth, rbac) still pass. Results are in the PR description.
- Performance checks:
  - One transaction per mutation instead of two round trips, so the audit write no longer takes a second pool connection.
  - The ceiling check adds one indexed read (`platform_admins_live_user_idx`) to a rare action.
  - Response parsing is a zod pass over at most 100 rows.
- Notes:
  - HKDF fallback vs. a required variable is Eyad's call (ADR-103 §2): the fallback keeps every deployment working and still keyed.
  - Rows written before this change keep unkeyed hashes; they cannot be re-keyed because addresses were never stored.

## Scores

| Gate | Score | Evidence |
|---|---|---|
| Enterprise Quality | 9 | Atomic audit, ceiling with a row lock, defined key fallback, tests for each failure. |
| Best Practices | 9 | Repository handles that compose into one transaction; zod in and out; tests written and run red first. |
| Performance | 9 | One fewer connection per admin write. Extra work is one indexed read on admin grants only. |
| Security | 9 | Every gap in the audit's security list for the API is closed and tested. Step-up is the next PR, which is why this is not higher. |
| DRY | 9 | One audit path, one param parser, one test helper, one list-query schema. |
| Clean Code | 9 | `auditAdmin` and four param helpers removed. Each route reads change, then entry. |
| Shareable | 9 | `admin-api.ts` schemas are what the Back Office will infer its types from in PR 3. |
