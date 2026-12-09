#!/usr/bin/env python3
"""Validate built SGOU Scholar catalogue invariants and optionally verify live PDF links."""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import os
import re
import sys
import urllib.request
from typing import Any

BAD_SESSION_TOKENS = {"N/A", "NA", "NONE", "UNKNOWN", "NULL"}


def check_url_alive(url: str, timeout: float = 10.0) -> tuple[str, bool, str]:
    headers = {"User-Agent": "Mozilla/5.0 SGOU-Catalogue-Validator/1.0"}
    req = urllib.request.Request(url, method="HEAD", headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return url, 200 <= resp.status < 400, f"HTTP {resp.status}"
    except Exception:
        # Some origins reject HEAD; probe 1 byte with GET Range
        req_get = urllib.request.Request(url, headers={**headers, "Range": "bytes=0-0"})
        try:
            with urllib.request.urlopen(req_get, timeout=timeout) as resp:
                return url, 200 <= resp.status < 400, f"GET {resp.status}"
        except Exception as exc:
            return url, False, str(exc)


def validate_catalogue(repo_root: str, check_links: bool = False, max_link_workers: int = 12) -> list[str]:
    errors: list[str] = []
    pkg_path = os.path.join(repo_root, "package.json")
    manifest_path = os.path.join(repo_root, "data", "manifest.json")
    data_path = os.path.join(repo_root, "data", "data.json")

    with open(pkg_path, encoding="utf-8") as f:
        pkg = json.load(f)
    with open(manifest_path, encoding="utf-8") as f:
        manifest = json.load(f)
    with open(data_path, encoding="utf-8") as f:
        programmes: list[dict[str, Any]] = json.load(f)

    expected_ver = f"v{pkg['version']}" if not str(pkg["version"]).startswith("v") else str(pkg["version"])
    if manifest.get("version") != expected_ver:
        errors.append(f"Version drift: manifest.json has {manifest.get('version')!r}, package.json expects {expected_ver!r}")

    cdn_base = str(manifest.get("cdnBase") or "")
    counts = manifest.get("counts", {})
    if counts.get("undatedPapers", -1) != 0:
        errors.append(f"Expected 0 undatedPapers, found {counts.get('undatedPapers')}")
    if counts.get("unmatchedPapers", 999) > 20:
        errors.append(f"Unmatched papers too high: {counts.get('unmatchedPapers')}")

    seen_ids: set[str] = set()
    all_urls: set[str] = set()
    book_total = 0
    paper_total = 0

    for prog in programmes:
        pid = str(prog.get("id") or "")
        short = str(prog.get("s") or "")
        if not pid or pid in seen_ids:
            errors.append(f"Duplicate or empty programme id: {pid!r}")
        seen_ids.add(pid)

        if "afzal" in short.lower() and "3 subjects" in short.lower():
            errors.append(f"Misleading Triple-Main programme short label: {short!r}")

        course_count = sum(len(s[1]) for s in prog.get("sem", []))
        if course_count == 0:
            errors.append(f"Programme {short} has 0 courses")
        book_total += course_count

        for sem_num, courses in prog.get("sem", []):
            for cname, ccode, cpath in courses:
                if not ccode or not re.match(r"^[A-Z0-9]{6,14}$", str(ccode).strip(), re.I):
                    errors.append(f"Malformed course code {ccode!r} in {short} S{sem_num} ({cname})")
                if not cpath:
                    errors.append(f"Empty PDF path for {ccode} in {short}")
                else:
                    full = cpath if str(cpath).startswith("http") else f"{cdn_base}{cpath}"
                    all_urls.add(full)

        for p in prog.get("p", []):
            paper_total += 1
            p_code, p_title, p_sem, sort_ym, session_label, batch, p_path, bad_note = p
            if not session_label or sort_ym == 0 or str(session_label).strip().upper() in BAD_SESSION_TOKENS:
                errors.append(f"Invalid/missing exam date on paper {p_code!r} ({p_title}) in {short}: {session_label!r}")
            if str(batch).strip().upper() == "N/A":
                # Raw N/A batch is normalized at client runtime, check path & URL integrity
                pass
            if not p_path:
                errors.append(f"Empty PDF path for paper {p_code!r} in {short}")
            else:
                full = p_path if str(p_path).startswith("http") else f"{cdn_base}{p_path}"
                all_urls.add(full)

    if len(programmes) != counts.get("programmes"):
        errors.append(f"Programme count mismatch: data={len(programmes)} vs manifest={counts.get('programmes')}")
    if book_total != counts.get("books"):
        errors.append(f"Book count mismatch: data={book_total} vs manifest={counts.get('books')}")
    if paper_total != counts.get("papers"):
        errors.append(f"Paper count mismatch: data={paper_total} vs manifest={counts.get('papers')}")

    raw_blob = json.dumps(programmes, ensure_ascii=False)
    for bad in ("â€”", "â€¢", "\ufffd"):
        if bad in raw_blob:
            errors.append(f"Mojibake character {bad!r} detected in data.json")

    if check_links:
        dead: list[tuple[str, str]] = []
        with concurrent.futures.ThreadPoolExecutor(max_workers=max_link_workers) as pool:
            for url, ok, msg in pool.map(check_url_alive, sorted(all_urls)):
                if not ok:
                    dead.append((url, msg))
        if dead:
            sample = "; ".join(f"{u} ({m})" for u, m in dead[:10])
            errors.append(f"Dead PDF links ({len(dead)}/{len(all_urls)}): {sample}")

    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate SGOU Scholar catalogue data.")
    parser.add_argument("--check-links", action="store_true", help="Probe all unique PDF URLs over HTTPS.")
    args = parser.parse_args()

    repo_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    errs = validate_catalogue(repo_root, check_links=args.check_links)
    if errs:
        for e in errs:
            print(f"[validate_catalogue] FAIL: {e}", file=sys.stderr)
        return 1
    print("[validate_catalogue] PASS: catalogue integrity, dates, codes, versions verified.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
