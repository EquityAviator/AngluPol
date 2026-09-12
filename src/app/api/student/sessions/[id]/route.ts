// Session detail (sanitized items only — answer keys never leave the server)

import { NextRequest } from "next/server";
import { db, jsonOk, handleApiError, requireStudent, ApiError, assertStudentOwnership } from "@/lib/api-utils";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireStudent(req);
    const { id } = await params;
    const session = await db.activitySession.findUnique({
      where: { id },
      include: { activity: { select: { title: true } } },
    });
    if (!session) throw new ApiError(404, "NOT_FOUND", "Session not found");
    assertStudentOwnership(session.studentId, ctx.studentId);
    return jsonOk({
      session: {
        id: session.id,
        type: session.type,
        status: session.status,
        title: session.activity?.title ?? "Practice",
        items: JSON.parse(session.items ?? "[]"), // sanitized at creation
        config: JSON.parse(session.config),
        currentIndex: session.currentIndex,
        correctCount: session.correctCount,
        incorrectCount: session.incorrectCount,
        score: session.score,
        startedAt: session.startedAt,
        endedAt: session.endedAt,
        // live-mirror projection: lets the client resume Memory/Quiz state
        progress: session.progress ? JSON.parse(session.progress) : null,
        // NOTE: answerKey is intentionally NOT returned
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireStudent(req);
    const { id } = await params;
    const session = await db.activitySession.findUnique({ where: { id } });
    if (!session) throw new ApiError(404, "NOT_FOUND", "Session not found");
    assertStudentOwnership(session.studentId, ctx.studentId);
    if (session.status === "ACTIVE" || session.status === "PAUSED") {
      await db.activitySession.update({
        where: { id },
        data: { status: "ABANDONED", endedAt: new Date() },
      });
    }
    return jsonOk({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
