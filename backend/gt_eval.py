"""Phase A evaluation: production pose pipeline + scoring shared with the browser."""
from __future__ import annotations

import json
import os
import subprocess
import tempfile
from pathlib import Path


SCHEMA_VERSION = 1


def _hip(pose):
    if not pose:
        return None
    a, b = pose.get("left_hip"), pose.get("right_hip")
    if a and b:
        return ((a["x"] + b["x"]) / 2, (a["y"] + b["y"]) / 2)
    p = a or b
    return (p["x"], p["y"]) if p else None


def _inside(point, box):
    pad = box["h"] * .15
    return box["x"] - pad <= point[0] <= box["x"] + box["w"] + pad and box["y"] - pad <= point[1] <= box["y"] + box["h"] + pad


def _nearest_frame(frames, when, half_interval):
    if not frames:
        return None
    frame = min(frames, key=lambda f: abs(float(f.get("source_time_sec", 0)) - when))
    return frame if abs(float(frame.get("source_time_sec", 0)) - when) <= half_interval + 1e-9 else None


def score_tracking(positions: dict, skeleton: dict, start_time: float = 0.0) -> dict:
    """Python port of gtScore.ts, with PTS-nearest matching required by Phase A."""
    blank = lambda: {"denominator": 0, "correct": 0, "wrong_person": 0, "missing": 0, "swaps": 0, "by_status": {}}
    out = {"p1": blank(), "p2": blank()}
    previous = {"p1": None, "p2": None}
    frames = skeleton.get("frames", [])
    fps = float(skeleton.get("pose_fps") or 10)
    half = .5 / fps
    for ts, item in sorted(positions.get("items", {}).items(), key=lambda x: float(x[0])):
        when = float(ts)
        if when + 1e-9 < start_time:
            continue
        frame = _nearest_frame(frames, when, half)
        for who, pi in (("p1", 0), ("p2", 1)):
            gt = item[who]
            if gt.get("status") not in ("visible", "offscreen", "not_yet_visible"):
                continue
            score = out[who]
            score["denominator"] += 1
            poses = (frame or {}).get("poses") or []
            statuses = (frame or {}).get("status") or []
            pose = poses[pi] if pi < len(poses) else None
            status = statuses[pi] if pi < len(statuses) else ("tracked" if pose else "undetected")
            bucket = score["by_status"].setdefault(status, {"total": 0, "correct": 0, "wrong_person": 0, "missing": 0})
            bucket["total"] += 1
            me = _hip(pose)
            other = _hip(poses[1 - pi] if len(poses) > 1 - pi else None)
            box = gt.get("box")
            if gt.get("status") != "visible" or not box or not me:
                cls = "missing"
            elif _inside(me, box):
                cls = "correct"
            elif other and _inside(other, box):
                cls = "wrong_person"
            else:
                cls = "wrong_person"
            score[cls] += 1
            bucket[cls] += 1
            if previous[who] != "wrong_person" and cls == "wrong_person":
                score["swaps"] += 1
            previous[who] = cls
    return out


def tap_targets(positions: dict):
    for ts, item in sorted(positions.get("items", {}).items(), key=lambda x: float(x[0])):
        people = [item.get("p1", {}), item.get("p2", {})]
        if all(p.get("status") == "visible" and p.get("box") for p in people):
            return float(ts), [{"x": p["box"]["x"] + p["box"]["w"] / 2, "y": p["box"]["y"] + p["box"]["h"] / 2} for p in people]
    return None, []


def score_strikes(frames: dict, labels: dict, strike_config=None, timeout=60):
    bundle = Path(__file__).with_name("gt_scorer.bundle.js")
    with tempfile.TemporaryDirectory(prefix="kendo-gt-") as tmp:
        frame_path, truth_path = Path(tmp) / "frames.json", Path(tmp) / "strikes.json"
        frame_path.write_text(json.dumps(frames, ensure_ascii=False), encoding="utf-8")
        truth_path.write_text(json.dumps(labels, ensure_ascii=False), encoding="utf-8")
        config_path = Path(tmp) / "config.json"
        config_path.write_text(json.dumps(strike_config or {}), encoding="utf-8")
        proc = subprocess.run(["node", str(bundle), str(frame_path), str(truth_path), str(config_path)], capture_output=True, text=True, timeout=timeout, check=True)
        return json.loads(proc.stdout)


def run_evaluation(video_path: str, labels: dict, mode: str, progress_cb=None, strike_config=None):
    import main  # lazy: avoids startup circular import
    positions = labels.get("positions")
    start, targets = tap_targets(positions) if mode == "tap" and positions else (0.0, [])
    cap = main.cv2.VideoCapture(video_path)
    duration = (cap.get(main.cv2.CAP_PROP_FRAME_COUNT) or 0) / (cap.get(main.cv2.CAP_PROP_FPS) or 30)
    cap.release()
    result = main._process_video(video_path, 10, max(duration + 1, 1), targets, main.resolve_tier(""), False, progress_cb)
    metrics = {}
    if positions:
        metrics["tracking"] = score_tracking(positions, result, start or 0)
    if labels.get("strikes"):
        strike_labels = labels["strikes"]
        if start:
            strike_labels = {**strike_labels,
                "marks": [m for m in strike_labels.get("marks", []) if float(m.get("t", 0)) >= start],
                "reviewed": [[max(float(a), start), float(b)] for a, b in strike_labels.get("reviewed", []) if float(b) >= start]}
        metrics["strikes"] = score_strikes(result, strike_labels, strike_config)
    return result, metrics, start
