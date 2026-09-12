// Recent learning-events feed (requirement 19) — correlated to student/sense/
// activity/session; filterable.

import { NextRequest } from "next/server";
import { db, jsonOk, handleApiError, requireTeacher } from "@/lib/api-utils";

export async function GET(req: NextRequest) {
  try {
    await requireTeacher(req);
    const url = new URL(req.url);
    const studentId = url.searchParams.get("studentId") ?? "";
    const sessionId = url.searchParams.get("sessionId") ?? "";
    const type = url.searchParams.get("type") ?? "";
    const limit = Math.min(200, Math.max(10, Number(url.searchParams.get("limit") ?? "50")));

    const events = await db.learningEvent.findMany({
      where: {
        ...(studentId ? { studentId } : {}),
        ...(sessionId ? { sessionId } : {}),
        ...(type ? { type } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: limit,
      include: {
        student: { select: { id: true, name: true } },
        sense: { include: { word: { select: { lemma: true } } } },
      },
    });
    return jsonOk({
      events: events.map((e) => ({
        id: e.id,
        sequence: e.sequence,
        type: e.type,
        activityType: e.activityType,
        student: e.student,
        senseId: e.senseId,
        lemma: e.sense?.word.lemma ?? null,
        direction: e.direction,
        response: e.response,
        correct: e.correct,
        responseTimeMs: e.responseTimeMs,
        sessionId: e.sessionId,
        eventVersion: e.eventVersion,
        payload: e.payload ? JSON.parse(e.payload) : null,
        createdAt: e.createdAt,
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
