// ============================================================================
// Student & activity-token authentication (requirements 14, 15)
// ----------------------------------------------------------------------------
// Students have NO passwords. The private URL token IS the credential:
//   - 32 CSPRNG bytes, base64url — unguessable (~192 bits of entropy)
//   - only SHA-256 hash persisted; raw token shown to teacher exactly once
//   - revocable & regenerable; regeneration invalidates the previous token
//   - tokens never include names/IDs; served over HTTPS in production
//   - student APIs take the token via `Authorization: Bearer <token>` so it is
//     also usable from the URL fragment (`/#/s/<token>` — fragments are not
//     sent to servers, logged, or included in Referer headers).
// ============================================================================

import { db } from "@/lib/db";
import { generateSecureToken, hashToken, tokenHint } from "./tokens";

export interface StudentAuthContext {
  studentId: string;
  name: string;
  level: string | null;
}

export async function createStudentToken(): Promise<{ token: string; hash: string; hint: string }> {
  const token = generateSecureToken(32);
  return { token, hash: hashToken(token), hint: tokenHint(token) };
}

/** Validate a bearer student token (primary private-URL token OR a minted
 *  session token from an activity link). Enforces active status. */
export async function validateStudentToken(
  token: string | undefined | null,
): Promise<StudentAuthContext | null> {
  if (!token || token.length < 20 || token.length > 200) return null;
  const hash = hashToken(token);
  const student = await db.student.findUnique({ where: { tokenHash: hash } });
  if (student && student.active && !student.tokenRevokedAt) {
    // throttle lastAccessAt writes to once per minute
    if (!student.lastAccessAt || Date.now() - student.lastAccessAt.getTime() > 60_000) {
      await db.student.update({
        where: { id: student.id },
        data: { lastAccessAt: new Date() },
      }).catch(() => undefined);
    }
    return { studentId: student.id, name: student.name, level: student.level };
  }
  // secondary session token (from activity-link bootstrap)
  const sessionToken = await db.studentSessionToken.findUnique({
    where: { tokenHash: hash },
    include: { student: true },
  });
  if (!sessionToken) return null;
  if (sessionToken.revokedAt) return null;
  if (sessionToken.expiresAt && sessionToken.expiresAt.getTime() < Date.now()) return null;
  if (!sessionToken.student.active) return null;
  return { studentId: sessionToken.student.id, name: sessionToken.student.name, level: sessionToken.student.level };
}

/** Mint a secondary, separately-revocable student session token. */
export async function createStudentSessionToken(
  studentId: string,
  label = "activity-link",
  expiresInHours = 24,
): Promise<string> {
  const token = generateSecureToken(32);
  await db.studentSessionToken.create({
    data: {
      studentId,
      tokenHash: hashToken(token),
      label,
      expiresAt: new Date(Date.now() + expiresInHours * 3600_000),
    },
  });
  return token;
}

/** Revoke all secondary session tokens for a student (used on deactivation). */
export async function revokeStudentSessionTokens(studentId: string): Promise<void> {
  await db.studentSessionToken.updateMany({
    where: { studentId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

// ---------------------------------------------------------------------------
// Activity links (PERMANENT | EXPIRING | SINGLE_USE) — requirement 15
// ---------------------------------------------------------------------------

export async function createActivityToken(opts: {
  studentId: string;
  assignmentId?: string | null;
  linkType: "PERMANENT" | "EXPIRING" | "SINGLE_USE";
  expiresInHours?: number;
}): Promise<{ token: string; hint: string; expiresAt: Date | null }> {
  const token = generateSecureToken(32);
  const expiresAt =
    opts.linkType === "EXPIRING"
      ? new Date(Date.now() + (opts.expiresInHours ?? 168) * 3600_000)
      : null;
  const row = await db.activityToken.create({
    data: {
      studentId: opts.studentId,
      assignmentId: opts.assignmentId ?? null,
      tokenHash: hashToken(token),
      tokenHint: tokenHint(token),
      linkType: opts.linkType,
      expiresAt,
    },
  });
  return { token, hint: row.tokenHint, expiresAt: row.expiresAt };
}

export interface ActivityTokenContext {
  studentId: string;
  assignmentId: string | null;
  tokenId: string;
}

/** Validate an activity link token at the SERVER boundary (never in the UI only). */
export async function validateActivityToken(
  token: string | undefined | null,
): Promise<{ ok: true; ctx: ActivityTokenContext } | { ok: false; reason: string }> {
  if (!token || token.length < 20 || token.length > 200) return { ok: false, reason: "malformed token" };
  const row = await db.activityToken.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { student: true },
  });
  if (!row) return { ok: false, reason: "unknown token" };
  if (row.revokedAt) return { ok: false, reason: "token revoked" };
  if (!row.student.active) return { ok: false, reason: "student deactivated" };
  if (row.expiresAt && row.expiresAt.getTime() < Date.now()) return { ok: false, reason: "token expired" };
  if (row.linkType === "SINGLE_USE" && row.usedAt) return { ok: false, reason: "token already used" };
  return {
    ok: true,
    ctx: { studentId: row.studentId, assignmentId: row.assignmentId, tokenId: row.id },
  };
}

/** Mark usage (single-use consumption / bookkeeping). */
export async function consumeActivityToken(tokenId: string): Promise<void> {
  const row = await db.activityToken.findUnique({ where: { id: tokenId } });
  if (!row) return;
  await db.activityToken.update({
    where: { id: tokenId },
    data: {
      usedAt: row.usedAt ?? new Date(),
      usedCount: { increment: 1 },
    },
  });
}
