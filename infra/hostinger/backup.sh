#!/bin/sh
# Daily backup on the VPS (cron: /etc/cron.d/wakeel-backup, 02:30 UTC).
# Full Postgres dump, Redis snapshot and the object store, kept 14 days on the host. When
# env/backup-remote.env exists, the same files are copied off the host with rclone (an S3-compatible
# bucket such as Cloudflare R2: RCLONE_CONFIG_OFFSITE_* variables plus OFFSITE_PATH=offsite:<bucket>/wakeel).
#
# Security audit F-09: everything leaves the host encrypted, through an rclone `crypt` remote over
# OFFSITE_PATH (contents and file names). OFFSITE_CRYPT_PASSWORD and OFFSITE_CRYPT_SALT, both made with
# `rclone obscure`, must be in env/backup-remote.env; without them nothing is copied and the run fails.
# Keep both somewhere other than this server too: without them the off-site copy cannot be read.
set -eu
umask 077
cd /opt/wakeel
d=$(date -u +%Y%m%dT%H%MZ)
docker compose exec -T postgres pg_dumpall -U postgres --clean --if-exists | gzip -6 > backups/pg-$d.sql.gz.part
mv backups/pg-$d.sql.gz.part backups/pg-$d.sql.gz
docker compose exec -T redis sh -c "redis-cli -a \"\$REDIS_PASSWORD\" --no-auth-warning --rdb /data/backup.rdb >/dev/null" && docker compose cp redis:/data/backup.rdb backups/redis-$d.rdb
chmod 600 backups/*
find backups -name "pg-*.sql.gz" -mtime +14 -delete
find backups -name "redis-*.rdb" -mtime +14 -delete

if [ -f env/backup-remote.env ]; then
  set -a; . env/backup-remote.env; . env/objects.env; set +a
  if [ -z "${OFFSITE_CRYPT_PASSWORD:-}" ] || [ -z "${OFFSITE_CRYPT_SALT:-}" ]; then
    echo "$d OFFSITE_CRYPT_PASSWORD or OFFSITE_CRYPT_SALT missing in env/backup-remote.env: refusing to copy unencrypted backups off the host" >&2
    exit 1
  fi
  docker run --rm --network wakeel_default --env-file env/backup-remote.env \
    -e RCLONE_CONFIG_SECURE_TYPE=crypt -e RCLONE_CONFIG_SECURE_REMOTE="$OFFSITE_PATH" \
    -e RCLONE_CONFIG_SECURE_PASSWORD="$OFFSITE_CRYPT_PASSWORD" -e RCLONE_CONFIG_SECURE_PASSWORD2="$OFFSITE_CRYPT_SALT" \
    -e RCLONE_CONFIG_SECURE_FILENAME_ENCRYPTION=standard \
    -v /opt/wakeel/backups:/backups:ro \
    -e RCLONE_CONFIG_OBJECTS_TYPE=s3 -e RCLONE_CONFIG_OBJECTS_PROVIDER=Other \
    -e RCLONE_CONFIG_OBJECTS_ENDPOINT=http://objects:9000 -e RCLONE_CONFIG_OBJECTS_REGION=us-east-1 \
    -e RCLONE_CONFIG_OBJECTS_ACCESS_KEY_ID="$RUSTFS_ACCESS_KEY" -e RCLONE_CONFIG_OBJECTS_SECRET_ACCESS_KEY="$RUSTFS_SECRET_KEY" \
    -e RCLONE_CONFIG_OBJECTS_FORCE_PATH_STYLE=true \
    --entrypoint sh rclone/rclone:1.71 -c \
    "rclone copy /backups secure:db --include 'pg-*' --include 'redis-*' --max-age 2d && \
     rclone sync objects: secure:objects --transfers 8"
  echo "$d offsite copy done (encrypted)"
else
  echo "$d no env/backup-remote.env: offsite copy skipped"
fi
