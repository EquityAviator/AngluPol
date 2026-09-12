"""
pipeline/run_all.py — reproducible pipeline orchestrator (requirement 8).

Usage:  python3 pipeline/run_all.py [--skip-download]

Every step is deterministic, logged with counts, and resumable (source cache
under pipeline/.cache).  Outputs land in data/processed/.
"""

from __future__ import annotations

import argparse
import json
import logging
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import process  # noqa: E402
import taxonomy  # noqa: E402
from sources import acquire_all  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)-7s %(name)s: %(message)s")
log = logging.getLogger("run_all")


def main() -> int:
    ap = argparse.ArgumentParser(description="English–Polish vocabulary pipeline")
    ap.add_argument("--skip-download", action="store_true", help="use cached sources only")
    args = ap.parse_args()

    t0 = time.time()
    steps: list = []

    def step(name: str, fn, *a, **kw):
        t = time.time()
        result = fn(*a, **kw)
        steps.append({"step": name, "seconds": round(time.time() - t, 2)})
        log.info("✔ step %s done in %.1fs", name, time.time() - t)
        return result

    src = step("1-acquire", acquire_all, force=not args.skip_download)
    entries = step("2-filter-english", process.filter_english, src)
    entries = step("3-clean", process.clean, entries)
    senses = step("4-5-senses-translations", process.extract_senses, entries)
    step("6-cefr", process.integrate_cefr, senses, src)
    step("7-relations", process.build_relations, senses)
    step("8-frequency", process.integrate_frequency, senses, src)
    step("9-categories", process.classify_categories, senses)
    step("10-examples", process.generate_examples, senses)
    report = step("11-quality-control", process.quality_control, senses)

    process.DATA_DIR.mkdir(parents=True, exist_ok=True)
    step("13a-export-json", process.export_json, senses, src, report)
    step("13b-export-csv", process.export_csv, senses)
    step("12-export-sqlite", process.export_sqlite, senses, src)

    manifest = {
        "pipelineVersion": process.PIPELINE_VERSION,
        "finishedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "steps": steps,
        "totalSeconds": round(time.time() - t0, 1),
        "taxonomy": {"nodes": len(taxonomy.NODES), "leaves": len(taxonomy.LEAF_SLUGS)},
        "stats": report["totals"],
        "coverage": report["coverage"],
    }
    (process.DATA_DIR / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    log.info("DONE in %.1fs — %s", time.time() - t0, json.dumps(manifest["stats"]))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
