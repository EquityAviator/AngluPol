import { NextRequest } from "next/server";
import { z } from "zod";
import { jsonOk, handleApiError, parseBody, requireStudent } from "@/lib/api-utils";
import { pauseSession } from "@/lib/core/session-service";

const bodySchema = z.object({ paused: z.boolean() });

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireStudent(req);
    const { id } = await params;
    const { paused } = await parseBody(req, bodySchema);
    const session = await pauseSession(id, ctx.studentId, paused);
    return jsonOk({ status: session.status });
  } catch (err) {
    return handleApiError(err);
  }
}
