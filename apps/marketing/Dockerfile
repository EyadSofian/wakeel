# syntax=docker/dockerfile:1
#
# The public site (ADR-076): pre-rendered static pages served by Caddy (apps/marketing/Caddyfile).
# Build from the repository root:
#
#   docker build -f apps/marketing/Dockerfile -t wakeelk-site .
#   docker run -p 8080:8080 wakeel-marketing
#
# BUILD_MODE=production (the default) makes the site indexable, with a sitemap; policy drafts stay
# noindex. BUILD_MODE=preview marks every page noindex and disallows crawling.

ARG BUILD_IMAGE=node:22.23.2-bookworm-slim@sha256:48e4b67d85f87bd551df43704e24d252f56cc5f8e9718841aace50f19948f0f9
ARG RUNTIME_IMAGE=caddy:2.10.2-alpine

FROM ${BUILD_IMAGE} AS build
ARG BUILD_MODE=production
ENV CI=1
RUN corepack enable && corepack prepare pnpm@9.12.0 --activate
WORKDIR /repo
COPY . .
# Install scripts stay off; Vite's native parts come from optional prebuilt packages.
RUN pnpm install --frozen-lockfile --ignore-scripts --filter "@wakeel/marketing..." --filter wakeel
RUN if [ "$BUILD_MODE" = "production" ]; then pnpm --filter @wakeel/marketing build:production; \
    else pnpm --filter @wakeel/marketing build; fi

FROM ${RUNTIME_IMAGE}
COPY apps/marketing/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/marketing/dist /srv
# Caddy keeps its state under XDG dirs; point them somewhere the unprivileged user can write.
ENV PORT=8080 XDG_DATA_HOME=/tmp/caddy-data XDG_CONFIG_HOME=/tmp/caddy-config
EXPOSE 8080
USER nobody
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
