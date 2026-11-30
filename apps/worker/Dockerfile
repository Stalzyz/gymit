# syntax=docker/dockerfile:1
# Build from the repository root: docker build -f apps/worker/Dockerfile .
FROM node:26-bookworm-slim AS builder

ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    DEBIAN_FRONTEND=noninteractive \
    NEXT_TELEMETRY_DISABLED=1

RUN corepack enable \
 && corepack prepare pnpm@9.15.9 --activate \
 && apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc tsconfig.base.json ./
COPY apps ./apps
COPY packages ./packages
COPY scripts ./scripts

RUN pnpm install --frozen-lockfile \
 && pnpm build:packages \
 && pnpm --filter @gym-saas/worker build

FROM node:26-bookworm-slim AS runner

ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1

RUN corepack enable \
 && corepack prepare pnpm@9.15.9 --activate \
 && apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && groupadd --gid 10001 appuser \
 && useradd --uid 10001 --gid appuser --create-home --shell /bin/sh appuser

WORKDIR /app
COPY --from=builder --chown=appuser:appuser /app /app

USER appuser
# BullMQ workers expose no HTTP endpoint. Liveness is the process itself;
# dependency health and queue backlog are covered by API /health metrics and
# the Grafana dashboard. See docs/runbooks/MONITORING.md.
STOPSIGNAL SIGTERM

CMD ["pnpm", "--filter", "@gym-saas/worker", "start"]
