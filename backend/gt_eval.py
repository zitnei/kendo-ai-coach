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
            # AIの案で、人がまだ確かめていない枠は採点に入れない（画面の gtScore.ts と同じ）
            if gt.get("ai") == "suggested":
                continue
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


def _inside_strict(point, box):
    # 審判の枠は選手のすぐ隣にあることが多いので、追跡の採点（_inside）のような余白は付けない
    return box["x"] <= point[0] <= box["x"] + box["w"] and box["y"] <= point[1] <= box["y"] + box["h"]


def score_people(people: dict, skeleton: dict, start_time: float = 0.0) -> dict:
    """骨格①②が「選手ではない人（審判・観客）」の枠に乗ったコマの割合。

    正解は /label/people の枠（role=other/referee/audience）。枠が1つ以上あるコマだけを見て、
    骨格の腰が枠の中にあれば「乗った」と数える。骨格が出ていないコマは分母に入れない。
    """
    blank = lambda: {"checked": 0, "on_other": 0}
    out = {"p1": blank(), "p2": blank(), "frames": 0, "hits": []}
    frames = skeleton.get("frames", [])
    half = .5 / float(skeleton.get("pose_fps") or 10)
    for ts, item in sorted(people.get("items", {}).items(), key=lambda x: float(x[0])):
        when = float(ts)
        boxes = [b["box"] for b in item.get("boxes") or [] if isinstance(b, dict) and b.get("box")]
        if when + 1e-9 < start_time or not boxes:
            continue
        out["frames"] += 1
        poses = (_nearest_frame(frames, when, half) or {}).get("poses") or []
        for who, pi in (("p1", 0), ("p2", 1)):
            me = _hip(poses[pi] if pi < len(poses) else None)
            if not me:
                continue
            out[who]["checked"] += 1
            if any(_inside_strict(me, box) for box in boxes):
                out[who]["on_other"] += 1
                if len(out["hits"]) < 50:
                    out["hits"].append({"t": when, "who": who})
    checked = out["p1"]["checked"] + out["p2"]["checked"]
    on_other = out["p1"]["on_other"] + out["p2"]["on_other"]
    out["checked"], out["on_other"] = checked, on_other
    out["rate"] = on_other / checked if checked else None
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


def _agreement_metric(pairs):
    n = len(pairs)
    if not n:
        return {"agreement": None, "kappa": None, "n": 0}
    agreement = sum(a == b for a, b in pairs) / n
    av, bv = {}, {}
    for a, b in pairs:
        av[a] = av.get(a, 0) + 1
        bv[b] = bv.get(b, 0) + 1
    pe = sum(av.get(k, 0) / n * bv.get(k, 0) / n for k in set(av) | set(bv))
    kappa = (1 if agreement == 1 else None) if pe == 1 else (agreement - pe) / (1 - pe)
    return {"agreement": agreement, "kappa": kappa, "n": n}


def score_human_agreement(a, b, pa=None, pb=None, tol=0.4):
    am, bm = list(a.get("marks", [])), list(b.get("marks", []))
    candidates = sorted(((abs(float(x["t"]) - float(y["t"])), i, j) for i, x in enumerate(am) for j, y in enumerate(bm)
                         if abs(float(x["t"]) - float(y["t"])) <= tol))
    used_a, used_b, matched = set(), set(), []
    for _, i, j in candidates:
        if i not in used_a and j not in used_b:
            used_a.add(i); used_b.add(j); matched.append((am[i], bm[j]))
    precision, recall = len(matched) / (len(bm) or 1), len(matched) / (len(am) or 1)
    fields = {}
    for field in ("tech", "cat", "chance", "zanshin", "attacker", "target", "contact", "ippon", "timing", "defense"):
        pairs = [(x[field], y[field]) for x, y in matched if x.get(field) not in (None, "unsure") and y.get(field) not in (None, "unsure")]
        fields[field] = _agreement_metric(pairs)
    positions = {}
    for field in ("maai", "center"):
        pairs = []
        if pa and pb:
            for ts, x in pa.get("items", {}).items():
                y = pb.get("items", {}).get(ts, {})
                if x.get(field) not in (None, "unsure") and y.get(field) not in (None, "unsure"):
                    pairs.append((x[field], y[field]))
        positions[field] = _agreement_metric(pairs)
    return {"time_f1": 2 * precision * recall / (precision + recall) if precision + recall else 0,
            "fields": fields, "positions": positions}


def score_app_positions(labels, skeleton, center_score=None):
    maai_n = maai_hit = p1 = decided = 0
    frames, fps = skeleton.get("frames", []), float(skeleton.get("pose_fps", 10) or 10)
    for ts, item in labels.get("items", {}).items():
        if item.get("maai") not in (None, "unsure") and frames:
            frame = frames[max(0, min(len(frames) - 1, round(float(ts) * fps)))]
            poses = frame.get("poses", [])
            if len(poses) >= 2 and poses[0] and poses[1]:
                def hx(p):
                    a, b = p.get("left_hip"), p.get("right_hip")
                    return ((a["x"] + b["x"]) / 2) if a and b else (a or b or {}).get("x")
                a, b = hx(poses[0]), hx(poses[1])
                if a is not None and b is not None:
                    d = abs(a - b); got = "toma" if d > .35 else "issoku" if d > .2 else "chikama" if d > .1 else "tsubazeri"
                    maai_n += 1; maai_hit += got == item["maai"]
        if item.get("center") not in (None, "unsure", "even"):
            decided += 1; p1 += item["center"] == "p1"
    ratio = p1 / decided if decided else None
    return {"maai": {"accuracy": maai_hit / maai_n if maai_n else None, "n": maai_n},
            "center": {"accuracy": max(0, 1 - abs(center_score / 100 - ratio)) if ratio is not None and center_score is not None else None,
                       "human_p1_ratio": ratio, "n": decided}}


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
        try:   # 対戦選手認識率・背景人物誤認識率・ID入れ替わり回数・骨格検出率（selection_metrics.py）
            import selection_metrics
            metrics["selection"] = selection_metrics.from_positions(positions, result, start or 0)
        except Exception as e:
            metrics["selection"] = {"error": str(e)}
    if labels.get("strikes"):
        strike_labels = labels["strikes"]
        if start:
            strike_labels = {**strike_labels,
                "marks": [m for m in strike_labels.get("marks", []) if float(m.get("t", 0)) >= start],
                "reviewed": [[max(float(a), start), float(b)] for a, b in strike_labels.get("reviewed", []) if float(b) >= start]}
        metrics["strikes"] = score_strikes(result, strike_labels, strike_config)
    if labels.get("people"):
        metrics["people"] = score_people(labels["people"], result, start or 0)
    return result, metrics, start
