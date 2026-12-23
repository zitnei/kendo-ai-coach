"""選手の見た目を覚えて追う仕組み（player_reid.py）の試験。合成データだけで確かめる。
py tests\\test_player_reid.py（backend フォルダで）"""
import os
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import player_reid as R  # noqa: E402


def det(cx, cy, h, feat=None):
    j = {k: {"x": cx, "y": cy, "visibility": 1.0} for k in ("nose", "left_hip", "right_hip", "left_wrist", "right_wrist")}
    return {"joints": j, "cx": cx, "cy": cy, "h": h, "bbox": (cx - 0.05, cy - h / 2, cx + 0.05, cy + h / 2), "feat": feat}


class LogRegTest(unittest.TestCase):
    def test_matches_sklearn_direction(self):
        rng = np.random.default_rng(0)
        X = np.vstack([rng.normal(1, 1, (60, 8)), rng.normal(-1, 1, (200, 8))])
        y = np.array([1] * 60 + [0] * 200)
        w, b = R.fit_logreg(X, y)
        p = 1 / (1 + np.exp(-(X @ w + b)))
        self.assertGreater(((p > 0.5) == (y == 1)).mean(), 0.85)
        try:
            from sklearn.linear_model import LogisticRegression
        except ImportError:
            return
        ref = LogisticRegression(C=1.0, class_weight="balanced", max_iter=5000).fit(X, y)
        self.assertGreater(np.corrcoef(w, ref.coef_[0])[0, 1], 0.99)
        self.assertAlmostEqual(b, float(ref.intercept_[0]), delta=0.05)


class ViterbiTest(unittest.TestCase):
    def setUp(self):
        # 選手は x=0.3 から右へ少しずつ動く。もう1人（観客）は x=0.8 に止まっている
        self.pf = [[det(0.3 + 0.005 * f, 0.5, 0.4), det(0.8, 0.5, 0.4)] for f in range(30)]

    def test_follows_player(self):
        prob = [np.array([0.9, 0.2]) for _ in self.pf]
        picks = R.viterbi(self.pf, prob, 0, 0, {})
        self.assertEqual({j for j, _ in picks.values()}, {0})
        self.assertEqual(len(picks), 30)

    def test_hides_when_nobody_like_player(self):
        prob = [np.array([0.9, 0.2]) if f < 10 else np.array([0.1, 0.2]) for f in range(30)]
        picks = R.viterbi(self.pf, prob, 0, 0, {})
        self.assertTrue(all(f < 12 for f in picks))      # 選手らしくない所は「出さない」

    def test_banned_and_seed(self):
        prob = [np.array([0.9, 0.85]) for _ in self.pf]
        banned = {f: (0,) for f in range(30)}
        picks = R.viterbi(self.pf, prob, 0, 1, banned)
        self.assertTrue(all(j == 1 for j, _ in picks.values()))


class TrackTest(unittest.TestCase):
    def test_two_players_and_order(self):
        rng = np.random.default_rng(1)
        a, b, c = (rng.normal(size=1024).astype(np.float32) for _ in range(3))
        pf, feats = [], []
        for f in range(60):
            fr = [det(0.7 - 0.002 * f, 0.5, 0.4, b + rng.normal(scale=0.1, size=1024)),   # ②（右）
                  det(0.3 + 0.002 * f, 0.5, 0.4, a + rng.normal(scale=0.1, size=1024)),   # ①（左）
                  det(0.95, 0.4, 0.3, c + rng.normal(scale=0.1, size=1024))]              # 観客
            pf.append(fr); feats.append([d["feat"].astype(np.float16) for d in fr])
        frames, info = R.track(pf, feats, 10, [0, 1])
        self.assertEqual(info["seed"], [1, 0])                # 左の人が①
        left = sum(1 for f, fr in enumerate(frames) if fr["poses"][0] is pf[f][1]["joints"])
        right = sum(1 for f, fr in enumerate(frames) if fr["poses"][1] is pf[f][0]["joints"])
        self.assertGreater(left, 55); self.assertGreater(right, 55)
        self.assertFalse(any(fr["poses"][k] is pf[f][2]["joints"] for f, fr in enumerate(frames) for k in (0, 1)))


class SeedTest(unittest.TestCase):
    def test_propose_seed(self):
        pf = []
        for f in range(10):
            a, b, c = det(0.35, 0.6, 0.4, np.zeros(1024)), det(0.6, 0.6, 0.4, np.zeros(1024)), det(0.9, 0.5, 0.35, np.zeros(1024))
            a["menp"], b["menp"], c["menp"] = 0.95, 0.9, 0.1
            pf.append([c, b, a])
        f, pair = R.propose_seed(pf)
        self.assertEqual(pair, [2, 1])                         # 左（0.35）が①

    def test_no_seed(self):
        pf = [[det(0.5, 0.5, 0.4, np.zeros(1024))] for _ in range(5)]
        self.assertIsNone(R.propose_seed(pf))


class CacheTest(unittest.TestCase):
    def test_roundtrip_and_bad_token(self):
        with tempfile.TemporaryDirectory() as tmp:
            old = R.CACHE_DIR; R.CACHE_DIR = tmp
            try:
                pf = [[det(0.3, 0.5, 0.4, np.ones(1024, np.float16)), det(0.6, 0.5, 0.03)] for _ in range(3)]
                tok = R.save_cache(pf, 10, [0.0, 0.1, 0.2])
                got = R.load_cache(tok)
                self.assertIsNotNone(got)
                per_frame, feats, fps, times = got
                self.assertEqual(len(per_frame), 3); self.assertEqual(fps, 10)
                self.assertIsNone(feats[0][1]); self.assertIsNotNone(feats[0][0])
                self.assertEqual(R.candidates_cached(per_frame, feats, 2), [{"idx": 0, "bbox": [0.25, 0.3, 0.35, 0.7]}])
                self.assertEqual(R.frame_at(times, 0.17), 2); self.assertEqual(R.frame_at(times, -5), 0)
                self.assertEqual(R.frame_at([], 3.0), 0)
                self.assertIsNone(R.load_cache("../etc/passwd"))
                self.assertIsNone(R.load_cache("0" * 32))
            finally:
                R.CACHE_DIR = old


class AssetsTest(unittest.TestCase):
    @unittest.skipUnless(R.available(), "部品が無い")
    def test_features_shape(self):
        frame = np.random.default_rng(0).integers(0, 255, (360, 640, 3), dtype=np.uint8)
        ds = [det(0.3, 0.5, 0.4), det(0.7, 0.5, 0.02)]
        f = R.body_features(frame, ds)
        self.assertEqual(f[0].shape, (1024,)); self.assertIsNone(f[1])
        self.assertAlmostEqual(float(np.linalg.norm(f[0][:512].astype(np.float32))), 1.0, places=2)
        m = R.head_men_prob(frame, ds)
        self.assertTrue(0.0 <= m[0] <= 1.0); self.assertIsNone(m[1])


if __name__ == "__main__":
    unittest.main()
