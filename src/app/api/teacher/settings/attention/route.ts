// Teacher settings — attention thresholds (round 12).
//   GET  → the teacher's effective config (saved or defaults) + limits for UI
//   PUT  → validate + upsert TeacherSettings.attentionConfig
// The attention feed route reads the same row via getAttentionConfig(), so the
// dashboard signals always match what the teacher tuned here.

import { NextRequest } from "next/server";
import {
  db,
  jsonOk,
  handleApiError,
  parseBody,
  requireTeacher,
  enforceRateLimit,
} from "@/lib/api-utils";
import {
  ATTENTION_LIMITS,
  DEFAULT_ATTENTION_CONFIG,
  attentionConfigSchema,
  getAttentionConfig,
} from "@/lib/attention-config";

export async function GET(req: NextRequest) {
  try {
    const teacher = await requireTeacher(req);
    const config = await getAttentionConfig(teacher.teacherId);
    return jsonOk({
      config,
      defaults: DEFAULT_ATTENTION_CONFIG,
      limits: ATTENTION_LIMITS,
      custom: JSON.stringify(config) !== JSON.stringify(DEFAULT_ATTENTION_CONFIG),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const teacher = await requireTeacher(req);
    enforceRateLimit(req, "teacher:api");
    const config = await parseBody(req, attentionConfigSchema);
    await db.teacherSettings.upsert({
      where: { teacherId: teacher.teacherId },
      create: { teacherId: teacher.teacherId, attentionConfig: JSON.stringify(config) },
      update: { attentionConfig: JSON.stringify(config) },
    });
    return jsonOk({ ok: true, config });
  } catch (err) {
    return handleApiError(err);
  }
}
