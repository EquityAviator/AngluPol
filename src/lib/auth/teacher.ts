// ============================================================================
// Teacher authentication — opaque session tokens in httpOnly cookies (req 41)
// ----------------------------------------------------------------------------
// - Session token: 32 random bytes, stored as SHA-256 hash, 7-day expiry,
//   revocable (logout revokes; all-device revocation supported).
// - Cookie: httpOnly + SameSite=Lax + Secure in production.
// - CSRF defense for cookie-authenticated mutations: mutating teacher requests
//   must carry the `X-Requested-With: XMLHttpRequest` header (cannot be set
//   cross-origin without CORS preflight) — enforced in requireTeacher().
// ============================================================================

import { db } from "@/lib/db";
import { generateSecureToken, hashToken } from "./tokens";

export const TEACHER_COOKIE = "elp_teacher_session";
const SESSION_TTL_MS = 7 * 24 * 3600 * 1000;

export interface TeacherAuthContext {
  teacherId: string;
  sessionId: string;
  email: string;
  name: string;
  role: string;
}

export async function createTeacherSession(
  teacherId: string,
  meta: { userAgent?: string | null; ip?: string | null } = {},
): Promise<{ token: string; expiresAt: Date }> {
  const token = generateSecureToken(32);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.teacherSession.create({
    data: {
      teacherId,
      tokenHash: hashToken(token),
      expiresAt,
      userAgent: meta.userAgent ?? null,
      ip: meta.ip ?? null,
    },
  });
  return { token, expiresAt };
}

export async function validateTeacherToken(token: string | undefined | null): Promise<TeacherAuthContext | null> {
  if (!token) return null;
  const session = await db.teacherSession.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { teacher: { select: { id: true, email: true, name: true, role: true } } },
  });
  if (!session) return null;
  if (session.revokedAt) return null;
  if (session.expiresAt.getTime() < Date.now()) return null;
  return {
    teacherId: session.teacher.id,
    sessionId: session.id,
    email: session.teacher.email,
    name: session.teacher.name,
    role: session.teacher.role,
  };
}

export async function revokeTeacherSession(token: string): Promise<void> {
  await db.teacherSession.updateMany({
    where: { tokenHash: hashToken(token), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function revokeAllTeacherSessions(teacherId: string): Promise<void> {
  await db.teacherSession.updateMany({
    where: { teacherId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export function teacherCookieOptions(maxAgeMs = SESSION_TTL_MS) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: Math.floor(maxAgeMs / 1000),
  };
}
