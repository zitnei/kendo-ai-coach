"""審判・観客の印（kind=people）の形の確かめ。"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from fastapi import HTTPException  # noqa: E402
import ground_truth  # noqa: E402

MANIFEST = {"sha256": "a" * 64, "bytes": 10, "duration": 30, "width": 640, "height": 360,
            "avg_fps": None, "fps_source": "unknown", "time_base": "browser_currentTime_sec"}


def label(**kw):
    d = {"kind": "people", "version": 1, "schema_version": 1, "manifest": MANIFEST, "targets": [0.5, 1.5],
         "items": {"0.500": {"t": 0.5, "boxes": [{"role": "referee", "box": {"x": 0.1, "y": 0.1, "w": 0.2, "h": 0.6}}]},
                   "1.500": {"t": 1.5, "boxes": []}}}
    d.update(kw)
    return d


class PeopleLabelTest(unittest.TestCase):
    def test_ok(self):
        self.assertEqual(ground_truth._validate(label())["sha256"], "a" * 64)
        other = label(items={"0.500": {"t": 0.5, "boxes": [{"role": "other", "box": {"x": 0.1, "y": 0.1, "w": 0.2, "h": 0.6}}]}})
        self.assertEqual(ground_truth._validate(other)["sha256"], "a" * 64)
        flag = label(items={"0.500": {"t": 0.5, "boxes": [], "flags": [{"x": 0.3, "y": 0.4}]}})
        self.assertEqual(ground_truth._validate(flag)["sha256"], "a" * 64)

    def test_bad_flag(self):
        for flags in ([{"x": 1.5, "y": 0.4}], [{"x": "a", "y": 0.1}], {"x": 0.1}):
            with self.assertRaises(HTTPException):
                ground_truth._validate(label(items={"0.500": {"t": 0.5, "boxes": [], "flags": flags}}))

    def test_bad(self):
        bad = [
            label(items={"0.500": {"t": 0.5, "boxes": [{"role": "player", "box": {"x": 0.1, "y": 0.1, "w": 0.2, "h": 0.6}}]}}),
            label(items={"0.500": {"t": 0.5, "boxes": [{"role": "referee", "box": {"x": 0.9, "y": 0.1, "w": 0.2, "h": 0.6}}]}}),
            label(items={"0.400": {"t": 0.5, "boxes": []}}),
            label(targets=["x"]),
            label(items=[]),
        ]
        for d in bad:
            with self.assertRaises(HTTPException):
                ground_truth._validate(d)


class MenLabelTest(unittest.TestCase):
    def men(self, items):
        return {"kind": "men", "version": 1, "schema_version": 1, "manifest": MANIFEST, "targets": [0.5], "items": items}

    def test_ok(self):
        d = self.men({"0.500": {"t": 0.5, "heads": [{"x": 0.2, "y": 0.3, "men": True}, {"x": 0.6, "y": 0.3, "men": False}]}})
        self.assertEqual(ground_truth._validate(d)["sha256"], "a" * 64)

    def test_bad(self):
        for heads in ([{"x": 0.2, "y": 0.3, "men": "yes"}], [{"x": 1.2, "y": 0.3, "men": True}], "x"):
            with self.assertRaises(HTTPException):
                ground_truth._validate(self.men({"0.500": {"t": 0.5, "heads": heads}}))


if __name__ == "__main__":
    unittest.main()
