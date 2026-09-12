// Student token validation (requirement 14) — the private URL token is the
// credential. Returns only THIS student's minimal context.

import { NextRequest } from "next/server";
import { db, jsonOk, handleApiError, requireStudent } from "@/lib/api-utils";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireStudent(req);
    const [dueCount, activeAssignments, counts] = await Promise.all([
      db.studentSenseState.count({
        where: { studentId: ctx.studentId, nextReviewAt: { lte: new Date() }, status: { notIn: ["ASSIGNED", "RETIRED"] } },
      }),
      db.assignment.count({ where: { studentId: ctx.studentId, status: { in: ["ASSIGNED", "IN_PROGRESS"] } } }),
      db.studentSenseState.groupBy({
        by: ["status"],
        where: { studentId: ctx.studentId, status: { not: "RETIRED" } },
        _count: { _all: true },
      }),
    ]);
    const c: Record<string, number> = {};
    for (const row of counts) c[row.status] = row._count._all;
    return jsonOk({
      student: { id: ctx.studentId, name: ctx.name },
      dueCount,
      activeAssignments,
      progress: {
        learning: c["LEARNING"] ?? 0,
        reviewing: c["REVIEWING"] ?? 0,
        mastered: c["MASTERED"] ?? 0,
        totalActive: (c["ASSIGNED"] ?? 0) + (c["ENCOUNTERED"] ?? 0) + (c["LEARNING"] ?? 0) + (c["REVIEWING"] ?? 0) + (c["MASTERED"] ?? 0),
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
