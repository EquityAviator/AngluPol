// Live-mirror state persistence (requirement 35) — authoritative state is on
// the server; the realtime service only relays. Returns version to publish.

import { NextRequest } from "next/server";
import { z } from "zod";
import {
  db,
  jsonOk,
  handleApiError,
  parseBody,
  requireStudent,
  ApiError,
} from "@/lib/api-utils";
import { persistMirror } from "@/lib/core/session-service";

const bodySchema = z.object({
  state: z.record(z.string(), z.unknown()),
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireStudent(req);
    const { id } = await params;
    const session = await db.activitySession.findUnique({
      where: { id },
      select: { studentId: true },
    });
    if (!session) throw new ApiError(404, "SESSION_NOT_FOUND", "Session not found");
    if (session.studentId !== ctx.studentId) {
      throw new ApiError(403, "FORBIDDEN", "Not your session");
    }
    const { state } = await parseBody(req, bodySchema);
    const meta = await persistMirror(id, state);
    return jsonOk({ ok: true, version: meta.version, activityType: meta.activityType });
  } catch (err) {
    return handleApiError(err);
  }
}
