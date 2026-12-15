#!/bin/sh
# ONE-TIME tool from the move off Railway (2026-12-15). Kept for the record; the Railway bucket
# and env/railway-bucket.env no longer exist.
# Cutover, server side. Expects cutover/dumpall.sql.gz and cutover/redis.rdb from Railway, taken
# after Railway writers were scaled to zero.
set -eu
umask 077
cd /opt/wakeel
gzip -t cutover/dumpall.sql.gz
docker compose stop worker api demo adapter-chatwoot studio
# Postgres: the dump carries --clean, so it drops and recreates the database.
zcat cutover/dumpall.sql.gz | docker compose exec -T postgres psql -U postgres -d postgres -q > cutover/restore.log 2>&1 || true
grep ERROR cutover/restore.log | grep -v "current user cannot be dropped\|role \"postgres\" already exists" && { echo "restore errors"; exit 1; } || true
# Redis: load the RDB with AOF off, then switch AOF on so the data is written to it.
docker compose stop redis
docker compose run --rm --no-deps -v "$PWD/cutover:/in:ro" --entrypoint sh redis -c "rm -rf /data/appendonlydir /data/*.rdb; cp /in/redis.rdb /data/dump.rdb; chown redis:redis /data/dump.rdb"
docker compose run -d --name redis-load --no-deps --entrypoint sh redis -c "exec redis-server --requirepass \"\$REDIS_PASSWORD\" --appendonly no --dir /data"
sleep 3
docker exec redis-load sh -c "redis-cli -a \"\$REDIS_PASSWORD\" --no-auth-warning config set appendonly yes; sleep 3; redis-cli -a \"\$REDIS_PASSWORD\" --no-auth-warning dbsize"
docker stop redis-load >/dev/null; docker rm redis-load >/dev/null
docker compose up -d redis
# Bucket: final sync (new objects since the rehearsal).
set -a; . env/railway-bucket.env; set +a
./copy-bucket.sh sync "src:$S3_BUCKET" "dst:$S3_BUCKET" --transfers 16 --checkers 16 2>&1 | grep -v NOTICE || true
./copy-bucket.sh check "src:$S3_BUCKET" "dst:$S3_BUCKET" --one-way 2>&1 | grep -E "differences|matching"
docker compose run --rm migrate > cutover/migrate.log 2>&1 && echo "migrate ok"
docker compose up -d
