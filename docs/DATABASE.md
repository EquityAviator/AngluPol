# Database

Single source of truth: `prisma/schema.prisma`. SQLite in development
(`db/custom.db`), PostgreSQL in production. The learning unit is a **sense**
(not an English spelling): one `Word` has many `Sense` rows.

## 1. Ownership separation (four islands)

```
┌────────────────────┐  ┌──────────────────────────────┐
│ MASTER VOCABULARY  │  │ STUDENT LEARNING              │
│ Word, Sense,       │  │ Student, StudentSenseState,   │
│ SenseTranslation,  │  │ ReviewLog, LearningEvent*,    │
│ ExampleSentence,   │  │ (Student owns nothing in the  │
│ Category,          │  │  master island)               │
│ SenseCategory,     │  └──────────────────────────────┘
│ SemanticRelation   │  ┌──────────────────────────────┐
│ (pipeline-owned,   │  │ ACTIVITY / SESSION            │
│  teacher-read-only)│  │ VocabularySet(+Item), Activity│
└────────────────────┘  │ Assignment, ActivitySession,  │
┌────────────────────┐  │ ActivityToken, StudentSession │
│ TEACHER ACCOUNTS   │  │ Token, LearningEvent*         │
│ Teacher,           │  └──────────────────────────────┘
│ TeacherSession     │   * LearningEvent joins student+session+sense
└────────────────────┘
```

- **Master vocabulary** is written by `scripts/load-vocabulary.ts` / import API
  only. Teachers browse it; students never mutate it.
- **Student learning** rows always reference a `Student` and cascade on delete.
- **Activity/session** data is teacher-owned (`Activity.teacherId`) and
  student-linked (`Assignment`, `ActivitySession`).
- **Teacher accounts** hold scrypt password hashes and revocable sessions.

## 2. Models

### Teacher accounts
| Model | Purpose | Key indexes |
| --- | --- | --- |
| `Teacher` | Teacher account: email (unique), scrypt `passwordHash`, role (`TEACHER`\|`ADMIN`) | `email @unique` |
| `TeacherSession` | Opaque session token (sha256 stored), expiry/revocation, UA/IP audit | `tokenHash @unique`, `[teacherId]` |

### Master vocabulary
| Model | Purpose | Key indexes |
| --- | --- | --- |
| `Word` | Normalized English lemma + display form | `lemma @unique`, `[lemma]` |
| `Sense` | One meaning: pos, learner-safe definition, `senseKey` (stable id like `bank_n_01`), CEFR (+`cefrSource`, `cefrConfidence`), `freqRank`/`freqBand`, flags (archaic/technical/proper-noun), QC status, `active` | `[wordId]`, `[cefr]`, `[pos]`, `[qcStatus]`, `senseKey @unique` |
| `SenseTranslation` | Polish translations, `primary` flag, register, source provenance | `[senseId]`, `[polish]` |
| `ExampleSentence` | English example + pre-computed `blanked` form (target → `____`) for Fill-blank | `[senseId]` |
| `Category` | 3-level taxonomy tree (Domain/Subcategory/Category), EN+PL names | `slug @unique`, `[parentId]` |
| `SenseCategory` | M:N sense↔category with `isPrimary` | PK `(senseId, categoryId)`, `[categoryId]` |
| `SemanticRelation` | SYNONYM / ANTONYM / HYPERNYM / DERIVATIVE / COLLOCATE edges | `[fromSenseId]`, `[toSenseId]` |

### Students (accountless — the private-URL token is the credential)
| Model | Purpose | Key indexes |
| --- | --- | --- |
| `Student` | Name (teacher-visible label, never in URLs), level, active flag, `tokenHash` (sha256 of 32-byte CSPRNG token) + `tokenHint` (last 4 chars) | `tokenHash @unique` |
| `StudentSessionToken` | Secondary minted tokens (from activity links): separately revocable, optional expiry | `tokenHash @unique`, `[studentId]` |
| `ActivityToken` | Activity links: `PERMANENT`/`EXPIRING`/`SINGLE_USE` lifecycle, optional `assignmentId` binding | `tokenHash @unique`, `[studentId]`, `assignmentId @unique` |

### Sets, activities, sessions
| Model | Purpose | Key indexes |
| --- | --- | --- |
| `VocabularySet` / `VocabularySetItem` | Teacher-owned reusable word sets | `[teacherId]`; PK `(setId, senseId)` |
| `Activity` | A created activity: `type` (FLASHCARDS\|MEMORY\|QUIZ\|FILL_BLANK), JSON `config`, JSON `senseIds` snapshot | `[teacherId]`, `[type]` |
| `Assignment` | Activity→student with status (`ASSIGNED`/`IN_PROGRESS`/`COMPLETED`/`EXPIRED`/`CANCELLED`), dueAt, score | `[studentId]`, `[status]` |
| `ActivitySession` | One run: sanitized `items` JSON, **server-only** `answerKey` JSON, `progress` + `mirrorVersion` (live mirror persistence), counters, status (`ACTIVE`/`PAUSED`/`COMPLETED`/`ABANDONED`) | `[studentId]`, `[status]` |
| `StudentSenseState` | **The learning record**: one row per student×sense — `status`, FSRS fields (`fsrsState`, `difficulty`, `stability`, `retrievability`, `lastReviewAt`, `nextReviewAt`, `learningStep`, `lapses`, `reps`), aggregates (`reviewCount`, `correctCount`, `incorrectCount`, `streak`), `manualOverride` + `lastModifiedBy` + `overrideNote` | UNIQUE `(studentId, senseId)`, `[studentId, status]`, `[nextReviewAt]`, `[senseId]` |
| `ReviewLog` | Immutable audit of every FSRS review: rating, correct, `stateBefore`/`stateAfter` JSON snapshots, elapsedMs, activityType | `[studentId, senseId]`, `[sessionId]` |
| `LearningEvent` | Append-only analytics event log: `id` = client eventId (PK → idempotency), per-session monotonic `sequence`, `eventVersion` (schema v1), typed payload | `[sessionId, sequence]`, `[studentId, createdAt]`, `[type]` |

All foreign keys are indexed and use `onDelete: Cascade` where the child has no
life of its own (translations, examples, states, logs, sessions, tokens).

## 3. ERD (ASCII, abridged)

```
Teacher 1──* TeacherSession
Teacher 1──* VocabularySet 1──* VocabularySetItem *──1 Sense
Teacher 1──* Activity 1──* Assignment *──1 Student
Student 1──* ActivityToken        (PERMANENT|EXPIRING|SINGLE_USE)
Student 1──* StudentSessionToken  (minted by activity-link bootstrap)
Student 1──* ActivitySession *──1 Activity (nullable for self-practice)
                     │ 1
                     └──* LearningEvent *──1 Sense (nullable)

Student 1──* StudentSenseState *──1 Sense        UNIQUE(studentId, senseId)
StudentSenseState 1──* ReviewLog                 (stateBefore/stateAfter snapshots)

Word 1──* Sense 1──* SenseTranslation
               1──* ExampleSentence
               1──* SenseCategory *──1 Category (tree: parentId self-relation)
               1──* SemanticRelation (from/to Sense)
               1──* StudentSenseState, LearningEvent
```

## 4. SQLite → PostgreSQL migration path

1. **Swap `DATABASE_URL`** to a `postgresql://…` URL (docker-compose assembles it
   from `POSTGRES_*` — see `.env.example`).
2. **Switch the datasource provider** in `prisma/schema.prisma` from `"sqlite"`
   to `"postgresql"` and regenerate migrations for Postgres (one-time release
   step — Prisma migration SQL and `migration_lock.toml` are provider-specific;
   see `docs/MIGRATIONS.md` §3 for the exact commands). The model definitions
   need **no changes**: enums are `String`, JSON is `String`, ids are text.
3. Run `bunx prisma migrate deploy` — production path used by
   `deploy/entrypoint.sh` at container start.
4. Re-seed the master vocabulary against the new database:
   `bun scripts/load-vocabulary.ts` (idempotent upserts by `senseKey`),
   then create the teacher account: `bun scripts/seed.ts`.

The committed migration SQL for the initial schema lives at
`prisma/migrations/0001_init/migration.sql` (SQLite dialect, matching the dev
datasource). Table names are unquoted identifiers like `StudentSenseState`; when
querying Postgres by hand, quote them: `SELECT COUNT(*) FROM "StudentSenseState"`.

## 5. Operational notes

- **Prisma client** is generated into `node_modules/.prisma` — run
  `bun run db:generate` after schema changes.
- **Migrations vs `db push`:** development may use `bun run db:push`
  (`prisma db push --accept-data-loss`) for fast iteration; anything that reaches
  production must be a real migration (`bun run db:migrate`) — see
  `docs/MIGRATIONS.md`.
- **Backups:** `scripts/backup.sh` handles both engines (pg_dump / sqlite
  snapshot) — full procedure in `docs/BACKUPS.md`.
- **Volume expectations:** ~15.6k senses + taxonomy ≈ 6–8 MB SQLite; the
  student islands grow with usage (`ReviewLog` ~1 row per review,
  `LearningEvent` ~10–30 rows per session).
