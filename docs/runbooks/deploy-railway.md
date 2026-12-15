# Deploying to Railway (internal testing)

> Superseded on 2026-12-15 by `deploy-hostinger.md` (ADR-111). Railway project `ai-agent` is stopped; kept for history.

Status: **internal testing only, test data only.** This deployment runs the top of the PR stack
(`p6-5-autonomy-engine`), which includes 🔒 tasks still waiting for review. No real customer data goes
in until those PRs are approved and the gaps below are closed.

## Layout

One Railway project, `wakeel-production`, one environment, eight services. Only the Studio has a
public address; everything else talks over Railway's private network (`<service>.railway.internal`).

| Service | Source | Port | Public |
|---|---|---|---|
| `studio` | `apps/studio/Dockerfile` (Vite build + Caddy) | `$PORT` | yes; serves the Studio and forwards `/v1/*` to the api |
| `api` | `apps/api/Dockerfile` | 3000 (`PORT=3000` set on the service) | no, only through the Studio's `/v1` |
| `worker` | `apps/worker/Dockerfile` | none | no |
| `egress` | `apps/egress/Dockerfile` | 4400 | no |
| `sandbox` | `apps/sandbox/Dockerfile` | 4300 | no |
| `migrate` | `packages/db/Dockerfile` | none; runs `db:bootstrap`, then `db:migrate`, then prints a read-only schema report, then exits | no |
| `postgres` | `pgvector/pgvector:0.8.7-pg17-bookworm` (pinned digest, as in `docker-compose.yml`) with a volume | 5432 | no |
| `Redis` | Railway's Redis template | 6379 | no |
| `wakeelk-site` | `apps/marketing/Dockerfile` (pre-rendered static site + Caddy, ADR-076) | 8080 | no; the Studio forwards the site's paths on `wakeelk.org` to it (`SITE_UPSTREAM`, default `wakeelk-site.railway.internal:8080`) |

The Studio and the api share one origin, so the session cookie is first-party and the Origin header
is the Studio's (task 1.2). `STUDIO_ORIGIN` and `API_PUBLIC_URL` are both the Studio's URL.

Railway's managed Postgres has no pgvector, so Postgres runs from the same image as local development,
with `PGDATA` in a subdirectory of the volume.

## Variables

Every service sets `RAILWAY_DOCKERFILE_PATH` to its Dockerfile. Secrets are generated with
`openssl rand` and set straight into Railway; they are never committed, printed or put in a PR.

| Service | Variables |
|---|---|
| `migrate` | `SUPERUSER_DATABASE_URL`, `APP_MIGRATOR_PASSWORD`, `APP_RW_PASSWORD`, `APP_ADMIN_RO_PASSWORD`, `MIGRATOR_DATABASE_URL`. The only service that holds the superuser URL. |
| `api` | `DATABASE_URL` (app_rw), `REDIS_URL=${{Redis.REDIS_URL}}`, `AUTH_SECRET`, `ADMIN_AUDIT_IP_KEY` (recommended, ADR-103: `openssl rand -base64 32`; unset, it is derived from `AUTH_SECRET`), `STUDIO_ORIGIN`, `API_PUBLIC_URL`, `EGRESS_URL`, `EGRESS_TOKEN`, `MASTER_KEY`, `PORT=3000` |
| `worker` | `DATABASE_URL` (app_rw), `REDIS_URL`, `EGRESS_URL`, `EGRESS_TOKEN`, `EGRESS_CAPABILITY_KEY`, `SANDBOX_URL`, `MASTER_KEY` |
| `egress` | `EGRESS_TOKEN`, `EGRESS_CAPABILITY_KEY` |
| `sandbox` | `EGRESS_URL`, `SANDBOX_HOST=::`, `NODE_ENV=development` (see below) |
| `studio` | `API_UPSTREAM=api.railway.internal:3000` |

Model provider keys are not platform variables. No service calls a model yet (the Autonomous Node is
wired into the worker in 6.6+); when it is, a workspace adds its own key in Settings → Models (BYOK).

## Deploying

```bash
railway up -s migrate --ci     # roles and migrations; safe to run again
railway up -s egress --ci
railway up -s sandbox --ci
railway up -s api --ci
railway up -s worker --ci
railway up -s studio --ci
```

The public site has no repository source, so Railway never rebuilds it from `main` on its own. Deploy
it from a minimal `git archive` copy, run from a checkout linked to `wakeel-production` (the CLI picks
the project from the current directory, not from the uploaded path):

```bash
railway up "$COPY" --path-as-root -s wakeelk-site --ci
```

The image builds the indexable site by default; policy drafts stay `noindex`. `BUILD_MODE=preview`
marks every page `noindex`. A change to the site's routes must also be added to the `@site` matcher in
`apps/studio/Caddyfile`, and the Studio redeployed.

Upload one service at a time; parallel uploads time out.

## Known gaps before real customers

1. **The sandbox runs without gVisor.** Railway does not offer the `runsc` runtime, `--read-only` or
   `--cap-drop ALL`, so layer 3 of the sandbox (docs/security/sandbox-review.md §5) is missing. The
   service refuses to start in production on an unverified runtime; here it runs with
   `NODE_ENV=development` so that guard does not apply. `SANDBOX_RUNTIME_VERIFIED` is **not** set,
   because it would be false. Layers 1 and 2 (QuickJS WASM, the guest API) still apply. Real customer
   code needs a host with gVisor (task 15.5/15.6).
2. **Egress network policy.** The egress service's address policy blocks private ranges, but Railway
   has no per-service network policy, so the first guard of ADR-020 (only egress may reach the
   internet) is not enforced; the bearer token is the only guard between services.
3. **Backups.** The Postgres volume has no scheduled backup yet.
4. **Domain.** The Studio uses the generated `*.up.railway.app` address.

---

# Deployment source drift: why older code keeps coming back

Read-only audit of Railway project `c7d6bd2b-4423-4055-a150-2b2e91330424`, environment `production`.
Every claim below is from the deployment records, not inference.

## There are two causes, not one

### 1. A variable change rebuilds from GitHub `main`

`api`, `studio`, `worker`, `migrate`, `sandbox`, `parser` and `egress` all have a GitHub repository
as their source: `EyadSofian/wakeel`. There is no deployment trigger on any of them, so a push does
**not** deploy — but the source is still a repository, and when Railway is asked to redeploy for a
reason of its own, that is where it builds from, at the repository's default branch.

Proof, from the api's deployment list:

| Deployment | Created | Origin |
|---|---|---|
| `67327b22` | 19:01:50 | this session, the auth build |
| **`a4d7f9ba`** | **19:50:39** | **GitHub `main` @ `d39839c6`, "Merge pull request #189"** |
| `2adb1331` | 19:52:31 | this session, restoring it |

`a4d7f9ba` has no CLI caller and names a branch and a commit. It was created in the same second a
variable was set on the api service without `--skip-deploys`. Every `/v1/auth/*` route returned 404
afterwards, and `/health/ready` stayed green the whole time.

**`railway up` does not change the source.** It uploads a build; the service still points at the
repository, so the next Railway-initiated rebuild goes back to `main`.

### 2. Other CLI sessions deploying their own checkout

Each CLI deployment records which session made it. They do not all come from the same one:

| Service | Deployment | Created | Session |
|---|---|---|---|
| studio | `38eacddf` | 21:08:10 | this session |
| studio | **`7ff474f6`** | **21:18:32** | **`4fae7615…` — a different session** |
| api | **`bee6348b`** | **21:18:32** | **`4fae7615…`** |
| api | **`25c46634`** | **21:52:36** | **`0405c5bc…` — a third session** |

Two other sessions have deployed to this production project, from their own working trees. The
`21:18:32` pair replaced both services in the same second. Nothing in Railway's settings prevents
this, and nothing in this repository can: anyone with project access running `railway up` replaces
whatever is deployed.

**This is the cause of the current state**, not the variable change. The variable change happened
once and was corrected within two minutes.

## What is live right now

`25c46634` on the api, from session `0405c5bc`, and `7ff474f6` on the Studio, from `4fae7615`.
Neither is the auth release:

```
.  health           /health/ready                200
X  providers        /v1/auth/providers           404   (auth build only)
X  mfa              /v1/auth/mfa                 404   (expected 401)
X  oauth callback   /v1/auth/callback/google     404   (expected 302)
.  session          /v1/auth/session             401
```

Sign-up and sign-in still work, because those routes predate this release. **Two-factor, the
provider list and the OAuth callback are not deployed.** No Google or GitHub credential can be
switched on against this build: the callback it would redirect to does not exist.

The database is ahead of it, and harmlessly so: migration `0024` is applied, and the older api
never touches the table it added. There is no schema mismatch to resolve, in either direction.

## Making the live build verifiable

Until now the only way to tell which build was serving was to ask which routes answered. The api
now reports it: `GET /health/version` returns the revision it was built from, taken from
`WAKEEL_REVISION` or Railway's own `RAILWAY_GIT_COMMIT_SHA`.

`pnpm release:verify <url>` checks it, together with the five routes that separate this release
from what came before. A missing `/v1/auth/providers` is the clearest single signal of drift: it
needs no session, and anything older answers 404. Run against the live site now, it fails, which is
correct.

`pnpm release:deploy <service> <url>` is the safe procedure: refuse a dirty tree, record the
rollback reference, set the revision **staged** so Railway does not answer by rebuilding `main`,
upload, wait for the new revision to answer, then verify.

## What would actually stop this, and what it costs

Neither is applied: both change deployment settings, and the brief asks for their effects first.

**A. Pin the services to a release branch instead of `main`.** A Railway-initiated rebuild would
then produce the intended code rather than older code. It keeps builds reproducible from git, which
is the better long-term position. The cost is that a trigger on that branch usually also means
autodeploy on push to it, which is a change in how releases happen and should be a deliberate
choice, not a side effect of fixing this.

**B. Disconnect the GitHub source from `api` and `studio`.** A variable change then has no
repository to fall back to and redeploys the existing image. This removes cause 1 completely and is
the smaller change, but it also gives up reproducible builds from git: the deployed artefact would
only ever come from someone's working tree, which is how cause 2 happens.

**Recommendation: A, pinned to a reviewed release branch, with autodeploy off if Railway allows the
trigger without it.** It fixes the fallback without giving up git as the source of truth.

**Neither addresses cause 2.** Concurrent sessions deploying to production is not a Railway setting;
it is a question of who is allowed to run `railway up` against this project. That one needs an
answer from the owner, not a configuration change.

## Verify against the api's own origin

`pnpm release:verify https://api.wakeelk.org` — not `https://wakeelk.org`.

The Studio's Caddy forwards only `/v1/*` and falls back to `index.html` for everything else, so
`https://wakeelk.org/health/ready` answers **200 with a page**, having never reached the api. A
check that reads only the status code passes on that, which is worse than no check: it reports
health for a service it did not reach. An earlier reading in this runbook was taken that way and
was wrong about the api being healthy — it was the Studio answering.

`release:verify` now requires a JSON body, and says "a page, not the api" when it gets HTML. The
`/v1` checks are meaningful through either origin; health and version only through the api's.

---

## Pinning the branch does not hold. Disconnecting the source is the only thing that will.

Tested on the live services, not reasoned about. `serviceConnect` was used to point `api` and
`studio` at `release/wakeelk-auth-integration`. Four deployments followed, in this order:

| Deployment | Time | Built from | |
|---|---|---|---|
| `a1c7caad` | 23:51:38 | `release/wakeelk-auth-integration` | the deploy `serviceConnect` triggered |
| `e6c180e0` | 00:01:06 | **`main` @ `1978d875`** | after a variable change without `--skip-deploys` |
| `564a2e2e` | 00:09:44 | `release/wakeelk-auth-integration` @ `b72afec4` | `railway redeploy --from-source` |
| `d73c0f42` | 00:09:48 | **`main` @ `1978d875`** | four seconds later |

The branch given to `serviceConnect` applies to the deployment that call starts, and to nothing
after it. Every rebuild Railway begins on its own goes to the repository's default branch. Neither
`main` build carries an `agent`, a `cliCaller` or a session id, so neither came from a person or
another session: they are the platform rebuilding its configured source.

That is the whole mechanism, and it explains the original report exactly. `railway up` uploads a
build but leaves the source pointing at the repository, so the next platform-initiated rebuild —
a variable change, a restart, anything — replaces it with `main`. The service looks healthy
throughout, because `main` is a working build of an older product.

**So the two options are not equally good, and the first one does not work:**

- **Pin the branch.** Tried. Does not survive. Keep it only as a way to make the *next* deploy come
  from the right place, never as protection.
- **Disconnect the GitHub source** (`serviceDisconnect` on `api` and `studio`). With no repository
  attached there is nothing to fall back to: a variable change redeploys the image that is already
  there. This is the only arrangement tested here that cannot silently substitute older code.

The cost of disconnecting is real and should be said plainly: builds then come only from an
uploaded working tree, so the deployed artefact is no longer reproducible from a commit alone.
`WAKEEL_REVISION` and `/health/version` exist precisely to close that gap — the release script
records the commit it uploaded, and the running service reports it, so a build can still be traced
to a revision even though the platform did not build it from one.

### Until it is disconnected

Every configuration change must use `--skip-deploys`, and `pnpm release:verify
https://api.wakeelk.org` must be run afterwards. Not because the procedure is good, but because the
platform will otherwise reach for `main` and nothing will say so.

---

## The fix, and the deployment that proves it

`api` and `studio` no longer have a GitHub repository attached. With no source to fall back to,
Railway answers a configuration change by redeploying the image that is already running.

Tested by repeating the exact action that destroyed the release twice:

```
BEFORE  revision b72afec4  startedAt 00:16:41
        railway variables -s api --set WAKEEL_RELEASE_CHANNEL=production   (no --skip-deploys)
AFTER   revision b72afec4  startedAt 00:21:04     held for five minutes
```

The service restarted — `startedAt` moved — so the change was applied. The revision did not move,
because there was nothing to rebuild from. The same command half an hour earlier produced
`main@1978d875` and took every `/v1/auth` route with it.

`worker`, `migrate`, `sandbox`, `parser` and `egress` still have the repository attached. They were
out of the approved scope and were left alone, but the same thing can happen to them: a variable
change on `worker` will rebuild it from `main`. Worth deciding on separately.

### What this costs, and what covers it

A deployed build is no longer reproducible from a commit by the platform. `/health/version` is what
covers it: the release script records the commit it uploaded in `WAKEEL_REVISION`, the service
reports it, and `pnpm release:verify` compares it. The endpoint also says whether the answer came
from Railway's own git metadata or from that variable, so a stale variable cannot quietly vouch for
code it never built.

### Deployed

| | |
|---|---|
| Integration branch | `release/wakeelk-auth-integration` |
| api revision | `b72afec4`, `source: upload` |
| Studio | built from `9bf3ee8e`; identical to `b72afec4` apart from this document |
| Rollback, api | `24af4c22` (the pre-release build) |
| Rollback, Studio | `7ff474f6` |
| Migration state | 24 applied, latest `0024`. Nothing to run; main added none |

### Acceptance, on the public site

`pnpm release:verify https://api.wakeelk.org` passes: health, `/v1/auth/providers`, `/v1/auth/mfa`,
`/v1/auth/callback/google` and `/v1/auth/session` all answer as the auth build should.

Twelve checks through the deployed Studio in a browser, all passing: register, workspace, session
across a reload, sign out with its notice, sign back in, a wrong password refused with the right
message, the forgot-password screen, an invalid reset link, Arabic switching to RTL, the dark
theme, and a phone viewport with no horizontal overflow.
