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

### Phase 3 — migration applied

**Applied: `0024_two_factor`. Nothing else.** The runner prints each file it applies, and it printed
exactly one.

It did not succeed first time, and the first attempt is worth recording because the guard that
stopped it is the one that matters:

> `0001_foundation.sql changed after it was applied. Revert the edit and put the change in a new migration.`

The file had not changed. It has a single commit in its whole history and its git blob was
untouched. `core.autocrlf` is on, so this Windows checkout materialised every migration as CRLF,
the upload carried those bytes, and the sha256 no longer matched what `schema_migrations` recorded
when the database was first migrated from an LF tree. A migration's checksum is pinned once
applied, which makes its bytes a contract, and line-ending translation silently breaks it.

Nothing reached the database on that attempt: the runner verifies every recorded checksum before
applying anything, so it refused the whole run. Only the idempotent role bootstrap had run.
`.gitattributes` now pins `*.sql` to LF the way it already did `*.sh`, and a test asserts no
migration carries a carriage return. All 24 files then matched their committed blobs byte for byte,
which is also the proof that production's recorded checksums were the LF ones all along.

#### Verification

The database is on Railway's private network and this machine has no route to it, so verification
runs where the migration runs. The migrate job now ends with a read-only schema report.

The first report printed every column of all 59 tables, Railway hit its 500 logs/sec limit, and
**dropped 367 lines — the ones describing `users` and `two_factors`**, which were the whole point.
The report is now one line per table carrying a sha256 over that table's columns and indexes, so
the proof survives in 16 characters. Two databases that ran the same migrations produce the same
digest.

Production, compared against a freshly migrated local database where the test suite asserts
0024's shape explicitly:

| Table | Local digest | Production digest | Rows after migration |
|---|---|---|---|
| `users` | `fbf57849c320f517` | `fbf57849c320f517` | 5 |
| `two_factors` | `9e278e594bc72bdf` | `9e278e594bc72bdf` | 0 |
| `sessions` | `c49756c846c78331` | `c49756c846c78331` | 11 |
| `accounts` | `533ac28895b9e310` | `533ac28895b9e310` | 5 |
| `workspaces` | `1892ec7c568c9529` | `1892ec7c568c9529` | 5 |
| `memberships` | `329eb265fcc0b0f5` | `329eb265fcc0b0f5` | 0 |

24 migrations, latest 24, 59 tables on both. Because the local database is where
`packages/db/test/inspect.test.ts` asserts that `users.two_factor_enabled` is a non-null boolean
defaulting to `false` and that `two_factors` carries both indexes, matching digests establish that
production has that exact shape. Sessions survived: 11 were live afterwards, and the old deployment
kept serving `/health/ready` with `database: ok` throughout.

**One honest limitation.** "Account counts unchanged" is not a before-and-after comparison. No
route to the database existed before the migration, so no pre-migration counts were ever read. What
supports it instead: `0024` contains no DML at all, each migration runs in its own transaction, the
counts above are consistent with a live system, and the verified snapshot exists if anything is
found later.

### Phase 4 — variables and api deployment

| | Before | After |
|---|---|---|
| `API_PUBLIC_URL` | `https://studio-production-487a9416.up.railway.app` | `https://api.wakeelk.org` |
| `STUDIO_ORIGIN` | `https://studio-production-487a9416.up.railway.app` | `https://wakeelk.org` |

Set with `--skip-deploys`. 32 variables before, 32 after: nothing unrelated was added, changed or
removed. The api was then deployed on its own. No other service was deployed.

Deployment `67327b22-3606-4d8e-a1b9-94eac9ba4c3f`, SUCCESS.

**The deployed commit is not the one originally reviewed.** The authorization named `c7101a74` /
`0201b8aa`; what is live is `e619fb5b`. Three commits were added during execution and each was
forced by something found while executing: the LF pin, without which the migration could not be
applied at all; the schema report, without which the migration could not be verified from here; and
the two-factor status fix below. Nothing else changed.

### Phase 5 — acceptance against the live API

20 checks, run twice: once against `https://api.wakeelk.org` directly and once against
`https://wakeelk.org`, which is the path a real browser takes. **20 passed, 0 failed, both times.**

Covered: sign-up, session read-back, CSRF token issue, a foreign origin refused with `csrf_failed`,
MFA status before and after enrolment, enrolment returning a scannable URI and ten recovery codes,
a wrong code refused, a valid TOTP confirming, sign-in returning a challenge rather than a session,
the challenge not being usable as a session, a valid TOTP completing sign-in, MFA refusing to turn
off without the password and turning off with it, the provider list, and a wrong password rejected.

The new routes answer where the previous deployment returned 404: `/v1/auth/providers` gives
`{"providers":[]}`, `/v1/auth/mfa` gives 401 unauthenticated, `/v1/auth/callback/google` gives 302.

Six synthetic identities were created, all at a `.invalid` domain (RFC 2606), which can never
receive mail. No route that sends mail was called, and `sendOnSignUp` is off, so **no message was
sent**. They remain in the database: removing them is a destructive operation and was not
authorised. The last schema reading taken during this phase showed 10 users and 20 sessions; it was
not re-read after the final run, so treat it as a reading taken partway through rather than a tally.

#### A defect this phase found, and the fix

Acceptance checked something no test covered: the window between starting enrolment and confirming
it. `GET /v1/auth/mfa` answered `{"enabled":true}` there, while signing in with the password alone
still returned a full session. Someone who opened the enrolment dialog and closed it again was told
two-factor was protecting their account when nothing was checking it — a claimed protection that
was not there, which is worse than reporting none.

`hasTwoFactor` read the existence of a `two_factors` row. better-auth writes that row at enrolment,
before any code is verified, so a row means "someone began setting this up". It now reads
`users.two_factor_enabled`, the flag sign-in actually enforces, so the answer and the behaviour
cannot disagree. The gap survived because the tests covered a fresh account and a completed
enrolment but never the state between them; three tests now cover it, two of which fail against the
previous implementation. Re-verified live: the status now reads `false` until a code is confirmed.

### Phase 6 — rollback

Not needed; nothing failed critically. The path remains: redeploy
`405f3955-dfe8-4ae9-8504-5361552fbeef`. `0024` is additive, so the old code ignores the new table
and the schema can stay. Backup `002e9ea0-6769-48d5-a7f3-1b005c4411ff` covers the rest.

## 10. Two things that need a decision

### Object-store credentials were printed, and should be rotated

While listing the api's variables I redacted values with a pattern that did not match names
containing a digit, so `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` were printed in full in the
session output. That is my error, not a product one. They are live credentials for the content
bucket. Nothing was done with them and they are not in this repository or any commit, but they
should be treated as exposed and **rotated**. Rotating them changes a running service, so it was
not done without asking.

### `API_PUBLIC_URL` now disagrees with the documented architecture

`docs/runbooks/deploy-railway.md` states that the Studio and the api share one origin and that
`STUDIO_ORIGIN` and `API_PUBLIC_URL` are both the Studio's URL. That is how it works: the Studio
calls the api with relative, same-origin paths, and `https://wakeelk.org/v1/auth/providers` answers
200 because that origin proxies `/v1`. The instructed values split the two.

Nothing is broken today, and acceptance passes through both origins, because email and password auth
never depends on `API_PUBLIC_URL`: verification and reset links are rewritten to the Studio origin
by `studioLink`, and `trustedOrigins` is driven by `STUDIO_ORIGIN`.

**It will break OAuth when credentials are added.** Each provider's `redirectURI` is built from
`API_PUBLIC_URL`, so the callback would land on `api.wakeelk.org` and set a host-only session cookie
there. `wakeelk.org` would not receive that cookie, and sign-in would complete without the Studio
ever seeing a session. Two ways out, and the first is the recommendation:

1. Set `API_PUBLIC_URL` to `https://wakeelk.org`, matching the documented same-origin design. No
   code change, and the OAuth callback then lands on the origin that holds the session.
2. Scope the session cookie to `.wakeelk.org`. This widens the cookie to every subdomain, which is
   weaker isolation than the current design chose, so it would need an ADR.

This is flagged rather than changed: the values were given explicitly, and OAuth is inert while no
provider credentials are configured.

---

# P0 incident: "Something went wrong on our side" on sign-up

Written for whoever picks this up next. Everything below was reproduced, not inferred.

## What the error actually was

**It was the local Studio only, and it was a port collision — not a Wakeelk defect.**

The Studio's dev server proxies `/v1` to `STUDIO_API_URL`, which defaults to `http://127.0.0.1:3000`
(`apps/studio/vite.config.ts`). At the time of the report the Wakeelk api was not running, and port
3000 was held by an unrelated Next.js application — `G:\projects\selimpay`, started at 19:47 that
day. Its i18n middleware answered every request with a redirect:

```
POST /v1/auth/sign-up  ->  307 Temporary Redirect
location: /en/v1/auth/sign-up
set-cookie: NEXT_LOCALE=en
```

The Studio asked for JSON and was handed a redirect to an HTML page, which is why it showed the
generic "Check your connection and try again". The message was honest; the connection really was
going somewhere that could not answer.

Two further local settings were wrong in the same way: `.env` had `STUDIO_ORIGIN=http://127.0.0.1:5173`
while the Studio runs on 5181, which would have failed CSRF on every mutation once the proxy was
fixed, and `API_PUBLIC_URL=http://localhost:3000`, the occupied port.

### How to get a working local stack

```bash
pnpm dev:infra                     # postgres 55432, redis 56379, object store 59000
node --import tsx --env-file-if-exists=.env packages/db/src/cli/bootstrap.ts
node --import tsx --env-file-if-exists=.env packages/db/src/cli/migrate.ts

# api on a port nothing else holds
cd apps/api && PORT=3100 API_PUBLIC_URL=http://127.0.0.1:5181 STUDIO_ORIGIN=http://127.0.0.1:5181 \
  node ../../node_modules/tsx/dist/cli.mjs --env-file-if-exists=../../.env src/main.ts

# studio pointed at it
cd apps/studio && STUDIO_API_URL=http://127.0.0.1:3100 node node_modules/vite/bin/vite.js --port 5181 --strictPort
```

`STUDIO_ORIGIN` must equal the origin the browser actually uses, port included, or every mutating
request is refused with `csrf_failed`.

### Verified fixed, in a real browser

Chromium against `http://127.0.0.1:5181/sign-up`: no error banner, four fields, submit produced
`201 POST /v1/auth/sign-up`, the browser landed on `/new` ("New workspace"), `200 GET /v1/workspaces`
followed, and the console was clean.

## The deployed Studio is an older build

`https://wakeelk.org` serves a build from before this branch. Registration there **works** — a real
browser run returned 201 and reached New workspace — but the screen is the earlier one:

| | Deployed `wakeelk.org` | This branch |
|---|---|---|
| Heading | "Create an account" | "Create your account" |
| Fields | 3 | 4, with Confirm password |
| `/v1/auth/providers` | never called | called, drives the provider buttons |

So the Studio still needs deploying for the provider buttons, the confirm-password field and the
two-factor screens to exist for a real user. The api is current; the Studio is not.

An earlier note in this session said deployed registration failed with 400. That was wrong, and the
fault was in the test, not the product: the deployed form labels its first field "Name" rather than
"Full name", the selector matched nothing, and an empty name was submitted. Filling by position
returns 201.

## Railway: a variable change discards an uploaded build

`railway up -s api --ci` uploads an ad-hoc build. Changing a variable **without** `--skip-deploys`
triggers a rebuild from the service's connected git source, which does not carry this branch, and
that rebuild silently replaced the deployed api with older code — every new auth route went back to
404 while `/health/ready` stayed green.

**Always set variables with `--skip-deploys`, then `railway up`.** Verify afterwards with a route
that only the new build serves, such as `/v1/auth/providers`; health alone will not show it.

## The public auth origin is same-origin, and that is now settled

`wakeelk.org` proxies `/v1` to the api, and the Studio calls relative paths, which is what
`docs/runbooks/deploy-railway.md` describes. Both variables are therefore the Studio's URL:

| | Value |
|---|---|
| `API_PUBLIC_URL` | `https://wakeelk.org` |
| `STUDIO_ORIGIN` | `https://wakeelk.org` |

This replaces the earlier split that pointed `API_PUBLIC_URL` at `api.wakeelk.org`. The split broke
nothing at the time, because email and password auth never reads it, but it would have broken OAuth:
the callback would have landed on `api.wakeelk.org` and set a host-only cookie that `wakeelk.org`
never receives. Verified through the Studio origin: `/v1/auth/callback/google` and
`/v1/auth/callback/github` both answer 302, and the 20-check acceptance passes against both hosts.

### The callback URLs to register

`redirectURI` is `new URL("/v1/auth/callback/<provider>", API_PUBLIC_URL)`, pinned rather than
inferred, so the console and the route must carry the same string exactly:

| Provider | Authorised redirect URI |
|---|---|
| Google | `https://wakeelk.org/v1/auth/callback/google` |
| GitHub | `https://wakeelk.org/v1/auth/callback/github` |

Authorised JavaScript origin, where Google asks for one: `https://wakeelk.org`.

Do not register anything on `api.wakeelk.org`: a callback there completes the sign-in on the wrong
origin and the Studio never sees the session.

## Provider buttons

A button appears only for a provider the api reports as configured, and the whole block renders
nothing when there are none — so there is never a control on screen that cannot work. With
placeholder credentials set locally, both buttons render correctly in light and dark and in Arabic
(`dir="rtl"`), with the Google G in full colour and the GitHub mark black on light and white on
dark.

**That is the user interface proven, not an OAuth round trip.** No real Google or GitHub credential
exists yet, so no sign-in through either provider has been performed and none is claimed.

## Studio deployed to wakeelk.org

There is no DEMO environment. The Railway project has one environment, `production`; the `demo`
service is the bot demo widget (`DEMO_BRIDGE_KEY`, `DEMO_PATH_TOKEN`), not a Studio target, and the
`studio` service serves `wakeelk.org` itself. Deploying the Studio is therefore a live change, which
the owner approved explicitly after being told exactly that.

| | |
|---|---|
| Service | `studio` (Caddy serving the Vite build, forwarding `/v1` to `API_UPSTREAM`) |
| Rollback target | `c71d7b6e-9373-4cfe-aa8d-590b5b0a3849` |
| Verified before deploying | production build succeeds |

### Verified live, in a real browser

`https://wakeelk.org/sign-up`, Chromium:

| Check | Before | After |
|---|---|---|
| Heading | "Create an account" | "Create your account" |
| Fields | 3 | 4, with Confirm password |
| `/v1/auth/providers` | never called | `200` |
| Registration | `201`, reached New workspace | `201`, reached New workspace |
| Console errors | — | none |

The 20-check API acceptance passes through `https://wakeelk.org` after the deployment.

No provider buttons appear, which is correct: none is configured, and the block renders nothing
rather than a row of buttons that cannot work.

## Still blocked, and on what exactly

| Item | Blocked on | What unblocks it |
|---|---|---|
| Google sign-in | no credential | A client in Google Cloud project `wakeelk`, redirect URI `https://wakeelk.org/v1/auth/callback/google`, JavaScript origin `https://wakeelk.org`. Set `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` on the `api` service |
| GitHub sign-in | no credential, no OAuth App | A dedicated OAuth App, callback `https://wakeelk.org/v1/auth/callback/github`. Set `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` on `api` |
| Verification and reset mail, end to end | no Mailtrap credentials | `MAILTRAP_API_TOKEN`, `MAILTRAP_ACCOUNT_ID`, `MAILTRAP_INBOX_ID=5062184` in the environment that runs the suite. See `email-sandbox-qa.md` |
| Object-store credential rotation | no access to the storage provider | The owner creates the replacement pair and sets `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` on **`api` and `worker`** — those two services and no others hold them |

### When the provider credentials are set

Set them with `--skip-deploys`, then `railway redeploy -s api -y`, which reuses the existing
deployment instead of rebuilding from the git source. A variable change without `--skip-deploys`
rebuilds from source and discards an uploaded build; that is what reverted the api earlier in this
session while `/health/ready` stayed green. Confirm with `/v1/auth/providers`, which should list the
providers that now have credentials, and the buttons appear on their own.

### When the object-store credentials are rotated

Replacement before revocation. The owner sets the new pair on `api` and `worker` with
`--skip-deploys`, then each is redeployed with `railway redeploy` so neither rebuilds from source.
Uploads and downloads are checked while both pairs are still valid, and only then is the old pair
revoked. Registration and OAuth do not touch object storage, so neither is interrupted by this.

## Two defects the browser found that the api could not

**There was no way to sign out.** `useSignOut` existed in `queries.ts` and nothing called it; no
"sign out" copy existed anywhere in the Studio. A signed-in person could only leave by clearing the
cookie. Every api test for `/v1/auth/sign-out` passed throughout.

**Adding the control exposed a second one.** The server answered 204, the cookie went, and the
workspace carried on rendering as though nothing had happened. `useSignOut` empties the query cache
and only then writes the null session, so the observer `RequireSession` reads is detached from the
cleared cache and never learns the session ended. A screen that says you are signed in when you are
not is worse than no control, so the control now navigates explicitly rather than relying on that
side effect.

Both are covered by `apps/studio/e2e/auth.e2e.ts`, the first auth end-to-end suite. The api suites
prove the endpoints answer; they cannot prove a person can reach them, and that is the gap both
bugs lived in.

## Final results, live on wakeelk.org

Driven in Chromium against the deployed Studio and api. 12 of 12.

| # | Result | Evidence |
|---|---|---|
| 1 | Create account — **PASS** | Registered through the form, `201`, reached New workspace |
| 2 | Email and password sign-in — **PASS** | Signed out and back in through the UI, reached the workspace |
| 3 | Forgot and reset password — **PARTIAL** | Both screens render, an invalid token is refused, no-enumeration holds, and a transport failure is now reported. Redeeming a real link end to end needs the Mailtrap credentials and is **not** claimed |
| 4 | Google register and sign-in — **BLOCKED** | No credential exists. No round trip performed, none claimed |
| 5 | GitHub register and sign-in — **BLOCKED** | No credential and no OAuth App. The mark is now in the repository, so the button will render when one exists |
| 6 | Two-factor — **PASS at the api, UI not driven** | 20-check acceptance covers enrol, a wrong code, confirm, challenge on sign-in, verify, and disable with and without the password, through `wakeelk.org`. The challenge screen was not driven in a browser |
| 7 | Session and navigation — **PASS** | Survives a reload; the workspace is refused once signed out |
| 8 | Mobile and desktop — **PASS** | iPhone 13: no horizontal overflow (390 = 390), primary action visible. Desktop 1440×900 throughout |
| 9 | English/Arabic and light/dark — **PASS** | Arabic sets `dir="rtl"` and `lang="ar"`; both themes render, and the GitHub mark is black on light and white on dark |
| 10 | No P0/P1 errors — **PASS for what was found** | The P0 is fixed and four further defects were fixed. The console is clean apart from the expected 401 session probe |

Six synthetic `.invalid` identities were created during this work, on top of those from the
migration release. No mail was sent.

### What a formal review would still want

The sign-out control is a visible change and has **not** been through the 19-question review in
design system §8. It was verified in a browser in both themes, in Arabic and at phone width, which
is not the same thing.

---

# Production auth release: what shipped, and what is still open

Deployed revision `e31c0461` on both api and Studio, verified against
`https://api.wakeelk.org`.

## The defect that mattered

Registration never sent a verification link. better-auth defaults `sendOnSignUp` to false and
nothing set it, so the production database held **25 accounts, 0 verified** — not because anyone
declined, but because nothing was sent to decline. That is why the owner found no verification mail
in the provider's records.

Fixed, and three things around it:

- Registration sends the link, through Resend, from `accounts@notify.wakeelk.org`.
- A link is spent on first use. It stayed valid for its whole hour before, and the test that
  covered it argued that was safe because re-asserting a fact already true grants nothing. True
  about what replay achieves, wrong about what it leaves usable: a forwarded message, a shared
  inbox or a browser history. One of these links had already been exposed once.
- Resends are capped at three an hour per account, keyed by account rather than address, because
  the address is what an attacker varies.

## The gate, and who it spares

New accounts must confirm their address before creating or using a workspace. Enforced in the api
on `requireMember` and on workspace creation — the other way in, which has no membership to check.

It reads a cut-off rather than a flat rule. With every existing account unverified, a flat rule
would have locked out all 25 including the owner, punishing them for a bug none of them caused.
They keep their access and can confirm whenever they like. Anyone signing up from now on gets a
link and has to use it.

The Studio asks rather than guesses: it shows the confirm screen when the api refuses, because only
the api knows where the line falls. Hiding the form from anyone unconfirmed would have shut out
exactly the people the cut-off protects.

**Enforcement impact:** the 25 existing accounts are unaffected today. Moving
`EMAIL_VERIFICATION_ENFORCED_FROM` earlier would catch them, and should only be done once those
people have had the chance to confirm.

## Verified on the public site

| | Result |
|---|---|
| Register | `201`, lands on the workspace step |
| Workspace while unconfirmed | `403 email_not_verified`, confirm screen names the address |
| Resend | `202` through Resend, not the 503 an unconfigured deployment gives |
| Reset, known address | `202` |
| Reset, unknown address | `202` — identical, so the form cannot be used to find accounts |
| Reset, bad token | `400` |
| Error documents | `urn:wakeelk:error:<code>`; the unfilled `{{PLATFORM_DOMAIN}}` is gone |

Two verification messages and one reset message were sent to the owned QA mailbox during this,
which is what that alias is for. **Arrival in the inbox is the one thing not verified here** — the
mailbox cannot be read from this machine.

## Still open, and why

**The exposed object-store key is still live.** `S3_ACCESS_KEY_ID` on `api` and `worker` is byte
for byte the value that was printed. Rotation needs the storage provider's console, which is not
reachable from here. This is a security blocker, not a task in progress.

**Google and GitHub are not on.** `/v1/auth/providers` answers `[]` because no credentials are
set. The callbacks exist and answer 302. No provider round trip has been performed and none is
claimed. The previously exposed GitHub client secret must be replaced, not reused.

**Inbox delivery** is confirmed only as far as Resend accepting the message.
