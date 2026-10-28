import json
import sys
import unittest
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))
from gt_completeness import check_complete


class CompletenessFixtureTest(unittest.TestCase):
    def test_shared_fixtures(self):
        fixtures = json.loads((Path(__file__).parent / "fixtures" / "completeness.json").read_text(encoding="utf-8"))
        for case in fixtures:
            with self.subTest(case=case["name"]):
                self.assertEqual(check_complete(case["label"]), case["expected"])


if __name__ == "__main__":
    unittest.main()
