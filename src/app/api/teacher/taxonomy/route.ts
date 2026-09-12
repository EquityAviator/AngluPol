// Taxonomy tree (requirement 10) — Domain → Subcategory → Category

import { NextRequest } from "next/server";
import { db, jsonOk, handleApiError, requireTeacher } from "@/lib/api-utils";

export async function GET(req: NextRequest) {
  try {
    await requireTeacher(req);
    const url = new URL(req.url);
    const withCounts = url.searchParams.get("withCounts") === "1";

    const categories = await db.category.findMany({
      orderBy: [{ level: "asc" }, { nameEn: "asc" }],
    });

    let countMap = new Map<string, number>();
    if (withCounts) {
      const grouped = await db.senseCategory.groupBy({
        by: ["categoryId"],
        _count: { _all: true },
        where: { sense: { active: true } },
      });
      countMap = new Map(grouped.map((g) => [g.categoryId, g._count._all]));
    }

    const nodes = categories.map((c) => ({
      id: c.id,
      slug: c.slug,
      nameEn: c.nameEn,
      namePl: c.namePl,
      level: c.level,
      parentId: c.parentId,
      senseCount: countMap.get(c.id) ?? null,
    }));
    return jsonOk({ categories: nodes, total: nodes.length });
  } catch (err) {
    return handleApiError(err);
  }
}
