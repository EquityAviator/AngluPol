// Review history (FSRS audit) — requirement 17: review history remains
// available for inspection and analytics; immutable append-only records.

import { NextRequest } from "next/server";
import { db, jsonOk, handleApiError, requireTeacher } from "@/lib/api-utils";

export async function GET(req: NextRequest) {
  try {
    await requireTeacher(req);
    const url = new URL(req.url);
    const studentId = url.searchParams.get("studentId") ?? "";
    const senseId = url.searchParams.get("senseId") ?? "";
    const limit = Math.min(200, Math.max(10, Number(url.searchParams.get("limit") ?? "50")));
    const page = Math.max(1, Number(url.searchParams.get("page") ?? "1"));

    const where = {
      ...(studentId ? { studentId } : {}),
      ...(senseId ? { senseId } : {}),
    };
    const [total, reviews] = await Promise.all([
      db.reviewLog.count({ where }),
      db.reviewLog.findMany({
        where,
        orderBy: { reviewedAt: "desc" },
        skip: (page - 1) * Math.min(100, limit),
        take: Math.min(100, limit),
      }),
    ]);
    const senseIds = [...new Set(reviews.map((r) => r.senseId))];
    const senses = senseIds.length
      ? await db.sense.findMany({
          where: { id: { in: senseIds } },
          select: { id: true, word: { select: { lemma: true } } },
        })
      : [];
    const lemmaBySense = new Map(senses.map((s) => [s.id, s.word.lemma]));
    return jsonOk({
      total,
      page,
      reviews: reviews.map((r) => ({
        id: r.id,
        studentId: r.studentId,
        senseId: r.senseId,
        lemma: lemmaBySense.get(r.senseId) ?? null,
        rating: r.rating,
        correct: r.correct,
        activityType: r.activityType,
        sessionId: r.sessionId,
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
