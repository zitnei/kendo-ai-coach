import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).parents[1]))
from gt_eval import score_human_agreement, score_tracking


def test_shared_fixture():
    fixture = json.loads((Path(__file__).parent / "fixtures" / "gt_score.json").read_text(encoding="utf-8"))
    assert score_tracking(fixture["positions"], fixture["skeleton"]) == fixture["expected"]
    a = fixture["agreement"]
    assert score_human_agreement(a["a"], a["b"], a["pa"], a["pb"]) == fixture["expected_agreement"]


if __name__ == "__main__":
    test_shared_fixture()
    print("Python gtScore fixture: OK")
