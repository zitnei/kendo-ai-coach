"""対戦選手の認識の採点（player_select.py の回帰テスト・手元の評価用）。

正解はコマごとに {"p1": 枠 or None, "p2": 枠 or None, "bg": [枠, ...]}（正規化 xyxy）。
出力はフレーム列（player_bbox・poses・player_state を持つもの）。

  対戦選手認識率   : 正解の選手が写っているコマのうち、出力の①か②がその選手に乗っている割合
  背景人物誤認識率 : 出力が人に乗っているコマのうち、選手ではない人（背景・審判・観客）に乗っている割合
  ID入れ替わり回数 : 出力の①（②）が乗っている選手が、途中で相手の選手に替わった回数
  骨格検出率       : 正解の選手が写っているコマのうち、その選手の骨格を出せた割合
"""

IOU_HIT = 0.5     # この重なり以上なら、その人に乗っている
IOU_MISS = 0.3    # 選手2人のどちらともこれ未満なら、選手ではない人に乗っている


def iou(a, b):
    if a is None or b is None:
        return 0.0
    ix = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    u = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return inter / u if u > 0 else 0.0


def _who(box, g):
    """出力の枠が乗っている人: "p1" / "p2" / "other" / None（枠なし）"""
    if box is None:
        return None
    best = max(("p1", "p2"), key=lambda k: iou(box, g.get(k)))
    if iou(box, g.get(best)) >= IOU_HIT:
        return best
    if max(iou(box, g.get("p1")), iou(box, g.get("p2"))) < IOU_MISS:
        return "other"
    return None   # どちらとも言えない（重なりの途中など）。採点から外す


def evaluate(frames, gt):
    vis = hit = pose = 0
    shown = wrong = 0
    ids = [[], []]
    for fr, g in zip(frames, gt):
        boxes = fr.get("player_bbox") or [None, None]
        states = fr.get("player_state") or ["seen", "seen"]
        poses = fr.get("poses") or [None, None]
        who = []
        for r in (0, 1):
            # 見失って予測しただけの枠（held）は「人に乗っている」とは数えない（骨格を取り直せたものは数える）
            seen = states[r] in ("seen", "redetected", "pose_failed")
            w = _who(boxes[r], g) if seen else None
            who.append(w)
            if seen and boxes[r] is not None:
                shown += 1
                wrong += w == "other"
            ids[r].append(w if w in ("p1", "p2") else None)
        for k in ("p1", "p2"):
            if g.get(k) is None:
                continue
            vis += 1
            if k in who:
                hit += 1
                if poses[who.index(k)] is not None:
                    pose += 1
    swaps = 0
    for seq in ids:
        last = None
        for w in seq:
            if w is None:
                continue
            if last is not None and w != last:
                swaps += 1
            last = w
    return {
        "recognition_rate": round(hit / vis, 4) if vis else None,
        "background_error_rate": round(wrong / shown, 4) if shown else 0.0,
        "id_switches": swaps // 2 + swaps % 2,
        "pose_rate": round(pose / vis, 4) if vis else None,
        "player_instances": vis, "shown": shown,
    }


def _hip(pose):
    if not pose:
        return None
    a, b = pose.get("left_hip"), pose.get("right_hip")
    if a and b:
        return ((a["x"] + b["x"]) / 2, (a["y"] + b["y"]) / 2)
    p = a or b
    return (p["x"], p["y"]) if p else None


def _point(fr, r):
    """出力の役 r が乗っている位置（選手の枠の中心。無ければ骨格の腰）"""
    st = (fr.get("player_state") or [None, None])[r]
    box = (fr.get("player_bbox") or [None, None])[r]
    if box is not None and st in ("seen", "redetected", "pose_failed"):
        return ((box[0] + box[2]) / 2, (box[1] + box[3]) / 2)
    return _hip((fr.get("poses") or [None, None])[r])


def from_positions(positions, result, start_time=0.0):
    """答え合わせの正解（gt_eval.py の positions: 時刻ごとの選手①②の枠）で、上の4つを出す。
    背景人物誤認識は、2人とも正解の枠があるコマで、出力がどちらの枠にも入っていない数で数える。"""
    frames = result.get("frames", [])
    if not frames:
        return None
    fps = float(result.get("pose_fps") or 10)
    half = 0.5 / fps

    def inside(pt, box):
        if pt is None or not box:
            return False
        pad = box["h"] * .15
        return box["x"] - pad <= pt[0] <= box["x"] + box["w"] + pad and box["y"] - pad <= pt[1] <= box["y"] + box["h"] + pad

    vis = hit = pose = shown = wrong = 0
    ids = [[], []]
    for ts, item in sorted(positions.get("items", {}).items(), key=lambda x: float(x[0])):
        when = float(ts)
        if when + 1e-9 < start_time:
            continue
        fr = min(frames, key=lambda f: abs(float(f.get("source_time_sec", 0)) - when))
        if abs(float(fr.get("source_time_sec", 0)) - when) > half + 1e-9:
            continue
        boxes = {}
        for k in ("p1", "p2"):
            g = item.get(k) or {}
            if g.get("ai") == "suggested":
                continue
            if g.get("status") == "visible" and g.get("box"):
                boxes[k] = g["box"]
        pts = [_point(fr, r) for r in (0, 1)]
        who = [next((k for k in ("p1", "p2") if inside(pts[r], boxes.get(k))), None) for r in (0, 1)]
        for r in (0, 1):
            ids[r].append(who[r])
            if pts[r] is not None and len(boxes) == 2:
                shown += 1
                wrong += who[r] is None
        poses = fr.get("poses") or [None, None]
        for k in boxes:
            vis += 1
            if k in who:
                hit += 1
                pose += poses[who.index(k)] is not None
    swaps = 0
    for seq in ids:
        last = None
        for w in seq:
            if w is None:
                continue
            swaps += last is not None and w != last
            last = w
    return {
        "recognition_rate": round(hit / vis, 4) if vis else None,
        "background_error_rate": round(wrong / shown, 4) if shown else 0.0,
        "id_switches": swaps // 2 + swaps % 2,
        "pose_rate": round(pose / vis, 4) if vis else None,
        "player_instances": vis,
    }
