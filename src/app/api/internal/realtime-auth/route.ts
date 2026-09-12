// ============================================================================
// Internal realtime authorization — called ONLY by the realtime mini-service
// with the shared secret. Never exposed to browsers.
// ============================================================================

import { NextRequest } from "next/server";
import { z } from "zod";
import { jsonOk, handleApiError, parseBody, ApiError } from "@/lib/api-utils";
import { validateTeacherToken } from "@/lib/auth/teacher";
import { validateStudentToken } from "@/lib/auth/student";
import { db } from "@/lib/db";

const schema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("teacher"), token: z.string().min(10).max(300) }),
  z.object({ kind: z.literal("student"), token: z.string().min(10).max(300) }),
  z.object({ kind: z.literal("mirror"), token: z.string().min(10).max(300), sessionId: z.string().min(8).max(64) }),
]);

export async function POST(req: NextRequest) {
  try {
    const secret = process.env.INTERNAL_API_SECRET ?? "dev-internal-secret";
    if (req.headers.get("x-internal-secret") !== secret) {
      throw new ApiError(403, "FORBIDDEN", "Invalid internal secret");
    }
    const body = await parseBody(req, schema);

    if (body.kind === "teacher") {
      const ctx = await validateTeacherToken(body.token);
      return jsonOk(ctx ? { ok: true, teacherId: ctx.teacherId } : { ok: false });
    }
    if (body.kind === "student") {
      const ctx = await validateStudentToken(body.token);
      return jsonOk(ctx ? { ok: true, studentId: ctx.studentId } : { ok: false });
    }
    // kind === "mirror": student token must own the session
    const ctx = await validateStudentToken(body.token);
    if (!ctx) return jsonOk({ ok: false });
    const session = await db.activitySession.findUnique({
      where: { id: body.sessionId },
      select: { studentId: true, type: true },
    });
    if (!session || session.studentId !== ctx.studentId) return jsonOk({ ok: false });
    return jsonOk({ ok: true, studentId: ctx.studentId, activityType: session.type });
  } catch (err) {
    return handleApiError(err);
  }
}
