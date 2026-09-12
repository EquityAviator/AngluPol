# Migrations

How schema changes move from the Prisma schema to databases — in development
and in production.

## 1. Concepts

| Command | What it does | When to use |
| --- | --- | --- |
| `bun run db:generate` | `prisma generate` — regenerates the typed client from `prisma/schema.prisma` | after every schema change |
| `bun run db:push` | `prisma db push` — diffs schema ↔ DB and applies directly. **No migration files, no history**, `--accept-data-loss` is pre-set in the npm script | local prototyping only |
| `bun run db:migrate` | `prisma migrate dev` — creates a new migration in `prisma/migrations/`, applies it, regenerates the client; detects drift and can reset | authoring migrations (dev) |
| `bunx prisma migrate deploy` | applies all **pending** migrations in order; never resets, never rewrites history; records state in the `_prisma_migrations` table | production (run by `deploy/entrypoint.sh` on every app start) |
| `bun run db:reset` | `prisma migrate reset` — drop, replay all migrations, run seed hooks | destructive, dev only |

## 2. How `0001_init` was generated

The initial migration at `prisma/migrations/0001_init/migration.sql` captures the
complete first schema (teacher accounts, master vocabulary incl. taxonomy tree,
students/tokens, sets, activities/assignments/sessions, `StudentSenseState`,
`ReviewLog`, `LearningEvent` — ~30 tables + indexes). It was produced from
`prisma/schema.prisma` (the single source of truth) by Prisma's migration engine
against the dev SQLite datasource, and is committed so that:

- fresh dev machines can replay it (`prisma migrate deploy` or `migrate dev`),
- the production entrypoint can apply the equivalent schema to Postgres,
- reviewers can read the SQL that created the world.

⚠ **Known gap (flagged for the release checklist):** `prisma/migrations/` is
committed **without a `migration_lock.toml`**. Prisma writes this lock file
(provider fingerprint) automatically when a migration is created via
`prisma migrate dev`; `prisma migrate deploy` expects it. Before the first
production deploy, run once in dev:

```bash
bun run db:migrate        # re-runs/creates migrations through the CLI
# → creates prisma/migrations/migration_lock.toml (provider = "sqlite")
```

or add it by hand. See §3 for the Postgres variant.

## 3. SQLite → PostgreSQL for production

Prisma migration SQL is **provider-specific** (SQLite `DATETIME`/`TEXT` vs
Postgres `timestamp`/`text`), and the lock file pins the provider. The repo
ships SQLite dialect because the dev datasource is SQLite. One-time release
step:

```bash
# 1. switch the datasource in prisma/schema.prisma:
#      provider = "postgresql"
# 2. point DATABASE_URL at the (empty) production database, then:
bunx prisma migrate dev --name postgres_baseline   # regenerates 0001_init for Postgres
#    (or: keep the SQLite migration for history and let Prisma create a
#     Postgres-baseline migration; do NOT hand-edit SQL dialects)
# 3. commit: schema.prisma (provider), prisma/migrations/** (incl. lock file)
```

After that, production needs **no** manual SQL — `deploy/entrypoint.sh` runs
`bunx --bun prisma migrate deploy` at every container start, and
`docker compose up -d --build` ships schema changes with the app.

The models themselves are already portable (enums as `String`, JSON payloads as
`String`, string ids, indexed FKs) — see `docs/DATABASE.md` §4.

## 4. Creating new migrations (the normal loop)

```bash
# 1. edit prisma/schema.prisma
# 2. generate a named migration and apply it locally:
bun run db:migrate            # prisma migrate dev --name <change_summary>
# 3. commit BOTH:
#      prisma/schema.prisma
#      prisma/migrations/<timestamp>_<name>/migration.sql
# 4. production: docker compose up -d --build app
#      → entrypoint runs `prisma migrate deploy` → only the new migration applies
```

Rules of thumb:

- **Never edit a committed migration** that has run anywhere. Add a new one
  (even to fix a typo in a previous one).
- **Back up first:** run `scripts/backup.sh` before shipping a migration
  (`docs/BACKUPS.md`); `migrate deploy` is safe but not reversible by itself.
- **Data backfills:** prefer Prisma-level scripts (e.g. `scripts/load-vocabulary.ts`
  idempotently upserts vocabulary by `senseKey`) over exotic SQL inside
  migrations; keep migrations purely structural where possible.
- **Client regeneration** is automatic with `migrate dev`; in prod the client is
  generated at image build time (`bunx prisma generate` in the Dockerfile `deps`
  stage).

## 5. Checking state

```bash
bunx prisma migrate status                       # pending/applied vs the DB
docker compose exec postgres psql -U anglopol -c \
  'SELECT migration_name, finished_at FROM "_prisma_migrations" ORDER BY finished_at DESC LIMIT 5;'
```

## 6. Failure playbook

| Symptom | Cause | Fix |
| --- | --- | --- |
| `P3006` / drift warning in dev | schema and DB out of sync (e.g. after `db push` experiments) | `bun run db:reset` (dev only) or `prisma migrate dev` to re-baseline |
| `migrate deploy` fails in container | DB unreachable or lock/provider mismatch | check `pg_isready` wait logs; confirm the provider step in §3 was done |
| migration half-applied | crash mid-migrate | Prisma records the failed row in `_prisma_migrations` — resolve (`prisma migrate resolve --rolled-back <name>`), fix, re-deploy **after restoring the backup if data was touched** |
| student data lost after deploy | destructive change (dropped column) | restore from `backups/postgres/*.dump` (`docs/BACKUPS.md`) — this is why backups run before migrations |
