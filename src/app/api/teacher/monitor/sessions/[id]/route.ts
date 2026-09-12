// Live monitoring snapshot (REST fallback for reconnect resync — requirement 31).

import { NextRequest } from "next/server";
import { db, jsonOk, handleApiError, requireTeacher, ApiError } from "@/lib/api-utils";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireTeacher(req);
    const { id } = await params;
    const session = await db.activitySession.findUnique({
      where: { id },
      include: {
        student: { select: { id: true, name: true } },
        activity: { select: { title: true } },
      },
    });
    if (!session) throw new ApiError(404, "NOT_FOUND", "Session not found");
    const events = await db.learningEvent.findMany({
      where: { sessionId: id },
      orderBy: { sequence: "desc" },
      take: 15,
      include: { sense: { include: { word: { select: { lemma: true } } } } },
    });
    return jsonOk({
      session: {
        id: session.id,
        student: session.student,
        type: session.type,
        status: session.status,
        title: session.activity?.title ?? "Practice",
        startedAt: session.startedAt,
        correctCount: session.correctCount,
        incorrectCount: session.incorrectCount,
        currentIndex: session.currentIndex,
        mirrorVersion: session.mirrorVersion,
        mirror: session.progress ? JSON.parse(session.progress) : null, // sanitized projection only
      },
      recentEvents: events.reverse().map((e) => ({
        sequence: e.sequence,
        type: e.type,
        lemma: e.sense?.word.lemma ?? null,
        correct: e.correct,
        direction: e.direction,
        createdAt: e.createdAt,
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
