// ============================================================================
// Activity Session Service — CORE PLATFORM OWNERSHIP
// ----------------------------------------------------------------------------
// Owns the complete session lifecycle used by ALL activities:
//   create → (student plays; items served) → answer/grade → complete
// Events are written with server timestamps + per-session monotonic sequence.
// Answer grading is delegated to the activity module (server-side); FSRS state
// updates go through result-processor (single shared pipeline).
// ============================================================================

import { randomUUID } from "crypto";
import { Prisma, PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";
import { ApiError } from "@/lib/api-utils";
import { getActivityModule, normalizeConfig, type ActivityConfig, type SenseInput } from "@/lib/activities/registry";
import { EventType, type ActivityTypeValue, type EventSubmission } from "./events";
import { processReview, touchEncountered } from "./result-processor";
import { levelFromXp, levelTitle, nextStreak, xpForSession, type SessionAward } from "./gamification";
import type { Rating } from "./fsrs";

// ---------------------------------------------------------------------------
// Sense hydration (with translations/examples) for builders & serving
// ---------------------------------------------------------------------------

export async function loadSenseInputs(senseIds: string[]): Promise<SenseInput[]> {
  if (senseIds.length === 0) return [];
  const senses = await db.sense.findMany({
    where: { id: { in: senseIds }, active: true },
    include: {
      word: { select: { lemma: true, display: true } },
      translations: { select: { polish: true, primary: true } },
      examples: { select: { text: true, blanked: true } },
    },
  });
  const byId = new Map(senses.map((s) => [s.id, s]));
  return senseIds
    .map((id) => byId.get(id))
    .filter((s): s is NonNullable<typeof s> => Boolean(s))
    .map((s) => ({
      id: s.id,
      word: { lemma: s.word.lemma, display: s.word.display },
      pos: s.pos,
      definition: s.definition,
      cefr: s.cefr,
      translations: s.translations.map((t) => ({ polish: t.polish, primary: t.primary })),
      examples: s.examples.map((e) => ({ text: e.text, blanked: e.blanked })),
    }));
}

// ---------------------------------------------------------------------------
// Session creation
// ---------------------------------------------------------------------------

export interface CreateSessionInput {
  studentId: string;
  activityType: ActivityTypeValue;
  senseIds: string[];
  config?: unknown;
  activityId?: string | null;
  assignmentId?: string | null;
  source: "ASSIGNMENT" | "SELF_PRACTICE" | "ACTIVITY_LINK";
}

export async function createSession(input: CreateSessionInput) {
  const activityModule = getActivityModule(input.activityType);
  const config = normalizeConfig(input.config);
  const senses = await loadSenseInputs(input.senseIds);

  if (senses.length < activityModule.minSenses) {
    throw new ApiError(
      422,
      "NOT_ENOUGH_VOCABULARY",
      `${activityModule.displayName} requires at least ${activityModule.minSenses} eligible senses (got ${senses.length})`,
    );
  }

  const built = activityModule.build(senses, config);
  if (built.usedSenseIds.length === 0) {
    throw new ApiError(422, "NO_USABLE_ITEMS", "No usable items could be generated from the selection");
  }

  const sessionId = randomUUID();
  // public config: config minus nothing (config has no secrets); items are sanitized
  const session = await db.activitySession.create({
    data: {
      id: sessionId,
      studentId: input.studentId,
      activityId: input.activityId ?? null,
      assignmentId: input.assignmentId ?? null,
      type: input.activityType,
      status: "ACTIVE",
      senseIds: JSON.stringify(built.usedSenseIds),
      config: JSON.stringify(config),
      answerKey: JSON.stringify(built.answerKey),
      items: JSON.stringify(built.items),
    },
  });

  // ACTIVITY_STARTED event (server-side, authoritative)
  await appendEvents(sessionId, input.studentId, input.activityType, [
    {
      eventId: randomUUID(),
      type: EventType.ACTIVITY_STARTED,
      payload: {
        source: input.source,
        itemCount: Array.isArray(built.items) ? built.items.length : built.usedSenseIds.length,
        warnings: built.warnings,
        direction: (config as ActivityConfig).direction,
      },
    },
  ]);

  // mark senses ENCOUNTERED for assigned work (state visibility before answers)
  if (input.source === "ASSIGNMENT" || input.source === "ACTIVITY_LINK") {
    await touchEncountered(db, input.studentId, built.usedSenseIds);
  }

  return { session, items: built.items, config, warnings: built.warnings };
}

// ---------------------------------------------------------------------------
// Event ingestion (idempotent, sequenced) — non-answer events
// ---------------------------------------------------------------------------

export async function appendEvents(
  sessionId: string | null,
  studentId: string,
  activityType: string,
  events: EventSubmission[],
  client: Prisma.TransactionClient | PrismaClient = db,
): Promise<{ stored: number; duplicates: number }> {
  let stored = 0;
  let duplicates = 0;

  // one max-sequence lookup per batch (not per event)
  let sequence = 0;
  if (sessionId) {
    const agg = await client.learningEvent.aggregate({
      where: { sessionId },
      _max: { sequence: true },
    });
    sequence = agg._max.sequence ?? 0;
  } else {
    const agg = await client.learningEvent.aggregate({
      where: { studentId },
      _max: { sequence: true },
    });
    sequence = agg._max.sequence ?? 0;
  }

  for (const ev of events) {
    sequence += 1;
    try {
      await client.learningEvent.create({
        data: {
          id: ev.eventId,
          sessionId: sessionId,
          studentId,
          senseId: ev.senseId ?? null,
          activityType,
          type: ev.type,
          direction: ev.direction ?? null,
          response: ev.response ?? null,
          correct: ev.correct ?? null,
          responseTimeMs: ev.responseTimeMs ?? null,
          sequence,
          eventVersion: 1,
          payload: ev.payload ? JSON.stringify(ev.payload) : null,
        },
      });
      stored++;
    } catch (err) {
      // unique PK violation → duplicate event, idempotent no-op;
      // any OTHER failure must surface (never silently drop learning data)
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        duplicates++;
      } else {
        throw err;
      }
    }
  }
  return { stored, duplicates };
}

// ---------------------------------------------------------------------------
// Answer processing (grading + events + FSRS) — one transaction
// ---------------------------------------------------------------------------

export interface AnswerInput {
  sessionId: string;
  studentId: string;
  senseId?: string;
  itemId?: string;
  payload: Record<string, unknown>;
  direction?: string | null;
  responseTimeMs?: number | null;
  // flashcards self-assessment
  explicitRating?: number | null;
  // optional mirror patch to persist alongside the answer
  mirror?: { state: Record<string, unknown> } | null;
}

export interface AnswerResult {
  correct: boolean;
  rating: number;
  feedback: {
    correctAnswer: string | null;
    chosenText: string | null;
    senseId: string;
    correctOptionId?: string | null;
  };
  learningState: {
    senseId: string;
    statusBefore: string;
    statusAfter: string;
    dueAt: string;
    stability: number | null;
    intervalDays: number | null;
  };
  sessionProgress: { currentIndex: number; correctCount: number; incorrectCount: number; finished: boolean };
}

export async function processAnswer(input: AnswerInput): Promise<AnswerResult> {
  const session = await db.activitySession.findUnique({ where: { id: input.sessionId } });
  if (!session) throw new ApiError(404, "SESSION_NOT_FOUND", "Session not found");
  if (session.studentId !== input.studentId) {
    throw new ApiError(403, "FORBIDDEN", "This session belongs to another student");
  }
  if (session.status === "COMPLETED" || session.status === "ABANDONED") {
    throw new ApiError(409, "SESSION_CLOSED", "This session is already finished");
  }

  const activityModule = getActivityModule(session.type);
  const config = normalizeConfig(JSON.parse(session.config));
  const answerKey = session.answerKey ? JSON.parse(session.answerKey) : null;

  // ---- grading ------------------------------------------------------------
  let correct: boolean;
  let rating: Rating;
  let feedbackCorrectAnswer: string | null = null;
  let feedbackChosen: string | null = null;
  let gradedSenseId = input.senseId ?? "";

  if (activityModule.type === "FLASHCARDS") {
    const r = Number(input.explicitRating);
    if (![1, 2, 3, 4].includes(r)) {
      throw new ApiError(422, "INVALID_RATING", "Flashcards require an explicit rating 1..4");
    }
    rating = r as Rating;
    correct = r >= 2;
    if (!gradedSenseId) throw new ApiError(422, "MISSING_SENSE", "senseId required");
  } else {
    if (!activityModule.grade) throw new ApiError(500, "NO_GRADER", "Activity has no grader");
    const keyObj = answerKey as Record<string, unknown>;
    // infer senseId from answer key when client only sends itemId
    if (!gradedSenseId && input.itemId) {
      const list = (keyObj?.questions ?? keyObj?.items ?? []) as { itemId: string; senseId: string }[];
      gradedSenseId = list.find((q) => q.itemId === input.itemId)?.senseId ?? "";
    }
    if (!gradedSenseId) throw new ApiError(422, "MISSING_SENSE", "Could not determine target sense");
    const sense = (await loadSenseInputs([gradedSenseId]))[0] ?? null;
    const outcome = activityModule.grade({
      answerKey,
      senseId: gradedSenseId,
      payload: { ...input.payload, itemId: input.itemId, senseId: gradedSenseId },
      config,
      sense,
    });
    correct = outcome.correct;
    // MEMORY: first failed attempt is practice (rating null) — no FSRS review
    if (outcome.rating == null) {
      // still record events for analytics/mirror
      await appendEvents(session.id, session.studentId, session.type, [
        {
          eventId: randomUUID(),
          type: EventType.MATCH_FAILED,
          senseId: gradedSenseId,
          response: String(input.payload.cardA ?? "") + "|" + String(input.payload.cardB ?? ""),
          correct: false,
          responseTimeMs: input.responseTimeMs ?? null,
          payload: { attempts: input.payload.attempts ?? null, practice: true },
        },
      ]);
      if (input.mirror) await persistMirror(session.id, input.mirror.state);
      const progress = await sessionProgress(session.id);
      return {
        correct: false,
        rating: 0,
        feedback: outcome.feedback,
        learningState: {
          senseId: gradedSenseId,
          statusBefore: "—",
          statusAfter: "—",
          dueAt: new Date().toISOString(),
          stability: null,
          intervalDays: null,
        },
        sessionProgress: { ...progress, finished: false },
      };
    }
    rating = outcome.rating;
    feedbackCorrectAnswer = outcome.feedback.correctAnswer;
    feedbackChosen = outcome.feedback.chosenText;
  }

  const responseText =
    typeof input.payload.response === "string"
      ? input.payload.response.slice(0, 300)
      : typeof input.payload.optionId === "string"
        ? String(input.payload.optionId)
        : null;

  // ---- transaction: events + FSRS + aggregates ----------------------------
  const result = await db.$transaction(
    async (tx) => {
    const eventsToWrite: EventSubmission[] = [
      {
        eventId: randomUUID(),
        type: EventType.ANSWER_SUBMITTED,
        senseId: gradedSenseId,
        direction: (input.direction as "EN_PL" | "PL_EN") ?? null,
        response: responseText,
        correct,
        responseTimeMs: input.responseTimeMs ?? null,
        payload: { itemId: input.itemId ?? null, ...input.payload },
      },
      correct
        ? {
            eventId: randomUUID(),
            type: session.type === "MEMORY" ? EventType.MATCH_FOUND : EventType.ANSWER_CORRECT,
            senseId: gradedSenseId,
            direction: (input.direction as "EN_PL" | "PL_EN") ?? null,
            response: responseText,
            correct: true,
            responseTimeMs: input.responseTimeMs ?? null,
          }
        : {
            eventId: randomUUID(),
            type: session.type === "MEMORY" ? EventType.MATCH_FAILED : EventType.ANSWER_INCORRECT,
            senseId: gradedSenseId,
            direction: (input.direction as "EN_PL" | "PL_EN") ?? null,
            response: responseText,
            correct: false,
            responseTimeMs: input.responseTimeMs ?? null,
          },
      {
        eventId: randomUUID(),
        type: EventType.QUESTION_COMPLETED,
        senseId: gradedSenseId,
        correct,
        payload: { activityType: session.type, itemId: input.itemId ?? null },
      },
    ];
    await appendEvents(session.id, session.studentId, session.type, eventsToWrite, tx);

    const review = await processReview(tx, {
      studentId: session.studentId,
      senseId: gradedSenseId,
      rating,
      correct,
      activityType: session.type,
      sessionId: session.id,
      elapsedMs: input.responseTimeMs ?? null,
    });

    // aggregate counters + index
    const agg = await tx.activitySession.update({
      where: { id: session.id },
      data: {
        correctCount: { increment: correct ? 1 : 0 },
        incorrectCount: { increment: correct ? 0 : 1 },
        currentIndex: { increment: 1 },
        ...(input.mirror
          ? {
              progress: JSON.stringify(input.mirror.state),
              mirrorVersion: { increment: 1 },
            }
          : {}),
      },
    });

    // assignment bookkeeping
    if (session.assignmentId) {
      await tx.assignment.update({
        where: { id: session.assignmentId },
        data: { status: "IN_PROGRESS", startedAt: agg.startedAt },
      }).catch(() => undefined);
    }

    return { review, agg };
  }, { timeout: 20_000, maxWait: 10_000 });

  const totalItems = Array.isArray(JSON.parse(session.items ?? "[]"))
    ? (JSON.parse(session.items ?? "[]") as unknown[]).length
    : 0;
  const finished =
    activityModule.type === "MEMORY"
      ? false // memory finishes on board completion via complete endpoint
      : result.agg.currentIndex >= totalItems;

  if (input.mirror) await persistMirror(session.id, input.mirror.state);

  return {
    correct,
    rating,
    feedback: {
      correctAnswer: feedbackCorrectAnswer,
      chosenText: feedbackChosen,
      senseId: gradedSenseId,
      correctOptionId: feedbackCorrectAnswer ?? null,
    },
    learningState: {
      senseId: gradedSenseId,
      statusBefore: result.review.statusBefore,
      statusAfter: result.review.statusAfter,
      dueAt: result.review.dueAt.toISOString(),
      stability: result.review.stabilityAfter,
      intervalDays: result.review.intervalDays,
    },
    sessionProgress: {
      currentIndex: result.agg.currentIndex,
      correctCount: result.agg.correctCount,
      incorrectCount: result.agg.incorrectCount,
      finished,
    },
  };
}

// ---------------------------------------------------------------------------
// Mirror persistence (authoritative state on server — requirement 35)
// ---------------------------------------------------------------------------

export async function persistMirror(sessionId: string, state: Record<string, unknown>) {
  const session = await db.activitySession.findUnique({
    where: { id: sessionId },
    select: { id: true, studentId: true, type: true, mirrorVersion: true },
  });
  if (!session) throw new ApiError(404, "SESSION_NOT_FOUND", "Session not found");
  const version = session.mirrorVersion + 1;
  await db.activitySession.update({
    where: { id: sessionId },
    data: { progress: JSON.stringify(state), mirrorVersion: version, updatedAt: new Date() },
  });
  return { version, activityType: session.type, studentId: session.studentId };
}

export async function sessionProgress(sessionId: string) {
  const s = await db.activitySession.findUnique({
    where: { id: sessionId },
    select: { currentIndex: true, correctCount: true, incorrectCount: true, score: true },
  });
  return {
    currentIndex: s?.currentIndex ?? 0,
    correctCount: s?.correctCount ?? 0,
    incorrectCount: s?.incorrectCount ?? 0,
    score: s?.score ?? null,
  };
}

// ---------------------------------------------------------------------------
// Completion
// ---------------------------------------------------------------------------

export async function completeSession(
  sessionId: string,
  studentId: string,
  opts: { score?: number; finalMirror?: Record<string, unknown> | null } = {},
) {
  const session = await db.activitySession.findUnique({ where: { id: sessionId } });
  if (!session) throw new ApiError(404, "SESSION_NOT_FOUND", "Session not found");
  if (session.studentId !== studentId) {
    throw new ApiError(403, "FORBIDDEN", "This session belongs to another student");
  }
  if (session.status === "COMPLETED") {
    return { alreadyCompleted: true, session, award: null };
  }

  const total = session.correctCount + session.incorrectCount;
  const score = opts.score ?? (total > 0 ? Math.round((session.correctCount / total) * 1000) / 10 : 0);

  await appendEvents(sessionId, studentId, session.type, [
    { eventId: randomUUID(), type: EventType.ACTIVITY_FINISHED, payload: { score, correct: session.correctCount, incorrect: session.incorrectCount } },
  ]);

  const updated = await db.activitySession.update({
    where: { id: sessionId },
    data: {
      status: "COMPLETED",
      endedAt: new Date(),
      score,
      ...(opts.finalMirror ? { progress: JSON.stringify(opts.finalMirror), mirrorVersion: { increment: 1 } } : {}),
    },
  });

  if (session.assignmentId) {
    await db.assignment.update({
      where: { id: session.assignmentId },
      data: { status: "COMPLETED", completedAt: new Date(), score },
    }).catch(() => undefined);
  }

  // ---- gamification award (server-side; only real completions qualify) -----
  const student = await db.student.findUnique({
    where: { id: studentId },
    select: { xp: true, streakDays: true, streakLastDay: true },
  });
  let award: SessionAward | null = null;
  if (student) {
    const xpEarned = xpForSession(session.correctCount);
    const levelBefore = levelFromXp(student.xp);
    const streak = nextStreak(student.streakDays, student.streakLastDay);
    const xpTotal = student.xp + xpEarned;
    await db.student.update({
      where: { id: studentId },
      data: { xp: xpTotal, streakDays: streak.streakDays, streakLastDay: streak.lastDay },
    });
    const level = levelFromXp(xpTotal);
    award = {
      xpEarned,
      xpTotal,
      level,
      levelTitle: levelTitle(level),
      levelUp: level > levelBefore,
      streakDays: streak.streakDays,
      streakIncreased: streak.streakIncreased,
    };
  }

  return { alreadyCompleted: false, session: updated, score, award };
}

export async function pauseSession(sessionId: string, studentId: string, paused: boolean) {
  const session = await db.activitySession.findUnique({ where: { id: sessionId } });
  if (!session) throw new ApiError(404, "SESSION_NOT_FOUND", "Session not found");
  if (session.studentId !== studentId) throw new ApiError(403, "FORBIDDEN", "Not your session");
  const status = paused ? "PAUSED" : "ACTIVE";
  await appendEvents(sessionId, studentId, session.type, [
    { eventId: randomUUID(), type: paused ? EventType.ACTIVITY_PAUSED : EventType.ACTIVITY_RESUMED },
  ]);
  return db.activitySession.update({ where: { id: sessionId }, data: { status } });
}
