"""Mark-weighted PYQ-to-outline linker and cross-session repeat-cluster detector."""

from __future__ import annotations

import math
import re
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

import pymupdf

from .ocr import normalize_unicode
from .papers import STOPWORDS, strip_boilerplate

TOKEN_RE = re.compile(r"[\w\u0900-\u097F\u0D00-\u0D7F\u0600-\u06FF]{3,}")


def _tokenize(text: str) -> list[str]:
    cleaned = strip_boilerplate(normalize_unicode(text)).lower()
    return [t for t in TOKEN_RE.findall(cleaned) if t not in STOPWORDS and not t.isdigit()]


def _ngrams(tokens: list[str]) -> Counter[str]:
    counts: Counter[str] = Counter(tokens)
    for i in range(len(tokens) - 1):
        counts[f"{tokens[i]}_{tokens[i + 1]}"] += 1
    return counts


def _select_target_units(nodes: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Select uniform unit granularity, excluding backmatter role=='section' nodes."""
    parent_ids_with_units = {
        n["parent"] for n in nodes if n.get("role") == "unit" and n.get("parent")
    }
    targets: list[dict[str, Any]] = []
    for n in nodes:
        role = n.get("role", "unit")
        if role == "section":
            continue
        if role == "unit":
            targets.append(n)
        elif role == "block" and n["id"] not in parent_ids_with_units:
            targets.append(n)
    return targets


def _compute_unit_spans(
    all_nodes: list[dict[str, Any]],
    targets: list[dict[str, Any]],
    total_pages: int,
) -> dict[str, tuple[int, int]]:
    ordered = sorted(all_nodes, key=lambda x: (int(x.get("pdf", 1)), x["id"]))
    target_ids = {t["id"] for t in targets}
    spans: dict[str, tuple[int, int]] = {}
    for idx, node in enumerate(ordered):
        if node["id"] not in target_ids:
            continue
        start = max(1, int(node.get("pdf", 1)))
        end = total_pages + 1
        lvl = int(node.get("level", 1))
        for nxt in ordered[idx + 1 :]:
            if int(nxt.get("level", 1)) <= lvl and int(nxt.get("pdf", 1)) > start:
                end = int(nxt["pdf"])
                break
        spans[node["id"]] = (start, max(start + 1, end))
    return spans


def link_papers_to_outline(
    papers_doc: dict[str, Any],
    outline_doc: dict[str, Any] | None,
    slm_pdf_path: Path | None = None,
    min_score: float = 0.25,
    repeat_jaccard: float = 0.72,
) -> dict[str, Any]:
    """Link parsed questions to outline units, cluster cross-session repeats, and compute unit_weights."""
    questions = papers_doc.get("questions", [])
    papers = papers_doc.get("papers", [])
    parsed_sessions = sum(1 for p in papers if p.get("status") == "parsed")

    unit_docs: list[tuple[dict[str, Any], Counter[str], Counter[str]]] = []
    if outline_doc and not outline_doc.get("source", {}).get("font_legacy"):
        all_nodes = outline_doc.get("nodes", [])
        total_pages = int(outline_doc.get("source", {}).get("pages", 1))
        targets = _select_target_units(all_nodes)
        spans = _compute_unit_spans(all_nodes, targets, total_pages)

        children_by_parent: dict[str, list[str]] = defaultdict(list)
        for n in all_nodes:
            if n.get("parent") and n.get("role") in ("topic", "subtopic"):
                children_by_parent[n["parent"]].append(n.get("title", ""))

        page_texts: dict[int, str] = {}
        if slm_pdf_path and slm_pdf_path.exists():
            pdf = pymupdf.open(str(slm_pdf_path))
            try:
                for nid, (s_pg, e_pg) in spans.items():
                    for pg in range(max(1, s_pg), min(len(pdf) + 1, e_pg)):
                        if pg not in page_texts:
                            page_texts[pg] = normalize_unicode(pdf[pg - 1].get_text("text"))
            finally:
                pdf.close()

        for unit in targets:
            uid = unit["id"]
            title_blob = " ".join([unit.get("title", "")] + children_by_parent.get(uid, []))
            title_vec = _ngrams(_tokenize(title_blob))
            s_pg, e_pg = spans.get(uid, (1, 1))
            body_blob = " ".join(page_texts.get(pg, "") for pg in range(s_pg, min(e_pg, s_pg + 18)))
            body_vec = _ngrams(_tokenize(body_blob))
            if title_vec or body_vec:
                unit_docs.append((unit, title_vec, body_vec))

    # Build IDF across target units (length-invariant query-coverage scoring)
    df: Counter[str] = Counter()
    for _, t_vec, b_vec in unit_docs:
        for term in set(t_vec.keys()) | set(b_vec.keys()):
            df[term] += 1
    n_units = max(1, len(unit_docs))

    def _idf(term: str) -> float:
        return math.log((n_units + 1.0) / (1.0 + df.get(term, 0))) + 1.0

    for q in questions:
        q_toks = _tokenize(q.get("stem") or " ".join(q.get("keywords", [])))
        q_terms = list(_ngrams(q_toks).keys())
        if not q_terms or not unit_docs:
            q["nodes"] = []
            q["match_score"] = 0.0
            q["match_state"] = "unmatched"
            continue

        q_weights = {t: _idf(t) for t in q_terms}
        q_denom = sum(q_weights.values()) or 1.0
        scored: list[tuple[float, str]] = []
        for unit, t_vec, b_vec in unit_docs:
            hit_score = 0.0
            for t, qw in q_weights.items():
                if t in t_vec:
                    hit_score += qw
                elif b_vec.get(t, 0) >= 2:
                    hit_score += qw * 0.8
                elif b_vec.get(t, 0) == 1:
                    hit_score += qw * 0.45
            score = min(1.0, hit_score / q_denom)
            if score >= min_score:
                scored.append((score, unit["id"]))
        scored.sort(reverse=True)
        if scored:
            q["nodes"] = [uid for _, uid in scored[:2]]
            q["match_score"] = round(scored[0][0], 3)
            q["match_state"] = "suggested"
        else:
            q["nodes"] = []
            q["match_score"] = 0.0
            q["match_state"] = "unmatched"

    # Cross-session repeat clustering (only across distinct paper_ids)
    q_token_sets = [set(_tokenize(q.get("stem") or " ".join(q.get("keywords", [])))) for q in questions]
    clusters: list[list[int]] = []
    assigned: set[int] = set()
    for i in range(len(questions)):
        if i in assigned or len(q_token_sets[i]) < 2:
            continue
        group = [i]
        for j in range(i + 1, len(questions)):
            if j in assigned or questions[i]["paper_id"] == questions[j]["paper_id"]:
                continue
            a, b = q_token_sets[i], q_token_sets[j]
            inter = len(a & b)
            union = len(a | b)
            if inter >= 2 and union > 0 and (inter / union) >= repeat_jaccard:
                # Ensure no two questions from the same paper collide in one cluster
                if all(questions[k]["paper_id"] != questions[j]["paper_id"] for k in group):
                    group.append(j)
        if len(group) >= 2:
            for idx in group:
                assigned.add(idx)
            clusters.append(group)

    families: list[dict[str, Any]] = []
    unit_families: dict[str, set[str]] = defaultdict(set)
    for f_idx, group in enumerate(
        sorted(clusters, key=lambda g: (-len(g), -sum(questions[i]["marks"] for i in g))),
        start=1,
    ):
        fid = f"f{f_idx:02d}"
        node_counts: Counter[str] = Counter()
        total_m = 0
        for qi in group:
            questions[qi]["family"] = fid
            total_m += int(questions[qi].get("marks", 0))
            for uid in questions[qi].get("nodes", []):
                node_counts[uid] += 1
                unit_families[uid].add(fid)
        rep = questions[group[0]]
        hint = " ".join((rep.get("keywords") or [])[:4]) or (rep.get("stem") or "")[:60]
        families.append({
            "family": fid,
            "sessions_count": len({questions[i]["paper_id"] for i in group}),
            "avg_marks": round(total_m / len(group), 1),
            "topic_hint": hint,
            "nodes": [uid for uid, _ in node_counts.most_common(2)],
        })

    # Mark-weighted Unit Intelligence
    unit_title_map = {u["id"]: u.get("title", u["id"]) for u, _, _ in unit_docs}
    unit_papers: dict[str, set[str]] = defaultdict(set)
    unit_marks: Counter[str] = Counter()
    unit_sec_types: dict[str, set[str]] = defaultdict(set)

    for q in questions:
        marks = int(q.get("marks", 0))
        sec_label = f"Sec {q.get('section', 'A')}" + (f" ({marks}m)" if marks else "")
        for uid in q.get("nodes", []):
            unit_papers[uid].add(q["paper_id"])
            unit_marks[uid] += marks
            unit_sec_types[uid].add(sec_label)

    total_matched_marks = sum(unit_marks.values())
    unit_weights: list[dict[str, Any]] = []
    for uid, pids in unit_papers.items():
        tot_m = unit_marks[uid]
        share = round((100.0 * tot_m / total_matched_marks), 1) if total_matched_marks > 0 else 0.0
        unit_weights.append({
            "node_id": uid,
            "title": unit_title_map.get(uid, uid),
            "sessions_hit": len(pids),
            "sessions_total": parsed_sessions,
            "total_marks": tot_m,
            "avg_marks": round(tot_m / max(1, parsed_sessions), 1),
            "mark_share_pct": share,
            "sec_types": sorted(unit_sec_types[uid]),
            "repeat_count": len(unit_families.get(uid, set())),
        })

    unit_weights.sort(key=lambda u: (-u["total_marks"], -u["sessions_hit"], u["node_id"]))
    papers_doc["unit_weights"] = unit_weights
    papers_doc["families"] = families
    return papers_doc
