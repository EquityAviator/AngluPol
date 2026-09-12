// Teacher: student lifecycle management (requirement 13) — list + create

import { NextRequest } from "next/server";
import { z } from "zod";
import {
  db,
  jsonOk,
  handleApiError,
  parseBody,
  requireTeacher,
  enforceRateLimit,
  ApiError,
} from "@/lib/api-utils";
import { createStudentToken } from "@/lib/auth/student";
import { achievementStatsForStudents } from "@/lib/achievement-stats";
import { computeAchievements } from "@/lib/core/gamification";

export async function GET(req: NextRequest) {
  try {
    await requireTeacher(req);
    enforceRateLimit(req, "teacher:api");
    const url = new URL(req.url);
    const q = url.searchParams.get("q")?.trim() ?? "";
    const status = url.searchParams.get("status"); // active | inactive | all
    const page = Math.max(1, Number(url.searchParams.get("page") ?? "1"));
    const pageSize = Math.min(50, Math.max(5, Number(url.searchParams.get("pageSize") ?? "20")));

    const where = {
      ...(q ? { name: { contains: q } } : {}),
      ...(status === "active" ? { active: true } : status === "inactive" ? { active: false } : {}),
    };

    const [total, students] = await Promise.all([
      db.student.count({ where }),
      db.student.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true, name: true, notes: true, level: true, active: true,
          tokenHint: true, tokenCreatedAt: true, tokenRevokedAt: true,
          deactivatedAt: true, lastAccessAt: true, createdAt: true,
          xp: true, streakDays: true, streakLastDay: true,
        },
      }),
    ]);

    // per-student aggregates from the SAME source used by dashboards (req 27)
    const ids = students.map((s) => s.id);
    const statusCounts = ids.length
      ? await db.studentSenseState.groupBy({
          by: ["studentId", "status"],
          where: { studentId: { in: ids }, status: { not: "RETIRED" } },
          _count: { _all: true },
        })
      : [];
    const dueCounts = ids.length
      ? await db.studentSenseState.groupBy({
          by: ["studentId"],
          where: { studentId: { in: ids }, nextReviewAt: { lte: new Date() }, status: { notIn: ["ASSIGNED", "RETIRED"] } },
          _count: { _all: true },
        })
      : [];
    const activeSessions = ids.length
      ? await db.activitySession.findMany({
          where: { studentId: { in: ids }, status: { in: ["ACTIVE", "PAUSED"] } },
          select: { studentId: true, type: true, startedAt: true },
        })
      : [];

    // badge counts use the SAME core rules as the student's own dashboard
    const badgeStats = await achievementStatsForStudents(
      students.map((s) => ({ id: s.id, xp: s.xp, streakDays: s.streakDays })),
    );

    const enriched = students.map((s) => {
      const counts: Record<string, number> = {};
      for (const c of statusCounts) {
        if (c.studentId === s.id) counts[c.status] = c._count._all;
      }
      const stats = badgeStats.get(s.id);
      const badgeViews = stats ? computeAchievements(stats) : [];
      return {
        ...s,
        counts: {
          assigned: counts["ASSIGNED"] ?? 0,
          encountered: counts["ENCOUNTERED"] ?? 0,
          learning: counts["LEARNING"] ?? 0,
          reviewing: counts["REVIEWING"] ?? 0,
          mastered: counts["MASTERED"] ?? 0,
        },
        dueCount: dueCounts.find((d) => d.studentId === s.id)?._count._all ?? 0,
        activeSession: activeSessions.find((a) => a.studentId === s.id) ?? null,
        badges: {
          unlocked: badgeViews.filter((b) => b.unlocked).length,
          total: badgeViews.length,
        },
      };
    });

    return jsonOk({ students: enriched, total, page, pageSize });
  } catch (err) {
    return handleApiError(err);
  }
}

const createSchema = z.object({
  name: z.string().trim().min(1).max(80),
  notes: z.string().trim().max(500).optional().nullable(),
  level: z.string().trim().max(8).optional().nullable(),
});

export async function POST(req: NextRequest) {
  try {
    await requireTeacher(req);
    enforceRateLimit(req, "teacher:api");
    const body = await parseBody(req, createSchema);

    const { token, hash, hint } = await createStudentToken();
    const student = await db.student.create({
      data: {
        name: body.name,
        notes: body.notes ?? null,
        level: body.level ?? null,
        tokenHash: hash,
        tokenHint: hint,
      },
    });
    // raw token returned exactly once — teacher copies the private URL now
    return jsonOk({ student, privateToken: token }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
