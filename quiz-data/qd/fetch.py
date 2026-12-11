"""Polite resumable PDF downloader with SHA-256 manifest tracking."""

from __future__ import annotations

import hashlib
import json
import time
from pathlib import Path
from typing import Any

import requests


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def fetch_courses(
    courses_json: Path,
    cache_dir: Path,
    codes: list[str] | None = None,
    delay_sec: float = 0.25,
) -> dict[str, Any]:
    """Download PDFs for requested course codes (or all) into cache_dir."""
    catalogue = json.loads(courses_json.read_text(encoding="utf-8"))["courses"]
    cache_dir.mkdir(parents=True, exist_ok=True)
    manifest_path = cache_dir / "manifest.json"
    manifest: dict[str, Any] = (
        json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else {}
    )

    targets = [c.upper() for c in codes] if codes else list(catalogue.keys())
    results: dict[str, Any] = {}
    session = requests.Session()
    downloaded_since_save = 0

    for idx, code in enumerate(targets):
        entry = catalogue.get(code)
        if not entry or not entry.get("pdf_url"):
            results[code] = {"status": "missing_url"}
            continue
        pdf_path = cache_dir / f"{code}.pdf"
        if pdf_path.exists() and code in manifest:
            results[code] = {"status": "cached", "path": str(pdf_path), "sha256": manifest[code]["sha256"]}
            continue

        if downloaded_since_save > 0 and delay_sec > 0:
            time.sleep(delay_sec)

        try:
            resp = session.get(entry["pdf_url"], timeout=60)
            resp.raise_for_status()
            if not resp.content.startswith(b"%PDF"):
                results[code] = {"status": "not_pdf"}
                continue
            pdf_path.write_bytes(resp.content)
            digest = sha256_file(pdf_path)
            manifest[code] = {"pdf_url": entry["pdf_url"], "sha256": digest, "bytes": len(resp.content)}
            results[code] = {"status": "downloaded", "path": str(pdf_path), "sha256": digest}
            downloaded_since_save += 1
            if downloaded_since_save % 25 == 0:
                manifest_path.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8")
                print(f"[fetch] {idx + 1}/{len(targets)} processed ({downloaded_since_save} new)", flush=True)
        except Exception as exc:
            results[code] = {"status": "error", "error": str(exc)}

    manifest_path.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return results
