#!/bin/sh
# ONE-TIME tool from the move off Railway (2026-12-15). Kept for the record; the Railway bucket
# and env/railway-bucket.env no longer exist.
# One-time copy of the Railway bucket into RustFS. Credentials come from env files, never printed.
set -eu
cd /opt/wakeel
set -a; . env/railway-bucket.env; . env/objects.env; set +a
docker run --rm --network wakeel_default \
  -e RCLONE_CONFIG_SRC_TYPE=s3 -e RCLONE_CONFIG_SRC_PROVIDER=Other \
  -e RCLONE_CONFIG_SRC_ENDPOINT="$S3_ENDPOINT" -e RCLONE_CONFIG_SRC_REGION="$S3_REGION" \
  -e RCLONE_CONFIG_SRC_ACCESS_KEY_ID="$S3_ACCESS_KEY_ID" -e RCLONE_CONFIG_SRC_SECRET_ACCESS_KEY="$S3_SECRET_ACCESS_KEY" \
  -e RCLONE_CONFIG_SRC_FORCE_PATH_STYLE=true \
  -e RCLONE_CONFIG_DST_TYPE=s3 -e RCLONE_CONFIG_DST_PROVIDER=Other \
  -e RCLONE_CONFIG_DST_ENDPOINT=http://objects:9000 -e RCLONE_CONFIG_DST_REGION=us-east-1 \
  -e RCLONE_CONFIG_DST_ACCESS_KEY_ID="$RUSTFS_ACCESS_KEY" -e RCLONE_CONFIG_DST_SECRET_ACCESS_KEY="$RUSTFS_SECRET_KEY" \
  -e RCLONE_CONFIG_DST_FORCE_PATH_STYLE=true \
  rclone/rclone:1.71 "$@"
