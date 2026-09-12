// Class activity heatmap (teacher dashboard) — answers per student per day,
// aggregated server-side from learning events. No raw events leave the server.

import { NextRequest } from "next/server";
import { db, jsonOk, handleApiError, requireTeacher } from "@/lib/api-utils";

export async function GET(req: NextRequest) {
  try {
    await requireTeacher(req);

    const url = new URL(req.url);
    const days = Math.min(30, Math.max(3, Number(url.searchParams.get("days") ?? 7) || 7));
    const now = new Date();

    // UTC-day buckets (same convention as the student forecast)
    const dayKeys: string[] = [];
    for (let i = days - 1; i >= 0; i--) {
      dayKeys.push(new Date(now.getTime() - i * 24 * 3600_000).toISOString().slice(0, 10));
    }
    const start = new Date(`${dayKeys[0]}T00:00:00.000Z`);

    const [students, events] = await Promise.all([
      db.student.findMany({
        where: { active: true },
        orderBy: { name: "asc" },
        take: 60,
        select: { id: true, name: true },
      }),
      db.learningEvent.findMany({
        where: { createdAt: { gte: start }, correct: { not: null } },
        select: { studentId: true, createdAt: true, correct: true, activityType: true },
      }),
    ]);

    // studentId → dayKey → { count, correct }
    const byStudent = new Map<string, Map<string, { count: number; correct: number }>>();
    for (const e of events) {
      const key = e.createdAt.toISOString().slice(0, 10);
      if (!dayKeys.includes(key)) continue;
      let daysMap = byStudent.get(e.studentId);
      if (!daysMap) {
        daysMap = new Map();
        byStudent.set(e.studentId, daysMap);
      }
      const bucket = daysMap.get(key) ?? { count: 0, correct: 0 };
      bucket.count += 1;
      if (e.correct) bucket.correct += 1;
      daysMap.set(key, bucket);
    }

    const rows = students.map((s) => {
      const daysMap = byStudent.get(s.id);
      const cells = dayKeys.map((day) => {
        const b = daysMap?.get(day);
        return {
          date: day,
          count: b?.count ?? 0,
          correct: b?.count ? Math.round((b.correct / b.count) * 100) : null,
        };
      });
      return {
        id: s.id,
        name: s.name,
        total: cells.reduce((sum, c) => sum + c.count, 0),
        days: cells,
      };
    });

    // per-activity totals for the same window (accuracy strip under the heatmap)
    const byActivity = new Map<string, { answers: number; correct: number }>();
    for (const e of events) {
      if (!dayKeys.includes(e.createdAt.toISOString().slice(0, 10))) continue;
      const b = byActivity.get(e.activityType) ?? { answers: 0, correct: 0 };
      b.answers += 1;
      if (e.correct) b.correct += 1;
      byActivity.set(e.activityType, b);
    }
    const activityRows = [...byActivity.entries()]
      .map(([activityType, b]) => ({
        activityType,
        answers: b.answers,
        accuracy: Math.round((b.correct / b.answers) * 100),
      }))
      .sort((a, z) => z.answers - a.answers);

    return jsonOk({ days: dayKeys, students: rows, byActivity: activityRows });
  } catch (err) {
    return handleApiError(err);
  }
}
