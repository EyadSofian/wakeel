#!/bin/sh
# Monthly restore check (security audit F-09; cron: /etc/cron.d/wakeel-restore-check, 1st of the
# month 04:00 UTC). Takes the newest Postgres dump from the encrypted off-site copy, decrypts it,
# loads it into a throwaway Postgres with no network, and checks that real rows came back. A
# backup that was never restored is a hope, not a backup. Nothing here touches the live database.
set -eu
umask 077
ROOT=${WAKEEL_ROOT:-/opt/wakeel}
cd "$ROOT"
d=$(date -u +%Y%m%dT%H%MZ)
set -a; . env/backup-remote.env; set +a
if [ -z "${OFFSITE_CRYPT_PASSWORD:-}" ] || [ -z "${OFFSITE_CRYPT_SALT:-}" ]; then
  echo "$d restore check: OFFSITE_CRYPT_PASSWORD or OFFSITE_CRYPT_SALT missing" >&2
  exit 1
fi
work=$(mktemp -d "$ROOT/backups/restore-check.XXXXXX")
pg=wakeel-restore-check-$$
cleanup() { docker rm -f "$pg" >/dev/null 2>&1 || true; rm -rf "$work"; }
trap cleanup EXIT

rclone() {
  docker run --rm --env-file env/backup-remote.env -v "$work":/work \
    -e RCLONE_CONFIG_SECURE_TYPE=crypt -e RCLONE_CONFIG_SECURE_REMOTE="$OFFSITE_PATH" \
    -e RCLONE_CONFIG_SECURE_PASSWORD="$OFFSITE_CRYPT_PASSWORD" -e RCLONE_CONFIG_SECURE_PASSWORD2="$OFFSITE_CRYPT_SALT" \
    -e RCLONE_CONFIG_SECURE_FILENAME_ENCRYPTION=standard \
    rclone/rclone:1.71 "$@"
}
newest=$(rclone lsf secure:db --include 'pg-*.sql.gz' | sort | tail -1)
if [ -z "$newest" ]; then
  echo "$d restore check: no pg dump in the off-site copy" >&2
  exit 1
fi
rclone copy "secure:db/$newest" /work

# The same image as production, on no network, with a throwaway password.
docker run -d --name "$pg" --network none -e POSTGRES_PASSWORD=restore-check \
  "${RESTORE_CHECK_IMAGE:-pgvector/pgvector:0.8.7-pg17-bookworm}" >/dev/null
i=0
# The image starts a temporary server for its first-run setup and restarts it: ready means the
# setup has finished and the real server answers.
until docker logs "$pg" 2>&1 | grep -q "PostgreSQL init process complete" &&
  docker exec "$pg" pg_isready -U postgres >/dev/null 2>&1; do
  i=$((i + 1)); [ "$i" -gt 60 ] && { echo "$d restore check: postgres did not start" >&2; exit 1; }
  sleep 1
done
gzip -dc "$work/$newest" | docker exec -i "$pg" psql -q -U postgres -d postgres >/dev/null 2>"$work/restore.err" || true
count=$(docker exec "$pg" psql -tA -U postgres -d wakeel -c "select count(*) from workspaces" 2>/dev/null || echo "")
if [ -z "$count" ] || [ "$count" -lt 1 ]; then
  echo "$d restore check FAILED: $newest restored no workspaces" >&2
  tail -5 "$work/restore.err" >&2
  exit 1
fi
echo "$d restore check ok: $newest restored $count workspaces"
