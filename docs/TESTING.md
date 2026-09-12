# Testing & Verification Strategy

Honest status at delivery, plus the concrete automated test plan for CI. The
spec's intent ("tested platform") is met by live end-to-end verification of
every core flow in the running app; the known limitation — **no committed
automated test suites** — is documented here as a specification ready to
implement, not as a claim of coverage.

## 1. What was verified live (browser E2E, this delivery)

These flows were exercised against the running dev stack (Next.js :3000,
realtime :3003, seeded data):

| # | Flow | What was observed |
| --- | --- | --- |
| 1 | Teacher login → dashboard | session cookie set; KPIs/state chips render |
| 2 | Students: create, private URL show-once + copy | URL printed once; token hint in roster |
| 3 | Token lifecycle | regenerate/revoke invalidates the old `/#/s/<token>` link |
| 4 | Vocabulary search + sense detail + category tree | 15.6k senses searchable, CEFR chips filter |
| 5 | Sets CRUD + add/remove items | set detail reflects membership |
| 6 | Activity create wizard (4 types) + preview | sanitized preview, no answer key in payload |
| 7 | Assignments w/ link types (PERMANENT/EXPIRING/SINGLE_USE) | links minted; single-use consumed on start; expiry enforced |
| 8 | Student entry via `/#/s/<token>` | friendly invalid-link card vs dashboard |
| 9 | Student dashboard | due card, assignments with <24h urgency, progress |
| 10 | **Flashcards** play | 3D flip, Again/Hard/Good/Easy → FSRS ratings, CARD_SHOWN events batched |
| 11 | **Memory** play | server-validated pairs; first miss = practice (pair stays), 2nd miss = fail-out (Again), match = Good |
| 12 | **Quiz** play | distractors plausible; correct/incorrect → Good/Again; feedback reveals the correct option |
| 13 | **Fill-blank** play | pre-blanked example sentences; normalized input accepted (case/punctuation) |
| 14 | Learning-state transitions | ASSIGNED→ENCOUNTERED→LEARNING→REVIEWING observed; "N words moved forward" summary; due dates advance |
| 15 | Cross-activity learning | mixed-activity reviews land on the same `StudentSenseState`/`ReviewLog` rows |
| 16 | Pause/resume + exit + resume | state restores from server (items, counters); no duplicate events (eventId idempotency) |
| 17 | Session completion | score ring, confetti ≥80%, assignment → COMPLETED with score |
| 18 | **Live monitor** | realtime mirror ("Live · realtime"), teacher sees flashcard/memory/quiz/fillblank projections; graceful fallback "Live · polling (3s)" |
| 19 | Export CSV/XLSX/JSON + import VALIDATE/COMMIT | round-trips; row-level validation errors surfaced |
| 20 | Security spot-checks | wrong-student bearer token → 403; events endpoint rejects `ANSWER_*` → 422; missing CSRF header on mutation → 403 |

## 2. Known limitation

Automated suites are **not committed** in this delivery. The plan below is the
contract for CI (bun test / vitest + Playwright). Locations follow the module
map in `docs/ARCHITECTURE.md` §2.

## 3. Unit suites

### 3.1 `fsrs.test.ts` — `src/lib/core/fsrs.ts`
| Case | Input | Expected |
| --- | --- | --- |
| new card init | rating 3 | state LEARNING, stability = w[2], difficulty = clamp(w4−w5·0) |
| learning steps | Again on step 0 | next review ≈ +1 min, step stays 0 |
| graduate | Good on step 1 | state REVIEW, interval ≥ 1 day |
| interval formula | S=10d, R*=0.9 | `nextIntervalDays` = round((10/FACTOR)·(0.9^(−2)−1)) |
| retrievability bounds | t=0 and t≫S | R=1 → R→0 monotonically |
| lapse | Again in REVIEW | lapses+1, RELEARNING, stability drops |
| determinism | same inputs ×100 | identical outputs |
| retention clamp | FSRS_REQUEST_RETENTION=0.5 | clamped to 0.7 |

### 3.2 `learning-state.test.ts`
| Case | Expected |
| --- | --- |
| reviewCount=0 → ASSIGNED | |
| LEARNING/RELEARNING → LEARNING | |
| REVIEW + S=25d, streak=4, D=6 → MASTERED | |
| REVIEW + S=25d, streak=1 → REVIEWING | boundary: each MASTERED condition violated independently |
| teacher override precedence documented via result-processor test | override holds until next review, then clears |

### 3.3 `selection.test.ts` — `src/lib/core/selection.ts`
| Case | Expected |
| --- | --- |
| MANUAL senseIds | exactly those, deduped, active only |
| SET | set members, descendants expanded for category-based scopes |
| FILTERS (cefr[], pos, category with children) | matches schema queries |
| STUDENT_DUE | only `nextReviewAt <= now` rows |
| STUDENT_DIFFICULT | high difficulty / low streak ordering |
| STUDENT_ASSIGNED | senses of open assignments |
| empty result → NOTHING_TO_PRACTICE 409 path | |

### 3.4 `registry-graders.test.ts` — `src/lib/activities/registry.ts`
| Case | Expected |
| --- | --- |
| flashcards: no `grade()`; build respects itemCount, MIXED directions | |
| memory: correct pair → Good(3); first miss → rating **null** + attempts=1; second miss on same sense → Again(1); cross-sense flip-back | |
| memory: one sense per lemma on the board | |
| quiz: correct optionId → Good; wrong → Again; distractors never equal correct; ≥3 options | |
| fill-blank: `"  PańSTwo "` normalizes to accepted; punctuation stripped | |
| all: `usedSenseIds` ⊆ input; warnings when pool < requested | |
| answerKey never appears in `items` (structural scan) | |

## 4. Integration suites (route-level, against a disposable SQLite DB)

| Suite | Cases |
| --- | --- |
| `auth.test.ts` | login ok/wrong-password; logout revokes; cookie flags; change-password revokes other sessions; rate limit after 10 logins |
| `student-token.test.ts` | bearer accepts master token & minted session token; rejects revoked/expired/inactive; `lastAccessAt` throttle |
| `isolation.test.ts` | student A cannot GET/answer/mirror/complete student B's session (403); teacher sees all; object-level authz on every `:id` route |
| `events-idempotency.test.ts` | same eventId twice → stored then duplicates; batch ≤100 enforced; `ANSWER_*` → 422 FORBIDDEN_EVENT; sequence strictly monotonic per session |
| `answer-pipeline.test.ts` | answer → grading + events + FSRS + ReviewLog in one transaction; rating null (memory practice) writes **no** ReviewLog; masterCleared on override |
| `import-export.test.ts` | export deterministic (order, meta `elp-vocabulary@1`); import VALIDATE reports row errors; COMMIT upserts by senseKey; never exports student data |
| `activity-link.test.ts` | PERMANENT re-usable; EXPIRING rejects after expiry; SINGLE_USE consumed once; bootstrap mints secondary token without leaking master |

## 5. E2E suite (Playwright, two browser contexts)

Flow: **assign → play → event → FSRS → dashboard**

| Step | Teacher context | Student context | Assertion |
| --- | --- | --- | --- |
| 1 | login, create QUIZ from A1/A2 filter, assign to student, copy link | | link minted |
| 2 | | open `/#/s/<linkToken>`, start session | items visible, no answer key in DOM/network |
| 3 | | answer all questions | `mirror:update` flows (or REST fallback) |
| 4 | open live monitor | | projection matches student progress; version monotonic |
| 5 | | complete session | score shown; assignment COMPLETED |
| 6 | | back to dashboard | state transitions + due card updated |
| 7 | open student profile | | new `ReviewLog` rows, event feed, state pipeline advanced |

Also: single-use link consumed; revoked token shows the invalid-link card;
pause/resume across reload.

## 6. Ops tooling tests (manual-but-scripted)

- `scripts/backup.sh` → manifest entry + sha256 matches file (run in CI with a
  temp `BACKUP_ROOT`).
- `scripts/restore.sh` refusal without the guard flag; SQLite round-trip
  backup→restore→`PRAGMA integrity_check` ok.
- `scripts/verify-restore.sh` exit codes (documented in `docs/BACKUPS.md` §5).
