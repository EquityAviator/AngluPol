// Custom vocabulary sets (requirement 25) — first-class reusable collections

import { NextRequest } from "next/server";
import { z } from "zod";
import {
  db,
  jsonOk,
  handleApiError,
  parseBody,
  requireTeacher,
  enforceRateLimit,
} from "@/lib/api-utils";

export async function GET(req: NextRequest) {
  try {
    await requireTeacher(req);
    const sets = await db.vocabularySet.findMany({
      orderBy: { updatedAt: "desc" },
      include: { _count: { select: { items: true } } },
    });
    return jsonOk({
      sets: sets.map((s) => ({
        id: s.id, name: s.name, description: s.description,
        createdAt: s.createdAt, updatedAt: s.updatedAt, itemCount: s._count.items,
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

const createSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(300).optional().nullable(),
  senseIds: z.array(z.string().max(64)).max(2000).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const teacher = await requireTeacher(req);
    enforceRateLimit(req, "teacher:api");
    const body = await parseBody(req, createSchema);
    const set = await db.vocabularySet.create({
      data: {
        teacherId: teacher.teacherId,
        name: body.name,
        description: body.description ?? null,
        ...(body.senseIds?.length
          ? { items: { create: body.senseIds.map((senseId) => ({ senseId })) } }
          : {}),
      },
      include: { _count: { select: { items: true } } },
    });
    return jsonOk({ set: { id: set.id, name: set.name, description: set.description, itemCount: set._count.items } }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
