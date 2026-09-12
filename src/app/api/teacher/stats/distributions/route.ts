// Global CEFR / category distributions (teacher vocabulary analytics)

import { NextRequest } from "next/server";
import { db, jsonOk, handleApiError, requireTeacher } from "@/lib/api-utils";

export async function GET(req: NextRequest) {
  try {
    await requireTeacher(req);
    const [cefrGrouped, posGrouped, categoryTop] = await Promise.all([
      db.sense.groupBy({ by: ["cefr"], where: { active: true }, _count: { _all: true } }),
      db.sense.groupBy({ by: ["pos"], where: { active: true }, _count: { _all: true } }),
      db.senseCategory.groupBy({
        by: ["categoryId"],
        where: { sense: { active: true }, category: { level: 3 } },
        _count: { _all: true },
        orderBy: { _count: { categoryId: "desc" } },
        take: 12,
      }),
    ]);
    const catIds = categoryTop.map((c) => c.categoryId);
    const cats = catIds.length
      ? await db.category.findMany({ where: { id: { in: catIds } }, select: { id: true, nameEn: true, namePl: true } })
      : [];
    const catName = new Map(cats.map((c) => [c.id, c]));

    return jsonOk({
      cefr: ["A1", "A2", "B1", "B2", "C1", "C2", "UNKNOWN"].map((k) => ({
        key: k,
        count: cefrGrouped.find((g) => g.cefr === k)?._count._all ?? 0,
      })),
      pos: posGrouped.map((g) => ({ key: g.pos, count: g._count._all })).sort((a, b) => b.count - a.count),
      categories: categoryTop.map((c) => ({
        id: c.categoryId,
        name: catName.get(c.categoryId)?.nameEn ?? c.categoryId,
        namePl: catName.get(c.categoryId)?.namePl ?? "",
        count: c._count._all,
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
