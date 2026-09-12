"""
pipeline/sources.py — dataset acquisition with provenance.

Downloads (and caches) every external source, then parses it into plain
Python structures.  All facts produced later carry the `source` string
exported from this module, so provenance flows into the database and the
canonical JSON export.

Sources
-------
freedict-eng-pol@0.2.1   English-Polish FreeDict dictionary (Piotrowski+Saloni),
                         GNU GPL 3+ (XML application) / GNU GFDL 1.2+ (content).
                         The upstream TEI master file is split by XInclude into
                         per-letter files; we download all 26 letters, stitch a
                         single TEI document and validate size > 500 KB.
frequencywords-en-2018   OpenSubtitles 2018 top-50k English frequency list
                         (hermitdave/FrequencyWords).  Format: "word count".
oxford3000               The Oxford 3000 word list (plain text, UTF-8 BOM).
                         Used as an A2-B1 quality/level anchor set.
cefr-j@2020              CEFR-J wordlist (best effort; several mirror URLs are
                         probed, all may 404 -> `cefrj_available=False` and the
                         documented heuristic ladder is used instead).
ngsl@2018                NGSL mirror (best effort; on failure we fall back to
                         the top-2800 words of the frequency list, flagged as
                         "ngsl-approx").

Everything is cached under pipeline/.cache/ with a manifest recording
url + sha256 + size + timestamp, so re-runs are idempotent and offline.
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
import time
import unicodedata
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List, Optional, Tuple

log = logging.getLogger("vocab.sources")

PIPELINE_DIR = Path(__file__).resolve().parent
CACHE_DIR = PIPELINE_DIR / ".cache"
CACHE_MANIFEST = CACHE_DIR / "manifest.json"

# ---------------------------------------------------------------------------
# URLs (probed in order; first success wins)
# ---------------------------------------------------------------------------

FREEDICT_BASE = "https://raw.githubusercontent.com/freedict/fd-dictionaries/master/eng-pol"
FREEDICT_MAIN_URL = f"{FREEDICT_BASE}/eng-pol.tei"
FREEDICT_LETTER_URL = FREEDICT_BASE + "/letters/{letter}.xml"
FREEDICT_LETTERS = [chr(c) for c in range(ord("a"), ord("z") + 1)]

# NOTE: the URL given in the task spec
#   https://raw.githubusercontent.com/hermitdave/FrequencyWords/raw/master/content/2018/en/en_50k.txt
# 404s (the path contains "/raw/" twice).  The canonical raw URL is used instead.
FREQ_PRIMARY_URL = "https://raw.githubusercontent.com/hermitdave/FrequencyWords/raw/master/content/2018/en/en_50k.txt"
FREQ_FALLBACK_URL = "https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/en/en_50k.txt"

OXFORD_URL = "https://raw.githubusercontent.com/sapbmw/The-Oxford-3000/master/The_Oxford_3000.txt"

CEFRJ_URLS = [
    "https://raw.githubusercontent.com/openlanguageprofiles/olp-cefrj/main/cefrj/vocabulary/total.csv",
    "https://raw.githubusercontent.com/openlanguageprofiles/olp-cefrj/main/cefr-vocab/cefrj.csv",
    "https://raw.githubusercontent.com/openlanguageprofiles/olp-cefrj/master/cefrj/vocabulary/total.csv",
    "https://raw.githubusercontent.com/openlanguageprofiles/olp-cefrj/master/cefrj/vocabulary/cefrj.csv",
    "https://raw.githubusercontent.com/tyypgzl/cefr-j/main/README.md",
]

NGSL_URLS = [
    "https://raw.githubusercontent.com/jheretical/NGSL/main/NGSL.txt",
    "https://raw.githubusercontent.com/jheretical/NGSL/master/NGSL.txt",
]

TEI_NS = "http://www.tei-c.org/ns/1.0"

# ---------------------------------------------------------------------------
# POS normalisation (FreeDict POS letter -> canonical platform POS)
# ---------------------------------------------------------------------------

_POS_CANON: Dict[str, str] = {
    "n": "noun",
    "v": "verb",
    "adj": "adjective",
    "adv": "adverb",
    "prep": "preposition",
    "pron": "pronoun",
    "num": "numeral",
    "interj": "interjection",
    "conj": "conjunction",
    "part": "particle",
    "abbr": "abbreviation",
    "phrase": "phrase",
}

# canonical POS -> code used in sense keys (bank_n_01)
POS_CODE: Dict[str, str] = {
    "noun": "n",
    "verb": "v",
    "adjective": "adj",
    "adverb": "adv",
    "preposition": "prep",
    "pronoun": "pron",
    "numeral": "num",
    "interjection": "interj",
    "conjunction": "conj",
    "particle": "part",
    "abbreviation": "abbr",
    "phrase": "phr",
    "other": "o",
}


def canon_pos(raw: Optional[str]) -> str:
    """FreeDict POS string ('N', 'V', 'Adj', ...) -> canonical name."""
    if not raw:
        return "other"
    key = raw.strip().lower()
    if key in _POS_CANON:
        return _POS_CANON[key]
    # some TEI files spell them out
    for canon in _POS_CANON.values():
        if key == canon:
            return canon
    return "other"


def pos_code(pos: str) -> str:
    return POS_CODE.get(pos, "o")


# ---------------------------------------------------------------------------
# Download cache
# ---------------------------------------------------------------------------


class SourceError(RuntimeError):
    pass


@dataclass
class CachedFile:
    url: str
    path: Path
    sha256: str
    size: int
    timestamp: str


class Cache:
    """Idempotent download cache with a JSON manifest (url -> file info)."""

    def __init__(self, cache_dir: Path = CACHE_DIR):
        self.cache_dir = cache_dir
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self.manifest_path = cache_dir / "manifest.json"
        self.manifest: Dict[str, dict] = {}
        if self.manifest_path.exists():
            try:
                self.manifest = json.loads(self.manifest_path.read_text(encoding="utf-8"))
            except Exception:
                self.manifest = {}

    def _save_manifest(self) -> None:
        self.manifest_path.write_text(
            json.dumps(self.manifest, indent=2, sort_keys=True), encoding="utf-8"
        )

    def get(self, url: str, filename: str, *, timeout: int = 180, retries: int = 3,
            min_size: int = 0, force: bool = False) -> Optional[CachedFile]:
        """Return a CachedFile for `url`, downloading it if needed.

        Never raises on network failure: returns None and logs a warning
        (the pipeline must survive per-source failures).
        """
        dest = self.cache_dir / filename
        info = self.manifest.get(url)
        if not force and info and dest.exists() and info.get("size") == dest.stat().st_size:
            return CachedFile(url=url, path=dest, sha256=info["sha256"],
                              size=info["size"], timestamp=info["timestamp"])
        last_err: Optional[Exception] = None
        for attempt in range(1, retries + 1):
            try:
                t0 = time.time()
                req = urllib.request.Request(url, headers={"User-Agent": "vocab-pipeline/1.0"})
                with urllib.request.urlopen(req, timeout=timeout) as resp:
                    data = resp.read()
                if min_size and len(data) < min_size:
                    raise SourceError(
                        f"{url}: downloaded {len(data)} bytes < required {min_size}")
                sha = hashlib.sha256(data).hexdigest()
                dest.write_bytes(data)
                ts = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
                self.manifest[url] = {
                    "file": dest.name, "sha256": sha, "size": len(data), "timestamp": ts,
                }
                self._save_manifest()
                log.info("downloaded %s (%d bytes, %.1fs)", url, len(data), time.time() - t0)
                return CachedFile(url=url, path=dest, sha256=sha, size=len(data), timestamp=ts)
            except Exception as exc:  # noqa: BLE001 - deliberate broad catch
                last_err = exc
                log.warning("download attempt %d/%d failed for %s: %s",
                            attempt, retries, url, exc)
                time.sleep(2 * attempt)
        log.error("giving up on %s: %s", url, last_err)
        return None


# ---------------------------------------------------------------------------
# FreeDict eng-pol
# ---------------------------------------------------------------------------

# Polish qualifier markers that appear inside translation quotes, e.g.
# "atakować (kogoś)" or "抓住 (pot.)" -> move to notes/register.
_PAREN_RE = re.compile(r"\s*\(([^()]*)\)\s*")
_ANNOT_RE = re.compile(r"[;,/]\s*$")

REGISTER_MARKERS = {
    "pot.": "informal", "potocznie": "informal", "kolokw.": "informal",
    "dawniej": "archaic", "przest.": "archaic", "arch.": "archaic",
    "przen.": "figurative", "żart.": "humorous", "wulg.": "vulgar",
    "lit.": "literary", "techn.": "technical", "zawod.": "technical",
    "nauk.": "technical", "przysł.": "proverb", "dk": None, "ndk": None,
}
# dk = dokonane (perfective), ndk = niedokonane (imperfective) — aspect notes


@dataclass
class DictEntry:
    """One parsed FreeDict entry (headword may yield several POS groups)."""
    headword: str                 # original casing, e.g. "Warsaw"
    pos: str                      # canonical POS ("noun", "verb", ...)
    pos_raw: str                  # raw TEI value ("N")
    translations: List[str]       # cleaned Polish translations
    translation_notes: List[Optional[str]]  # qualifier extracted from each trans.
    registers: List[Optional[str]]          # register marker per translation


def _clean_polish(text: str) -> Tuple[str, Optional[str], Optional[str]]:
    """Clean a raw Polish translation string.

    Returns (clean_translation, note, register).  Parenthetical qualifiers are
    moved out of the translation into note/register, e.g.
    "atakować (kogoś)" -> ("atakować", "kogoś", None)
    "zamknąć (pot.)"   -> ("zamknąć", None, "informal")
    """
    text = unicodedata.normalize("NFC", text)
    notes: List[str] = []
    register: Optional[str] = None

    def _grab(m: "re.Match[str]") -> str:
        inner = m.group(1).strip()
        if inner in REGISTER_MARKERS:
            reg = REGISTER_MARKERS[inner]
            if reg:
                register = reg
        elif inner:
            notes.append(inner)
        return " "

    text = _PAREN_RE.sub(_grab, text)
    text = re.sub(r"\s+", " ", text).strip(" ,;.-–—")
    text = _ANNOT_RE.sub("", text).strip()
    note = "; ".join(notes) if notes else None
    return text, note, register


def _translation_quote_ok(quote_text: str, lang: Optional[str]) -> bool:
    """Skip English-side quotes (collocations/idioms) inside translation cits."""
    if lang == "en":
        return False
    return True


def parse_freedict_tei(tei_path: Path) -> Tuple[List[DictEntry], str]:
    """Parse a (stitched) FreeDict TEI file.

    Returns (entries, edition).  For each <entry>:
      - headword:  <form type="lemma"><form type="orth"> or <orth>
      - pos:       <gramGrp><gram type="pos"> or <gramGrp><pos>
      - translations: <cit type="trans"><quote> (Polish), skipping quotes that
        are English collocations nested inside <cit type="idiom|colloc">.
    """
    tree = ET.parse(tei_path)
    root = tree.getroot()

    edition = "unknown"
    ed_el = root.find(f".//{{{TEI_NS}}}edition")
    if ed_el is not None and ed_el.text:
        edition = ed_el.text.strip()

    entries: List[DictEntry] = []
    for entry in root.iter(f"{{{TEI_NS}}}entry"):
        headwords: List[str] = []
        # headword forms: <form type="lemma"> wrapper (newer) or direct <orth>
        for form in entry.iter(f"{{{TEI_NS}}}form"):
            if form.get("type") in ("lemma", "hyperonym", None):
                for orth in form.findall(f"{{{TEI_NS}}}orth"):
                    if orth.text:
                        headwords.append(orth.text.strip())
        for orth in entry.findall(f"{{{TEI_NS}}}form/{{{TEI_NS}}}orth"):
            if orth.text and orth.text.strip() not in headwords:
                headwords.append(orth.text.strip())

        if not headwords:
            continue
        headword = headwords[0]

        pos_raw = ""
        pos_el = entry.find(f"{{{TEI_NS}}}gramGrp/{{{TEI_NS}}}gram[@type='pos']")
        if pos_el is None:
            pos_el = entry.find(f"{{{TEI_NS}}}gramGrp/{{{TEI_NS}}}pos")
        if pos_el is not None and (pos_el.text or "").strip():
            pos_raw = pos_el.text.strip()
        elif pos_el is not None and pos_el.get("value"):
            pos_raw = pos_el.get("value").strip()
        pos = canon_pos(pos_raw)

        # Walk the sense tree, tracking whether we are inside an idiom/colloc
        # citation (their English quotes are not translations).
        translations: List[Tuple[str, Optional[str], Optional[str]]] = []

        def walk(el: ET.Element, inside_block: bool) -> None:
            tag = el.tag
            now_inside = inside_block
            if tag == f"{{{TEI_NS}}}cit" and el.get("type") in ("idiom", "colloc"):
                now_inside = True
            if (tag == f"{{{TEI_NS}}}cit" and el.get("type") in ("trans", "translation")
                    and not now_inside):
                for quote in el.findall(f"{{{TEI_NS}}}quote"):
                    lang = quote.get("{http://www.w3.org/XML/1998/namespace}lang")
                    text = "".join(quote.itertext()).strip()
                    if text and _translation_quote_ok(text, lang):
                        translations.append(_clean_polish(text))
            for child in el:
                walk(child, now_inside)

        for sense in entry:
            walk(sense, False)

        if not translations:
            continue
        # dedupe translations, keep order
        seen = set()
        t_clean: List[str] = []
        t_notes: List[Optional[str]] = []
        t_regs: List[Optional[str]] = []
        for trans, note, reg in translations:
            if not trans or trans.lower() in seen:
                continue
            seen.add(trans.lower())
            t_clean.append(trans)
            t_notes.append(note)
            t_regs.append(reg)
        if not t_clean:
            continue
        entries.append(DictEntry(
            headword=headword, pos=pos, pos_raw=pos_raw,
            translations=t_clean, translation_notes=t_notes, registers=t_regs,
        ))
    return entries, edition


def stitch_freedict(cache: Cache, force: bool = False) -> Optional[Path]:
    """Download main TEI + all 26 letter files, stitch one TEI document.

    Validates the combined document is > 500 KB.  Returns the stitched path
    or None on failure.
    """
    main = cache.get(FREEDICT_MAIN_URL, "freedict-eng-pol.tei",
                     timeout=180, retries=3, force=force)
    if main is None:
        return None
    header_xml = main.path.read_text(encoding="utf-8", errors="replace")
    m = re.search(r"<teiHeader>.*?</teiHeader>", header_xml, re.S)
    if not m:
        log.warning("freedict: no teiHeader found in main file")
        m = re.search(r"<titleStmt>.*?</titleStmt>", header_xml, re.S)
        header_inner = m.group(0) if m else "<titleStmt><title>eng-pol</title></titleStmt>"
        header_xml = f"<teiHeader>{header_inner}</teiHeader>"
    else:
        header_xml = m.group(0)

    body_parts: List[str] = []
    ok_letters = 0
    for letter in FREEDICT_LETTERS:
        cf = cache.get(FREEDICT_LETTER_URL.format(letter=letter),
                       f"freedict-eng-pol-{letter}.xml", timeout=180, retries=3,
                       force=force)
        if cf is None:
            log.warning("freedict: letter %s unavailable, continuing", letter)
            continue
        text = cf.path.read_text(encoding="utf-8", errors="replace")
        dm = re.search(r"<div\b.*", text, re.S)
        if not dm:
            continue
        chunk = dm.group(0)
        # strip trailing junk after the closing </div>
        end = chunk.rfind("</div>")
        if end == -1:
            continue
        chunk = chunk[: end + len("</div>")]
        body_parts.append(chunk)
        ok_letters += 1

    if ok_letters == 0:
        log.error("freedict: no letter files could be downloaded")
        return None

    combined = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<TEI xmlns="http://www.tei-c.org/ns/1.0" version="5.0">\n'
        f"{header_xml}\n"
        "<text><body>\n" + "\n".join(body_parts) + "\n</body></text>\n</TEI>\n"
    )
    out = cache.cache_dir / "freedict-eng-pol-combined.tei"
    out.write_text(combined, encoding="utf-8")
    size = out.stat().st_size
    if size < 500_000:
        log.error("freedict: stitched TEI only %d bytes (<500 KB) — treating as failure", size)
        return None
    log.info("freedict: stitched %d letter files, %d bytes, %d '<entry' markers",
             ok_letters, size, combined.count("<entry"))
    # record the stitched artefact in the manifest for provenance
    cache.manifest["stitched:freedict-eng-pol"] = {
        "file": out.name,
        "sha256": hashlib.sha256(combined.encode("utf-8")).hexdigest(),
        "size": size,
        "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "letters": ok_letters,
    }
    cache._save_manifest()
    return out


# ---------------------------------------------------------------------------
# Frequency list
# ---------------------------------------------------------------------------


def parse_frequency(path: Path) -> List[Tuple[str, int]]:
    """Parse "word count" lines -> [(word, rank)] with 1-based rank."""
    out: List[Tuple[str, int]] = []
    seen = set()
    rank = 0
    for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
        parts = line.strip().split()
        if len(parts) != 2:
            continue
        word, _count = parts
        if not re.fullmatch(r"[a-z][a-z'-]*", word):
            continue
        if word in seen:
            continue
        seen.add(word)
        rank += 1
        out.append((word, rank))
    return out


# ---------------------------------------------------------------------------
# Oxford 3000
# ---------------------------------------------------------------------------


def parse_oxford(path: Path) -> set:
    words = set()
    for line in path.read_text(encoding="utf-8-sig", errors="replace").splitlines():
        w = line.strip().lower()
        if re.fullmatch(r"[a-z][a-z'-]*", w):
            words.add(w)
    return words


# ---------------------------------------------------------------------------
# CEFR-J (best effort) and NGSL (best effort)
# ---------------------------------------------------------------------------


def _head_ok(url: str, timeout: int = 25) -> bool:
    try:
        req = urllib.request.Request(url, method="HEAD",
                                     headers={"User-Agent": "vocab-pipeline/1.0"})
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status == 200
    except Exception:
        return False


@dataclass
class CefrjData:
    available: bool = False
    url: Optional[str] = None
    # word -> {pos_canonical: level}
    levels: Dict[str, Dict[str, str]] = field(default_factory=dict)

    def lookup(self, word: str, pos: str) -> Optional[str]:
        by_pos = self.levels.get(word)
        if not by_pos:
            return None
        if pos in by_pos:
            return by_pos[pos]
        return by_pos.get("all")


def parse_cefrj_csv(path: Path) -> Dict[str, Dict[str, str]]:
    """Parse a CEFR-J CSV (columns include headword/word, POS, level)."""
    import csv

    levels: Dict[str, Dict[str, str]] = {}
    with path.open(encoding="utf-8-sig", errors="replace") as fh:
        sample = fh.read(4096)
        fh.seek(0)
        dialect = "excel-tab" if "\t" in sample and "," not in sample.splitlines()[0] else "excel"
        reader = csv.reader(fh, dialect=dialect)
        rows = list(reader)
    if not rows:
        return levels
    header = [h.strip().lower() for h in rows[0]]
    def col(*names: str) -> Optional[int]:
        for n in names:
            if n in header:
                return header.index(n)
        return None
    w_i = col("headword", "word", "lemma")
    p_i = col("pos", "partofspeech")
    l_i = col("level", "cefr", "cefrlevel")
    if w_i is None or l_i is None:
        # assume word,level columns
        valid = {"A1", "A2", "B1", "B2", "C1", "C2"}
        for row in rows:
            if len(row) >= 2 and row[0].strip() and row[1].strip()[:2] in valid:
                levels.setdefault(row[0].strip().lower(), {})["all"] = row[1].strip()
        return levels
    for row in rows[1:]:
        if len(row) <= max(x for x in (w_i, p_i, l_i) if x is not None):
            continue
        word = row[w_i].strip().lower()
        level = row[l_i].strip().upper()
        if not word or level not in {"A1", "A2", "B1", "B2", "C1", "C2"}:
            continue
        pos = canon_pos(row[p_i]) if p_i is not None and row[p_i].strip() else "all"
        levels.setdefault(word, {})[pos] = level
    return levels


def fetch_cefrj(cache: Cache) -> CefrjData:
    """Try every known CEFR-J mirror; graceful fallback (available=False)."""
    for url in CEFRJ_URLS:
        try:
            cf = cache.get(url, "cefrj.csv", timeout=60, retries=2)
            if cf is None:
                continue
            levels = parse_cefrj_csv(cf.path)
            if levels:
                log.info("cefr-j: parsed %d words from %s", len(levels), url)
                return CefrjData(available=True, url=url, levels=levels)
        except Exception as exc:  # noqa: BLE001
            log.warning("cefr-j: %s failed: %s", url, exc)
    log.warning("cefr-j: no mirror reachable -> heuristic CEFR ladder will be used "
                "(cefrj_available=False)")
    return CefrjData(available=False)


def fetch_ngsl(cache: Cache) -> Tuple[set, Optional[str]]:
    """NGSL best effort.  Returns (wordset, source_string_or_None)."""
    for url in NGSL_URLS:
        cf = cache.get(url, "ngsl.txt", timeout=60, retries=2)
        if cf is None:
            continue
        words = set()
        for line in cf.path.read_text(encoding="utf-8", errors="replace").splitlines():
            w = line.strip().lower()
            if re.fullmatch(r"[a-z][a-z'-]*", w):
                words.add(w)
        if words:
            log.info("ngsl: parsed %d words from %s", len(words), url)
            return words, "ngsl@2018"
    log.warning("ngsl: no mirror reachable -> falling back to top-2800 of the "
                "frequency list (flagged as ngsl-approx)")
    return set(), None


# ---------------------------------------------------------------------------
# Bundled emergency fallback lexicon (only used if FreeDict fails entirely)
# ---------------------------------------------------------------------------


def load_fallback_lexicon() -> List[DictEntry]:
    """Load the hand-authored emergency fallback lexicon.

    This is ONLY used when the FreeDict download failed completely; the
    normal path is the real FreeDict data.
    """
    try:
        from pipeline.data.fallback_lexicon import FALLBACK_LEXICON, FALLBACK_EDITION
    except Exception as exc:  # noqa: BLE001
        log.error("fallback lexicon unavailable: %s", exc)
        return []
    entries: List[DictEntry] = []
    for word, groups in FALLBACK_LEXICON.items():
        for pos_raw, translations in groups:
            pos = canon_pos(pos_raw)
            t_clean, t_notes, t_regs = [], [], []
            seen = set()
            for t in translations:
                clean, note, reg = _clean_polish(t)
                if not clean or clean.lower() in seen:
                    continue
                seen.add(clean.lower())
                t_clean.append(clean)
                t_notes.append(note)
                t_regs.append(reg)
            if t_clean:
                entries.append(DictEntry(
                    headword=word, pos=pos, pos_raw=pos_raw,
                    translations=t_clean, translation_notes=t_notes, registers=t_regs,
                ))
    log.warning("using bundled fallback lexicon edition %s (%d entries)",
                FALLBACK_EDITION, len(entries))
    return entries


# ---------------------------------------------------------------------------
# Top-level acquisition
# ---------------------------------------------------------------------------


@dataclass
class AcquiredSources:
    freedict_entries: List[DictEntry] = field(default_factory=list)
    freedict_edition: str = "0.2.1"
    freedict_used_fallback: bool = False
    frequency: List[Tuple[str, int]] = field(default_factory=list)
    oxford: set = field(default_factory=set)
    cefrj: CefrjData = field(default_factory=CefrjData)
    ngsl: set = field(default_factory=set)
    ngsl_source: str = "ngsl-approx:frequencywords-en-2018"
    ngsl_is_approx: bool = True
    cache: Cache = None  # type: ignore[assignment]

    def source_strings(self) -> List[dict]:
        out = [
            {"name": "freedict-eng-pol", "version": self.freedict_edition,
             "url": FREEDICT_MAIN_URL,
             "license": "GPL-3.0-or-later (XML) / GFDL-1.2-or-later (content)"},
            {"name": "frequencywords-en", "version": "2018",
             "url": FREQ_FALLBACK_URL,
             "license": "CC-BY-SA-4.0 (OpenSubtitles-derived word frequencies)"},
            {"name": "oxford3000", "version": "1.0",
             "url": OXFORD_URL,
             "license": "© Oxford University Press — word list used as level anchor "
                        "(fair use for research)"},
        ]
        if self.cefrj.available:
            out.append({"name": "cefr-j", "version": "2020", "url": self.cefrj.url or "",
                        "license": "CC-BY-SA-4.0"})
        else:
            out.append({"name": "cefr-heuristic", "version": "1.0", "url": "",
                        "license": "generated (documented heuristic ladder)"})
        out.append({"name": self.ngsl_source, "version": "2018",
                    "url": NGSL_URLS[0] if not self.ngsl_is_approx else FREQ_FALLBACK_URL,
                    "license": "CC-BY-SA-4.0"})
        return out


def acquire_all(force: bool = False) -> AcquiredSources:
    """Step 1 — acquire every source with per-source try/except."""
    cache = Cache()
    src = AcquiredSources(cache=cache)

    # 1a. FreeDict eng-pol (real download, fallback lexicon on failure)
    stitched = stitch_freedict(cache, force=force)
    entries: List[DictEntry] = []
    if stitched is not None:
        try:
            entries, edition = parse_freedict_tei(stitched)
            src.freedict_edition = edition
            log.info("freedict: parsed %d entries (edition %s)", len(entries), edition)
        except Exception as exc:  # noqa: BLE001
            log.error("freedict: TEI parse failed: %s", exc)
            entries = []
    if len(entries) < 1000:
        log.warning("freedict yielded %d entries (<1000) — using bundled fallback lexicon",
                    len(entries))
        fb = load_fallback_lexicon()
        if fb:
            src.freedict_used_fallback = True
            entries = fb
    src.freedict_entries = entries

    # 1b. frequency list (primary URL 404s -> canonical fallback URL)
    freq_file = cache.get(FREQ_PRIMARY_URL, "en_50k.txt", timeout=120, retries=3, force=force)
    if freq_file is None:
        freq_file = cache.get(FREQ_FALLBACK_URL, "en_50k.txt", timeout=120, retries=3,
                              force=force)
    if freq_file is not None:
        src.frequency = parse_frequency(freq_file.path)
        log.info("frequency: %d ranked words", len(src.frequency))
    else:
        log.warning("frequency list unavailable — freqRank/freqBand will be missing")

    # 1c. Oxford 3000
    oxf = cache.get(OXFORD_URL, "oxford3000.txt", timeout=120, retries=3, force=force)
    if oxf is not None:
        src.oxford = parse_oxford(oxf.path)
        log.info("oxford3000: %d words", len(src.oxford))
    else:
        log.warning("oxford3000 unavailable — CEFR anchor set disabled")

    # 1d. CEFR-J (optional, graceful)
    src.cefrj = fetch_cefrj(cache)

    # 1e. NGSL (optional, graceful)
    ngsl_words, ngsl_src = fetch_ngsl(cache)
    if ngsl_words:
        src.ngsl = ngsl_words
        src.ngsl_source = ngsl_src or "ngsl@2018"
        src.ngsl_is_approx = False
    else:
        src.ngsl = {w for w, r in src.frequency if r <= 2800}
        src.ngsl_source = "ngsl-approx:frequencywords-en-2018"
        src.ngsl_is_approx = True

    return src
