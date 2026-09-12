// ============================================================================
// Attention thresholds (round 12) — single source of truth for the coaching
// signals the teacher dashboard computes. Defaults live here; a teacher can
// override them per-account (TeacherSettings.attentionConfig, see
// /api/teacher/settings/attention). The attention route reads through
// getAttentionConfig() so UI-tuned values always match what the feed uses.
// ============================================================================

import { z } from "zod";
import { db } from "@/lib/api-utils";

export interface AttentionConfig {
  /** Window accuracy (%) at or below which a student is flagged STRUGGLING. */
  struggleAccuracy: number;
  /** Minimum graded answers in the window before STRUGGLING is evaluated. */
  struggleMinAnswers: number;
  /** Due-now backlog size at which DUE_BACKLOG fires. */
  dueBacklogMin: number;
}

export const DEFAULT_ATTENTION_CONFIG: AttentionConfig = {
  struggleAccuracy: 60,
  struggleMinAnswers: 5,
  dueBacklogMin: 15,
};

/** Clamp ranges — server and Settings UI share these so sliders can't drift. */
export const ATTENTION_LIMITS = {
  struggleAccuracy: { min: 30, max: 90, step: 5 },
  struggleMinAnswers: { min: 3, max: 20, step: 1 },
  dueBacklogMin: { min: 5, max: 100, step: 5 },
} as const;

export const attentionConfigSchema = z.object({
  struggleAccuracy: z
    .number()
    .int()
    .min(ATTENTION_LIMITS.struggleAccuracy.min)
    .max(ATTENTION_LIMITS.struggleAccuracy.max),
  struggleMinAnswers: z
    .number()
    .int()
    .min(ATTENTION_LIMITS.struggleMinAnswers.min)
    .max(ATTENTION_LIMITS.struggleMinAnswers.max),
  dueBacklogMin: z
    .number()
    .int()
    .min(ATTENTION_LIMITS.dueBacklogMin.min)
    .max(ATTENTION_LIMITS.dueBacklogMin.max),
});

/** Validate + clamp a parsed JSON blob; falls back per-key to defaults. */
export function sanitizeAttentionConfig(input: unknown): AttentionConfig {
  const parsed = attentionConfigSchema.safeParse(input);
  if (parsed.success) return parsed.data;
  // partial/legacy payloads: keep valid keys, default the rest
  const raw = (input ?? {}) as Record<string, unknown>;
  const num = (v: unknown, { min, max }: { min: number; max: number }, fallback: number) =>
    typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;
  return {
    struggleAccuracy: num(
      raw.struggleAccuracy,
      ATTENTION_LIMITS.struggleAccuracy,
      DEFAULT_ATTENTION_CONFIG.struggleAccuracy,
    ),
    struggleMinAnswers: num(
      raw.struggleMinAnswers,
      ATTENTION_LIMITS.struggleMinAnswers,
      DEFAULT_ATTENTION_CONFIG.struggleMinAnswers,
    ),
    dueBacklogMin: num(raw.dueBacklogMin, ATTENTION_LIMITS.dueBacklogMin, DEFAULT_ATTENTION_CONFIG.dueBacklogMin),
  };
}

/** Read the teacher's saved config (or defaults). Never throws — a broken row
 *  must not take the dashboard feed down. */
export async function getAttentionConfig(teacherId: string): Promise<AttentionConfig> {
  try {
    const row = await db.teacherSettings.findUnique({ where: { teacherId } });
    if (!row) return DEFAULT_ATTENTION_CONFIG;
    return sanitizeAttentionConfig(safeParse(row.attentionConfig));
  } catch {
    return DEFAULT_ATTENTION_CONFIG;
  }
}

function safeParse(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
}
