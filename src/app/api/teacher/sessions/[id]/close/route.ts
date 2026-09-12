// Teacher: close a student's unfinished activity session (round 12).
//   POST /api/teacher/sessions/:id/close → status ABANDONED, endedAt = now
//
// Why: idle sessions pile up on the dashboard (resumable by design), but
// sometimes a teacher wants to sweep stale ones — e.g. after the student lost
// their link or the class period ended. Closing is safe: no events are
// deleted, the student just sees the session as finished and can start fresh.

import { NextRequest } from "next/server";
import {
  db,
  jsonOk,
  handleApiError,
  requireTeacher,
  enforceRateLimit,
  ApiError,
} from "@/lib/api-utils";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireTeacher(req);
    enforceRateLimit(req, "teacher:api");
    const { id } = await params;

    const session = await db.activitySession.findUnique({
      where: { id },
      select: { id: true, status: true, studentId: true, type: true },
    });
    if (!session) throw new ApiError(404, "NOT_FOUND", "Session not found");
    if (session.status !== "ACTIVE" && session.status !== "PAUSED") {
      throw new ApiError(409, "ALREADY_CLOSED", "This session is already finished.");
    }

    const updated = await db.activitySession.update({
      where: { id },
      data: { status: "ABANDONED", endedAt: new Date() },
      select: { id: true, status: true, endedAt: true },
    });
    return jsonOk({ ok: true, session: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
