// Live monitoring (requirements 31-35): list active sessions.

import { NextRequest } from "next/server";
import { db, jsonOk, handleApiError, requireTeacher } from "@/lib/api-utils";

export async function GET(req: NextRequest) {
  try {
    await requireTeacher(req);
    const sessions = await db.activitySession.findMany({
      where: { status: { in: ["ACTIVE", "PAUSED"] } },
      orderBy: { startedAt: "desc" },
      include: {
        student: { select: { id: true, name: true, active: true } },
        assignment: { select: { id: true } },
        activity: { select: { title: true } },
      },
    });
    return jsonOk({
      sessions: sessions.map((s) => ({
        id: s.id,
        student: { id: s.student.id, name: s.student.name, active: s.student.active },
        type: s.type,
        status: s.status,
        title: s.activity?.title ?? "Practice",
        startedAt: s.startedAt,
        currentIndex: s.currentIndex,
        correctCount: s.correctCount,
        incorrectCount: s.incorrectCount,
        mirrorVersion: s.mirrorVersion,
        hasMirror: !!s.progress,
        lastUpdate: s.updatedAt,
      })),
      serverTime: new Date().toISOString(),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
