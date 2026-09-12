# Vocabulary Pipeline

The Python pipeline (`pipeline/`) builds the master vocabulary from public data
sources, with provenance on every fact, and produces the artifacts that
`scripts/load-vocabulary.ts` ingests. Run it with:

```bash
bun run vocab:build     # python3 pipeline/run_all.py [--skip-download]
bun run vocab:load      # bun scripts/load-vocabulary.ts (idempotent upserts)
```

Pipeline version at delivery: **1.0.0** — 15,453 words / 15,641 senses
(15,636 active, 5 flagged), 1,160 taxonomy nodes (1,005 leaves), 100%
translation & example coverage, 85% CEFR coverage. Full run ≈ 2.5 min.

## 1. The 13 steps

`pipeline/run_all.py` orchestrates the steps, logs per-step timing, and is
resumable (source cache in `pipeline/.cache/`):

| # | Step (function) | What happens |
| --- | --- | --- |
| 1 | `acquire_all` (`sources.py`) | download + cache all external sources; a cache manifest records url + sha256 + size + timestamp (idempotent, offline-capable) |
| 2 | `filter_english` | keep English headwords; drop non-letters, proper-noun-heavy junk |
| 3 | `clean` | normalize case/whitespace, drop implausible entries |
| 4–5 | `extract_senses` | split dictionary entries into **senses** with stable `senseKey`s (`bank_n_01`), attach translations from the EN–PL dictionary |
| 6 | `integrate_cefr` | curated > CEFR-J > documented heuristic ladder (below); every sense keeps `cefrSource` + `cefrConfidence` |
| 7 | `build_relations` | SYNONYM / ANTONYM / HYPERNYM / DERIVATIVE / COLLOCATE edges between senses |
| 8 | `integrate_frequency` | corpus `freqRank` (1 = most frequent) + `freqBand` (`top1000 … rarer`) |
| 9 | `classify_categories` | assign every sense to taxonomy leaves via pattern index over lemma+definition+Polish glosses (max 2, first is primary); fallback = GENERAL leaf; curated overrides carry explicit categories |
| 10 | `generate_examples` | ensure every sense has ≥1 example: curated > generated (see §3) |
| 11 | `quality_control` | dedupe senseKeys, completeness checks, flag problems → `report.json` |
| 12 | `export_sqlite` | `data/processed/vocabulary.sqlite` (browseable standalone snapshot) |
| 13a | `export_json` | `data/processed/vocabulary.json` — **the loader's input** (meta + taxonomy + senses with provenance) |
| 13b | `export_csv` | `data/processed/vocabulary.csv` (flat, spreadsheet-friendly) |

Additional artifacts: `data/processed/taxonomy.json` (1160-node tree),
`data/processed/report.json` (QC), `data/processed/manifest.json` (step timings,
stats, coverage).

## 2. Sources & licenses (provenance)

| Source | Used for | License / note |
| --- | --- | --- |
| **FreeDict eng-pol 0.2.1** (Piotrowski & Saloni), TEI XML, 26 per-letter files stitched & size-validated | English headwords, senses, definitions, **EN→PL translations** | GPL 3+ (XML application) / GFDL 1.2+ (content). Every translation row stores `source="freedict-eng-pol@0.2.1"`. |
| **FrequencyWords en_50k** (hermitdave, OpenSubtitles 2018) | `freqRank`, `freqBand` | Open data (CC-BY-SA-style attribution; see upstream). Stored per-sense. |
| **Oxford 3000** | A2–B1 quality/level anchor | word list; used inside the CEFR heuristic (`lemma ∈ oxford` + rank ≤ 1500 → A2). |
| **CEFR-J wordlist** (best effort) | HIGH-confidence CEFR levels | several mirror URLs are probed; all may 404 → `cefrj_available=False` and the heuristic ladder is used instead (this delivery: mirrors were unreliable, hence 85% CEFR coverage with LOW confidence heuristic labels). |
| **NGSL** (best effort) | frequency-band sanity anchor | falls back to the top-2800 of the frequency list, flagged `ngsl-approx`. |
| **Curated seed set** (`pipeline/curated.py`) | hand-picked A1/A2 senses, multi-sense overrides (e.g. *bank*, *run*), 241 curated example sentences | original work in this repo; `cefr_source="curated"`, `cefrConfidence=HIGH`, `origin=CURATED`. |

Provenance flows end-to-end: `Sense.source`, `SenseTranslation.source`,
`ExampleSentence.origin/source`, `Sense.cefrSource` — visible in the DB and in
the JSON/CSV exports and the teacher export API (`elp-vocabulary@1`).

## 3. Heuristics

**CEFR ladder** (applied when CEFR-J is unavailable; documented and flagged
LOW confidence):

```
rank ≤ 1500 AND lemma ∈ Oxford3000   → A2
rank ≤ 3000                          → B1
rank ≤ 6000                          → B2
rank ≤ 12000                         → C1
otherwise (rank known)               → C2
no rank                              → UNKNOWN
```

**Categories:** a pattern index over the 1,160-node taxonomy (Domain →
Subcategory → leaf) matches lemma + English definition + Polish glosses; up to
2 leaf categories per sense, `isPrimary` on the first; senses that match
nothing get the GENERAL leaf, so coverage is 100%.

**Example templates:** per-POS sentence templates (`NOUN_TEMPLATES`,
`MASS_TEMPLATES` for mass nouns incl. suffix rules, `VERB_TEMPLATES`,
`ADJ_TEMPLATES`, `ADV_TEMPLATES`, `OTHER_TEMPLATES`), deterministic pick by
`hash(senseKey) % len(templates)`, filled with the lemma and pre-blanked
(`"A ____ is a place where you can buy bread."`). Mass-noun handling avoids
wrong articles (`"___ water"`, not `"a water"`). The `blanked` field is what the
Fill-in-the-Blank activity consumes.

## 4. Re-running

```bash
python3 pipeline/run_all.py                # full (downloads, ~100 s of network)
python3 pipeline/run_all.py --skip-download # cached sources only
bun scripts/load-vocabulary.ts             # upsert into the platform DB (idempotent:
                                           #   taxonomy by slug, words by lemma,
                                           #   senses by senseKey)
```

Re-run cadence guidance in `docs/MAINTENANCE.md`. The loader never deletes —
retire senses via `active=false`/QC flags instead.

## 5. QC report fields (`data/processed/report.json`)

| Field | Meaning |
| --- | --- |
| `pipelineVersion` | e.g. `1.0.0` |
| `totals` | `senses`, `activeSenses`, `flagged`, `words`, `multisenseWords` |
| `coverage` | `withTranslationPct`, `withExamplePct`, `curatedExamples`, `withCefrPct`, `withCategoriesPct` |
| `cefrDistribution` | counts per A1…C2/UNKNOWN |
| `posDistribution` | counts per part of speech |
| `problems` | e.g. `missing_example`, `example_missing_lemma` — per-category counts; rows are `qcStatus="FLAGGED"` with `qcNotes` |

`Sense.qcStatus` (`PASSED | FLAGGED | PENDING`) and `qcNotes` are stored per
sense; selection services and demo seeding exclude non-passing rows.

## 6. Exports & licenses of the output

- `vocabulary.json` — canonical, provenance-preserving (loader input)
- `vocabulary.csv` — flat export (senseKey, lemma, pos, definition, cefr, polish, example, categories)
- `vocabulary.sqlite` — standalone browseable snapshot
- Teacher export API re-exports the **DB** content as JSON/CSV/XLSX with the
  same attribution fields.

**License summary of shipped data:** derivative database rows carry the
FreeDict GFDL content license (translations/definitions), attribution strings
for FrequencyWords/Oxford/CEFR-J where applicable, and original curated material
from this repo. Keep the `source` columns intact when re-exporting.
