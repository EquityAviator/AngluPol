// Recent learning-events feed (requirement 19) — correlated to student/sense/
// activity/session; filterable.
//
// Round 14: cursor pagination (`before` + `nextCursor`) and an `activityType`
// filter power the per-student Activity timeline tab (rich timeline UI over
// this feed). `polish` (primary translation) is included so the timeline can
// show the pair being practised without a second round-trip. Backward
// compatible: existing callers (dashboard hover preview, monitor) keep
// working — new fields are additive.

import { NextRequest } from "next/server";
import { db, jsonOk, handleApiError, requireTeacher } from "@/lib/api-utils";

export async function GET(req: NextRequest) {
  try {
    await requireTeacher(req);
    const url = new URL(req.url);
    const studentId = url.searchParams.get("studentId") ?? "";
    const sessionId = url.searchParams.get("sessionId") ?? "";
    const type = url.searchParams.get("type") ?? "";
    const activityType = url.searchParams.get("activityType") ?? "";
    const before = url.searchParams.get("before") ?? "";
    const limit = Math.min(200, Math.max(10, Number(url.searchParams.get("limit") ?? "50")));

    // `before` is an ISO cursor from a previous page's nextCursor; an invalid
    // cursor is ignored rather than throwing a 400 — the feed just restarts.
    const beforeDate = before ? new Date(before) : null;
    const validBefore = beforeDate && !Number.isNaN(beforeDate.getTime()) ? beforeDate : null;

    const events = await db.learningEvent.findMany({
      where: {
        ...(studentId ? { studentId } : {}),
        ...(sessionId ? { sessionId } : {}),
        ...(type ? { type } : {}),
        ...(activityType ? { activityType } : {}),
        ...(validBefore ? { createdAt: { lt: validBefore } } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: limit,
      include: {
        student: { select: { id: true, name: true } },
        sense: {
          include: {
            word: { select: { lemma: true } },
            translations: { select: { polish: true, primary: true } },
          },
        },
      },
    });

    // Full page → there is very likely more; the client paginates with this
    // cursor. A short page means the end of the stream.
    const nextCursor =
      events.length === limit && events.length > 0
        ? events[events.length - 1].createdAt.toISOString()
        : null;

    return jsonOk({
      nextCursor,
      events: events.map((e) => ({
        id: e.id,
        sequence: e.sequence,
        type: e.type,
        activityType: e.activityType,
        student: e.student,
        senseId: e.senseId,
        lemma: e.sense?.word.lemma ?? null,
        polish: e.sense?.translations.find((t) => t.primary)?.polish ?? null,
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
