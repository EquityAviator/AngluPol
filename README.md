<div align="center">
  <img src="client-doc/assets/anglupol-logo.png" alt="AngluPol logo" width="140"/>
</div>

# AngluPol — English–Polish Personalized English Learning Platform

[![Next.js](https://img.shields.io/badge/Next.js-000000?style=flat-square&logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Prisma](https://img.shields.io/badge/Prisma-2D374E?style=flat-square&logo=prisma&logoColor=white)](https://www.prisma.io/)
[![Bun](https://img.shields.io/badge/Bun-000000?style=flat-square&logo=bun&logoColor=white)](https://bun.sh/)
[![Docker](https://img.shields.io/badge/Docker-2496ED?style=flat-square&logo=docker&logoColor=white)](docs/DEPLOY.md)
[![FSRS-4.5](https://img.shields.io/badge/spaced%20repetition-FSRS--4.5-16a34a?style=flat-square)](docs/FSRS.md)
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

**Demo Credentials (Teacher Login)**

- **Login:** `teacher@anglopol.local`
- **Password:** `AngluPol2024!`

## 📸 Overview

A visual tour of the whole system — the teacher studio, the accountless student
app, realtime monitoring, and the core system design artifacts.

### Teacher studio

<table>
<tr>
<td align="center" width="50%"><img src="client-doc/summary/assets/01-teacher-login.png" alt="Teacher login screen" width="420"/><br/><sub><b>Teacher login</b> — secure account access</sub></td>
<td align="center" width="50%"><img src="client-doc/summary/assets/02-teacher-dashboard.png" alt="Teacher dashboard" width="420"/><br/><sub><b>Dashboard</b> — classes, schedule &amp; XP leaderboard</sub></td>
</tr>
<tr>
<td align="center" width="50%"><img src="client-doc/summary/assets/03-teacher-students.png" alt="Student management" width="420"/><br/><sub><b>Students</b> — private links &amp; progress</sub></td>
<td align="center" width="50%"><img src="client-doc/summary/assets/04-teacher-vocabulary.png" alt="Vocabulary browser" width="420"/><br/><sub><b>Vocabulary</b> — ~15.6k senses with translations</sub></td>
</tr>
<tr>
<td align="center" width="50%"><img src="client-doc/summary/assets/05-teacher-activities.png" alt="Activity assignment" width="420"/><br/><sub><b>Activities</b> — assign Flashcards, Memory, Quiz, Fill-in-the-Blank</sub></td>
<td align="center" width="50%"><img src="client-doc/summary/assets/06-teacher-monitor-live.png" alt="Live monitor" width="420"/><br/><sub><b>Live monitor</b> — realtime student mirroring</sub></td>
</tr>
</table>

### Student experience

<table>
<tr>
<td align="center" width="50%"><img src="client-doc/summary/assets/07-student-dashboard.png" alt="Student dashboard" width="420"/><br/><sub><b>Student dashboard</b> — no account needed, opens from a private URL</sub></td>
<td align="center" width="50%"><img src="client-doc/summary/assets/08-student-flashcards.png" alt="Flashcards activity" width="420"/><br/><sub><b>Flashcards</b> — bidirectional EN ⇄ PL practice</sub></td>
</tr>
<tr>
<td align="center" width="50%"><img src="client-doc/summary/assets/09-student-memory.png" alt="Memory matching game" width="420"/><br/><sub><b>Memory</b> — match English–Polish pairs</sub></td>
<td align="center" width="50%"><img src="client-doc/summary/assets/10-student-mobile.png" alt="Mobile view" width="420"/><br/><sub><b>Mobile-first</b> — works on any device</sub></td>
</tr>
</table>

### System design

<table>
<tr>
<td align="center"><img src="client-doc/assets/architecture.png" alt="Architecture diagram" width="460"/><br/><sub><b>Architecture</b> — shared FSRS core vs. activity modules</sub></td>
</tr>
<tr>
<td align="center"><img src="client-doc/assets/chart_coverage.png" alt="Vocabulary coverage chart" width="460"/><br/><sub><b>Vocabulary coverage</b></sub></td>
</tr>
<tr>
<td align="center"><img src="client-doc/assets/chart_requirements.png" alt="Requirements coverage chart" width="460"/><br/><sub><b>Requirements coverage</b></sub></td>
</tr>
</table>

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
