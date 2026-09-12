# ============================================================================
# Dockerfile — English–Polish Learning Platform (requirement 38/49)
# ----------------------------------------------------------------------------
# Multi-stage, bun-based (oven/bun:1). Targets:
#
#   docker build --target deps     .   # dependency + prisma-client layer
#   docker build --target build    .   # next build (standalone output)
#   docker build --target runner   .   # PRODUCTION APP  (Next.js, port 3000)
#   docker build --target realtime .   # realtime socket.io service (port 3003)
#
# Notes / deviations worth knowing:
#  - `next.config.ts` already sets `output: "standalone"`, so the build stage
#    produces .next/standalone with a server.js entrypoint.
#  - oven/bun images contain **bun, not node**. The standalone server.js and the
#    prisma CLI are therefore executed with bun (`bun server.js`,
#    `bunx prisma migrate deploy`) — Prisma officially documents the bunx flow.
#  - Migrations run at container start via deploy/entrypoint.sh
#    (wait for Postgres -> prisma migrate deploy -> exec server).
# ============================================================================

# syntax=docker/dockerfile:1

# ---------------------------------------------------------------------------
# Stage 1: deps — install node_modules + generate the Prisma client
# ---------------------------------------------------------------------------
FROM oven/bun:1 AS deps
WORKDIR /app

COPY package.json bun.lock ./
COPY prisma ./prisma
RUN bun install --frozen-lockfile
RUN bunx prisma generate

# ---------------------------------------------------------------------------
# Stage 2: build — next build with standalone output
# ---------------------------------------------------------------------------
FROM oven/bun:1 AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 \
    NODE_ENV=production

COPY --from=deps /app/node_modules ./node_modules
COPY package.json bun.lock next.config.ts tsconfig.json tailwind.config.ts postcss.config.mjs components.json eslint.config.mjs ./
COPY prisma ./prisma
COPY public ./public
COPY src ./src
COPY scripts ./scripts

# package.json "build" = next build && cp static + public into .next/standalone
RUN bun run build

# ---------------------------------------------------------------------------
# Stage 3: runner — production Next.js app (target for compose `app` service)
# ---------------------------------------------------------------------------
FROM oven/bun:1-slim AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

# postgresql-client: pg_isready for the entrypoint wait-loop
# openssl: Prisma engines; ca-certificates: HTTPS
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates postgresql-client \
 && rm -rf /var/lib/apt/lists/*

# Standalone server (server.js + traced node_modules incl. @prisma/client)
COPY --from=build /app/.next/standalone ./
# Static assets & public files (already copied into standalone by `bun run build`,
# re-copied defensively in case the build script changes)
COPY --from=build /app/.next/static ./_next/static
COPY --from=build /app/public ./public
# Prisma CLI (in "dependencies") + schema so the entrypoint can `migrate deploy`
COPY --from=build /app/node_modules/prisma ./node_modules/prisma
COPY --from=build /app/node_modules/@prisma ./node_modules/@prisma
COPY --from=build /app/prisma ./prisma

COPY deploy/entrypoint.sh /app/entrypoint.sh
# chmod in-image so a lost git exec bit can never break the container
RUN chmod +x /app/entrypoint.sh

EXPOSE 3000
ENTRYPOINT ["/app/entrypoint.sh"]
CMD ["bun", "server.js"]

# ---------------------------------------------------------------------------
# Stage 4: realtime — socket.io "Live Teacher Mirror" sidecar (target for
# compose `realtime` service). Internal-only: no published ports; Caddy routes
# /?XTransformPort=3003 to realtime:3003.
# ---------------------------------------------------------------------------
FROM oven/bun:1-slim AS realtime
WORKDIR /service
ENV NODE_ENV=production \
    REALTIME_PORT=3003 \
    NEXT_APP_URL=http://app:3000

COPY mini-services/realtime-service/package.json mini-services/realtime-service/bun.lock ./
RUN bun install --frozen-lockfile
COPY mini-services/realtime-service/index.ts ./

EXPOSE 3003
CMD ["bun", "index.ts"]
