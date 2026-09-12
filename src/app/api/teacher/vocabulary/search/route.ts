// Teacher vocabulary search (requirement 12) — indexed, paginated, filterable.
// Filters: q (EN/PL/definition), CEFR multi, POS, category, student-derived
// views (assigned/due/difficult per selected student), source.

import { NextRequest } from "next/server";
import { db, jsonOk, handleApiError, requireTeacher, enforceRateLimit } from "@/lib/api-utils";
import type { Prisma } from "@prisma/client";

export async function GET(req: NextRequest) {
  try {
    await requireTeacher(req);
    enforceRateLimit(req, "teacher:api");
    const url = new URL(req.url);
    const q = url.searchParams.get("q")?.trim() ?? "";
    const cefr = (url.searchParams.get("cefr") ?? "").split(",").filter(Boolean);
    const pos = (url.searchParams.get("pos") ?? "").split(",").filter(Boolean);
    const categoryId = url.searchParams.get("categoryId") ?? "";
    const studentId = url.searchParams.get("studentId") ?? "";
    const studentFilter = url.searchParams.get("studentFilter"); // assigned|due|difficult|mastered|learning
    const page = Math.max(1, Number(url.searchParams.get("page") ?? "1"));
    const pageSize = Math.min(50, Math.max(5, Number(url.searchParams.get("pageSize") ?? "20")));

    const where: Prisma.SenseWhereInput = { active: true };
    if (cefr.length) where.cefr = { in: cefr };
    if (pos.length) where.pos = { in: pos };
    if (categoryId) where.categories = { some: { categoryId } };
    if (q) {
      const ql = q.toLowerCase();
      where.OR = [
        { word: { lemma: { contains: ql } } },
        { translations: { some: { polish: { contains: q } } } },
        { definition: { contains: ql } },
      ];
    }
    // student-derived filters (student-specific properties, never global)
    if (studentId && studentFilter) {
      const stateWhere: Prisma.StudentSenseStateWhereInput = { studentId };
      if (studentFilter === "assigned") stateWhere.status = "ASSIGNED";
      else if (studentFilter === "due") {
        stateWhere.status = { notIn: ["ASSIGNED", "RETIRED"] };
        stateWhere.nextReviewAt = { lte: new Date() };
      } else if (studentFilter === "difficult") {
        stateWhere.lapses = { gte: 1 };
        stateWhere.status = { notIn: ["ASSIGNED", "RETIRED"] };
      } else if (studentFilter === "mastered") stateWhere.status = "MASTERED";
      else if (studentFilter === "learning") stateWhere.status = "LEARNING";
      where.learningStates = { some: stateWhere };
    }

    const [total, senses] = await Promise.all([
      db.sense.count({ where }),
      db.sense.findMany({
        where,
        orderBy: [{ freqRank: { sort: "asc", nulls: "last" } }, { word: { lemma: "asc" } }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          word: { select: { lemma: true, display: true } },
          translations: { orderBy: { primary: "desc" }, take: 4, select: { polish: true, primary: true } },
          categories: {
            take: 3,
            select: { isPrimary: true, category: { select: { id: true, nameEn: true, namePl: true, level: true } } },
          },
        },
      }),
    ]);

    // attach student states when a student context is selected
    let statesBySense = new Map<string, { status: string; due: boolean; nextReviewAt: string | null; stability: number | null }>();
    if (studentId && senses.length) {
      const states = await db.studentSenseState.findMany({
        where: { studentId, senseId: { in: senses.map((s) => s.id) } },
      });
      statesBySense = new Map(
        states.map((s) => [
          s.senseId,
          {
            status: s.status,
            due: !!s.nextReviewAt && s.nextReviewAt.getTime() <= Date.now() && s.status !== "RETIRED",
            nextReviewAt: s.nextReviewAt?.toISOString() ?? null,
            stability: s.stability,
          },
        ]),
      );
    }

    return jsonOk({
      total,
      page,
      pageSize,
      senses: senses.map((s) => ({
        id: s.id,
        senseKey: s.senseKey,
        lemma: s.word.lemma,
        display: s.word.display,
        pos: s.pos,
        definition: s.definition,
        cefr: s.cefr,
        cefrConfidence: s.cefrConfidence,
        freqRank: s.freqRank,
        freqBand: s.freqBand,
        isProperNoun: s.isProperNoun,
        isTechnical: s.isTechnical,
        qcStatus: s.qcStatus,
        polish: s.translations.find((t) => t.primary)?.polish ?? s.translations[0]?.polish ?? "",
        polishAll: s.translations.map((t) => t.polish),
        categories: s.categories.map((c) => ({ id: c.category.id, name: c.category.nameEn, namePl: c.category.namePl, level: c.category.level, isPrimary: c.isPrimary })),
        studentState: statesBySense.get(s.id) ?? null,
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
