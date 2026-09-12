#!/usr/bin/env bash
# ============================================================================
# verify-restore.sh — documented RESTORE TEST (requirement 39)
# ----------------------------------------------------------------------------
# "Untested backups don't count." This script proves that the newest backup
# actually restores, WITHOUT touching the live database:
#
#   Postgres mode:
#     1. take the newest backups/postgres/*.dump (or pass one as $1)
#     2. CREATE DATABASE elp_restore_test_<ts>   (throwaway, name from dump ts)
#     3. pg_restore the dump into it
#     4. psql: \dt + row counts of key tables
#        (Sense, Student, StudentSenseState, ReviewLog, LearningEvent)
#     5. print a PASS/FAIL summary
#     6. DROP the throwaway database (also on failure / Ctrl-C via trap)
#
#   SQLite mode:
#     1. take the newest backups/sqlite/*.db.gz (or pass one as $1)
#     2. gunzip to a temp file
#     3. PRAGMA integrity_check + row counts of the same tables
#     4. print PASS/FAIL and remove the temp file
#
# This is OPERATIONS tooling (a backup drill), not an application test suite.
# Schedule it weekly (see docs/BACKUPS.md).
# Exit codes: 0 = PASS, 1 = FAIL/usage.
# ============================================================================
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUP_ROOT="${BACKUP_ROOT:-$REPO_DIR/backups}"
TS="$(date +%Y%m%d-%H%M%S)"

log() { printf '[%s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
have() { command -v "$1" >/dev/null 2>&1; }

PASS=0; FAIL=0
pass() { log "PASS: $*"; PASS=$((PASS + 1)); }
fail() { log "FAIL: $*"; FAIL=$((FAIL + 1)); }

is_postgres=0
if [ -n "${DATABASE_URL:-}" ] && [[ "$DATABASE_URL" != file:* ]]; then
  is_postgres=1
fi

# ---------------------------------------------------------------------------
# Postgres drill
# ---------------------------------------------------------------------------
pg_drill() {
  local dump="${1:-}"
  [ -n "$dump" ] || dump="$(ls -1t "$BACKUP_ROOT"/postgres/*.dump 2>/dev/null | head -n 1 || true)"
  if [ -z "$dump" ] || [ ! -f "$dump" ]; then
    fail "no postgres dump found in $BACKUP_ROOT/postgres — run scripts/backup.sh first"
    log "SUMMARY: PASS=$PASS FAIL=$FAIL"
    exit 1
  fi
  have psql      || { fail "psql not found"; exit 1; }
  have pg_restore || { fail "pg_restore not found"; exit 1; }

  # Derive <ts> from the dump filename (elp-YYYYmmdd-HHMMSS.dump)
  local dump_ts
  dump_ts="$(basename "$dump" .dump)"
  dump_ts="${dump_ts#elp-}"
  local TEST_DB="elp_restore_test_${dump_ts}"
  TEST_DB="${TEST_DB:0:63}"

  # Split the URL: keep scheme+auth+host+port, swap the database path segment.
  local ROOT QS
  if [[ "$DATABASE_URL" == *"?"* ]]; then
    ROOT="${DATABASE_URL%%\?*}"; QS="?${DATABASE_URL#*\?}"
  else
    ROOT="$DATABASE_URL"; QS=""
  fi
  local MAINT_URL TEST_URL
  MAINT_URL="${ROOT%/*}/postgres${QS}"
  TEST_URL="${ROOT%/*}/${TEST_DB}${QS}"

  log "restore drill: $(basename "$dump") -> throwaway database $TEST_DB"
  trap 'psql "$MAINT_URL" -c "DROP DATABASE IF EXISTS \"$TEST_DB\"" >/dev/null 2>&1 || true' EXIT

  if ! psql "$MAINT_URL" -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"$TEST_DB\""; then
    fail "could not CREATE DATABASE $TEST_DB"
    log "SUMMARY: PASS=$PASS FAIL=$FAIL"
    exit 1
  fi
  pass "created throwaway database $TEST_DB"

  if pg_restore -d "$TEST_URL" --no-owner --no-privileges "$dump" >/tmp/elp-verify-restore.$$.log 2>&1; then
    pass "pg_restore completed without errors"
  else
    # pg_restore exits 1 even for benign warnings; inspect the log.
    if grep -Eq "error|FATAL" /tmp/elp-verify-restore.$$.log; then
      fail "pg_restore reported errors (see /tmp/elp-verify-restore.$$.log)"
      log "SUMMARY: PASS=$PASS FAIL=$FAIL"
      exit 1
    else
      pass "pg_restore finished (warnings only — see /tmp/elp-verify-restore.$$.log)"
    fi
  fi
  rm -f /tmp/elp-verify-restore.$$.log

  log "tables in restored database:"
  psql "$TEST_URL" -c '\dt' || fail "\dt failed"

  log "row counts of key tables:"
  local COUNTS
  COUNTS="$(psql "$TEST_URL" -At -F'=' -c "
    SELECT 'Sense', COUNT(*) FROM \"Sense\"
    UNION ALL SELECT 'Student', COUNT(*) FROM \"Student\"
    UNION ALL SELECT 'StudentSenseState', COUNT(*) FROM \"StudentSenseState\"
    UNION ALL SELECT 'ReviewLog', COUNT(*) FROM \"ReviewLog\"
    UNION ALL SELECT 'LearningEvent', COUNT(*) FROM \"LearningEvent\";
  ")" || fail "count query failed"

  local table n
  while IFS='=' read -r table n; do
    [ -n "$table" ] || continue
    log "  $table = $n"
    case "$table" in
      Sense) if [ "$n" -gt 0 ]; then pass "master vocabulary present ($n senses)"; else fail "Sense table is EMPTY — master vocabulary did not restore"; fi ;;
      Student) if [ "$n" -gt 0 ]; then pass "students present ($n)"; else log "WARN: Student table empty (ok on a fresh deployment, suspicious otherwise)"; fi ;;
      StudentSenseState|ReviewLog|LearningEvent)
        if [ "$n" -gt 0 ]; then pass "$table populated ($n rows)"; else log "WARN: $table is empty (ok on a fresh deployment)"; fi ;;
    esac
  done <<< "$COUNTS"

  log "SUMMARY: PASS=$PASS FAIL=$FAIL — restore drill $([ "$FAIL" -eq 0 ] && echo PASSED || echo FAILED) (throwaway DB dropped by trap)"
  [ "$FAIL" -eq 0 ]
}

# ---------------------------------------------------------------------------
# SQLite drill
# ---------------------------------------------------------------------------
sqlite_drill() {
  local snap="${1:-}"
  [ -n "$snap" ] || snap="$(ls -1t "$BACKUP_ROOT"/sqlite/*.db.gz 2>/dev/null | head -n 1 || true)"
  if [ -z "$snap" ] || [ ! -f "$snap" ]; then
    fail "no SQLite snapshot found in $BACKUP_ROOT/sqlite — run scripts/backup.sh first"
    log "SUMMARY: PASS=$PASS FAIL=$FAIL"
    exit 1
  fi
  if ! have sqlite3 && ! have python3; then
    fail "neither sqlite3 CLI nor python3 found — install one and re-run the drill"
    exit 1
  fi

  local TMP
  TMP="$(mktemp /tmp/elp-restore-test-XXXXXX.db)"
  trap 'rm -f "${TMP:-}"' EXIT

  case "$snap" in
    *.gz) gzip -dc "$snap" > "$TMP" ;;
    *)    cp "$snap" "$TMP" ;;
  esac
  log "restore drill: $(basename "$snap") -> temp file $TMP"

  if have sqlite3; then
    local RESULT
    RESULT="$(sqlite3 "$TMP" "PRAGMA integrity_check;")"
    if [ "$RESULT" = "ok" ]; then pass "PRAGMA integrity_check: ok"; else fail "PRAGMA integrity_check: $RESULT"; fi
  fi

  if have python3; then
    # python stdlib drill (works on minimal hosts without the sqlite3 CLI)
    if python3 - "$TMP" <<'PYEOF'
import sqlite3, sys
con = sqlite3.connect(f"file:{sys.argv[1]}?mode=ro", uri=True)
ok = con.execute("PRAGMA integrity_check").fetchone()[0]
print(f"RESULT integrity={ok}")
total_fail = 0
if ok != "ok":
    total_fail += 1
for table in ["Sense", "Student", "StudentSenseState", "ReviewLog", "LearningEvent"]:
    try:
        n = con.execute(f'SELECT COUNT(*) FROM "{table}"').fetchone()[0]
        print(f"ROWCOUNT {table}={n}")
        if table == "Sense" and n == 0:
            print("RESULT sense_empty")
            total_fail += 1
    except Exception as exc:
        print(f"RESULT query_fail {table}: {exc}")
        total_fail += 1
sys.exit(1 if total_fail else 0)
PYEOF
    then pass "python drill: integrity + row counts OK"
    else fail "python drill reported problems"; fi
  fi

  if have sqlite3; then
    local table n stmt
    for table in Sense Student StudentSenseState ReviewLog LearningEvent; do
      stmt="SELECT COUNT(*) FROM \"$table\";"
      if n="$(sqlite3 "$TMP" "$stmt" 2>/dev/null)"; then
        log "  $table = $n"
        if [ "$table" = "Sense" ] && [ "$n" -eq 0 ]; then
          fail "master vocabulary table is EMPTY in the snapshot"
        elif [ "$n" -gt 0 ]; then
          pass "$table readable and populated ($n rows)"
        else
          log "WARN: $table is empty (ok on a fresh deployment)"
        fi
      else
        fail "query failed: $stmt"
      fi
    done
  fi

  log "SUMMARY: PASS=$PASS FAIL=$FAIL — restore drill $([ "$FAIL" -eq 0 ] && echo PASSED || echo FAILED) (temp file removed by trap)"
  [ "$FAIL" -eq 0 ]
}

if [ "$is_postgres" -eq 1 ]; then pg_drill "${1:-}"; else sqlite_drill "${1:-}"; fi
