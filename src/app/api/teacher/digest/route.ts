// Weekly teacher digest (round 11; JSON preview + text-summary support since
// round 14) — one payload combining the aggregates a teacher needs for a
// weekly check-in: per-student activity in the window (answers/accuracy/
// sessions), motivation (XP/streak), the learning-state pipeline, due/forecast
// loads and badge progress. Teacher-only, like the leaderboard; contains no
// tokens or answer-key material.
//
// GET /api/teacher/digest?days=7           (3–30 clamp) → text/csv attachment.
// GET /api/teacher/digest?days=7&format=json → structured preview for the
//                                              Data view digest card.

import { NextRequest, NextResponse } from "next/server";
import { db, jsonOk, handleApiError, requireTeacher, enforceRateLimit } from "@/lib/api-utils";
import { ACHIEVEMENTS, computeAchievements } from "@/lib/core/gamification";
import { achievementStatsForStudents } from "@/lib/achievement-stats";
import { ACTIVITY_LABELS } from "@/lib/client-types";

const CSV_COLUMNS = [
  "student",
  "level",
  "active",
  "answers",
  "correct",
  "accuracy_pct",
  "sessions_completed",
  "xp",
  "streak_days",
  "studied_today",
  "assigned",
  "encountered",
  "learning",
  "reviewing",
  "mastered",
  "due_now",
  "due_next_7_days",
  "badges_unlocked",
  "badges_total",
  "strongest_activity",
  "strongest_activity_accuracy_pct",
] as const;

function csvEscape(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET(req: NextRequest) {
  try {
    await requireTeacher(req);
    enforceRateLimit(req, "export:api");

    const url = new URL(req.url);
    const days = Math.min(30, Math.max(3, Number(url.searchParams.get("days") ?? 7) || 7));
    const now = new Date();
    const start = new Date(now.getTime() - (days - 1) * 24 * 3600_000);
    start.setUTCHours(0, 0, 0, 0);
    const in7 = new Date(now.getTime() + 7 * 24 * 3600_000);
    const todayKey = now.toISOString().slice(0, 10);

    const students = await db.student.findMany({
      orderBy: { name: "asc" },
      take: 200,
      select: { id: true, name: true, level: true, active: true, xp: true, streakDays: true, streakLastDay: true },
    });
    const ids = students.map((s) => s.id);
    const idFilter = ids.length ? ids : ["-"];

    const [windowEvents, perActivityEvents, windowSessions, statusCounts, dueNowCounts, due7Counts, badgeStats] =
      await Promise.all([
        // answers + accuracy in the window
        db.learningEvent.groupBy({
          by: ["studentId", "correct"],
          where: { studentId: { in: idFilter }, createdAt: { gte: start }, correct: { not: null } },
          _count: { _all: true },
        }),
        // per-activity accuracy in the window (for "strongest activity")
        db.learningEvent.groupBy({
          by: ["studentId", "activityType", "correct"],
          where: { studentId: { in: idFilter }, createdAt: { gte: start }, correct: { not: null } },
          _count: { _all: true },
        }),
        // completed sessions in the window
        db.activitySession.groupBy({
          by: ["studentId"],
          where: { studentId: { in: idFilter }, status: "COMPLETED", startedAt: { gte: start } },
          _count: { _all: true },
        }),
        // all-time learning-state pipeline
        db.studentSenseState.groupBy({
          by: ["studentId", "status"],
          where: { studentId: { in: idFilter }, status: { not: "RETIRED" } },
          _count: { _all: true },
        }),
        // due-now load
        db.studentSenseState.groupBy({
          by: ["studentId"],
          where: { studentId: { in: idFilter }, nextReviewAt: { lte: now }, status: { notIn: ["ASSIGNED", "RETIRED"] } },
          _count: { _all: true },
        }),
        // upcoming-7-days load (due-now included, same convention as the student forecast)
        db.studentSenseState.groupBy({
          by: ["studentId"],
          where: { studentId: { in: idFilter }, nextReviewAt: { lte: in7 }, status: { notIn: ["ASSIGNED", "RETIRED"] } },
          _count: { _all: true },
        }),
        achievementStatsForStudents(students),
      ]);

    const answersBy = new Map<string, { answers: number; correct: number }>();
    for (const row of windowEvents) {
      const b = answersBy.get(row.studentId) ?? { answers: 0, correct: 0 };
      b.answers += row._count._all;
      if (row.correct) b.correct += row._count._all;
      answersBy.set(row.studentId, b);
    }

    // strongest activity = highest accuracy with at least MIN_SAMPLE graded
    // answers in the window; ties break by volume. Below the sample it stays
    // empty so the digest never implies a stat from one lucky answer.
    const MIN_SAMPLE = 3;
    const byActivityBy = new Map<string, Map<string, { answers: number; correct: number }>>();
    for (const row of perActivityEvents) {
      let m = byActivityBy.get(row.studentId);
      if (!m) {
        m = new Map();
        byActivityBy.set(row.studentId, m);
      }
      const b = m.get(row.activityType) ?? { answers: 0, correct: 0 };
      b.answers += row._count._all;
      if (row.correct) b.correct += row._count._all;
      m.set(row.activityType, b);
    }
    const strongest = (studentId: string): { label: string; accuracy: string } => {
      const m = byActivityBy.get(studentId);
      if (!m) return { label: "", accuracy: "" };
      let best: { label: string; accuracy: number; answers: number } | null = null;
      for (const [type, b] of m) {
        if (b.answers < MIN_SAMPLE) continue;
        const accuracy = Math.round((b.correct / b.answers) * 100);
        if (!best || accuracy > best.accuracy || (accuracy === best.accuracy && b.answers > best.answers)) {
          best = {
            label: ACTIVITY_LABELS[type as keyof typeof ACTIVITY_LABELS] ?? type,
            accuracy,
            answers: b.answers,
          };
        }
      }
      return best ? { label: best.label, accuracy: String(best.accuracy) } : { label: "", accuracy: "" };
    };

    const sessionsBy = new Map<string, number>();
    for (const row of windowSessions) sessionsBy.set(row.studentId, row._count._all);
    const statusBy = new Map<string, Record<string, number>>();
    for (const row of statusCounts) {
      const c = statusBy.get(row.studentId) ?? {};
      c[row.status] = row._count._all;
      statusBy.set(row.studentId, c);
    }
    const dueNowBy = new Map<string, number>();
    for (const row of dueNowCounts) dueNowBy.set(row.studentId, row._count._all);
    const due7By = new Map<string, number>();
    for (const row of due7Counts) due7By.set(row.studentId, row._count._all);
    const badgesBy = new Map<string, number>();
    for (const [studentId, stats] of badgeStats) {
      badgesBy.set(studentId, computeAchievements(stats).filter((a) => a.unlocked).length);
    }

    type DigestRow = (string | number)[];
    const digestObjects = students.map((s) => {
      const a = answersBy.get(s.id) ?? { answers: 0, correct: 0 };
      const st = statusBy.get(s.id) ?? {};
      const strong = strongest(s.id);
      return {
        name: s.name,
        level: s.level,
        active: s.active,
        answers: a.answers,
        correct: a.correct,
        accuracyPct: a.answers > 0 ? Math.round((a.correct / a.answers) * 100) : null,
        sessionsCompleted: sessionsBy.get(s.id) ?? 0,
        xp: s.xp,
        streakDays: s.streakDays,
        studiedToday: s.streakLastDay === todayKey,
        assigned: st["ASSIGNED"] ?? 0,
        encountered: st["ENCOUNTERED"] ?? 0,
        learning: st["LEARNING"] ?? 0,
        reviewing: st["REVIEWING"] ?? 0,
        mastered: st["MASTERED"] ?? 0,
        dueNow: dueNowBy.get(s.id) ?? 0,
        dueNext7Days: due7By.get(s.id) ?? 0,
        badgesUnlocked: badgesBy.get(s.id) ?? 0,
        badgesTotal: ACHIEVEMENTS.length,
        strongestActivity: strong.label || null,
        strongestActivityAccuracyPct: strong.accuracy ? Number(strong.accuracy) : null,
      };
    });

    const rows: DigestRow[] = digestObjects.map((d) => [
      d.name, d.level ?? "", d.active ? "yes" : "no", d.answers, d.correct, d.accuracyPct ?? "",
      d.sessionsCompleted, d.xp, d.streakDays, d.studiedToday ? "yes" : "no",
      d.assigned, d.encountered, d.learning, d.reviewing, d.mastered,
      d.dueNow, d.dueNext7Days, d.badgesUnlocked, d.badgesTotal,
      d.strongestActivity ?? "", d.strongestActivityAccuracyPct ?? "",
    ]);

    // class totals row — sums where sums make sense, window-weighted accuracy
    const num = (idx: number) => rows.reduce((sum, r) => sum + (r[idx] as number), 0);
    const totAnswers = num(3);
    const totals = {
      answers: totAnswers,
      correct: num(4),
      accuracyPct: totAnswers > 0 ? Math.round((num(4) / totAnswers) * 100) : null,
      sessionsCompleted: num(6),
      xp: num(7),
      assigned: num(10),
      encountered: num(11),
      learning: num(12),
      reviewing: num(13),
      mastered: num(14),
      dueNow: num(15),
      dueNext7Days: num(16),
    };

    // JSON preview (round 14) — the Data view digest card renders this as a
    // compact table and composes a copyable text summary from it.
    if (url.searchParams.get("format") === "json") {
      return jsonOk({ generatedAt: now.toISOString(), days, students: digestObjects, totals });
    }

    const totalRow: DigestRow = [
      "ALL STUDENTS",
      "",
      "",
      totals.answers,
      totals.correct,
      totals.accuracyPct ?? "",
      totals.sessionsCompleted,
      totals.xp,
      "",
      "",
      totals.assigned,
      totals.encountered,
      totals.learning,
      totals.reviewing,
      totals.mastered,
      totals.dueNow,
      totals.dueNext7Days,
      "",
      "",
      "",
      "",
    ];

    const stamp = now.toISOString().slice(0, 10);
    const lines = [
      CSV_COLUMNS.join(","),
      ...rows.map((r) => r.map(csvEscape).join(",")),
      totalRow.map(csvEscape).join(","),
    ];
    // BOM keeps Excel UTF-8-safe for Polish diacritics in student names
    return new NextResponse("\uFEFF" + lines.join("\n"), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="anglopol-digest-${days}d-${stamp}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
