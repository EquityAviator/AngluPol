// Teacher: student private-URL token lifecycle (requirement 14)
//   POST { action: "REGENERATE" } → new token, old token invalidated
//   POST { action: "REVOKE" }     → token stops granting access

import { NextRequest } from "next/server";
import { z } from "zod";
import {
  db,
  jsonOk,
  handleApiError,
  parseBody,
  requireTeacher,
  enforceRateLimit,
  ApiError,
} from "@/lib/api-utils";
import { createStudentToken } from "@/lib/auth/student";

const schema = z.object({ action: z.enum(["REGENERATE", "REVOKE"]) });

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireTeacher(req);
    enforceRateLimit(req, "teacher:api");
    const { id } = await params;
    const student = await db.student.findUnique({ where: { id } });
    if (!student) throw new ApiError(404, "NOT_FOUND", "Student not found");
    const { action } = await parseBody(req, schema);

    if (action === "REVOKE") {
      const updated = await db.student.update({
        where: { id },
        data: { tokenRevokedAt: new Date() },
      });
      return jsonOk({ ok: true, student: { id: updated.id, tokenRevokedAt: updated.tokenRevokedAt } });
    }

    // REGENERATE: replaces hash atomically → previous URL stops working immediately
    const { token, hash, hint } = await createStudentToken();
    const updated = await db.student.update({
      where: { id },
      data: {
        tokenHash: hash,
        tokenHint: hint,
        tokenCreatedAt: new Date(),
        tokenRevokedAt: null,
      },
    });
    return jsonOk({
      ok: true,
      student: { id: updated.id, tokenHint: updated.tokenHint, tokenCreatedAt: updated.tokenCreatedAt },
      privateToken: token, // shown exactly once
    });
  } catch (err) {
    return handleApiError(err);
  }
}
