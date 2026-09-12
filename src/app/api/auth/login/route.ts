import { NextRequest } from "next/server";
import { z } from "zod";
import {
  db,
  jsonOk,
  handleApiError,
  parseBody,
  enforceRateLimit,
  clientIp,
  ApiError,
} from "@/lib/api-utils";
import { verifyPassword } from "@/lib/auth/password";
import { createTeacherSession, TEACHER_COOKIE, teacherCookieOptions } from "@/lib/auth/teacher";

const loginSchema = z.object({
  email: z.string().email().max(200),
  password: z.string().min(1).max(200),
});

export async function POST(req: NextRequest) {
  try {
    enforceRateLimit(req, "auth:login");
    const { email, password } = await parseBody(req, loginSchema);

    const teacher = await db.teacher.findUnique({ where: { email: email.toLowerCase() } });
    // constant-shape response to avoid user enumeration
    if (!teacher || !(await verifyPassword(password, teacher.passwordHash))) {
      throw new ApiError(401, "BAD_CREDENTIALS", "Invalid email or password");
    }

    const { token } = await createTeacherSession(teacher.id, {
      userAgent: req.headers.get("user-agent"),
      ip: clientIp(req),
    });

    const res = jsonOk({ ok: true, teacher: { id: teacher.id, email: teacher.email, name: teacher.name, role: teacher.role } });
    res.cookies.set(TEACHER_COOKIE, token, teacherCookieOptions());
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
