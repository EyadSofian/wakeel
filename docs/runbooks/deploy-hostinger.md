# Production on the Hostinger VPS (ADR-111)

Since 2026-12-15 production runs on one Hostinger KVM 8: `root@191.45.2.99`
(`srv2277040.hstgr.cloud`, Paris), 8 vCPU, 32 GB, 400 GB NVMe, Ubuntu 26.04, Docker Compose.
Railway project `ai-agent` is stopped; this replaces `deploy-railway.md`.

## Access

SSH with a key only (password login is off, `/etc/ssh/sshd_config.d/00-wakeel-hardening.conf`).
The firewall (ufw) allows 22, 80 and 443. Only the `edge` container publishes ports.

```bash
ssh root@191.45.2.99
cd /opt/wakeel
docker compose ps
docker compose logs -f --since 10m worker
```

## Layout of /opt/wakeel

| Path | What |
|---|---|
| `compose.yml`, `Caddyfile` | from `infra/hostinger/` |
| `revisions.env`, `.env` | the commit each image is built from (`.env` is a copy compose reads) |
| `env/*.env` | secrets, mode 600, written by `export-railway-env.py`; never in git, never printed |
| `src/<sha>/` | `git archive` trees the images build from |
| `build.sh` | builds `wakeel/<service>:<sha>` for every service |
| `backup.sh`, `backups/` | daily backup, see below |

## Public names

All A records point at `191.45.2.99`, TTL 300, in Hostinger DNS (hPanel). Caddy gets the
certificates on its own.

| Name | Service |
|---|---|
| `wakeelk.org` | studio (site, Studio, `/v1`, `/admin`) |
| `www.wakeelk.org` | redirect to `wakeelk.org` |
| `api.wakeelk.org` | api (Bridge clients, webhooks) |
| `files.wakeelk.org` | objects (RustFS); presigned uploads and downloads, CORS allows `https://wakeelk.org` |
| `demo.wakeelk.org` | demo; the link is `/try/<DEMO_PATH_TOKEN>/` |
| `chatwoot.wakeelk.org` | adapter-chatwoot |

Do not add a name to the `Caddyfile` before its DNS record points here: each failed certificate
attempt counts against Let's Encrypt's limit of 5 failures per name per hour.

## Release a service

1. Merge to `main`. Push the tree:
   `git archive <sha> -- . ':!docs' ':!apps/studio/tests' ':!apps/back-office/tests' ':!examples' | ssh root@191.45.2.99 "mkdir -p /opt/wakeel/src/<sha> && tar -x -C /opt/wakeel/src/<sha>"`.
   Without the excludes the tree is 220 MB (Studio screenshot baselines); with them about 16 MB.
2. Set the service's `REV_*` in `revisions.env`, `cp revisions.env .env`, run `./build.sh`
   (or one `docker build` line from it).
3. Migrations first when the release has any: `docker compose run --rm migrate`.
4. `docker compose up -d <service>`; check `curl https://api.wakeelk.org/health/version`.

A variable change: edit `env/<service>.env`, then `docker compose up -d <service>`.

## Backups

`backup.sh` runs at 02:30 UTC (`/etc/cron.d/wakeel-backup`, log `/var/log/wakeel-backup.log`):
full `pg_dumpall` and a Redis snapshot into `backups/`, kept 14 days, mode 600. Hostinger's weekly
VPS backup also holds them.

Off-host copy: put an S3-compatible bucket's rclone settings in `env/backup-remote.env` (mode 600):

```
RCLONE_CONFIG_OFFSITE_TYPE=s3
RCLONE_CONFIG_OFFSITE_PROVIDER=Cloudflare
RCLONE_CONFIG_OFFSITE_ENDPOINT=https://<account>.r2.cloudflarestorage.com
RCLONE_CONFIG_OFFSITE_ACCESS_KEY_ID=...
RCLONE_CONFIG_OFFSITE_SECRET_ACCESS_KEY=...
OFFSITE_PATH=offsite:<bucket>/wakeel
OFFSITE_CRYPT_PASSWORD=<output of: docker run --rm rclone/rclone:1.71 obscure "$(openssl rand -base64 32)">
OFFSITE_CRYPT_SALT=<the same, run again>
```

From then on every run also copies the dumps and syncs the object store there, **encrypted**
(security audit F-09): an rclone `crypt` remote over `OFFSITE_PATH` encrypts contents and file
names, so the bucket holds nothing readable. Without both crypt values the run copies nothing and
fails. Write the two plain passphrases (before `obscure`) in the password manager as well: if this
server is lost they are the only way to read the off-site copy. Until the file exists the log says
"offsite copy skipped".

Restore check, monthly (`/etc/cron.d/wakeel-restore-check`, log `/var/log/wakeel-restore-check.log`):

```
0 4 1 * * root /opt/wakeel/restore-check.sh >> /var/log/wakeel-restore-check.log 2>&1
```

It downloads the newest dump from the encrypted copy, loads it into a throwaway Postgres with no
network and checks that workspaces came back ("restore check ok: … restored N workspaces"). A
"FAILED" line means the off-site backup cannot be trusted: fix it before anything else.

Restore a dump: stop the app services, then
`zcat backups/pg-<date>.sql.gz | docker compose exec -T postgres psql -U postgres -d postgres`
(the dump carries `--clean`; "role postgres already exists" and "current user cannot be dropped"
are expected).

## The move from Railway (2026-12-15), for the record

1. Inventory: 13 Railway services; Postgres 140 MB, Redis 46 keys, bucket 6,300 objects (505 MB).
   The `reranker` was not moved: nothing called it, and it was $104 of the project's $129 that month.
2. Rehearsal while Railway served traffic: images built from each service's running commit,
   `pg_dumpall` restored (83 tables, migration 40), bucket copied with rclone (`copy-bucket.sh`,
   0 differences), every health check green, a real demo turn streamed end to end.
3. Cutover at 03:55 EET: `railway scale … =0` did **not** stop the services (it redeployed them
   with 0 configured replicas and they kept serving); `railway down -s <svc> -y` did. Final
   `pg_dumpall` and Redis RDB taken with no app connections, restored by `cutover-restore.sh`
   (Redis loads the RDB with AOF off, then turns AOF on). Row counts matched Railway exactly.
4. DNS: `@` was an ALIAS to Railway (not an A record) and `api` a CNAME with a 4-hour TTL; both
   replaced by A records. Caddy ran a staged Caddyfile without `wakeelk.org` and `api` until their
   records pointed here.
5. Railway: every deployment removed with `railway down`; on Eyad's go-ahead the Postgres and Redis
   volumes (purged by Railway on 2026-12-17) and the bucket were deleted. The services remain as an
   empty shell.

## Open items

- `env/backup-remote.env`: needs a bucket and keys from Eyad (Cloudflare R2 or Backblaze B2).
- gVisor (`runsc`) for the sandbox, then `SANDBOX_RUNTIME_VERIFIED` (Railway gap 1 can close here).
- A Hostinger target in `tools/release.ts`; until then release by hand as above.
- The demo link and the Chatwoot webhook must use `demo.wakeelk.org` and `chatwoot.wakeelk.org`;
  the old `*.up.railway.app` addresses no longer answer.
