"""骨格が審判・観客の枠に乗った割合（gt_eval.score_people）の試験。"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import gt_eval  # noqa: E402


def pose(x, y):
    return {"left_hip": {"x": x - .01, "y": y}, "right_hip": {"x": x + .01, "y": y}}


REF = {"x": .40, "y": .20, "w": .10, "h": .50}   # 中央の審判の枠
LABELS = {"items": {
    "1.000": {"t": 1.0, "boxes": [{"role": "other", "box": REF}]},
    "2.000": {"t": 2.0, "boxes": [{"role": "referee", "box": REF}]},
    "3.000": {"t": 3.0, "boxes": []},                           # 誰もいないコマは数えない
    "4.000": {"t": 4.0, "boxes": [{"role": "other", "box": REF}]},
}}


class ScorePeopleTest(unittest.TestCase):
    def test_counts_hits_on_referee(self):
        skel = {"pose_fps": 10, "frames": [
            {"source_time_sec": 1.0, "poses": [pose(.2, .6), pose(.8, .6)]},     # 2人とも選手の位置
            {"source_time_sec": 2.0, "poses": [pose(.45, .5), pose(.8, .6)]},    # ①が審判に乗った
            {"source_time_sec": 3.0, "poses": [pose(.45, .5), pose(.8, .6)]},
            {"source_time_sec": 4.0, "poses": [None, pose(.8, .6)]},             # ①が出ていない
        ]}
        r = gt_eval.score_people(LABELS, skel)
        self.assertEqual(r["frames"], 3)
        self.assertEqual(r["p1"], {"checked": 2, "on_other": 1})
        self.assertEqual(r["p2"], {"checked": 3, "on_other": 0})
        self.assertEqual((r["on_other"], r["checked"]), (1, 5))
        self.assertAlmostEqual(r["rate"], .2)
        self.assertEqual(r["hits"], [{"t": 2.0, "who": "p1"}])

    def test_no_padding_next_to_referee(self):
        # 審判の枠のすぐ外（選手が隣に立つ）は乗ったと数えない
        skel = {"pose_fps": 10, "frames": [{"source_time_sec": 1.0, "poses": [pose(.52, .5), pose(.38, .5)]}]}
        r = gt_eval.score_people({"items": {"1.000": LABELS["items"]["1.000"]}}, skel)
        self.assertEqual(r["on_other"], 0)

    def test_start_time_and_far_frames(self):
        skel = {"pose_fps": 10, "frames": [{"source_time_sec": 2.0, "poses": [pose(.45, .5)]}]}
        r = gt_eval.score_people(LABELS, skel, start_time=1.5)
        self.assertEqual(r["frames"], 2)          # 1秒は指定より前なので外す
        self.assertEqual(r["checked"], 1)         # 4秒は近いコマが無い
        self.assertEqual(r["on_other"], 1)

    def test_empty(self):
        r = gt_eval.score_people({"items": {}}, {"frames": []})
        self.assertIsNone(r["rate"])


if __name__ == "__main__":
    unittest.main()
