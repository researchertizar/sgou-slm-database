"""Unit tests for quiz-data outline extraction, validation, and deterministic build."""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

import fitz

QD_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(QD_ROOT))

from qd.build import build_practice_dist  # noqa: E402
from qd.outline import extract_outline  # noqa: E402
from qd.validate import validate_outline_doc  # noqa: E402


class TestQdPipeline(unittest.TestCase):
    def test_bookmarks_extraction_and_validation(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            pdf = Path(tmp) / "bookmarked.pdf"
            doc = fitz.open()
            for i in range(4):
                p = doc.new_page()
                p.insert_text((72, 72), f"Page {i + 1} content")
            doc.set_toc([[1, "Block 1: Foundations", 1], [2, "Unit 1: Basics", 2], [2, "Unit 2: Practice", 4]])
            doc.save(str(pdf))
            doc.close()

            out = extract_outline(pdf, "B21TEST01", "Test Book", "https://example.com/a.pdf")
            self.assertEqual(out["source"]["method"], "bookmarks")
            self.assertEqual(len(out["nodes"]), 3)
            self.assertEqual(out["nodes"][1]["parent"], "n0001")
            self.assertEqual(out["nodes"][1]["role"], "unit")
            self.assertEqual(validate_outline_doc(out, QD_ROOT / "schemas"), [])

    def test_contents_page_with_offset(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            pdf = Path(tmp) / "contents.pdf"
            doc = fitz.open()
            doc.new_page().insert_text((72, 72), "Cover")
            doc.new_page().insert_text(
                (72, 72),
                "CONTENTS\nBlock 1 Introduction .......... 1\nUnit 2 Grammar .......... 3\n",
            )
            doc.new_page().insert_text((72, 72), "Block 1 Introduction\nBody starts here")
            doc.new_page().insert_text((72, 72), "More text")
            doc.new_page().insert_text((72, 72), "Unit 2 Grammar\nDetails here")
            doc.save(str(pdf))
            doc.close()

            out = extract_outline(pdf, "B21TEST02", "Contents Book", "https://example.com/b.pdf")
            self.assertEqual(out["source"]["method"], "contents")
            self.assertEqual(out["source"]["page_offset"], 2)
            self.assertEqual(out["nodes"][0]["pdf"], 3)
            self.assertEqual(out["nodes"][0]["printed"], 1)
            self.assertEqual(validate_outline_doc(out, QD_ROOT / "schemas"), [])

    def test_binder_bookmarks_ignored_for_multiline_contents(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            pdf = Path(tmp) / "sgou_style.pdf"
            doc = pymupdf.open() if hasattr(__import__("sys"), "x") else fitz.open()
            doc.new_page().insert_text((72, 72), "Cover")
            doc.new_page().insert_text(
                (72, 72),
                "C O N T E N T S\nBlock-1\nFoundations 01\n1\nUnit 1\nBasics\n2\n",
            )
            doc.new_page().insert_text((72, 72), "Block-1 Foundations 01\nIntro text")
            doc.new_page().insert_text((72, 72), "Unit 1 Basics\nBody text")
            doc.set_toc([[1, "Binder1", 1], [2, "B21XX-Draft", 2]])
            doc.save(str(pdf))
            doc.close()

            out = extract_outline(pdf, "B21TEST04", "SGOU Style", "https://example.com/d.pdf")
            self.assertEqual(out["source"]["method"], "contents")
            self.assertEqual(out["source"]["page_offset"], 2)
            self.assertEqual(out["nodes"][0]["title"], "Block-1 Foundations 01")
            self.assertEqual(out["nodes"][0]["pdf"], 3)
            self.assertEqual(out["nodes"][1]["title"], "Unit 1 Basics")
            self.assertEqual(out["nodes"][1]["pdf"], 4)
            self.assertEqual(validate_outline_doc(out, QD_ROOT / "schemas"), [])

    def test_deterministic_build(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            t = Path(tmp)
            work = t / "work"
            (work / "outline").mkdir(parents=True)
            sample = {
                "schema": "outline/1",
                "course": "B21TEST03",
                "title": "Sample",
                "language": "en",
                "source": {
                    "pdf_url": "https://example.com/c.pdf",
                    "sha256": "a" * 64,
                    "pages": 5,
                    "page_offset": 0,
                    "method": "manual",
                },
                "nodes": [
                    {"id": "n0001", "parent": None, "title": "Block 1", "level": 0, "role": "block", "pdf": 1, "printed": 1}
                ],
            }
            (work / "outline" / "B21TEST03.json").write_text(json.dumps(sample), encoding="utf-8")
            d1 = t / "dist1"
            d2 = t / "dist2"
            build_practice_dist(work, d1, QD_ROOT / "schemas")
            build_practice_dist(work, d2, QD_ROOT / "schemas")
            self.assertEqual(
                (d1 / "outline" / "B21TEST03.json").read_bytes(),
                (d2 / "outline" / "B21TEST03.json").read_bytes(),
            )


if __name__ == "__main__":
    unittest.main()
