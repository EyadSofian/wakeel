# ADR-111: Production on one Hostinger VPS

Status: proposed (Eyad asked for the move on 2026-12-15; this records it for review)

## Context

Production ran as thirteen Railway services (`docs/runbooks/deploy-railway.md`) in `us-west2`. Eyad
wants a fixed monthly cost, good performance near Egypt and the Gulf, and no hourly billing. He
bought a Hostinger KVM 8 (8 vCPU, 32 GB, 400 GB NVMe, Ubuntu 26.04) in Paris and asked for the
whole platform to move to it, data, variables and jobs included, with Railway stopped but not
deleted.

## Options

1. **Stay on Railway.** Managed restarts and isolation per service; cost grows with usage; far
   from users (us-west2); no gVisor, no network policy (known gaps 1–2 in the Railway runbook).
2. **One VPS with Docker Compose (chosen).** Same images, same commits, same variables; fixed cost;
   Paris is ~70 ms from Cairo. One host is one point of failure; backups and updates are ours.
3. **Hetzner dedicated-vCPU cloud.** Better isolation per core, but about €139/month for the same
   size after the 2026 price changes.

## Decision

Run production from `infra/hostinger/compose.yml` on the VPS:

- Every application service is built on the host from the exact commit it ran on Railway at the
  move (`infra/hostinger/revisions.env`), so the move changes where code runs, not what runs.
- Variables are exported from Railway by `infra/hostinger/export-railway-env.py`; `*.railway.internal`
  names become compose service names. Values are never printed or committed.
- The Railway bucket becomes RustFS (ADR-013), public at `files.wakeelk.org` for presigned URLs.
- One edge Caddy terminates TLS for `wakeelk.org`, `www`, `api`, `files`, `demo` and `chatwoot`.
  Only ports 22, 80 and 443 are open; SSH takes keys only.
- `backup.sh` runs daily at 02:30 UTC: full `pg_dumpall` and a Redis snapshot, kept 14 days, and
  copies them and the object store off the host once `env/backup-remote.env` names a bucket.
- The reranker service is not moved: no service is configured to call it.

## Consequences

- A host failure takes everything down until it is restored from Hostinger's VPS backup or the
  off-host copy.
- Releases change from `railway up` to building on the host from a merged `main` commit; the
  release tool (`tools/release.ts`) needs a Hostinger target before the next release.
- The sandbox still runs without gVisor; the VPS can now run `runsc`, which closes Railway gap 1
  in a follow-up.
- The demo link and the Chatwoot webhook move to `demo.wakeelk.org` and `chatwoot.wakeelk.org`.
- The Railway project is kept as an empty shell: deployments removed, volumes and bucket deleted.
- `docs/runbooks/deploy-railway.md` describes the old setup only.
