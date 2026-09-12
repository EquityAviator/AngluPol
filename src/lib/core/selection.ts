// ============================================================================
// Vocabulary Selection Service — shared by ALL activity types (requirement 24)
// ----------------------------------------------------------------------------
// Teachers can build activities from:
//   MANUAL          – individually picked senses
//   SET             – a custom vocabulary set
//   FILTERS         – CEFR / category / POS / free-text search
//   STUDENT_ASSIGNED– senses already assigned to the student
//   STUDENT_DUE     – senses with a due review for the student
//   STUDENT_DIFFICULT – hardest senses for the student (low streak/lapses)
// STUDENT_* sources REQUIRE a student context (documented pitfall: due/difficult
// have no meaning without a student).
// ============================================================================

import type { Prisma, PrismaClient } from "@prisma/client";

type Db = Prisma.TransactionClient | PrismaClient;

export type SelectionSource =
  | { kind: "MANUAL"; senseIds: string[] }
  | { kind: "SET"; setId: string }
  | {
      kind: "FILTERS";
      cefr?: string[];
      categoryIds?: string[];
      categoryId?: string; // includes descendants
      pos?: string[];
      search?: string;
      excludeProperNouns?: boolean;
    }
  | { kind: "STUDENT_ASSIGNED" }
  | { kind: "STUDENT_DUE" }
  | { kind: "STUDENT_DIFFICULT" };

export interface SelectionResult {
  senseIds: string[];
  totalAvailable: number;
  warnings: string[];
}

const ACTIVE_SENSE = { active: true, qcStatus: { not: "FLAGGED" } };

async function descendantCategoryIds(db: Db, categoryId: string): Promise<string[]> {
  const all = await db.category.findMany({ select: { id: true, parentId: true } });
  const byParent = new Map<string, string[]>();
  for (const c of all) {
    if (!c.parentId) continue;
    byParent.set(c.parentId, [...(byParent.get(c.parentId) ?? []), c.id]);
  }
  const out: string[] = [categoryId];
  const queue = [categoryId];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const child of byParent.get(cur) ?? []) {
      out.push(child);
      queue.push(child);
    }
  }
  return out;
}

export async function resolveSelection(
  db: Db,
  source: SelectionSource,
  opts: { studentId?: string; limit?: number } = {},
): Promise<SelectionResult> {
  const limit = Math.min(Math.max(opts.limit ?? 500, 1), 1000);
  const warnings: string[] = [];
  const baseWhere: Prisma.SenseWhereInput = { ...ACTIVE_SENSE };

  let ids: string[] = [];
  let totalAvailable = 0;

  switch (source.kind) {
    case "MANUAL": {
      const senses = await db.sense.findMany({
        where: { id: { in: source.senseIds.slice(0, 1000) }, ...ACTIVE_SENSE },
        select: { id: true },
        orderBy: { createdAt: "asc" },
      });
      ids = senses.map((s) => s.id);
      totalAvailable = ids.length;
      break;
    }
    case "SET": {
      const items = await db.vocabularySetItem.findMany({
        where: { setId: source.setId, sense: ACTIVE_SENSE },
        select: { senseId: true },
      });
      ids = items.map((i) => i.senseId);
      totalAvailable = ids.length;
      break;
    }
    case "FILTERS": {
      const where: Prisma.SenseWhereInput = { ...baseWhere };
      if (source.cefr?.length) where.cefr = { in: source.cefr };
      if (source.pos?.length) where.pos = { in: source.pos };
      if (source.excludeProperNouns) where.isProperNoun = false;
      if (source.categoryId || source.categoryIds?.length) {
        let catIds = source.categoryIds ?? [];
        if (source.categoryId) {
          catIds = [...catIds, ...(await descendantCategoryIds(db, source.categoryId))];
        }
        where.categories = { some: { categoryId: { in: catIds } } };
      }
      if (source.search) {
        const q = source.search.trim().toLowerCase();
        where.OR = [
          { word: { lemma: { contains: q } } },
          { translations: { some: { polish: { contains: source.search.trim() } } } },
          { definition: { contains: q } },
        ];
      }
      totalAvailable = await db.sense.count({ where });
      const senses = await db.sense.findMany({
        where,
        select: { id: true },
        orderBy: [{ freqRank: { sort: "asc", nulls: "last" } as Prisma.SortOrderInput } as Prisma.SenseOrderByWithRelationInput],
        take: limit,
      });
      ids = senses.map((s) => s.id);
      break;
    }
    case "STUDENT_ASSIGNED": {
      if (!opts.studentId) throw new Error("student context required for STUDENT_ASSIGNED");
      const rows = await db.studentSenseState.findMany({
        where: {
          studentId: opts.studentId,
          status: { not: "RETIRED" },
          sense: ACTIVE_SENSE,
        },
        select: { senseId: true },
      });
      ids = rows.map((r) => r.senseId);
      totalAvailable = ids.length;
      break;
    }
    case "STUDENT_DUE": {
      if (!opts.studentId) throw new Error("student context required for STUDENT_DUE");
      const rows = await db.studentSenseState.findMany({
        where: {
          studentId: opts.studentId,
          status: { notIn: ["ASSIGNED", "RETIRED"] },
          nextReviewAt: { lte: new Date() },
          sense: ACTIVE_SENSE,
        },
        select: { senseId: true },
        orderBy: { nextReviewAt: "asc" },
      });
      ids = rows.map((r) => r.senseId);
      totalAvailable = ids.length;
      break;
    }
    case "STUDENT_DIFFICULT": {
      if (!opts.studentId) throw new Error("student context required for STUDENT_DIFFICULT");
      const rows = await db.studentSenseState.findMany({
        where: {
          studentId: opts.studentId,
          status: { notIn: ["ASSIGNED", "RETIRED"] },
          sense: ACTIVE_SENSE,
        },
        select: { senseId: true, lapses: true, streak: true, difficulty: true, reviewCount: true },
        orderBy: [{ lapses: "desc" }, { difficulty: "desc" }],
        take: Math.min(limit * 2, 200),
      });
      const scored = rows
        .filter((r) => r.reviewCount >= 2)
        .sort((a, b) => {
          const sa = a.lapses * 2 + (a.difficulty ?? 5) - a.streak;
          const sb = b.lapses * 2 + (b.difficulty ?? 5) - b.streak;
          return sb - sa;
        })
        .slice(0, limit);
      ids = scored.map((r) => r.senseId);
      totalAvailable = scored.length;
      break;
    }
  }

  const unique = [...new Set(ids)];
  if (unique.length === 0) warnings.push("selection produced no senses");
  return { senseIds: unique, totalAvailable, warnings };
}
