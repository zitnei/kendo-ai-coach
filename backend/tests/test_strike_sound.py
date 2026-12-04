"""音と骨格の打突（strike_sound.py）: 木の読み方・コマへの印・音が無いときの戻り方。
py tests\test_strike_sound.py（backend フォルダで）"""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import strike_sound as ss  # noqa: E402


def _pose(x, wy):
    return {"left_shoulder": {"x": x, "y": 0.4}, "right_shoulder": {"x": x, "y": 0.4}, "left_hip": {"x": x, "y": 0.6},
            "right_hip": {"x": x, "y": 0.6}, "left_wrist": {"x": x, "y": wy}, "right_wrist": {"x": x, "y": wy}}


def _frames(n=60):
    return [{"poses": [_pose(0.3, 0.5), _pose(0.7, 0.5)], "source_time_sec": i / 10} for i in range(n)]


def test_tree_predict_follows_thresholds_and_missing():
    # 1本の木: 特徴0 <= 0.5 なら -2、そうでなければ +2。欠けた値は左へ
    t = {"base": 0.0, "trees": [{"f": [0, 0, 0], "t": [0.5, 0, 0], "m": [1, 0, 0], "l": [1, -1, -1], "r": [2, -1, -1], "v": [0, -2.0, 2.0]}]}
    p = ss._predict(t, [[0.1], [0.9], [np.nan]])
    assert p[0] < 0.2 and p[1] > 0.8 and p[2] < 0.2


def test_exported_model_loads_and_scores_in_range():
    m = ss.load_model()
    fr = _frames()
    ev = [(2.0, [10.0] * 13), (4.0, [1.0] * 13)]
    c = ss.candidates_from_events(ev, fr)
    assert len(c) == 2 and len(c[0][2]) == 22 and len(c[0][3][0]) == 49
    p = ss.score(c, m)
    assert p.shape == (2, 2) and np.all((p >= 0) & (p <= 1))


def test_annotate_marks_frames_and_clears_old_marks():
    fr = _frames()
    fr[5]["snd"] = [0.9, 0.9]                      # 前の印は消える
    info = ss.annotate("", fr, 10, events=[(2.0, [10.0] * 13)])
    assert info["enabled"] and fr[0]["snd_model"] and 0 < fr[0]["snd_thr"] < 1
    assert "snd" not in fr[5]
    assert 0 < fr[0]["snd_ev_thr"] < 1                      # 左右を問わない打突のしきい値も付く
    for f in fr:
        if "snd" in f:
            assert len(f["snd"]) == 2 and 0 <= f["snd_ev"] <= 1
            assert max(f["snd"]) >= fr[0]["snd_thr"] * 0.5 or f["snd_ev"] >= fr[0]["snd_ev_thr"] * 0.5


def test_no_audio_leaves_frames_untouched():
    fr = _frames()
    info = ss.annotate(os.path.join(os.path.dirname(__file__), "no_such_video.mp4"), fr, 10)
    assert info["enabled"] is False and "snd_model" not in fr[0]


def test_events_out_of_range_are_dropped():
    assert ss.candidates_from_events([(99.0, [0.0] * 13)], _frames()) == []


if __name__ == "__main__":
    for name, fn in sorted(globals().items()):
        if name.startswith("test_") and callable(fn):
            fn()
            print("ok", name)
