"""
pipeline/process.py — the processing steps (requirement 8).

Steps (each a function, orchestrated by run_all.py):
  2. filter_english          – English-only candidate words
  3. clean                   – dedupe translations, drop malformed
  4. extract_senses          – per (word,pos) + curated multisense overrides
  5. attach_translations     – primary + alternates with provenance
  6. integrate_cefr          – curated > CEFR-J > documented heuristic ladder
  7. build_relations         – SYNONYM via shared translation, ANTONYM pairs
  8. integrate_frequency     – corpus rank + band
  9. classify_categories     – taxonomy pattern index, 1-2 leaves + fallback
 10. generate_examples       – curated first, then POS-aware templates w/ blank
 11. quality_control         – required fields, example-lemma check, report
 12/13. exports              – SQLite + canonical JSON + CSV (deterministic)
"""

from __future__ import annotations

import csv
import json
import logging
import re
import sqlite3
import unicodedata
from collections import defaultdict
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import curated
import taxonomy
from sources import AcquiredSources, DictEntry

log = logging.getLogger("process")

DATA_DIR = Path(__file__).resolve().parent.parent / "data" / "processed"
PIPELINE_VERSION = "1.0.0"

ENGLISH_RE = re.compile(r"^[a-z][a-z'-]{1,23}$")

# Antonym pairs (symmetric). curated.py documents the intent; defined here so
# the pipeline module owns all generation logic.
ANTONYM_PAIRS: List[Tuple[str, str]] = [
    ("hot", "cold"), ("warm", "cool"), ("big", "small"), ("large", "little"),
    ("buy", "sell"), ("open", "close"), ("up", "down"), ("fast", "slow"),
    ("day", "night"), ("good", "bad"), ("new", "old"), ("young", "old"),
    ("rich", "poor"), ("happy", "sad"), ("strong", "weak"), ("wet", "dry"),
    ("full", "empty"), ("early", "late"), ("easy", "hard"), ("start", "stop"),
    ("love", "hate"), ("give", "take"), ("come", "go"), ("ask", "answer"),
    ("teach", "learn"), ("win", "lose"), ("push", "pull"), ("laugh", "cry"),
    ("clean", "dirty"), ("quiet", "loud"), ("thick", "thin"), ("wide", "narrow"),
    ("deep", "shallow"), ("heavy", "light"), ("soft", "hard"), ("smooth", "rough"),
    ("sweet", "bitter"), ("remember", "forget"), ("find", "lose"),
    ("arrive", "leave"), ("accept", "refuse"), ("include", "exclude"),
    ("succeed", "fail"), ("minimum", "maximum"), ("majority", "minority"),
    ("advantage", "disadvantage"), ("permanent", "temporary"),
    ("rare", "common"), ("absent", "present"), ("artificial", "natural"),
    ("private", "public"), ("enter", "exit"), ("arrive", "depart"),
    ("busy", "free"), ("cheap", "expensive"), ("near", "far"),
    ("safe", "dangerous"), ("brave", "afraid"), ("correct", "wrong"),
    ("light", "dark"), ("high", "low"), ("long", "short"), ("true", "false"),
    ("war", "peace"), ("question", "answer"), ("begin", "finish"),
]

# Mass nouns (no article "a") — heuristic list + suffix rules applied at runtime.
MASS_NOUN_SUFFIXES = ("ness", "tion", "ment", "ity", "ance", "ence", "hood", "ship", "ism", "age")
MASS_NOUNS = {
    "water", "milk", "bread", "rice", "money", "furniture", "information",
    "advice", "help", "work", "time", "space", "music", "art", "love",
    "happiness", "health", "peace", "traffic", "weather", "rain", "snow",
    "air", "food", "sugar", "salt", "tea", "coffee", "wine", "beer",
    "paper", "wood", "glass", "plastic", "gold", "silver", "iron", "steel",
    "knowledge", "education", "progress", "research", "practice", "training",
    "homework", "housework", "luggage", "equipment", "machinery", "currency",
}

# ---------------------------------------------------------------------------
# POS-aware example templates.  {t}=target, {other}=another noun from same
# category-agnostic small word pool.  All sentences are natural American
# English and short enough for activity displays.
# ---------------------------------------------------------------------------
NOUN_TEMPLATES = [
    "The {t} is on the table.",
    "I need a new {t} for school.",
    "She bought a {t} yesterday.",
    "This {t} looks very old.",
    "He keeps his {t} in the car.",
    "Where did you put the {t}?",
    "They sell that {t} at the store.",
    "My sister has the same {t}.",
    "A good {t} is hard to find.",
    "We talked about the {t} all evening.",
    "Can you see the {t} from here?",
    "The children played near the {t}.",
    "Every {t} has its own story.",
    "I found the {t} under the bed.",
    "The {t} belongs to my brother.",
]
MASS_TEMPLATES = [
    "We need more {t} for the trip.",
    "There is {t} in the kitchen.",
    "She studies {t} at the university.",
    "The shop sells fresh {t} every morning.",
    "He knows a lot about {t}.",
    "They saved enough {t} for the winter.",
]
VERB_TEMPLATES = [
    "I {t} every morning before work.",
    "She likes to {t} with her friends.",
    "They {t} together after class.",
    "We always {t} on the weekend.",
    "He learned how to {t} last year.",
    "Did you {t} at the party?",
    "My parents used to {t} in the garden.",
    "Please {t} carefully next time.",
]
ADJ_TEMPLATES = [
    "The weather today is very {t}.",
    "Her new apartment looks {t}.",
    "That movie was really {t}.",
    "He felt {t} after the long trip.",
    "The test was {t} for everyone.",
    "Their garden is beautiful and {t}.",
    "I think this book is quite {t}.",
]
ADV_TEMPLATES = [
    "She sings {t} in the school choir.",
    "He drives {t} in the city.",
    "They finished the work {t}.",
    "The children played {t} all afternoon.",
    "I {t} forget my keys.",
]
OTHER_TEMPLATES = NOUN_TEMPLATES

WORD_POOL = ["friend", "family", "school", "city", "morning", "garden", "market"]


def _article_for(word: str) -> str:
    return "an" if word[0] in "aeiou" else "a"


# ============================================================================
# Step 2 — English filtering
# ============================================================================

def filter_english(src: AcquiredSources) -> List[DictEntry]:
    out: List[DictEntry] = []
    seen = set()
    for e in src.freedict_entries:
        hw = e.headword.strip()
        lemma = hw.lower()
        if not ENGLISH_RE.match(lemma):
            continue
        # drop obvious multiword phrases that slipped through FreeDict POS groups
        if " " in lemma or "'" in lemma and len(lemma.split("'")[0]) < 2:
            continue
        key = (lemma, e.pos)
        if key in seen:
            continue
        seen.add(key)
        out.append(e)
    log.info("filter_english: %d -> %d POS entries", len(src.freedict_entries), len(out))
    return out


# ============================================================================
# Step 3 — cleaning (translations already cleaned in sources; final dedupe)
# ============================================================================

def clean(entries: List[DictEntry]) -> List[DictEntry]:
    out: List[DictEntry] = []
    for e in entries:
        trans: List[str] = []
        seen: set = set()
        for t in e.translations:
            t2 = unicodedata.normalize("NFC", t).strip().strip(".,;")
            if not t2 or len(t2) > 60:
                continue
            low = t2.lower()
            if low in seen:
                continue
            seen.add(low)
            trans.append(t2)
        if trans:
            out.append(DictEntry(e.headword, e.pos, e.pos_raw, trans, e.translation_notes, e.registers))
    log.info("clean: %d entries with ≥1 translation", len(out))
    return out


# ============================================================================
# Step 4/5 — sense extraction + translations
# ============================================================================

class Sense:
    __slots__ = (
        "sense_key", "lemma", "display", "pos", "definition", "definition_pl",
        "translations", "cefr", "cefr_source", "cefr_confidence", "freq_rank",
        "freq_band", "flags", "qc_status", "qc_notes", "source", "examples",
        "categories", "relations",
    )

    def __init__(self, sense_key, lemma, display, pos, definition, source):
        self.sense_key = sense_key
        self.lemma = lemma
        self.display = display
        self.pos = pos
        self.definition = definition
        self.definition_pl: Optional[str] = None
        self.translations: List[dict] = []
        self.cefr = "UNKNOWN"
        self.cefr_source: Optional[str] = None
        self.cefr_confidence = "LOW"
        self.freq_rank: Optional[int] = None
        self.freq_band: Optional[str] = None
        self.flags = {"isArchaic": False, "isTechnical": False, "isProperNoun": False}
        self.qc_status = "PASSED"
        self.qc_notes: Optional[str] = None
        self.source = source
        self.examples: List[dict] = []
        self.categories: List[dict] = []
        self.relations: List[dict] = []


def extract_senses(entries: List[DictEntry]) -> List[Sense]:
    senses: List[Sense] = []
    counters: Dict[str, int] = defaultdict(int)
    curated_words = set(curated.MULTISENSE_OVERRIDES.keys())

    # curated multisense overrides REPLACE free-dict senses for those words
    for entry in entries:
        lemma = entry.headword.lower()
        if lemma in curated_words:
            continue
        counters[lemma] += 1
        n = counters[lemma]
        key = f"{lemma}_{entry.pos}_{n:02d}"
        s = Sense(
            key, lemma, entry.headword, entry.pos,
            f'English "{entry.headword}" ({entry.pos})', "freedict-eng-pol",
        )
        s.translations = [
            {"polish": t, "primary": i == 0, "register": entry.registers[i] if i < len(entry.registers) else None,
             "source": "freedict-eng-pol"}
            for i, t in enumerate(entry.translations[:5])
        ]
        senses.append(s)

    for word, csenses in curated.MULTISENSE_OVERRIDES.items():
        lemma = word.lower()
        for i, cs in enumerate(csenses, 1):
            key = f"{lemma}_{cs['pos']}_{i:02d}"
            s = Sense(key, lemma, word, cs["pos"], cs["definition"], "curated@1")
            s.translations = [{"polish": cs["polish"], "primary": True, "register": None, "source": "curated@1"}]
            s.cefr = cs.get("cefr", "UNKNOWN")
            s.cefr_source = "curated"
            s.cefr_confidence = "HIGH"
            s.examples = [{
                "text": cs["example"],
                "blanked": blank_word(cs["example"], lemma),
                "origin": "CURATED",
                "source": "curated@1",
            }]
            senses.append(s)

    # function words (pronouns/prepositions/auxiliaries): keep FreeDict senses
    # but upgrade them with curated natural examples, CEFR and a curated
    # translation variant when missing (these words template-generate poorly).
    fw = getattr(curated, "FUNCTION_WORD_EXAMPLES", {})
    for s in senses:
        fw_data = fw.get(s.lemma)
        if not fw_data or s.examples:
            continue
        # match curated POS when possible, else first sense of the word
        if fw_data["pos"] != s.pos and any(x.pos == fw_data["pos"] for x in senses if x.lemma == s.lemma):
            continue
        for ex in fw_data["examples"]:
            blanked = blank_word(ex, s.lemma)
            if blanked:
                s.examples.append({"text": ex, "blanked": blanked, "origin": "CURATED", "source": "curated-func@1"})
        if s.cefr_source != "curated":
            s.cefr = fw_data["cefr"]
            s.cefr_source = "curated"
            s.cefr_confidence = "HIGH"
        pol = fw_data["polish"]
        # curated translation ALWAYS exists for function words and ALWAYS
        # wins primacy: mined dictionary rows for function words are often
        # phrase fragments ("filiżanka herbaty" for "of"), never real
        # translations of the bare function word.
        if not any(t["polish"] == pol for t in s.translations):
            s.translations.append({"polish": pol, "primary": True, "register": None, "source": "curated-func@1"})
        elif not any(t["source"] == "curated-func@1" for t in s.translations):
            # same text arrived via the dictionary — promote that row instead
            # of adding a duplicate, so primacy still lands on the curated text
            for t in s.translations:
                if t["polish"] == pol:
                    t["source"] = "curated-func@1"
                    break
        for t in s.translations:
            t["primary"] = t["source"] == "curated-func@1"

    log.info("extract_senses: %d senses (incl. %d curated words)",
             len(senses), len(curated_words))
    return senses


# ============================================================================
# Step 6 — CEFR integration
# ============================================================================

def integrate_cefr(senses: List[Sense], src: AcquiredSources) -> None:
    rank_by_word = {w: i + 1 for i, (w, _c) in enumerate(src.frequency)}
    for s in senses:
        if s.cefr_source == "curated":
            continue
        rank = rank_by_word.get(s.lemma)
        level = src.cefrj.lookup(s.lemma, s.pos) if src.cefrj.available else None
        if level:
            s.cefr = level
            s.cefr_source = "cefr-j"
            s.cefr_confidence = "HIGH"
        elif rank is not None:
            if rank <= 1500 and s.lemma in src.oxford:
                s.cefr = "A2"
            elif rank <= 3000:
                s.cefr = "B1"
            elif rank <= 6000:
                s.cefr = "B2"
            elif rank <= 12000:
                s.cefr = "C1"
            else:
                s.cefr = "C2"
            s.cefr_source = "heuristic:freq+oxford"
            s.cefr_confidence = "LOW"
        else:
            s.cefr = "UNKNOWN"
            s.cefr_source = None
            s.cefr_confidence = "LOW"


# ============================================================================
# Step 7 — semantic relationships
# ============================================================================

def build_relations(senses: List[Sense]) -> None:
    by_translation: Dict[str, List[str]] = defaultdict(list)
    by_lemma_pos: Dict[Tuple[str, str], Sense] = {}
    for s in senses:
        prim = next((t["polish"].lower() for t in s.translations if t["primary"]), None)
        if prim:
            by_translation[prim].append(s.sense_key)
        by_lemma_pos[(s.lemma, s.pos)] = s

    # SYNONYM: same primary Polish translation, different English words (≤3/sense)
    for key_group in by_translation.values():
        if len(key_group) < 2 or len(key_group) > 6:
            continue
        for i, a in enumerate(key_group):
            for b in key_group[i + 1:]:
                sa = next((s for s in senses if s.sense_key == a), None)
                sb = next((s for s in senses if s.sense_key == b), None)
                if not sa or not sb or sa.lemma == sb.lemma:
                    continue
                if len(sa.relations) < 3:
                    sa.relations.append({"to": b, "type": "SYNONYM"})
                if len(sb.relations) < 3:
                    sb.relations.append({"to": a, "type": "SYNONYM"})

    # ANTONYM: pairs via shared-lemma any-POS lookup
    key_sense: Dict[str, str] = {}
    for s in senses:
        key_sense.setdefault(s.lemma, s.sense_key)
    for a, b in ANTONYM_PAIRS:
        sa_key = key_sense.get(a.lower())
        sb_key = key_sense.get(b.lower())
        if not sa_key or not sb_key or sa_key == sb_key:
            continue
        sa = next(s for s in senses if s.sense_key == sa_key)
        sb = next(s for s in senses if s.sense_key == sb_key)
        sa.relations.append({"to": sb_key, "type": "ANTONYM"})
        sb.relations.append({"to": sa_key, "type": "ANTONYM"})
    log.info(
        "relations: %d total",
        sum(1 for s in senses for _ in s.relations),
    )


# ============================================================================
# Step 8 — frequency
# ============================================================================

def integrate_frequency(senses: List[Sense], src: AcquiredSources) -> None:
    rank_by_word = {w: i + 1 for i, (w, _c) in enumerate(src.frequency)}
    for s in senses:
        rank = rank_by_word.get(s.lemma)
        s.freq_rank = rank
        if rank is None:
            s.freq_band = "rarer"
        elif rank <= 1000:
            s.freq_band = "top1000"
        elif rank <= 2000:
            s.freq_band = "top2000"
        elif rank <= 5000:
            s.freq_band = "top5000"
        elif rank <= 10000:
            s.freq_band = "top10000"
        else:
            s.freq_band = "rarer"


# ============================================================================
# Step 9 — category classification
# ============================================================================

def classify_categories(senses: List[Sense]) -> None:
    index = taxonomy.build_pattern_index()
    assigned = 0
    for s in senses:
        if s.sense_key.endswith(tuple(f"_{i:02d}" for i in range(1, 5))) and any(
            s.lemma == w.lower() for w in curated.MULTISENSE_OVERRIDES
        ):
            # curated senses carry explicit categories
            for word, csenses in curated.MULTISENSE_OVERRIDES.items():
                if word.lower() != s.lemma:
                    continue
                for cs in csenses:
                    if cs["pos"] == s.pos and cs["polish"] == (s.translations[0]["polish"] if s.translations else ""):
                        for j, slug in enumerate(cs.get("categories", [])):
                            if slug in taxonomy.NODES_BY_SLUG:
                                s.categories.append({"slug": slug, "isPrimary": j == 0})
                        break
            if s.categories:
                assigned += 1
                continue
        text = f"{s.lemma} {s.definition.lower()} " + " ".join(
            t["polish"].lower() for t in s.translations
        )
        hits: List[str] = []
        seen = set()
        for pattern, slug in index:
            if pattern.search(text):
                if slug in seen:
                    continue
                seen.add(slug)
                hits.append(slug)
                if len(hits) >= 2:
                    break
        if not hits:
            hits = [taxonomy.GENERAL_LEAF]
        for j, slug in enumerate(hits):
            s.categories.append({"slug": slug, "isPrimary": j == 0})
        assigned += 1
    log.info("categories assigned to %d/%d senses", assigned, len(senses))


# ============================================================================
# Step 10 — example sentences
# ============================================================================

def blank_word(text: str, word: str) -> Optional[str]:
    pattern = re.compile(r"\b" + re.escape(word) + r"\b", re.IGNORECASE)
    if not pattern.search(text):
        return None
    return pattern.sub("____", text)


def is_mass_noun(lemma: str) -> bool:
    return lemma in MASS_NOUNS or lemma.endswith(MASS_NOUN_SUFFIXES)


def _templates_for(pos: str, lemma: str) -> List[str]:
    if pos == "verb":
        return VERB_TEMPLATES
    if pos == "adjective":
        return ADJ_TEMPLATES
    if pos == "adverb":
        return ADV_TEMPLATES
    if pos == "noun":
        return MASS_TEMPLATES if is_mass_noun(lemma) else NOUN_TEMPLATES
    return OTHER_TEMPLATES


def generate_examples(senses: List[Sense]) -> None:
    generated = 0
    for s in senses:
        if s.examples:
            continue
        templates = _templates_for(s.pos, s.lemma)
        # deterministic pick: hash of sense_key
        idx = sum(ord(ch) for ch in s.sense_key) % len(templates)
        text = templates[idx].format(t=s.lemma)
        blanked = blank_word(text, s.lemma)
        if blanked is None:
            continue
        s.examples.append({"text": text, "blanked": blanked, "origin": "GENERATED", "source": "template-gen@1"})
        generated += 1
    log.info("examples: %d generated (%d curated preexisting)",
             generated, sum(1 for s in senses if s.examples and s.examples[0]["origin"] == "CURATED"))


# ============================================================================
# Step 11 — quality control
# ============================================================================

def quality_control(senses: List[Sense]) -> dict:
    flagged = 0
    seen_keys = set()
    problems = defaultdict(int)
    for s in senses:
        if s.sense_key in seen_keys:
            s.qc_status = "FLAGGED"
            s.qc_notes = "duplicate sense key"
            problems["duplicate_key"] += 1
        seen_keys.add(s.sense_key)
        if not s.translations:
            s.qc_status = "FLAGGED"
            s.qc_notes = "missing translation"
            problems["missing_translation"] += 1
        if not s.examples:
            s.qc_status = "FLAGGED"
            s.qc_notes = (s.qc_notes or "") + "; missing example"
            problems["missing_example"] += 1
        else:
            ex = s.examples[0]
            if blank_word(ex["text"], s.lemma) is None:
                s.qc_status = "FLAGGED"
                s.qc_notes = (s.qc_notes or "") + "; example lacks target lemma"
                problems["example_missing_lemma"] += 1
        if s.qc_status == "FLAGGED":
            flagged += 1

    active = [s for s in senses if s.qc_status != "FLAGGED"]
    multi = defaultdict(int)
    for s in active:
        multi[s.lemma] += 1
    multisense_words = sum(1 for c in multi.values() if c > 1)

    cefr_dist = defaultdict(int)
    for s in active:
        cefr_dist[s.cefr] += 1
    pos_dist = defaultdict(int)
    for s in active:
        pos_dist[s.pos] += 1
    with_examples = sum(1 for s in active if s.examples)
    curated_examples = sum(
        1 for s in active if s.examples and s.examples[0]["origin"] == "CURATED"
    )

    report = {
        "pipelineVersion": PIPELINE_VERSION,
        "totals": {
            "senses": len(senses),
            "activeSenses": len(active),
            "flagged": flagged,
            "words": len({s.lemma for s in active}),
            "multisenseWords": multisense_words,
        },
        "coverage": {
            "withTranslationPct": round(100 * sum(1 for s in active if s.translations) / max(1, len(active)), 1),
            "withExamplePct": round(100 * with_examples / max(1, len(active)), 1),
            "curatedExamples": curated_examples,
            "withCefrPct": round(100 * sum(1 for s in active if s.cefr != "UNKNOWN") / max(1, len(active)), 1),
            "withCategoriesPct": round(100 * sum(1 for s in active if s.categories) / max(1, len(active)), 1),
        },
        "cefrDistribution": dict(sorted(cefr_dist.items())),
        "posDistribution": dict(sorted(pos_dist.items(), key=lambda kv: -kv[1])),
        "problems": dict(problems),
    }
    log.info("QC: %d active, %d flagged, %.1f%% examples, %.1f%% CEFR",
             len(active), flagged, report["coverage"]["withExamplePct"],
             report["coverage"]["withCefrPct"])
    return report


# ============================================================================
# Steps 12/13 — exports
# ============================================================================

def _sense_dict(s: Sense) -> dict:
    return {
        "senseKey": s.sense_key,
        "lemma": s.lemma,
        "display": s.display,
        "pos": s.pos,
        "definition": s.definition,
        "definitionPl": s.definition_pl,
        "cefr": s.cefr,
        "cefrSource": s.cefr_source,
        "cefrConfidence": s.cefr_confidence,
        "freqRank": s.freq_rank,
        "freqBand": s.freq_band,
        "isArchaic": s.flags["isArchaic"],
        "isTechnical": s.flags["isTechnical"],
        "isProperNoun": s.flags["isProperNoun"],
        "qcStatus": s.qc_status,
        "source": s.source,
        "translations": s.translations,
        "examples": s.examples,
        "categories": s.categories,
        "relations": s.relations,
    }


def export_json(senses: List[Sense], src: AcquiredSources, report: dict) -> Path:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    active = [s for s in senses if s.qc_status != "FLAGGED"]
    payload = {
        "meta": {
            "generatedAt": __import__("datetime").datetime.utcnow().isoformat() + "Z",
            "pipelineVersion": PIPELINE_VERSION,
            "sources": src.source_strings(),
            "stats": {
                "words": len({s.lemma for s in active}),
                "senses": len(senses),
                "activeSenses": len(active),
            },
        },
        "taxonomy": taxonomy.NODES,
        "senses": sorted((_sense_dict(s) for s in senses), key=lambda d: d["senseKey"]),
    }
    out = DATA_DIR / "vocabulary.json"
    out.write_text(json.dumps(payload, ensure_ascii=False, indent=1, sort_keys=False), encoding="utf-8")
    # side artifacts
    (DATA_DIR / "taxonomy.json").write_text(
        json.dumps({"taxonomy": taxonomy.NODES}, ensure_ascii=False, indent=1), encoding="utf-8")
    (DATA_DIR / "report.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    log.info("export_json: %s (%d senses, %.1f KB)", out, len(active), out.stat().st_size / 1024)
    return out


def export_csv(senses: List[Sense]) -> Path:
    out = DATA_DIR / "vocabulary.csv"
    cols = ["sense_key", "lemma", "pos", "definition", "cefr", "cefr_confidence",
            "cefr_source", "freq_rank", "freq_band", "polish_primary", "polish_all",
            "categories", "example", "example_origin", "source"]
    with out.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(cols)
        for s in sorted(senses, key=lambda x: x.sense_key):
            prim = next((t["polish"] for t in s.translations if t["primary"]), "")
            all_t = "|".join(t["polish"] for t in s.translations)
            ex = s.examples[0] if s.examples else {}
            w.writerow([
                s.sense_key, s.lemma, s.pos, s.definition, s.cefr, s.cefr_confidence,
                s.cefr_source or "", s.freq_rank or "", s.freq_band or "",
                prim, all_t, "|".join(c["slug"] for c in s.categories),
                ex.get("text", ""), ex.get("origin", ""), s.source or "",
            ])
    log.info("export_csv: %s", out)
    return out


def export_sqlite(senses: List[Sense], src: AcquiredSources) -> Path:
    out = DATA_DIR / "vocabulary.sqlite"
    if out.exists():
        out.unlink()
    con = sqlite3.connect(out)
    cur = con.cursor()
    cur.executescript(
        """
        CREATE TABLE words(lemma TEXT PRIMARY KEY, display TEXT NOT NULL);
        CREATE TABLE senses(
          sense_key TEXT PRIMARY KEY, lemma TEXT NOT NULL, pos TEXT NOT NULL,
          definition TEXT, cefr TEXT, cefr_source TEXT, cefr_confidence TEXT,
          freq_rank INTEGER, freq_band TEXT, qc_status TEXT, source TEXT,
          FOREIGN KEY(lemma) REFERENCES words(lemma));
        CREATE TABLE translations(sense_key TEXT, polish TEXT, primary_flag INTEGER,
          register TEXT, source TEXT, FOREIGN KEY(sense_key) REFERENCES senses(sense_key));
        CREATE TABLE examples(sense_key TEXT, text TEXT, blanked TEXT, origin TEXT,
          source TEXT, FOREIGN KEY(sense_key) REFERENCES senses(sense_key));
        CREATE TABLE categories(slug TEXT PRIMARY KEY, name_en TEXT, name_pl TEXT,
          level INTEGER, parent_slug TEXT);
        CREATE TABLE sense_categories(sense_key TEXT, category_slug TEXT, is_primary INTEGER,
          FOREIGN KEY(sense_key) REFERENCES senses(sense_key));
        CREATE TABLE relations(from_sense TEXT, to_sense TEXT, type TEXT,
          FOREIGN KEY(from_sense) REFERENCES senses(sense_key));
        CREATE TABLE sources(name TEXT, version TEXT, url TEXT, license TEXT);
        CREATE INDEX idx_senses_lemma ON senses(lemma);
        CREATE INDEX idx_senses_cefr ON senses(cefr);
        CREATE INDEX idx_translations_polish ON translations(polish);
        """
    )
    words_by_lemma: dict = {}
    for s in senses:
        words_by_lemma.setdefault(s.lemma, s.display)
    cur.executemany("INSERT INTO words VALUES(?,?)",
                    sorted(words_by_lemma.items()))
    cur.executemany(
        "INSERT INTO senses VALUES(?,?,?,?,?,?,?,?,?,?,?)",
        [(s.sense_key, s.lemma, s.pos, s.definition, s.cefr, s.cefr_source,
          s.cefr_confidence, s.freq_rank, s.freq_band, s.qc_status, s.source)
         for s in senses])
    cur.executemany("INSERT INTO translations VALUES(?,?,?,?,?)",
                    [(s.sense_key, t["polish"], 1 if t["primary"] else 0, t.get("register"),
                      t.get("source")) for s in senses for t in s.translations])
    cur.executemany("INSERT INTO examples VALUES(?,?,?,?,?)",
                    [(s.sense_key, e["text"], e.get("blanked"), e["origin"], e.get("source"))
                     for s in senses for e in s.examples])
    cur.executemany("INSERT INTO categories VALUES(?,?,?,?,?)",
                    [(n["slug"], n["nameEn"], n["namePl"], n["level"], n["parentSlug"])
                     for n in taxonomy.NODES])
    cur.executemany("INSERT INTO sense_categories VALUES(?,?,?)",
                    [(s.sense_key, c["slug"], 1 if c.get("isPrimary") else 0)
                     for s in senses for c in s.categories])
    cur.executemany("INSERT INTO relations VALUES(?,?,?)",
                    [(s.sense_key, r["to"], r["type"]) for s in senses for r in s.relations])
    cur.executemany("INSERT INTO sources VALUES(?,?,?,?)",
                    [(s2["name"], s2["version"], s2["url"], s2["license"]) for s2 in src.source_strings()])
    con.commit()
    con.close()
    log.info("export_sqlite: %s", out)
    return out
