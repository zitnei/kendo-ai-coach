"""タップした選手の追跡（main.track_taps）: 1人だけタップしても相手へ乗り移らない・審判を拾わない。"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))



import tap_track as main  # noqa: E402

J = ("nose", "left_shoulder", "right_shoulder", "left_hip", "right_hip")


def person(cx, cy=0.6, h=0.3, vis=0.9, bare=False, torso=40.0):
    joints = {k: {"x": cx, "y": cy, "visibility": vis} for k in J}
    return {"joints": joints, "cx": cx, "cy": cy, "h": h, "appearance": None, "bare": bare, "torso_v": torso}


def who(frames, i, k):
    p = frames[i]["poses"][k]
    return None if p is None else round(p["nose"]["x"], 2)


def test_one_tap_does_not_jump_to_opponent():
    # ①(0.40)と相手(0.55)。①がしばらく見えなくなり、相手が①のいた所へ近づく
    per = [[person(0.40), person(0.55)] for _ in range(5)]
    per += [[person(x)] for x in (0.53, 0.51, 0.49, 0.47, 0.47)]   # ①が隠れ、相手だけが①のいた方へ近づく
    per += [[person(0.40), person(0.50)] for _ in range(3)]
    out, info = main.track_taps(per, [{"x": 0.40, "y": 0.6}])
    assert info["opponent_auto"]
    for i in range(5, 10):
        assert who(out, i, 0) is None                           # 相手を①として出さない
        assert who(out, i, 1) == [0.53, 0.51, 0.49, 0.47, 0.47][i - 5]
    assert who(out, 12, 0) == 0.40


def test_referee_and_weak_detections_are_skipped():
    per = [[person(0.40), person(0.60)] for _ in range(3)]
    per += [[person(0.43, bare=True, torso=180.0), person(0.60)]]   # ①の近くに素顔・白シャツの審判だけ
    per += [[person(0.42, vis=0.05), person(0.60)]]                 # 頭だけの細い検出
    out, info = main.track_taps(per, [{"x": 0.40, "y": 0.6}])
    assert who(out, 3, 0) is None and who(out, 4, 0) is None
    assert info["referee_rejects"] >= 1 and info["weak_rejects"] >= 1
