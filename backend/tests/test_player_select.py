"""対戦選手の認識（player_select.py）のテスト。

- 回帰テスト: 手前の左の選手を選ばず、奥で稽古している防具の人を②にしていた動画（2026-12）
  （tests/fixtures/regress_bg_kendoka。実際のコマ4枚の検出結果から 10fps の列を作る）
- 合成データ: 手前の審判・カメラ前の観客・左右の入れ替わり・一時的な消失・最初のコマの誤り・
  骨格の失敗・手動の指定・ふつうの試合（今まで正しく取れていた動画を壊していないか）
"""
import json
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import player_select as S  # noqa: E402
import selection_metrics as M  # noqa: E402
from tracking import run_tracking, select_player_pair, emit_frames  # noqa: E402

FIX = Path(__file__).resolve().parent / "fixtures" / "regress_bg_kendoka"
NAMES = ["nose", "left_eye", "right_eye", "left_ear", "right_ear", "left_shoulder", "right_shoulder",
         "left_elbow", "right_elbow", "left_wrist", "right_wrist", "left_hip", "right_hip",
         "left_knee", "right_knee", "left_ankle", "right_ankle"]

DARK = dict(torso_v=30.0, skin=0.05)        # 防具の選手
WHITE = dict(torso_v=190.0, skin=0.45)      # 白シャツの審判・観客
RED = np.array([1.0, 0.2, 0.1] + [0.05] * 93, np.float32)    # 服の色（①②の見分け）
BLUE = np.array([0.1, 0.2, 1.0] + [0.05] * 93, np.float32)
GRAY = np.array([0.4, 0.4, 0.4] + [0.3] * 93, np.float32)


def joints_for(bbox, face=1.0, kconf=0.9):
    """枠から、相手の方向（face=+1 右 / -1 左）に竹刀を構えた骨格を作る"""
    x1, y1, x2, y2 = bbox
    cx, h = (x1 + x2) / 2, y2 - y1
    pts = {
        "nose": (cx, y1 + 0.07 * h), "left_eye": (cx, y1 + 0.06 * h), "right_eye": (cx, y1 + 0.06 * h),
        "left_ear": (cx - 0.02 * h, y1 + 0.07 * h), "right_ear": (cx + 0.02 * h, y1 + 0.07 * h),
        "left_shoulder": (cx - 0.1 * h, y1 + 0.2 * h), "right_shoulder": (cx + 0.1 * h, y1 + 0.2 * h),
        "left_elbow": (cx + face * 0.05 * h, y1 + 0.35 * h), "right_elbow": (cx + face * 0.08 * h, y1 + 0.35 * h),
        "left_wrist": (cx + face * 0.17 * h, y1 + 0.42 * h), "right_wrist": (cx + face * 0.2 * h, y1 + 0.42 * h),
        "left_hip": (cx - 0.07 * h, y1 + 0.52 * h), "right_hip": (cx + 0.07 * h, y1 + 0.52 * h),
        "left_knee": (cx - 0.07 * h, y1 + 0.75 * h), "right_knee": (cx + 0.07 * h, y1 + 0.75 * h),
        "left_ankle": (cx - 0.07 * h, y2), "right_ankle": (cx + 0.07 * h, y2),
    }
    return {k: {"x": x, "y": y, "z": 0.0, "visibility": kconf} for k, (x, y) in pts.items()}


def person(cx, foot, h, look=DARK, color=GRAY, face=1.0, kconf=0.9, w_ratio=0.3, gt="bg", det_score=0.9):
    bbox = (cx - w_ratio * h / 2, foot - h, cx + w_ratio * h / 2, foot)
    d = {"bbox": bbox, "cx": cx, "cy": foot - h / 2, "h": h, "joints": joints_for(bbox, face, kconf),
         "kconf": kconf, "det_score": det_score, "color": color, "gt": gt, "court_xy": None}
    d.update(look)
    return d


def gt_of(per_frame):
    out = []
    for fr in per_frame:
        g = {"p1": None, "p2": None, "bg": []}
        for d in fr:
            if d["gt"] in ("p1", "p2"):
                g[d["gt"]] = d["bbox"]
            else:
                g["bg"].append(d["bbox"])
        out.append(g)
    return out


def run_select(per_frame):
    frames, repose, info, rows = S.run(per_frame)
    assert frames is not None, info
    return frames, repose, info, rows


def first_role_gt(per_frame, frames):
    """出力の①が最初に乗っている人（"p1" / "p2"）"""
    for fr, src in zip(frames, per_frame):
        b = fr["player_bbox"][0]
        if b is not None and fr["player_state"][0] == "seen":
            return next(d["gt"] for d in src if tuple(d["bbox"]) == tuple(b) or M.iou(d["bbox"], b) > 0.9)


# ---------------------------------------------------------------------------
# 回帰テスト（実際の動画のコマ）
# ---------------------------------------------------------------------------

def load_regress(fps=10):
    """4枚のコマ（0.0 / 1.4 / 2.8 / 4.1 秒）の検出結果を、10fps の列に直線でつなぐ。
    奥の人は検出の信頼度が低く（0.17〜0.25）、コマによって出たり出なかったりする（最初のコマは未検出）。"""
    data = json.load(open(FIX / "detections.json", encoding="utf-8"))
    keys = data["frames"]
    n = int(round(keys[-1]["time"] * fps)) + 1

    def by_gt(k, g):
        return next((d for d in k["dets"] if d["gt"] == g), None)

    def lerp(a, b, t):
        out = dict(a if t < 0.5 else b)
        for f in ("cx", "cy", "h", "kconf", "det_score"):
            out[f] = a[f] + (b[f] - a[f]) * t
        out["bbox"] = tuple(a["bbox"][i] + (b["bbox"][i] - a["bbox"][i]) * t for i in range(4))
        out["joints"] = {j: {"x": a["joints"][j]["x"] + (b["joints"][j]["x"] - a["joints"][j]["x"]) * t,
                             "y": a["joints"][j]["y"] + (b["joints"][j]["y"] - a["joints"][j]["y"]) * t,
                             "z": 0.0, "visibility": min(a["joints"][j]["visibility"], b["joints"][j]["visibility"])}
                         for j in a["joints"]}
        out["court_xy"] = None
        return out

    per_frame = []
    for f in range(n):
        t = f / fps
        k = max(i for i in range(len(keys)) if keys[i]["time"] <= t + 1e-9)
        k2 = min(k + 1, len(keys) - 1)
        span = keys[k2]["time"] - keys[k]["time"]
        u = 0.0 if span <= 0 else (t - keys[k]["time"]) / span
        fr = []
        for g in ("p2", "p1", "bg"):
            a, b = by_gt(keys[k], g), by_gt(keys[k2], g)
            if g == "bg":
                # 奥の人: 最初のコマでは検出されていない。以降も3コマに1コマは見落とす（信頼度が低い）
                if a is None and b is None:
                    continue
                a, b = a or b, b or a
                if f < 10 or f % 3 == 0:
                    continue
            fr.append(lerp(a, b, u))
        per_frame.append(fr)
    return per_frame


class RegressBackgroundKendoka(unittest.TestCase):
    """2026-12: 手前の左の選手（面あり・大きく写る）を選ばず、奥の小さい防具の人を②にしていた"""

    def setUp(self):
        self.pf = load_regress()
        self.gt = gt_of(self.pf)

    def test_new_selection(self):
        frames, repose, info, rows = run_select(self.pf)
        m = M.evaluate(frames, self.gt)
        print("\n[回帰: 奥の防具の人] 新しい選び方", m, "pair_score", info["pair_score"], "runner_up", info["runner_up"])
        self.assertGreaterEqual(m["recognition_rate"], 0.98)
        self.assertEqual(m["background_error_rate"], 0.0)
        self.assertEqual(m["id_switches"], 0)
        self.assertGreaterEqual(m["pose_rate"], 0.98)
        # ①＝左の選手、②＝右の選手
        self.assertEqual(first_role_gt(self.pf, frames), "p1")
        # ログ: 全員に 枠・検出の信頼度・骨格の信頼度・選手らしさ・除外の理由 がある
        for row in rows:
            for p in row["people"]:
                for k in ("bbox", "det_score", "pose_conf", "player_score", "excluded", "role"):
                    self.assertIn(k, p)
                gtl = self.pf[row["frame"]][p["idx"]]["gt"]
                if gtl == "bg":
                    self.assertIsNone(p["role"])
                    self.assertIn(p["excluded"], ("size_mismatch", "depth_mismatch", "same_time_as_player"))
                else:
                    self.assertIsNotNone(p["role"])

    def test_old_seed_rule_rejected_true_pair(self):
        """原因の記録: 今までの「対戦している2人」の条件（画面の幅で 0.42 まで）では、正しい2人が外れていた"""
        from tracking import _valid_pair
        fr = self.pf[14]
        p1 = next(d for d in fr if d["gt"] == "p1")
        p2 = next(d for d in fr if d["gt"] == "p2")
        self.assertFalse(_valid_pair(p1, p2))
        s, why = S.pair_cues(p1, p2, S.person_cues(p1), S.person_cues(p2), max(p1["h"], p2["h"]))
        self.assertGreater(s, 0.6)
        self.assertEqual(why, [])

    def test_skin_misleads_men_check(self):
        """原因の記録: この照明では面をつけた選手の顔の肌色率が0.4〜0.6になり、今までの「面」判定から外れる"""
        from tracking import _is_men
        fr = self.pf[14]
        p1 = next(d for d in fr if d["gt"] == "p1")
        self.assertFalse(_is_men(p1))
        self.assertGreater(S.armor_score(p1), 0.6)

    def test_legacy_pipeline_for_reference(self):
        """今までの追跡（参考）。新しい選び方より悪いことを記録する（失敗にはしない）"""
        assignments, summaries, _ = run_tracking(self.pf)
        a, b, _ = select_player_pair(summaries, assignments)
        if a is None:
            print("\n[回帰: 奥の防具の人] 今までの追跡: 2人を選べず")
            return
        frames, _ = emit_frames(assignments, a, b)
        for fr, src in zip(frames, self.pf):
            boxes = []
            for p in (fr.get("poses") or [None, None])[:2]:
                d = next((x for x in src if p is not None and x["joints"] is p), None)
                boxes.append(None if d is None else d["bbox"])
            fr["player_bbox"], fr["player_state"] = boxes, ["seen", "seen"]
        print("\n[回帰: 奥の防具の人] 今までの追跡", M.evaluate(frames, self.gt))

    def test_images_exist(self):
        for name in ("frame_00.jpg", "frame_14.jpg", "frame_28.jpg", "frame_41.jpg"):
            self.assertTrue((FIX / name).exists(), name)


# ---------------------------------------------------------------------------
# 合成データ
# ---------------------------------------------------------------------------

def match(n=40, x1=0.4, x2=0.6, foot=0.8, h=0.45, extra=None, mod=None):
    """選手2人（①左・赤、②右・青）が向かい合う動画。extra(f) で他の人を足す。mod(f, fr) で書き換える。"""
    pf = []
    for f in range(n):
        wob = 0.01 * np.sin(f / 3)
        fr = [person(x2 - wob, foot, h, color=BLUE, face=-1, gt="p2"),
              person(x1 + wob, foot, h, color=RED, face=1, gt="p1")]
        if extra:
            fr += extra(f)
        if mod:
            fr = mod(f, fr)
        pf.append(fr)
    return pf


class Synthetic(unittest.TestCase):

    def check(self, pf, label, min_rec=0.95, max_bg=0.0, max_sw=0, min_pose=0.9):
        frames, repose, info, rows = run_select(pf)
        m = M.evaluate(frames, gt_of(pf))
        print(f"\n[{label}]", m)
        self.assertGreaterEqual(m["recognition_rate"], min_rec)
        self.assertLessEqual(m["background_error_rate"], max_bg)
        self.assertLessEqual(m["id_switches"], max_sw)
        self.assertGreaterEqual(m["pose_rate"], min_pose)
        return frames, repose, info, rows

    def test_normal_match_with_side_referee(self):
        """ふつうの試合（今まで正しく取れていた形）: 審判が端に立つ"""
        pf = match(extra=lambda f: [person(0.9, 0.78, 0.43, look=WHITE)])
        frames, *_ = self.check(pf, "ふつうの試合＋端の審判")
        self.assertEqual(first_role_gt(pf, frames), "p1")

    def test_foreground_referee(self):
        """審判が手前（選手より大きく写る）に立つ。白い服・素顔"""
        pf = match(extra=lambda f: [person(0.75, 0.95, 0.6, look=WHITE)])
        self.check(pf, "手前の審判")

    def test_foreground_referee_in_dark_clothes(self):
        """手前の審判が暗い服でも、足元の高さ（奥行き）と大きさで選手の組にしない"""
        pf = match(extra=lambda f: [person(0.8, 0.99, 0.7, look=dict(torso_v=45.0, skin=0.4), face=-1)])
        self.check(pf, "手前の暗い服の審判")

    def test_camera_front_spectator(self):
        """カメラのすぐ前を観客が横切る（画面の下で切れて縦いっぱい）"""
        def extra(f):
            return [person(0.1 + 0.02 * f, 1.0, 0.92, look=WHITE)] if 10 <= f < 30 else []
        self.check(pf := match(extra=extra), "カメラ前の観客")
        self.assertTrue(pf)

    def test_background_pair_of_kendoka(self):
        """奥でも防具の2人が稽古している（小さく写る）。手前の2人を選ぶ"""
        pf = match(extra=lambda f: [person(0.45, 0.5, 0.2), person(0.55, 0.5, 0.2, face=-1)])
        self.check(pf, "奥の稽古の2人")

    def test_swap_sides_keeps_ids(self):
        """2人が回り込んで左右が入れ替わっても、①②は同じ人のまま"""
        n = 60

        def mod(f, fr):
            t = min(1.0, max(0.0, (f - 20) / 20))       # 20〜40コマで入れ替わる
            ang = np.pi * t
            c, r = 0.5, 0.1
            p2 = next(d for d in fr if d["gt"] == "p2")
            p1 = next(d for d in fr if d["gt"] == "p1")
            for d, x in ((p1, c - r * np.cos(ang)), (p2, c + r * np.cos(ang))):
                y = 0.8 + 0.08 * np.sin(ang) * (1 if d is p1 else -1)
                h = d["h"] * (1 + 0.15 * np.sin(ang) * (1 if d is p1 else -1))
                nd = person(x, y, h, color=d["color"], face=1 if x < c else -1, gt=d["gt"])
                d.clear(); d.update(nd)
            return fr
        frames, *_ = self.check(match(n=n, mod=mod), "左右の入れ替わり", min_rec=0.9)
        # 最後のコマで①（最初に左にいた赤の人）は右にいる
        last = frames[-1]
        self.assertGreater(last["player_bbox"][0][0], last["player_bbox"][1][0])

    def test_temporary_loss_no_substitute(self):
        """②が8コマ見えなくなる（審判に隠れる）。その間、近くの小さい背景の人を代わりにしない"""
        def mod(f, fr):
            if 15 <= f < 23:
                fr = [d for d in fr if d["gt"] != "p2"]
            return fr
        pf = match(extra=lambda f: [person(0.68, 0.6, 0.25)], mod=mod)
        frames, repose, *_ = self.check(pf, "一時的な消失", min_rec=0.95, min_pose=0.9)
        for f in range(15, 23):
            self.assertEqual(frames[f]["player_state"][1], "held")
            self.assertIsNotNone(frames[f]["player_bbox"][1])     # 予測した枠は残す（その中で検出し直す）
        held = [r for r in repose if r[3] == "held"]
        self.assertEqual(len(held), 8)
        self.assertEqual(frames[30]["player_state"][1], "seen")

    def test_initial_frames_corrected_by_whole_video(self):
        """最初の10コマは左の選手が検出されず、左の奥の人だけが見える。
        最初のコマだけで決めると奥の人を①にするが、動画全体で決めれば選ばない"""
        def mod(f, fr):
            if f < 10:
                fr = [d for d in fr if d["gt"] != "p1"]
            return fr
        pf = match(extra=lambda f: [person(0.25, 0.55, 0.22)], mod=mod)
        frames, *_ = self.check(pf, "最初のコマの誤り", min_rec=0.95)
        for f in range(10):
            self.assertNotEqual(frames[f]["player_state"][0], "seen")

    def test_pose_failure_keeps_id_and_requests_redetect(self):
        """①の骨格が取れないコマ（信頼度0.1）があっても選手IDは消さず、枠で取り直しを頼む"""
        def mod(f, fr):
            if 10 <= f < 15:
                for d in fr:
                    if d["gt"] == "p1":
                        d["kconf"] = 0.1
            return fr
        pf = match(mod=mod)
        frames, repose, info, rows = S.run(pf)
        for f in range(10, 15):
            self.assertEqual(frames[f]["player_state"][0], "pose_failed")
            self.assertIsNone(frames[f]["poses"][0])
        self.assertEqual(sorted(r[0] for r in repose if r[3] == "pose_failed"), list(range(10, 15)))
        # 枠で骨格を取り直せたら入れる
        rec = [(f, 0, dict(person(0.4, 0.8, 0.45, kconf=0.8), kconf=0.8)) for f in range(10, 15)]
        self.assertEqual(S.apply_repose(frames, rec), 5)
        m = M.evaluate(frames, gt_of(pf))
        print("\n[骨格の失敗→取り直し]", m)
        self.assertEqual(m["pose_rate"], 1.0)

    def test_selection_does_not_use_pose_confidence(self):
        """骨格の信頼度が低い選手でも選ぶ（骨格の信頼度だけで選ばない）。背景の人の骨格がはっきりしていても選ばない"""
        def mod(f, fr):
            for d in fr:
                if d["gt"] == "p1":
                    d["kconf"] = 0.25
            return fr
        pf = match(extra=lambda f: [person(0.2, 0.55, 0.22, kconf=0.99)], mod=mod)
        frames, *_ = self.check(pf, "骨格の信頼度の低い選手", min_pose=0.0)

    def test_manual_seed(self):
        """自動の選択に失敗したとき、画面で2人を指定すれば、その2人を追う"""
        pf = match(extra=lambda f: [person(0.85, 0.8, 0.42, color=GRAY)])
        fr = pf[5]
        i = next(j for j, d in enumerate(fr) if d["gt"] == "p1")
        k = next(j for j, d in enumerate(fr) if d["gt"] == "bg")     # わざと端の人を②に
        frames, _, info, _ = S.run(pf, forced_seed=(5, [i, k]))
        self.assertFalse(info["needs_confirm"])
        b = frames[20]["player_bbox"][1]
        self.assertGreater((b[0] + b[2]) / 2, 0.8)     # ②は指定した端の人（中心 0.85）

    def test_no_pair(self):
        pf = [[person(0.5, 0.8, 0.45)] for _ in range(10)]
        frames, repose, info, rows = S.run(pf)
        self.assertIsNone(frames)
        self.assertFalse(info["ok"])
        self.assertEqual(len(rows), 10)

    def test_retrack_without_reid_parts(self):
        """見た目の部品が無いサーバーでも、保存した検出から、画面で選んだ2人を追い直せる（/retrack の切り戻し）"""
        import tempfile
        import player_reid as R
        pf = match(extra=lambda f: [person(0.85, 0.8, 0.42)])
        with tempfile.TemporaryDirectory() as tmp:
            old = R.CACHE_DIR
            R.CACHE_DIR = tmp
            try:
                tok = R.save_cache(pf, 10, [i / 10 for i in range(len(pf))])
                per_frame, feats, fps, times = R.load_cache(tok)
            finally:
                R.CACHE_DIR = old
        cands = R.candidates(per_frame[5])
        self.assertEqual(len(cands), 3)                 # 見た目の特徴が無くても選べる人を出す
        i = next(j for j, d in enumerate(pf[5]) if d["gt"] == "p1")
        k = next(j for j, d in enumerate(pf[5]) if d["gt"] == "p2")
        frames, _, info, _ = S.run(per_frame, forced_seed=(5, [i, k]))
        m = M.evaluate(frames, gt_of(pf))
        self.assertGreaterEqual(m["recognition_rate"], 0.95)
        self.assertEqual(m["background_error_rate"], 0.0)

    def test_log_file(self):
        import tempfile
        pf = match(extra=lambda f: [person(0.9, 0.78, 0.43, look=WHITE)])
        frames, repose, info, rows = S.run(pf)
        with tempfile.TemporaryDirectory() as tmp:
            path = S.write_log(rows, {"pair": info["pair_tracks"]}, path=tmp)
            lines = open(path, encoding="utf-8").read().splitlines()
        self.assertEqual(len(lines), 1 + len(pf))
        row = json.loads(lines[1])
        ex = [p for p in row["people"] if p["role"] is None]
        self.assertEqual(len(ex), 1)
        self.assertEqual(ex[0]["excluded"], "no_armor")

    def test_metrics_from_gt_positions(self):
        """答え合わせの正解（gt_eval の positions）から4つの指標を出せる"""
        fixture = json.loads((FIX.parent / "gt_score.json").read_text(encoding="utf-8"))
        out = M.from_positions(fixture["positions"], fixture["skeleton"])
        for k in ("recognition_rate", "background_error_rate", "id_switches", "pose_rate"):
            self.assertIn(k, out)

    def test_metrics(self):
        g = [{"p1": (0, 0, 0.1, 0.4), "p2": (0.5, 0, 0.6, 0.4), "bg": [(0.8, 0, 0.85, 0.2)]}] * 3
        fr = lambda a, b: {"player_bbox": [a, b], "player_state": ["seen", "seen"], "poses": [{}, {}]}
        out = [fr(g[0]["p1"], g[0]["p2"]), fr(g[0]["p2"], g[0]["p1"]), fr(g[0]["p1"], g[0]["bg"][0])]
        m = M.evaluate(out, g)
        self.assertEqual(m["background_error_rate"], round(1 / 6, 4))
        self.assertEqual(m["id_switches"], 2)
        self.assertEqual(m["recognition_rate"], round(5 / 6, 4))


if __name__ == "__main__":
    unittest.main()
