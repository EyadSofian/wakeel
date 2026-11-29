# syntax=docker/dockerfile:1
#
# The demo chat page (ADR-061): the Vite build plus the small Node server that holds one bridge key.
# Build from the repository root:
#
#   docker build -f apps/demo/Dockerfile -t wakeel-demo .
#
# Configuration: DEMO_API_URL, DEMO_BRIDGE_KEY, DEMO_PATH_TOKEN, optional DEMO_TITLE (src/server/config.ts).

# Base images are pinned by digest; update them together with apps/adapter-chatwoot/Dockerfile.
ARG BUILD_IMAGE=node:22.23.2-bookworm-slim@sha256:48e4b67d85f87bd551df43704e24d252f56cc5f8e9718841aace50f19948f0f9
ARG RUNTIME_IMAGE=gcr.io/distroless/nodejs22-debian12:nonroot@sha256:13593b7570658e8477de39e2f4a1dd25db2f836d68a0ba771251572d23bb4f8e

FROM ${BUILD_IMAGE} AS build
ENV CI=1
RUN corepack enable && corepack prepare pnpm@9.12.0 --activate
WORKDIR /repo
COPY . .
# Install scripts never run; Vite's native parts come from optional prebuilt packages.
RUN pnpm install --frozen-lockfile --ignore-scripts --filter "@wakeel/demo..." --filter wakeel
RUN pnpm --filter @wakeel/demo build

FROM ${RUNTIME_IMAGE}
USER nonroot
COPY --from=build --chown=root:root /repo /app
WORKDIR /app/apps/demo
ENV NODE_ENV=production \
    DEMO_HOST=:: \
    PORT=4700 \
    TSX_DISABLE_CACHE=1
EXPOSE 4700
CMD ["--import", "tsx", "src/server/main.ts"]
