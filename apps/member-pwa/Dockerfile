# syntax=docker/dockerfile:1
# Build from the repository root: docker build -f apps/member-pwa/Dockerfile .
FROM node:22-bookworm-slim AS builder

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

RUN pnpm install --frozen-lockfile

# Next.js rewrites read API_BASE_URL at build time. Keep it on the internal
# Compose network; no secrets are accepted as build arguments.
ARG API_BASE_URL=http://api:3001
ENV NODE_ENV=production \
    API_BASE_URL=${API_BASE_URL}
RUN pnpm build:packages \
 && pnpm --filter @gym-saas/member-pwa build

FROM node:22-bookworm-slim AS runner

ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    NODE_ENV=production \
    PORT=3100 \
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
STOPSIGNAL SIGTERM
EXPOSE 3100

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3100/').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["pnpm", "--filter", "@gym-saas/member-pwa", "start"]
