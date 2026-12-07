"""サーバーが出した骨格と、試合ビューアが画面に描く骨格（表示の補正後）を、人が付けた選手の位置の正解で比べる。
どの段階で正しい骨格が間違った骨格に変わるか（または間違いが直るか）を数える。

入力は frontend/scripts/apply_guard_display.mjs の出力フォルダ（各コマに poses / status / shown / shown_src）。
  py tools/score_display_stages.py <フォルダ> <正解 gt_labels の JSON> [--json 出力先]

数え方（正解の枠がある時刻・2人が重なっていない場面だけ）:
  正しい   = 骨格の腰が、その選手（①なら①）の枠の中
  相手     = 相手の選手の枠の中（①②の取り違え）
  別の人   = どちらの枠にも入っていない（審判・観客・床）
  出ていない = 骨格が無い
「推定」（サーバーの interpolated、表示の fill）は、実測（tracked）と分けて数える。
"""
from __future__ import annotations

import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import gt_eval as G  # noqa: E402

JOINTS = ["nose", "left_shoulder", "right_shoulder", "left_elbow", "right_elbow", "left_wrist", "right_wrist",
          "left_hip", "right_hip", "left_knee", "right_knee", "left_ankle", "right_ankle"]
CLASSES = ["correct", "opponent", "other", "missing"]
JP = {"correct": "正しい", "opponent": "相手", "other": "別の人", "missing": "出ていない"}


def gt_overlap(boxes):
    if len(boxes) != 2:
        return False
    a, b = boxes
    ix = max(0, min(a["x"] + a["w"], b["x"] + b["w"]) - max(a["x"], b["x"]))
    iy = max(0, min(a["y"] + a["h"], b["y"] + b["h"]) - max(a["y"], b["y"]))
    iou = ix * iy / max(1e-9, a["w"] * a["h"] + b["w"] * b["h"] - ix * iy)
    dc = ((a["x"] + a["w"] / 2 - b["x"] - b["w"] / 2) ** 2 + (a["y"] + a["h"] / 2 - b["y"] - b["h"] / 2) ** 2) ** 0.5
    return iou >= 0.35 or dc < 0.25 * (a["h"] + b["h"]) / 2


def classify(pose, box, other_box):
    """骨格1つを、その選手の正解の枠と比べる"""
    hip = G._hip(pose) if pose and not pose.get("position_only") else None
    if not hip:
        return "missing"
    if G._inside(hip, box):
        return "correct"
    if other_box and G._inside(hip, other_box):
        return "opponent"
    return "other"


def joints_outside(pose, box):
    """見えている関節のうち、枠（まわりに体の高さの15%の余裕）から出ている数と、見えている数"""
    seen = out = 0
    for k in JOINTS:
        p = pose.get(k)
        if not p or (p.get("visibility") or 0) <= 0.3:
            continue
        seen += 1
        if not G._inside((p["x"], p["y"]), box):
            out += 1
    return out, seen


def blank():
    return {c: 0 for c in CLASSES}


def score_folder(folder, gt):
    res = {"videos": {}, "total": None}
    keys = ("raw", "raw_tracked", "raw_interp", "shown", "by_src", "change", "joints")

    def new():
        return {"raw": blank(), "shown": blank(),
                "raw_by_status": {}, "shown_by_src": {}, "change": {}, "joints": {}}

    total = new()
    for r in gt["rows"]:
        if r["kind"] != "positions":
            continue
        vid = r["video_name"].rsplit(".", 1)[0]
        p = os.path.join(folder, vid + ".json")
        if not os.path.exists(p):
            continue
        frames = json.load(open(p, encoding="utf-8"))["frames"]
        v = new()
        for ts, item in json.loads(r["data"])["items"].items():
            vis = {w: item[w].get("box") for w in ("p1", "p2")
                   if item[w].get("status") == "visible" and item[w].get("box") and item[w].get("ai") != "suggested"}
            if not vis or gt_overlap(list(vis.values())):
                continue
            fr = G._nearest_frame(frames, float(ts), 0.05) or {}
            poses = fr.get("poses") or [None, None]
            shown = fr.get("shown") or [None, None]
            status = fr.get("status") or [None, None]
            src = fr.get("shown_src") or ["none", "none"]
            for k, who in ((0, "p1"), (1, "p2")):
                box = vis.get(who)
                if not box:
                    continue
                obox = vis.get("p2" if who == "p1" else "p1")
                rp = poses[k] if k < len(poses) else None
                sp = shown[k] if k < len(shown) else None
                rc, sc = classify(rp, box, obox), classify(sp, box, obox)
                st = (status[k] if k < len(status) else None) or ("tracked" if rp else "undetected")
                for tgt in (v, total):
                    tgt["raw"][rc] += 1
                    tgt["shown"][sc] += 1
                    tgt["raw_by_status"].setdefault(st, blank())[rc] += 1
                    tgt["shown_by_src"].setdefault(src[k], blank())[sc] += 1
                    tgt["change"].setdefault(src[k], {}).setdefault(f"{rc}>{sc}", 0)
                    tgt["change"][src[k]][f"{rc}>{sc}"] += 1
                    # 関節の位置: 正しい選手に付いている骨格だけで、枠の外に出ている関節を数える
                    for name, pose, cls in (("raw:" + st, rp, rc), ("shown:" + src[k], sp, sc)):
                        if cls == "correct":
                            o, s = joints_outside(pose, box)
                            j = tgt["joints"].setdefault(name, [0, 0])
                            j[0] += o
                            j[1] += s
        res["videos"][vid] = v
    res["total"] = total
    return res


def pct(d):
    n = max(1, sum(d.values()))
    return "  ".join(f"{JP[c]} {100 * d[c] / n:5.1f}%" for c in CLASSES) + f"  （{sum(d.values())}件）"


def shown_only(d):
    """出した骨格のうち正しい割合"""
    n = d["correct"] + d["opponent"] + d["other"]
    return 100 * d["correct"] / max(1, n)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("folder")
    ap.add_argument("gt")
    ap.add_argument("--json")
    a = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    res = score_folder(a.folder, json.load(open(a.gt, encoding="utf-8")))
    for vid, v in res["videos"].items():
        print(f"{vid[:8]}  サーバー {pct(v['raw'])}")
        print(f"{'':8}  画面     {pct(v['shown'])}")
    t = res["total"]
    print("\n== 合計 ==")
    print(f"サーバーが出した骨格  {pct(t['raw'])}  出した骨格の正しさ {shown_only(t['raw']):.1f}%")
    print(f"画面に描かれる骨格    {pct(t['shown'])}  出した骨格の正しさ {shown_only(t['shown']):.1f}%")
    print("\n-- サーバーの骨格を、実測（tracked）と推定（interpolated）に分けて --")
    for st, d in sorted(t["raw_by_status"].items(), key=lambda x: -sum(x[1].values())):
        print(f"  {st:13} {pct(d)}")
    print("\n-- 画面の骨格を、出どころで分けて（same=そのまま swap=入れ替え fill=表示でつないだ hidden=隠した none=データなし）--")
    for s, d in sorted(t["shown_by_src"].items(), key=lambda x: -sum(x[1].values())):
        print(f"  {s:7} {pct(d)}")
    print("\n-- 表示の補正で変わったコマ（サーバーの骨格 > 画面の骨格）--")
    for s, d in t["change"].items():
        for kv, n in sorted(d.items(), key=lambda x: -x[1]):
            a_, b_ = kv.split(">")
            if a_ != b_:
                print(f"  {s:7} {JP[a_]} → {JP[b_]}: {n}")
    print("\n-- 正しい選手に付いた骨格で、枠の外に出ている関節の割合 --")
    for name, (o, s) in sorted(t["joints"].items()):
        print(f"  {name:20} {100 * o / max(1, s):5.1f}%  （関節 {s}）")
    if a.json:
        json.dump(res, open(a.json, "w", encoding="utf-8"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
