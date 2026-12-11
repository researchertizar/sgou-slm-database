"""Deduplicated PYQ fetcher, quality-gate quarantine, and SGOU section/question splitter."""

from __future__ import annotations

import hashlib
import json
import re
import time
from pathlib import Path
from typing import Any

import pymupdf
import requests

from .fetch import sha256_file
from .ocr import detect_text_corruption, infer_course_lang, normalize_unicode, ocr_pdf_pages

CLOUDFRONT_BASE = "https://d198y4z1gpgoxg.cloudfront.net/uploads"
USER_AGENT = "SGOU-Scholar-QuizData/1.0"

QP_CODE_RE = re.compile(r"\bQP\s*CODE\s*[:\-]?\s*([A-Z0-9]{3,10})\b", re.IGNORECASE)
MAX_MARKS_RE = re.compile(r"\bMax(?:imum)?\.?\s*Marks\s*[:\-]?\s*(\d{1,3})\b", re.IGNORECASE)
DURATION_RE = re.compile(r"\bTime\s*[:\-]?\s*(\d+(?:\.\d+)?)\s*Hours?\b", re.IGNORECASE)
PAGE_FOOTER_RE = re.compile(r"^\s*Page\s+\d+\s+of\s+\d+\s*$", re.IGNORECASE | re.MULTILINE)
SECTION_HDR_RE = re.compile(
    r"^\s*(Section|Part)\s*[-–:]?\s*([A-D])\b(.*)$",
    re.IGNORECASE | re.MULTILINE,
)
MARKS_EACH_RE = re.compile(r"(?:carries|each)\s+(\d{1,2})\s+mark", re.IGNORECASE)
MULT_MARKS_RE = re.compile(r"\(\s*(\d{1,2})\s*[xX×\*]\s*(\d{1,2})\s*=\s*(\d{1,3})\s*\)")
Q_START_RE = re.compile(r"(?:^|\n)\s*(\d{1,2})\s*[.)]\s+")
OR_SPLIT_RE = re.compile(r"\n\s*OR\s*\n", re.IGNORECASE)

BOILERPLATE_RE = re.compile(
    r"\b(write\s+a\s+short\s+note\s+on|explain\s+briefly|explain|define|differentiate\s+between|"
    r"discuss\s+in\s+detail|discuss|critically\s+examine|what\s+is|what\s+are|state|list|enumerate|"
    r"describe|illustrate|compare\s+and\s+contrast|answer\s+any|each\s+question\s+carries|"
    r"marks?)\b",
    re.IGNORECASE,
)
STOPWORDS = {
    "the", "and", "for", "with", "that", "this", "from", "into", "your", "about", "which",
    "their", "have", "been", "were", "will", "would", "could", "should", "such", "than",
    "then", "them", "they", "what", "when", "where", "how", "why", "give", "brief", "short",
    "note", "notes", "two", "three", "four", "five", "any", "all", "one", "each",
}


def strip_boilerplate(text: str) -> str:
    cleaned = MULT_MARKS_RE.sub(" ", text)
    cleaned = BOILERPLATE_RE.sub(" ", cleaned)
    return " ".join(cleaned.split())


def extract_keywords(text: str, max_kw: int = 8) -> list[str]:
    stripped = strip_boilerplate(text).lower()
    tokens = re.findall(r"[\w\u0900-\u097F\u0D00-\u0D7F\u0600-\u06FF]{3,}", stripped)
    seen: list[str] = []
    for tok in tokens:
        if tok in STOPWORDS or tok.isdigit():
            continue
        if tok not in seen:
            seen.append(tok)
        if len(seen) >= max_kw:
            break
    return seen


def _resolve_pdf_url(raw_url: str) -> str:
    u = raw_url.strip()
    if not u:
        return ""
    if u.startswith(("http://", "https://")):
        return u
    return f"{CLOUDFRONT_BASE}/{u.lstrip('/')}"


def _extract_pyq_metadata(text: str) -> tuple[str | None, int | None, float | None]:
    qp_m = QP_CODE_RE.search(text)
    mm_m = MAX_MARKS_RE.search(text)
    dur_m = DURATION_RE.search(text)
    return (
        qp_m.group(1).upper() if qp_m else None,
        int(mm_m.group(1)) if mm_m else None,
        float(dur_m.group(1)) if dur_m else None,
    )


def parse_pyq_text(
    pages_text: list[str],
    paper_id: str,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Split cleaned SGOU PYQ page texts into sections[] and questions[]."""
    cleaned_pages = [PAGE_FOOTER_RE.sub("", normalize_unicode(p or "")) for p in pages_text]
    joined = "\n".join(cleaned_pages)

    # Locate Section A/B/C/D boundaries across the joined text while tracking page offsets
    page_offsets: list[tuple[int, int, int]] = []
    cursor = 0
    for idx, ptxt in enumerate(cleaned_pages, start=1):
        end = cursor + len(ptxt)
        page_offsets.append((cursor, end, idx))
        cursor = end + 1  # +1 for '\n'

    def _page_for_offset(off: int) -> int:
        for start, end, pnum in page_offsets:
            if start <= off <= end:
                return pnum
        return page_offsets[-1][2] if page_offsets else 1

    sec_matches = list(SECTION_HDR_RE.finditer(joined))
    section_spans: list[tuple[str, str, int, int]] = []
    if not sec_matches:
        section_spans.append(("A", "", 0, len(joined)))
    else:
        for i, m in enumerate(sec_matches):
            sec_name = m.group(2).upper()
            tail = m.group(3) or ""
            start = m.end()
            end = sec_matches[i + 1].start() if i + 1 < len(sec_matches) else len(joined)
            section_spans.append((sec_name, tail, start, end))

    sections: list[dict[str, Any]] = []
    questions: list[dict[str, Any]] = []
    used_qids: set[str] = set()

    for sec_name, header_tail, s_start, s_end in section_spans:
        chunk = joined[s_start:s_end]
        intro = header_tail + "\n" + chunk[:260]
        marks_each = 0
        choose = 0
        m_mult = MULT_MARKS_RE.search(intro)
        if m_mult:
            a, b = int(m_mult.group(1)), int(m_mult.group(2))
            # Heuristic: larger number is question count if <= 20 and smaller is marks, or vice versa in (2x5=10)
            # In SGOU `(2X5=10)` or `(5x2=10)` both occur; check marks_each phrase first.
            m_each = MARKS_EACH_RE.search(intro)
            if m_each:
                marks_each = int(m_each.group(1))
                choose = a if b == marks_each else b
            else:
                marks_each = min(a, b)
                choose = max(a, b)
        else:
            m_each = MARKS_EACH_RE.search(intro)
            if m_each:
                marks_each = int(m_each.group(1))

        q_starts = list(Q_START_RE.finditer(chunk))
        sec_q_count = 0
        for qi, qm in enumerate(q_starts):
            q_num = qm.group(1)
            q_begin = qm.end()
            q_end = q_starts[qi + 1].start() if qi + 1 < len(q_starts) else len(chunk)
            raw_stem = chunk[q_begin:q_end].strip()
            if len(raw_stem) < 6:
                continue

            parts = [p.strip() for p in OR_SPLIT_RE.split(raw_stem) if len(p.strip()) >= 6]
            if not parts:
                continue
            or_group = f"{sec_name}{q_num}" if len(parts) > 1 else None
            pdf_page = _page_for_offset(s_start + qm.start())
            for sub_idx, part in enumerate(parts):
                sec_q_count += 1
                suffix = chr(97 + sub_idx) if len(parts) > 1 else ""
                num_label = f"{q_num}{suffix}"
                base_qid = f"{paper_id}_{sec_name}{int(q_num):02d}{suffix}"
                qid = base_qid
                dup_idx = 2
                while qid in used_qids:
                    qid = f"{base_qid}_{dup_idx}"
                    dup_idx += 1
                used_qids.add(qid)
                stem_clean = " ".join(part.split())[:600]
                questions.append({
                    "id": qid,
                    "paper_id": paper_id,
                    "num": num_label,
                    "section": sec_name,
                    "or_group": or_group,
                    "marks": marks_each,
                    "pdf_page": pdf_page,
                    "keywords": extract_keywords(stem_clean),
                    "nodes": [],
                    "family": None,
                    "match_score": 0.0,
                    "match_state": "unmatched",
                    "stem": stem_clean,
                })

        sections.append({
            "name": sec_name,
            "marks_each": marks_each,
            "choose": choose if choose > 0 else sec_q_count,
            "total": max(sec_q_count, len(q_starts)),
        })

    return sections, questions


def load_paper_slots_from_catalogue(repo_root: Path) -> dict[str, list[dict[str, Any]]]:
    """Read `data/data.json` as source of truth, grouping raw paper slots by course_code."""
    raw = json.loads((repo_root / "data" / "data.json").read_text(encoding="utf-8"))
    by_course: dict[str, list[dict[str, Any]]] = {}
    for prog in raw:
        for p in prog.get("p", []):
            code, title, sem, yyyymm, sess, adm, rel_url, bad_note = (p + [""] * 8)[:8]
            code = str(code).strip().upper()
            url = _resolve_pdf_url(str(rel_url))
            if not code or not url:
                continue
            by_course.setdefault(code, []).append({
                "course": code,
                "title": str(title).strip(),
                "sem": sem,
                "exam_date": yyyymm,
                "session": str(sess or "").strip() or "Date not listed",
                "adm": str(adm or "").strip(),
                "url": url,
                "bad_note": str(bad_note or "").strip(),
            })
    return by_course


def _download_paper_pdf(
    url: str,
    cache_dir: Path,
    session: requests.Session,
    delay_sec: float = 0.2,
) -> Path | None:
    url_hash = hashlib.sha256(url.encode("utf-8")).hexdigest()[:16]
    papers_cache = cache_dir / "papers"
    papers_cache.mkdir(parents=True, exist_ok=True)
    dst = papers_cache / f"{url_hash}.pdf"
    if dst.exists() and dst.stat().st_size > 1024:
        return dst
    if delay_sec > 0:
        time.sleep(delay_sec)
    resp = session.get(url, timeout=30)
    resp.raise_for_status()
    if b"%PDF" not in resp.content[:1024]:
        return None
    dst.write_bytes(resp.content)
    return dst


def process_course_papers(
    code: str,
    slots: list[dict[str, Any]],
    cache_dir: Path,
    session: requests.Session,
    delay_sec: float = 0.15,
    use_ocr: bool = False,
) -> dict[str, Any]:
    """Download, deduplicate by content SHA-256 + (qp_code, session), quarantine, and split one course."""
    lang = infer_course_lang(code)
    by_sha: dict[str, dict[str, Any]] = {}
    flagged_papers: list[dict[str, Any]] = []

    for slot in slots:
        url = slot["url"]
        if slot.get("bad_note"):
            pid = f"{code}_{slot.get('exam_date') or '000000'}_{hashlib.sha256(url.encode()).hexdigest()[:8]}"
            flagged_papers.append({
                "paper_id": pid,
                "qp_code": None,
                "session": slot["session"],
                "exam_date": slot["exam_date"],
                "max_marks": None,
                "duration_hours": None,
                "sha256": None,
                "urls": [url],
                "status": "flagged_wrong_file",
                "flag_reason": slot["bad_note"],
                "ocr_used": False,
                "sections": [],
            })
            continue

        try:
            pdf_path = _download_paper_pdf(url, cache_dir, session, delay_sec=delay_sec)
        except Exception as exc:
            pid = f"{code}_{slot.get('exam_date') or '000000'}_{hashlib.sha256(url.encode()).hexdigest()[:8]}"
            flagged_papers.append({
                "paper_id": pid,
                "qp_code": None,
                "session": slot["session"],
                "exam_date": slot["exam_date"],
                "max_marks": None,
                "duration_hours": None,
                "sha256": None,
                "urls": [url],
                "status": "missing_pdf",
                "flag_reason": str(exc)[:120],
                "ocr_used": False,
                "sections": [],
            })
            continue

        if pdf_path is None:
            continue

        sha = sha256_file(pdf_path)
        if sha in by_sha:
            if url not in by_sha[sha]["urls"]:
                by_sha[sha]["urls"].append(url)
            continue

        by_sha[sha] = {
            "pdf_path": pdf_path,
            "sha256": sha,
            "session": slot["session"],
            "exam_date": slot["exam_date"],
            "urls": [url],
        }

    # Parse unique SHA-256 PDFs and dedup second time by (qp_code, exam_date)
    parsed_records: list[dict[str, Any]] = []
    all_questions: list[dict[str, Any]] = []
    seen_qp_sessions: dict[tuple[str, str], dict[str, Any]] = {}

    for sha, meta in by_sha.items():
        pdf_path = meta["pdf_path"]
        doc = pymupdf.open(str(pdf_path))
        try:
            pages_text = [normalize_unicode(doc[i].get_text("text")) for i in range(len(doc))]
        finally:
            doc.close()

        joined = "\n".join(pages_text)
        chars_per_page = len(re.sub(r"\s+", "", joined)) / max(1, len(pages_text))
        corrupt, reason = detect_text_corruption(joined, language=lang)
        ocr_used = False

        if (chars_per_page < 80 or corrupt) and use_ocr:
            ocr_map = ocr_pdf_pages(pdf_path, list(range(len(pages_text))), language=lang, dpi=260, psm=6)
            ocr_pages = [ocr_map.get(i, "") for i in range(len(pages_text))]
            ocr_joined = "\n".join(ocr_pages)
            ocr_bad, ocr_reason = detect_text_corruption(ocr_joined, language=lang)
            if not ocr_bad and len(re.sub(r"\s+", "", ocr_joined)) >= 80 * len(pages_text):
                pages_text = ocr_pages
                joined = ocr_joined
                chars_per_page = len(re.sub(r"\s+", "", joined)) / max(1, len(pages_text))
                corrupt = False
                reason = None
                ocr_used = True
            else:
                reason = ocr_reason or reason

        qp_code, max_marks, duration = _extract_pyq_metadata(joined)
        dedup_key = (qp_code, str(meta["exam_date"])) if qp_code else None
        if dedup_key and dedup_key in seen_qp_sessions:
            existing = seen_qp_sessions[dedup_key]
            for u in meta["urls"]:
                if u not in existing["urls"]:
                    existing["urls"].append(u)
            continue

        pid = f"{code}_{meta['exam_date'] or '000000'}_{sha[:8]}"
        if chars_per_page < 80 or corrupt:
            rec = {
                "paper_id": pid,
                "qp_code": qp_code,
                "session": meta["session"],
                "exam_date": meta["exam_date"],
                "max_marks": max_marks,
                "duration_hours": duration,
                "sha256": sha,
                "urls": meta["urls"],
                "status": "needs_ocr",
                "flag_reason": reason or "low_text_density",
                "ocr_used": ocr_used,
                "sections": [],
            }
            parsed_records.append(rec)
            if dedup_key:
                seen_qp_sessions[dedup_key] = rec
            continue

        sections, questions = parse_pyq_text(pages_text, pid)
        rec = {
            "paper_id": pid,
            "qp_code": qp_code,
            "session": meta["session"],
            "exam_date": meta["exam_date"],
            "max_marks": max_marks,
            "duration_hours": duration,
            "sha256": sha,
            "urls": meta["urls"],
            "status": "parsed",
            "flag_reason": None,
            "ocr_used": ocr_used,
            "sections": sections,
        }
        parsed_records.append(rec)
        all_questions.extend(questions)
        if dedup_key:
            seen_qp_sessions[dedup_key] = rec

    all_papers = parsed_records + flagged_papers
    parsed_sessions = sum(1 for p in parsed_records if p["status"] == "parsed")
    tier = 0 if parsed_sessions == 0 else (1 if parsed_sessions == 1 else (2 if parsed_sessions <= 3 else 3))

    return {
        "schema": "papers/1",
        "course": code,
        "mode": "full",
        "unique_sessions": parsed_sessions,
        "tier": tier,
        "total_marks_observed": sum(q["marks"] for q in all_questions),
        "papers": all_papers,
        "unit_weights": [],
        "families": [],
        "questions": all_questions,
    }
