"""Contract tests for catalogue generation: normalized shapes, counts, encoding, and validation failures."""

import json
import os
import unittest

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class TestBuildCatalogue(unittest.TestCase):
    def test_build_catalogue_produces_expected_counts_without_assignments(self):
        from scripts.build_catalogue import build_catalogue

        result = build_catalogue(REPO_ROOT, write_output=False)
        manifest = result["manifest"]
        programmes = result["data"]

        self.assertEqual(manifest["version"], "v2.0.2")
        self.assertEqual(manifest["counts"]["programmes"], 37)
        self.assertEqual(manifest["counts"]["books"], 1308)
        self.assertEqual(manifest["counts"]["papers"], 1044)
        self.assertEqual(manifest["counts"]["joinedPapers"], 1030)
        self.assertEqual(manifest["counts"]["unmatchedPapers"], 14)
        self.assertEqual(manifest["counts"]["flaggedPapers"], 3)
        self.assertEqual(manifest["counts"]["undatedPapers"], 0)
        self.assertNotIn("assignments", manifest["counts"])

        for prog in programmes:
            self.assertNotIn("a", prog)
            self.assertIn(prog["l"], ("FYUG", "UG", "PG"))
            self.assertTrue(prog["s"])
            self.assertTrue(prog["id"])
            if "afzal" in prog["s"].lower():
                self.assertNotIn("3 subjects", prog["s"].lower())
            course_count = sum(len(sem[1]) for sem in prog.get("sem", []))
            self.assertGreater(course_count, 0, f"Programme {prog['s']} has zero courses")

        # Data trust bounds prevent silent drift in unmatched or undated PYQs
        self.assertLessEqual(manifest["counts"]["unmatchedPapers"], 20)
        self.assertEqual(manifest["counts"]["undatedPapers"], 0)

        from scripts.validate_catalogue import validate_catalogue
        self.assertEqual(validate_catalogue(REPO_ROOT, check_links=False), [])

        # Ensure UTF-8 clean with zero mojibake
        serialized = json.dumps(result, ensure_ascii=False)
        self.assertNotIn("â€”", serialized)
        self.assertNotIn("â€¢", serialized)


if __name__ == "__main__":
    unittest.main()
