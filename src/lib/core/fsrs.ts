// ============================================================================
// FSRS-4.5 spaced repetition scheduler — CORE PLATFORM OWNERSHIP
// ----------------------------------------------------------------------------
// Activities MUST NOT implement their own SRS logic. They submit outcomes to
// `processReview` (see result-processor.ts), which delegates here.
//
// Implementation notes:
//  - FSRS-4.5 with the 17 default weights (w[0..16]).
//  - Forgetting curve: R(t,S) = (1 + FACTOR * t / S) ^ DECAY
//      DECAY = -0.5, FACTOR = 19/81  => R(0)=1, R(S)≈0.9
//  - Requested retention: 0.9 (configurable via env FSRS_REQUEST_RETENTION).
//  - All intervals are in days internally; persisted as absolute Date times.
//  - Deterministic: same inputs => same outputs (no Math.random here).
//  - Timezone: all arithmetic in UTC; display conversion is a UI concern.
// ============================================================================

export const FSRS_VERSION = "FSRS-4.5";

/** Default FSRS-4.5 weights (open-source optimized defaults). */
export const DEFAULT_WEIGHTS: readonly number[] = [
  0.4872, 1.4003, 3.7145, 13.8206, 5.1618, 1.2298, 0.8975, 0.031, 1.6474,
  0.1367, 1.0461, 2.1072, 0.0793, 0.3246, 1.587, 0.2272, 2.8755,
];

const DECAY = -0.5;
const FACTOR = 19 / 81;

export type Rating = 1 | 2 | 3 | 4; // 1=Again 2=Hard 3=Good 4=Easy
export const RATING = { AGAIN: 1, HARD: 2, GOOD: 3, EASY: 4 } as const;

export type FSRSCardState = "NEW" | "LEARNING" | "REVIEW" | "RELEARNING";

/** Serialized FSRS state for a student×sense. Dates serialized as ISO strings. */
export interface FSRSState {
  state: FSRSCardState;
  difficulty: number | null;
  stability: number | null;
  lastReviewAt: string | null; // ISO
  nextReviewAt: string | null; // ISO
  learningStep: number;
  lapses: number;
  reps: number;
}

export function emptyState(now: Date = new Date()): FSRSState {
  return {
    state: "NEW",
    difficulty: null,
    stability: null,
    lastReviewAt: null,
    nextReviewAt: null,
    learningStep: 0,
    lapses: 0,
    reps: 0,
  };
}

function clamp(x: number, min: number, max: number): number {
  return Math.min(Math.max(x, min), max);
}

function requestRetention(): number {
  const r = Number(process.env.FSRS_REQUEST_RETENTION ?? "0.9");
  return clamp(Number.isFinite(r) ? r : 0.9, 0.7, 0.98);
}

/** Short-term learning steps (minutes). Simple, documented schedule. */
export const LEARNING_STEPS_MIN = [1, 10]; // step 0 → +1min, step 1 → +10min, graduate after
const RELEARNING_STEPS_MIN = [10];

/** Elapsed days between two dates (>= 0). */
export function elapsedDays(last: string | Date | null, now: Date): number {
  if (!last) return 0;
  const lastMs = typeof last === "string" ? new Date(last).getTime() : last.getTime();
  return Math.max(0, (now.getTime() - lastMs) / 86_400_000);
}

/** Retrievability of a card at time `now`. New/never-reviewed => 0 by convention. */
export function retrievability(state: FSRSState, now: Date): number {
  if (state.state === "NEW" || state.stability == null || !state.lastReviewAt) return 0;
  const t = elapsedDays(state.lastReviewAt, now);
  const s = Math.max(state.stability, 0.1);
  return clamp(Math.pow(1 + FACTOR * (t / s), DECAY), 0, 1);
}

/** Interval (days) achieving the requested retention for a given stability. */
export function nextIntervalDays(stability: number): number {
  const r = requestRetention();
  const raw = (stability / FACTOR) * (Math.pow(r, 1 / DECAY) - 1);
  // minimum 1 day for graduated cards, rounded to sensible granularity
  return Math.max(1, Math.round(raw));
}

function initDifficulty(rating: Rating): number {
  // w[4] - (w[5] * (G - 3)) clamped [1,10]
  return clamp(DEFAULT_WEIGHTS[4] - DEFAULT_WEIGHTS[5] * (rating - 3), 1, 10);
}

function initStability(rating: Rating): number {
  return Math.max(0.1, DEFAULT_WEIGHTS[rating - 1]);
}

/** FSRS-4.5 difficulty update with mean reversion. */
function nextDifficulty(d: number, rating: Rating): number {
  const deltaD = -DEFAULT_WEIGHTS[6] * (rating - 3);
  const reverted =
    DEFAULT_WEIGHTS[7] * initDifficulty(4) + (1 - DEFAULT_WEIGHTS[7]) * (d + deltaD);
  return clamp(reverted, 1, 10);
}

/** FSRS-4.5 stability update after a successful recall. */
function nextRecallStability(d: number, s: number, r: number, rating: Rating): number {
  const hardPenalty = rating === RATING.HARD ? DEFAULT_WEIGHTS[15] : 1;
  const easyBonus = rating === RATING.EASY ? DEFAULT_WEIGHTS[16] : 1;
  const growth =
    1 +
    Math.exp(DEFAULT_WEIGHTS[8]) *
      (11 - d) *
      Math.pow(s, -DEFAULT_WEIGHTS[9]) *
      (Math.exp((1 - r) * DEFAULT_WEIGHTS[10]) - 1) *
      hardPenalty *
      easyBonus;
  return Math.max(0.1, s * growth);
}

/** FSRS-4.5 stability after a lapse (forgetting). */
function nextForgetStability(d: number, s: number, r: number): number {
  const sForget =
    DEFAULT_WEIGHTS[11] *
    Math.pow(d, -DEFAULT_WEIGHTS[12]) *
    (Math.pow(s + 1, DEFAULT_WEIGHTS[13]) - 1) *
    Math.exp((1 - r) * DEFAULT_WEIGHTS[14]);
  return clamp(Math.min(sForget, s), 0.1, 36500);
}

function addMinutes(base: Date, minutes: number): Date {
  return new Date(base.getTime() + minutes * 60_000);
}

export interface FSRSReviewOutcome {
  state: FSRSState;
  rating: Rating;
  retrievabilityBefore: number;
  intervalDays: number | null; // days until next review (null while in short-term steps)
  dueAt: Date;
}

/**
 * Apply a review rating to a card state. Pure function.
 * `now` is injected for determinism/testability.
 */
export function review(
  prev: FSRSState,
  rating: Rating,
  now: Date = new Date(),
): FSRSReviewOutcome {
  const rBefore = retrievability(prev, now);

  if (prev.state === "NEW") {
    const stability = initStability(rating);
    const difficulty = initDifficulty(rating);
    if (rating === RATING.AGAIN) {
      const due = addMinutes(now, RELEARNING_STEPS_MIN[0]);
      const state: FSRSState = {
        state: "LEARNING",
        difficulty,
        stability,
        lastReviewAt: now.toISOString(),
        nextReviewAt: due.toISOString(),
        learningStep: 0,
        lapses: 1,
        reps: prev.reps + 1,
      };
      return { state, rating, retrievabilityBefore: rBefore, intervalDays: null, dueAt: due };
    }
    const graduated = rating !== RATING.HARD;
    const intervalDays = nextIntervalDays(stability);
    const due = graduated ? addMinutes(now, intervalDays * 1440) : addMinutes(now, LEARNING_STEPS_MIN[0]);
    const state: FSRSState = {
      state: graduated ? "REVIEW" : "LEARNING",
      difficulty,
      stability,
      lastReviewAt: now.toISOString(),
      nextReviewAt: due.toISOString(),
      learningStep: graduated ? 0 : 1,
      lapses: 0,
      reps: prev.reps + 1,
    };
    return { state, rating, retrievabilityBefore: rBefore, intervalDays: graduated ? intervalDays : null, dueAt: due };
  }

  const d = prev.difficulty ?? initDifficulty(rating);
  const s = prev.stability ?? initStability(rating);

  if (rating === RATING.AGAIN) {
    // lapse → relearning
    const newS = nextForgetStability(d, s, rBefore);
    const due = addMinutes(now, RELEARNING_STEPS_MIN[0]);
    const state: FSRSState = {
      state: "RELEARNING",
      difficulty: nextDifficulty(d, rating),
      stability: newS,
      lastReviewAt: now.toISOString(),
      nextReviewAt: due.toISOString(),
      learningStep: 0,
      lapses: prev.lapses + 1,
      reps: prev.reps + 1,
    };
    return { state, rating, retrievabilityBefore: rBefore, intervalDays: null, dueAt: due };
  }

  // successful recall (Hard/Good/Easy)
  const rForUpdate =
    prev.state === "LEARNING" || prev.state === "RELEARNING" ? 1 : rBefore;
  const newS = nextRecallStability(d, s, rForUpdate, rating);

  let graduated = true;
  let learningStep = 0;
  let intervalDays: number | null = nextIntervalDays(newS);
  let due: Date;

  if (prev.state === "LEARNING" || prev.state === "RELEARNING") {
    if (rating === RATING.HARD) {
      // stay on the current step once more
      graduated = false;
      learningStep = prev.learningStep;
      const steps = prev.state === "RELEARNING" ? RELEARNING_STEPS_MIN : LEARNING_STEPS_MIN;
      const minutes = steps[Math.min(learningStep, steps.length - 1)];
      due = addMinutes(now, minutes);
      intervalDays = null;
    } else {
      due = addMinutes(now, intervalDays * 1440);
    }
  } else {
    intervalDays = Math.max(1, nextIntervalDays(newS));
    due = addMinutes(now, intervalDays * 1440);
  }
  const state: FSRSState = {
    state: graduated ? "REVIEW" : prev.state,
    difficulty: nextDifficulty(d, rating),
    stability: newS,
    lastReviewAt: now.toISOString(),
    nextReviewAt: due.toISOString(),
    learningStep,
    lapses: prev.lapses,
    reps: prev.reps + 1,
  };
  return { state, rating, retrievabilityBefore: rBefore, intervalDays, dueAt: due };
}

export function stateToJson(state: FSRSState): string {
  return JSON.stringify(state);
}

export function stateFromJson(raw: string | null | undefined): FSRSState {
  if (!raw) return emptyState();
  try {
    const parsed = JSON.parse(raw) as Partial<FSRSState>;
    return { ...emptyState(), ...parsed };
  } catch {
    return emptyState();
  }
}
