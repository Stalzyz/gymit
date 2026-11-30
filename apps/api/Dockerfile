# syntax=docker/dockerfile:1
# Build from the repository root: docker build -f apps/api/Dockerfile .
FROM node:26-bookworm-slim AS builder

ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    DEBIAN_FRONTEND=noninteractive \
    NEXT_TELEMETRY_DISABLED=1

RUN corepack enable \
 && corepack prepare pnpm@9.15.9 --activate \
 && apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates openssl \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc tsconfig.base.json ./
COPY apps ./apps
COPY packages ./packages
COPY scripts ./scripts

RUN pnpm install --frozen-lockfile

# Prisma generation needs a syntactically valid URL but never connects at build time.
# The real secrets are supplied to the container at runtime, not baked into the image.
ARG DATABASE_URL=postgresql://build:build@127.0.0.1:5432/gym_saas?schema=public
ENV DATABASE_URL=${DATABASE_URL}
RUN pnpm build:packages \
 && pnpm --filter @gym-saas/api prisma:generate \
 && pnpm --filter @gym-saas/api build

FROM node:26-bookworm-slim AS runner

ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    NODE_ENV=production \
    PORT=3001 \
    NEXT_TELEMETRY_DISABLED=1

RUN corepack enable \
 && corepack prepare pnpm@9.15.9 --activate \
 && apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates openssl \
 && rm -rf /var/lib/apt/lists/* \
 && groupadd --gid 10001 appuser \
 && useradd --uid 10001 --gid appuser --create-home --shell /bin/sh appuser

WORKDIR /app
# The full workspace is carried over so pnpm workspace links and the generated
# Prisma client stay byte-for-byte identical to the verified build.
COPY --from=builder --chown=appuser:appuser /app /app

USER appuser
STOPSIGNAL SIGTERM
EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || '3001') + '/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["pnpm", "--filter", "@gym-saas/api", "start"]
