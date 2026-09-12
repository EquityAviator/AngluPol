// Activity-link session bootstrap — exchanges a valid activity link for a
// scoped student session token and starts the linked activity session.
// The link never exposes the student's master private-URL token.

import { NextRequest } from "next/server";
import { z } from "zod";
import { db, jsonOk, handleApiError, parseBody, enforceRateLimit, ApiError } from "@/lib/api-utils";
import { validateActivityToken, consumeActivityToken, createStudentSessionToken } from "@/lib/auth/student";
import { createSession } from "@/lib/core/session-service";
import type { ActivityTypeValue } from "@/lib/core/events";

const bodySchema = z.object({ token: z.string().min(10).max(300) });

export async function POST(req: NextRequest) {
  try {
    enforceRateLimit(req, "student:token");
    const { token } = await parseBody(req, bodySchema);
    const result = await validateActivityToken(token);
    if (!result.ok) throw new ApiError(403, "INVALID_LINK", "This activity link is not valid");
    if (!result.ctx.assignmentId) {
      throw new ApiError(422, "NO_ASSIGNMENT", "This link is not tied to an assignment");
    }
    const assignment = await db.assignment.findUnique({
      where: { id: result.ctx.assignmentId },
      include: { activity: true },
    });
    if (!assignment) throw new ApiError(404, "NOT_FOUND", "Assignment not found");
    if (assignment.status === "CANCELLED" || assignment.status === "EXPIRED") {
      throw new ApiError(409, "ASSIGNMENT_CLOSED", "This assignment is no longer available");
    }

    // single-use links are consumed at the SERVER boundary (requirement 15)
    await consumeActivityToken(result.ctx.tokenId);

    const { session, items, config } = await createSession({
      studentId: result.ctx.studentId,
      activityType: assignment.activity.type as ActivityTypeValue,
      senseIds: JSON.parse(assignment.activity.senseIds),
      config: assignment.activity.config,
      activityId: assignment.activityId,
      assignmentId: assignment.id,
      source: "ACTIVITY_LINK",
    });
    await db.assignment.update({
      where: { id: assignment.id },
      data: { status: "IN_PROGRESS", startedAt: assignment.startedAt ?? new Date() },
    });

    const sessionToken = await createStudentSessionToken(result.ctx.studentId, "activity-link", 24);
    return jsonOk({ sessionId: session.id, items, config, type: session.type, token: sessionToken }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
