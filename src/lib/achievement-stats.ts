// ============================================================================
// Achievement stats loader (SERVER-side companion to core/gamification.ts).
// Batch-computes AchievementStats for N students with 3 bounded aggregate
// queries (events groupBy, completed-sessions select, status groupBy) —
// shared by the students list, the student profile and any future teacher
// surface so every badge count shown to a teacher matches the student's own.
// ============================================================================

import { db } from "@/lib/db";
import {
  computeAchievements,
  PERFECT_ROUND_MIN_ANSWERS,
  type AchievementStats,
  type AchievementView,
} from "@/lib/core/gamification";

export async function achievementStatsForStudents(
  students: { id: string; xp: number; streakDays: number }[],
): Promise<Map<string, AchievementStats>> {
  const ids = students.map((s) => s.id);
  const map = new Map<string, AchievementStats>();
  if (ids.length === 0) return map;

  const [eventCounts, completedSessions, statusCounts] = await Promise.all([
    db.learningEvent.groupBy({
      by: ["studentId", "type"],
      where: { studentId: { in: ids }, type: { in: ["ANSWER_CORRECT", "ANSWER_INCORRECT"] } },
      _count: { _all: true },
    }),
    db.activitySession.findMany({
      where: { studentId: { in: ids }, status: "COMPLETED", score: { not: null } },
      select: { studentId: true, score: true, correctCount: true, incorrectCount: true },
    }),
    db.studentSenseState.groupBy({
      by: ["studentId", "status"],
      where: { studentId: { in: ids }, status: { not: "RETIRED" } },
      _count: { _all: true },
    }),
  ]);

  const correctByStudent = new Map<string, { correct: number; incorrect: number }>();
  for (const row of eventCounts) {
    const b = correctByStudent.get(row.studentId) ?? { correct: 0, incorrect: 0 };
    if (row.type === "ANSWER_CORRECT") b.correct += row._count._all;
    else b.incorrect += row._count._all;
    correctByStudent.set(row.studentId, b);
  }

  const statusByStudent = new Map<string, Record<string, number>>();
  for (const row of statusCounts) {
    const c = statusByStudent.get(row.studentId) ?? {};
    c[row.status] = row._count._all;
    statusByStudent.set(row.studentId, c);
  }

  // best qualifying session (≥ PERFECT_ROUND_MIN_ANSWERS graded answers) + completed counts per student
  const bestByStudent = new Map<string, { score: number; graded: number }>();
  const completedCountByStudent = new Map<string, number>();
  for (const s of completedSessions) {
    completedCountByStudent.set(s.studentId, (completedCountByStudent.get(s.studentId) ?? 0) + 1);
    const graded = s.correctCount + s.incorrectCount;
    if (graded < PERFECT_ROUND_MIN_ANSWERS) continue;
    const score = s.score ?? 0;
    const best = bestByStudent.get(s.studentId);
    if (!best || score > best.score) bestByStudent.set(s.studentId, { score, graded });
  }

  for (const s of students) {
    const ev = correctByStudent.get(s.id) ?? { correct: 0, incorrect: 0 };
    const st = statusByStudent.get(s.id) ?? {};
    const best = bestByStudent.get(s.id);
    map.set(s.id, {
      xp: s.xp,
      streakDays: s.streakDays,
      sessionsCompleted: completedCountByStudent.get(s.id) ?? 0,
      correctAnswers: ev.correct,
      gradedAnswers: ev.correct + ev.incorrect,
      wordsMet: (st["ENCOUNTERED"] ?? 0) + (st["LEARNING"] ?? 0) + (st["REVIEWING"] ?? 0) + (st["MASTERED"] ?? 0),
      masteredWords: st["MASTERED"] ?? 0,
      bestScorePct: best ? best.score : null,
      gradedAnswersOfBestSession: best ? best.graded : 0,
    });
  }
  return map;
}

/** Full badge view list for one student (unlocked flags included). */
export function achievementsView(stats: AchievementStats): AchievementView[] {
  return computeAchievements(stats);
}
