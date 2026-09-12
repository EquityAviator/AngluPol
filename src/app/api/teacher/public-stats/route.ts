// Public platform stats for the landing page — aggregate master-vocabulary
// counts ONLY (no student data, no learning data, nothing user-identifying).
// Rate-limited to prevent trivial scraping pressure.

import { NextRequest } from "next/server";
import { db, jsonOk, handleApiError, enforceRateLimit } from "@/lib/api-utils";

export async function GET(req: NextRequest) {
  try {
    enforceRateLimit(req, "public:stats");
    const [senses, words] = await Promise.all([
      db.sense.count({ where: { active: true } }),
      db.word.count(),
    ]);
    return jsonOk(
      { senses, words, activityTypes: 4 },
      { headers: { "cache-control": "public, max-age=600" } },
    );
  } catch (err) {
    return handleApiError(err);
  }
}
