// ============================================================================
// Result Processing Service — CORE PLATFORM OWNERSHIP (requirements 17, 18)
// ----------------------------------------------------------------------------
// ALL activities route learning outcomes through this single service. There is
// no per-activity SRS logic anywhere in the codebase. A Memory match, a
// Flashcard self-grade, a Quiz answer and a Fill-in-the-Blank answer all land
// on the SAME StudentSenseState row and the SAME FSRS schedule — this is what
// makes cross-activity learning work (requirement 18).
//
// Rating mapping (documented policy — see docs/FSRS.md):
//   FLASHCARDS : student self-assessment rating 1..4 (Again/Hard/Good/Easy);
//                correct = rating >= 2
//   MEMORY     : pair matched without double failure → 3 (Good);
//                pair failed (revealed after 2 failed attempts) → 1 (Again)
//   QUIZ       : correct → 3 (Good), incorrect → 1 (Again)
//   FILL_BLANK : correct → 3 (Good), incorrect → 1 (Again)
//   (response times are recorded for analytics but do not alter ratings)
// ============================================================================

import type { Prisma, PrismaClient } from "@prisma/client";
import {
  emptyState,
  review,
  stateFromJson,
  stateToJson,
  retrievability,
  type FSRSState,
  type Rating,
} from "./fsrs";
import { computeAutomatedStatus, LearningStatus } from "./learning-state";

type Tx = Prisma.TransactionClient | PrismaClient;

export interface ReviewInput {
  studentId: string;
  senseId: string;
  rating: Rating;
  correct: boolean;
  activityType: string;
  sessionId?: string | null;
  elapsedMs?: number | null;
  now?: Date;
}

export interface ReviewResult {
  statusBefore: string;
  statusAfter: string;
  dueAt: Date;
  stabilityBefore: number | null;
  stabilityAfter: number | null;
  intervalDays: number | null;
  state: FSRSState;
  masterCleared: boolean; // true when a manual override was consumed
}

/**
 * Apply one review outcome for one student×sense inside a transaction.
 * Creates the state row on first touch (ENCOUNTERED→LEARNING flow handled via
 * status computation), appends an immutable ReviewLog, updates aggregates and
 * recalculates the pedagogical status.
 */
export async function processReview(
  tx: Tx,
  input: ReviewInput,
): Promise<ReviewResult> {
  const now = input.now ?? new Date();

  const existing = await tx.studentSenseState.findUnique({
    where: { studentId_senseId: { studentId: input.studentId, senseId: input.senseId } },
  });

  const before: FSRSState = existing
    ? stateFromJson(
        JSON.stringify({
          state: existing.fsrsState,
          difficulty: existing.difficulty,
          stability: existing.stability,
          lastReviewAt: existing.lastReviewAt?.toISOString() ?? null,
          nextReviewAt: existing.nextReviewAt?.toISOString() ?? null,
          learningStep: existing.learningStep,
          lapses: existing.lapses,
          reps: existing.reps,
        }),
      )
    : emptyState(now);

  const outcome = review(before, input.rating, now);
  const s = outcome.state;

  const correctCount = (existing?.correctCount ?? 0) + (input.correct ? 1 : 0);
  const incorrectCount = (existing?.incorrectCount ?? 0) + (input.correct ? 0 : 1);
  const streak = input.correct ? (existing?.streak ?? 0) + 1 : 0;
  const reviewCount = (existing?.reviewCount ?? 0) + 1;

  const statusBefore = existing?.status ?? LearningStatus.ASSIGNED;
  // Teacher override precedence: holds until this next automated review.
  const masterCleared = existing?.manualOverride === true;
  const statusAfter = computeAutomatedStatus({
    fsrsState: s.state,
    stability: s.stability,
    streak,
    difficulty: s.difficulty,
    reviewCount,
  });

  const data: Prisma.StudentSenseStateUpdateInput = {
    status: statusAfter,
    fsrsState: s.state,
    difficulty: s.difficulty,
    stability: s.stability,
    retrievability: retrievability(s, now),
    lastReviewAt: new Date(s.lastReviewAt ?? now.toISOString()),
    nextReviewAt: new Date(s.nextReviewAt ?? now.toISOString()),
    learningStep: s.learningStep,
    lapses: s.lapses,
    reps: s.reps,
    reviewCount,
    correctCount,
    incorrectCount,
    streak,
    firstLearnedAt: existing?.firstLearnedAt ?? now,
    manualOverride: false, // override consumed by the next review outcome
    lastModifiedBy: "AUTO",
    updatedAt: now,
  };

  const saved = existing
    ? await tx.studentSenseState.update({ where: { id: existing.id }, data })
    : await tx.studentSenseState.create({
        data: {
          ...data,
          studentId: input.studentId,
          senseId: input.senseId,
          assignedAt: now,
        } as Prisma.StudentSenseStateCreateInput,
      });

  await tx.reviewLog.create({
    data: {
      stateId: saved.id,
      studentId: input.studentId,
      senseId: input.senseId,
      activityType: input.activityType,
      sessionId: input.sessionId ?? null,
      rating: input.rating,
      correct: input.correct,
      stateBefore: stateToJson(before),
      stateAfter: stateToJson(s),
      elapsedMs: input.elapsedMs ?? null,
      reviewedAt: now,
    },
  });

  return {
    statusBefore,
    statusAfter,
    dueAt: outcome.dueAt,
    stabilityBefore: before.stability,
    stabilityAfter: s.stability,
    intervalDays: outcome.intervalDays,
    state: s,
    masterCleared,
  };
}

/**
 * Mark senses as ENCOUNTERED (e.g. CARD_SHOWN in flashcards) without applying
 * an FSRS review. Cheap, idempotent: only upgrades ASSIGNED → ENCOUNTERED.
 */
export async function touchEncountered(
  tx: Tx,
  studentId: string,
  senseIds: string[],
  now: Date = new Date(),
): Promise<void> {
  if (senseIds.length === 0) return;
  const rows = await tx.studentSenseState.findMany({
    where: { studentId, senseId: { in: senseIds } },
    select: { id: true, status: true, senseId: true },
  });
  const byId = new Map(rows.map((r) => [r.id, r.status]));
  for (const [id, status] of byId) {
    if (status === LearningStatus.ASSIGNED) {
      await tx.studentSenseState.update({
        where: { id },
        data: { status: LearningStatus.ENCOUNTERED, updatedAt: now },
      });
    }
  }
  // create ASSIGNED rows for senses never seen by this student
  const missing = senseIds.filter((sid) => !rows.some((r) => r.senseId === sid));
  for (const senseId of missing) {
    await tx.studentSenseState.create({
      data: { studentId, senseId, status: LearningStatus.ENCOUNTERED, assignedAt: now },
    });
  }
}
