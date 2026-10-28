"""Phase C: bounded parameter search and proposal generation (never adopts a config)."""
from __future__ import annotations

import hashlib
import json
import os
import uuid
from contextlib import contextmanager
from pathlib import Path

import accounts
import gt_eval

DEFAULT_CONFIG = {
    "tap_radius_scale": 0.8,
    "size_ratio_min": 0.5,
    "size_ratio_max": 2.2,
    "appearance_min_sim": 0.35,
    "appearance_weight": 0.10,
    "swap_margin": 0.35,
    "velocity": 0.12,
    "raise": 0.25,
    "minSepSec": 0.45,
    "rangeBody": 7.0,
    "oppStill": 0.05,
    "oppRetreat": 0.13,
}

# Deliberately small, auditable search. Each value is tested independently around production defaults.
SEARCH_VALUES = {
    "tap_radius_scale": [0.65, 1.0], "size_ratio_min": [0.4, 0.65], "size_ratio_max": [1.8, 2.6],
    "appearance_min_sim": [0.25, 0.45], "appearance_weight": [0.05, 0.16], "swap_margin": [0.25, 0.45],
    "velocity": [0.09, 0.15], "raise": [0.18, 0.32], "minSepSec": [0.35, 0.6],
    "rangeBody": [6.0, 8.0], "oppStill": [0.035, 0.07], "oppRetreat": [0.10, 0.17],
}


def _latest_data():
    with accounts.db() as c:
        videos = [dict(r) for r in c.execute("SELECT sha256,original_name,stored_name,venue,shoot_date FROM gt_videos")]
        labels = c.execute("""SELECT sha256,kind,data FROM gt_labels WHERE complete=1
            AND id IN (SELECT id FROM gt_labels g2 WHERE g2.sha256=gt_labels.sha256
              AND g2.kind=gt_labels.kind AND g2.created_by=gt_labels.created_by AND g2.complete=1
              ORDER BY created_date DESC LIMIT 1) ORDER BY created_date""").fetchall()
        runs = c.execute("SELECT sha256,mode,metrics_json FROM gt_runs ORDER BY created").fetchall()
    by_label, by_run = {}, {}
    for r in labels:
        if r["kind"] in ("positions", "strikes"):
            by_label.setdefault(r["sha256"], {})[r["kind"]] = json.loads(r["data"])
    for r in runs:
        by_run.setdefault(r["sha256"], {})[r["mode"]] = json.loads(r["metrics_json"])
    return videos, by_label, by_run


def readiness():
    videos, labels, runs = _latest_data()
    items, complete = [], []
    for video in videos:
        lab, run = labels.get(video["sha256"], {}), runs.get(video["sha256"], {})
        reviewed = lab.get("strikes", {}).get("reviewed", [])
        checks = {
            "video": True,
            "positions": bool(lab.get("positions")),
            "strikes_reviewed": bool(lab.get("strikes")),
            "auto_run": bool(run.get("auto")),
            "tap_run": bool(run.get("tap")),
        }
        item = {"sha256": video["sha256"], "name": video["original_name"], "venue": video["venue"],
                "shoot_date": video["shoot_date"], "checks": checks, "complete": all(checks.values())}
        items.append(item)
        if item["complete"]:
            complete.append(video)
    split = split_complete(complete) if len(complete) >= 6 else {"train": [], "holdout": [], "warning": None}
    return {"required": 6, "complete": len(complete), "remaining": max(0, 6 - len(complete)),
            "enabled": len(complete) >= 6, "videos": items,
            "train_count": len(split["train"]), "holdout_count": len(split["holdout"]), "warning": split["warning"]}


def split_complete(videos):
    groups = {}
    for v in videos:
        groups.setdefault(f'{v["venue"]}\0{v["shoot_date"]}', []).append(v)
    warning = None
    if len(groups) < 2:
        ordered = sorted(videos, key=lambda v: hashlib.sha256(v["sha256"].encode()).hexdigest())
        holdout = ordered[:2]
        warning = "会場・撮影日のgroupが1つだけのため、同じ会場を含む2動画をholdoutにしています。"
    else:
        ordered_groups = sorted(groups.items(), key=lambda x: hashlib.sha256(x[0].encode()).hexdigest())
        eligible = [(k, vs) for k, vs in ordered_groups if len(vs) >= 2 and len(vs) < len(videos)]
        if eligible:
            _, holdout = min(eligible, key=lambda x: (len(x[1]), hashlib.sha256(x[0].encode()).hexdigest()))
        else:
            holdout = [v for _, vs in ordered_groups[:2] for v in vs]
    holdout_sha = {v["sha256"] for v in holdout}
    return {"train": [v for v in videos if v["sha256"] not in holdout_sha], "holdout": holdout, "warning": warning}


@contextmanager
def applied_tracking(config):
    import main
    import tracking
    old = (main.TAP_RADIUS_SCALE, main.TAP_SIZE_RATIO, main.APPEARANCE_MIN_SIM,
           main.APPEARANCE_WEIGHT, tracking.SIZE_RATIO_RANGE, tracking.LABEL_SWAP_MARGIN)
    main.TAP_RADIUS_SCALE = config["tap_radius_scale"]
    main.TAP_SIZE_RATIO = (config["size_ratio_min"], config["size_ratio_max"])
    main.APPEARANCE_MIN_SIM = config["appearance_min_sim"]
    main.APPEARANCE_WEIGHT = config["appearance_weight"]
    tracking.SIZE_RATIO_RANGE = (config["size_ratio_min"], config["size_ratio_max"])
    tracking.LABEL_SWAP_MARGIN = config["swap_margin"]
    try:
        yield
    finally:
        (main.TAP_RADIUS_SCALE, main.TAP_SIZE_RATIO, main.APPEARANCE_MIN_SIM,
         main.APPEARANCE_WEIGHT, tracking.SIZE_RATIO_RANGE, tracking.LABEL_SWAP_MARGIN) = old


def _strike_config(config):
    return {k: config[k] for k in ("velocity", "raise", "minSepSec", "rangeBody", "oppStill", "oppRetreat")}


def aggregate(records):
    out = {}
    for mode in ("auto", "tap"):
        ms = [r[mode] for r in records if r.get(mode)]
        track = [m["tracking"] for m in ms if m.get("tracking")]
        den = sum(x[p]["denominator"] for x in track for p in ("p1", "p2"))
        def total(key): return sum(x[p][key] for x in track for p in ("p1", "p2"))
        strikes = [m["strikes"] for m in ms if m.get("strikes")]
        truth, detected, hits = sum(x["truth"] for x in strikes), sum(x["detected"] for x in strikes), sum(x["hits"] for x in strikes)
        precision = hits / detected if detected else (1.0 if strikes and not truth else 0.0)
        recall = hits / truth if truth else (1.0 if strikes else 0.0)
        out[mode] = {"tracking": total("correct") / den if den else 0.0,
                     "wrong_person": total("wrong_person") / den if den else 0.0,
                     "missing": total("missing") / den if den else 0.0,
                     "swaps": total("swaps") / den if den else 0.0,
                     "strike_precision": precision, "strike_recall": recall,
                     "strike_f1": 2 * precision * recall / (precision + recall) if precision + recall else 0.0,
                     "samples": den}
    return out


def objective(summary):
    modes = [summary[m] for m in ("auto", "tap")]
    # Tracking first; strike precision and then F1 break close ties.
    return (sum(x["tracking"] for x in modes) / 2,
            sum(x["strike_precision"] for x in modes) / 2,
            sum(x["strike_f1"] for x in modes) / 2)


def _evaluate(videos, labels, config, tick):
    records = []
    root = Path(os.environ.get("KENDO_EVAL_DIR", "/root/kendo-eval"))
    with applied_tracking(config):
        for video in videos:
            record = {}
            path = str(root / video["sha256"] / video["stored_name"])
            for mode in ("auto", "tap"):
                _, metrics, _ = gt_eval.run_evaluation(path, labels[video["sha256"]], mode,
                                                       strike_config=_strike_config(config))
                record[mode] = metrics
                tick()
            records.append(record)
    return aggregate(records)


def _safe(before, after):
    improved = False
    for mode in ("auto", "tap"):
        for key in ("tracking", "strike_precision", "strike_recall", "strike_f1"):
            delta = after[mode][key] - before[mode][key]
            if delta < -0.01 - 1e-9:
                return False
            improved = improved or delta > 1e-9
        for key in ("wrong_person", "missing", "swaps"):
            delta = after[mode][key] - before[mode][key]
            if delta > 0.01 + 1e-9:
                return False
            improved = improved or delta < -1e-9
    return improved


def run(job_id, progress):
    videos, labels, existing = _latest_data()
    complete_sha = {x["sha256"] for x in readiness()["videos"] if x["complete"]}
    complete = [v for v in videos if v["sha256"] in complete_sha]
    if len(complete) < 6:
        raise RuntimeError("complete動画が6本未満です")
    split = split_complete(complete)
    candidates = [DEFAULT_CONFIG]
    for key, values in SEARCH_VALUES.items():
        for value in values:
            candidates.append({**DEFAULT_CONFIG, key: value})
    total_steps = len(candidates) * len(split["train"]) * 2 + len(complete) * 2
    done = 0
    def tick():
        nonlocal done
        done += 1
        progress(min(98, int(done / max(1, total_steps) * 100)))
    best_config, best_train = DEFAULT_CONFIG, None
    for config in candidates:
        measured = _evaluate(split["train"], labels, config, tick)
        if best_train is None or objective(measured) > objective(best_train):
            best_config, best_train = config, measured
    after = {"train": best_train, "holdout": _evaluate(split["holdout"], labels, best_config, tick)}
    before = {}
    for name in ("train", "holdout"):
        before[name] = aggregate([existing[v["sha256"]] for v in split[name]])
    adoptable = _safe(before["holdout"], after["holdout"])
    proposal = {"before": before, "after": after, "config": best_config, "adoptable": adoptable,
                "verdict": "採用できます" if adoptable else "今のままが良い", "warning": split["warning"],
                "train_sha256": [v["sha256"] for v in split["train"]],
                "holdout_sha256": [v["sha256"] for v in split["holdout"]], "search_count": len(candidates)}
    with accounts.db() as c:
        c.execute("INSERT INTO gt_proposals(id,status,config_json,result_json,created,job_id) VALUES(?,?,?,?,?,?)",
                  (uuid.uuid4().hex, "ready", json.dumps(best_config), json.dumps(proposal, ensure_ascii=False), accounts.now_iso(), job_id))
    return proposal
