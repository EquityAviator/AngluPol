// Activity-link validation (requirement 15) — public endpoint, rate-limited.
// Permanent / expiring / single-use links behave differently at this boundary.

import { NextRequest } from "next/server";
import { z } from "zod";
import { db, jsonOk, handleApiError, parseBody, enforceRateLimit } from "@/lib/api-utils";
import { validateActivityToken, consumeActivityToken } from "@/lib/auth/student";

const bodySchema = z.object({
  token: z.string().min(10).max(300),
  consume: z.boolean().optional(), // single-use consumption happens on explicit start
});

export async function POST(req: NextRequest) {
  try {
    enforceRateLimit(req, "student:token");
    const { token, consume } = await parseBody(req, bodySchema);
    const result = await validateActivityToken(token);
    if (!result.ok) {
      return jsonOk({ ok: false, reason: result.reason }, { status: 200 }); // reasons are user-safe
    }
    const [assignment, student] = await Promise.all([
      result.ctx.assignmentId
        ? db.assignment.findUnique({
            where: { id: result.ctx.assignmentId },
            include: { activity: { select: { title: true, type: true } } },
          })
        : Promise.resolve(null),
      db.student.findUnique({ where: { id: result.ctx.studentId }, select: { name: true } }),
    ]);
    if (consume && result.ctx.assignmentId) {
      await consumeActivityToken(result.ctx.tokenId);
    }
    return jsonOk({
      ok: true,
      studentName: student?.name ?? null,
      linkType: (await db.activityToken.findUnique({ where: { id: result.ctx.tokenId } }))?.linkType ?? null,
      assignment: assignment
        ? {
            id: assignment.id,
            title: assignment.activity.title,
            type: assignment.activity.type,
            status: assignment.status,
            dueAt: assignment.dueAt,
          }
        : null,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
