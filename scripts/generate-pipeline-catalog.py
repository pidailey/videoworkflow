#!/usr/bin/env python3
"""Compile the independent built-in definitions into portable and Worker catalogs."""
import argparse
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCES = ROOT / "pipelines"
CATALOG = SOURCES / "catalog.json"
TARGET = ROOT / "console" / "worker" / "pipeline-catalog.js"
# This is the display order, not a second source of workflow definitions.
IDS = "builder software research projects orchestration data-analysis security knowledge design business-intelligence marketing documents game-development support social-media audio education seo localization productivity".split()
HEADER = "// Generated from pipelines/*/definition.json by scripts/generate-pipeline-catalog.py. Do not edit manually.\n"


def canonical():
    paths = {path.parent.name: path for path in SOURCES.glob("*/definition.json")}
    if set(paths) != set(IDS):
        raise ValueError(f"Unexpected or missing built-in definitions: {sorted(set(paths) ^ set(IDS))}")
    result = []
    for pipeline_id in IDS:
        item = json.loads(paths[pipeline_id].read_text(encoding="utf-8"))
        if item["id"] != pipeline_id:
            raise ValueError(f"Definition ID must match source directory: {pipeline_id}")
        result.append(item)
    return {"schemaVersion": 1, "pipelines": result}


def generated(value):
    payload = json.dumps(value, ensure_ascii=False, indent=2)
    return {CATALOG: payload + "\n", TARGET: HEADER + "export const pipelineCatalog = " + payload + ";\nexport default pipelineCatalog;\n"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Fail if either generated copy differs")
    args = parser.parse_args()
    for path, expected in generated(canonical()).items():
        if args.check:
            if not path.is_file() or path.read_bytes() != expected.encode("utf-8"):
                raise SystemExit(f"Pipeline catalog differs from canonical definitions: {path.relative_to(ROOT)}")
        else:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(expected, encoding="utf-8")


if __name__ == "__main__":
    main()
