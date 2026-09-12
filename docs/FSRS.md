# FSRS — Spaced Repetition Engine

Implementation: `src/lib/core/fsrs.ts` (scheduler, pure & deterministic) +
`src/lib/core/learning-state.ts` (pedagogical status) +
`src/lib/core/result-processor.ts` (the only writer of learning state).
Activities never implement their own SRS logic.

## 1. FSRS-4.5 in one paragraph

FSRS ("Free Spaced Repetition Scheduler") models memory with two per-item
variables — **difficulty** D and **stability** S — and a power-law **forgetting
curve**. After each review it updates D and S from the rating and the elapsed
time, then schedules the next review where predicted recall drops to the
requested retention. This platform implements **FSRS-4.5** with the standard
17 default weights:

```
w = [0.4872, 1.4003, 3.7145, 13.8206, 5.1618, 1.2298, 0.8975, 0.031,
     1.6474, 0.1367, 1.0461, 2.1072, 0.0793, 0.3246, 1.587, 0.2272, 2.8755]
```

**Forgetting curve:** `R(t,S) = (1 + FACTOR · t/S) ^ DECAY` with
`DECAY = -0.5`, `FACTOR = 19/81` → `R(0)=1`, `R(S)≈0.9`.

**Requested retention:** `R* = FSRS_REQUEST_RETENTION` (default **0.9**,
clamped 0.7–0.98 — see `docs/ENVIRONMENT.md`).

**Next interval:** `nextIntervalDays(S) = (S / FACTOR) · (R*^(1/DECAY) − 1)`
days, minimum 1 day for graduated cards, rounded to whole days.

All arithmetic is UTC, deterministic (no `Math.random`), and intervals are
computed in days internally but persisted as absolute `Date`s
(`nextReviewAt`), so scheduling survives restarts and timezone changes.

## 2. Ratings

`Rating = 1|2|3|4` — `1=Again 2=Hard 3=Good 4=Easy` (constant `RATING`).
Activities map outcomes onto ratings via the documented policy (see
`docs/ACTIVITY-ARCHITECTURE.md` §2):

- FLASHCARDS: student self-assessment 1–4 (correct = rating ≥ 2)
- MEMORY: match → 3; pair failed-out after 2 misses → 1; first miss → *no review*
- QUIZ / FILL_BLANK: correct → 3, incorrect → 1

## 3. Card state machine (FSRS-level)

`fsrsState ∈ NEW → LEARNING → REVIEW → RELEARNING`

- **Learning steps** (short-term, minutes): `LEARNING_STEPS_MIN = [1, 10]` —
  step 0 → +1 min, step 1 → +10 min, then graduate to REVIEW. Relearning uses
  `[10]` minutes after a lapse.
- **NEW → LEARNING:** first rating initializes
  `difficulty = clamp(w4 − w5·(G−3), 1, 10)` and
  `stability = max(0.1, w[G−1])`.
- **REVIEW (successful recall):** stability grows by the FSRS-4.5 formula
  `1 + e^(w8)·(11−D)·S^(−w9)·(e^((1−R)·w10)−1)·HARD_PENALTY·EASY_BONUS`
  (hard penalty `w15` when rating = 2, easy bonus `w16` when rating = 4);
  difficulty updates with mean reversion toward `initDifficulty(4)`
  (weight `w7`).
- **Lapse (Again while in REVIEW):** stability drops to the forget-stability
  formula (weights w11–w14), `lapses++`, card → RELEARNING.

## 4. State fields on `StudentSenseState`

One row per **student × sense** (UNIQUE). The FSRS columns are the serialized
`FSRSState`:

| Column | Meaning |
| --- | --- |
| `fsrsState` | `NEW \| LEARNING \| REVIEW \| RELEARNING` |
| `difficulty` | FSRS difficulty D ∈ [1,10] (null = never reviewed) |
| `stability` | FSRS stability S in days (memory "half-life"-ish) |
| `retrievability` | cached R at last computation (0 for NEW) |
| `lastReviewAt` / `nextReviewAt` | absolute times; `nextReviewAt` is what "due" means |
| `learningStep` | index into the learning-step schedule |
| `lapses` / `reps` | lifetime counters |
| `reviewCount`, `correctCount`, `incorrectCount`, `streak` | aggregates (streak = consecutive correct) |
| `firstLearnedAt`, `assignedAt` | provenance timestamps |
| `status` | pedagogical status — see §5 |
| `manualOverride`, `lastModifiedBy`, `overrideNote` | teacher override bookkeeping — see §6 |

"Due now" = `nextReviewAt <= now` (index `@@index([nextReviewAt])` powers the
student dashboard and due-selection queries).

## 5. Pedagogical status & the MASTERED rule

`status ∈ ASSIGNED → ENCOUNTERED → LEARNING → REVIEWING → MASTERED`
(+ `RETIRED` = teacher removed the sense from the student's active vocabulary).

`computeAutomatedStatus` (deterministic, evaluated after every review):

| Condition | Status |
| --- | --- |
| never reviewed (`reviewCount = 0` or fsrsState NEW) | `ASSIGNED` (encounter events promote to `ENCOUNTERED`) |
| fsrsState is LEARNING or RELEARNING | `LEARNING` |
| fsrsState is REVIEW and **stability ≥ 21 days** and **streak ≥ 3** and **difficulty ≤ 8** | `MASTERED` |
| fsrsState is REVIEW otherwise | `REVIEWING` |

The MASTERED rule is intentionally transparent: stable for 3+ weeks, three
correct in a row, not hopelessly hard. Mastered senses stay in the schedule
(FSRS keeps reviewing them on long intervals).

## 6. Teacher-override precedence

A teacher can force a status from the student profile (states PATCH endpoint).
This sets `manualOverride = true`, `lastModifiedBy = "TEACHER"`, optional
`overrideNote`. Precedence rule:

> **A manual override holds until the NEXT automated review outcome for that
> sense.** The next review clears `manualOverride` and automation resumes
> (`masterCleared` in the `ReviewResult` from `processReview`).

Rationale: the schedule (FSRS fields) keeps moving even while the label is
pinned; on the next review the teacher's intent has had its effect and the
system self-heals to the computed status. Overrides never mutate master
vocabulary data.

## 7. Cross-activity sharing (requirement 18)

All four activities write to the **same** `StudentSenseState` row through the
single `processReview` pipeline:

- A Memory match improves the same stability that makes the sense due later
  in Flashcards.
- A Quiz failure can push a MASTERED sense back to LEARNING/REVIEWING — visible
  in every activity and dashboard.
- `ReviewLog` records `activityType` + before/after snapshots per review, so
  per-activity effectiveness is auditable without per-activity schedulers.

## 8. Due selection

The shared selection service (`src/lib/core/selection.ts`) exposes
`STUDENT_DUE` (nextReviewAt ≤ now), `STUDENT_DIFFICULT` (high D / low streak)
and `STUDENT_ASSIGNED` sources used by dashboards and self-practice session
creation — teachers can also assign explicit sets/filters
(`MANUAL`/`SET`/`FILTERS`).
