// Student word list ("My Words") — learner-centric view of their own states.

import { NextRequest } from "next/server";
import { db, jsonOk, handleApiError, requireStudent } from "@/lib/api-utils";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireStudent(req);
    const url = new URL(req.url);
    const status = url.searchParams.get("status") ?? "";
    const filter = url.searchParams.get("filter"); // due | difficult
    const q = url.searchParams.get("q")?.trim().toLowerCase() ?? "";
    const limit = Math.min(200, Math.max(10, Number(url.searchParams.get("limit") ?? "100")));

    const where: Record<string, unknown> = { studentId: ctx.studentId };
    if (status && ["ASSIGNED", "ENCOUNTERED", "LEARNING", "REVIEWING", "MASTERED"].includes(status)) {
      where.status = status;
    } else {
      where.status = { not: "RETIRED" };
    }
    if (filter === "due") {
      where.nextReviewAt = { lte: new Date() };
      where.status = { notIn: ["ASSIGNED", "RETIRED"] };
    } else if (filter === "difficult") {
      where.lapses = { gte: 1 };
      where.status = { notIn: ["ASSIGNED", "RETIRED"] };
    }
    if (q) {
      where.sense = {
        OR: [
          { word: { lemma: { contains: q } } },
          { translations: { some: { polish: { contains: q } } } },
        ],
      };
    }

    const rows = await db.studentSenseState.findMany({
       
      where: where as any,
      orderBy: [{ nextReviewAt: { sort: "asc", nulls: "last" } }],
      take: limit,
      include: {
        sense: {
          include: {
            word: { select: { lemma: true, display: true } },
            translations: { orderBy: { primary: "desc" }, take: 2 },
          },
        },
      },
    });

    return jsonOk({
      words: rows.map((r) => ({
        senseId: r.senseId,
        lemma: r.sense.word.lemma,
        display: r.sense.word.display,
        pos: r.sense.pos,
        cefr: r.sense.cefr,
        polish: r.sense.translations.find((t) => t.primary)?.polish ?? r.sense.translations[0]?.polish ?? "",
        definition: r.sense.definition,
        status: r.status,
        due: !!r.nextReviewAt && r.nextReviewAt.getTime() <= Date.now() && r.status !== "RETIRED",
        nextReviewAt: r.nextReviewAt?.toISOString() ?? null,
        streak: r.streak,
        lapses: r.lapses,
        stability: r.stability,
        manualOverride: r.manualOverride,
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
