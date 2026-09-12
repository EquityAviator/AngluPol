import { NextRequest } from "next/server";
import { z } from "zod";
import {
  db,
  jsonOk,
  handleApiError,
  parseBody,
  requireTeacher,
  ApiError,
} from "@/lib/api-utils";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireTeacher(req);
    const { id } = await params;
    const activity = await db.activity.findUnique({
      where: { id },
      include: {
        assignments: {
          orderBy: { createdAt: "desc" },
          include: { student: { select: { id: true, name: true } } },
        },
        sessions: { orderBy: { startedAt: "desc" }, take: 10 },
      },
    });
    if (!activity) throw new ApiError(404, "NOT_FOUND", "Activity not found");
    return jsonOk({
      activity: {
        id: activity.id, type: activity.type, title: activity.title,
        config: JSON.parse(activity.config),
        senseCount: JSON.parse(activity.senseIds).length,
        createdAt: activity.createdAt,
        assignments: activity.assignments.map((a) => ({
          id: a.id, status: a.status, studentId: a.studentId, studentName: a.student.name,
          dueAt: a.dueAt, createdAt: a.createdAt, completedAt: a.completedAt, score: a.score,
        })),
        recentSessions: activity.sessions.map((s) => ({
          id: s.id, studentId: s.studentId, type: s.type, status: s.status,
          startedAt: s.startedAt, score: s.score,
        })),
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

const patchSchema = z.object({ title: z.string().trim().min(1).max(120).optional() });

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireTeacher(req);
    const { id } = await params;
    const body = await parseBody(req, patchSchema);
    const activity = await db.activity.update({
      where: { id },
      data: body.title !== undefined ? { title: body.title } : {},
    });
    return jsonOk({ activity: { id: activity.id, title: activity.title } });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireTeacher(req);
    const { id } = await params;
    // guard: refuse when unfinished assignments reference the activity (req 26 pitfall)
    const unfinished = await db.assignment.count({
      where: { activityId: id, status: { in: ["ASSIGNED", "IN_PROGRESS"] } },
    });
    if (unfinished > 0) {
      throw new ApiError(409, "HAS_ACTIVE_ASSIGNMENTS", `This activity has ${unfinished} unfinished assignment(s). Cancel them first.`);
    }
    await db.activity.delete({ where: { id } });
    return jsonOk({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
