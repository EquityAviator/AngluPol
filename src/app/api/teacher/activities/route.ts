// Activity creation & listing (requirement 24) — shared selection abstraction

import { NextRequest } from "next/server";
import { z } from "zod";
import {
  db,
  jsonOk,
  handleApiError,
  parseBody,
  requireTeacher,
  enforceRateLimit,
  ApiError,
} from "@/lib/api-utils";
import { listActivityModules, getActivityModule, normalizeConfig } from "@/lib/activities/registry";
import { resolveSelection, type SelectionSource } from "@/lib/core/selection";

export async function GET(req: NextRequest) {
  try {
    await requireTeacher(req);
    const activities = await db.activity.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        teacher: { select: { name: true } },
        _count: { select: { assignments: true, sessions: true } },
      },
      take: 100,
    });
    return jsonOk({
      modules: listActivityModules().map((m) => ({
        type: m.type,
        displayName: m.displayName,
        description: m.description,
        usesDirection: m.usesDirection,
        minSenses: m.minSenses,
      })),
      activities: activities.map((a) => ({
        id: a.id, type: a.type, title: a.title,
        config: JSON.parse(a.config),
        senseCount: JSON.parse(a.senseIds).length,
        teacherName: a.teacher.name,
        createdAt: a.createdAt,
        assignmentCount: a._count.assignments,
        sessionCount: a._count.sessions,
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

const sourceSchema: z.ZodType<SelectionSource> = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("MANUAL"), senseIds: z.array(z.string()).min(1).max(500) }),
  z.object({ kind: z.literal("SET"), setId: z.string() }),
  z.object({
    kind: z.literal("FILTERS"),
    cefr: z.array(z.enum(["A1", "A2", "B1", "B2", "C1", "C2"])).optional(),
    categoryIds: z.array(z.string()).optional(),
    categoryId: z.string().optional(),
    pos: z.array(z.string()).optional(),
    search: z.string().max(100).optional(),
    excludeProperNouns: z.boolean().optional(),
  }),
  z.object({ kind: z.literal("STUDENT_ASSIGNED"), studentId: z.string() }),
  z.object({ kind: z.literal("STUDENT_DUE"), studentId: z.string() }),
  z.object({ kind: z.literal("STUDENT_DIFFICULT"), studentId: z.string() }),
]);

const createSchema = z.object({
  type: z.enum(["FLASHCARDS", "MEMORY", "QUIZ", "FILL_BLANK"]),
  title: z.string().trim().min(1).max(120),
  config: z.record(z.string(), z.unknown()).optional(),
  source: sourceSchema,
  preview: z.boolean().optional(), // dry-run: resolve selection & validate counts only
});

export async function POST(req: NextRequest) {
  try {
    const teacher = await requireTeacher(req);
    enforceRateLimit(req, "teacher:api");
    const body = await parseBody(req, createSchema);
    const activityModule = getActivityModule(body.type);
    const config = normalizeConfig(body.config);

    const selection = await resolveSelection(db, body.source, {
      studentId: body.source.kind.startsWith("STUDENT")
        ? (body.source as unknown as { studentId: string }).studentId
        : undefined,
      limit: 500,
    });

    if (selection.senseIds.length === 0) {
      throw new ApiError(422, "EMPTY_SELECTION", "The selected source produced no eligible vocabulary", {
        warnings: selection.warnings,
      });
    }

    const minByType =
      body.type === "MEMORY" ? activityModule.minSenses : activityModule.minSenses;
    if (selection.senseIds.length < minByType) {
      throw new ApiError(422, "NOT_ENOUGH_VOCABULARY", `${activityModule.displayName} needs at least ${minByType} senses; source has ${selection.senseIds.length}`);
    }

    if (body.preview) {
      return jsonOk({
        preview: true,
        totalAvailable: selection.totalAvailable,
        senseCount: selection.senseIds.length,
        warnings: selection.warnings,
        config,
      });
    }

    const activity = await db.activity.create({
      data: {
        teacherId: teacher.teacherId,
        type: body.type,
        title: body.title,
        config: JSON.stringify(config),
        senseIds: JSON.stringify(selection.senseIds), // snapshot semantics (documented)
      },
    });
    return jsonOk(
      {
        activity: { id: activity.id, type: activity.type, title: activity.title },
        senseCount: selection.senseIds.length,
        warnings: selection.warnings,
      },
      { status: 201 },
    );
  } catch (err) {
    return handleApiError(err);
  }
}
