// Per-student progress report (CSV) — teacher-facing export of ONE student's
// learning state + FSRS schedule. Complements the master-vocabulary export
// (Data view); student data never leaves the authenticated teacher context.

import { NextRequest } from "next/server";
import { db, handleApiError, requireTeacher, ApiError } from "@/lib/api-utils";

function csvEscape(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireTeacher(req);
    const { id } = await params;
    const student = await db.student.findUnique({ where: { id } });
    if (!student) throw new ApiError(404, "NOT_FOUND", "Student not found");

    const states = await db.studentSenseState.findMany({
      where: { studentId: id, status: { not: "RETIRED" } },
      orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
      include: {
        sense: {
          include: {
            word: { select: { lemma: true } },
            translations: { select: { polish: true, primary: true } },
          },
        },
      },
    });

    const lines: string[] = [];
    // ---- summary block ----
    lines.push("# AngluPol student progress report");
    lines.push(`# student,${csvEscape(student.name)}`);
    lines.push(`# generated_at,${new Date().toISOString()}`);
    lines.push(`# entries,${states.length}`);
    const byStatus: Record<string, number> = {};
    for (const s of states) byStatus[s.status] = (byStatus[s.status] ?? 0) + 1;
    for (const status of ["ASSIGNED", "ENCOUNTERED", "LEARNING", "REVIEWING", "MASTERED"]) {
      lines.push(`# state_${status.toLowerCase()},${byStatus[status] ?? 0}`);
    }
    lines.push(`# xp,${student.xp}`);
    lines.push(`# streak_days,${student.streakDays}`);
    lines.push("");
    // ---- detail table ----
    lines.push(
      [
        "lemma",
        "pos",
        "polish_primary",
        "cefr",
        "status",
        "review_count",
        "correct_count",
        "incorrect_count",
        "streak",
        "lapses",
        "difficulty",
        "stability",
        "retrievability",
        "last_review_at",
        "next_review_at",
        "first_learned_at",
        "manual_override",
        "override_note",
      ].join(","),
    );
    for (const st of states) {
      const primary = st.sense.translations.find((t) => t.primary)?.polish ?? st.sense.translations[0]?.polish ?? "";
      lines.push(
        [
          st.sense.word.lemma,
          st.sense.pos,
          primary,
          st.sense.cefr,
          st.status,
          st.reviewCount,
          st.correctCount,
          st.incorrectCount,
          st.streak,
          st.lapses,
          st.difficulty ?? "",
          st.stability ?? "",
          st.retrievability ?? "",
          st.lastReviewAt?.toISOString() ?? "",
          st.nextReviewAt?.toISOString() ?? "",
          st.firstLearnedAt?.toISOString() ?? "",
          st.manualOverride ? "yes" : "no",
          st.overrideNote ?? "",
        ]
          .map(csvEscape)
          .join(","),
      );
    }

    const body = lines.join("\n");
    const fileName = `anglopol-progress-${student.name.replace(/[^a-zA-Z0-9-_]+/g, "_")}-${new Date().toISOString().slice(0, 10)}.csv`;
    return new Response(body, {
      status: 200,
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="${fileName}"`,
        "cache-control": "no-store",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
