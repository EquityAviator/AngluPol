// Teacher dashboard overview (requirement 27) — server-side aggregation only;
// raw events never shipped to the browser.

import { NextRequest } from "next/server";
import { db, jsonOk, handleApiError, requireTeacher } from "@/lib/api-utils";

export async function GET(req: NextRequest) {
  try {
    await requireTeacher(req);
    const now = new Date();
    const dayAgo = new Date(now.getTime() - 24 * 3600_000);
    const weekAgo = new Date(now.getTime() - 7 * 24 * 3600_000);

    const [studentTotal, activeStudents, statusCounts, dueToday, activeSessions, events24h, assignments, vocabStats] =
      await Promise.all([
        db.student.count({}),
        db.student.count({ where: { active: true, lastAccessAt: { gte: weekAgo } } }),
        db.studentSenseState.groupBy({
          by: ["status"],
          where: { status: { not: "RETIRED" } },
          _count: { _all: true },
        }),
        db.studentSenseState.count({
          where: { nextReviewAt: { lte: now }, status: { notIn: ["ASSIGNED", "RETIRED"] } },
        }),
        db.activitySession.findMany({
          where: { status: { in: ["ACTIVE", "PAUSED"] } },
          orderBy: { startedAt: "desc" },
          take: 20,
          include: { student: { select: { id: true, name: true } } },
        }),
        db.learningEvent.findMany({
          where: { createdAt: { gte: dayAgo } },
          orderBy: { createdAt: "desc" },
          take: 15,
          include: {
            student: { select: { id: true, name: true } },
            sense: { include: { word: { select: { lemma: true } } } },
          },
        }),
        db.assignment.groupBy({ by: ["status"], _count: { _all: true } }),
        Promise.all([db.sense.count({ where: { active: true } }), db.word.count(), db.activitySession.count()]),
      ]);

    const counts: Record<string, number> = {};
    for (const c of statusCounts) counts[c.status] = c._count._all;

    const assignmentCounts: Record<string, number> = {};
    for (const a of assignments) assignmentCounts[a.status] = a._count._all;

    // events per activity type (24h) — for a small activity-performance strip
    const eventsByType = await db.learningEvent.groupBy({
      by: ["type"],
      where: { createdAt: { gte: dayAgo }, correct: { not: null } },
      _count: { _all: true },
    });
    const byType = new Map(eventsByType.map((e) => [e.type, e._count._all]));
    const correct24h = (byType.get("ANSWER_CORRECT") ?? 0) + (byType.get("MATCH_FOUND") ?? 0);
    const incorrect24h = (byType.get("ANSWER_INCORRECT") ?? 0) + (byType.get("MATCH_FAILED") ?? 0);
    const totalAnswers24h = correct24h + incorrect24h;

    return jsonOk({
      students: { total: studentTotal, activeLastWeek: activeStudents },
      learningStates: {
        assigned: counts["ASSIGNED"] ?? 0,
        encountered: counts["ENCOUNTERED"] ?? 0,
        learning: counts["LEARNING"] ?? 0,
        reviewing: counts["REVIEWING"] ?? 0,
        mastered: counts["MASTERED"] ?? 0,
      },
      dueToday,
      assignments: assignmentCounts,
      activity: {
        answers24h: totalAnswers24h,
        accuracy24h: totalAnswers24h > 0 ? Math.round((correct24h / totalAnswers24h) * 1000) / 10 : null,
      },
      vocabulary: { activeSenses: vocabStats[0], words: vocabStats[1], totalSessions: vocabStats[2] },
      activeSessions: activeSessions.map((s) => ({
        id: s.id,
        studentId: s.studentId,
        studentName: s.student.name,
        type: s.type,
        status: s.status,
        startedAt: s.startedAt,
        updatedAt: s.updatedAt,
        correctCount: s.correctCount,
        incorrectCount: s.incorrectCount,
        mirrorVersion: s.mirrorVersion,
      })),
      recentEvents: events24h.map((e) => ({
        id: e.id,
        type: e.type,
        activityType: e.activityType,
        studentName: e.student.name,
        studentId: e.studentId,
        lemma: e.sense?.word.lemma ?? null,
        correct: e.correct,
        createdAt: e.createdAt,
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
