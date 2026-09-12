#!/usr/bin/env bash
# ============================================================================
# backup.sh — full backup for the English–Polish Learning Platform (req 39)
# ----------------------------------------------------------------------------
# What it does (production, DATABASE_URL = postgresql://...):
#   1. pg_dump custom-format dump  -> backups/postgres/elp-YYYYmmdd-HHMMSS.dump
#   2. gzip data files (data/processed/*.json *.csv + prisma/migrations)
#                                  -> backups/files/elp-files-YYYYmmdd-HHMMSS.tar.gz
# What it does (development, DATABASE_URL unset or file:...):
#   1. snapshot db/custom.db via `sqlite3 .backup` (WAL-safe) when sqlite3 is
#      available, else plain cp            -> backups/sqlite/elp-sqlite-<ts>.db.gz
#   2. same file archive as above.
#
# Every archive gets an entry in backups/MANIFEST.txt:
#   <ISO-timestamp>  <file>  sha256:<hash>  <bytes>
# Retention: keeps the newest $BACKUP_RETAIN files per directory (default 14).
# Permissions: backups/ tree is 0700, archive files are 0600.
#
# Usage:  bash scripts/backup.sh
# Env:    DATABASE_URL    connection string (postgres URL => pg_dump mode)
#         BACKUP_RETAIN   how many archives per directory to keep (default 14)
#         BACKUP_ROOT     override backup directory (default <repo>/backups)
#
# Exit codes: 0 ok, 1 configuration/runtime failure.
# ============================================================================
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUP_ROOT="${BACKUP_ROOT:-$REPO_DIR/backups}"
BACKUP_RETAIN="${BACKUP_RETAIN:-14}"
TS="$(date +%Y%m%d-%H%M%S)"
ISO_TS="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
LOG_FILE="$BACKUP_ROOT/backup.log"

log() { printf '[%s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" | tee -a "$LOG_FILE"; }
die() { log "ERROR: $*"; exit 1; }

mkdir -p "$BACKUP_ROOT/postgres" "$BACKUP_ROOT/sqlite" "$BACKUP_ROOT/files"
chmod 700 "$BACKUP_ROOT" "$BACKUP_ROOT/postgres" "$BACKUP_ROOT/sqlite" "$BACKUP_ROOT/files"
umask 077

have() { command -v "$1" >/dev/null 2>&1; }

sha256_of() { # portable digest
  if have sha256sum; then sha256sum "$1" | awk '{print $1}'
  elif have shasum; then shasum -a 256 "$1" | awk '{print $1}'
  else die "no sha256sum/shasum available"; fi
}

record_manifest() { # $1 = file (relative to repo), $2 = size bytes
  local hash
  hash="$(sha256_of "$REPO_DIR/$1")"
  printf '%s  %s  sha256:%s  %s\n' "$ISO_TS" "$1" "$hash" "$2" >> "$BACKUP_ROOT/MANIFEST.txt"
  chmod 600 "$BACKUP_ROOT/MANIFEST.txt" 2>/dev/null || true
}

retain_only_newest() { # $1 = directory, $2 = glob prefix
  local dir="$1" prefix="$2" files count f
  files="$(ls -1t "$dir"/"$prefix"* 2>/dev/null || true)" # ls fails under pipefail when glob misses
  [ -z "$files" ] && return 0
  count="$(printf '%s\n' "$files" | wc -l)"
  [ "$count" -le "$BACKUP_RETAIN" ] && return 0
  log "retention: $count archives in $dir exceed BACKUP_RETAIN=$BACKUP_RETAIN; pruning oldest"
  printf '%s\n' "$files" | tail -n +"$((BACKUP_RETAIN + 1))" | while IFS= read -r f; do
    rm -f -- "$f"
    log "retention: removed $(basename "$f")"
  done
}

# ---------------------------------------------------------------------------
# 1) Database backup (Postgres custom dump OR SQLite snapshot)
# ---------------------------------------------------------------------------
backup_database() {
  local out size
  if [ -n "${DATABASE_URL:-}" ] && [[ "$DATABASE_URL" != file:* ]]; then
    have pg_dump || die "pg_dump not found; install postgresql-client"
    out="$BACKUP_ROOT/postgres/elp-$TS.dump"
    log "database: pg_dump (custom format) -> $out"
    pg_dump "$DATABASE_URL" -Fc -f "$out"
    size="$(stat -c%s "$out" 2>/dev/null || stat -f%z "$out")"
    chmod 600 "$out"
    record_manifest "backups/postgres/elp-$TS.dump" "$size"
    log "database: pg_dump OK ($size bytes)"
  else
    have sqlite3 && SQLITE="yes" || SQLITE="no"
    local tmp="$BACKUP_ROOT/sqlite/.tmp-elp-$TS.db"
    if [ "$SQLITE" = "yes" ] && [ -f "$REPO_DIR/db/custom.db" ]; then
      log "database: SQLite snapshot via sqlite3 .backup (WAL-safe)"
      sqlite3 "$REPO_DIR/db/custom.db" ".backup '$tmp'"
    elif [ -f "$REPO_DIR/db/custom.db" ]; then
      log "database: sqlite3 missing — falling back to cp (slightly less safe if WAL is active)"
      cp "$REPO_DIR/db/custom.db" "$tmp"
    else
      die "db/custom.db not found and DATABASE_URL is not a Postgres URL"
    fi
    out="$BACKUP_ROOT/sqlite/elp-sqlite-$TS.db.gz"
    gzip -f - < "$tmp" > "$out"
    rm -f "$tmp"
    size="$(stat -c%s "$out" 2>/dev/null || stat -f%z "$out")"
    chmod 600 "$out"
    record_manifest "backups/sqlite/elp-sqlite-$TS.db.gz" "$size"
    log "database: SQLite snapshot OK ($size bytes)"
  fi
}

# ---------------------------------------------------------------------------
# 2) Data files archive (pipeline artifacts + migration SQL)
# ---------------------------------------------------------------------------
backup_files() {
  have tar || die "tar not found"
  local out="$BACKUP_ROOT/files/elp-files-$TS.tar.gz"
  local -a inputs=()
  local f
  for f in "$REPO_DIR"/data/processed/*.json "$REPO_DIR"/data/processed/*.csv; do
    [ -e "$f" ] && inputs+=("data/processed/$(basename "$f")")
  done
  if [ -d "$REPO_DIR/prisma/migrations" ]; then
    inputs+=("prisma/migrations")
  fi
  [ "${#inputs[@]}" -eq 0 ] && die "no data files found to archive"
  log "files: tar+gzip ${#inputs[@]} paths -> $out"
  tar -czf "$out" -C "$REPO_DIR" "${inputs[@]}"
  local size
  size="$(stat -c%s "$out" 2>/dev/null || stat -f%z "$out")"
  chmod 600 "$out"
  record_manifest "backups/files/elp-files-$TS.tar.gz" "$size"
  log "files: archive OK ($size bytes)"
}

# ---------------------------------------------------------------------------
# main
# ---------------------------------------------------------------------------
log "backup start (mode: $(if [ -n "${DATABASE_URL:-}" ] && [[ "$DATABASE_URL" != file:* ]]; then echo postgres; else echo sqlite; fi), retain=$BACKUP_RETAIN)"
backup_database
backup_files

retain_only_newest "$BACKUP_ROOT/postgres" "elp-"
retain_only_newest "$BACKUP_ROOT/sqlite"   "elp-sqlite-"
retain_only_newest "$BACKUP_ROOT/files"    "elp-files-"

log "backup complete"
