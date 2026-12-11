"""Unit tests for Wave 2 PYQ ingestion, quarantine, linking, OCR helpers, and dist build."""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

QD_ROOT = Path(__file__).resolve().parent.parent
if str(QD_ROOT) not in sys.path:
    sys.path.insert(0, str(QD_ROOT))

from qd.build import build_practice_dist
from qd.link import link_papers_to_outline
from qd.ocr import detect_text_corruption, infer_course_lang
from qd.outline import _infer_level_and_role
from qd.papers import parse_pyq_text
from qd.validate import validate_index_doc, validate_papers_doc


class TestWave2Pipeline(unittest.TestCase):
    def test_infer_course_lang_all_scripts(self) -> None:
        self.assertEqual(infer_course_lang("B21ML01LC"), "ml")
        self.assertEqual(infer_course_lang("B21HD01LC"), "hi")
        self.assertEqual(infer_course_lang("B21SN02DC"), "sa")
        self.assertEqual(infer_course_lang("B21AR01AC"), "ar")
        self.assertEqual(infer_course_lang("SGB24HD101AC"), "hi")
        self.assertEqual(infer_course_lang("SGB24AR102AC"), "ar")
        self.assertEqual(infer_course_lang("B21CA07DC"), "en")

    def test_corruption_quarantine_and_clean_unicode(self) -> None:
        bad_ml, r_ml = detect_text_corruption("1. വവവവവവവവവവവവവവ മമമമമമമമമമമമമമമമമമമമ", language="ml")
        self.assertTrue(bad_ml)
        self.assertEqual(r_ml, "repeated_glyph_cmap")

        bad_hi, r_hi = detect_text_corruption("BLOCK - 01. Ê½xnÒ ±ÉPÉÙEòlÉÉ ", language="en")
        self.assertTrue(bad_hi)
        self.assertEqual(r_hi, "legacy_ascii_font")

        clean_ml, _ = detect_text_corruption(
            "മലയാള സാഹിത്യം ആധുനിക കവിതയും കഥയും വ്യാകരണവും പരീക്ഷാ ചോദ്യങ്ങൾ",
            language="ml",
        )
        self.assertFalse(clean_ml)

        clean_hi, _ = detect_text_corruption(
            "हिन्दी गद्य साहित्य और संरचना इकाई 1 प्रेमचंद की कहानियाँ",
            language="hi",
        )
        self.assertFalse(clean_hi)

    def test_cycle_heading_role(self) -> None:
        lvl, role = _infer_level_and_role("Cycle 1 Data Structures Lab")
        self.assertEqual((lvl, role), (0, "block"))

    def test_section_scoped_pyq_splitter(self) -> None:
        pages = [
            (
                "QP CODE: H1023\nTime: 3 Hours Max Marks: 70\n"
                "Section A\nEach question carries 2 marks. (2X5=10)\n"
                "1. Define Python list comprehension with an example.\n"
                "2. Explain dictionary methods in Python.\n"
                "Page 1 of 2"
            ),
            (
                "Section B\nEach question carries 5 marks.\n"
                "1. Discuss object-oriented inheritance and polymorphism in Python.\n"
                "OR\n"
                "Explain exception handling and custom exceptions in Python.\n"
                "Page 2 of 2"
            ),
        ]
        sections, questions = parse_pyq_text(pages, "B21CA07DC_202602_abc12345")
        self.assertEqual(len(sections), 2)
        self.assertEqual(sections[0]["marks_each"], 2)
        self.assertEqual(sections[1]["marks_each"], 5)
        self.assertEqual(len(questions), 4)
        self.assertEqual(questions[2]["or_group"], "B1")
        self.assertEqual(questions[3]["num"], "1b")

    def test_linker_excludes_backmatter_and_builds_tiers(self) -> None:
        outline = {
            "schema": "outline/1",
            "course": "B21CA07DC",
            "title": "Programming with Python",
            "language": "en",
            "source": {"pdf_url": "https://example.com/a.pdf", "sha256": "a" * 64, "pages": 100, "page_offset": 2, "method": "contents", "font_legacy": False},
            "nodes": [
                {"id": "n0001", "parent": None, "title": "Block 1 Python Basics", "level": 0, "role": "block", "pdf": 5, "printed": 3},
                {"id": "n0002", "parent": "n0001", "title": "Unit 1 List Comprehension and Tuples", "level": 1, "role": "unit", "pdf": 6, "printed": 4},
                {"id": "n0003", "parent": "n0001", "title": "Unit 2 Object Oriented Inheritance Polymorphism", "level": 1, "role": "unit", "pdf": 30, "printed": 28},
                {"id": "n0004", "parent": None, "title": "Model Question Paper List Comprehension", "level": 0, "role": "section", "pdf": 90, "printed": 88},
            ],
        }
        papers_doc = {
            "schema": "papers/1",
            "course": "B21CA07DC",
            "mode": "full",
            "unique_sessions": 2,
            "tier": 2,
            "total_marks_observed": 14,
            "papers": [
                {"paper_id": "paper_01", "qp_code": "H1023", "session": "Feb 2026", "exam_date": 202602, "max_marks": 70, "duration_hours": 3, "sha256": "b" * 64, "urls": ["https://example.com/p1.pdf"], "status": "parsed", "flag_reason": None, "ocr_used": False, "sections": []},
                {"paper_id": "paper_02", "qp_code": "H1099", "session": "Aug 2025", "exam_date": 202508, "max_marks": 70, "duration_hours": 3, "sha256": "c" * 64, "urls": ["https://example.com/p2.pdf"], "status": "parsed", "flag_reason": None, "ocr_used": False, "sections": []},
            ],
            "unit_weights": [],
            "families": [],
            "questions": [
                {"id": "q_001", "paper_id": "paper_01", "num": "1", "section": "A", "or_group": None, "marks": 2, "pdf_page": 1, "keywords": ["list", "comprehension", "tuples"], "nodes": [], "family": None, "match_score": 0.0, "match_state": "unmatched", "stem": "Explain list comprehension and tuples in Python."},
                {"id": "q_002", "paper_id": "paper_02", "num": "1", "section": "A", "or_group": None, "marks": 2, "pdf_page": 1, "keywords": ["list", "comprehension", "tuples"], "nodes": [], "family": None, "match_score": 0.0, "match_state": "unmatched", "stem": "Write a short note on list comprehension and tuples in Python."},
                {"id": "q_003", "paper_id": "paper_01", "num": "2", "section": "B", "or_group": None, "marks": 10, "pdf_page": 2, "keywords": ["object", "oriented", "inheritance", "polymorphism"], "nodes": [], "family": None, "match_score": 0.0, "match_state": "unmatched", "stem": "Discuss object oriented inheritance and polymorphism."},
            ],
        }
        linked = link_papers_to_outline(papers_doc, outline, min_score=0.25)
        self.assertNotIn("n0004", linked["questions"][0]["nodes"])
        self.assertIn("n0002", linked["questions"][0]["nodes"])
        self.assertEqual(len(linked["families"]), 1)
        self.assertEqual(linked["families"][0]["sessions_count"], 2)
        self.assertEqual(linked["unit_weights"][0]["node_id"], "n0003")

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            work = root / "work"
            dist = root / "dist"
            (work / "outline").mkdir(parents=True)
            (work / "papers").mkdir(parents=True)
            (work / "outline" / "B21CA07DC.json").write_text(json.dumps(outline), encoding="utf-8")
            (work / "papers" / "B21CA07DC.json").write_text(json.dumps(linked), encoding="utf-8")
            schemas = QD_ROOT / "schemas"
            idx = build_practice_dist(work, dist, schemas, papers_mode="reference")
            self.assertEqual(validate_index_doc(idx, schemas), [])
            pub_p = json.loads((dist / "papers" / "B21CA07DC.json").read_text(encoding="utf-8"))
            self.assertEqual(validate_papers_doc(pub_p, schemas), [])
            self.assertIsNone(pub_p["questions"][0]["stem"])


if __name__ == "__main__":
    unittest.main()
