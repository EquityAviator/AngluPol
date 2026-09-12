// Student dashboard (requirement 30) — learner-centric hierarchy: assignments,
// available activities, due reviews, progress. Only what this student may see.

import { NextRequest } from "next/server";
import { db, jsonOk, handleApiError, requireStudent } from "@/lib/api-utils";
import { gamificationView } from "@/lib/core/gamification";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireStudent(req);
    const now = new Date();

    const [assignments, dueList, counts, recentSessions, student] = await Promise.all([
      db.assignment.findMany({
        where: { studentId: ctx.studentId, status: { in: ["ASSIGNED", "IN_PROGRESS"] } },
        orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
        include: { activity: { select: { id: true, title: true, type: true, config: true } } },
      }),
      db.studentSenseState.findMany({
        where: { studentId: ctx.studentId, nextReviewAt: { lte: now }, status: { notIn: ["ASSIGNED", "RETIRED"] } },
        orderBy: { nextReviewAt: "asc" },
        select: { senseId: true, nextReviewAt: true },
      }),
      db.studentSenseState.groupBy({
        by: ["status"],
        where: { studentId: ctx.studentId, status: { not: "RETIRED" } },
        _count: { _all: true },
      }),
      db.activitySession.findMany({
        where: { studentId: ctx.studentId },
        orderBy: { startedAt: "desc" },
        take: 5,
      }),
      db.student.findUnique({
        where: { id: ctx.studentId },
        select: { xp: true, streakDays: true, streakLastDay: true },
      }),
    ]);

    const c: Record<string, number> = {};
    for (const row of counts) c[row.status] = row._count._all;
    const learned = (c["LEARNING"] ?? 0) + (c["REVIEWING"] ?? 0) + (c["MASTERED"] ?? 0);
    const totalActive = learned + (c["ASSIGNED"] ?? 0) + (c["ENCOUNTERED"] ?? 0);

    return jsonOk({
      student: { id: ctx.studentId, name: ctx.name },
      gamification: gamificationView(student?.xp ?? 0, student?.streakDays ?? 0, student?.streakLastDay ?? null, now),
      assignments: assignments.map((a) => ({
        id: a.id,
        title: a.activity.title,
        type: a.activity.type,
        status: a.status,
        dueAt: a.dueAt,
        activityId: a.activity.id,
      })),
      dueCount: dueList.length,
      nextDueAt: dueList[0]?.nextReviewAt ?? null,
      progress: {
        assigned: c["ASSIGNED"] ?? 0,
        encountered: c["ENCOUNTERED"] ?? 0,
        learning: c["LEARNING"] ?? 0,
        reviewing: c["REVIEWING"] ?? 0,
        mastered: c["MASTERED"] ?? 0,
        totalActive,
        masteredPct: totalActive > 0 ? Math.round(((c["MASTERED"] ?? 0) / totalActive) * 100) : 0,
      },
      recentSessions: recentSessions.map((s) => ({
        id: s.id, type: s.type, status: s.status, startedAt: s.startedAt, score: s.score,
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
