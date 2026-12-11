"""Deterministic canonical JSON builder for data/practice/."""

from __future__ import annotations

import copy
import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .validate import validate_index_doc, validate_outline_doc, validate_papers_doc


def canonical_json(obj: Any) -> str:
    return json.dumps(obj, indent=2, sort_keys=True, ensure_ascii=False) + "\n"


def sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _to_reference_papers_doc(doc: dict[str, Any]) -> dict[str, Any]:
    out = copy.deepcopy(doc)
    out["mode"] = "reference"
    for q in out.get("questions", []):
        q["stem"] = None
    return out


def build_practice_dist(
    work_dir: Path,
    dist_dir: Path,
    schemas_dir: Path,
    dataset_version: str = "1.1.0",
    papers_mode: str = "reference",
) -> dict[str, Any]:
    """Validate verified outlines & PYQ papers in work/ and emit canonical dist/."""
    outline_src = work_dir / "outline"
    papers_src = work_dir / "papers"
    outline_out = dist_dir / "outline"
    papers_out = dist_dir / "papers"
    outline_out.mkdir(parents=True, exist_ok=True)
    papers_out.mkdir(parents=True, exist_ok=True)

    courses_index: dict[str, Any] = {}

    if outline_src.exists():
        for path in sorted(outline_src.glob("*.json")):
            doc = json.loads(path.read_text(encoding="utf-8"))
            errs = validate_outline_doc(doc, schemas_dir)
            if errs:
                raise ValueError(f"Outline validation failed for {path.name}: {errs[0]}")
            code = doc["course"]
            text = canonical_json(doc)
            (outline_out / f"{code}.json").write_text(text, encoding="utf-8")
            courses_index[code] = {
                "title": doc["title"],
                "outline_sha": sha256_text(text),
                "outline_nodes": len(doc["nodes"]),
                "questions": 0,
                "status": "outline",
            }

    if papers_src.exists():
        for path in sorted(papers_src.glob("*.json")):
            raw_doc = json.loads(path.read_text(encoding="utf-8"))
            doc = _to_reference_papers_doc(raw_doc) if papers_mode == "reference" else raw_doc
            errs = validate_papers_doc(doc, schemas_dir)
            if errs:
                raise ValueError(f"Papers validation failed for {path.name}: {errs[0]}")
            code = doc["course"]
            text = canonical_json(doc)
            (papers_out / f"{code}.json").write_text(text, encoding="utf-8")
            entry = courses_index.setdefault(code, {"title": code, "questions": 0, "status": "beta"})
            parsed_count = int(doc.get("unique_sessions", 0))
            entry["papers_sha"] = sha256_text(text)
            entry["papers_count"] = len(doc.get("papers", []))
            entry["papers_parsed"] = parsed_count
            entry["papers_tier"] = int(doc.get("tier", 0))
            entry["papers_status"] = "parsed" if parsed_count > 0 else "needs_ocr"
            entry["questions"] = len(doc.get("questions", []))
            if parsed_count > 0 and entry.get("outline_sha"):
                entry["status"] = "ready"

    index_doc = {
        "schema": "index/1",
        "dataset_version": dataset_version,
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "courses": courses_index,
    }
    idx_errs = validate_index_doc(index_doc, schemas_dir)
    if idx_errs:
        raise ValueError(f"Index validation failed: {idx_errs[0]}")

    (dist_dir / "index.json").write_text(canonical_json(index_doc), encoding="utf-8")
    return index_doc
