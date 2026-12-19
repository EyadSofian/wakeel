#!/bin/sh
# Build every application image on the VPS from the source trees under /opt/wakeel/src/<sha>.
# Each service builds from the commit it ran on Railway at the move (revisions.env), so the move
# changes where things run, not what runs. Push a tree with:
#   git archive <sha> | ssh root@<vps> "mkdir -p /opt/wakeel/src/<sha> && tar -x -C /opt/wakeel/src/<sha>"
set -eu
cd /opt/wakeel
. ./revisions.env

build() { # <image> <sha> <dockerfile> [context-subdir]
  img=$1 sha=$2 file=$3 ctx=${4:-.}
  echo "== wakeel/$img:$sha"
  docker build -q -t "wakeel/$img:$sha" -f "src/$sha/$file" "src/$sha/$ctx"
}

build api              "$REV_API"      apps/api/Dockerfile
build studio           "$REV_STUDIO"   apps/studio/Dockerfile
build worker           "$REV_WORKER"   apps/worker/Dockerfile
build demo             "$REV_DEMO"     apps/demo/Dockerfile
build channels         "$REV_CHANNELS" apps/channels/Dockerfile
build adapter-chatwoot "$REV_ADAPTER"  apps/adapter-chatwoot/Dockerfile
build migrate          "$REV_MIGRATE"  packages/db/Dockerfile
build site             "$REV_SITE"     apps/marketing/Dockerfile
build egress           "$REV_EGRESS"   apps/egress/Dockerfile
build sandbox          "$REV_SANDBOX"  apps/sandbox/Dockerfile
build parser           "$REV_PARSER"   apps/parser/Dockerfile apps/parser
