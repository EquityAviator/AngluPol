// ============================================================================
// Standardized Learning Event System — CORE PLATFORM OWNERSHIP
// ----------------------------------------------------------------------------
// Versioned schema (v1). All activities emit these events; the event log drives
// analytics, progress, live mirror, debugging and audit. FSRS updates are NOT
// applied from raw events — answer outcomes go through the answer endpoint
// (result-processor) which is idempotent per (session, sense, activity item).
//
// Idempotency: clients generate eventIds (UUID). Re-submission of the same id
// is a no-op (unique PK), preventing double-processing on retries.
// Ordering: server assigns per-session monotonic `sequence` + server timestamps.
// ============================================================================

export const EVENT_SCHEMA_VERSION = 1;

export const EventType = {
  ACTIVITY_STARTED: "ACTIVITY_STARTED",
  CARD_SHOWN: "CARD_SHOWN",
  ANSWER_SUBMITTED: "ANSWER_SUBMITTED",
  ANSWER_CORRECT: "ANSWER_CORRECT",
  ANSWER_INCORRECT: "ANSWER_INCORRECT",
  MATCH_FOUND: "MATCH_FOUND",
  MATCH_FAILED: "MATCH_FAILED",
  QUESTION_COMPLETED: "QUESTION_COMPLETED",
  ACTIVITY_PAUSED: "ACTIVITY_PAUSED",
  ACTIVITY_RESUMED: "ACTIVITY_RESUMED",
  ACTIVITY_FINISHED: "ACTIVITY_FINISHED",
} as const;

export type EventTypeValue = (typeof EventType)[keyof typeof EventType];

export const ALL_EVENT_TYPES = Object.values(EventType);

export const ActivityType = {
  FLASHCARDS: "FLASHCARDS",
  MEMORY: "MEMORY",
  QUIZ: "QUIZ",
  FILL_BLANK: "FILL_BLANK",
} as const;
export type ActivityTypeValue = (typeof ActivityType)[keyof typeof ActivityType];
export const ALL_ACTIVITY_TYPES = Object.values(ActivityType);

export const Direction = {
  EN_PL: "EN_PL",
  PL_EN: "PL_EN",
} as const;
export type DirectionValue = (typeof Direction)[keyof typeof Direction];

/** Client-facing event submission (server fills timestamp/sequence). */
export interface EventSubmission {
  eventId: string; // client UUID, idempotency key
  type: EventTypeValue;
  senseId?: string | null;
  direction?: DirectionValue | null;
  response?: string | null;
  correct?: boolean | null;
  responseTimeMs?: number | null;
  payload?: Record<string, unknown> | null;
}

/** Fully normalized stored event (also used for teacher feeds). */
export interface StoredLearningEvent {
  id: string;
  sessionId: string | null;
  studentId: string;
  senseId: string | null;
  activityType: ActivityTypeValue | string;
  type: EventTypeValue | string;
  direction: string | null;
  response: string | null;
  correct: boolean | null;
  responseTimeMs: number | null;
  sequence: number;
  eventVersion: number;
  payload: Record<string, unknown> | null;
  createdAt: string;
}

import { z } from "zod";

const uuidish = z.string().min(8).max(64);

export const eventSubmissionSchema = z.object({
  eventId: uuidish,
  type: z.enum(ALL_EVENT_TYPES as unknown as [string, ...string[]]),
  senseId: z.string().max(64).nullish(),
  direction: z.enum(["EN_PL", "PL_EN"]).nullish(),
  response: z.string().max(500).nullish(),
  correct: z.boolean().nullish(),
  responseTimeMs: z.number().int().min(0).max(3_600_000).nullish(),
  payload: z.record(z.string(), z.unknown()).nullish(),
});

export const eventBatchSchema = z.object({
  events: z.array(eventSubmissionSchema).min(1).max(100),
});

/**
 * Which event types indicate a first encounter with a sense (drives
 * ENCOUNTERED learning-state transition).
 */
export const ENCOUNTER_EVENT_TYPES: ReadonlySet<string> = new Set([
  EventType.CARD_SHOWN,
  EventType.QUESTION_COMPLETED,
  EventType.ANSWER_SUBMITTED,
  EventType.MATCH_FOUND,
  EventType.MATCH_FAILED,
]);
