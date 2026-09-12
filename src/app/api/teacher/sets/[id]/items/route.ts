// Set membership management (requirement 25)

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

const addSchema = z.object({
  senseIds: z.array(z.string().min(1).max(64)).min(1).max(500),
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireTeacher(req);
    const { id } = await params;
    const set = await db.vocabularySet.findUnique({ where: { id } });
    if (!set) throw new ApiError(404, "NOT_FOUND", "Set not found");
    const { senseIds } = await parseBody(req, addSchema);
    // skip existing members; skip unknown senses
    const valid = await db.sense.findMany({ where: { id: { in: senseIds } }, select: { id: true } });
    const existing = await db.vocabularySetItem.findMany({
      where: { setId: id, senseId: { in: valid.map((v) => v.id) } },
      select: { senseId: true },
    });
    const existingSet = new Set(existing.map((e) => e.senseId));
    const toAdd = valid.filter((v) => !existingSet.has(v.id));
    await db.vocabularySetItem.createMany({
      data: toAdd.map((v) => ({ setId: id, senseId: v.id })),
    });
    await db.vocabularySet.update({ where: { id }, data: { updatedAt: new Date() } });
    return jsonOk({ added: toAdd.length, skipped: senseIds.length - toAdd.length });
  } catch (err) {
    return handleApiError(err);
  }
}

const removeSchema = z.object({
  senseIds: z.array(z.string().min(1).max(64)).min(1).max(500),
});

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireTeacher(req);
    const { id } = await params;
    const { senseIds } = await parseBody(req, removeSchema);
    const result = await db.vocabularySetItem.deleteMany({
      where: { setId: id, senseId: { in: senseIds } },
    });
    return jsonOk({ removed: result.count });
  } catch (err) {
    return handleApiError(err);
  }
}
