// Set detail / update / delete — membership handled via /items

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

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireTeacher(req);
    const { id } = await params;
    const set = await db.vocabularySet.findUnique({
      where: { id },
      include: {
        items: {
          include: {
            sense: {
              include: {
                word: { select: { lemma: true, display: true } },
                translations: { orderBy: { primary: "desc" }, take: 3 },
              },
            },
          },
          orderBy: { addedAt: "desc" },
        },
        _count: { select: { items: true } },
      },
    });
    if (!set) throw new ApiError(404, "NOT_FOUND", "Set not found");
    return jsonOk({
      set: {
        id: set.id, name: set.name, description: set.description, createdAt: set.createdAt,
        itemCount: set._count.items,
        items: set.items.map((i) => ({
          senseId: i.senseId,
          lemma: i.sense.word.lemma,
          display: i.sense.word.display,
          pos: i.sense.pos,
          cefr: i.sense.cefr,
          definition: i.sense.definition,
          polish: i.sense.translations.find((t) => t.primary)?.polish ?? i.sense.translations[0]?.polish ?? "",
          addedAt: i.addedAt,
        })),
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

const patchSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(300).nullable().optional(),
});

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireTeacher(req);
    const { id } = await params;
    const body = await parseBody(req, patchSchema);
    const set = await db.vocabularySet.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
      },
    });
    return jsonOk({ set });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireTeacher(req);
    const { id } = await params;
    // activities hold a sense-id SNAPSHOT, so deleting a set never breaks them
    await db.vocabularySet.delete({ where: { id } });
    return jsonOk({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
