// Vocabulary import (requirement 37) — CSV / XLSX / JSON with pre-commit
// validation and row-level errors. Modes: VALIDATE (dry-run) | COMMIT.
// New senses are upserted by senseKey; existing keys can be updated.

import { NextRequest } from "next/server";
import { db, jsonOk, handleApiError, requireTeacher, enforceRateLimit, ApiError } from "@/lib/api-utils";
import * as XLSX from "xlsx";
import { z } from "zod";

interface ImportRow {
  rowNum: number;
  senseKey: string;
  lemma: string;
  pos: string;
  definition: string;
  cefr: string;
  polish: string;
  example: string;
  categories: string[];
}

function parseRows(raw: unknown[]): { rows: ImportRow[]; errors: { row: number; message: string }[] } {
  const errors: { row: number; message: string }[] = [];
  const rows: ImportRow[] = [];
  raw.forEach((r, i) => {
    const rowNum = i + 2; // header line 1
    const obj = r as Record<string, unknown>;
    const get = (...keys: string[]) => {
      for (const k of keys) {
        const found = Object.keys(obj).find((ok) => ok.toLowerCase().replace(/[\s_]/g, "") === k.toLowerCase().replace(/[\s_]/g, ""));
        if (found && obj[found] != null && String(obj[found]).trim() !== "") return String(obj[found]).trim();
      }
      return "";
    };
    const senseKey = get("senseKey", "sense_key");
    const lemma = (get("lemma", "word", "english") || "").toLowerCase();
    const polish = get("polish", "polish_primary", "translation");
    if (!senseKey) {
      errors.push({ row: rowNum, message: "missing senseKey" });
      return;
    }
    if (!/^[a-z0-9_-]+$/.test(senseKey)) {
      errors.push({ row: rowNum, message: `senseKey "${senseKey}" contains invalid characters` });
      return;
    }
    if (!lemma) {
      errors.push({ row: rowNum, message: "missing lemma" });
      return;
    }
    if (!polish) {
      errors.push({ row: rowNum, message: "missing Polish translation" });
      return;
    }
    const cefr = get("cefr").toUpperCase();
    if (cefr && !["A1", "A2", "B1", "B2", "C1", "C2", "UNKNOWN"].includes(cefr)) {
      errors.push({ row: rowNum, message: `invalid CEFR "${cefr}"` });
      return;
    }
    rows.push({
      rowNum,
      senseKey,
      lemma,
      pos: (get("pos") || "noun").toLowerCase(),
      definition: get("definition") || `Imported sense for "${lemma}"`,
      cefr: cefr || "UNKNOWN",
      polish,
      example: get("example"),
      categories: get("categories").split("|").map((c) => c.trim()).filter(Boolean),
    });
  });
  return { rows, errors };
}

export async function POST(req: NextRequest) {
  try {
    await requireTeacher(req);
    enforceRateLimit(req, "import:api");
    const form = await req.formData();
    const file = form.get("file");
    const mode = String(form.get("mode") ?? "VALIDATE");
    if (!(file instanceof File)) throw new ApiError(400, "NO_FILE", "Attach a file field named 'file'");
    if (file.size > 15 * 1024 * 1024) throw new ApiError(413, "TOO_LARGE", "File exceeds 15MB limit");

    const name = file.name.toLowerCase();
    let raw: unknown[];
    if (name.endsWith(".json")) {
      const parsed = JSON.parse(await file.text());
      raw = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.senses) ? parsed.senses : [parsed];
    } else if (name.endsWith(".xlsx") || name.endsWith(".xls")) {
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
      raw = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
    } else if (name.endsWith(".csv") || name.endsWith(".txt")) {
      const text = await file.text();
      const wb = XLSX.read(text, { type: "string", raw: false });
      raw = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
    } else {
      throw new ApiError(400, "BAD_FORMAT", "Supported formats: .csv, .xlsx, .json");
    }

    const { rows, errors } = parseRows(raw);

    // semantic validation: category slugs exist; duplicate senseKeys in file
    const seen = new Set<string>();
    for (const r of rows) {
      if (seen.has(r.senseKey)) errors.push({ row: r.rowNum, message: `duplicate senseKey "${r.senseKey}" in file` });
      seen.add(r.senseKey);
    }
    if (rows.length && rows.length <= 2000) {
      const allCatSlugs = [...new Set(rows.flatMap((r) => r.categories))];
      const found = allCatSlugs.length
        ? await db.category.findMany({ where: { slug: { in: allCatSlugs } }, select: { slug: true } })
        : [];
      const foundSet = new Set(found.map((f) => f.slug));
      for (const r of rows) {
        for (const c of r.categories) {
          if (!foundSet.has(c)) errors.push({ row: r.rowNum, message: `unknown category slug "${c}"` });
        }
      }
    }

    const validRows = rows.filter((r) => !errors.some((e) => e.row === r.rowNum));

    if (mode === "COMMIT") {
      if (errors.length > 0) {
        throw new ApiError(422, "VALIDATION_FAILED", "Fix errors before committing (run VALIDATE first)", { errors: errors.slice(0, 50) });
      }
      let created = 0;
      let updated = 0;
      for (const r of validRows) {
        const word = await db.word.upsert({
          where: { lemma: r.lemma },
          create: { lemma: r.lemma, display: r.lemma },
          update: {},
        });
        const existing = await db.sense.findUnique({ where: { senseKey: r.senseKey } });
        if (existing) {
          await db.sense.update({
            where: { id: existing.id },
            data: {
              definition: r.definition,
              cefr: r.cefr,
              source: "teacher-import",
              translations: {
                deleteMany: {},
                create: { polish: r.polish, primary: true, source: "teacher-import" },
              },
              ...(r.example
                ? {
                    examples: {
                      deleteMany: { origin: "IMPORT" },
                      create: { text: r.example, blanked: null, origin: "IMPORT", source: "teacher-import" },
                    },
                  }
                : {}),
            },
          });
          updated++;
        } else {
          const maxIndex = await db.sense.count({ where: { wordId: word.id } });
          const sense = await db.sense.create({
            data: {
              wordId: word.id,
              senseKey: r.senseKey,
              senseIndex: maxIndex + 1,
              pos: r.pos,
              definition: r.definition,
              cefr: r.cefr,
              cefrSource: "teacher-import",
              cefrConfidence: "MEDIUM",
              qcStatus: "PASSED",
              source: "teacher-import",
              translations: { create: { polish: r.polish, primary: true, source: "teacher-import" } },
              ...(r.example
                ? { examples: { create: { text: r.example, blanked: null, origin: "IMPORT", source: "teacher-import" } } }
                : {}),
            },
          });
          if (r.categories.length) {
            const cats = await db.category.findMany({ where: { slug: { in: r.categories } }, select: { id: true } });
            await db.senseCategory.createMany({
              data: cats.map((c, i) => ({ senseId: sense.id, categoryId: c.id, isPrimary: i === 0 })),
            });
          }
          created++;
        }
      }
      return jsonOk({ ok: true, mode, created, updated, errors: [], totalRows: rows.length });
    }

    return jsonOk({
      ok: errors.length === 0,
      mode: "VALIDATE",
      totalRows: rows.length,
      validRows: validRows.length,
      errors: errors.slice(0, 100),
      sample: validRows.slice(0, 5),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
