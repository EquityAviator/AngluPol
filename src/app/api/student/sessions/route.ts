// Student session creation — from an assignment OR self-practice (requirement 30)

import { NextRequest } from "next/server";
import { z } from "zod";
import {
  db,
  jsonOk,
  handleApiError,
  parseBody,
  requireStudent,
  ApiError,
} from "@/lib/api-utils";
import { createSession } from "@/lib/core/session-service";
import type { ActivityTypeValue } from "@/lib/core/events";

const sourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("ASSIGNMENT"), assignmentId: z.string() }),
  z.object({
    kind: z.literal("SELF_PRACTICE"),
    activityType: z.enum(["FLASHCARDS", "MEMORY", "QUIZ", "FILL_BLANK"]),
    scope: z.enum(["DUE", "ASSIGNED", "LEARNING", "ALL_MINE", "SET", "FILTERS"]),
    setId: z.string().optional(),
    cefr: z.array(z.string()).max(6).optional(),
    itemCount: z.number().int().min(3).max(50).optional(),
    pairCount: z.number().int().min(3).max(12).optional(),
  }),
]);

const bodySchema = z.object({ source: sourceSchema });

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireStudent(req);
    const body = await parseBody(req, bodySchema);
    const now = new Date();

    if (body.source.kind === "ASSIGNMENT") {
      const assignment = await db.assignment.findUnique({
        where: { id: body.source.assignmentId },
        include: { activity: true },
      });
      if (!assignment) throw new ApiError(404, "NOT_FOUND", "Assignment not found");
      // object-level authorization: the assignment must belong to THIS student
      if (assignment.studentId !== ctx.studentId) {
        throw new ApiError(403, "FORBIDDEN", "This assignment belongs to another student");
      }
      if (assignment.status === "CANCELLED" || assignment.status === "EXPIRED") {
        throw new ApiError(409, "ASSIGNMENT_CLOSED", "This assignment is no longer available");
      }
      if (assignment.dueAt && assignment.dueAt.getTime() < now.getTime() && assignment.status === "ASSIGNED") {
        await db.assignment.update({ where: { id: assignment.id }, data: { status: "EXPIRED" } });
        throw new ApiError(409, "ASSIGNMENT_EXPIRED", "This assignment is past its due date");
      }
      const { session, items, config } = await createSession({
        studentId: ctx.studentId,
        activityType: assignment.activity.type as ActivityTypeValue,
        senseIds: JSON.parse(assignment.activity.senseIds),
        config: assignment.activity.config,
        activityId: assignment.activityId,
        assignmentId: assignment.id,
        source: "ASSIGNMENT",
      });
      await db.assignment.update({ where: { id: assignment.id }, data: { status: "IN_PROGRESS", startedAt: assignment.startedAt ?? now } });
      return jsonOk({ sessionId: session.id, items, config, type: session.type }, { status: 201 });
    }

    // ---- SELF_PRACTICE ----
    const sp = body.source;
    let senseIds: string[] = [];
    switch (sp.scope) {
      case "DUE": {
        const rows = await db.studentSenseState.findMany({
          where: { studentId: ctx.studentId, nextReviewAt: { lte: now }, status: { notIn: ["ASSIGNED", "RETIRED"] } },
          orderBy: { nextReviewAt: "asc" },
          take: 60,
          select: { senseId: true },
        });
        senseIds = rows.map((r) => r.senseId);
        break;
      }
      case "ASSIGNED": {
        const rows = await db.studentSenseState.findMany({
          where: { studentId: ctx.studentId, status: { in: ["ASSIGNED", "ENCOUNTERED"] } },
          take: 60,
          select: { senseId: true },
        });
        senseIds = rows.map((r) => r.senseId);
        break;
      }
      case "LEARNING": {
        const rows = await db.studentSenseState.findMany({
          where: { studentId: ctx.studentId, status: { in: ["LEARNING", "REVIEWING"] } },
          take: 60,
          select: { senseId: true },
        });
        senseIds = rows.map((r) => r.senseId);
        break;
      }
      case "ALL_MINE": {
        const rows = await db.studentSenseState.findMany({
          where: { studentId: ctx.studentId, status: { not: "RETIRED" } },
          take: 100,
          select: { senseId: true },
        });
        senseIds = rows.map((r) => r.senseId);
        break;
      }
      case "SET": {
        if (!sp.setId) throw new ApiError(422, "MISSING_SET", "setId required");
        const items = await db.vocabularySetItem.findMany({
          where: { setId: sp.setId, sense: { active: true } },
          take: 100,
          select: { senseId: true },
        });
        senseIds = items.map((i) => i.senseId);
        break;
      }
      case "FILTERS": {
        const where = { active: true, ...(sp.cefr?.length ? { cefr: { in: sp.cefr } } : {}) };
        const senses = await db.sense.findMany({
          where,
          orderBy: { freqRank: { sort: "asc", nulls: "last" } },
          take: sp.itemCount ? Math.max(20, sp.itemCount * 2) : 40,
          select: { id: true },
        });
        senseIds = senses.map((s) => s.id);
        break;
      }
    }
    if (senseIds.length === 0) {
      throw new ApiError(422, "NOTHING_TO_PRACTICE", "No vocabulary matches this scope yet");
    }

    const config: Record<string, unknown> = {
      direction: "MIXED",
      ...(sp.itemCount ? { itemCount: sp.itemCount } : {}),
      ...(sp.pairCount ? { pairCount: sp.pairCount } : {}),
    };
    const { session, items, config: cfg } = await createSession({
      studentId: ctx.studentId,
      activityType: sp.activityType,
      senseIds,
      config,
      source: "SELF_PRACTICE",
    });
    return jsonOk({ sessionId: session.id, items, config: cfg, type: session.type }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
