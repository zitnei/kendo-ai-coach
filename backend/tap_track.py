"""タップした選手の追跡（main.py から分けた。重い模型を読まずに試せるように）。"""

APPEARANCE_MIN_SIM = 0.35    # これ未満は「明らかな別人」として弾く
APPEARANCE_WEIGHT = 0.10     # 割当コストで見た目をどれだけ重視するか（距離と同じ尺度に換算）
APPEARANCE_BLEND = 0.85      # 見た目の更新率（大きいほど過去を重視＝急な乗り移りに強い）
TAP_RADIUS_SCALE = 0.8
TAP_RADIUS_MIN = 0.05
TAP_RADIUS_MAX = 0.15
TAP_INITIAL_RADIUS = 0.20
TAP_SIZE_RATIO = (0.5, 2.2)


def appearance_similarity(a, b):
    """2つの色ヒストグラムの一致度（0〜1）。どちらか無ければ None（判定不能）。

    バタチャリヤ係数（重なり具合の総和）を使う。同一人物なら概ね 0.5 以上、
    別人だと下がる。剣道は全員が似た黒い防具なので、絶対値での断定はせず
    「明らかに違う相手を弾く」用途に留める。
    """
    if not a or not b or len(a) != len(b):
        return None
    return float(sum((x * y) ** 0.5 for x, y in zip(a, b)))


def blend_appearance(prev, cur):
    """見た目の指紋を緩やかに更新する（急に別人へ引っ張られないように）。"""
    if not cur:
        return prev
    if not prev or len(prev) != len(cur):
        return list(cur)
    k = APPEARANCE_BLEND
    return [k * p + (1.0 - k) * c for p, c in zip(prev, cur)]



TAP_LOST_GROW_MAX = 0.18      # 見失った間に広げる探索範囲の上限（広げすぎると隣の人・審判をつかむ）
TAP_MIN_BODY_VIS = 0.30       # 肩・腰の信頼度の平均がこれ未満の検出は「体が写っていない」とみなして使わない
TAP_TORSO_GAP = 45            # 追っている選手より胴がこれ以上明るい人（白シャツの審判）は別人


def _body_vis(joints):
    ks = ("left_shoulder", "right_shoulder", "left_hip", "right_hip")
    v = [(joints.get(k) or {}).get("visibility") or 0.0 for k in ks]
    return sum(v) / len(v)


def track_taps(per_frame, tgts):
    """タップした選手を追う。poses[0]=選手① / poses[1]=選手② の位置を固定して返す。

    ・1人だけタップしたときも、相手（いちばん近い、同じくらいの大きさの人）を裏で一緒に追う。
      2人を同時に追うと、同じ人を2人で取り合わない（重複なく割り当てる）ので、
      ①が相手に乗り移りにくくなる（以前は相手が空いていたので、近づくたびに①が相手へ移っていた）。
    ・素顔（肌色が多い顔）や、胴が選手よりずっと明るい人（白シャツの審判）は選ばない。
    ・肩・腰がほとんど写っていない検出（頭だけ・旗など）は使わない（床に残る細い骨格の元）。
    ・見失っている間の探索範囲の広げ方に上限を付ける。
    """
    want_two = len(tgts) == 1
    state = [
        {"pos": (tg["x"], tg["y"]), "size": None, "last": None, "miss": 0, "appear": None, "torso": None, "bare": None}
        for tg in tgts
    ]
    if want_two:
        state.append(None)                      # 相手は最初に①を見つけたコマで決める
    appear_rejects = referee_rejects = weak_rejects = 0
    frames_out = []
    for det in per_frame:
        usable = []
        for di, info in enumerate(det):
            if _body_vis(info.get("joints") or {}) < TAP_MIN_BODY_VIS:
                weak_rejects += 1
                continue
            usable.append(di)
        pairs = []
        for ti, st in enumerate(state):
            if st is None:
                continue
            radius = TAP_INITIAL_RADIUS if st["size"] is None else max(TAP_RADIUS_MIN, min(TAP_RADIUS_MAX, st["size"] * TAP_RADIUS_SCALE))
            if st["miss"] > 0:
                radius = min(max(radius, TAP_LOST_GROW_MAX), radius * (1.0 + 0.15 * st["miss"]))
            for di in usable:
                info = det[di]
                if st["size"] and st["size"] > 0:
                    ratio = info["h"] / st["size"]
                    if ratio < TAP_SIZE_RATIO[0] or ratio > TAP_SIZE_RATIO[1]:
                        continue
                d = ((info["cx"] - st["pos"][0]) ** 2 + (info["cy"] - st["pos"][1]) ** 2) ** 0.5
                if d >= radius:
                    continue
                # 選手（素顔でない・胴が暗い）を追っているのに、素顔・白シャツの人は選ばない
                if st["bare"] is False and info.get("bare"):
                    referee_rejects += 1
                    continue
                tv = info.get("torso_v")
                if st["torso"] is not None and tv is not None and tv - st["torso"] > TAP_TORSO_GAP:
                    referee_rejects += 1
                    continue
                sim = appearance_similarity(st["appear"], info.get("appearance"))
                if sim is not None and sim < APPEARANCE_MIN_SIM:
                    appear_rejects += 1
                    continue
                cost = d - (sim if sim is not None else 0.0) * APPEARANCE_WEIGHT
                pairs.append((cost, ti, di))
        pairs.sort()
        assigned, used_det = {}, set()
        for cost, ti, di in pairs:
            if ti in assigned or di in used_det:
                continue
            assigned[ti] = di
            used_det.add(di)
        # 1人だけタップしたとき: ①を初めて見つけたコマで、いちばん近い同じくらいの大きさの人を相手にする
        if want_two and state[1] is None and 0 in assigned:
            me = det[assigned[0]]
            opp = [di for di in usable if di not in used_det and not det[di].get("bare")
                   and 0.6 <= det[di]["h"] / max(1e-6, me["h"]) <= 1.6]
            if opp:
                di = min(opp, key=lambda k: (det[k]["cx"] - me["cx"]) ** 2 + (det[k]["cy"] - me["cy"]) ** 2)
                state[1] = {"pos": (det[di]["cx"], det[di]["cy"]), "size": None, "last": None, "miss": 0,
                            "appear": None, "torso": None, "bare": None}
                assigned[1] = di
                used_det.add(di)
        poses = [None] * len(state)
        for ti, st in enumerate(state):
            if st is None:
                continue
            if ti in assigned:
                info = det[assigned[ti]]
                st["pos"] = (info["cx"], info["cy"])
                st["size"] = info["h"]
                st["last"] = info["joints"]
                st["miss"] = 0
                st["appear"] = blend_appearance(st["appear"], info.get("appearance"))
                if st["bare"] is None:
                    st["bare"] = bool(info.get("bare"))
                tv = info.get("torso_v")
                if tv is not None:
                    st["torso"] = tv if st["torso"] is None else 0.9 * st["torso"] + 0.1 * tv
                poses[ti] = info["joints"]
            else:
                # 見失い中は骨格を出さない（抜けは stabilize が前後からつなぐ）
                st["miss"] += 1
        status = ["tracked" if p else "undetected" for p in poses]
        first = next((p for p in poses if p), None)
        frames_out.append({**first, "poses": poses, "status": status} if first else {"poses": poses, "status": status})
    info = {"appearance_rejects": appear_rejects, "referee_rejects": referee_rejects, "weak_rejects": weak_rejects,
            "opponent_auto": bool(want_two and state[1] is not None)}
    return frames_out, info
