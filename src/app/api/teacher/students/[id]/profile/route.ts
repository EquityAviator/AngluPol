// Student profile — the teacher's detailed view of one learner (requirement 28).
// Combines: state counts, due schedule, performance, difficult vocabulary,
// recent activity, CEFR & category distributions — all from the SAME core
// state/event data as the dashboard (no contradictory counts).

import { NextRequest } from "next/server";
import { db, jsonOk, handleApiError, requireTeacher, ApiError } from "@/lib/api-utils";
import { achievementStatsForStudents, achievementsView } from "@/lib/achievement-stats";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireTeacher(req);
    const { id } = await params;
    const student = await db.student.findUnique({ where: { id } });
    if (!student) throw new ApiError(404, "NOT_FOUND", "Student not found");
    const now = new Date();

    const [
      statusCounts,
      dueRows,
      difficultRows,
      recentSessions,
      recentEvents,
      assignments,
      cefrDist,
      categoryDist,
      perfByActivity,
      reviewCountTotal,
      forecastRows,
    ] = await Promise.all([
      db.studentSenseState.groupBy({
        by: ["status"],
        where: { studentId: id, status: { not: "RETIRED" } },
        _count: { _all: true },
      }),
      db.studentSenseState.findMany({
        where: { studentId: id, nextReviewAt: { lte: now }, status: { notIn: ["ASSIGNED", "RETIRED"] } },
        orderBy: { nextReviewAt: "asc" },
        take: 10,
        include: { sense: { include: { word: { select: { lemma: true } }, translations: { select: { polish: true, primary: true } } } } },
      }),
      db.studentSenseState.findMany({
        where: { studentId: id, status: { notIn: ["ASSIGNED", "RETIRED"] }, lapses: { gte: 1 } },
        orderBy: [{ lapses: "desc" }, { difficulty: "desc" }],
        take: 10,
        include: { sense: { include: { word: { select: { lemma: true } }, translations: { select: { polish: true, primary: true } } } } },
      }),
      db.activitySession.findMany({
        where: { studentId: id },
        orderBy: { startedAt: "desc" },
        take: 12,
        include: { activity: { select: { title: true } }, assignment: { select: { id: true, status: true } } },
      }),
      db.learningEvent.findMany({
        where: { studentId: id },
        orderBy: { createdAt: "desc" },
        take: 20,
        include: { sense: { include: { word: { select: { lemma: true } } } } },
      }),
      db.assignment.findMany({
        where: { studentId: id },
        orderBy: { createdAt: "desc" },
        take: 10,
        include: { activity: { select: { id: true, title: true, type: true } } },
      }),
      db.studentSenseState.findMany({
        where: { studentId: id, status: { not: "RETIRED" } },
        select: { sense: { select: { cefr: true } } },
      }),
      db.studentSenseState.findMany({
        where: { studentId: id, status: { not: "RETIRED" } },
        select: { sense: { select: { categories: { select: { category: { select: { id: true, nameEn: true, namePl: true, level: true } } } } } } },
      }),
      db.reviewLog.groupBy({
        by: ["activityType", "correct"],
        where: { studentId: id },
        _count: { _all: true },
        _avg: { elapsedMs: true },
      }),
      db.reviewLog.count({ where: { studentId: id } }),
      // 7-day review forecast: all states due within the next week (bucketed
      // by UTC day in JS — portable across SQLite/Postgres)
      db.studentSenseState.findMany({
        where: {
          studentId: id,
          nextReviewAt: { lte: new Date(now.getTime() + 7 * 24 * 3600_000) },
          status: { notIn: ["ASSIGNED", "RETIRED"] },
        },
        select: { nextReviewAt: true },
      }),
    ]);

    const counts: Record<string, number> = {};
    for (const c of statusCounts) counts[c.status] = c._count._all;

    const cefrCounts: Record<string, number> = {};
    for (const row of cefrDist) {
      const lvl = row.sense.cefr;
      cefrCounts[lvl] = (cefrCounts[lvl] ?? 0) + 1;
    }

    // category distribution: count leaf + aggregate to domain level
    const leafCounts: Record<string, { name: string; count: number }> = {};
    const domainCounts: Record<string, number> = {};
    for (const row of categoryDist) {
      const seen = new Set<string>();
      for (const sc of row.sense.categories) {
        if (seen.has(sc.category.id)) continue;
        seen.add(sc.category.id);
        const entry = leafCounts[sc.category.id] ?? { name: sc.category.nameEn, count: 0 };
        entry.count++;
        leafCounts[sc.category.id] = entry;
      }
    }
    // domain rollup: walk parents once
    const allCategories = await db.category.findMany({
      where: { level: { in: [1, 3] } },
      select: { id: true, nameEn: true, level: true, parentId: true },
    });
    const catById = new Map(allCategories.map((c) => [c.id, c]));
    const topLeaves = Object.entries(leafCounts)
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 8)
      .map(([cid, v]) => ({ id: cid, name: v.name, count: v.count }));
    for (const [cid, v] of Object.entries(leafCounts)) {
      const leaf = catById.get(cid);
      const domain = leaf?.parentId ? catById.get(leaf.parentId) : undefined;
      if (domain) domainCounts[domain.nameEn] = (domainCounts[domain.nameEn] ?? 0) + v.count;
    }
    const domains = Object.entries(domainCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([name, count]) => ({ name, count }));

    // performance per activity type
    const perf: Record<string, { correct: number; incorrect: number; avgMs: number | null }> = {};
    for (const p of perfByActivity) {
      const entry = (perf[p.activityType] ??= { correct: 0, incorrect: 0, avgMs: null });
      if (p.correct) entry.correct += p._count._all;
      else entry.incorrect += p._count._all;
      entry.avgMs = p._avg.elapsedMs != null ? Math.round(p._avg.elapsedMs) : entry.avgMs;
    }

    // 7-day due buckets (today first)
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

    // badge progress with the SAME core rules as the student's own dashboard
    const statsMap = await achievementStatsForStudents([
      { id: student.id, xp: student.xp, streakDays: student.streakDays },
    ]);
    const achievements = achievementsView(statsMap.get(student.id)!);

    return jsonOk({
      student: {
        id: student.id, name: student.name, notes: student.notes, level: student.level,
        active: student.active, lastAccessAt: student.lastAccessAt, createdAt: student.createdAt,
        tokenHint: student.tokenHint,
        xp: student.xp, streakDays: student.streakDays, streakLastDay: student.streakLastDay,
      },
      counts: {
        assigned: counts["ASSIGNED"] ?? 0,
        encountered: counts["ENCOUNTERED"] ?? 0,
        learning: counts["LEARNING"] ?? 0,
        reviewing: counts["REVIEWING"] ?? 0,
        mastered: counts["MASTERED"] ?? 0,
      },
      totalReviews: reviewCountTotal,
      forecast,
      achievements,
      due: dueRows.map((r) => ({
        senseId: r.senseId,
        lemma: r.sense.word.lemma,
        polish: r.sense.translations.find((t) => t.primary)?.polish ?? "",
        dueAt: r.nextReviewAt,
        stability: r.stability,
        difficulty: r.difficulty,
        status: r.status,
      })),
      difficult: difficultRows.map((r) => ({
        senseId: r.senseId,
        lemma: r.sense.word.lemma,
        polish: r.sense.translations.find((t) => t.primary)?.polish ?? "",
        lapses: r.lapses,
        difficulty: r.difficulty,
        streak: r.streak,
        reviewCount: r.reviewCount,
        correctCount: r.correctCount,
        status: r.status,
        stability: r.stability,
      })),
      sessions: recentSessions.map((s) => ({
        id: s.id, type: s.type, status: s.status, startedAt: s.startedAt, endedAt: s.endedAt,
        score: s.score, correctCount: s.correctCount, incorrectCount: s.incorrectCount,
        title: s.activity?.title ?? null,
      })),
      assignments,
      recentEvents: recentEvents.map((e) => ({
        id: e.id, type: e.type, activityType: e.activityType, correct: e.correct,
        lemma: e.sense?.word.lemma ?? null, createdAt: e.createdAt, responseTimeMs: e.responseTimeMs,
      })),
      distributions: {
        cefr: ["A1", "A2", "B1", "B2", "C1", "C2", "UNKNOWN"].map((k) => ({ key: k, count: cefrCounts[k] ?? 0 })),
        categories: topLeaves,
        domains,
      },
      performance: perf,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
