#!/usr/bin/env python3
"""Build unified compact catalogue (`data/data.json` & `data/manifest.json`) without assignments."""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import re
import sys
from typing import Any

CDN_PREFIX = "https://d198y4z1gpgoxg.cloudfront.net/uploads/"
MOJIBAKE_TOKENS = ("â€”", "â€¢", "Ã", "\ufffd")

SHORT_NAMES: dict[str, str] = {
    "BACHELOR OF ARTS (ARABIC)": "B.A. Arabic",
    "BACHELOR OF ARTS (COMBINATION OF 3 SUBJECTS (AFZAL-UL-ULAMA)": "B.A. Afzal-ul-Ulama (Triple Main)",
    "BACHELOR OF ARTS (ECONOMICS)": "B.A. Economics",
    "BACHELOR OF ARTS (HINDI)": "B.A. Hindi",
    "BACHELOR OF ARTS (NANO ENTREPRENEURSHIP)": "B.A. Nano Entrepreneurship",
    "BACHELOR OF ARTS (PHILOSOPHY)": "B.A. Philosophy",
    "BACHELOR OF ARTS (POLITICAL SCIENCE)": "B.A. Political Science",
    "BACHELOR OF ARTS (PSYCHOLOGY)": "B.A. Psychology",
    "BACHELOR OF ARTS (SANSKRIT)": "B.A. Sanskrit",
    "BACHELOR OF ARTS ENGLISH LANGUAGE AND LITERATURE": "B.A. English Language and Literature",
    "BACHELOR OF ARTS HISTORY": "B.A. History",
    "BACHELOR OF ARTS MALAYALAM LANGUAGE AND LITERATURE": "B.A. Malayalam Language and Literature",
    "BACHELOR OF ARTS SOCIOLOGY": "B.A. Sociology",
    "BACHELOR OF BUSINESS ADMINISTRATION": "BBA",
    "BACHELOR OF COMMERCE": "B.Com",
    "BACHELOR OF COMPUTER APPLICATIONS": "BCA",
    "BACHELOR OF SCIENCE (DATA SCIENCE AND ANALYTICS)": "B.Sc. Data Science and Analytics",
    "BACHELOR OF ARTS (ENGLISH) 04 years duration": "B.A. English",
    "BACHELOR OF ARTS (HISTORY) 04 years duration": "B.A. History",
    "BACHELOR OF ARTS (MALAYALAM) 04 years duration": "B.A. Malayalam",
    "BACHELOR OF ARTS (SOCIOLOGY) 04 years duration": "B.A. Sociology",
    "BACHELOR OF BUSINESS ADMINISTRATION 04 years duration": "BBA",
    "BACHELOR OF COMMERCE 04 years duration": "B.Com",
    "MASTER OF ARTS (ARABIC)": "M.A. Arabic",
    "MASTER OF ARTS (ECONOMICS)": "M.A. Economics",
    "MASTER OF ARTS (ENGLISH)": "M.A. English",
    "MASTER OF ARTS (HINDI)": "M.A. Hindi",
    "MASTER OF ARTS (HISTORY)": "M.A. History",
    "MASTER OF ARTS (MALAYALAM)": "M.A. Malayalam",
    "MASTER OF ARTS (PHILOSOPHY)": "M.A. Philosophy",
    "MASTER OF ARTS (POLITICAL SCIENCE)": "M.A. Political Science",
    "MASTER OF ARTS (PUBLIC ADMINISTRATION)": "M.A. Public Administration",
    "MASTER OF ARTS (SANSKRIT)": "M.A. Sanskrit",
    "MASTER OF ARTS (SOCIOLOGY)": "M.A. Sociology",
    "MASTER OF BUSINESS ADMINISTRATION": "MBA",
    "MASTER OF COMMERCE": "M.Com",
    "MASTER OF COMPUTER APPLICATIONS": "MCA",
}

MONTHS = {
    "JANUARY": 1, "JAN": 1,
    "FEBRUARY": 2, "FEB": 2,
    "MARCH": 3, "MAR": 3,
    "APRIL": 4, "APR": 4,
    "MAY": 5,
    "JUNE": 6, "JUN": 6,
    "JULY": 7, "JUL": 7,
    "AUGUST": 8, "AUG": 8,
    "SEPTEMBER": 9, "SEP": 9, "SEPT": 9,
    "OCTOBER": 10, "OCT": 10,
    "NOVEMBER": 11, "NOV": 11,
    "DECEMBER": 12, "DEC": 12,
}


SLUG_OVERRIDES: dict[str, str] = {
    "BACHELOR OF ARTS (COMBINATION OF 3 SUBJECTS (AFZAL-UL-ULAMA)": "b-a-afzal-ul-ulama-3-subjects",
}

SGOU_COURSE_CODE_RE = re.compile(
    r"^(?:SG[BM]\d{2}[A-Z]{2}\d{2,3}[A-Z]{0,2}|[BM]\d{2}[A-Z]{2}\d{2,3}[A-Z]{0,2})$",
    re.IGNORECASE,
)


def read_package_version(repo_root: str) -> str:
    pkg_path = os.path.join(repo_root, "package.json")
    if os.path.exists(pkg_path):
        try:
            with open(pkg_path, encoding="utf-8") as f:
                ver = str(json.load(f).get("version") or "").strip()
            if ver:
                return ver if ver.startswith("v") else f"v{ver}"
        except Exception:
            pass
    return f"v{dt.date.today().strftime('%Y.%m.%d')}.1"


def slugify(text: str, level: str, raw_name: str = "") -> str:
    if raw_name in SLUG_OVERRIDES:
        return SLUG_OVERRIDES[raw_name]
    base = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    if level == "FYUG" and not base.endswith("fyug"):
        return f"{base}-fyug"
    return base


def rel_cdn_path(url: str) -> str:
    url = (url or "").strip()
    if not url:
        raise ValueError("Empty PDF URL encountered in catalogue source")
    return url[len(CDN_PREFIX):] if url.startswith(CDN_PREFIX) else url


def parse_sem_num(raw: Any) -> int:
    m = re.search(r"(\d+)", str(raw or ""))
    if not m:
        raise ValueError(f"Invalid semester label: {raw!r}")
    return int(m.group(1))


def parse_exam_date(raw: str | None) -> tuple[int, str]:
    text = (raw or "").strip()
    if not text or text.upper() in ("N/A", "UNKNOWN", "NONE"):
        return 0, ""
    # Expect formats like "MARCH 2026" or "MAY 2024 (SUPP)"
    ym = re.search(r"(20\d{2})", text)
    year = int(ym.group(1)) if ym else 0
    month = 0
    for token in re.split(r"[\s,/()-]+", text.upper()):
        if token in MONTHS:
            month = MONTHS[token]
            break
    sort_key = year * 100 + month if year else 0
    pretty = " ".join(w.capitalize() for w in text.split())
    return sort_key, pretty


def assert_clean_utf8(value: str, context: str) -> None:
    for bad in MOJIBAKE_TOKENS:
        if bad in value:
            raise ValueError(f"Mojibake token {bad!r} found in {context}: {value!r}")


def build_catalogue(repo_root: str, write_output: bool = True, version: str | None = None) -> dict[str, Any]:
    data_dir = os.path.join(repo_root, "data")
    with open(os.path.join(data_dir, "sgou_slm_data.json"), encoding="utf-8") as f:
        slm_data = json.load(f)
    with open(os.path.join(data_dir, "sgou_questions_cleaned.json"), encoding="utf-8") as f:
        pyq_data = json.load(f)
    overrides_path = os.path.join(data_dir, "pyq_overrides.json")
    overrides: dict[str, Any] = {}
    if os.path.exists(overrides_path):
        with open(overrides_path, encoding="utf-8") as f:
            overrides = json.load(f)

    pyq_by_prog = {p["course_title"].strip(): p for p in pyq_data}

    programmes: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    total_books = 0
    total_papers = 0
    joined_papers = 0
    unmatched_papers = 0
    flagged_papers = 0
    undated_papers = 0

    for prog in slm_data:
        name = prog["programme_name"].strip()
        level = prog["level"].strip().upper()
        if level not in ("FYUG", "UG", "PG"):
            raise ValueError(f"Unexpected level {level!r} for {name}")
        assert_clean_utf8(name, "programme_name")

        short = SHORT_NAMES.get(name, name.title())
        pid = slugify(short, level, name)
        if pid in seen_ids:
            pid = f"{pid}-{level.lower()}"
        seen_ids.add(pid)

        exam_dates_map = overrides.get("_exam_dates", {}) if isinstance(overrides.get("_exam_dates"), dict) else {}
        code_by_pdf = overrides.get("_course_code_by_pdf", {}) if isinstance(overrides.get("_course_code_by_pdf"), dict) else {}
        code_aliases = overrides.get("_course_code_aliases", {}) if isinstance(overrides.get("_course_code_aliases"), dict) else {}

        course_codes: set[str] = set()
        sem_entries: list[list[Any]] = []
        for sem in prog.get("semesters", []):
            s_num = parse_sem_num(sem.get("semester"))
            courses_out: list[list[str]] = []
            for c in sem.get("courses", []):
                cname = (c.get("name") or "").strip()
                ccode = (c.get("code") or "").strip()
                if SGOU_COURSE_CODE_RE.match(cname) and not SGOU_COURSE_CODE_RE.match(ccode):
                    cname, ccode = ccode, cname
                ccode = ccode.upper()
                cpath = rel_cdn_path(c.get("pdf_url", ""))
                assert_clean_utf8(cname, f"{pid} course {ccode}")
                courses_out.append([cname, ccode, cpath])
                if ccode:
                    course_codes.add(ccode)
                total_books += 1
            sem_entries.append([s_num, courses_out])
        sem_entries.sort(key=lambda item: item[0])

        papers_out: list[list[Any]] = []
        q_prog = pyq_by_prog.get(name, {})
        for q in q_prog.get("previous_year_questions", []):
            total_papers += 1
            q_url = (q.get("pdf_url") or "").strip()
            q_path = rel_cdn_path(q_url)
            q_code = (code_by_pdf.get(q_path) or code_by_pdf.get(q_url) or q.get("course_code") or "").strip().upper()
            if q_code not in course_codes and q_code in code_aliases:
                candidate = str(code_aliases[q_code]).strip().upper()
                if candidate in course_codes:
                    q_code = candidate
            q_name = (q.get("clean_subject_name") or q.get("subject_name") or "").strip()
            q_sem = parse_sem_num(q.get("semester"))
            raw_exam_date = exam_dates_map.get(q_path) or exam_dates_map.get(q_url) or q.get("exam_date")
            sort_ym, session_label = parse_exam_date(raw_exam_date)
            if sort_ym == 0:
                undated_papers += 1
            q_batch = (q.get("admission_batch") or "").strip()

            override = overrides.get(q_url) or overrides.get(CDN_PREFIX + q_path)
            bad_note = ""
            if isinstance(override, dict) and override.get("type") == "UPSTREAM_MISMATCH":
                bad_note = (override.get("reason") or "Mismatched file on university portal.").strip()
                flagged_papers += 1

            if q_code and q_code in course_codes:
                joined_papers += 1
            else:
                unmatched_papers += 1

            papers_out.append([q_code, q_name, q_sem, sort_ym, session_label, q_batch, q_path, bad_note])

        programmes.append({
            "id": pid,
            "n": name,
            "s": short,
            "l": level,
            "sem": sem_entries,
            "p": papers_out,
        })

    data_bytes = json.dumps(programmes, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    data_hash = hashlib.sha256(data_bytes).hexdigest()[:12]
    today_ver = version or read_package_version(repo_root)

    manifest = {
        "version": today_ver,
        "generatedAt": dt.datetime.now(dt.timezone.utc).isoformat(),
        "dataHash": data_hash,
        "cdnBase": CDN_PREFIX,
        "counts": {
            "programmes": len(programmes),
            "books": total_books,
            "papers": total_papers,
            "joinedPapers": joined_papers,
            "unmatchedPapers": unmatched_papers,
            "flaggedPapers": flagged_papers,
            "undatedPapers": undated_papers,
        },
    }

    if write_output:
        with open(os.path.join(data_dir, "data.json"), "wb") as f:
            f.write(data_bytes)
        with open(os.path.join(data_dir, "manifest.json"), "w", encoding="utf-8") as f:
            json.dump(manifest, f, indent=2, ensure_ascii=False)
            f.write("\n")

    return {"data": programmes, "manifest": manifest}


def main() -> int:
    parser = argparse.ArgumentParser(description="Build SGOU Scholar unified catalogue JSON.")
    parser.add_argument("--verify", action="store_true", help="Validate without writing files.")
    parser.add_argument("--version", default=None, help="Explicit version string for manifest.json.")
    args = parser.parse_args()

    repo_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    res = build_catalogue(repo_root, write_output=not args.verify, version=args.version)
    counts = res["manifest"]["counts"]
    print(
        f"[catalogue] programmes={counts['programmes']} books={counts['books']} "
        f"papers={counts['papers']} joined={counts['joinedPapers']} "
        f"unmatched={counts['unmatchedPapers']} flagged={counts['flaggedPapers']} "
        f"undated={counts['undatedPapers']} hash={res['manifest']['dataHash']}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
