// ============================================================================
// Student learning-state model — CORE PLATFORM OWNERSHIP
// ----------------------------------------------------------------------------
// Pedagogical progression (requirement 16):
//     ASSIGNED → ENCOUNTERED → LEARNING → REVIEWING → MASTERED
// RETIRED = teacher removed the sense from the student's active vocabulary.
//
// Separation of concerns:
//  - `status`      : pedagogical status (this module)
//  - FSRS fields   : scheduling state (fsrs.ts)
// Teacher overrides: set `manualOverride=true`, `lastModifiedBy=TEACHER`.
// Precedence rule: a manual override holds until the NEXT automated review
// outcome for that sense, which clears the flag and resumes automation.
// Overrides never mutate master vocabulary data.
// ============================================================================

import type { StudentSenseState } from "@prisma/client";

export const LearningStatus = {
  ASSIGNED: "ASSIGNED",
  ENCOUNTERED: "ENCOUNTERED",
  LEARNING: "LEARNING",
  REVIEWING: "REVIEWING",
  MASTERED: "MASTERED",
  RETIRED: "RETIRED",
} as const;
export type LearningStatusValue =
  (typeof LearningStatus)[keyof typeof LearningStatus];

export const ALL_STATUSES = Object.values(LearningStatus);

/**
 * MASTERED rule (documented, deterministic): the sense has graduated to the
 * REVIEW schedule, stability >= 21 days, current streak >= 3 correct, and
 * difficulty <= 8 (not hopelessly hard). Evaluated after every review.
 */
export function computeAutomatedStatus(args: {
  fsrsState: string; // NEW | LEARNING | REVIEW | RELEARNING
  stability: number | null;
  streak: number;
  difficulty: number | null;
  reviewCount: number;
}): LearningStatusValue {
  const { fsrsState, stability, streak, difficulty, reviewCount } = args;
  if (reviewCount === 0) return LearningStatus.ASSIGNED;
  if (fsrsState === "NEW") return LearningStatus.ASSIGNED;
  if (fsrsState === "LEARNING" || fsrsState === "RELEARNING")
    return LearningStatus.LEARNING;
  // fsrsState === "REVIEW"
  if (
    (stability ?? 0) >= 21 &&
    streak >= 3 &&
    (difficulty ?? 10) <= 8
  ) {
    return LearningStatus.MASTERED;
  }
  return LearningStatus.REVIEWING;
}

/**
 * Persisted-state -> API DTO (safe for teacher/student surfaces).
 */
export interface LearningStateDTO {
  senseId: string;
  status: string;
  fsrsState: string;
  difficulty: number | null;
  stability: number | null;
  retrievability: number | null;
  lastReviewAt: string | null;
  nextReviewAt: string | null;
  lapses: number;
  reps: number;
  reviewCount: number;
  correctCount: number;
  incorrectCount: number;
  streak: number;
  firstLearnedAt: string | null;
  assignedAt: string | null;
  manualOverride: boolean;
  lastModifiedBy: string;
  overrideNote: string | null;
  due: boolean;
}

export function toStateDTO(
  s: Pick<
    StudentSenseState,
    | "senseId"
    | "status"
    | "fsrsState"
    | "difficulty"
    | "stability"
    | "retrievability"
    | "lastReviewAt"
    | "nextReviewAt"
    | "lapses"
    | "reps"
    | "reviewCount"
    | "correctCount"
    | "incorrectCount"
    | "streak"
    | "firstLearnedAt"
    | "assignedAt"
    | "manualOverride"
    | "lastModifiedBy"
    | "overrideNote"
  >,
  now: Date = new Date(),
): LearningStateDTO {
  return {
    senseId: s.senseId,
    status: s.status,
    fsrsState: s.fsrsState,
    difficulty: s.difficulty,
    stability: s.stability,
    retrievability: s.retrievability,
    lastReviewAt: s.lastReviewAt?.toISOString() ?? null,
    nextReviewAt: s.nextReviewAt?.toISOString() ?? null,
    lapses: s.lapses,
    reps: s.reps,
    reviewCount: s.reviewCount,
    correctCount: s.correctCount,
    incorrectCount: s.incorrectCount,
    streak: s.streak,
    firstLearnedAt: s.firstLearnedAt?.toISOString() ?? null,
    assignedAt: s.assignedAt?.toISOString() ?? null,
    manualOverride: s.manualOverride,
    lastModifiedBy: s.lastModifiedBy,
    overrideNote: s.overrideNote,
    due:
      s.nextReviewAt != null &&
      s.nextReviewAt.getTime() <= now.getTime() &&
      s.status !== LearningStatus.RETIRED,
  };
}
