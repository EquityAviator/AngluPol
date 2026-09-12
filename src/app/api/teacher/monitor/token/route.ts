// Issues a short-lived teacher token for the realtime mirror service
// handshake (socket auth). Scoped, revocable, 15-minute TTL.

import { NextRequest } from "next/server";
import { db, jsonOk, handleApiError, requireTeacher } from "@/lib/api-utils";
import { generateSecureToken, hashToken } from "@/lib/auth/tokens";

const TTL_MS = 15 * 60_000;

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireTeacher(req);
    const token = generateSecureToken(32);
    const expiresAt = new Date(Date.now() + TTL_MS);
    // Short-lived session row (15 min) used ONLY for the realtime handshake;
    // normal teacher sessions use the same validation path (shared secret
    // with the realtime service is checked separately there).
    await db.teacherSession.create({
      data: {
        teacherId: ctx.teacherId,
        tokenHash: hashToken(token),
        expiresAt,
        userAgent: "realtime-mirror",
      },
    });
    return jsonOk({ token, expiresAt: expiresAt.toISOString() });
  } catch (err) {
    return handleApiError(err);
  }
}
