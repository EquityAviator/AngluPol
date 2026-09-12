// Teacher "Needs attention" feed (round 11; thresholds tunable since round 12)
// — turns the same aggregates the leaderboard/heatmap use into actionable
// coaching signals, so the dashboard answers "who needs me today?" instead of
// only "who is on top?".
//
// Signals (each student can carry several; sorted by severity, then name):
//  • STRUGGLING     — window accuracy < struggleAccuracy over ≥ struggleMinAnswers
//                     graded answers                                 (high)
//  • GONE_QUIET     — active student with no graded answers in the
//                     window AND no access in it                     (high)
//  • STREAK_AT_RISK — has a streak but has not studied today         (medium)
//  • DUE_BACKLOG    — ≥ dueBacklogMin words due right now            (medium)
//
// Thresholds come from the teacher's saved config (Settings → Coaching
// signals); defaults live in src/lib/attention-config.ts.
//
// Pure read model: teacher-only, no tokens, no answer-key material.

import { NextRequest } from "next/server";
import { db, jsonOk, handleApiError, requireTeacher } from "@/lib/api-utils";
import { getAttentionConfig } from "@/lib/attention-config";

export type AttentionSeverity = "high" | "medium";
export type AttentionKind = "STRUGGLING" | "GONE_QUIET" | "STREAK_AT_RISK" | "DUE_BACKLOG";

export interface AttentionSignal {
  kind: AttentionKind;
  severity: AttentionSeverity;
  label: string;
  detail: string;
}

export interface AttentionRow {
  studentId: string;
  name: string;
  level: string | null;
  lastAccessAt: string | null;
  signals: AttentionSignal[];
  /** Round 14 — top CEFR buckets of the due backlog; present only on rows
   *  carrying a DUE_BACKLOG signal (hover-preview composition). */
  dueComposition?: { cefr: string | null; count: number }[];
}

export interface AttentionResponse {
  generatedAt: string;
  days: number;
  thresholds: { struggleAccuracy: number; struggleMinAnswers: number; dueBacklogMin: number };
  rows: AttentionRow[];
}

const SEVERITY_ORDER: Record<AttentionSeverity, number> = { high: 0, medium: 1 };
const KIND_ORDER: Record<AttentionKind, number> = {
  STRUGGLING: 0,
  GONE_QUIET: 1,
  STREAK_AT_RISK: 2,
  DUE_BACKLOG: 3,
};

export async function GET(req: NextRequest) {
  try {
    const teacher = await requireTeacher(req);
    const thresholds = await getAttentionConfig(teacher.teacherId);
    const { struggleAccuracy: STRUGGLE_ACCURACY, struggleMinAnswers: STRUGGLE_MIN_ANSWERS, dueBacklogMin: DUE_BACKLOG_MIN } = thresholds;

    const url = new URL(req.url);
    const days = Math.min(30, Math.max(3, Number(url.searchParams.get("days") ?? 7) || 7));
    // optional single-student filter (profile "coaching signals" banner)
    const studentIdParam = url.searchParams.get("studentId") ?? "";
    const now = new Date();
    const start = new Date(now.getTime() - (days - 1) * 24 * 3600_000);
    start.setUTCHours(0, 0, 0, 0);
    const todayKey = now.toISOString().slice(0, 10);
    // Weekend grace (round 13): coaching nudges about streaks would mostly
    // punish normal weekend routines, so STREAK_AT_RISK never fires on Sat/Sun
    // (UTC). The streak counter itself is untouched — this only silences the
    // dashboard signal.
    const isWeekend = now.getUTCDay() === 0 || now.getUTCDay() === 6;

    const ids = (await db.student.findMany({
      where: { active: true },
      select: { id: true },
      take: 60,
    })).map((s) => s.id);
    const idFilter = ids.length ? ids : ["-"];

    const [students, events, dueCounts, lastEvents] = await Promise.all([
      db.student.findMany({
        where: { active: true, ...(studentIdParam ? { id: studentIdParam } : {}) },
        orderBy: { name: "asc" },
        take: 60,
        select: { id: true, name: true, level: true, streakDays: true, streakLastDay: true, lastAccessAt: true },
      }),
      // graded answers per student in the window (accuracy check)
      db.learningEvent.groupBy({
        by: ["studentId", "correct"],
        where: { studentId: { in: idFilter }, createdAt: { gte: start }, correct: { not: null } },
        _count: { _all: true },
      }),
      // due-now backlog
      db.studentSenseState.groupBy({
        by: ["studentId"],
        where: { studentId: { in: idFilter }, nextReviewAt: { lte: now }, status: { notIn: ["ASSIGNED", "RETIRED"] } },
        _count: { _all: true },
      }),
      // most recent graded answer per student (quiet detection)
      db.learningEvent.groupBy({
        by: ["studentId"],
        where: { studentId: { in: idFilter }, correct: { not: null } },
        _max: { createdAt: true },
      }),
    ]);

    const answersBy = new Map<string, { answers: number; correct: number }>();
    for (const row of events) {
      const b = answersBy.get(row.studentId) ?? { answers: 0, correct: 0 };
      b.answers += row._count._all;
      if (row.correct) b.correct += row._count._all;
      answersBy.set(row.studentId, b);
    }
    const dueBy = new Map<string, number>();
    for (const row of dueCounts) dueBy.set(row.studentId, row._count._all);
    const lastBy = new Map<string, Date>();
    for (const row of lastEvents) if (row._max.createdAt) lastBy.set(row.studentId, row._max.createdAt);

    const rows: AttentionRow[] = [];
    const backlogStudents: string[] = [];
    for (const s of students) {
      const signals: AttentionSignal[] = [];
      const a = answersBy.get(s.id) ?? { answers: 0, correct: 0 };

      if (a.answers >= STRUGGLE_MIN_ANSWERS) {
        const accuracy = Math.round((a.correct / a.answers) * 100);
        if (accuracy < STRUGGLE_ACCURACY) {
          signals.push({
            kind: "STRUGGLING",
            severity: "high",
            label: `${accuracy}% accuracy`,
            detail: `Only ${a.correct} of ${a.answers} answers correct in the last ${days} days — worth a review together.`,
          });
        }
      }

      const last = lastBy.get(s.id);
      const quietDays = last ? Math.max(0, Math.floor((now.getTime() - last.getTime()) / 86_400_000)) : null;
      if (a.answers === 0 && (quietDays === null || quietDays >= days)) {
        signals.push({
          kind: "GONE_QUIET",
          severity: "high",
          label: quietDays === null ? "never practiced" : `quiet ${quietDays}d`,
          detail:
            quietDays === null
              ? "Active student with no graded answers yet — maybe they haven't opened their link."
              : `No graded answers for ${quietDays} days — a nudge or a new assignment may re-engage them.`,
        });
      }

      if (!isWeekend && s.streakDays > 0 && s.streakLastDay !== todayKey) {
        signals.push({
          kind: "STREAK_AT_RISK",
          severity: "medium",
          label: `${s.streakDays}-day streak at risk`,
          detail: `Last studied ${s.streakLastDay ?? "never"} — studying today keeps the streak alive.`,
        });
      }

      const due = dueBy.get(s.id) ?? 0;
      if (due >= DUE_BACKLOG_MIN) {
        signals.push({
          kind: "DUE_BACKLOG",
          severity: "medium",
          label: `${due} words due`,
          detail: `${due} reviews have piled up — a short session today clears the backlog.`,
        });
        backlogStudents.push(s.id);
      }

      if (signals.length > 0) {
        signals.sort(
          (x, y) =>
            SEVERITY_ORDER[x.severity] - SEVERITY_ORDER[y.severity] || KIND_ORDER[x.kind] - KIND_ORDER[y.kind],
        );
        rows.push({ studentId: s.id, name: s.name, level: s.level, lastAccessAt: s.lastAccessAt?.toISOString() ?? null, signals });
      }
    }

    // Round 14 — due-backlog composition: for each flagged student, bucket
    // their due words by the sense's CEFR level (top 3) so the hover preview
    // can answer "what *kind* of work is piling up?". One correlated query
    // per flagged student; the feed is capped at 60 students and flags are
    // rare, so this stays well within budget.
    if (backlogStudents.length > 0) {
      const compositionBy = new Map<string, { cefr: string | null; count: number }[]>();
      for (const sid of backlogStudents) {
        const states = await db.studentSenseState.findMany({
          where: { studentId: sid, nextReviewAt: { lte: now }, status: { notIn: ["ASSIGNED", "RETIRED"] } },
          select: { sense: { select: { cefr: true } } },
        });
        const byCefr = new Map<string, number>();
        for (const st of states) {
          const key = st.sense?.cefr ?? "UNKNOWN";
          byCefr.set(key, (byCefr.get(key) ?? 0) + 1);
        }
        compositionBy.set(
          sid,
          [...byCefr.entries()]
            .map(([cefr, count]) => ({ cefr: cefr === "UNKNOWN" ? null : cefr, count }))
            .sort((a, b) => b.count - a.count)
            .slice(0, 3),
        );
      }
      for (const row of rows) {
        const comp = compositionBy.get(row.studentId);
        if (comp) row.dueComposition = comp;
      }
    }

    rows.sort((x, y) => {
      const wx = SEVERITY_ORDER[x.signals[0].severity];
      const wy = SEVERITY_ORDER[y.signals[0].severity];
      return wx - wy || x.name.localeCompare(y.name);
    });

    return jsonOk({ generatedAt: now.toISOString(), days, thresholds, rows });
  } catch (err) {
    return handleApiError(err);
  }
}
