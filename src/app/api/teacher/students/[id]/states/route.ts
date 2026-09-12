// Teacher: per-student learning-state controls (requirement 29)
//   GET  — paginated states with filters (status, due, difficult, search, cefr, category)
//   POST — bulk commands: ASSIGN, REMOVE, MARK_KNOWN, MARK_UNKNOWN, FORCE_LEARNING,
//          FORCE_REVIEW, RESET_PROGRESS, OVERRIDE_STATUS
// Manual overrides affect ONLY this student's records — never master vocabulary.

import { NextRequest } from "next/server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import {
  db,
  jsonOk,
  handleApiError,
  parseBody,
  requireTeacher,
  enforceRateLimit,
  ApiError,
} from "@/lib/api-utils";
import { toStateDTO, LearningStatus } from "@/lib/core/learning-state";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireTeacher(req);
    const { id } = await params;
    const url = new URL(req.url);
    const filter = url.searchParams.get("filter"); // all|due|difficult|learning|mastered|...
    const q = url.searchParams.get("q")?.trim().toLowerCase() ?? "";
    const cefr = url.searchParams.get("cefr") ?? "";
    const categoryId = url.searchParams.get("categoryId") ?? "";
    const page = Math.max(1, Number(url.searchParams.get("page") ?? "1"));
    const pageSize = Math.min(100, Math.max(10, Number(url.searchParams.get("pageSize") ?? "25")));

    const where: Prisma.StudentSenseStateWhereInput = { studentId: id };
    if (filter === "due") {
      where.nextReviewAt = { lte: new Date() };
      where.status = { notIn: ["ASSIGNED", "RETIRED"] };
    } else if (filter === "difficult") {
      where.status = { notIn: ["ASSIGNED", "RETIRED"] };
      where.lapses = { gte: 1 };
    } else if (filter && ["ASSIGNED", "ENCOUNTERED", "LEARNING", "REVIEWING", "MASTERED", "RETIRED"].includes(filter)) {
      where.status = filter;
    }
    if (cefr) where.sense = { ...((where.sense as object) ?? {}), cefr };
    if (categoryId) {
      where.sense = {
        ...((where.sense as object) ?? {}),
        categories: { some: { categoryId } },
      };
    }
    if (q) {
      where.sense = {
        ...((where.sense as object) ?? {}),
        OR: [
          { word: { lemma: { contains: q } } },
          { translations: { some: { polish: { contains: q } } } },
        ],
      };
    }

    const [total, rows] = await Promise.all([
      db.studentSenseState.count({ where }),
      db.studentSenseState.findMany({
        where,
        orderBy: [{ nextReviewAt: { sort: "asc", nulls: "last" } }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          sense: {
            include: {
              word: { select: { lemma: true, display: true } },
              translations: { select: { polish: true, primary: true } },
            },
          },
        },
      }),
    ]);

    return jsonOk({
      total,
      page,
      pageSize,
      states: rows.map((r) => ({
        ...toStateDTO(r),
        sense: {
          id: r.sense.id,
          lemma: r.sense.word.lemma,
          display: r.sense.word.display,
          pos: r.sense.pos,
          cefr: r.sense.cefr,
          definition: r.sense.definition,
          polish: r.sense.translations.find((t) => t.primary)?.polish ?? r.sense.translations[0]?.polish ?? "",
        },
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

const bulkSchema = z.object({
  action: z.enum([
    "ASSIGN",
    "REMOVE",
    "MARK_KNOWN",
    "MARK_UNKNOWN",
    "FORCE_LEARNING",
    "FORCE_REVIEW",
    "RESET_PROGRESS",
    "OVERRIDE_STATUS",
  ]),
  senseIds: z.array(z.string().min(1).max(64)).min(1).max(500),
  status: z.enum(["ASSIGNED", "ENCOUNTERED", "LEARNING", "REVIEWING", "MASTERED"]).optional(),
  note: z.string().max(200).optional(),
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireTeacher(req);
    enforceRateLimit(req, "teacher:api");
    const { id } = await params;
    const student = await db.student.findUnique({ where: { id } });
    if (!student) throw new ApiError(404, "NOT_FOUND", "Student not found");
    const body = await parseBody(req, bulkSchema);

    let affected = 0;
    await db.$transaction(async (tx) => {
      for (const senseId of body.senseIds) {
        const existing = await tx.studentSenseState.findUnique({
          where: { studentId_senseId: { studentId: id, senseId } },
        });
        switch (body.action) {
          case "ASSIGN": {
            if (existing) {
              if (existing.status === "RETIRED") {
                await tx.studentSenseState.update({
                  where: { id: existing.id },
                  data: { status: LearningStatus.ASSIGNED, assignedAt: new Date(), lastModifiedBy: "TEACHER", manualOverride: true, updatedAt: new Date() },
                });
                affected++;
              }
            } else {
              await tx.studentSenseState.create({
                data: { studentId: id, senseId, status: LearningStatus.ASSIGNED, assignedAt: new Date(), lastModifiedBy: "TEACHER", manualOverride: true },
              });
              affected++;
            }
            break;
          }
          case "REMOVE": {
            if (existing && existing.status !== "RETIRED") {
              await tx.studentSenseState.update({
                where: { id: existing.id },
                data: { status: LearningStatus.RETIRED, manualOverride: true, lastModifiedBy: "TEACHER", overrideNote: body.note ?? "removed by teacher", updatedAt: new Date() },
              });
              affected++;
            }
            break;
          }
          case "MARK_KNOWN": {
            const data = {
              status: LearningStatus.MASTERED,
              manualOverride: true,
              lastModifiedBy: "TEACHER" as const,
              overrideNote: body.note ?? "marked known",
              updatedAt: new Date(),
              ...(existing ? {} : { studentId: id, senseId }),
              streak: Math.max(existing?.streak ?? 0, 3),
              firstLearnedAt: existing?.firstLearnedAt ?? new Date(),
            };
            await (existing ? tx.studentSenseState.update({ where: { id: existing.id }, data }) : tx.studentSenseState.create({ data: data as never }));
            affected++;
            break;
          }
          case "MARK_UNKNOWN": {
            const data = {
              status: LearningStatus.LEARNING,
              manualOverride: true,
              lastModifiedBy: "TEACHER" as const,
              overrideNote: body.note ?? "marked unknown",
              updatedAt: new Date(),
              stability: 0.5,
              nextReviewAt: new Date(),
              streak: 0,
              ...(existing ? {} : { studentId: id, senseId }),
            };
            await (existing ? tx.studentSenseState.update({ where: { id: existing.id }, data }) : tx.studentSenseState.create({ data: data as never }));
            affected++;
            break;
          }
          case "FORCE_LEARNING": {
            const data = {
              status: LearningStatus.LEARNING,
              fsrsState: "LEARNING",
              manualOverride: true,
              lastModifiedBy: "TEACHER" as const,
              overrideNote: body.note ?? "forced to learning",
              nextReviewAt: new Date(),
              updatedAt: new Date(),
              ...(existing ? {} : { studentId: id, senseId }),
            };
            await (existing ? tx.studentSenseState.update({ where: { id: existing.id }, data }) : tx.studentSenseState.create({ data: data as never }));
            affected++;
            break;
          }
          case "FORCE_REVIEW": {
            const data = {
              status: LearningStatus.REVIEWING,
              fsrsState: "REVIEW",
              manualOverride: true,
              lastModifiedBy: "TEACHER" as const,
              overrideNote: body.note ?? "forced to reviewing",
              stability: Math.max(existing?.stability ?? 1, 1),
              nextReviewAt: new Date(),
              updatedAt: new Date(),
              ...(existing ? {} : { studentId: id, senseId }),
            };
            await (existing ? tx.studentSenseState.update({ where: { id: existing.id }, data }) : tx.studentSenseState.create({ data: data as never }));
            affected++;
            break;
          }
          case "RESET_PROGRESS": {
            const data = {
              status: LearningStatus.ASSIGNED,
              fsrsState: "NEW",
              difficulty: null,
              stability: null,
              retrievability: null,
              lastReviewAt: null,
              nextReviewAt: null,
              learningStep: 0,
              lapses: 0,
              reps: 0,
              reviewCount: 0,
              correctCount: 0,
              incorrectCount: 0,
              streak: 0,
              firstLearnedAt: null,
              manualOverride: true,
              lastModifiedBy: "TEACHER" as const,
              overrideNote: body.note ?? "progress reset",
              updatedAt: new Date(),
              ...(existing ? {} : { studentId: id, senseId }),
            };
            await (existing ? tx.studentSenseState.update({ where: { id: existing.id }, data }) : tx.studentSenseState.create({ data: data as never }));
            // reset removes review history? No — review history is append-only audit; reset affects scheduling only.
            affected++;
            break;
          }
          case "OVERRIDE_STATUS": {
            if (!body.status) throw new ApiError(422, "MISSING_STATUS", "status required for OVERRIDE_STATUS");
            const data = {
              status: body.status,
              manualOverride: true,
              lastModifiedBy: "TEACHER" as const,
              overrideNote: body.note ?? `overridden to ${body.status}`,
              updatedAt: new Date(),
              ...(existing ? {} : { studentId: id, senseId }),
            };
            await (existing ? tx.studentSenseState.update({ where: { id: existing.id }, data }) : tx.studentSenseState.create({ data: data as never }));
            affected++;
            break;
          }
        }
      }
    });

    return jsonOk({ ok: true, affected, action: body.action });
  } catch (err) {
    return handleApiError(err);
  }
}
