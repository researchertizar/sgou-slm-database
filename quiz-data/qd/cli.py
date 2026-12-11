"""CLI entrypoint for quiz-data (`python -m qd`)."""

from __future__ import annotations

import argparse
import json
import shutil
from collections import Counter
from pathlib import Path

import requests

from .build import build_practice_dist
from .catalogue import build_catalogue
from .fetch import fetch_courses
from .link import link_papers_to_outline
from .ocr import infer_course_lang
from .outline import extract_outline, inspect_pdf
from .papers import USER_AGENT, load_paper_slots_from_catalogue, process_course_papers


def _infer_lang(code: str, default_lang: str) -> str:
    return infer_course_lang(code, default_lang)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="qd", description="SGOU Quiz & Outline Data CLI")
    sub = parser.add_subparsers(dest="cmd", required=True)

    sub.add_parser("catalogue", help="Build deduplicated work/courses.json from data/data.json")

    p_fetch = sub.add_parser("fetch", help="Download PDFs into quiz-data/cache/")
    p_fetch.add_argument("codes", nargs="*", help="Course codes (default: all)")
    p_fetch.add_argument("--delay", type=float, default=0.25)

    p_out = sub.add_parser("outline", help="Inspect or extract course outlines")
    p_out.add_argument("codes", nargs="*", help="Course codes (or use --all)")
    p_out.add_argument("--all", action="store_true", help="Process all courses in work/courses.json")
    p_out.add_argument("--skip-existing", action="store_true", help="Skip courses with existing outline JSON")
    p_out.add_argument("--inspect", action="store_true")
    p_out.add_argument("--ocr-legacy", action="store_true", help="OCR Contents pages on font_legacy PDFs")
    p_out.add_argument("--language", default="auto")

    p_papers = sub.add_parser("papers", help="Fetch, deduplicate, and split PYQ papers")
    p_papers.add_argument("codes", nargs="*", help="Course codes (or use --all)")
    p_papers.add_argument("--all", action="store_true")
    p_papers.add_argument("--limit", type=int, default=None)
    p_papers.add_argument("--delay", type=float, default=0.15)
    p_papers.add_argument("--ocr", action="store_true", help="OCR quarantined PYQs")

    p_link = sub.add_parser("link", help="Link parsed PYQs to outlines and detect repeat clusters")
    p_link.add_argument("codes", nargs="*", help="Course codes (or use --all)")
    p_link.add_argument("--all", action="store_true")

    p_build = sub.add_parser("build", help="Validate and build data/practice/")
    p_build.add_argument("--sync", action="store_true", help="Copy dist/ to data/practice/")
    p_build.add_argument("--papers-mode", choices=["reference", "full"], default="reference")

    args = parser.parse_args(argv)
    qd_root = Path(__file__).resolve().parent.parent
    repo_root = qd_root.parent
    work_dir = qd_root / "work"
    cache_dir = qd_root / "cache"
    schemas_dir = qd_root / "schemas"
    dist_dir = qd_root / "dist"

    if args.cmd == "catalogue":
        res = build_catalogue(repo_root, work_dir / "courses.json")
        print(f"Catalogue built: {res['unique_courses']} unique courses from {res['slots_total']} slots.")
        return 0

    if args.cmd == "fetch":
        res = fetch_courses(work_dir / "courses.json", cache_dir, args.codes or None, delay_sec=args.delay)
        counts = Counter(info["status"] for info in res.values())
        print("Fetch summary:", dict(counts))
        for code, info in res.items():
            if info["status"] in ("error", "not_pdf", "missing_url"):
                print(f"  {code}: {info}")
        return 0

    if args.cmd == "outline":
        catalogue = json.loads((work_dir / "courses.json").read_text(encoding="utf-8"))["courses"]
        (work_dir / "outline").mkdir(parents=True, exist_ok=True)
        targets = list(catalogue.keys()) if args.all else [c.upper() for c in args.codes]
        if not targets:
            parser.error("Provide course codes or --all")

        methods: Counter[str] = Counter()
        legacy_count = 0
        errors = 0

        for idx, code in enumerate(targets, start=1):
            pdf_path = cache_dir / f"{code}.pdf"
            out_file = work_dir / "outline" / f"{code}.json"
            if args.skip_existing and out_file.exists():
                continue
            if not pdf_path.exists():
                methods["missing_pdf"] += 1
                continue
            lang = _infer_lang(code, args.language)
            if args.inspect:
                print(code, inspect_pdf(pdf_path, language=lang))
                continue
            try:
                meta = catalogue.get(code, {})
                doc = extract_outline(
                    pdf_path,
                    course=code,
                    title=meta.get("title", code),
                    pdf_url=meta.get("pdf_url", ""),
                    language=lang,
                    ocr_legacy=args.ocr_legacy,
                )
                out_file.write_text(json.dumps(doc, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
                methods[doc["source"]["method"]] += 1
                if doc["source"].get("font_legacy"):
                    legacy_count += 1
                if len(targets) <= 10 or idx % 50 == 0:
                    print(f"[{idx}/{len(targets)}] {code}: {len(doc['nodes'])} nodes ({doc['source']['method']})", flush=True)
            except Exception as exc:
                errors += 1
                print(f"[error] {code}: {exc}", flush=True)

        if not args.inspect:
            print(f"Outline summary: methods={dict(methods)}, font_legacy={legacy_count}, errors={errors}")
        return 0

    if args.cmd == "papers":
        by_course = load_paper_slots_from_catalogue(repo_root)
        (work_dir / "papers").mkdir(parents=True, exist_ok=True)
        targets = sorted(by_course.keys()) if args.all else [c.upper() for c in args.codes]
        if not targets:
            parser.error("Provide course codes or --all")
        if args.limit is not None:
            targets = targets[: args.limit]
        session = requests.Session()
        session.headers["User-Agent"] = USER_AGENT
        tiers: Counter[int] = Counter()
        for idx, code in enumerate(targets, start=1):
            slots = by_course.get(code, [])
            if not slots:
                continue
            doc = process_course_papers(code, slots, cache_dir, session, delay_sec=args.delay, use_ocr=args.ocr)
            (work_dir / "papers" / f"{code}.json").write_text(
                json.dumps(doc, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
            )
            tiers[doc["tier"]] += 1
            if len(targets) <= 10 or idx % 50 == 0:
                print(
                    f"[{idx}/{len(targets)}] {code}: tier={doc['tier']}, sessions={doc['unique_sessions']}, qs={len(doc['questions'])}",
                    flush=True,
                )
        print(f"Papers summary: tiers={dict(tiers)}")
        return 0

    if args.cmd == "link":
        papers_dir = work_dir / "papers"
        outline_dir = work_dir / "outline"
        if not papers_dir.exists():
            print("No work/papers directory found.")
            return 0
        targets = (
            [p.stem for p in sorted(papers_dir.glob("*.json"))]
            if args.all
            else [c.upper() for c in args.codes]
        )
        if not targets:
            parser.error("Provide course codes or --all")
        linked_qs = 0
        families_total = 0
        for code in targets:
            p_path = papers_dir / f"{code}.json"
            if not p_path.exists():
                continue
            p_doc = json.loads(p_path.read_text(encoding="utf-8"))
            o_path = outline_dir / f"{code}.json"
            o_doc = json.loads(o_path.read_text(encoding="utf-8")) if o_path.exists() else None
            slm_pdf = cache_dir / f"{code}.pdf"
            updated = link_papers_to_outline(p_doc, o_doc, slm_pdf_path=slm_pdf if slm_pdf.exists() else None)
            p_path.write_text(json.dumps(updated, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
            linked_qs += sum(1 for q in updated["questions"] if q.get("nodes"))
            families_total += len(updated.get("families", []))
        print(f"Link summary: courses={len(targets)}, linked_questions={linked_qs}, repeat_families={families_total}")
        return 0

    if args.cmd == "build":
        idx = build_practice_dist(work_dir, dist_dir, schemas_dir, papers_mode=args.papers_mode)
        print(f"Built dist/index.json with {len(idx['courses'])} course(s).")
        if args.sync:
            target = repo_root / "data" / "practice"
            staging = repo_root / "data" / ".practice_staging"
            if staging.exists():
                shutil.rmtree(staging)
            shutil.copytree(dist_dir, staging)
            if target.exists():
                shutil.rmtree(target)
            staging.rename(target)
            print(f"Synced atomically to {target}")
        return 0

    return 1
