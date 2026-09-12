// Teacher: single student×sense state override (requirement 29)

import { NextRequest } from "next/server";
import { z } from "zod";
import {
  db,
  jsonOk,
  handleApiError,
  parseBody,
  requireTeacher,
  ApiError,
} from "@/lib/api-utils";
import { toStateDTO } from "@/lib/core/learning-state";

const patchSchema = z.object({
  status: z.enum(["ASSIGNED", "ENCOUNTERED", "LEARNING", "REVIEWING", "MASTERED", "RETIRED"]).optional(),
  note: z.string().max(200).optional(),
  nextReviewAt: z.string().datetime().nullable().optional(),
});

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string; senseId: string }> }) {
  try {
    await requireTeacher(req);
    const { id, senseId } = await params;
    const body = await parseBody(req, patchSchema);

    const existing = await db.studentSenseState.findUnique({
      where: { studentId_senseId: { studentId: id, senseId } },
    });

    const base = {
      ...(body.status !== undefined ? { status: body.status } : {}),
      ...(body.nextReviewAt !== undefined
        ? { nextReviewAt: body.nextReviewAt ? new Date(body.nextReviewAt) : null }
        : {}),
      manualOverride: true,
      lastModifiedBy: "TEACHER" as const,
      overrideNote: body.note ?? (body.status ? `overridden to ${body.status}` : "manual change"),
      updatedAt: new Date(),
    };

    const state = existing
      ? await db.studentSenseState.update({ where: { id: existing.id }, data: base })
      : await db.studentSenseState.create({
          data: { ...base, studentId: id, senseId, assignedAt: new Date() },
        });

    return jsonOk({ state: toStateDTO(state) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string; senseId: string }> }) {
  try {
    await requireTeacher(req);
    const { id, senseId } = await params;
    const state = await db.studentSenseState.findUnique({
      where: { studentId_senseId: { studentId: id, senseId } },
      include: { reviews: { orderBy: { reviewedAt: "desc" }, take: 20 } },
    });
    if (!state) throw new ApiError(404, "NOT_FOUND", "No learning state for this sense yet");
    return jsonOk({
      state: toStateDTO(state),
      reviews: state.reviews.map((r) => ({
        id: r.id,
        rating: r.rating,
        correct: r.correct,
        activityType: r.activityType,
        elapsedMs: r.elapsedMs,
        reviewedAt: r.reviewedAt,
        stateBefore: JSON.parse(r.stateBefore),
        stateAfter: JSON.parse(r.stateAfter),
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
