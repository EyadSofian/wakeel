#!/bin/sh
# Daily backup on the VPS (cron: /etc/cron.d/wakeel-backup, 02:30 UTC).
# Full Postgres dump, Redis snapshot and the object store, kept 14 days on the host. When
# env/backup-remote.env exists, the same files are copied off the host with rclone (an S3-compatible
# bucket such as Cloudflare R2: RCLONE_CONFIG_OFFSITE_* variables plus OFFSITE_PATH=offsite:<bucket>/wakeel).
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
  docker run --rm --network wakeel_default --env-file env/backup-remote.env \
    -v /opt/wakeel/backups:/backups:ro \
    -e RCLONE_CONFIG_OBJECTS_TYPE=s3 -e RCLONE_CONFIG_OBJECTS_PROVIDER=Other \
    -e RCLONE_CONFIG_OBJECTS_ENDPOINT=http://objects:9000 -e RCLONE_CONFIG_OBJECTS_REGION=us-east-1 \
    -e RCLONE_CONFIG_OBJECTS_ACCESS_KEY_ID="$RUSTFS_ACCESS_KEY" -e RCLONE_CONFIG_OBJECTS_SECRET_ACCESS_KEY="$RUSTFS_SECRET_KEY" \
    -e RCLONE_CONFIG_OBJECTS_FORCE_PATH_STYLE=true \
    --entrypoint sh rclone/rclone:1.71 -c \
    "rclone copy /backups \"$OFFSITE_PATH/db\" --include 'pg-*' --include 'redis-*' --max-age 2d && \
     rclone sync objects: \"$OFFSITE_PATH/objects\" --transfers 8"
  echo "$d offsite copy done"
else
  echo "$d no env/backup-remote.env: offsite copy skipped"
fi
