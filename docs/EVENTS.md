# Learning Events (schema v1)

Implementation: `src/lib/core/events.ts` (schema + zod), `LearningEvent` model in
`prisma/schema.prisma`, ingestion endpoints
`src/app/api/student/sessions/[id]/events/route.ts` and the answer pipeline in
`src/lib/core/session-service.ts`.

## 1. Purpose & ownership

The event log is **core platform ownership**: analytics, progress, debugging,
audit and the data-portability story all read it. Activities emit events; they
never read or reinterpret each other's events. FSRS updates are **NOT** applied
from raw events — answer outcomes go through the answer endpoint
(result-processor), which is idempotent per (session, sense, item).

## 2. Event schema v1

Every stored event (`LearningEvent` row):

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string (PK) | **client-generated eventId (UUID-ish, 8–64 chars)** — the idempotency key |
| `sessionId` | string? | owning activity session |
| `studentId` | string | always the authenticated student (server-enforced, not client-asserted) |
| `senseId` | string? | sense this event concerns (nullable for pure lifecycle events) |
| `activityType` | string | `FLASHCARDS \| MEMORY \| QUIZ \| FILL_BLANK` |
| `type` | string | event type, see §3 |
| `direction` | string? | `EN_PL` \| `PL_EN` |
| `response` | string? | student text response (≤500 chars) |
| `correct` | bool? | outcome when applicable |
| `responseTimeMs` | int? | 0..3,600,000 |
| `sequence` | int | **server-assigned**, per-session monotonic counter |
| `eventVersion` | int | schema version, currently `1` |
| `payload` | string (JSON) | activity-specific extension |
| `createdAt` | datetime | **server timestamp** (client clocks are not trusted) |

Client submission shape (`EventSubmission`, validated by `eventSubmissionSchema`):

```ts
{ eventId: string; type: EventType; senseId?, direction?, response?,
  correct?, responseTimeMs?, payload? }        // batched as { events: [...] } (1–100)
```

## 3. Event types

| Type | Emitted by | Meaning |
| --- | --- | --- |
| `ACTIVITY_STARTED` | server (session create) | session opened |
| `CARD_SHOWN` | flashcards player | a card was revealed to the student (drives ENCOUNTERED) |
| `ANSWER_SUBMITTED` | answer pipeline | an answer reached the grader |
| `ANSWER_CORRECT` | **server only** (answer pipeline) | grading outcome was correct |
| `ANSWER_INCORRECT` | **server only** (answer pipeline) | grading outcome was incorrect |
| `MATCH_FOUND` | memory player/pipeline | a pair matched |
| `MATCH_FAILED` | memory player/pipeline | a pair attempt failed |
| `QUESTION_COMPLETED` | quiz/fill-blank | a question was finished (drives ENCOUNTERED) |
| `ACTIVITY_PAUSED` | **server** (pause endpoint) | student paused |
| `ACTIVITY_RESUMED` | **server** (pause endpoint) | student resumed |
| `ACTIVITY_FINISHED` | server (complete) | session completed |

## 4. Idempotency

- The client generates `eventId`s (UUID v4 in `src/views/activities/
  activity-player.tsx`); the same id can be re-submitted safely on retry.
- `LearningEvent.id` is the **primary key**: a duplicate insert is a no-op.
  The events endpoint returns `{ stored, duplicates }` so clients can tell them
  apart.
- This makes retries after flaky networks harmless — a batch partially applied
  on the server will not double-apply the remaining events.

## 5. Sequencing

- The server assigns a per-session monotonic `sequence` inside the same
  transaction that stores the batch (`appendEvents` in `session-service.ts`),
  indexed by `@@index([sessionId, sequence])`.
- Client ordering is irrelevant; replay of a session from the event log sorts by
  `(sessionId, sequence)` and yields exactly what happened, with server
  timestamps.

## 6. The answer-events restriction (why `ANSWER_*` are special)

`POST /api/student/sessions/:id/events` **rejects** `ANSWER_CORRECT` /
`ANSWER_INCORRECT` with `422 FORBIDDEN_EVENT`:

> Answer outcomes must go through the answer endpoint.

Reason: the answer endpoint (`/answer`) does grading + event append + **FSRS
update** in one transaction. If a client could post `ANSWER_*` events directly,
a malicious or buggy client could double-apply FSRS reviews (or fabricate
outcomes) that never passed grading. Encapsulating outcomes server-side keeps
`StudentSenseState` / `ReviewLog` trustworthy. Lifecycle events that the answer
pipeline also emits (`MATCH_FOUND/FAILED`, `QUESTION_COMPLETED`) are informational
and duplicate-tolerant thanks to eventId idempotency.

## 7. Usage examples

Batch lifecycle events from a player (client):

```ts
await studentApi.sendEvents(sessionId, {
  events: [
    { eventId: crypto.randomUUID(), type: "ACTIVITY_STARTED" },
    { eventId: crypto.randomUUID(), type: "CARD_SHOWN", senseId,
      direction: "EN_PL", payload: { itemId: "fc_3" } },
  ],
});
// → 200 { stored: 2, duplicates: 0 }
// retry of the same body → 200 { stored: 0, duplicates: 2 }
```

Answer (NOT an event call — server creates the `ANSWER_*` events):

```ts
await studentApi.answer(sessionId, {
  senseId, itemId: "q_1",
  payload: { itemId: "q_1", optionId: "o_1_2" },
  direction: "EN_PL", responseTimeMs: 4211,
});
// → { correct: true, rating: 3, feedback: { correctAnswer: "o_1_0", … } }
```

Teacher-side reads:

```
GET /api/teacher/events?sessionId=…       # replay, ordered by sequence
GET /api/teacher/events?studentId=…&type=ANSWER_INCORRECT
```

## 8. Versioning

`eventVersion` is stored on every row (`1` today). Future breaking changes
add a new version and keep old readers working; the zod schema in
`events.ts` guards what enters the log. Consumers must ignore unknown
`payload` keys (additive evolution).
