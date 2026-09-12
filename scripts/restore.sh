#!/usr/bin/env bash
# ============================================================================
# restore.sh — restore the English–Polish Learning Platform from a backup
# ----------------------------------------------------------------------------
# DANGER: restoring overwrites the live database. This script refuses to run
# without the explicit flag:  --i-understand-this-overwrites-data
#
# Modes (chosen from DATABASE_URL, same rule as backup.sh):
#   Postgres:  pg_restore -d "$DATABASE_URL" --clean --if-exists <dump>
#   SQLite:    safety copy of db/custom.db, then replace with the snapshot and
#              run PRAGMA integrity_check.
# File archives (backups/files/*.tar.gz) are NOT applied automatically — they
# are extracted into a staging directory and printed with instructions, so a
# human decides what to overwrite.
#
# Usage:
#   bash scripts/restore.sh --i-understand-this-overwrites-data [dump-file]
#   bash scripts/restore.sh --i-understand-this-overwrites-data --files <archive.tar.gz>
#
#   dump-file   optional; defaults to the newest backups/postgres/*.dump or
#               backups/sqlite/*.db.gz depending on the detected mode.
# Exit codes: 0 ok, 1 usage/refusal, 2 restore failure.
# ============================================================================
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUP_ROOT="${BACKUP_ROOT:-$REPO_DIR/backups}"
OVERWRITE_FLAG="--i-understand-this-overwrites-data"

log() { printf '[%s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
die() { log "ERROR: $*"; exit 1; }
have() { command -v "$1" >/dev/null 2>&1; }

# --- argument handling ------------------------------------------------------
ARGS=("$@")
[ "${#ARGS[@]}" -eq 0 ] && {
  echo "Refusing to run: restore OVERWRITES all current data."
  echo "Usage: bash scripts/restore.sh $OVERWRITE_FLAG [dump-file | --files <archive.tar.gz>]"
  exit 1
}

if [ "${ARGS[0]}" != "$OVERWRITE_FLAG" ]; then
  echo "Refusing to run: the first argument must be exactly '$OVERWRITE_FLAG'."
  echo "This is intentional: a restore replaces the entire database."
  exit 1
fi

FILES_MODE=0
TARGET=""
for a in "${ARGS[@]:1}"; do
  case "$a" in
    --files) FILES_MODE=1 ;;
    --*) die "unknown option: $a" ;;
    *)  TARGET="$a" ;;
  esac
done

newest_in() { ls -1t "$1"/*"$2" 2>/dev/null | head -n 1 || true; }

# ---------------------------------------------------------------------------
# Mode A: file archives -> staging dir (no automatic overwrite)
# ---------------------------------------------------------------------------
if [ "$FILES_MODE" -eq 1 ]; then
  [ -n "$TARGET" ] || TARGET="$(newest_in "$BACKUP_ROOT/files" ".tar.gz")"
  [ -n "$TARGET" ] && [ -f "$TARGET" ] || die "no file archive given and none found in $BACKUP_ROOT/files"
  STAGE="$BACKUP_ROOT/restore-staging-$(date +%Y%m%d-%H%M%S)"
  mkdir -p "$STAGE"
  chmod 700 "$STAGE"
  log "extracting $TARGET -> $STAGE"
  tar -xzf "$TARGET" -C "$STAGE"
  cat <<EOF

Extracted archive contents are in: $STAGE
  data/processed/   pipeline artifacts (vocabulary.json, csv, report, ...)
  prisma/migrations migration SQL

Manual steps (deliberate — review before overwriting):
  1. Inspect:            find $STAGE -type f | head
  2. Compare manifests:  sha256sum $STAGE/data/processed/vocabulary.json
  3. To adopt pipeline data:
       rsync -av $STAGE/data/processed/ $REPO_DIR/data/processed/
     then re-load with:  bun scripts/load-vocabulary.ts
  4. prisma/migrations is source-controlled; restore it only if history was lost.
EOF
  exit 0
fi

# ---------------------------------------------------------------------------
# Mode B: database restore (Postgres or SQLite, from DATABASE_URL)
# ---------------------------------------------------------------------------
is_postgres=0
if [ -n "${DATABASE_URL:-}" ] && [[ "$DATABASE_URL" != file:* ]]; then
  is_postgres=1
fi

if [ "$is_postgres" -eq 1 ]; then
  have pg_restore || die "pg_restore not found; install postgresql-client"
  [ -n "$TARGET" ] || TARGET="$(newest_in "$BACKUP_ROOT/postgres" ".dump")"
  [ -n "$TARGET" ] && [ -f "$TARGET" ] || die "no dump file given and none found in $BACKUP_ROOT/postgres"
  log "postgres restore: pg_restore --clean --if-exists from $(basename "$TARGET")"
  # --clean drops objects before recreating; --if-exists tolerates an empty DB.
  if pg_restore -d "$DATABASE_URL" --clean --if-exists --no-owner --no-privileges "$TARGET"; then
    log "postgres restore OK"
  else
    die "pg_restore failed (exit $?). The database may be partially restored — rerun once the cause is fixed, or restore the pre-restore dump."
  fi
  exit 0
fi

# --- SQLite restore ---------------------------------------------------------
[ -f "$REPO_DIR/db/custom.db" ] || log "warning: current $REPO_DIR/db/custom.db does not exist yet (fresh restore)"
[ -n "$TARGET" ] || TARGET="$(newest_in "$BACKUP_ROOT/sqlite" ".db.gz")"
[ -n "$TARGET" ] && [ -f "$TARGET" ] || die "no SQLite snapshot given and none found in $BACKUP_ROOT/sqlite"

SAFETY="$REPO_DIR/db/custom.db.pre-restore-$(date +%Y%m%d-%H%M%S)"
if [ -f "$REPO_DIR/db/custom.db" ]; then
  if have sqlite3; then
    log "safety copy: sqlite3 .backup -> $(basename "$SAFETY")"
    sqlite3 "$REPO_DIR/db/custom.db" ".backup '$SAFETY'"
  else
    log "safety copy: cp -> $(basename "$SAFETY") (sqlite3 missing)"
    cp "$REPO_DIR/db/custom.db" "$SAFETY"
  fi
  chmod 600 "$SAFETY"
fi

TMP="$REPO_DIR/db/.restore-$$.db"
case "$TARGET" in
  *.gz) gzip -dc "$TARGET" > "$TMP" ;;
  *)    cp "$TARGET" "$TMP" ;;
esac
chmod 600 "$TMP"

if have sqlite3; then
  log "integrity_check on restored snapshot"
  RESULT="$(sqlite3 "$TMP" "PRAGMA integrity_check;")"
  [ "$RESULT" = "ok" ] || { rm -f "$TMP"; die "integrity_check failed: $RESULT (snapshot NOT applied)"; }
  log "integrity_check: ok"
else
  log "warning: sqlite3 not available; skipping integrity_check on the staged copy"
fi

mkdir -p "$REPO_DIR/db"
mv -f "$TMP" "$REPO_DIR/db/custom.db"
log "SQLite restore OK: $(basename "$TARGET") -> db/custom.db"
[ -f "$SAFETY" ] && log "previous database kept at: $SAFETY (delete it once verified)"
log "tip: regenerate Prisma client if the schema changed: bun run db:generate"
exit 0
