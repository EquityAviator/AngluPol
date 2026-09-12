# Backups & Restore (requirement 39)

Operational guide for backing up, restoring, and — critically — **testing**
restores of the English–Polish Learning Platform. The three tools:

| Script | Purpose |
| --- | --- |
| `scripts/backup.sh` | Full backup: database dump + data-file archive + manifest + retention |
| `scripts/restore.sh` | Restore newest (or a named) dump; guarded by `--i-understand-this-overwrites-data` |
| `scripts/verify-restore.sh` | **Restore drill**: restores into a throwaway target, counts rows, prints PASS/FAIL |

The repo also exposes `bun run backup` → `scripts/backup.sh`.

---

## 1. What gets backed up

### Database (mode auto-detected from `DATABASE_URL`)

- **Production (PostgreSQL):** `pg_dump "$DATABASE_URL" -Fc` — custom-format
  dump (compressed, restores selectively) →
  `backups/postgres/elp-YYYYmmdd-HHMMSS.dump`.
- **Development (SQLite):** when `DATABASE_URL` is unset or starts with `file:`,
  the script snapshots `db/custom.db` via `sqlite3 .backup` (WAL-safe, consistent
  even while the dev server writes). If the `sqlite3` CLI is not installed it
  falls back to plain `cp` (slightly less safe if a WAL is active) →
  `backups/sqlite/elp-sqlite-<ts>.db.gz`.

### Data files

Everything needed to rebuild or re-load the vocabulary pipeline output plus the
migration history:

- `data/processed/*.json`, `data/processed/*.csv`
  (vocabulary.json, taxonomy.json, report.json, manifest.json, vocabulary.csv, …)
- `prisma/migrations/` (migration SQL)

These are tar+gzip'd → `backups/files/elp-files-<ts>.tar.gz`.

### Manifest

Every archive appends one line to `backups/MANIFEST.txt`:

```
2026-09-12T17:06:40Z  backups/sqlite/elp-sqlite-20260912-170639.db.gz  sha256:c07924…7378  5728932
2026-09-12T17:06:40Z  backups/files/elp-files-20260912-170639.tar.gz  sha256:13740d…ba15  1922635
```

Fields: ISO-8601 UTC timestamp · repo-relative path · SHA-256 · size in bytes.
Use it to verify integrity before a restore: `sha256sum <file>` must match.

### Retention & permissions

- `BACKUP_RETAIN` (default **14**) newest archives are kept **per directory**
  (`postgres/`, `sqlite/`, `files/`); older ones are pruned each run.
- The `backups/` tree is `0700`; archive files and the manifest are `0600`
  (umask 077). Dumps contain personal data (student names, learning histories)
  — treat them as confidential.

---

## 2. Scheduling

Daily backup at 02:30 and a weekly restore drill (Sunday 03:15) via cron:

```cron
# m  h  dom mon dow  command
30  2  *   *   *    cd /srv/anglopol && DATABASE_URL="$(cat /etc/anglopol/db-url)" BACKUP_RETAIN=14 /usr/bin/bash scripts/backup.sh >> /var/log/anglopol-backup.log 2>&1
15  3  *   *   0    cd /srv/anglopol && DATABASE_URL="$(cat /etc/anglopol/db-url)" /usr/bin/bash scripts/verify-restore.sh >> /var/log/anglopol-verify.log 2>&1
```

A systemd-timer equivalent (one timer + one service with
`OnCalendar=*-*-* 02:30:00` and `OnCalendar=Sun *-*-* 03:15:00`) works the same
way. In a Docker Compose deployment run both from the **host** or a sidecar
container that has `postgresql-client` and can reach the `postgres` service —
the app container holds no dumps.

> Keep at least one archive **off the same machine** (object storage, another
> host, offline media). Copy the matching `MANIFEST.txt` lines along with it.

## 3. Credential protection

- `pg_dump`/`pg_restore` authenticate with `DATABASE_URL`. Do **not** put the
  URL on the cron command line; read it from a root-owned file
  (`chmod 600 /etc/anglopol/db-url`) or the systemd `EnvironmentFile=`.
- Whoever can read a dump can read every student's data: `0600`/`0700` is the
  floor — put `backups/` on an encrypted volume or an access-controlled share.
- `scripts/verify-restore.sh` needs `CREATE DATABASE` rights. Prefer a dedicated
  role: `CREATE ROLE backup_operator LOGIN PASSWORD '…'; GRANT CREATE ON DATABASE postgres TO backup_operator;`
- The manifest contains no secrets (paths + hashes only) and may be stored
  alongside the off-site copy for integrity checks.

## 4. Full restore procedure

### Postgres (production)

```bash
# 1. list candidates (newest first)
ls -1t backups/postgres/

# 2. stop writes (compose: stop the app, keep the DB up)
docker compose stop app realtime

# 3. restore — replaces the schema/data in the target database
bash scripts/restore.sh --i-understand-this-overwrites-data backups/postgres/elp-20260912-023001.dump

# 4. restart and smoke-check
docker compose start app realtime
curl -fsS http://localhost:3000/api
```

`restore.sh` runs `pg_restore -d "$DATABASE_URL" --clean --if-exists --no-owner
--no-privileges`. `--clean` drops existing objects first; `--if-exists` makes an
empty target behave the same as a populated one. If `pg_restore` fails midway the
database may be partially restored — fix the cause and re-run (the dump is the
source of truth, re-running is safe).

### SQLite (development)

```bash
bash scripts/restore.sh --i-understand-this-overwrites-data
# or a specific snapshot:
bash scripts/restore.sh --i-understand-this-overwrites-data backups/sqlite/elp-sqlite-20260912-023001.db.gz
```

The script keeps a safety copy of the current database
(`db/custom.db.pre-restore-<ts>`), stages the snapshot, runs `PRAGMA
integrity_check` (when `sqlite3` is installed), then swaps it into place. Delete
the safety file once the app verifies.

### File archives (pipeline data / migrations)

Deliberately **not** auto-applied:

```bash
bash scripts/restore.sh --i-understand-this-overwrites-data --files backups/files/elp-files-20260912-023001.tar.gz
```

It extracts into `backups/restore-staging-<ts>/` and prints the manual steps
(rsync `data/processed/` back, re-run `bun scripts/load-vocabulary.ts` if you
want the DB refreshed).

## 5. The restore TEST (untested backups don't count)

Run `scripts/verify-restore.sh` after every backup schedule change and at least
**weekly**. It is operations tooling, not an application test suite.

**Postgres drill:** creates a throwaway database
`elp_restore_test_<dump-ts>` (name derived from the dump, so each drill is
idempotent), `pg_restore`s the newest dump into it, prints `\dt` plus row counts
for the key tables, then **drops** the throwaway DB (guaranteed by a `trap`, even
on failure):

```
Sense = 15636          ← master vocabulary MUST be > 0
Student = 2
StudentSenseState = 48
ReviewLog = 311
LearningEvent = 2044
SUMMARY: PASS=5 FAIL=0 — restore drill PASSED (throwaway DB dropped by trap)
```

Failure semantics: `FAIL` is reported when the dump is missing, `pg_restore`
errors, a table can't be counted, or **`Sense` is empty** (master vocabulary
lost). Empty `Student`/`ReviewLog`/`LearningEvent` are WARNs (legitimate on a
fresh deployment).

**SQLite drill:** gunzips the newest snapshot to a temp file, runs `PRAGMA
integrity_check` and the same row counts, then removes the temp file. Requires
the `sqlite3` CLI.

Exit code `0` = PASS, `1` = FAIL — wire it straight into cron/mail.

## 6. RPO / RTO notes

| Metric | Target | How it is met |
| --- | --- | --- |
| **RPO** (max data loss) | ≤ 24 h with daily backups; ≤ 1 h if you add an hourly cron | Backup cadence. All write traffic is in the database; nothing durable lives only in the app or the realtime service (mirror state is ephemeral by design). |
| **RTO** (max restore time) | ≈ 15–30 min for a single-host Compose deployment | `stop app` → `restore.sh` (~1 min per GB) → `start app`. The data-file archive + `load-vocabulary.ts` rebuild vocabulary in minutes if the DB path alone were chosen. |

Notes:

- **Master vocabulary is reproducible** from the pipeline + `load-vocabulary.ts`,
  but student learning states (`StudentSenseState`, `ReviewLog`, `LearningEvent`)
  exist *only* in backups — that is the data you are really protecting.
- Test the drill on the **off-site** copy at least quarterly: copy a dump to the
  second location and run `verify-restore.sh` there (`BACKUP_ROOT=/path`).
- After a restore, `prisma migrate deploy` is NOT needed if the dump postdates
  the latest migration (dumps contain the schema). If the dump is older than a
  new migration, running `migrate deploy` will bring it forward.
