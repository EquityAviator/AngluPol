# Activity Architecture

Every activity is a plug-in module behind one contract (`src/lib/activities/
registry.ts`). The core never hard-codes activity behavior: sessions, events,
FSRS updates, grading and mirror projections are all driven through the
`ActivityModule` interface.

## 1. The `ActivityModule` contract

```ts
interface ActivityModule {
  type: ActivityTypeValue;        // FLASHCARDS | MEMORY | QUIZ | FILL_BLANK
  displayName: string;            // shown in teacher UI
  description: string;
  usesDirection: boolean;         // EN→PL / PL→EN relevant?
  minSenses: number;              // below this the session cannot start
  build(senses: SenseInput[], config: ActivityConfig): BuiltActivity;
  grade?(ctx: {                   // optional: absent for self-graded activities
    answerKey: unknown;           //   (FLASHCARDS — the student submits a rating)
    senseId: string;
    payload: Record<string, unknown>;
    config: ActivityConfig;
    sense: SenseInput | null;
  }): GradeOutcome;
}

interface ActivityConfig {
  direction: "EN_PL" | "PL_EN" | "MIXED";
  itemCount: number;   // 3..50  (flashcards/quiz/fill-blank questions)
  pairCount: number;   // 3..12  (memory pairs → pairCount*2 cards)
  optionsCount: number;// 3..6   (quiz options)
  showHint: boolean;
}

interface BuiltActivity {
  items: unknown;        // SANITIZED items → student client (and session.items)
  answerKey: unknown;    // SERVER-ONLY → session.answerKey
  usedSenseIds: string[];
  warnings: string[];    // e.g. "requested 12 pairs, only 8 eligible senses"
}

interface GradeOutcome {
  correct: boolean;
  rating: Rating | null; // null = practice attempt → NO FSRS review scheduled
  feedback: { correctAnswer: string | null; chosenText: string | null; senseId: string };
  mirrorPatch: Record<string, unknown> | null;
}
```

Helpers the modules share: `seededRng(seed)` (deterministic shuffle; flashcards/
memory/quiz each seed an RNG per session via `randomBytes` so a session's board
is fixed at build time), `primaryTranslation(s)`, `normalizeAnswer` (Polish-aware
lowercasing, punctuation stripping, whitespace collapse), `blankSentence`
(lemma → `____`). The pipeline pre-computes `ExampleSentence.blanked`, so
Fill-blank builds never mutate master data.

## 2. The four modules and their rating mappings

Rating values are FSRS ratings (`1=Again 2=Hard 3=Good 4=Easy`). All outcomes go
through `result-processor.processReview` — there is no per-activity SRS logic.

| Activity | Item generation (server) | Grading (server) | Rating mapping | `minSenses` |
| --- | --- | --- | --- | --- |
| **FLASHCARDS** | shuffled cards, per-card direction (MIXED = per-item coin flip); front/back + pos hint + definition | **none** — self-assessment; `grade()` intentionally absent, `answerKey = {selfGraded:true, senseOrder}` | student's own button: Again→1, Hard→2, Good→3, Easy→4 (`correct = rating ≥ 2`) | 1 |
| **MEMORY** | board of `pairCount` EN/PL card pairs (one sense per English lemma to keep the board unambiguous), shuffled; answerKey = `pairs` (senseId→cardA\|cardB) + failedPairs/completed | server checks the two flipped `cardId`s against the pair map | match → **Good (3)** · pair failed out after 2 failed attempts → **Again (1)** · **first failed attempt → rating `null`** (practice, no FSRS review, pair stays on the board) | 3 |
| **QUIZ** | N questions; distractors drawn from other senses, scored `+2 same CEFR, +1 same POS` + jitter, options shuffled; answerKey = `correctOptionId` per question | server compares chosen `optionId` with the key | correct → **Good (3)** · incorrect → **Again (1)** | 4 |
| **FILL_BLANK** | senses with a usable example containing the lemma (pre-computed `blanked` preferred, regex fallback); sentence with `____` + optional definition hint | server normalizes the response and compares to accepted answers (the lemma) | correct → **Good (3)** · incorrect → **Again (1)** | 1 |

Response times are recorded (`responseTimeMs`, `elapsedMs`) for analytics but
**do not alter ratings**.

## 3. Answer-key secrecy

- `build()` returns two separate payloads: `items` (student-visible) and
  `answerKey` (never leaves the server). The session row
  (`ActivitySession.answerKey`) stores the key; the session API, preview API and
  the live teacher mirror only ever serialize `items` / sanitized progress.
- Quiz feedback (`correctOptionId`) is revealed **after** grading as part of the
  answer response — not before.
- This is why "preview" in the teacher UI and the student player see the same
  items but no answers: one build, two projections.

## 4. Session lifecycle (core-owned, activity-agnostic)

```
POST /api/student/sessions          → selection.ts picks senses → module.build()
                                    → session row (items + answerKey) → ACTIVE
player loop: answer() → module.grade() → events → processReview (FSRS)
             publish() → mirror (socket + REST persistence, monotonic version)
POST …/pause  → ACTIVITY_PAUSED/RESUMED events (server-appended)
POST …/complete → score, session → COMPLETED, assignment → COMPLETED+score
DELETE …/session → ABANDONED
```

Resume replays from the persisted `items`, `currentIndex` and counters — no
client-side state is trusted.

## 5. Adding a 5th activity — step by step

Example: a **LISTENING** dictation module (hypothetical — audio itself is out of
scope today, see `docs/ARCHITECTURE.md` deviations). **No core changes required.**

1. **Extend the type union** in `src/lib/core/events.ts`:
   `ActivityType.LISTENING = "LISTENING"` (that is the only one-line core-file
   touch — the union is data, not logic).
2. **Add the module** to `src/lib/activities/registry.ts`:
   ```ts
   const listeningModule: ActivityModule = {
     type: ActivityType.LISTENING,
     displayName: "Dictation",
     description: "…",
     usesDirection: false,
     minSenses: 4,
     build(senses, config) { /* items + answerKey via seededRng */ },
     grade({ answerKey, payload, sense }) { /* → GradeOutcome with FSRS rating */ },
   };
   // register it: MODULES.LISTENING = listeningModule;
   ```
   Requirements to honor: server-side build & grading, `answerKey` secrecy,
   explicit rating mapping (document it in §2 of this file), `rating: null` for
   practice-only attempts if applicable.
3. **Add the player UI** in `src/views/activities/` (e.g. `listening-player.tsx`)
   consuming the sanitized items, emitting lifecycle events (`CARD_SHOWN`
   equivalents) and answers only through `answer()`; register it in the
   `activity-player.tsx` type-guard map.
4. **Mirror projection** (optional): emit a `state` object from the player;
   teacher `monitor-view` renders unknown projections defensively — add a small
   branch for polish.
5. **No changes** to: FSRS, learning-state machine, result-processor, events
   pipeline, selection service, auth, dashboards, import/export, backups. That
   is the point of the contract: vocabulary + pedagogy are activity-agnostic.
6. **Tests to add** (see `docs/TESTING.md`): unit tests for `build()`/`grade()`
   edge cases + one e2e assignment→play→dashboard flow.

## 6. Determinism & fairness notes

- Shuffles are deterministic per session (seeded RNG): re-fetching a session
  yields the same board; resume is stable across devices.
- Memory boards use one sense per English lemma, so two cards can never be
  "both correct" for the same English word with different Polish senses.
- Fill-blank accepts the exact lemma (normalized); multiple accepted spellings
  can be listed in the answerKey (`accepted: string[]`).
