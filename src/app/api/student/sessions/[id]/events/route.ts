// Batch event ingestion (requirement 19) — idempotent by client eventId;
// server timestamps & sequences. ANSWER_* events go through /answer instead.

import { NextRequest } from "next/server";
import { z } from "zod";
import {
  db,
  jsonOk,
  handleApiError,
  parseBody,
  requireStudent,
  ApiError,
  assertStudentOwnership,
} from "@/lib/api-utils";
import { eventBatchSchema, ENCOUNTER_EVENT_TYPES } from "@/lib/core/events";
import { appendEvents } from "@/lib/core/session-service";
import { touchEncountered } from "@/lib/core/result-processor";

const bodySchema = eventBatchSchema;

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireStudent(req);
    const { id } = await params;
    const session = await db.activitySession.findUnique({ where: { id } });
    if (!session) throw new ApiError(404, "SESSION_NOT_FOUND", "Session not found");
    assertStudentOwnership(session.studentId, ctx.studentId);
    if (session.status === "COMPLETED" || session.status === "ABANDONED") {
      throw new ApiError(409, "SESSION_CLOSED", "This session is finished");
    }
    const { events } = await parseBody(req, bodySchema);

    // ANSWER_* events are produced server-side by the answer pipeline; the
    // client submitting them directly would double-apply FSRS updates.
    const FORBIDDEN = new Set(["ANSWER_CORRECT", "ANSWER_INCORRECT"]);
    if (events.some((e) => FORBIDDEN.has(e.type))) {
      throw new ApiError(422, "FORBIDDEN_EVENT", "Answer outcomes must go through the answer endpoint");
    }

    const result = await appendEvents(session.id, ctx.studentId, session.type, events as never);

    // CARD_SHOWN etc. drives ASSIGNED → ENCOUNTERED (state machine)
    const encounterSenseIds = events
      .filter((e) => ENCOUNTER_EVENT_TYPES.has(e.type) && e.senseId)
      .map((e) => e.senseId!) as string[];
    if (encounterSenseIds.length) {
      await touchEncountered(db, ctx.studentId, [...new Set(encounterSenseIds)]);
    }

    return jsonOk({ stored: result.stored, duplicates: result.duplicates });
  } catch (err) {
    return handleApiError(err);
  }
}
