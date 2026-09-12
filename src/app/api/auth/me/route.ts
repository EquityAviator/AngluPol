import { NextRequest } from "next/server";
import { jsonOk, handleApiError } from "@/lib/api-utils";
import { validateTeacherToken, TEACHER_COOKIE } from "@/lib/auth/teacher";

export async function GET(req: NextRequest) {
  try {
    const ctx = await validateTeacherToken(req.cookies.get(TEACHER_COOKIE)?.value);
    if (!ctx) return jsonOk({ authenticated: false });
    return jsonOk({
      authenticated: true,
      teacher: { id: ctx.teacherId, email: ctx.email, name: ctx.name, role: ctx.role },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
