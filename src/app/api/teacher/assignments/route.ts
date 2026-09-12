// Assignments (requirement 26) — teacher prescribes work; access links included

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
import { createActivityToken } from "@/lib/auth/student";

export async function GET(req: NextRequest) {
  try {
    await requireTeacher(req);
    const url = new URL(req.url);
    const studentId = url.searchParams.get("studentId") ?? "";
    const status = url.searchParams.get("status") ?? "";
    const where = {
      ...(studentId ? { studentId } : {}),
      ...(status ? { status } : {}),
    };
    const assignments = await db.assignment.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        student: { select: { id: true, name: true } },
        activity: { select: { id: true, title: true, type: true } },
        _count: { select: { sessions: true } },
      },
    });
    return jsonOk({
      assignments: assignments.map((a) => ({
        id: a.id,
        student: { id: a.student.id, name: a.student.name },
        activity: { id: a.activity.id, title: a.activity.title, type: a.activity.type },
        status: a.status,
        dueAt: a.dueAt,
        createdAt: a.createdAt,
        startedAt: a.startedAt,
        completedAt: a.completedAt,
        score: a.score,
        sessionCount: a._count.sessions,
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

const createSchema = z.object({
  activityId: z.string().min(1),
  studentIds: z.array(z.string().min(1)).min(1).max(30),
  dueAt: z.string().datetime().nullable().optional(),
  instructions: z.string().max(500).optional().nullable(),
  linkType: z.enum(["PERMANENT", "EXPIRING", "SINGLE_USE"]).default("PERMANENT"),
  linkExpiresInHours: z.number().int().min(1).max(24 * 90).optional(),
});

export async function POST(req: NextRequest) {
  try {
    await requireTeacher(req);
    enforceRateLimit(req, "teacher:api");
    const body = await parseBody(req, createSchema);

    const activity = await db.activity.findUnique({ where: { id: body.activityId } });
    if (!activity) throw new ApiError(404, "NOT_FOUND", "Activity not found");

    const students = await db.student.findMany({
      where: { id: { in: body.studentIds } },
      select: { id: true, name: true, active: true },
    });
    if (students.length !== body.studentIds.length) {
      throw new ApiError(422, "UNKNOWN_STUDENT", "One or more students do not exist");
    }

    const dueAt = body.dueAt ? new Date(body.dueAt) : null;
    const created: Array<Record<string, unknown>> = [];
    for (const student of students) {
      if (!student.active) {
        created.push({ studentId: student.id, studentName: student.name, error: "student is deactivated" });
        continue;
      }
      const assignment = await db.assignment.create({
        data: {
          studentId: student.id,
          activityId: activity.id,
          dueAt,
          instructions: body.instructions ?? null,
        },
      });
      const link = await createActivityToken({
        studentId: student.id,
        assignmentId: assignment.id,
        linkType: body.linkType,
        expiresInHours: body.linkExpiresInHours,
      });
      created.push({
        assignmentId: assignment.id,
        studentId: student.id,
        studentName: student.name,
        activityLinkToken: link.token, // shown once; teacher copies URL
        linkType: body.linkType,
        expiresAt: link.expiresAt,
      });
    }
    return jsonOk({ ok: true, created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
