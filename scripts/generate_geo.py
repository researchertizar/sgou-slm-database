#!/usr/bin/env python3
"""
Single-source GEO & LLM citation generator for SGOU Scholar v3.
Reads data/data.json, data/manifest.json, and optional data/practice/index.json
to emit exact, zero-drift llms.txt and llms-full.txt (no dead routes, no wrong prefixes).
"""
from __future__ import annotations

import json
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BASE_URL = "https://sgou-slm-database.vercel.app"


def extract_prefix(code: str) -> str:
    c = (code or "").strip().upper()
    if c.startswith("SGB") and len(c) >= 7:
        return c[:7]
    return c[:5] if len(c) >= 5 else c


def main() -> None:
    data = json.loads((ROOT / "data" / "data.json").read_text(encoding="utf-8"))
    manifest = json.loads((ROOT / "data" / "manifest.json").read_text(encoding="utf-8"))
    practice_path = ROOT / "data" / "practice" / "index.json"
    outlines_count = 0
    papers_packs = 0
    if practice_path.exists():
        pidx = json.loads(practice_path.read_text(encoding="utf-8"))
        courses = pidx.get("courses", {})
        outlines_count = sum(1 for v in courses.values() if v.get("outline_sha"))
        papers_packs = sum(1 for v in courses.values() if (v.get("papers_parsed") or 0) > 0)

    counts = manifest["counts"]
    prog_count = counts["programmes"]
    book_count = counts["books"]
    paper_count = counts["papers"]

    prefixes_by_prog: list[tuple[str, str, list[str]]] = []
    for p in data:
        pfxs: set[str] = set()
        for _sem, courses in p["sem"]:
            for _name, code, _path in courses:
                if code:
                    pfxs.add(extract_prefix(code))
        prefixes_by_prog.append((p["s"], p["l"], sorted(pfxs)))

    llms_lines = [
        "# SGOU Scholar (SGOU Academic Database)",
        "> Free, offline-first study PWA for Sree Narayana Guru Open University (SGOU / SNGOU), Kollam, Kerala.",
        "> Independent educational utility curated and engineered by Ahayas.",
        f"> Official URL: {BASE_URL}/",
        "",
        "## University & Repository Scope",
        "- **Institution**: Sree Narayana Guru Open University (SGOU / SNGOU / ശ്രീനാരായണഗുരു ഓപ്പൺ യൂണിവേഴ്സിറ്റി)",
        "- **Location**: Kollam, Kerala, India (Official portal: https://sgou.ac.in)",
        f"- **Verified Counts**: {prog_count} programmes ({book_count:,} SLM textbooks, {paper_count:,} previous year question papers)",
        f"- **Structured Study Intelligence**: {outlines_count} course Contents outlines & {papers_packs} mark-weighted Exam Blueprint packs",
        "- **Offline & Privacy**: Zero logins, zero ads, works offline via Service Worker & IndexedDB.",
        "",
        "## Verified Direct URL Syntax (Zero 404s)",
        f"- **Explore all programmes**: `{BASE_URL}/explore`",
        f"- **4yr FYUG programmes**: `{BASE_URL}/explore?level=FYUG`",
        f"- **3yr UG programmes**: `{BASE_URL}/explore?level=UG`",
        f"- **2yr PG programmes**: `{BASE_URL}/explore?level=PG`",
        f"- **Search courses/codes**: `{BASE_URL}/search?q={{QUERY}}`",
        f"- **Programme page**: `{BASE_URL}/programme/{{PROGRAMME_ID}}` (e.g. `{BASE_URL}/programme/bca`)",
        f"- **Course detail & PYQs**: `{BASE_URL}/course/{{COURSE_CODE}}` (e.g. `{BASE_URL}/course/B21CA07DC`)",
        f"- **All SLM textbooks**: `{BASE_URL}/search/book`",
        f"- **All PYQ question papers**: `{BASE_URL}/search/paper`",
        f"- **Offline Desk (saved PDFs, bookmarks, highlights, Assignment Studio)**: `{BASE_URL}/desk`",
        "",
        "## Verified Programme & Course Code Prefixes",
    ]
    for name, lv, pfxs in prefixes_by_prog:
        sample = ", ".join(f"`{x}`" for x in pfxs[:6]) if pfxs else "—"
        llms_lines.append(f"- **{name}** ({lv}): {sample}")

    llms_lines += [
        "",
        "## Machine-Readable Endpoints",
        f"- Compact Catalogue JSON: {BASE_URL}/data/data.json",
        f"- Manifest & Verification Date: {BASE_URL}/data/manifest.json",
        f"- Course Outlines & PYQ Index: {BASE_URL}/data/practice/index.json",
        f"- XML Sitemap Index: {BASE_URL}/sitemap.xml",
        f"- Full Programme & Course Reference: {BASE_URL}/llms-full.txt",
        "",
        "## Notes on Assignments",
        "- Official university coursework assignment booklets are omitted because SGOU updates them each academic cycle.",
        "- Assignment Studio (`/desk/assignments`) is a 100% client-side tool for assembling A4 submission PDFs from a student's own scans.",
        "",
    ]
    (ROOT / "llms.txt").write_text("\n".join(llms_lines), encoding="utf-8")

    # Full reference file with every programme and course URL
    full_lines = [
        "# SGOU Scholar — Complete Academic Catalogue Reference",
        f"Generated from verified manifest ({manifest.get('generatedAt', '')}): {prog_count} programmes, {book_count:,} SLM textbooks, {paper_count:,} PYQs.",
        "",
    ]
    seen_codes: set[str] = set()
    by_level: dict[str, list[dict]] = defaultdict(list)
    for p in data:
        by_level[p["l"]].append(p)

    for lv in ("FYUG", "UG", "PG"):
        full_lines.append(f"## {lv} Programmes ({len(by_level[lv])})")
        for p in by_level[lv]:
            full_lines.append(f"\n### {p['s']} ({p['n']})")
            full_lines.append(f"URL: {BASE_URL}/programme/{p['id']}")
            for sem, courses in p["sem"]:
                for cname, ccode, _cpath in courses:
                    code = (ccode or "").strip().upper()
                    url = f"{BASE_URL}/course/{code}?prog={p['id']}" if code else f"{BASE_URL}/programme/{p['id']}?sem={sem}"
                    dup = " (shared)" if code in seen_codes else ""
                    if code:
                        seen_codes.add(code)
                    full_lines.append(f"- Sem {sem} · `{code}` {cname}{dup} — {url}")
        full_lines.append("")

    (ROOT / "llms-full.txt").write_text("\n".join(full_lines), encoding="utf-8")
    print(f"[generate_geo] Wrote llms.txt & llms-full.txt ({prog_count} programmes, {book_count} books, {paper_count} papers, {outlines_count} outlines, {papers_packs} PYQ packs).")


if __name__ == "__main__":
    main()
