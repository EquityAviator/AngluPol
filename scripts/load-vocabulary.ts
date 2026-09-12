// ============================================================================
// Vocabulary loader — ingests data/processed/vocabulary.json (produced by the
// Python pipeline) into the platform database. Idempotent (upserts).
// Run: bun scripts/load-vocabulary.ts
// ============================================================================

import { readFileSync, existsSync } from "fs";
import { resolve } from "path";
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();

interface PipelineTranslation { polish: string; primary: boolean; register?: string | null; source?: string | null }
interface PipelineExample { text: string; blanked: string | null; origin: string; source?: string | null }
interface PipelineSense {
  senseKey: string; lemma: string; display: string; pos: string;
  definition: string; definitionPl?: string | null;
  cefr: string; cefrSource?: string | null; cefrConfidence?: string;
  freqRank?: number | null; freqBand?: string | null;
  isArchaic?: boolean; isTechnical?: boolean; isProperNoun?: boolean;
  qcStatus?: string; source?: string | null;
  translations: PipelineTranslation[];
  examples: PipelineExample[];
  categories: { slug: string; isPrimary?: boolean }[];
  relations: { to: string; type: string }[];
}
interface PipelineTaxonomy { slug: string; nameEn: string; namePl: string; level: number; parentSlug: string | null }
interface PipelineVocab {
  meta: { generatedAt: string; pipelineVersion: string; sources: unknown[]; stats: { words: number; senses: number; activeSenses: number } };
  taxonomy: PipelineTaxonomy[];
  senses: PipelineSense[];
}

async function main() {
  const dataPath = resolve(process.cwd(), "data/processed/vocabulary.json");
  if (!existsSync(dataPath)) {
    console.error(`❌ ${dataPath} not found. Run the pipeline first: python3 pipeline/run_all.py`);
    process.exit(1);
  }
  const data = JSON.parse(readFileSync(dataPath, "utf8")) as PipelineVocab;
  console.log(`📦 vocabulary.json: ${data.meta.stats.words} words, ${data.meta.stats.senses} senses (pipeline ${data.meta.pipelineVersion})`);

  // ---- taxonomy ------------------------------------------------------------
  const bySlug = new Map<string, string>();
  const existingCats = await db.category.findMany({ select: { id: true, slug: true } });
  for (const c of existingCats) bySlug.set(c.slug, c.id);
  let catsCreated = 0;
  for (const node of data.taxonomy) {
    if (bySlug.has(node.slug)) continue;
    const parentId = node.parentSlug ? bySlug.get(node.parentSlug) ?? null : null;
    const created = await db.category.create({
      data: {
        slug: node.slug, nameEn: node.nameEn, namePl: node.namePl,
        level: node.level, parentId,
      },
    });
    bySlug.set(node.slug, created.id);
    catsCreated++;
  }
  console.log(`🗂  taxonomy: ${data.taxonomy.length} nodes (${catsCreated} new)`);

  // ---- words ---------------------------------------------------------------
  const lemmas = [...new Set(data.senses.map((s) => s.lemma.toLowerCase()))];
  const existingWords = await db.word.findMany({ where: { lemma: { in: lemmas } }, select: { id: true, lemma: true } });
  const wordIdByLemma = new Map(existingWords.map((w) => [w.lemma, w.id]));
  const missingWords = lemmas.filter((l) => !wordIdByLemma.has(l));
  for (let i = 0; i < missingWords.length; i += 500) {
    const chunk = missingWords.slice(i, i + 500);
    await db.word.createMany({ data: chunk.map((lemma) => ({ lemma, display: lemma })) });
    const created = await db.word.findMany({ where: { lemma: { in: chunk } }, select: { id: true, lemma: true } });
    for (const w of created) wordIdByLemma.set(w.lemma, w.id);
  }
  console.log(`🔤 words: ${lemmas.length} unique (${missingWords.length} new)`);

  // ---- senses --------------------------------------------------------------
  const senseKeys = data.senses.map((s) => s.senseKey);
  const existingSenses = await db.sense.findMany({
    where: { senseKey: { in: senseKeys } },
    select: { id: true, senseKey: true },
  });
  const senseIdByKey = new Map(existingSenses.map((s) => [s.senseKey, s.id]));
  const newSenses = data.senses.filter((s) => !senseIdByKey.has(s.senseKey));
  const senseIndexByKey = new Map<string, number>();
  const perWordCount = new Map<string, number>();
  for (const s of newSenses) {
    const n = (perWordCount.get(s.lemma.toLowerCase()) ?? 0) + 1;
    perWordCount.set(s.lemma.toLowerCase(), n);
    senseIndexByKey.set(s.senseKey, n);
  }
  for (let i = 0; i < newSenses.length; i += 400) {
    const chunk = newSenses.slice(i, i + 400);
    await db.sense.createMany({
      data: chunk.map((s) => ({
        wordId: wordIdByLemma.get(s.lemma.toLowerCase())!,
        senseKey: s.senseKey,
        senseIndex: senseIndexByKey.get(s.senseKey) ?? 1,
        pos: s.pos,
        definition: s.definition,
        definitionPl: s.definitionPl ?? null,
        cefr: s.cefr,
        cefrSource: s.cefrSource ?? null,
        cefrConfidence: s.cefrConfidence ?? "LOW",
        freqRank: s.freqRank ?? null,
        freqBand: s.freqBand ?? null,
        isArchaic: s.isArchaic ?? false,
        isTechnical: s.isTechnical ?? false,
        isProperNoun: s.isProperNoun ?? false,
        qcStatus: s.qcStatus ?? "PASSED",
        source: s.source ?? null,
      })),
    });
    const created = await db.sense.findMany({
      where: { senseKey: { in: chunk.map((s) => s.senseKey) } },
      select: { id: true, senseKey: true },
    });
    for (const s of created) senseIdByKey.set(s.senseKey, s.id);
  }
  console.log(`📚 senses: ${data.senses.length} (${newSenses.length} new)`);

  // ---- translations / examples / categories --------------------------------
  let tCreated = 0, eCreated = 0, cCreated = 0;
  for (let i = 0; i < data.senses.length; i += 400) {
    const chunk = data.senses.slice(i, i + 400);
    const idByKey = new Map(chunk.map((s) => [s.senseKey, senseIdByKey.get(s.senseKey)!]));
    const existing = await db.senseTranslation.findMany({
      where: { senseId: { in: [...idByKey.values()] } },
      select: { senseId: true },
    });
    const hasT = new Set(existing.map((e) => e.senseId));
    const tRows: { senseId: string; polish: string; primary: boolean; register: string | null; source: string | null }[] = [];
    const eRows: { senseId: string; text: string; blanked: string | null; origin: string; source: string | null }[] = [];
    const cRows: { senseId: string; categoryId: string; isPrimary: boolean }[] = [];
    for (const s of chunk) {
      const sid = idByKey.get(s.senseKey)!;
      if (!hasT.has(sid)) {
        for (const t of s.translations) {
          tRows.push({ senseId: sid, polish: t.polish, primary: t.primary, register: t.register ?? null, source: t.source ?? null });
        }
        for (const e of s.examples) {
          eRows.push({ senseId: sid, text: e.text, blanked: e.blanked, origin: e.origin, source: e.source ?? null });
        }
        for (const c of s.categories) {
          const cid = bySlug.get(c.slug);
          if (cid) cRows.push({ senseId: sid, categoryId: cid, isPrimary: c.isPrimary ?? false });
        }
      }
    }
    if (tRows.length) { await db.senseTranslation.createMany({ data: tRows }); tCreated += tRows.length; }
    if (eRows.length) { await db.exampleSentence.createMany({ data: eRows }); eCreated += eRows.length; }
    if (cRows.length) { await db.senseCategory.createMany({ data: cRows }); cCreated += cRows.length; }
  }
  console.log(`🇵🇱 translations: ${tCreated} new, 📝 examples: ${eCreated} new, 🗂 sense-categories: ${cCreated} new`);

  // ---- refresh pass: curated examples replace generated ones ---------------
  // (pipeline re-runs may upgrade a sense from template-generated to curated
  // examples; existing senses are otherwise left untouched so that learning
  // state ids remain stable)
  let eRefreshed = 0;
  for (let i = 0; i < data.senses.length; i += 400) {
    const chunk = data.senses.slice(i, i + 400);
    const idByKey = new Map(chunk.map((s) => [s.senseKey, senseIdByKey.get(s.senseKey)!]).filter(([, v]) => !!v) as [string, string][]);
    const curatedBySense = new Map<string, PipelineExample[]>();
    for (const s of chunk) {
      const cur = s.examples.filter((e) => e.origin === "CURATED");
      if (cur.length) curatedBySense.set(s.senseKey, cur);
    }
    if (!curatedBySense.size) continue;
    const ids = [...new Set(curatedBySense.keys()).values()].map((k) => idByKey.get(k)!).filter(Boolean);
    const dbExamples = await db.exampleSentence.findMany({
      where: { senseId: { in: ids } },
      select: { id: true, senseId: true, origin: true },
    });
    const dbCurated = new Set(dbExamples.filter((e) => e.origin === "CURATED").map((e) => e.senseId));
    const toDelete: string[] = [];
    const toCreate: { senseId: string; text: string; blanked: string | null; origin: string; source: string | null }[] = [];
    for (const [key, cur] of curatedBySense) {
      const sid = idByKey.get(key)!;
      if (dbCurated.has(sid)) continue; // already has curated examples
      for (const e of dbExamples) {
        if (e.senseId === sid && e.origin === "GENERATED") toDelete.push(e.id);
      }
      for (const e of cur) {
        toCreate.push({ senseId: sid, text: e.text, blanked: e.blanked, origin: "CURATED", source: e.source ?? null });
      }
    }
    if (toDelete.length) await db.exampleSentence.deleteMany({ where: { id: { in: toDelete } } });
    if (toCreate.length) {
      await db.exampleSentence.createMany({ data: toCreate });
      eRefreshed += toCreate.length;
    }
  }
  if (eRefreshed) console.log(`✨ refreshed examples: ${eRefreshed} senses upgraded to curated examples`);

  // ---- refresh pass: curated function-word translations replace mined ones --
  // (function-word senses may hold mined phrase fragments as their primary
  // translation, e.g. "of" → "filiżanka herbaty"; the pipeline now marks the
  // curated translation source=curated-func@1. For any sense whose pipeline
  // data contains such a curated translation, rebuild ALL of its DB
  // translations from the pipeline — translation rows are not referenced by
  // learning state, so this is safe and keeps IDs stable.)
  let tRefreshed = 0;
  for (let i = 0; i < data.senses.length; i += 400) {
    const chunk = data.senses.slice(i, i + 400);
    const curatedSenses = chunk.filter((s) => s.translations.some((t) => t.source === "curated-func@1"));
    if (!curatedSenses.length) continue;
    const ids = curatedSenses
      .map((s) => senseIdByKey.get(s.senseKey)!)
      .filter(Boolean);
    // compare what the DB currently holds; skip senses already correct
    const dbTrans = await db.senseTranslation.findMany({
      where: { senseId: { in: ids } },
      select: { senseId: true, polish: true, primary: true, register: true, source: true },
    });
    const bySense = new Map<string, typeof dbTrans>();
    for (const t of dbTrans) {
      const list = bySense.get(t.senseId) ?? [];
      list.push(t);
      bySense.set(t.senseId, list);
    }
    for (const s of curatedSenses) {
      const sid = senseIdByKey.get(s.senseKey)!;
      if (!sid) continue;
      const current = bySense.get(sid) ?? [];
      const same =
        current.length === s.translations.length &&
        s.translations.every((t) =>
          current.some(
            (d) => d.polish === t.polish && d.primary === t.primary && (d.source ?? null) === (t.source ?? null),
          ),
        );
      if (same) continue;
      await db.senseTranslation.deleteMany({ where: { senseId: sid } });
      await db.senseTranslation.createMany({
        data: s.translations.map((t) => ({
          senseId: sid,
          polish: t.polish,
          primary: t.primary,
          register: t.register ?? null,
          source: t.source ?? null,
        })),
      });
      tRefreshed++;
    }
  }
  if (tRefreshed) console.log(`🇵🇱 refreshed translations: ${tRefreshed} function-word senses repaired`);

  // ---- semantic relations ---------------------------------------------------
  let rCreated = 0;
  const relationPairs: { fromSenseId: string; toSenseId: string; type: string }[] = [];
  for (const s of data.senses) {
    const from = senseIdByKey.get(s.senseKey);
    if (!from) continue;
    for (const r of s.relations) {
      const to = senseIdByKey.get(r.to);
      if (!to || to === from) continue;
      relationPairs.push({ fromSenseId: from, toSenseId: to, type: r.type });
    }
  }
  for (let i = 0; i < relationPairs.length; i += 500) {
    const chunk = relationPairs.slice(i, i + 500);
    const existing = await db.semanticRelation.findMany({
      where: { fromSenseId: { in: chunk.map((r) => r.fromSenseId) } },
      select: { fromSenseId: true, toSenseId: true, type: true },
    });
    const existingSet = new Set(existing.map((r) => `${r.fromSenseId}|${r.toSenseId}|${r.type}`));
    const toCreate = chunk.filter((r) => !existingSet.has(`${r.fromSenseId}|${r.toSenseId}|${r.type}`));
    if (toCreate.length) {
      await db.semanticRelation.createMany({ data: toCreate });
      rCreated += toCreate.length;
    }
  }
  console.log(`🔗 relations: ${rCreated} new`);

  const [sensesTotal, activeSenses, wordsTotal] = await Promise.all([
    db.sense.count(),
    db.sense.count({ where: { active: true } }),
    db.word.count(),
  ]);
  console.log(`✅ Database now: ${wordsTotal} words, ${sensesTotal} senses (${activeSenses} active)`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
