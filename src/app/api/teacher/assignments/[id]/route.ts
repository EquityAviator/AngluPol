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

const patchSchema = z.object({
  action: z.enum(["CANCEL", "REOPEN", "EXTEND"]),
  dueAt: z.string().datetime().nullable().optional(),
});

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireTeacher(req);
    const { id } = await params;
    const assignment = await db.assignment.findUnique({ where: { id } });
    if (!assignment) throw new ApiError(404, "NOT_FOUND", "Assignment not found");
    const body = await parseBody(req, patchSchema);

    switch (body.action) {
      case "CANCEL":
        await db.assignment.update({ where: { id }, data: { status: "CANCELLED" } });
        await db.activityToken.updateMany({
          where: { assignmentId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        break;
      case "REOPEN":
        await db.assignment.update({ where: { id }, data: { status: "ASSIGNED", completedAt: null } });
        break;
      case "EXTEND":
        await db.assignment.update({
          where: { id },
          data: { dueAt: body.dueAt ? new Date(body.dueAt) : null },
        });
        break;
    }
    const updated = await db.assignment.findUnique({ where: { id } });
    return jsonOk({ assignment: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
