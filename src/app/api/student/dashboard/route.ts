// Student dashboard (requirement 30) — learner-centric hierarchy: assignments,
// available activities, due reviews, progress. Only what this student may see.

import { NextRequest } from "next/server";
import { db, jsonOk, handleApiError, requireStudent } from "@/lib/api-utils";
import { gamificationView, computeAchievements, PERFECT_ROUND_MIN_ANSWERS } from "@/lib/core/gamification";
import type { ActivityTypeValue } from "@/lib/client-types";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireStudent(req);
    const now = new Date();

    const [assignments, dueList, counts, recentSessions, student, forecastRows, eventCounts, completedSessions, activityRows] = await Promise.all([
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
      // upcoming 7-day forecast for the learner's own plan
      db.studentSenseState.findMany({
        where: {
          studentId: ctx.studentId,
          nextReviewAt: { lte: new Date(now.getTime() + 7 * 24 * 3600_000) },
          status: { notIn: ["ASSIGNED", "RETIRED"] },
        },
        select: { nextReviewAt: true },
      }),
      // achievement aggregates: graded answer totals (correct vs incorrect)
      db.learningEvent.groupBy({
        by: ["type"],
        where: { studentId: ctx.studentId, type: { in: ["ANSWER_CORRECT", "ANSWER_INCORRECT"] } },
        _count: { _all: true },
      }),
      // achievement aggregates: completed sessions for best-score tracking
      db.activitySession.findMany({
        where: { studentId: ctx.studentId, status: "COMPLETED", score: { not: null } },
        select: { score: true, correctCount: true, incorrectCount: true },
      }),
      // training mix: graded answers per activity over the last 30 days
      db.learningEvent.groupBy({
        by: ["activityType", "correct"],
        where: {
          studentId: ctx.studentId,
          createdAt: { gte: new Date(now.getTime() - 30 * 24 * 3600_000) },
          correct: { not: null },
        },
        _count: { _all: true },
      }),
    ]);

    const c: Record<string, number> = {};
    for (const row of counts) c[row.status] = row._count._all;
    const learned = (c["LEARNING"] ?? 0) + (c["REVIEWING"] ?? 0) + (c["MASTERED"] ?? 0);
    const totalActive = learned + (c["ASSIGNED"] ?? 0) + (c["ENCOUNTERED"] ?? 0);

    const forecast: { date: string; count: number }[] = [];
    {
      const buckets = new Map<string, number>();
      for (let i = 0; i < 7; i++) {
        buckets.set(new Date(now.getTime() + i * 24 * 3600_000).toISOString().slice(0, 10), 0);
      }
      for (const row of forecastRows) {
        if (!row.nextReviewAt) continue;
        const key = row.nextReviewAt.toISOString().slice(0, 10);
        if (buckets.has(key)) buckets.set(key, (buckets.get(key) ?? 0) + 1);
      }
      for (const [date, count] of buckets) forecast.push({ date, count });
    }

    // live counts for the quick-practice scope picker (prevents blind empty-scope starts)
    const scopeCounts = {
      due: dueList.length,
      assigned: (c["ASSIGNED"] ?? 0) + (c["ENCOUNTERED"] ?? 0),
      learning: (c["LEARNING"] ?? 0) + (c["REVIEWING"] ?? 0),
      all: totalActive,
    };

    // achievements — pure core function over server-aggregated stats
    const correctByType: Record<string, number> = {};
    for (const row of eventCounts) correctByType[row.type] = row._count._all;
    const correctAnswers = correctByType["ANSWER_CORRECT"] ?? 0;
    const incorrectAnswers = correctByType["ANSWER_INCORRECT"] ?? 0;
    let bestScorePct: number | null = null;
    let gradedAnswersOfBestSession = 0;
    for (const s of completedSessions) {
      const graded = s.correctCount + s.incorrectCount;
      if (graded >= PERFECT_ROUND_MIN_ANSWERS && (bestScorePct === null || (s.score ?? 0) > bestScorePct)) {
        bestScorePct = s.score;
        gradedAnswersOfBestSession = graded;
      }
    }
    const achievements = computeAchievements({
      xp: student?.xp ?? 0,
      streakDays: student?.streakDays ?? 0,
      sessionsCompleted: completedSessions.length,
      correctAnswers,
      gradedAnswers: correctAnswers + incorrectAnswers,
      wordsMet: (c["ENCOUNTERED"] ?? 0) + (c["LEARNING"] ?? 0) + (c["REVIEWING"] ?? 0) + (c["MASTERED"] ?? 0),
      masteredWords: c["MASTERED"] ?? 0,
      bestScorePct,
      gradedAnswersOfBestSession,
    });

    // training mix — per-activity accuracy for the learner ("your strongest activity")
    const mixBy = new Map<string, { answers: number; correct: number }>();
    for (const row of activityRows) {
      const b = mixBy.get(row.activityType) ?? { answers: 0, correct: 0 };
      b.answers += row._count._all;
      if (row.correct) b.correct += row._count._all;
      mixBy.set(row.activityType, b);
    }
    const byActivity: { activityType: ActivityTypeValue; answers: number; accuracy: number }[] = [...mixBy.entries()]
      .map(([activityType, b]) => ({
        activityType: activityType as ActivityTypeValue,
        answers: b.answers,
        accuracy: Math.round((b.correct / b.answers) * 100),
      }))
      .sort((a, z) => z.answers - a.answers);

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
      forecast,
      scopeCounts,
      achievements,
      byActivity,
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
