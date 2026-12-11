"""Build deduplicated course catalogue from data/data.json."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

CDN_PREFIX = "https://d198y4z1gpgoxg.cloudfront.net/uploads/"


def build_catalogue(repo_root: Path, out_path: Path) -> dict[str, Any]:
    """Read data/data.json and emit unique course records keyed by course code."""
    data_path = repo_root / "data" / "data.json"
    programmes = json.loads(data_path.read_text(encoding="utf-8"))

    courses: dict[str, dict[str, Any]] = {}
    slots_total = 0

    for prog in programmes:
        prog_name = str(prog.get("n", "")).strip()
        for sem_entry in prog.get("sem", []):
            if not isinstance(sem_entry, list) or len(sem_entry) < 2:
                continue
            for subj in sem_entry[1]:
                if not isinstance(subj, list) or len(subj) < 3:
                    continue
                slots_total += 1
                title = str(subj[0]).strip()
                code = str(subj[1]).strip().upper()
                rel_pdf = str(subj[2]).strip()
                if not code:
                    continue
                pdf_url = rel_pdf if rel_pdf.startswith("http") else f"{CDN_PREFIX}{rel_pdf.lstrip('/')}"
                if code not in courses:
                    courses[code] = {
                        "code": code,
                        "title": title,
                        "pdf_url": pdf_url,
                        "programmes": [prog_name] if prog_name else [],
                    }
                else:
                    if prog_name and prog_name not in courses[code]["programmes"]:
                        courses[code]["programmes"].append(prog_name)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "slots_total": slots_total,
        "unique_courses": len(courses),
        "courses": dict(sorted(courses.items())),
    }
    out_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return payload
