# Auth release readiness — `p16-1-auth-identity`

Written for whoever approves and runs the deployment. Everything here was measured on this branch, not estimated.

## The short version

**The API on this branch cannot be deployed to production on its own.** It requires migration `0024_two_factor.sql`, and that migration has not been approved for the Railway database. Deploying the API first would break sign-in and sign-up for everyone.

Nothing has been deployed and no migration has been applied.

## 1. Why the API cannot ship ahead of the migration

better-auth's Drizzle adapter validates the schema when it is used, not at startup, and refuses with `SchemaMismatchError` when columns are missing. The two-factor plugin adds a `two_factors` table and a `users.two_factor_enabled` column.

Proven rather than assumed, in `apps/api/test/migration-readiness.test.ts`: a disposable database is put back into the shape production is in today, and sign-up then returns **500**. The api and the migration must land together, migration first.

This also means a rollback has an order. Rolling the API back to the current deployment is safe at any time — the old code never touches the new table.

## 2. What the migration does

| | |
|---|---|
| File | `packages/db/migrations/0024_two_factor.sql` |
| Statements | one `alter table users add column`, one `create table`, two `create index` |
| Destructive | no — nothing is dropped, renamed or rewritten |
| Backfill | none. The column is `not null default false`, so existing rows take the default |
| Lock | a brief `ACCESS EXCLUSIVE` on `users` for the column add. On PostgreSQL 11+ a defaulted column does not rewrite the table, so the lock is held for milliseconds, not proportional to row count |
| RLS | none, deliberately. These are platform tables like `users` and `sessions`; the row must be readable while signing in, before any workspace exists |
| Rollback | `drop table two_factors;` and `alter table users drop column two_factor_enabled;`. Nothing else references either, which a test asserts. The only data lost is two-factor enrolments |
| Data at risk | none at apply time. Existing accounts keep working and read as `two-factor disabled`, which a test asserts |

### Backup requirement before applying

Take a Railway database snapshot immediately before. The migration itself is additive and reversible, but the snapshot is what makes the decision reversible if anything unrelated goes wrong in the same window.

## 3. Deployment preconditions

| Check | State |
|---|---|
| Branch | `p16-1-auth-identity` |
| Tree | clean |
| Unit, integration, browser suites | passing (see the acceptance report) |
| Secrets in the diff | none; scanned |
| `API_PUBLIC_URL` | must be `https://api.wakeelk.org` |
| `STUDIO_ORIGIN` | must be `https://wakeelk.org` |
| Migration approval | **outstanding** |

### How those two variables are used

- `API_PUBLIC_URL` is better-auth's `baseURL` and is also what each provider's `redirectURI` is built from, so the value registered in the Google and GitHub consoles must match it exactly, scheme and host included.
- `STUDIO_ORIGIN` is the only origin allowed to start a sign-in, the only entry in better-auth's `trustedOrigins`, and the origin checked on every mutating request. A mismatch does not degrade gracefully: sign-in returns `csrf_failed`.
- The session cookie is `HttpOnly`, `SameSite=Lax`, `Secure`, prefix `wakeel`, issued by the api origin. `api.wakeelk.org` and `wakeelk.org` share the registrable domain `wakeelk.org`, so the cookie is first-party to the Studio and will not be blocked. This is the arrangement the earlier handoff flagged as a risk; the confirmed hostnames resolve it.
- The api reads the client address from `x-forwarded-for`, which Railway sets. No change needed.

## 4. Order of operations, once the migration is approved

1. Snapshot the database.
2. Apply `0024` as `app_migrator` (`pnpm db:migrate`), against the production `MIGRATOR_DATABASE_URL`.
3. Confirm `two_factors` exists and `users.two_factor_enabled` is present.
4. Deploy the api at the reviewed SHA.
5. Verify `/health/ready`, then `/v1/auth/providers` (expect `{"providers":[]}` until credentials are set), then an email and password sign-in.

If step 4 fails, redeploy the previous deployment `405f3955-dfe8-4ae9-8504-5361552fbeef`; the old code ignores the new table.

## 5. What the live API looks like now

Probed read-only, no accounts created:

| Path | Status | Meaning |
|---|---|---|
| `/health/ready` | 200 | current deployment healthy |
| `/v1/auth/session` | 401 | existing auth working |
| `/v1/auth/providers` | 404 | this branch not deployed |
| `/v1/auth/callback/google` | 404 | this branch not deployed |
| `/v1/auth/mfa` | 404 | this branch not deployed |

## 6. The approval needed, exactly

> Approve applying `packages/db/migrations/0024_two_factor.sql` to the `wakeel-production / production` database, after a snapshot, followed by an api-only deployment of `p16-1-auth-identity`.

Until that is given, this branch stays unreleased. Both halves have to be approved together, because approving only the deployment would break authentication.
