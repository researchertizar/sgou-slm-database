#!/usr/bin/env python3
"""Fetch & normalize official SGOU programme syllabus and digital guideline PDF links.
Source: https://sgou.ac.in/programmes/syllabus (stdlib-only, zero extra dependencies).
Outputs: data/syllabi.json (matched to data/data.json programme IDs)."""

from __future__ import annotations

import html as hlib
import json
import re
import ssl
import urllib.request
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin

SOURCE_URL = "https://sgou.ac.in/programmes/syllabus"
ROOT = Path(__file__).resolve().parent.parent
DATA_JSON = ROOT / "data" / "data.json"
OUT_JSON = ROOT / "data" / "syllabi.json"


class SyllabusTableParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.in_tr = False
        self.in_td = False
        self.in_a = False
        self.cell_buf = ""
        self.a_buf = ""
        self.a_href = ""
        self.cells: list[str] = []
        self.links: list[tuple[str, str]] = []
        self.rows: list[tuple[list[str], list[tuple[str, str]]]] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        d = dict(attrs)
        if tag == "tr":
            self.in_tr = True
            self.cells = []
            self.links = []
        elif tag in ("td", "th") and self.in_tr:
            self.in_td = True
            self.cell_buf = ""
        elif tag == "a" and self.in_tr:
            self.in_a = True
            self.a_href = d.get("href") or ""
            self.a_buf = ""

    def handle_endtag(self, tag: str) -> None:
        if tag == "a" and self.in_a:
            self.in_a = False
            href = urljoin(SOURCE_URL, self.a_href.strip())
            label = " ".join(self.a_buf.split())
            if href.lower().endswith(".pdf"):
                self.links.append((label, href))
        elif tag in ("td", "th") and self.in_td:
            self.in_td = False
            self.cells.append(" ".join(self.cell_buf.split()))
        elif tag == "tr" and self.in_tr:
            self.in_tr = False
            if self.links:
                self.rows.append((self.cells, self.links))

    def handle_data(self, data: str) -> None:
        if self.in_td:
            self.cell_buf += data
        if self.in_a:
            self.a_buf += data


def clean_prog_name(raw: str) -> tuple[str, str]:
    text = " ".join(hlib.unescape(raw).split())
    level = "UG"
    if re.search(r"04\s*years|four\s*year|fyug", text, re.I):
        level = "FYUG"
    elif re.match(r"^\s*master\b", text, re.I):
        level = "PG"
    clean = re.sub(r"\s*04\s*years\s*duration\s*", "", text, flags=re.I).strip()
    return clean, level


def norm_key(text: str) -> str:
    t = text.lower()
    t = t.replace("bachelor of arts", "ba").replace("bachelor of science", "bsc")
    t = t.replace("bachelor of commerce", "bcom").replace("bachelor of business administration", "bba")
    t = t.replace("bachelor of computer applications", "bca")
    t = t.replace("master of arts", "ma").replace("master of science", "msc")
    t = t.replace("master of commerce", "mcom").replace("master of business administration", "mba")
    t = t.replace("master of computer applications", "mca")
    t = t.replace("language and literature", "")
    t = t.replace("combination of 3 subjects", "")
    t = re.sub(r"[^a-z0-9]+", "", t)
    return t


def build_prog_matcher(data_path: Path) -> dict[str, list[dict]]:
    if not data_path.exists():
        return {}
    raw = json.loads(data_path.read_text("utf-8"))
    items = raw if isinstance(raw, list) else raw.get("programmes", [])
    out: dict[str, list[dict]] = {}
    for p in items:
        out.setdefault(p.get("l", ""), []).append(p)
    return out


def match_prog_id(name: str, level: str, by_level: dict[str, list[dict]]) -> str | None:
    nk = norm_key(name)
    cands = by_level.get(level, [])
    for p in cands:
        pn = norm_key(p.get("n", ""))
        ps = norm_key(p.get("s", ""))
        if nk == pn or nk == ps:
            return p["id"]
    for p in cands:
        pn = norm_key(p.get("n", ""))
        ps = norm_key(p.get("s", ""))
        if ps and (ps in nk or nk in pn or pn in nk):
            return p["id"]
    return None


def main() -> None:
    ctx = ssl.create_default_context()
    req = urllib.request.Request(SOURCE_URL, headers={"User-Agent": "SGOU-Scholar/3.2 (academic syllabus indexer)"})
    with urllib.request.urlopen(req, timeout=20, context=ctx) as resp:
        html = resp.read().decode("utf-8", "ignore")

    parser = SyllabusTableParser()
    parser.feed(html)
    by_level = build_prog_matcher(DATA_JSON)

    entries = []
    seen_ids: set[str] = set()
    for cells, links in parser.rows:
        if not cells:
            continue
        prog_name, level = clean_prog_name(cells[0])
        scheme_raw = " ".join(hlib.unescape(cells[1]).split()) if len(cells) > 1 else ""
        syl_docs = []
        guide_docs = []
        for idx, (label, url) in enumerate(links):
            kind = "guideline" if "guideline" in (label + " " + url).lower() or "guildlines" in url.lower() else "syllabus"
            doc_obj = {
                "label": label or ("Digital Guidelines" if kind == "guideline" else "Syllabus PDF"),
                "url": url,
                "kind": kind
            }
            if kind == "guideline":
                guide_docs.append(doc_obj)
            else:
                syl_docs.append(doc_obj)

        # Pair scheme labels cleanly when multiple syllabus PDFs exist in one cell
        if len(syl_docs) > 1:
            yr_matches = re.findall(r"20\d{2}(?:-\d{2})?\s*Admissions?(?:\s*onwards)?(?:\s*\([^)]+\))?", scheme_raw, re.I)
            for i, d in enumerate(syl_docs):
                if i < len(yr_matches):
                    d["scheme"] = yr_matches[i].strip()
        elif len(syl_docs) == 1 and scheme_raw:
            syl_docs[0]["scheme"] = scheme_raw

        prog_id = match_prog_id(prog_name, level, by_level)
        if not syl_docs and not guide_docs:
            continue

        uid = f"{level.lower()}-{norm_key(prog_name)[:28]}"
        if uid in seen_ids:
            uid = f"{uid}-{len(seen_ids)}"
        seen_ids.add(uid)

        entries.append({
            "id": uid,
            "progId": prog_id,
            "name": prog_name,
            "level": level,
            "scheme": scheme_raw,
            "syllabus": syl_docs,
            "guidelines": guide_docs
        })

    payload = {
        "source": SOURCE_URL,
        "updatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "count": len(entries),
        "totalPdfs": sum(len(e["syllabus"]) + len(e["guidelines"]) for e in entries),
        "entries": entries
    }
    OUT_JSON.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    matched = sum(1 for e in entries if e["progId"])
    print(f"[syllabi] Wrote {len(entries)} programmes ({payload['totalPdfs']} PDFs, {matched} matched to data.json) -> {OUT_JSON}")


if __name__ == "__main__":
    main()
