# Architecture

The platform is a **core + modular activities** design: a stable domain kernel
(vocabulary, learning states, FSRS scheduling, events) that knows nothing about
individual activities, and a set of pluggable activity modules that plug into the
kernel through one contract. Everything runs inside one Next.js App Router
process, with a small socket.io sidecar for the live teacher mirror.

## 1. Core vs Activities

```
┌────────────────────────────────────────────────────────────────────────────┐
│                          TEACHER UI (React, hash router)                    │
│   dashboard · students · vocabulary · sets · activities · assignments      │
│   live monitor · data import/export · settings                              │
├────────────────────────────────────────────────────────────────────────────┤
│                          STUDENT UI (React, hash router)                    │
│   dashboard · my words · [ Flashcards | Memory | Quiz | FillBlank players ] │
└───────────────┬────────────────────────────────────────────┬───────────────┘
                │ fetch (bearer token / session cookie)       │ socket.io + REST mirror
┌───────────────▼───────────────────────────────┐   ┌────────▼────────────────┐
│              NEXT.JS ROUTE HANDLERS            │   │ realtime-service :3003  │
│  /api/auth /api/teacher /api/student /api/…   │   │ socket.io sidecar       │
│  auth · rate limits · zod · object authz      │   │ (structured state only, │
├───────────────────────────────────────────────┤   │  NO media capture)      │
│                CORE  (src/lib/core)            │   └────────┬────────────────┘
│  fsrs.ts            — FSRS-4.5 scheduler       │            │ auth via
│  learning-state.ts  — ASSIGNED→…→MASTERED      │            │ POST /api/internal/
│  events.ts          — event schema v1 (zod)    │            │ realtime-auth
│  result-processor.ts — one review pipeline ────┼──┐         │
│  session-service.ts — session lifecycle, event │  │         │
│                       append, answer pipeline  │  │         │
│  selection.ts       — vocabulary selection     │  │         │
├────────────────────────────────────────────────┤  │         │
│         ACTIVITY MODULES (src/lib/activities)  │  │         │
│  registry.ts: ActivityModule contract          │  │         │
│   ├ FLASHCARDS (self-rated)                    │  │         │
│   ├ MEMORY     (server-graded pairs)           │  │         │
│   ├ QUIZ       (server-graded, distractors)    │  │         │
│   └ FILL_BLANK (server-graded, normalized)     │  │         │
└────────────────────────────────────────────────┘  │         │
┌───────────────────────────────────────────────────▼─────────▼───────────────┐
│  PRISMA ORM → SQLite (dev, db/custom.db)  /  PostgreSQL (production)         │
│  master vocabulary | student learning | sessions/events | teacher accounts   │
└─────────────────────────────────────────────────────────────────────────────┘
```

The separation rule: **activities never touch FSRS, learning states or the DB
directly.** They build items and grade answers; `result-processor.ts` is the only
writer of `StudentSenseState` / `ReviewLog`.

## 2. Module map (file paths)

| Concern | Path |
| --- | --- |
| Prisma schema (single source of truth) | `prisma/schema.prisma` |
| DB client | `src/lib/db.ts` |
| FSRS-4.5 scheduler | `src/lib/core/fsrs.ts` |
| Learning-state machine | `src/lib/core/learning-state.ts` |
| Event schema v1 + zod | `src/lib/core/events.ts` |
| Shared review pipeline (FSRS writer) | `src/lib/core/result-processor.ts` |
| Session lifecycle / answer pipeline | `src/lib/core/session-service.ts` |
| Vocabulary selection service | `src/lib/core/selection.ts` |
| Activity registry + 4 modules | `src/lib/activities/registry.ts` |
| Auth (teacher / student / tokens / password) | `src/lib/auth/*` |
| API guards, error envelope, rate limiting | `src/lib/api-utils.ts`, `src/lib/security/rate-limit.ts` |
| Security headers middleware | `src/middleware.ts` |
| API route handlers | `src/app/api/**/route.ts` |
| Typed API client for the UI | `src/lib/api-client.ts`, `src/lib/client-types.ts` |
| Hash router / app shell / auth contexts | `src/lib/hash-router.ts`, `src/components/app-shell.tsx`, `src/contexts/*` |
| Teacher views (11) | `src/views/teacher/*` |
| Student views + activity players | `src/views/student/*`, `src/views/activities/*` |
| Client mirror publisher | `src/lib/client-mirror.ts` |
| Realtime sidecar | `mini-services/realtime-service/index.ts` |
| Vocabulary pipeline (Python) | `pipeline/run_all.py`, `pipeline/sources.py`, `pipeline/process.py`, `pipeline/taxonomy.py`, `pipeline/curated.py` |
| Loader & seeds | `scripts/load-vocabulary.ts`, `scripts/seed.ts`, `scripts/seed-demo.ts` |
| Ops (backup/restore/verify) | `scripts/backup.sh`, `scripts/restore.sh`, `scripts/verify-restore.sh` |
| Deployment | `Dockerfile`, `docker-compose.yml`, `deploy/Caddyfile`, `deploy/entrypoint.sh` |

## 3. Data flow: activity → events → FSRS → state → dashboards

```
student answers a card/question
        │
        ▼
POST /api/student/sessions/:id/answer          (server-side grading)
   registry.grade(answerKey, payload) ──► GradeOutcome {correct, rating|null, feedback}
        │  ANSWER_SUBMITTED/CORRECT/INCORRECT + MATCH_* events (server-assigned sequence)
        │
        ├─► events.append (idempotent by client eventId, per-session sequence)
        │
        └─► result-processor.processReview (single transaction)
                rating ──► fsrs.review(state) ──► new stability/difficulty/nextReviewAt
                       └─► learning-state.computeAutomatedStatus
                       └─► StudentSenseState upsert + ReviewLog append
        │
        ▼
dashboards (teacher + student) read aggregates from StudentSenseState/ReviewLog;
live monitor additionally receives mirror publishes via the realtime sidecar.
```

Lifecycle (non-answer) events — `CARD_SHOWN`, `ACTIVITY_STARTED`, pauses, etc. —
flow through `POST /api/student/sessions/:id/events` in batches (max 100) and can
trigger the `ASSIGNED → ENCOUNTERED` transition via `touchEncountered`.
`ANSWER_CORRECT` / `ANSWER_INCORRECT` are **rejected** on that endpoint (422
`FORBIDDEN_EVENT`) because only the answer pipeline may apply FSRS updates.

## 4. Technology ADR: Next.js route handlers instead of FastAPI

**Decision.** The backend is implemented as Next.js App Router route handlers
(`src/app/api/**/route.ts`) rather than a separate FastAPI service.

**Context.** The sandbox that produced this delivery runs a Next.js 16 runtime;
a second Python web process cannot be exposed or supervised there. The original
spec anticipated a FastAPI backend.

**Consequences.**

- All HTTP handling uses one process and one deployment artifact; auth, rate
  limiting, validation and error formatting are shared modules (`api-utils.ts`).
- **The domain logic is deliberately isolated** in `src/lib/core` +
  `src/lib/activities` as framework-free TypeScript (pure functions + a thin
  Prisma boundary). Porting to FastAPI later is mechanical: re-express the
  `core/*` modules in Python (or call a Node sidecar), map the route handlers
  1:1 to paths, keep the same JSON contracts (see `docs/API.md`).
- The Python pipeline (`pipeline/`) remains Python **as specified** — it is a
  batch producer of data, not a runtime service, so the sandbox constraint does
  not affect it.

## 5. SQLite (dev) vs PostgreSQL (prod)

- `prisma/schema.prisma` declares `provider = "sqlite"` with `env("DATABASE_URL")`
  because that is what the dev sandbox runs. The schema avoids SQLite-only types:
  enums are stored as `String` columns, JSON payloads as `String` columns, all
  relations are plain strings — i.e. **portable** to PostgreSQL.
- Migrations live as SQL in `prisma/migrations/0001_init/migration.sql`.
  ⚠ Practical note for production: Prisma migration SQL is provider-specific.
  Before `prisma migrate deploy` against Postgres, the datasource provider must
  be switched to `"postgresql"` and the initial migration (re)generated for
  Postgres — a one-time release step documented in `docs/MIGRATIONS.md`.
- Production deployment ships PostgreSQL via `docker-compose.yml`
  (`postgres:16-alpine`, named volume, healthcheck) and the app runs
  `prisma migrate deploy` at start (`deploy/entrypoint.sh`).

## 6. Documented deviations from the original spec

1. **Single-page app with hash routing.** The sandbox preview exposes exactly
   one route (`/`). The entire UI (teacher, student, monitor, activity players)
   is therefore mounted at `/` and routed client-side by `src/lib/hash-router.ts`
   (`#/teacher/…`, `#/s/<token>`, …). Student tokens live in the URL **fragment**
   — fragments are never sent to servers, logged, or put in Referer headers.
2. **Realtime as a sidecar mini-service.** Requirements 31–35 are implemented by
   `mini-services/realtime-service` (socket.io, port 3003) instead of in-process,
   reached through the gateway as `/?XTransformPort=3003`. It carries structured
   JSON activity state only — **no webcam/mic/screen media capture anywhere**
   (enforced by `Permissions-Policy` in `src/middleware.ts`).
3. **Route handlers instead of FastAPI** (ADR above).
4. **Audio/pronunciation is out of scope** per the spec (§50); no TTS/ASR exists.
5. **In-memory rate limiting** (single-node assumption); swap the `Map` in
   `src/lib/security/rate-limit.ts` for Redis when scaling out.
