"""PDF inspection and 4-rung outline extraction (Blocks, Units, Topics, Subtopics)."""

from __future__ import annotations

import re
from collections import Counter
from pathlib import Path
from typing import Any

import pymupdf

from .fetch import sha256_file
from .ocr import detect_text_corruption, normalize_unicode, ocr_pdf_pages

HEADING_RE = re.compile(
    r"^(Block|Unit|Module|Chapter|Section|Cycle)\s*[-–:]?\s*([0-9IVX]+(?:[.-][0-9]+)*)\s*[:\-–.]?\s*(.*)$",
    re.IGNORECASE,
)
TOC_INLINE_RE = re.compile(
    # Require >=2 spaces, tabs, or leader glyphs before page number so titles ending in "01" aren't split.
    r"^\s*(.+?)(?:\s{2,}|\t+|[\s.\u00b7\u2026\ufffd\x08-]*[.\u00b7\u2026\ufffd\x08]{2,}[\s.\u00b7\u2026\ufffd\x08-]*)(0?[1-9][0-9]{0,3})\s*$"
)
STANDALONE_PAGE_RE = re.compile(r"^\s*([1-9][0-9]{0,3})\s*$")
NUMBERED_SUBTOPIC_RE = re.compile(r"^(\d+(?:\.\d+){1,3})\b")
BINDER_NOISE_RE = re.compile(r"\b(binder\d*|draft|coverpage|completed|copy-\d+|title)\b", re.IGNORECASE)
MALAYALAM_RANGE_RE = re.compile(r"[\u0D00-\u0D7F]")


def _clean_text(s: str) -> str:
    return normalize_unicode(" ".join(re.sub(r"[\x00-\x1f\x7f]+", " ", s).split()))


def _clean_contents_title(s: str) -> str:
    """Remove broken leader glyphs and PDF control marks from extracted TOC labels."""
    title = s.replace("\ufffd", " ").replace("\x08", " ").replace("\xad", " ")
    title = re.sub(r"(?:\.\s*){2,}", " ", title)
    title = re.sub(r"[\u00b7\u2026]{2,}", " ", title)
    return _clean_text(title).strip(" .")


def _clean_extracted_title(s: str) -> str:
    """Keep readable heading text when PDF fonts emit replacement glyph runs."""
    source = s.split("\ufffd", 1)[0] if "\ufffd" in s else s
    return _clean_contents_title(source)


def _infer_level_and_role(title: str, default_level: int = 1) -> tuple[int, str]:
    low = title.lower()
    if re.match(r"^(block|cycle)\b", low):
        return 0, "block"
    if re.match(r"^(model question|tutorial|appendix|glossary|references)\b", low):
        return 0, "section"
    if re.match(r"^(unit|module|chapter|experiment|program)\b", low):
        return 1, "unit"
    m = NUMBERED_SUBTOPIC_RE.match(title)
    if m:
        dots = m.group(1).count(".")
        if dots >= 3:
            return 3, "subtopic"
        if dots >= 2:
            return 2, "topic"
        return 2, "topic"
    if default_level == 0:
        return 0, "block"
    if default_level == 1:
        return 1, "unit"
    if default_level == 2:
        return 2, "topic"
    return 3, "subtopic"


def inspect_pdf(pdf_path: Path, language: str = "en") -> dict[str, Any]:
    """Inspect page count, bookmarks, empty text pages, and legacy-font risk."""
    doc = pymupdf.open(str(pdf_path))
    try:
        toc = doc.get_toc(simple=True)
        empty_pages = 0
        sample_text = []
        for i in range(len(doc)):
            txt = doc[i].get_text("text").strip()
            if len(txt) < 20:
                empty_pages += 1
            if i < 12 and txt:
                sample_text.append(txt)

        joined = "\n".join(sample_text)
        font_legacy, corruption_reason = detect_text_corruption(joined, language=language)

        return {
            "pages": len(doc),
            "bookmarks": len(toc),
            "empty_pages": empty_pages,
            "font_legacy": font_legacy,
            "corruption_reason": corruption_reason,
        }
    finally:
        doc.close()


def _extract_from_bookmarks(doc: pymupdf.Document) -> list[dict[str, Any]]:
    toc = doc.get_toc(simple=True)
    if not toc:
        return []
    noise_hits = sum(1 for _, title, _ in toc if BINDER_NOISE_RE.search(str(title)))
    if noise_hits / len(toc) >= 0.25:
        return []

    nodes: list[dict[str, Any]] = []
    for raw_level, title, page in toc:
        clean = _clean_extracted_title(str(title))
        if not clean:
            continue
        lvl = max(0, min(4, int(raw_level) - 1))
        pdf_page = max(1, min(len(doc), int(page)))
        nodes.append({"title": clean, "level": lvl, "pdf": pdf_page, "printed": None})
    return nodes


def _is_contents_header(line: str) -> bool:
    collapsed = re.sub(r"[^a-z]", "", line.lower())
    return collapsed == "contents" or collapsed == "tableofcontents"


def _parse_contents_pages_lines(pages_lines: list[list[str]], total_pages: int) -> list[tuple[str, int]]:
    candidates: list[tuple[str, int]] = []
    for lines in pages_lines:
        buf: list[str] = []
        for ln in lines:
            if _is_contents_header(ln):
                buf.clear()
                continue
            if ln.lower().startswith("sgou - slm") or re.fullmatch(r"[ivxlcdm]+", ln.lower()):
                continue
            m_standalone = STANDALONE_PAGE_RE.match(ln)
            if m_standalone:
                printed = int(m_standalone.group(1))
                if buf and 1 <= printed <= total_pages:
                    title = _clean_contents_title(" ".join(buf))
                    if len(title) >= 3:
                        candidates.append((title, printed))
                buf.clear()
                continue
            m_inline = TOC_INLINE_RE.match(ln)
            is_heading_only = bool(HEADING_RE.match(ln)) and not bool(
                re.search(r"(?:\.{2,}|\s{2,}|\t|[\u00b7\u2026\ufffd\x08]{2,})", ln)
            )
            if m_inline and not is_heading_only:
                printed = int(m_inline.group(2))
                title = _clean_contents_title(m_inline.group(1))
                if 1 <= printed <= total_pages:
                    full_title = _clean_contents_title(" ".join(buf + [title])) if buf else title
                    if len(full_title) >= 3:
                        candidates.append((full_title, printed))
                    buf.clear()
                    continue
            buf.append(ln)
    return candidates


def _find_contents_page_indices(doc: pymupdf.Document, max_scan: int = 15) -> list[int]:
    scan_limit = min(len(doc), max_scan)
    contents_pages: list[int] = []
    for i in range(scan_limit):
        lines = [_clean_text(ln) for ln in doc[i].get_text("text").splitlines() if _clean_text(ln)]
        if any(_is_contents_header(ln) for ln in lines[:6]):
            contents_pages.append(i)
            for j in range(i + 1, min(len(doc), i + 5)):
                j_lines = [_clean_text(ln) for ln in doc[j].get_text("text").splitlines() if _clean_text(ln)]
                num_hits = sum(1 for ln in j_lines if STANDALONE_PAGE_RE.match(ln) or TOC_INLINE_RE.match(ln))
                if num_hits >= 3:
                    contents_pages.append(j)
                else:
                    break
            break
    return contents_pages


def _extract_from_contents_pages(doc: pymupdf.Document, max_scan: int = 15) -> tuple[list[dict[str, Any]], int]:
    """Rung 2: Parse SGOU single-line or multi-line Contents pages and compute page_offset."""
    contents_pages = _find_contents_page_indices(doc, max_scan=max_scan)
    if not contents_pages:
        return [], 0

    pages_lines = [
        [_clean_text(ln) for ln in doc[p_idx].get_text("text").splitlines() if _clean_text(ln)]
        for p_idx in contents_pages
    ]
    candidates = _parse_contents_pages_lines(pages_lines, len(doc))

    if len(candidates) < 2:
        return [], 0

    body_start = contents_pages[-1] + 1
    offsets: list[int] = []
    for title, printed in candidates[:6]:
        # Match either first 24 chars of title or normalized "block 1"/"unit 1"
        needle = re.sub(r"\s+", " ", title[:24].lower())
        alt_needle = re.sub(r"[^a-z0-9]", "", title[:14].lower())
        start_idx = max(body_start, printed - 1)
        for p_idx in range(start_idx, min(len(doc), start_idx + 25)):
            page_txt = _clean_text(doc[p_idx].get_text("text")).lower()
            page_compact = re.sub(r"[^a-z0-9]", "", page_txt)
            if needle in page_txt or (len(alt_needle) >= 6 and alt_needle in page_compact):
                offsets.append((p_idx + 1) - printed)
                break

    page_offset = Counter(offsets).most_common(1)[0][0] if offsets else 0

    nodes: list[dict[str, Any]] = []
    for title, printed in candidates:
        pdf_page = max(1, min(len(doc), printed + page_offset))
        lvl, role = _infer_level_and_role(title)
        nodes.append({"title": title, "level": lvl, "role": role, "pdf": pdf_page, "printed": printed})
    return nodes, page_offset


def _extract_from_headings(doc: pymupdf.Document) -> list[dict[str, Any]]:
    """Rung 3: Detect capitalized Block/Unit/Module/Chapter headings, ignoring running headers."""
    line_counts: Counter[str] = Counter()
    page_lines: list[tuple[int, list[str]]] = []
    for i in range(len(doc)):
        lines = [_clean_text(ln) for ln in doc[i].get_text("text").splitlines() if _clean_text(ln)]
        page_lines.append((i + 1, lines))
        for ln in set(lines[:3] + lines[-2:]):
            line_counts[ln] += 1

    repeated_threshold = max(3, len(doc) // 4)
    nodes: list[dict[str, Any]] = []
    seen_titles: set[str] = set()

    for pdf_page, lines in page_lines:
        for ln in lines:
            if line_counts[ln] >= repeated_threshold or len(ln) > 110:
                continue
            m = HEADING_RE.match(ln)
            if not m:
                continue
            clean = _clean_extracted_title(ln)
            if not clean or clean.lower() in seen_titles:
                continue
            seen_titles.add(clean.lower())
            lvl, role = _infer_level_and_role(clean)
            nodes.append({"title": clean, "level": lvl, "role": role, "pdf": pdf_page, "printed": None})
    return nodes


def _assign_ids_and_parents(raw_nodes: list[dict[str, Any]]) -> list[dict[str, Any]]:
    stack: list[tuple[int, str]] = []
    out: list[dict[str, Any]] = []
    for idx, item in enumerate(raw_nodes, start=1):
        nid = f"n{idx:04d}"
        lvl = int(item["level"])
        while stack and stack[-1][0] >= lvl:
            stack.pop()
        parent = stack[-1][1] if stack else None
        stack.append((lvl, nid))
        role = item.get("role") or _infer_level_and_role(item["title"], lvl)[1]
        out.append(
            {
                "id": nid,
                "parent": parent,
                "title": item["title"],
                "level": lvl,
                "role": role,
                "pdf": int(item["pdf"]),
                "printed": item.get("printed"),
            }
        )
    return out


def extract_outline(
    pdf_path: Path,
    course: str,
    title: str,
    pdf_url: str,
    language: str = "en",
    ocr_legacy: bool = False,
) -> dict[str, Any]:
    """Extract outline/1 structure using 4-rung ladder (plus focused Contents-page OCR)."""
    info = inspect_pdf(pdf_path, language=language)
    doc = pymupdf.open(str(pdf_path))
    try:
        method = "manual"
        page_offset = 0
        font_legacy = bool(info["font_legacy"])
        raw_nodes = _extract_from_bookmarks(doc)
        if raw_nodes:
            method = "bookmarks"
        elif font_legacy and ocr_legacy:
            toc_indices = _find_contents_page_indices(doc, max_scan=12)
            if not toc_indices:
                toc_indices = list(range(2, min(len(doc), 8)))
            ocr_texts = ocr_pdf_pages(pdf_path, toc_indices, language=language, dpi=260, psm=6)
            pages_lines = [
                [_clean_text(ln) for ln in ocr_texts.get(idx, "").splitlines() if _clean_text(ln)]
                for idx in toc_indices
            ]
            cands = _parse_contents_pages_lines(pages_lines, len(doc))
            if len(cands) >= 2:
                joined_cands = " ".join(c[0] for c in cands)
                bad, _ = detect_text_corruption(joined_cands, language=language)
                if not bad:
                    method = "ocr_contents"
                    font_legacy = False
                    page_offset = max(0, (toc_indices[-1] + 1) if toc_indices else 0)
                    raw_nodes = []
                    for t, printed in cands:
                        pdf_page = max(1, min(len(doc), printed + page_offset))
                        lvl, role = _infer_level_and_role(t)
                        raw_nodes.append({"title": t, "level": lvl, "role": role, "pdf": pdf_page, "printed": printed})
        if not raw_nodes:
            raw_nodes, page_offset = _extract_from_contents_pages(doc)
            if raw_nodes:
                method = "contents"
            else:
                raw_nodes = _extract_from_headings(doc)
                if raw_nodes:
                    method = "headings"
                else:
                    raw_nodes = [{"title": title or course, "level": 0, "role": "block", "pdf": 1, "printed": 1}]

        nodes = _assign_ids_and_parents(raw_nodes)
        return {
            "schema": "outline/1",
            "course": course,
            "title": title,
            "language": language,
            "source": {
                "pdf_url": pdf_url,
                "sha256": sha256_file(pdf_path),
                "pages": len(doc),
                "page_offset": page_offset,
                "method": method,
                "font_legacy": font_legacy,
            },
            "nodes": nodes,
        }
    finally:
        doc.close()
