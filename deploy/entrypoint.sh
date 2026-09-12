#!/usr/bin/env bash
# ============================================================================
# deploy/entrypoint.sh — container startup for the app service (target `runner`)
# ----------------------------------------------------------------------------
# 1. wait for PostgreSQL with a pg_isready loop (the compose healthcheck is the
#    first gate; this loop also covers restarts and non-compose hosts)
# 2. prisma migrate deploy  — applies pending migrations from prisma/migrations
#    (idempotent, no data loss; recorded in the _prisma_migrations table)
# 3. exec the standalone server (CMD, default: bun server.js)
#
# NOTE ON CHMOD: the Dockerfile runs `RUN chmod +x /app/entrypoint.sh`, so the
# exec bit inside the image never depends on git preserving it. If you bind-mount
# or run this script on a host instead, do it once manually:
#     chmod +x deploy/entrypoint.sh
#
# Requires: pg_isready (installed in the runner stage), bun.
# ============================================================================
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL is required (compose sets it from POSTGRES_*)}"
SERVER_CMD=("$@") # default CMD: bun server.js
[ "${#SERVER_CMD[@]}" -eq 0 ] && SERVER_CMD=(bun server.js)

log() { printf '[entrypoint %s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }

# ---------------------------------------------------------------------------
# 1) wait for postgres (max ~60 s — compose healthcheck has usually passed long
#    before this; the loop is the belt to the healthcheck's braces)
# ---------------------------------------------------------------------------
log "waiting for postgres…"
PGTRIES=0
until pg_isready "$DATABASE_URL" >/dev/null 2>&1; do
  PGTRIES=$((PGTRIES + 1))
  if [ "$PGTRIES" -ge 60 ]; then
    log "ERROR: postgres not ready after ${PGTRIES} attempts — giving up"
    exit 1
  fi
  sleep 1
done
log "postgres is ready"

# ---------------------------------------------------------------------------
# 2) apply migrations (idempotent)
# ---------------------------------------------------------------------------
log "running prisma migrate deploy…"
# bunx resolves the prisma CLI from node_modules (prisma ships in "dependencies");
# --bun forces the bun runtime (the image has no node binary).
bunx --bun prisma migrate deploy
log "migrations up to date"

# ---------------------------------------------------------------------------
# 3) hand off to the server (exec => PID 1 receives SIGTERM for clean shutdown)
# ---------------------------------------------------------------------------
log "starting: ${SERVER_CMD[*]}"
exec "${SERVER_CMD[@]}"
