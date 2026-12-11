"""JSON Schema and structural integrity validator for quiz-data."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import jsonschema


def load_schema(schemas_dir: Path, name: str) -> dict[str, Any]:
    return json.loads((schemas_dir / name).read_text(encoding="utf-8"))


def validate_outline_doc(doc: dict[str, Any], schemas_dir: Path) -> list[str]:
    """Validate an outline/1 document against schema and page/ID invariants."""
    errors: list[str] = []
    schema = load_schema(schemas_dir, "outline.schema.json")
    validator = jsonschema.Draft202012Validator(schema)
    for err in validator.iter_errors(doc):
        errors.append(f"schema: {err.message}")

    total_pages = doc.get("source", {}).get("pages", 0)
    seen_ids: set[str] = set()
    for node in doc.get("nodes", []):
        nid = node.get("id", "")
        if "\ufffd" in str(node.get("title", "")):
            errors.append(f"node {nid} title contains an undecodable replacement character")
        if nid in seen_ids:
            errors.append(f"duplicate node id: {nid}")
        seen_ids.add(nid)
        parent = node.get("parent")
        if parent and parent not in seen_ids:
            errors.append(f"node {nid} references unknown/future parent {parent}")
        pdf_page = node.get("pdf", 0)
        if total_pages and not (1 <= pdf_page <= total_pages):
            errors.append(f"node {nid} pdf page {pdf_page} out of range 1..{total_pages}")
    return errors


def validate_papers_doc(doc: dict[str, Any], schemas_dir: Path) -> list[str]:
    """Validate a papers/1 document against schema and structural invariants."""
    errors: list[str] = []
    schema = load_schema(schemas_dir, "papers.schema.json")
    validator = jsonschema.Draft202012Validator(schema)
    for err in validator.iter_errors(doc):
        errors.append(f"schema: {err.message}")

    non_parsed_pids = {
        p["paper_id"] for p in doc.get("papers", []) if p.get("status") != "parsed"
    }
    seen_qids: set[str] = set()
    for q in doc.get("questions", []):
        qid = q.get("id", "")
        if qid in seen_qids:
            errors.append(f"duplicate question id: {qid}")
        seen_qids.add(qid)
        if q.get("paper_id") in non_parsed_pids:
            errors.append(f"question {qid} belongs to non-parsed paper {q.get('paper_id')}")
    return errors


def validate_index_doc(doc: dict[str, Any], schemas_dir: Path) -> list[str]:
    schema = load_schema(schemas_dir, "index.schema.json")
    validator = jsonschema.Draft202012Validator(schema)
    return [f"schema: {err.message}" for err in validator.iter_errors(doc)]
