# Installation — Local Development

Target: a working dev environment of the English–Polish Learning Platform on a
single machine (Next.js app on :3000 + realtime service on :3003 + sandbox
Caddy gateway on :81). Production installation is covered in `docs/DEPLOY.md`.

## Prerequisites

| Tool | Version | Used for |
| --- | --- | --- |
| [bun](https://bun.sh) | ≥ 1.1 | package manager, TS runner, `next build`/`next dev` |
| Python 3 | ≥ 3.10 | vocabulary pipeline (`pipeline/`) |
| git | any | obviously |
| sqlite3 CLI (optional) | any | WAL-safe dev backups (`scripts/backup.sh`) |

No local PostgreSQL is needed for development — Prisma runs on SQLite
(`db/custom.db`).

## 1. Install dependencies

```bash
git clone <repo> && cd my-project
bun install
```

## 2. Environment

```bash
cp .env.example .env
```

Minimum for development — `.env` needs only:

```
DATABASE_URL=file:/absolute/path/to/this/repo/db/custom.db
```

(`file:../db/custom.db` also works — relative `file:` URLs resolve against
`prisma/schema.prisma`.) Optional dev vars: `SEED_TEACHER_EMAIL`,
`SEED_TEACHER_PASSWORD`, `INTERNAL_API_SECRET` (defaults are fine locally),
`FSRS_REQUEST_RETENTION=0.9`.

## 3. Create the database schema

```bash
bun run db:generate      # prisma generate → node_modules/.prisma client
bun run db:push          # prisma db push → creates tables in db/custom.db
```

`db push` is the fast dev loop. If you want a replayable migration history
instead, use `bun run db:migrate` (`prisma migrate dev`) — see
`docs/MIGRATIONS.md`.

## 4. Vocabulary pipeline + load

```bash
bun run vocab:build      # python3 pipeline/run_all.py  (~2 min; downloads sources)
bun run vocab:load       # bun scripts/load-vocabulary.ts (idempotent upserts)
```

Expected output (pipeline 1.0.0): **~15,453 words / ~15,641 senses**, 1160-node
taxonomy, 100% translation & example coverage, 85% CEFR coverage. Artifacts land
in `data/processed/` (vocabulary.json/csv, taxonomy.json, report.json,
manifest.json). Full details: `docs/VOCABULARY-PIPELINE.md`.

Already ran the pipeline before? `python3 pipeline/run_all.py --skip-download`
uses the cached sources in `pipeline/.cache/`.

## 5. Seed accounts and demo data

```bash
bun run db:seed          # teacher account + 2 students + private links
bun scripts/seed-demo.ts # sets, assignments, sample states for the demo students
```

- Teacher: `teacher@anglopol.local` / `AngluPol2024!` (override via
  `SEED_TEACHER_EMAIL` / `SEED_TEACHER_PASSWORD` **before** seeding).
- Two students ("Alice Kowalska" A2, "Bartek Nowak" B1) are created with random
  private tokens. Their `/#/s/<token>` URLs are printed to the console **once**
  and saved to `data/processed/demo-links.json`.

## 6. Run the dev servers

Terminal 1 — Next.js app (API + UI):

```bash
bun run dev              # next dev -p 3000, logs tee'd to dev.log
```

Terminal 2 — realtime "Live Teacher Mirror" service:

```bash
cd mini-services/realtime-service
bun install              # socket.io only, first time
bun run dev              # bun --hot index.ts → :3003
```

Optional env for the sidecar: `REALTIME_PORT` (default 3003),
`NEXT_APP_URL` (default `http://127.0.0.1:3000`), `INTERNAL_API_SECRET`
(must match the app's value).

## 7. Open the app

| URL | What |
| --- | --- |
| `http://localhost:3000/` | Home → teacher login / student entry |
| `http://localhost:3000/#/teacher/login` | Teacher Studio (seeded credentials) |
| `http://localhost:3000/#/s/<studentToken>` | A student's private dashboard (from step 5 output) |
| `http://localhost:81/?XTransformPort=3003/?EIO=4&transport=polling` | Gateway → realtime handshake check (should print an engine.io `open` packet) |

**Sandbox/preview gateway note:** this repo ships a root `Caddyfile` that listens
on `:81` and generically proxies any path of the form `/?XTransformPort=<n>` to
`localhost:<n>`. When previewing through that gateway, use
`/?XTransformPort=3003` to reach the realtime service (the client code in
`src/lib/client-mirror.ts` and `use-monitor-socket.ts` already connects with
`io('/?XTransformPort=3003')`). In production the same routing key maps to the
`realtime` compose service — see `docs/DEPLOY.md`.

## 8. Verify the stack

```bash
curl -s http://localhost:3000/api          # → {"ok":true,…}
bun mini-services/realtime-service/smoke-test.ts   # auth-failure smoke test (fail-closed)
bash scripts/backup.sh                     # creates backups/ + MANIFEST.txt (SQLite mode)
bash scripts/verify-restore.sh             # restore drill (needs sqlite3 CLI)
```

## 9. Useful scripts

| Command | Effect |
| --- | --- |
| `bun run lint` | ESLint |
| `bun run build` | production build (standalone) |
| `bun run db:reset` | `prisma migrate reset` (drop + re-apply + re-seed hooks) |
| `bun run backup` | `scripts/backup.sh` |

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `PrismaClientInitializationError` on first request | `DATABASE_URL` missing/wrong in `.env`; run `bun run db:push` |
| Vocabulary load says `vocabulary.json not found` | Run `bun run vocab:build` first |
| Pipeline download fails (network) | Re-run with `--skip-download` (cached sources) or check `pipeline/.cache/manifest.json` |
| Realtime shows "Live · polling (3s)" instead of "Live · realtime" | Realtime service not running, or `INTERNAL_API_SECRET` mismatch between the two processes |
| Student link "invalid or no longer active" | Token was revoked/regenerated — copy the fresh URL from the teacher UI (Students → token menu) |
| Port 3000 busy | `PORT=3001 bun run dev` (and set `NEXT_APP_URL` for the sidecar accordingly) |
