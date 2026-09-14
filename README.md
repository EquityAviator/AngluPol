# AngluPol — English–Polish Personalized English Learning Platform

A production-ready platform for teaching English vocabulary to Polish-speaking
students: a teacher studio, accountless students with private URLs, four
activity types driven by one shared FSRS spaced-repetition kernel, standardized
learning events, a live teacher mirror (structured state, **no media capture**),
a reproducible Python vocabulary pipeline (~15.6k senses from FreeDict +
frequency data), and complete operational tooling (backups, restore drills,
Docker Compose deployment with automatic HTTPS).

Built per the 50-requirement spec in
`upload/English_Polish_Learning_Platform_Detailed_Requirements.docx`.

## 🌐 Live demo

Check out the live demo here: **[https://anglupol.space-z.ai](https://anglupol.space-z.ai)**

## Quickstart (development)

```bash
bun install
cp .env.example .env                  # min: DATABASE_URL=file:/abs/path/db/custom.db
bun run db:generate && bun run db:push
bun run vocab:build && bun run vocab:load   # pipeline → data/processed → DB
bun run db:seed && bun scripts/seed-demo.ts # teacher + demo students/links
bun run dev                           # Next.js on :3000
cd mini-services/realtime-service && bun install && bun run dev   # socket.io :3003
```

Open `http://localhost:3000/` · teacher `teacher@anglopol.local` /
`AngluPol2024!` (seeded — dev only) · student links are printed by the seed and
saved to `data/processed/demo-links.json`. Realtime reaches the browser through
the sandbox gateway as `/?XTransformPort=3003`. Full details:
**[docs/INSTALL.md](docs/INSTALL.md)**.

## Quickstart (production)

```bash
cp .env.example .env    # set POSTGRES_PASSWORD, INTERNAL_API_SECRET, SITE_DOMAIN, APP_URL
docker compose up -d --build
# app boots: pg_isready wait → prisma migrate deploy → server; Caddy does automatic HTTPS
bun run vocab:load      # load vocabulary against the Postgres DB (see docs/DEPLOY.md)
```

Then complete the **first-run checklist** in
**[docs/DEPLOY.md](docs/DEPLOY.md)** (change the seeded teacher password!).
Backups: **[docs/BACKUPS.md](docs/BACKUPS.md)** — `scripts/backup.sh` (daily
cron), `scripts/restore.sh`, and the mandatory weekly restore test
`scripts/verify-restore.sh`.

## Repository map

```
prisma/schema.prisma        data model (SQLite dev / Postgres-prod portable)
src/lib/core/               FSRS-4.5 · learning states · events v1 · result
                            processor · session service · selection service
src/lib/activities/         ActivityModule registry: Flashcards, Memory, Quiz,
                            Fill-in-the-Blank (server-side build + grading)
src/lib/auth/               teacher sessions · student tokens · scrypt
src/app/api/**              REST route handlers (see docs/API.md)
src/views/                  teacher studio (11 views) · student app · 4 players
src/lib/client-mirror.ts    realtime mirror publisher (socket + REST fallback)
mini-services/realtime-service/   socket.io sidecar :3003 (Live Teacher Mirror)
pipeline/                   Python vocabulary pipeline (13 steps → data/processed)
scripts/                    load-vocabulary · seed · seed-demo · backup · restore
                            · verify-restore
Dockerfile (targets: runner, realtime) · docker-compose.yml · deploy/Caddyfile
docs/                       full documentation set (below)
```

## Documentation

| Doc | Contents |
| --- | --- |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | core-vs-activities design, module map, ADR (route handlers vs FastAPI), deviations |
| [docs/DATABASE.md](docs/DATABASE.md) | every model, indexes, ownership islands, ERD, SQLite→Postgres |
| [docs/API.md](docs/API.md) | full endpoint reference (auth/teacher/student/links/internal) |
| [docs/INSTALL.md](docs/INSTALL.md) | local dev setup end-to-end |
| [docs/DEPLOY.md](docs/DEPLOY.md) | Docker Compose production deployment, HTTPS, checklist |
| [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md) | every env var explained |
| [docs/MIGRATIONS.md](docs/MIGRATIONS.md) | db push vs migrate dev vs migrate deploy |
| [docs/ACTIVITY-ARCHITECTURE.md](docs/ACTIVITY-ARCHITECTURE.md) | ActivityModule contract, rating mappings, adding activity #5 |
| [docs/EVENTS.md](docs/EVENTS.md) | event schema v1, idempotency, answer-events restriction |
| [docs/FSRS.md](docs/FSRS.md) | FSRS-4.5 internals, MASTERED rule, teacher overrides |
| [docs/REALTIME.md](docs/REALTIME.md) | mirror topology, protocol, monotonic versions, privacy |
| [docs/VOCABULARY-PIPELINE.md](docs/VOCABULARY-PIPELINE.md) | 13 pipeline steps, sources & licenses, heuristics, QC |
| [docs/BACKUPS.md](docs/BACKUPS.md) | backup/restore/verify procedures, RPO/RTO |
| [docs/MAINTENANCE.md](docs/MAINTENANCE.md) | ops runbook + troubleshooting table |
| [docs/TESTING.md](docs/TESTING.md) | verified E2E flows + the automated test plan for CI |
| [docs/SECURITY.md](docs/SECURITY.md) | threat model, token model, CSRF, rate limits, headers |
| [docs/GAMIFICATION.md](docs/GAMIFICATION.md) | XP / levels / streak rules, server-side awards |
| [docs/THEMING.md](docs/THEMING.md) | light/dark theming, next-themes setup, dark remap layer |

## Demo credentials (seeded)

`teacher@anglopol.local` / `AngluPol2024!` — created by `bun run db:seed` with
two demo students ("Alice Kowalska", "Bartek Nowak") and their one-time private
URLs in `data/processed/demo-links.json`. **Seeded convenience only:** change
the password immediately in any shared/production environment.

## Scope exclusions & notes

- **Audio/pronunciation is out of scope** (spec §50) — no TTS/ASR; the
  `Permissions-Policy` header blocks camera/microphone/display-capture, and the
  realtime mirror carries structured JSON state only, never media.
- Backend uses Next.js route handlers instead of FastAPI (sandbox runtime
  constraint); domain logic is isolated in `src/lib/core` so a port is
  mechanical — see the ADR in `docs/ARCHITECTURE.md` §4.

## Licenses & data attribution

- Application code: private project (no open-source license file added).
- Vocabulary data: **FreeDict eng-pol 0.2.1** (GPL 3+ XML / GFDL 1.2+ content)
  for headwords/definitions/translations; **FrequencyWords (OpenSubtitles 2018)**
  for frequency ranks; **Oxford 3000** as a level anchor; CEFR-J/NGSL as
  best-effort anchors; curated A1/A2 seeds and example sentences are original.
  Provenance strings (`source`, `cefrSource`, `origin`) are stored per row and
  preserved by every export — see `docs/VOCABULARY-PIPELINE.md` §2/§6.
