# Who releases, and what stops two people releasing at once

## What went wrong, twice

**1 December.** A variable was changed on the api without `--skip-deploys`. Railway answered by
rebuilding from the connected GitHub repository's default branch, and the uploaded auth build was
gone. Every `/v1/auth` route returned 404. `/health/ready` stayed green throughout.

**10 December.** A second CLI session ran `railway up` from its own checkout of
`p18-7-studio-pro`, a branch that was never merged. It replaced the released auth build. For
roughly fourteen hours production had:

- no verification email at registration, so nobody could confirm an address;
- no rate limit on verification sends;
- no verification gate, so an unconfirmed account could create a workspace;
- `https://docs.{{PLATFORM_DOMAIN}}/errors/<code>` in the `type` of every error document — an
  unresolved placeholder naming a host that does not exist.

Nobody did anything wrong with Railway. A deployment is whatever the last caller uploaded, and
nothing in the platform knows that one upload is older than another. **No Railway setting prevents
this.** The fix has to live in the release path.

## The rule

**One release owner at a time, and only merged code is deployed.**

Releases go through `tools/release.ts`, never `railway up` by hand.

```bash
WAKEEL_RELEASE_OWNER="<your name>" pnpm release:deploy api https://api.wakeelk.org
```

`WAKEEL_RELEASE_OWNER` is required. It is recorded on the service as `WAKEEL_RELEASED_BY`, so "who
shipped this?" has an answer that does not depend on reading CLI metadata.

Use a handle — letters, digits, `.`, `-`, `_`. A full name with a space is refused, and so is
anything a shell reads as syntax. The name reaches a Windows shell command line when the lock is
written, and refusing the awkward characters is easier to be certain of than escaping them.

## What the tool refuses

| Condition | What happens |
|---|---|
| `WAKEEL_RELEASE_OWNER` unset | refused; a release has an owner |
| Working tree has uncommitted changes | refused, and `--force` does not waive it |
| `HEAD` is not an ancestor of `origin/main` | refused; merge it first, or `--force` for a rollback |
| Another release holds the deploy lock | refused, naming the holder and when their lock expires |

The revision check is the one that would have stopped 10 December. It fetches `origin/main` first,
because a checkout that has not fetched for a day believes its own stale ref — which is precisely
the state a session is in when it deploys an old branch over a newer release.

## The deploy lock

A claim of the form `holder|expiry|revision`, kept in the `WAKEEL_DEPLOY_LOCK` variable on the
service, so every session in the project can see it. Taken before the upload, released in a
`finally` — including after a failed build, because a lock left behind blocks the person fixing it.

It expires on its own after 20 minutes. A crashed release therefore costs a wait, not a project
nobody can deploy to.

**It is advisory.** A caller who runs `railway up` directly still wins, and `--force` exists. This
guards against the accident that actually happened; it is not a security boundary. Treat a refusal
as information, not as an obstacle to work around: if the lock is held, someone else is mid-release.

### If a lock is stuck

Wait for the 20 minutes, or clear it once you have checked with the holder that their release is
not running:

```bash
railway variables -s <service> --skip-deploys --set WAKEEL_DEPLOY_LOCK=
```

`--skip-deploys` matters here for the same reason it matters everywhere else in this file.

### Checking the lock without releasing anything

```bash
WAKEEL_RELEASE_OWNER="<your name>" pnpm release:deploy <service> <base-url> --dry-run
```

Runs every guard and takes and releases the lock for real, but uploads nothing. Use it to see
whether a release would be allowed right now, and to exercise the lock itself — there is otherwise
no way to find out how the lock behaves except by putting a build into production.

## Verifying a release, which is the part that counts

A green build proves nothing about what is serving. `verify` asks the running service from outside:

```bash
pnpm release:verify https://api.wakeelk.org [expected-revision]
```

It reads `/health/version` and compares it with the revision you expected, then probes the routes
that distinguish this release from what came before it. It only counts a JSON answer as the api
replying — the Studio origin serves a single-page app and falls back to `index.html`, so a check
that reads status codes alone reports health for a service it never reached.

## What this does not cover

- **The Studio has no `/health/version`.** Its revision is recorded as `WAKEEL_REVISION` on the
  service, which is checkable, but it cannot be read from outside the way the api's can.
- **Other services.** `egress`, `sandbox`, `worker` and `migrate` are deployed the same way but
  have no route checks of their own yet.
- **Concurrent releases of different services.** The lock is per service, deliberately: releasing
  the api and the Studio together is normal. Two people releasing different services at the same
  time is not blocked, and does not need to be.
