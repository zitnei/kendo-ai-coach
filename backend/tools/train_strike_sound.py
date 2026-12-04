"""音と骨格の打突検出（strike_sound.py）を学習し、正解の打突で採点する。

  py -3.12 tools/train_strike_sound.py <正解フォルダ> <動画フォルダ> [--export]

正解フォルダ: strike_labels.json（打突の印。動画ごとに印の多いものを使う）と gt_frames/<動画名>.json（アプリと同じ形の骨格）。
採点: 動画を1本丸ごと外して学習 → その動画で採点、を全部の動画で。選手ごと（どちらが打ったか）で 0.5秒以内なら当たり。
--export を付けると、全部の動画で学習した木を models/strike_sound.json に書く（しきい値は外した採点で F1 が最大の所）。
sklearn が要る（学習のときだけ）。
"""
import json
import os
import sys

import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import strike_sound as ss  # noqa: E402

sys.stdout.reconfigure(encoding="utf-8")
TECH = ("men", "kote", "do", "kotemen", "tsuki")
SEEDS = 1


def gbm(seed):
    return HistGradientBoostingClassifier(max_iter=200, learning_rate=0.05, max_depth=4, l2_regularization=1.0,
                                          class_weight="balanced", random_state=seed)


def match(truth, cand, tol):
    used, hit = set(), 0
    for g in truth:
        best, bd = -1, 1e9
        for i, c in enumerate(cand):
            d = abs(c - g)
            if d <= tol and d < bd and i not in used:
                bd, best = d, i
        if best >= 0:
            used.add(best); hit += 1
    return hit


def side_index(frames, ts, t, side):
    i = int(np.argmin(np.abs(ts - t)))
    for k in range(6):
        for j in (i - k, i + k):
            p0, p1 = ss._pose(frames, j, 0), ss._pose(frames, j, 1)
            if p0 and p1:
                h0, h1 = ss._mid(p0, "left_hip", "right_hip"), ss._mid(p1, "left_hip", "right_hip")
                if h0 and h1:
                    left = 0 if h0[0] < h1[0] else 1
                    return left if side == "L" else 1 - left
    return None


def export_trees(models):
    """何本かの木の集まり（種ちがい）を、足して平均する1つの形にする"""
    trees = []
    for m in models:
        for it in m._predictors:
            nd = it[0].nodes
            leaf = nd["is_leaf"].astype(bool)
            trees.append({"f": nd["feature_idx"].astype(int).tolist(),
                          "t": [float(x) for x in nd["num_threshold"]],
                          "m": nd["missing_go_to_left"].astype(int).tolist(),
                          "l": np.where(leaf, -1, nd["left"].astype(int)).tolist(),
                          "r": np.where(leaf, -1, nd["right"].astype(int)).tolist(),
                          "v": [float(x) / len(models) for x in nd["value"]]})
    base = float(np.mean([np.ravel(m._baseline_prediction)[0] for m in models]))
    return {"base": base, "trees": trees}


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    W, VD = args[0], args[1]
    labels = json.load(open(os.path.join(W, "strike_labels.json"), encoding="utf-8-sig"))
    latest = {}
    for l in labels:
        if l["video_name"] not in latest or len(l["marks"]) >= len(latest[l["video_name"]]["marks"]):
            latest[l["video_name"]] = l
    vids = sorted(latest)
    g, T, R, yE, yP, XE, XP, GTS, total = [], [], [], [], [], [], [], {}, 0
    for vn in vids:
        frames = json.load(open(os.path.join(W, "gt_frames", vn.rsplit(".", 1)[0] + ".json"), encoding="utf-8"))["frames"]
        ts = ss.frame_times(frames)
        marks = [m for m in latest[vn]["marks"] if m.get("tech") in TECH]
        total += len(marks)
        truth = sorted(m["t"] for m in marks)
        gts = {0: [], 1: []}
        for m in marks:
            r = side_index(frames, ts, m["t"], m["side"])
            if r is not None:
                gts[r].append(m["t"])
        GTS[vn] = gts
        x = ss.load_audio(os.path.join(VD, vn))
        for t, fi, ev, pl in ss.candidates(ss.Sound(x), frames, until=truth[-1] + 2):   # 正解を付け終わった所まで
            ye = int(any(abs(t - q) <= 0.4 for q in truth))
            for r in (0, 1):
                g.append(vn); T.append(t); R.append(r); XE.append(ev); XP.append(pl[r]); yE.append(ye)
                yP.append(int(any(abs(t - q) <= 0.4 for q in gts[r])))
    g, T, R, yE, yP = np.array(g), np.array(T), np.array(R), np.array(yE), np.array(yP)
    XE, XP = np.array(XE, float), np.array(XP, float)
    ev_rows = R == 0     # 場の学習は候補1つにつき1行
    print(f"候補 {ev_rows.sum()}  正解の打突 {total}（左右が決まった {sum(len(v[0]) + len(v[1]) for v in GTS.values())}）")

    def fit(tr):
        me = [gbm(s).fit(XE[tr & ev_rows], yE[tr & ev_rows]) for s in range(SEEDS)]
        mp = [gbm(s).fit(XP[tr], yP[tr]) for s in range(SEEDS)]
        return me, mp

    def prob(ms, X):
        return np.mean([m.predict_proba(X)[:, 1] for m in ms], 0)

    p = np.zeros(len(g))
    pE = np.zeros(len(g))
    held = {}
    for v in vids:
        me, mp = fit(g != v)
        te = g == v
        pE[te] = prob(me, XE[te])
        p[te] = pE[te] * prob(mp, XP[te])
        held[v] = (me, mp)

    def count(th, only=None):
        hit = out = 0
        for v in (only or vids):
            for r in (0, 1):
                idx = np.flatnonzero((g == v) & (R == r) & (p >= th))
                kept = []
                for k in idx[np.argsort(-p[idx])]:
                    if all(abs(T[k] - q) >= 0.45 for q in kept):
                        kept.append(T[k])
                hit += match(sorted(GTS[v][r]), sorted(kept), 0.5); out += len(kept)
        return hit, out

    pts = [(th,) + count(th) for th in np.arange(0.05, 0.95, 0.01)]
    f1 = lambda h, o: 2 * h / max(1, o + total)
    th, h, o = max(pts, key=lambda q: f1(q[1], q[2]))
    print(f"外した動画で採点（F1最大の所 しきい{th:.2f}）: 見つけた {h}/{total}（{100 * h / total:.0f}%）  出した {o}  そのうち正しい {100 * h / max(1, o):.0f}%")
    for v in vids:
        hv, ov = count(th, [v])
        print(f"   {v[:12]}  見つけた {hv:2d}/{len(GTS[v][0]) + len(GTS[v][1])}  出した {ov}")
    for target in (0.5, 0.6, 0.7, 0.8, 0.9):
        ok = [q for q in pts if q[1] / max(1, q[2]) >= target and q[2] >= 10]
        b = max(ok, key=lambda q: q[1]) if ok else None
        print(f"   正しさ{int(target * 100)}%以上: " + (f"見つけた {b[1]}（出した {b[2]}、しきい{b[0]:.2f}）" if b else "なし"))

    # 左右を問わない採点（「打突があったか」だけ。アプリは左右を人が押して決める）。0.4秒以内なら当たり
    TRUTH = {v: sorted(GTS[v][0] + GTS[v][1]) for v in vids}
    truth_all = {}
    for vn in vids:
        truth_all[vn] = sorted(m["t"] for m in latest[vn]["marks"] if m.get("tech") in TECH)

    def count_ev(th):
        hit = out = 0
        for v in vids:
            idx = np.flatnonzero((g == v) & (R == 0) & (pE >= th))
            kept = []
            for k in idx[np.argsort(-pE[idx])]:
                if all(abs(T[k] - q) >= 0.45 for q in kept):
                    kept.append(T[k])
            hit += match(truth_all[v], sorted(kept), 0.4); out += len(kept)
        return hit, out

    # 相打ち・連続（0.45秒以内に別の打突）は音1つにつき1本しか数えられないので、まとめた数も出す
    n_ev = sum(sum(1 for i, t in enumerate(ts_) if i == 0 or t - ts_[i - 1] >= 0.45) for ts_ in truth_all.values())
    ptsE = [(t,) + count_ev(t) for t in np.arange(0.05, 0.95, 0.01)]
    thE, hE, oE = max(ptsE, key=lambda q: f1(q[1], q[2]))
    print(f"左右を問わない採点（しきい{thE:.2f}）: 見つけた {hE}/{total}（{100 * hE / total:.0f}%。相打ちをまとめると {n_ev} 場面）  出した {oE}  そのうち正しい {100 * hE / max(1, oE):.0f}%")
    for target in (0.6, 0.7, 0.8, 0.9):
        ok = [q for q in ptsE if q[1] / max(1, q[2]) >= target and q[2] >= 10]
        b = max(ok, key=lambda q: q[1]) if ok else None
        print(f"   正しさ{int(target * 100)}%以上: " + (f"見つけた {b[1]}（出した {b[2]}、しきい{b[0]:.2f}）" if b else "なし"))

    if "--dump" in sys.argv:
        # アプリを通した採点用: 動画ごとに「その動画を外して学習した木」で印を付けた骨格を書く
        out = sys.argv[sys.argv.index("--dump") + 1]
        os.makedirs(out, exist_ok=True)
        for v in vids:
            stem = v.rsplit(".", 1)[0]
            d = json.load(open(os.path.join(W, "gt_frames", stem + ".json"), encoding="utf-8"))
            ss._model = {"version": "lovo", "threshold": round(float(th), 3), "threshold_event": round(float(thE), 3), "event": export_trees(held[v][0]), "player": export_trees(held[v][1])}
            info = ss.annotate(os.path.join(VD, v), d["frames"])
            json.dump(d, open(os.path.join(out, stem + ".json"), "w", encoding="utf-8"))
            print("  ", stem[:12], {k: info[k] for k in ("candidates", "strikes")})
        ss._model = None

    if "--export" in sys.argv:
        me, mp = fit(np.ones(len(g), bool))
        model = {"version": "2026-12-04b", "threshold": round(float(th), 3), "threshold_event": round(float(thE), 3), "event": export_trees(me), "player": export_trees(mp),
                 "trained_on": {"videos": len(vids), "candidates": int(ev_rows.sum()), "gt_strikes": total,
                                "lovo": {"found": int(h), "out": int(o)}, "lovo_event": {"found": int(hE), "out": int(oE)}}}
        # 書き出した木が sklearn と同じ答えを出すか
        d = np.abs(ss._predict(model["player"], XP) - prob(mp, XP)).max()
        d2 = np.abs(ss._predict(model["event"], XE) - prob(me, XE)).max()
        print(f"書き出した木と sklearn の差（平均してから確率にするので少しずれる）: 選手 {d:.4f}  場 {d2:.4f}")
        os.makedirs(os.path.dirname(ss.MODEL_PATH), exist_ok=True)
        json.dump(model, open(ss.MODEL_PATH, "w", encoding="utf-8"), separators=(",", ":"))
        print("書き出した", ss.MODEL_PATH, f"{os.path.getsize(ss.MODEL_PATH) / 1024:.0f} KB")


if __name__ == "__main__":
    main()
