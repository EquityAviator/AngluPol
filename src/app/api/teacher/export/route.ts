// Vocabulary export (requirement 37) — CSV / Excel / JSON. Master vocabulary
// ONLY: student data, tokens and secrets are never exported through this route.

import { NextRequest, NextResponse } from "next/server";
import { db, jsonOk, handleApiError, requireTeacher, enforceRateLimit, ApiError } from "@/lib/api-utils";
import * as XLSX from "xlsx";

export async function GET(req: NextRequest) {
  try {
    await requireTeacher(req);
    enforceRateLimit(req, "export:api");
    const url = new URL(req.url);
    const format = (url.searchParams.get("format") ?? "json").toLowerCase();

    const senses = await db.sense.findMany({
      where: { active: true },
      include: {
        word: { select: { lemma: true, display: true } },
        translations: { orderBy: { primary: "desc" } },
        examples: { take: 1 },
        categories: { include: { category: { select: { slug: true, nameEn: true, level: true } } } },
      },
      orderBy: { id: "asc" }, // deterministic export (requirement 37)
    });

    const rows = senses.map((s) => ({
      sense_key: s.senseKey,
      lemma: s.word.lemma,
      display: s.word.display,
      pos: s.pos,
      definition: s.definition,
      cefr: s.cefr,
      cefr_confidence: s.cefrConfidence,
      cefr_source: s.cefrSource ?? "",
      freq_rank: s.freqRank ?? "",
      freq_band: s.freqBand ?? "",
      polish_primary: s.translations.find((t) => t.primary)?.polish ?? "",
      polish_all: s.translations.map((t) => t.polish).join("|"),
      categories: s.categories.map((c) => c.category.slug).join("|"),
      example: s.examples[0]?.text ?? "",
      example_origin: s.examples[0]?.origin ?? "",
      source: s.source ?? "",
    }));

    const stamp = new Date().toISOString().slice(0, 10);
    if (format === "json") {
      return new NextResponse(
        JSON.stringify(
          {
            meta: { exportedAt: new Date().toISOString(), format: "elp-vocabulary@1", count: rows.length },
            senses: rows.map((r) => ({
              senseKey: r.sense_key, lemma: r.lemma, display: r.display, pos: r.pos,
              definition: r.definition, cefr: r.cefr, cefrConfidence: r.cefr_confidence,
              cefrSource: r.cefr_source || null, freqRank: r.freq_rank === "" ? null : Number(r.freq_rank),
              freqBand: r.freq_band || null,
              translations: r.polish_all.split("|").filter(Boolean).map((polish, i) => ({ polish, primary: i === 0 })),
              categories: r.categories.split("|").filter(Boolean),
              examples: r.example ? [{ text: r.example, origin: r.example_origin }] : [],
              source: r.source || null,
            })),
          },
          null,
          2,
        ),
        {
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Content-Disposition": `attachment; filename="vocabulary-${stamp}.json"`,
          },
        },
      );
    }
    if (format === "csv") {
      const headers = Object.keys(rows[0] ?? { sense_key: "" });
      const esc = (v: unknown) => {
        const s = String(v ?? "");
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const csv = [headers.join(","), ...rows.map((r) => headers.map((h) => esc(r[h as keyof typeof r])).join(","))].join("\n");
      return new NextResponse("\uFEFF" + csv, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="vocabulary-${stamp}.csv"`,
        },
      });
    }
    if (format === "xlsx") {
      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "vocabulary");
      const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
      return new NextResponse(new Uint8Array(buf), {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="vocabulary-${stamp}.xlsx"`,
        },
      });
    }
    throw new ApiError(400, "BAD_FORMAT", "format must be one of csv|xlsx|json");
  } catch (err) {
    return handleApiError(err);
  }
}
