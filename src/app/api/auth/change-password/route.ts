import { NextRequest } from "next/server";
import { z } from "zod";
import {
  db,
  jsonOk,
  handleApiError,
  parseBody,
  requireTeacher,
  ApiError,
} from "@/lib/api-utils";
import { hashPassword, verifyPassword, passwordPolicyError } from "@/lib/auth/password";

const schema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(10).max(128),
});

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireTeacher(req);
    const { currentPassword, newPassword } = await parseBody(req, schema);

    const policyError = passwordPolicyError(newPassword);
    if (policyError) throw new ApiError(422, "WEAK_PASSWORD", policyError);

    const teacher = await db.teacher.findUnique({ where: { id: ctx.teacherId } });
    if (!teacher || !(await verifyPassword(currentPassword, teacher.passwordHash))) {
      throw new ApiError(401, "BAD_CREDENTIALS", "Current password is incorrect");
    }
    await db.teacher.update({
      where: { id: teacher.id },
      data: { passwordHash: await hashPassword(newPassword) },
    });
    return jsonOk({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
