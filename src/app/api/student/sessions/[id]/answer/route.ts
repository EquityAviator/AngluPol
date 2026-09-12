// Answer submission — THE single gateway for learning outcomes (requirements
// 17/18). Grading happens server-side; FSRS + events + aggregates in one
// transaction; cross-activity learning falls out of the shared state.

import { NextRequest } from "next/server";
import { z } from "zod";
import {
  db,
  jsonOk,
  handleApiError,
  parseBody,
  requireStudent,
  ApiError,
} from "@/lib/api-utils";
import { processAnswer } from "@/lib/core/session-service";

const bodySchema = z.object({
  senseId: z.string().max(64).optional(),
  itemId: z.string().max(64).optional(),
  payload: z.record(z.string(), z.unknown()).default({}),
  direction: z.enum(["EN_PL", "PL_EN"]).optional(),
  responseTimeMs: z.number().int().min(0).max(3_600_000).optional(),
  rating: z.number().int().min(1).max(4).optional(), // flashcards self-assessment
  mirror: z.object({ state: z.record(z.string(), z.unknown()) }).optional(),
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireStudent(req);
    const { id } = await params;
    const body = await parseBody(req, bodySchema);

    const result = await processAnswer({
      sessionId: id,
      studentId: ctx.studentId,
      senseId: body.senseId,
      itemId: body.itemId,
      payload: body.payload,
      direction: body.direction,
      responseTimeMs: body.responseTimeMs,
      explicitRating: body.rating,
      mirror: body.mirror,
    });
    return jsonOk(result);
  } catch (err) {
    return handleApiError(err);
  }
}
