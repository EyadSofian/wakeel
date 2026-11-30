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

---

## 7. Preflight run, with authorization granted

The owner approved the snapshot, the migration, the two variable updates and an api-only deployment. Phase 1 was run in full. Every gate that can be checked from this machine passes:

| Gate | Result |
|---|---|
| Branch | `p16-1-auth-identity` |
| Commit | `c7101a74`, local and remote identical |
| Working tree | clean |
| Migration numbering | contiguous, `0001` … `0024`, no gaps |
| Migration chain rehearsal | 22 tests, full chain applied to a disposable database |
| Destructive statements in `0024` | none. The only `delete` is `on delete cascade` inside a foreign key |
| Unexpected schema changes | none; `0024` is the only migration added |
| Secrets in the diff since the deployed state | none |
| Live API health | `/health/ready` 200, `/v1/auth/session` 401 — existing auth working |
| Schema compatibility | proven both ways: the api fails on the old schema, and existing accounts keep working after the migration |

**Phase 2 could not start, so nothing after it was attempted.**

## 8. Why execution stopped, and the exact unblock

This machine has no authorized path to the production database or to Railway:

| Path | State |
|---|---|
| `railway whoami` | `Unauthorized`. The stored OAuth token has expired and `railway login` needs an interactive browser |
| `RAILWAY_TOKEN` / `RAILWAY_API_TOKEN` | not set |
| Linked Railway project in the repo | none |
| `.env` `MIGRATOR_DATABASE_URL` | points at `127.0.0.1:55432`, the local development database — not production |

So the snapshot in Phase 2 cannot be taken or verified. This runbook's own rule, and the authorization's first condition, both say to stop there rather than migrate without a verified backup. Applying a migration to a production database with no snapshot is precisely the step that must not be improvised, so no attempt was made to find another way in.

### What would unblock it

Any one of:

1. **A Railway project token** exported as `RAILWAY_TOKEN` in the environment this runs in. That is the least-privilege option and is scoped to the one project.
2. **An interactive `railway login`** performed by someone at the machine, after which this can proceed unattended.
3. **Someone with access runs section 4 directly.** Every step is written out there; nothing in it needs this session.

Whichever route, the ordering in section 4 holds: snapshot, migrate, verify the schema, then deploy the api. The api must not go first.

---

## 9. Execution log

### Phase 1 — preflight

Re-run after Railway access was restored. Every gate in section 7 still passes; branch
`p16-1-auth-identity` at `0201b8aa`, local and remote identical, working tree clean.

### Phase 2 — backup, verified

Railway CLI access was restored by interactive browserless login. Project `wakeel-production`
(`c7d6bd2b-4423-4055-a150-2b2e91330424`), environment `production`, confirmed linked.

Direct database access from the operator machine is not possible and was not forced: the database
is on Railway's private network (`postgres.railway.internal` does not resolve outside it),
`railway connect` does not recognise this custom Postgres service, and `railway ssh` needs a
registered key. The snapshot was therefore taken through Railway's own API against the volume
instance, which is the supported path and does not require database credentials.

| | |
|---|---|
| Volume instance | `dee6066b-fb17-4744-857f-78d537bd5b4e` (postgres, READY, 1156 MB) |
| Pre-existing backups | none. This is the first snapshot this volume has ever had |
| Backup id | `002e9ea0-6769-48d5-a7f3-1b005c4411ff` |
| Name | `pre-0024-two-factor-20261130T182758Z` |
| Created | 2026-11-30T18:28:00.877Z |
| Provider snapshot | `externalId` present (`vs_1796…`), so it exists in the storage backend |
| Referenced | 1156 MB — the whole live volume |
| Expires | never (`expiresAt` null) |

**How completion was established.** Railway's backup type has no status field, so the sizes are the
signal. Immediately after creation `usedMB` was `null` and then `0`, which is why it was not treated
as done on sight: it was polled until it settled at `2 MB` against `referencedMB: 1156`. That shape
is what a complete first snapshot looks like — it references the entire volume while consuming
almost no new space, because every block is still shared with the live volume.

**On restorability.** `volumeInstanceBackupRestore(volumeInstanceBackupId, volumeInstanceId,
replicaServiceIds, wipeServiceIds)` exists and accepts this backup id, so the recovery path is real
and identified. It was deliberately **not** exercised: restoring is destructive to the live volume,
and the authorization excludes destructive database operations. Restorability is therefore
established by the snapshot existing in the storage backend at full referenced size with a working
restore entry point — not by a test restore, which would have destroyed the thing it was proving.
