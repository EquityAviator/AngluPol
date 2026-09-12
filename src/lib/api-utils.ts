// ============================================================================
// API utilities — responses, guards, validation, client IP
// ----------------------------------------------------------------------------

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { validateTeacherToken, TEACHER_COOKIE, type TeacherAuthContext } from "@/lib/auth/teacher";
import { validateStudentToken, type StudentAuthContext } from "@/lib/auth/student";
import { hit, RATE_LIMITS, type RateLimitClass } from "@/lib/security/rate-limit";

export function jsonOk<T>(data: T, init?: ResponseInit): NextResponse {
  return NextResponse.json(data as object, {
    ...init,
    headers: { "Cache-Control": "no-store", ...(init?.headers ?? {}) },
  });
}

export function jsonError(status: number, code: string, message: string, extra?: Record<string, unknown>): NextResponse {
  return NextResponse.json(
    { error: { code, message, ...extra } },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public extra?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export function handleApiError(err: unknown): NextResponse {
  if (err instanceof ApiError) return jsonError(err.status, err.code, err.message, err.extra);
  if (err instanceof z.ZodError) {
    return jsonError(422, "VALIDATION_ERROR", "Invalid input", {
      issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  console.error("[api] unhandled error:", err);
  return jsonError(500, "INTERNAL", "Internal server error");
}

export function clientIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") ?? "unknown";
}

export function enforceRateLimit(req: NextRequest, cls: RateLimitClass): void {
  const [limit, windowMs] = RATE_LIMITS[cls];
  const res = hit(`${cls}:${clientIp(req)}`, limit, windowMs);
  if (!res.allowed) {
    throw new ApiError(429, "RATE_LIMITED", `Too many requests; retry in ${res.retryAfterSec}s`, {
      retryAfterSec: res.retryAfterSec,
    });
  }
}

/** Parse + validate JSON body with a zod schema. */
export async function parseBody<T extends z.ZodTypeAny>(req: NextRequest, schema: T): Promise<z.infer<T>> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new ApiError(400, "BAD_JSON", "Request body must be valid JSON");
  }
  return schema.parse(raw);
}

// ---------------------------------------------------------------------------
// Guards
// ---------------------------------------------------------------------------

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function assertCsrfHeader(req: NextRequest): void {
  if (!MUTATING.has(req.method)) return;
  const header = req.headers.get("x-requested-with");
  if (header !== "XMLHttpRequest") {
    throw new ApiError(403, "CSRF", "Missing X-Requested-With header");
  }
}

export async function requireTeacher(req: NextRequest): Promise<TeacherAuthContext> {
  const token = req.cookies.get(TEACHER_COOKIE)?.value;
  const ctx = await validateTeacherToken(token);
  if (!ctx) throw new ApiError(401, "UNAUTHENTICATED", "Teacher authentication required");
  assertCsrfHeader(req);
  return ctx;
}

export async function requireStudent(req: NextRequest): Promise<StudentAuthContext> {
  const auth = req.headers.get("authorization");
  const token = auth?.startsWith("Bearer ") ? auth.slice(7) : null;
  const ctx = await validateStudentToken(token);
  if (!ctx) throw new ApiError(401, "UNAUTHENTICATED", "Valid student token required");
  enforceRateLimit(req, "student:api");
  return ctx;
}

/** Object-level authorization: a student session/token may only touch its own rows. */
export function assertStudentOwnership(resourceStudentId: string, ctxStudentId: string): void {
  if (resourceStudentId !== ctxStudentId) {
    throw new ApiError(403, "FORBIDDEN", "Access to another student's data is not allowed");
  }
}

export { db };
