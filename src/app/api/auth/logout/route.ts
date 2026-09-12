import { NextRequest } from "next/server";
import { jsonOk, handleApiError } from "@/lib/api-utils";
import { revokeTeacherSession, TEACHER_COOKIE } from "@/lib/auth/teacher";

export async function POST(req: NextRequest) {
  try {
    const token = req.cookies.get(TEACHER_COOKIE)?.value;
    if (token) await revokeTeacherSession(token);
    const res = jsonOk({ ok: true });
    res.cookies.set(TEACHER_COOKIE, "", { path: "/", maxAge: 0 });
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
