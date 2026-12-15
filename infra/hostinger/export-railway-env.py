#!/usr/bin/env python3
"""Write one env file per service for the Hostinger compose stack from the live Railway variables.

Run from a checkout linked to the Railway project. Values are never printed: only key names and
the rewrites applied. Railway-internal host names become compose service names; the Railway bucket
is replaced by the RustFS store, whose credentials are generated here once and reused on re-runs.

    python3 infra/hostinger/export-railway-env.py <out-dir>
"""

import json
import os
import secrets
import subprocess
import sys

SERVICES = {
    # compose name: railway name
    "api": "api",
    "worker": "worker",
    "studio": "studio",
    "egress": "egress",
    "sandbox": "sandbox",
    "parser": "parser",
    "demo": "demo",
    "adapter-chatwoot": "adapter-chatwoot",
    "migrate": "migrate",
    "site": "wakeelk-site",
    "postgres": "postgres",
    "redis": "Redis",
}

HOSTS = {
    "postgres.railway.internal": "postgres",
    "redis.railway.internal": "redis",
    "egress.railway.internal": "egress",
    "sandbox.railway.internal": "sandbox",
    "parser.railway.internal": "parser",
    "api.railway.internal": "api",
    "wakeelk-site.railway.internal": "site",
    "studio-production-487a9416.up.railway.app": "wakeelk.org",
}

S3_KEYS = ("S3_ENDPOINT", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "S3_REGION", "S3_BUCKET")


def railway_vars(service: str) -> dict:
    out = subprocess.run(
        ["railway", "variables", "-s", service, "--json"], check=True, capture_output=True, text=True
    ).stdout
    return {k: v for k, v in json.loads(out).items() if not k.startswith("RAILWAY_")}


def write_env(path: str, values: dict) -> None:
    lines = []
    for k in sorted(values):
        v = values[k]
        if "'" in v or "\n" in v:
            sys.exit(f"{path}: {k} holds a quote or newline; write it by hand")
        # Single quotes: compose does not interpolate inside them.
        lines.append(f"{k}='{v}'")
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write("\n".join(lines) + "\n")


def main() -> None:
    out = sys.argv[1]
    os.makedirs(out, mode=0o700, exist_ok=True)

    # RustFS credentials: generated once, kept across re-runs so the store keeps working.
    objects_path = os.path.join(out, "objects.env")
    if os.path.exists(objects_path):
        objects = dict(
            line.split("=", 1) for line in open(objects_path).read().splitlines() if "=" in line
        )
        objects = {k: v.strip("'") for k, v in objects.items()}
    else:
        objects = {
            "RUSTFS_ACCESS_KEY": "wakeel_" + secrets.token_hex(8),
            "RUSTFS_SECRET_KEY": secrets.token_urlsafe(32),
        }
        write_env(objects_path, objects)

    bucket_source = None
    for name, rw in SERVICES.items():
        values = railway_vars(rw)
        for k, v in list(values.items()):
            for old, new in HOSTS.items():
                if old in v:
                    v = v.replace(old, new)
                    print(f"{name}: {k}: {old} -> {new}")
            values[k] = v
        if "S3_ENDPOINT" in values:
            if bucket_source is None:
                bucket_source = {k: values[k] for k in S3_KEYS}
            values.update(
                S3_ENDPOINT="http://objects:9000",
                S3_PUBLIC_ENDPOINT="https://files.wakeelk.org",
                S3_REGION="us-east-1",
                S3_ACCESS_KEY_ID=objects["RUSTFS_ACCESS_KEY"],
                S3_SECRET_ACCESS_KEY=objects["RUSTFS_SECRET_KEY"],
            )
            print(f"{name}: S3_* -> objects (RustFS), public https://files.wakeelk.org")
        if name == "studio":
            values.update(PORT="8080", SITE_UPSTREAM="site:8080")
        if name == "postgres":
            values.pop("PGDATA", None)  # set in compose
        if name == "redis":
            values = {"REDIS_PASSWORD": values["REDIS_PASSWORD"]}
        write_env(os.path.join(out, f"{name}.env"), values)
        print(f"{name}.env: {len(values)} keys: {' '.join(sorted(values))}")

    # Source bucket credentials, only for the one-time copy; delete after the move.
    if bucket_source:
        write_env(os.path.join(out, "railway-bucket.env"), bucket_source)
        print("railway-bucket.env written (copy source only)")


if __name__ == "__main__":
    main()
