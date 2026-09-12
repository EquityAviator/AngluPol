// Sense detail — full record incl. provenance (requirements 5, 6)

import { NextRequest } from "next/server";
import { db, jsonOk, handleApiError, requireTeacher, ApiError } from "@/lib/api-utils";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireTeacher(req);
    const { id } = await params;
    const sense = await db.sense.findUnique({
      where: { id },
      include: {
        word: true,
        translations: { orderBy: { primary: "desc" } },
        examples: true,
        categories: { include: { category: { include: { parent: true } } } },
        relationsFrom: { include: { toSense: { include: { word: { select: { lemma: true } }, translations: { take: 1, orderBy: { primary: "desc" } } } } } },
        relationsTo: { include: { fromSense: { include: { word: { select: { lemma: true } } } } } },
        _count: { select: { learningStates: true } },
      },
    });
    if (!sense) throw new ApiError(404, "NOT_FOUND", "Sense not found");
    return jsonOk({
      sense: {
        ...sense,
        relations: [
          ...sense.relationsFrom.map((r) => ({ type: r.type, dir: "out", other: { id: r.toSenseId, lemma: r.toSense.word.lemma, polish: r.toSense.translations[0]?.polish ?? null } })),
          ...sense.relationsTo.map((r) => ({ type: r.type, dir: "in", other: { id: r.fromSenseId, lemma: r.fromSense.word.lemma, polish: null } })),
        ],
      },
      learners: sense._count.learningStates,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
