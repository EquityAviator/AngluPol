// Teacher: single-student operations (requirement 13) — get / update / deactivate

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

async function getStudent(id: string) {
  const student = await db.student.findUnique({ where: { id } });
  if (!student) throw new ApiError(404, "NOT_FOUND", "Student not found");
  return student;
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireTeacher(req);
    const { id } = await params;
    const student = await getStudent(id);
    const [counts, dueCount, activeSessions, assignmentCount] = await Promise.all([
      db.studentSenseState.groupBy({
        by: ["status"],
        where: { studentId: id, status: { not: "RETIRED" } },
        _count: { _all: true },
      }),
      db.studentSenseState.count({
        where: { studentId: id, nextReviewAt: { lte: new Date() }, status: { notIn: ["ASSIGNED", "RETIRED"] } },
      }),
      db.activitySession.findMany({
        where: { studentId: id, status: { in: ["ACTIVE", "PAUSED"] } },
        orderBy: { startedAt: "desc" },
      }),
      db.assignment.count({ where: { studentId: id } }),
    ]);
    const counts2: Record<string, number> = {};
    for (const c of counts) counts2[c.status] = c._count._all;
    return jsonOk({
      student: {
        id: student.id, name: student.name, notes: student.notes, level: student.level,
        active: student.active, tokenHint: student.tokenHint, tokenCreatedAt: student.tokenCreatedAt,
        tokenRevokedAt: student.tokenRevokedAt, deactivatedAt: student.deactivatedAt,
        lastAccessAt: student.lastAccessAt, createdAt: student.createdAt,
        xp: student.xp, streakDays: student.streakDays, streakLastDay: student.streakLastDay,
      },
      counts: {
        assigned: counts2["ASSIGNED"] ?? 0,
        encountered: counts2["ENCOUNTERED"] ?? 0,
        learning: counts2["LEARNING"] ?? 0,
        reviewing: counts2["REVIEWING"] ?? 0,
        mastered: counts2["MASTERED"] ?? 0,
      },
      dueCount,
      activeSessions,
      assignmentCount,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

const patchSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  level: z.string().trim().max(8).nullable().optional(),
});

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireTeacher(req);
    const { id } = await params;
    await getStudent(id);
    const body = await parseBody(req, patchSchema);
    const student = await db.student.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.notes !== undefined ? { notes: body.notes } : {}),
        ...(body.level !== undefined ? { level: body.level } : {}),
      },
    });
    return jsonOk({ student });
  } catch (err) {
    return handleApiError(err);
  }
}

// POST = lifecycle action (soft deactivation preserves history — requirement 13)
const actionSchema = z.object({
  action: z.enum(["ACTIVATE", "DEACTIVATE"]),
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireTeacher(req);
    const { id } = await params;
    await getStudent(id);
    const { action } = await parseBody(req, actionSchema);
    const student = await db.student.update({
      where: { id },
      data:
        action === "ACTIVATE"
          ? { active: true, deactivatedAt: null } // reactivation preserves all history
          : { active: false, deactivatedAt: new Date() },
    });
    // deactivating a student also blocks live sessions
    if (action === "DEACTIVATE") {
      await db.activitySession.updateMany({
        where: { studentId: id, status: { in: ["ACTIVE", "PAUSED"] } },
        data: { status: "ABANDONED", endedAt: new Date() },
      });
    }
    return jsonOk({ student });
  } catch (err) {
    return handleApiError(err);
  }
}
