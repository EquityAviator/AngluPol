import { NextRequest } from "next/server";
import { z } from "zod";
import { jsonOk, handleApiError, parseBody, requireStudent } from "@/lib/api-utils";
import { completeSession } from "@/lib/core/session-service";

const bodySchema = z.object({
  score: z.number().min(0).max(100).optional(),
  finalMirror: z.record(z.string(), z.unknown()).nullable().optional(),
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireStudent(req);
    const { id } = await params;
    const body = await parseBody(req, bodySchema);
    const result = await completeSession(id, ctx.studentId, {
      score: body.score,
      finalMirror: body.finalMirror ?? null,
    });
    return jsonOk({
      ok: true,
      alreadyCompleted: result.alreadyCompleted,
      score: result.session.score,
      correctCount: result.session.correctCount,
      incorrectCount: result.session.incorrectCount,
      // gamification award (null when the session was already completed)
      award: result.award,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
