// Teacher-only class leaderboard (privacy-gated: never exposed to students).
// Ranks active students by graded answers in the window; accuracy, XP,
// streak and completed sessions provide the tie-breaking context.

import { NextRequest } from "next/server";
import { db, jsonOk, handleApiError, requireTeacher } from "@/lib/api-utils";

export async function GET(req: NextRequest) {
  try {
    await requireTeacher(req);

    const url = new URL(req.url);
    const days = Math.min(30, Math.max(3, Number(url.searchParams.get("days") ?? 7) || 7));
    const now = new Date();
    const start = new Date(now.getTime() - (days - 1) * 24 * 3600_000);
    start.setUTCHours(0, 0, 0, 0);

    const ids = (await db.student.findMany({
      where: { active: true },
      select: { id: true },
      take: 60,
    })).map((s) => s.id);
    const idFilter = ids.length ? ids : ["-"];

    const [students, events, sessions] = await Promise.all([
      db.student.findMany({
        where: { active: true },
        orderBy: { name: "asc" },
        take: 60,
        select: { id: true, name: true, level: true, xp: true, streakDays: true, streakLastDay: true },
      }),
      db.learningEvent.groupBy({
        by: ["studentId", "correct"],
        where: { createdAt: { gte: start }, correct: { not: null }, studentId: { in: idFilter } },
        _count: { _all: true },
      }),
      db.activitySession.groupBy({
        by: ["studentId"],
        where: { studentId: { in: idFilter }, status: "COMPLETED", startedAt: { gte: start } },
        _count: { _all: true },
      }),
    ]);

    const answersByStudent = new Map<string, { answers: number; correct: number }>();
    for (const row of events) {
      const b = answersByStudent.get(row.studentId) ?? { answers: 0, correct: 0 };
      b.answers += row._count._all;
      if (row.correct) b.correct += row._count._all;
      answersByStudent.set(row.studentId, b);
    }
    const sessionsByStudent = new Map<string, number>();
    for (const row of sessions) sessionsByStudent.set(row.studentId, row._count._all);

    const rows = students
      .map((s) => {
        const a = answersByStudent.get(s.id) ?? { answers: 0, correct: 0 };
        return {
          studentId: s.id,
          name: s.name,
          level: s.level,
          xp: s.xp,
          streakDays: s.streakDays,
          studiedToday: s.streakLastDay === now.toISOString().slice(0, 10),
          answers: a.answers,
          accuracy: a.answers > 0 ? Math.round((a.correct / a.answers) * 100) : null,
          sessionsCompleted: sessionsByStudent.get(s.id) ?? 0,
        };
      })
      .sort((x, y) => y.answers - x.answers || (y.accuracy ?? -1) - (x.accuracy ?? -1) || y.xp - x.xp);

    return jsonOk({ days, generatedAt: now.toISOString(), rows });
  } catch (err) {
    return handleApiError(err);
  }
}
