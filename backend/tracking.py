"""人物追跡（ID付与）と、剣道の対戦ペア（選手A/B）の選定。

【設計の考え方】
1フレームだけを見て「剣士らしいか」を判定すると、審判・観客・手前の人物と区別できない。
そこで次の順序にする:

    全員検出（除外しない） → 全員にIDを付けて追跡 → 数秒ぶんの履歴を見る
    → 「対戦しているペア」として最もそれらしい2人を選ぶ → その2人を固定

実測（試合動画）で分かった見分け方:
    選手2人 : 横位置が互いに近い(0.38/0.51) / 大きさが同程度(h 0.20〜0.43) / 中央付近に居続ける
    審判    : 画面端(cx 0.90〜0.98)にいて、両選手から離れている
    手前の観客: 極端に大きい(h 0.86〜0.90)

単独スコアの上位2人を取ると審判が混ざるが、「ペアとしての関係」で見れば分離できる。
"""
from dataclasses import dataclass, field


# --- 追跡のパラメータ -------------------------------------------------
IOU_MATCH_THR = 0.20        # これ以上重なっていれば同一人物の候補
MAX_CENTER_MOVE = 0.18      # 1解析フレームで許容する中心の移動量（正規化）
SIZE_RATIO_RANGE = (0.55, 1.8)   # 大きさがこの比の範囲外なら別人とみなす
MAX_MISSES = 12             # 連続で見失ってよいフレーム数（超えたら追跡終了）

# --- 選手らしさのパラメータ（実測値に基づく） -------------------------
PLAYER_H_MIN = 0.12         # これより小さい＝遠景の背景人物
PLAYER_H_MAX = 0.60         # これより大きい＝手前の観客・カメラ前の人物
PAIR_GAP_MIN = 0.04         # 選手2人の横方向の間隔（近すぎ＝同一人物の二重検出）
PAIR_GAP_MAX = 0.85         # 離れすぎ＝対戦相手ではない
# 間合いは画面上の絶対距離では測れない（寄りの映像ほど大きく写る）。
# 体格（bboxの高さ）で割った比で見る。対峙する2人は概ね 0.2〜2.5 身長ぶん離れる。
PAIR_GAP_RATIO_IDEAL = 1.0
PAIR_GAP_RATIO_TOLERANCE = 1.5


def _iou(a, b):
    """正規化bbox (x1,y1,x2,y2) 同士の IoU。"""
    ax1, ay1, ax2, ay2 = a
    bx1, by1, bx2, by2 = b
    ix1, iy1 = max(ax1, bx1), max(ay1, by1)
    ix2, iy2 = min(ax2, bx2), min(ay2, by2)
    iw, ih = max(0.0, ix2 - ix1), max(0.0, iy2 - iy1)
    inter = iw * ih
    if inter <= 0:
        return 0.0
    area_a = max(0.0, ax2 - ax1) * max(0.0, ay2 - ay1)
    area_b = max(0.0, bx2 - bx1) * max(0.0, by2 - by1)
    union = area_a + area_b - inter
    return inter / union if union > 0 else 0.0


def _mean(values, default=0.0):
    values = list(values)
    return sum(values) / len(values) if values else default


@dataclass
class Track:
    """1人の人物の追跡状態と履歴。"""
    track_id: int
    cx: float
    cy: float
    h: float
    bbox: tuple
    court_xy: tuple | None = None   # 床の上の実寸位置(m)。四隅指定がある時だけ入る
    hits: int = 1
    misses: int = 0
    # 履歴（frame_index -> 観測値）。選手選定のスコア計算に使う。
    seen_frames: list = field(default_factory=list)
    cx_hist: list = field(default_factory=list)
    cy_hist: list = field(default_factory=list)
    h_hist: list = field(default_factory=list)
    kconf_hist: list = field(default_factory=list)
    skin_hist: list = field(default_factory=list)

    def observe(self, frame_idx, det):
        self.cx, self.cy, self.h = det["cx"], det["cy"], det["h"]
        self.bbox = det["bbox"]
        if det.get("court_xy"):
            self.court_xy = det["court_xy"]
        self.hits += 1
        self.misses = 0
        self.seen_frames.append(frame_idx)
        self.cx_hist.append(det["cx"])
        self.cy_hist.append(det["cy"])
        self.h_hist.append(det["h"])
        self.kconf_hist.append(det["kconf"])
        if det["skin"] is not None:
            self.skin_hist.append(det["skin"])


class PersonTracker:
    """検出結果にIDを付けて追跡する。IoU優先＋中心距離とサイズでゲートする貪欲割当。

    Kalman等は使わない。剣道の映像は解析5〜10fpsでも人物が大きく飛ばないため、
    「重なり」と「近さ」と「大きさの近さ」で十分に同一性を保てる。
    """

    def __init__(self):
        self.tracks: dict[int, Track] = {}
        self._next_id = 1

    def update(self, frame_idx, detections, max_court_move=None):
        """1フレーム分の検出を既存トラックへ割り当てる。戻り値は {track_id: 検出}。

        max_court_move を渡すと、床の実寸(m)での移動量でも足切りする。画面上の
        ピクセル距離は遠近で意味が変わる（奥の人は同じ実速度でも数ピクセルしか動かない）
        ため、実寸で見るほうが「別人への乗り移り」をはるかに正確に防げる。
        """
        pairs = []
        for tid, tr in self.tracks.items():
            for di, det in enumerate(detections):
                # 大きさが違いすぎる相手は最初から除外（審判↔手前の観客の乗り移り防止）
                ratio = det["h"] / tr.h if tr.h > 0 else 0.0
                if not (SIZE_RATIO_RANGE[0] <= ratio <= SIZE_RATIO_RANGE[1]):
                    continue
                # 床の実寸で「人が物理的に動ける範囲」を超える相手は同一人物ではない
                cw = det.get("court_xy")
                if max_court_move and cw and tr.court_xy:
                    move = ((cw[0] - tr.court_xy[0]) ** 2 + (cw[1] - tr.court_xy[1]) ** 2) ** 0.5
                    if move > max_court_move:
                        continue
                iou = _iou(tr.bbox, det["bbox"])
                dist = ((det["cx"] - tr.cx) ** 2 + (det["cy"] - tr.cy) ** 2) ** 0.5
                if iou < IOU_MATCH_THR and dist > MAX_CENTER_MOVE:
                    continue
                # IoUが高いほど、距離が近いほど良い割当
                score = iou - dist
                pairs.append((-score, tid, di))

        pairs.sort()
        assigned_tracks, used_dets, result = set(), set(), {}
        for _, tid, di in pairs:
            if tid in assigned_tracks or di in used_dets:
                continue
            assigned_tracks.add(tid)
            used_dets.add(di)
            self.tracks[tid].observe(frame_idx, detections[di])
            result[tid] = detections[di]

        # 割り当てられなかった既存トラックは見失いカウントを進める
        for tid, tr in list(self.tracks.items()):
            if tid not in assigned_tracks:
                tr.misses += 1
                if tr.misses > MAX_MISSES:
                    del self.tracks[tid]

        # 未使用の検出は新しい人物として登録
        for di, det in enumerate(detections):
            if di in used_dets:
                continue
            tid = self._next_id
            self._next_id += 1
            tr = Track(track_id=tid, cx=det["cx"], cy=det["cy"], h=det["h"], bbox=det["bbox"],
                       court_xy=det.get("court_xy"))
            tr.seen_frames.append(frame_idx)
            tr.cx_hist.append(det["cx"])
            tr.cy_hist.append(det["cy"])
            tr.h_hist.append(det["h"])
            tr.kconf_hist.append(det["kconf"])
            if det["skin"] is not None:
                tr.skin_hist.append(det["skin"])
            self.tracks[tid] = tr
            result[tid] = det

        return result


# --- トラック再結合（断片化の修復）のパラメータ -----------------------
STITCH_MAX_GAP = 15         # 途切れてよいフレーム数（これ以内なら同一人物の候補）
STITCH_MAX_DIST = 0.22      # 途切れ前後の位置がこの距離以内なら同一人物とみなす
STITCH_SIZE_RANGE = (0.6, 1.7)   # 途切れ前後で大きさがこの比の範囲なら同一人物


def stitch_tracks(assignments, hist, max_court_move=None):
    """途切れて別IDになった同一人物のトラックを繋ぎ直す。

    打突の踏み込みなどで人物が速く動くと、1フレームの移動量やbboxの高さが
    ゲートを超えて追跡が切れ、同じ選手に新しいIDが振られてしまう。
    そこで「Aが消えた直後、近い位置に同じくらいの大きさでBが現れた」場合は
    A と B を同一人物として統合する。
    """
    spans = {}
    for tid, h in hist.items():
        if not h["frames"]:
            continue
        cw = h.get("court")
        spans[tid] = {
            "start": h["frames"][0],
            "end": h["frames"][-1],
            "start_pos": (h["cx"][0], h["cy"][0]),
            "end_pos": (h["cx"][-1], h["cy"][-1]),
            "start_h": h["h"][0],
            "end_h": h["h"][-1],
            "start_court": (cw[0] if cw else None),
            "end_court": (cw[-1] if cw else None),
        }

    # 統合先を union-find 風に解決する（A→B→C と繋がる場合に備える）
    parent = {tid: tid for tid in spans}

    def find(t):
        while parent[t] != t:
            parent[t] = parent[parent[t]]
            t = parent[t]
        return t

    # 先に終わるトラックから順に、直後に始まるトラックとの結合を試す
    order = sorted(spans, key=lambda t: spans[t]["end"])
    cands = []
    for a in order:
        for b in spans:
            if a == b:
                continue
            gap = spans[b]["start"] - spans[a]["end"]
            if gap <= 0 or gap > STITCH_MAX_GAP:
                continue  # 時間が重なる＝別人。離れすぎ＝別人
            dist = (
                (spans[b]["start_pos"][0] - spans[a]["end_pos"][0]) ** 2
                + (spans[b]["start_pos"][1] - spans[a]["end_pos"][1]) ** 2
            ) ** 0.5
            if dist > STITCH_MAX_DIST:
                continue
            ratio = spans[b]["start_h"] / spans[a]["end_h"] if spans[a]["end_h"] > 0 else 0.0
            if not (STITCH_SIZE_RANGE[0] <= ratio <= STITCH_SIZE_RANGE[1]):
                continue
            # 床の実寸で「その空白時間に人が到達できる距離」を超えていたら別人。
            # 画面上の距離だけで繋ぐと、奥で別の試合をしている人と繋がってしまう。
            ca, cb = spans[a]["end_court"], spans[b]["start_court"]
            if max_court_move and ca and cb:
                move = ((cb[0] - ca[0]) ** 2 + (cb[1] - ca[1]) ** 2) ** 0.5
                if move > max_court_move * max(1, gap):
                    continue
            cands.append((dist + gap * 0.01, a, b))

    cands.sort()
    merged_into = {}
    for _, a, b in cands:
        ra, rb = find(a), find(b)
        if ra == rb or rb in merged_into:
            continue  # b が既に他へ統合済みなら二重統合しない
        parent[rb] = ra
        merged_into[rb] = ra

    # 割当とヒストリを統合後のIDへ書き換える
    if merged_into:
        new_assignments = []
        for fr in assignments:
            merged = {}
            for tid, det in fr.items():
                root = find(tid) if tid in parent else tid
                # 同一フレームで衝突した場合は元IDを優先（＝統合先を上書きしない）
                if root not in merged or tid == root:
                    merged[root] = det
            new_assignments.append(merged)
        assignments = new_assignments

        new_hist = {}
        for tid, h in hist.items():
            root = find(tid)
            dst = new_hist.setdefault(
                root, {"frames": [], "cx": [], "cy": [], "h": [], "kconf": [], "skin": [], "court": []}
            )
            for key in dst:
                dst[key].extend(h[key])
        for h in new_hist.values():
            if h["frames"]:
                order_idx = sorted(range(len(h["frames"])), key=lambda k: h["frames"][k])
                for key in ("frames", "cx", "cy", "h", "kconf"):
                    h[key] = [h[key][k] for k in order_idx]
                # 同じフレーム番号が重複していたら1つに減らす。
                # 統合が連鎖（A→B→C）したとき、時間的に重なる区間が二重に数えられ、
                # presence（写っていた割合）が1.0を超えて選手選定が壊れるため。
                seen = set()
                keep = []
                for k, fno in enumerate(h["frames"]):
                    if fno in seen:
                        continue
                    seen.add(fno)
                    keep.append(k)
                if len(keep) != len(h["frames"]):
                    for key in ("frames", "cx", "cy", "h", "kconf"):
                        h[key] = [h[key][k] for k in keep]
        hist = new_hist

    return assignments, hist, len(merged_into)


# 胴体の明度による「審判らしさ」の判定。
# 剣道の審判は白シャツ、選手は黒い防具。ただし稽古着の映像では選手も明るいので、
# 絶対値ではなく「その動画の中で暗い側の集団」を基準にした相対判定にする。
BRIGHT_REF_MARGIN = 45.0    # 暗い側の代表値からこれ以上明るければ審判・観客の疑い
BRIGHT_PENALTY = 3.0        # 疑わしい人物への減点（選手選定のスコアに効かせる）


def dark_reference(per_frame):
    """その動画における「選手らしい暗さ」の基準値（下位30%点）を返す。

    防具の映像なら低い値になり、白シャツの審判が明確に浮く。
    稽古着で全員明るい映像なら基準値も高くなるので、誰も不当に減点されない。
    """
    vals = [p["torso_v"] for d in per_frame for p in d if p.get("torso_v") is not None]
    if len(vals) < 20:
        return None
    vals.sort()
    return vals[int(len(vals) * 0.30)]


def run_tracking(per_frame, max_court_move=None):
    """全フレームに追跡を通す。

    max_court_move: 1解析フレームで人が動ける実寸の上限(m)。試合場の四隅が
    指定されている時だけ有効で、遠近によらない物理的な足切りになる。

    戻り値:
        assignments: [ {track_id: 検出}, ... ]  フレームごとの割当
        summaries:   {track_id: 集計値}          選手選定のスコア計算用
    """
    tracker = PersonTracker()
    assignments = []
    # 追跡途中で消えたトラックの履歴も残すため、観測を別途蓄積する
    hist: dict[int, dict] = {}

    for i, dets in enumerate(per_frame):
        res = tracker.update(i, dets, max_court_move=max_court_move)
        assignments.append(res)
        for tid, det in res.items():
            h = hist.setdefault(tid, {"frames": [], "cx": [], "cy": [], "h": [], "kconf": [], "skin": [], "court": [], "torso_v": []})
            if det.get("court_xy"):
                h["court"].append(det["court_xy"])
            if det.get("torso_v") is not None:
                h["torso_v"].append(det["torso_v"])
            h["frames"].append(i)
            h["cx"].append(det["cx"])
            h["cy"].append(det["cy"])
            h["h"].append(det["h"])
            h["kconf"].append(det["kconf"])
            if det["skin"] is not None:
                h["skin"].append(det["skin"])

    # 断片化したトラック（同じ選手に別IDが振られたもの）を繋ぎ直す
    assignments, hist, merged_count = stitch_tracks(assignments, hist, max_court_move=max_court_move)

    total = max(1, len(per_frame))
    summaries = {}
    for tid, h in hist.items():
        cxs, hs = h["cx"], h["h"]
        motion = _mean([abs(cxs[k] - cxs[k - 1]) for k in range(1, len(cxs))])
        summaries[tid] = {
            "track_id": tid,
            "frames": h["frames"],
            "count": len(h["frames"]),
            "presence": len(h["frames"]) / total,
            "cx": _mean(cxs, 0.5),
            "cy": _mean(h["cy"], 0.5),
            "h": _mean(hs),
            "h_min": min(hs) if hs else 0.0,
            "h_max": max(hs) if hs else 0.0,
            "motion": motion,
            "kconf": _mean(h["kconf"]),
            "skin": _mean(h["skin"]) if h["skin"] else None,
            "torso_v": _mean(h["torso_v"]) if h.get("torso_v") else None,
        }
    # 「その動画で暗い側＝選手」の基準を求め、各トラックの明るさ超過分を記録する
    ref = dark_reference(per_frame)
    for s in summaries.values():
        s["bright_excess"] = (
            max(0.0, s["torso_v"] - ref) if (ref is not None and s["torso_v"] is not None) else 0.0
        )
    return assignments, summaries, merged_count


def score_track(s):
    """1人ぶんの「剣道選手らしさ」。ここでは落とさず、順位付けにのみ使う。"""
    score = 0.0
    score += s["presence"] * 3.0                      # 長く写り続けているか
    # 大きさの妥当性：手前の観客(大きすぎ)も背景(小さすぎ)も選手ではない。
    hgt = s["h"]
    # 試合前後の蹲踞・正座では立位の半分ほどにしか写らず、平均だけ見ると
    # 「小さい＝背景の人」と誤判定されて座位の区間が丸ごと欠落する。
    # そこで平均が小さいトラックに限り、最大値でも評価して良い方を採る。
    # （手前の審判のように元から大きい人物は、この救済で得をしないようにする）
    if hgt < PLAYER_H_MIN:
        hgt = max(hgt, min(PLAYER_H_MAX, s.get("h_max", 0.0) * 0.75))
    if PLAYER_H_MIN <= hgt <= PLAYER_H_MAX:
        score += 2.0
    elif hgt > PLAYER_H_MAX:
        score -= 2.0 * min(1.0, (hgt - PLAYER_H_MAX) / 0.3)
    else:
        score -= 1.5 * min(1.0, (PLAYER_H_MIN - hgt) / 0.1)
    # 画面端に居続ける人物は審判・通行人の可能性が高い
    edge = min(s["cx"], 1.0 - s["cx"])
    score += 1.0 if edge > 0.15 else -1.5
    score += s["kconf"] * 1.0                          # 姿勢推定の確からしさ
    score += min(s["motion"] / 0.02, 1.0) * 0.5        # 静止しっぱなしより動く方が選手らしい
    # 白シャツの審判・観客は、防具の選手より胴体がはっきり明るい（実測: 選手26〜64 / 審判86〜225）。
    # その動画で暗い側を基準にした相対判定なので、稽古着の映像では効かない（誤って減点しない）。
    excess = s.get("bright_excess", 0.0)
    if excess > BRIGHT_REF_MARGIN:
        score -= BRIGHT_PENALTY * min(1.0, (excess - BRIGHT_REF_MARGIN) / 60.0 + 0.5)
    return score


def pair_gap(a, b, assignments):
    """2人の「実際の離れ具合」を、同時に写っているフレームだけで測る。

    【重要】平均位置同士の差で測ってはいけない。剣道の対戦者は向かい合って
    同じコート内を行き来するため、動画全体で平均すると2人とも中央付近になり、
    差がほぼ0になる。それを「近すぎる＝同一人物の二重検出」と誤判定すると、
    正しいペアほど弾かれ、遠くに立つ審判が相方に選ばれてしまう（実測で発生）。

    戻り値: (同時フレームでの平均間隔, 同時に写っていたフレーム数)
    """
    ta, tb = a["track_id"], b["track_id"]
    gaps = []
    for fr in assignments:
        da, db = fr.get(ta), fr.get(tb)
        if da is not None and db is not None:
            gaps.append(abs(da["cx"] - db["cx"]))
    if not gaps:
        return None, 0
    return sum(gaps) / len(gaps), len(gaps)


def score_pair(a, b, assignments):
    """2人を「対戦しているペア」として評価する。単独スコアより審判を弾きやすい。"""
    gap, both_n = pair_gap(a, b, assignments)
    if gap is None:
        return float("-inf")                            # 同時に写ったことがない＝対戦していない
    if gap < PAIR_GAP_MIN or gap > PAIR_GAP_MAX:
        return float("-inf")                            # 近すぎ＝二重検出／離れすぎ＝別々の人

    score = score_track(a) + score_track(b)
    # 試合前後の「蹲踞・正座」では、同じ選手でも立位の半分ほどの高さにしか写らない。
    # 単独スコアは立位を基準にしているため座位が不当に低く出るが、
    # 「2人が同じくらいの高さで、同じ床面に、向かい合って居る」なら座っていても対戦ペア。
    # そこで座位らしい状況をここで加点し直す（実測: 座位 h≈0.18〜0.23 / 立位 h≈0.33〜0.53）。
    if max(a["h"], b["h"]) < PLAYER_H_MIN * 2.2:
        hi, lo = max(a["h"], b["h"]), min(a["h"], b["h"])
        if hi > 0 and (lo / hi) > 0.6 and abs(a["cy"] - b["cy"]) < 0.12:
            score += 2.0

    # 間合いとして自然な距離ほど高い。画面上の絶対値ではなく体格に対する比で見るので、
    # 寄りの映像（2人が画面いっぱい）でも引きの映像（試合場全体）でも同じ基準で判定できる。
    mean_h = (a["h"] + b["h"]) / 2.0
    gap_ratio = gap / mean_h if mean_h > 0 else 999.0
    score += (1.0 - min(1.0, abs(gap_ratio - PAIR_GAP_RATIO_IDEAL) / PAIR_GAP_RATIO_TOLERANCE)) * 2.5
    # 体格が同程度か（選手同士は近い。手前の観客と組むと極端に differ する）
    hi, lo = max(a["h"], b["h"]), min(a["h"], b["h"])
    score += (lo / hi if hi > 0 else 0.0) * 2.0
    # 同じ床面に立っているか（足元の高さが揃う）
    score += (1.0 - min(1.0, abs(a["cy"] - b["cy"]) / 0.25)) * 1.5
    # 同時に写っているフレームの割合（別々の時間に出てくる2人は対戦していない）。
    # 対戦者は試合中ずっと同じ画面に居るので、ここは強く効かせる。
    score += (both_n / max(1, len(assignments))) * 4.0
    # 2人の中点が画面中央に近いほど、試合場を捉えている
    mid = (a["cx"] + b["cx"]) / 2.0
    score += (1.0 - min(1.0, abs(mid - 0.5) / 0.4)) * 1.0
    return score


def select_player_pair(summaries, assignments, min_presence=0.10, top_k=8):
    """全トラックからペアを総当たりし、最も対戦ペアらしい2人を選ぶ。

    戻り値: (track_id_a, track_id_b, デバッグ情報) / 候補が足りなければ (None, None, 情報)
    """
    cands = [s for s in summaries.values() if s["presence"] >= min_presence]
    cands.sort(key=score_track, reverse=True)
    cands = cands[:top_k]           # 総当たりの組合せ爆発を防ぐ
    if len(cands) < 2:
        return None, None, {"reason": "候補が2人未満", "candidates": len(cands)}

    best, best_score = None, float("-inf")
    for i in range(len(cands)):
        for j in range(i + 1, len(cands)):
            sc = score_pair(cands[i], cands[j], assignments)
            if sc > best_score:
                best_score, best = sc, (cands[i], cands[j])

    if best is None or best_score == float("-inf"):
        return None, None, {"reason": "成立するペアが無い", "candidates": len(cands)}

    a, b = best
    # 画面左を選手①、右を選手②に固定（フレーム間で左右が入れ替わらないように）
    if a["cx"] > b["cx"]:
        a, b = b, a
    debug = {
        "pair_score": round(best_score, 2),
        "candidates": [
            {
                "track_id": s["track_id"],
                "score": round(score_track(s), 2),
                "presence": round(s["presence"], 2),
                "cx": round(s["cx"], 2),
                "cy": round(s["cy"], 2),
                "h": round(s["h"], 2),
                "selected": s["track_id"] in (a["track_id"], b["track_id"]),
            }
            for s in cands
        ],
    }
    return a["track_id"], b["track_id"], debug


# --- 選手ロック（見失い時の再取得）のパラメータ -----------------------
# 見失っても直前の骨格を保持するフレーム数。長く保持すると、選手が移動した後も
# 古い骨格が誰も居ない場所に残り続ける（実測: 75秒地点で空中に浮いて見えた）。
# 精度優先のため短くし、確証が無い間は出さない方針にする。
HOLD_FRAMES = 10
LOST_TOLERANCE = 4          # これを超えて見失ったら、近くの人物へ乗り換えてよい
REACQUIRE_DIST = 0.22       # 再取得を許す距離（最後に見た位置から）
REACQUIRE_SIZE_RANGE = (0.6, 1.7)


class LockedPlayer:
    """選手A/Bのスロット。担当トラックが消えたら、近くの人物へ引き継ぐ。

    スコアが少し高い別人が現れただけでは乗り換えない（LOST_TOLERANCE を超えた時だけ）。
    これにより、審判が横切った程度で選手が入れ替わることを防ぐ。
    """

    def __init__(self, role, track_id):
        self.role = role
        self.track_id = track_id
        self.miss = 0
        self.last_joints = None
        self.last_pos = None
        self.last_h = None
        self.reacquired = 0      # 何回引き継いだか（診断用）

    def take(self, det):
        self.last_joints = det["joints"]
        self.last_pos = (det["cx"], det["cy"])
        self.last_h = det["h"]
        self.miss = 0


# --- 多段解析（マルチパス）による選手固定 -----------------------------
# 方針: 速度より精度。物理的にありえない移動は絶対に採用せず、
#       妥当な相手が居ない間は「その場で保持」して別人へは飛ばない。
#       飛び移りを見つけたらその人物を除外して、何度でも解析し直す。
MAX_TRACK_PASSES = 8              # 除外しながら解析し直す最大回数
# 1フレームで動ける上限（身長の何倍か）。剣道の踏み込みは概ね5m/s（=身長の約0.3倍/フレーム）
# だが、検出枠の中心は姿勢によって揺れるため、実測でこの値まで許した方が追跡が途切れにくい。
# 32通りの総当たり比較で決定（重なり0%を保ったまま取得率が最良だった値）。
MOVE_BODY_RATIO_PER_FRAME = 0.55
# 見失っている間も上限は伸びるが、無制限に伸ばすと「40フレーム保持＝身長40倍まで許可」に
# なって別人への飛び移りを止められない。実際には見失っても同じ辺りに居るので上限を設ける。
MOVE_BODY_RATIO_MAX = 3.0         # 何フレーム見失っても、この倍率（身長比）は超えさせない
SIZE_JUMP_RANGE = (0.6, 1.7)      # 同一人物とみなせる大きさの比
# 胴体の明るさがこれ以上変わったら別人。実測: 防具の選手26〜64 / 白シャツの審判86〜225。
# 同じ人物なら照明や向きで多少変わっても50程度には収まる。
TORSO_JUMP_MAX = 50.0
WALK_MAX_HOLD = 40                # 見失ったまま探し続けてよいフレーム数


def _dist(a, b):
    return ((a["cx"] - b["cx"]) ** 2 + (a["cy"] - b["cy"]) ** 2) ** 0.5


def _torso_compatible(prev, cand):
    """胴体の明るさが大きく変わっていないか（＝服装が変わる＝別人ではないか）。

    選手選定そのものは正しくても、経路をたどる途中で本人が検出されていない瞬間に、
    近くの審判へ乗り換えてしまうことがある（実測: 45秒地点）。
    黒い防具の選手と白シャツの審判では胴体の明るさが大きく違うので、
    その差が極端なら「同じ人ではない」と判断して繋がない。
    """
    a, b = prev.get("torso_v"), cand.get("torso_v")
    if a is None or b is None:
        return True                    # 測れない場合は制限しない
    return abs(a - b) <= TORSO_JUMP_MAX


def _plausible(prev, cand, gap, max_court_move=None):
    """prev の人物が、gapフレーム後に cand の位置へ移動しうるか（同一人物として自然か）。

    判定は遠近に依らない尺度で行う:
      - 大きさの比（急に体格が変わる＝別人）
      - 実寸(m)での移動速度（試合場の四隅が指定されている場合。最も正確）
      - 身長に対する移動量の比（実寸が無い場合の代替。画面の絶対値より遥かに妥当）
    """
    if prev["h"] <= 0:
        return False
    ratio = cand["h"] / prev["h"]
    if not (SIZE_JUMP_RANGE[0] <= ratio <= SIZE_JUMP_RANGE[1]):
        return False
    if not _torso_compatible(prev, cand):
        return False
    g = max(1, gap)
    ca, cb = prev.get("court_xy"), cand.get("court_xy")
    if max_court_move and ca and cb:
        move = ((cb[0] - ca[0]) ** 2 + (cb[1] - ca[1]) ** 2) ** 0.5
        # 実寸でも同様に、見失い時間に比例して無制限に広がらないよう頭打ちにする
        if move > min(max_court_move * g, max_court_move * 25):
            return False
    ratio_limit = min(MOVE_BODY_RATIO_PER_FRAME * g, MOVE_BODY_RATIO_MAX)
    return _dist(prev, cand) <= ratio_limit * prev["h"]


SKIP_PENALTY = 0.10        # 1フレーム見送るごとの費用。小さすぎると欠測だらけ、大きすぎると無理に繋ぐ
# 選手2人は必ず別人。1人を先に決めてから他方を決める方式だと、先に決めた側が
# 誤って審判を掴んだ場合に止められない（実測: 15秒地点で2人とも審判に重なった）。
# そこで「2人の組」を1つの状態として同時に最適化する。組の費用には、
# 対戦者らしい間隔から外れることへの罰則も入れる。
PAIR_SAME_PERSON_PENALTY = 1e6    # 2人が同じ人物を指す組は事実上禁止
PAIR_DIST_IDEAL_RATIO = 1.2       # 対戦者の自然な間隔（身長比）
PAIR_DIST_WEIGHT = 0.35           # 間隔が不自然な組への罰則の重み


def _dp_walk(assignments, start_i, start_det, step, banned, reserved, max_court_move=None):
    """起点から step 方向へ、動画全体で最も無理のない経路を動的計画法で選ぶ。

    1フレームずつ「その場で一番近い人」を貪欲に選ぶと、一度の誤りが後々まで尾を引く。
    ここでは「移動量の合計＋見送った回数の罰則」が最小になる経路を、後戻りありで
    まとめて決める。局所判断ではなく全体最適なので、混雑した映像でも取り違えにくい。

    費用: 移動量÷身長（遠近に依らない尺度）＋ 見送ったフレーム数×SKIP_PENALTY
    物理的にありえない移動（_plausible が偽）はそもそも辺を張らないので選ばれない。
    """
    n = len(assignments)
    # 探索対象のフレーム列（step方向）
    order = list(range(start_i + step, n, step)) if step > 0 else list(range(start_i + step, -1, step))
    if not order:
        return {}

    # 各フレームの候補（除外済み・相手が使用中の人物は最初から外す）
    cands = {}
    for i in order:
        lst = []
        for tid, det in assignments[i].items():
            if (i, tid) in banned or reserved.get(i) == tid:
                continue
            lst.append((tid, det))
        cands[i] = lst

    # best[(i,tid)] = (最小費用, 直前ノード)
    best: dict = {}
    # 起点からの辺を張る
    for i in order[:WALK_MAX_HOLD]:
        gap = abs(i - start_i)
        for tid, det in cands.get(i, []):
            if not _plausible(start_det, det, gap, max_court_move):
                continue
            c = _dist(start_det, det) / max(1e-6, start_det["h"]) + SKIP_PENALTY * (gap - 1)
            key = (i, tid)
            if key not in best or c < best[key][0]:
                best[key] = (c, None)

    # 順に緩和していく
    for idx, i in enumerate(order):
        for tid, det in cands.get(i, []):
            cur = best.get((i, tid))
            if cur is None:
                continue
            base = cur[0]
            for j in order[idx + 1: idx + 1 + WALK_MAX_HOLD]:
                gap = abs(j - i)
                for tid2, det2 in cands.get(j, []):
                    if not _plausible(det, det2, gap, max_court_move):
                        continue
                    c = base + _dist(det, det2) / max(1e-6, det["h"]) + SKIP_PENALTY * (gap - 1)
                    key = (j, tid2)
                    if key not in best or c < best[key][0]:
                        best[key] = (c, (i, tid))

    if not best:
        return {}
    # 最も遠くまで到達した経路のうち費用が最小のものを採用（＝取りこぼしが少なく無理もない）
    far = max(abs(i - start_i) for (i, _) in best)
    ends = [k for k in best if abs(k[0] - start_i) >= far * 0.9]
    end = min(ends, key=lambda k: best[k][0] / max(1, abs(k[0] - start_i)))

    out = {}
    node = end
    while node is not None:
        i, tid = node
        out[i] = (tid, assignments[i][tid])
        node = best[node][1]
    return out


DUP_PERSON_RATIO = 0.35   # 身長比でこれ未満しか離れていない2つの検出は「同じ人」とみなす
DUP_CENTER_DIST = 0.06    # 出力する骨格どうしが、この距離より近ければ同じ人に重なっている


# 骨格が出せなかったフレームの理由コード。
# 黙って空白にすると「解析が失敗した」のか「そもそも見えていない」のか区別できない。
# 剣道では鍔迫り合いで重なる場面こそ重要なので、理由を明示して伝える。
STATUS_TRACKED = "tracked"            # 骨格あり
STATUS_CLINCH = "clinch"              # 相手と密着して重なり、見えない（鍔迫り合い等）
STATUS_OCCLUDED = "occluded"          # 審判など他の人に隠れて見えない
STATUS_OUT_OF_VIEW = "out_of_view"    # 画面の外／解析範囲の外に出た
STATUS_UNDETECTED = "undetected"      # 映ってはいるはずだが検出できなかった
STATUS_UNKNOWN = "unknown"            # 判定材料が無い（開始前など）

OCCLUDER_NEAR_RATIO = 1.2   # 最後に見た位置からこの距離（身長比）以内に居れば「隠している人」の候補
EDGE_MARGIN = 0.06          # 画面端からこの範囲は「画面外へ出た」とみなす


def _classify_missing(last_pos, last_h, frame_assign, other_det):
    """骨格が出せなかった理由を推定する。

    last_pos: その選手を最後に見た位置 / last_h: そのときの体の大きさ
    frame_assign: そのフレームの {track_id: 検出}
    other_det: 相手選手がこのフレームで掴んでいる検出（無ければ None）
    """
    if last_pos is None or not last_h:
        return STATUS_UNKNOWN
    x, y = last_pos
    if x < EDGE_MARGIN or x > 1.0 - EDGE_MARGIN or y < EDGE_MARGIN or y > 1.0 - EDGE_MARGIN:
        return STATUS_OUT_OF_VIEW

    near_limit = OCCLUDER_NEAR_RATIO * last_h
    # 相手選手が最後に見た位置のすぐそばに居る＝重なって隠れている（鍔迫り合い）
    if other_det is not None:
        d = ((other_det["cx"] - x) ** 2 + (other_det["cy"] - y) ** 2) ** 0.5
        if d <= near_limit:
            return STATUS_CLINCH

    # 近くに別の人物（審判・観客など）が居る＝その人の陰に入っている
    for det in frame_assign.values():
        if other_det is not None and det is other_det:
            continue
        d = ((det["cx"] - x) ** 2 + (det["cy"] - y) ** 2) ** 0.5
        if d <= near_limit:
            return STATUS_OCCLUDED

    return STATUS_UNDETECTED


def _joints_center(joints):
    """骨格の中心（腰）を返す。取れなければ肩、それも無ければ None。"""
    if not joints:
        return None
    for a, b in (("left_hip", "right_hip"), ("left_shoulder", "right_shoulder")):
        pa, pb = joints.get(a), joints.get(b)
        if pa and pb:
            return ((pa["x"] + pb["x"]) / 2.0, (pa["y"] + pb["y"]) / 2.0)
    return None


def _center_close(a, b):
    return ((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2) ** 0.5 < DUP_CENTER_DIST


def _same_person(da, db):
    """2つの検出が、実質同じ人物を指しているか（同一人物が二重に検出される場合がある）。

    IDの一致だけでは判定できない。混雑した映像では1人の人物に対して
    別々のIDの検出枠が同時に立つことがあり、その両方を選手A/Bに割り当てると
    「2人分の骨格が同じ人に重なる」という誤りになる（実測: 90秒地点）。
    """
    mean_h = (da["h"] + db["h"]) / 2.0
    if mean_h <= 0:
        return True
    return _dist(da, db) / mean_h < DUP_PERSON_RATIO


def _pair_cost(da, db):
    """2人を「対戦している組」として見たときの不自然さ。小さいほど自然。"""
    if _same_person(da, db):
        return PAIR_SAME_PERSON_PENALTY
    mean_h = (da["h"] + db["h"]) / 2.0
    if mean_h <= 0:
        return PAIR_SAME_PERSON_PENALTY
    gap_ratio = _dist(da, db) / mean_h
    # 近すぎ（＝同一人物の二重検出）も、離れすぎ（＝別の試合の人）も不自然
    return abs(gap_ratio - PAIR_DIST_IDEAL_RATIO) * PAIR_DIST_WEIGHT


def _dp_walk_pair(assignments, start_i, det_a, det_b, step, banned, max_court_move=None):
    """2人を「組」のまま同時に最適化して、start_i から step 方向へ辿る。

    片方ずつ順に決めると、先に決めた側が審判を掴んだ時に他方も引きずられる
    （実測: 15秒地点で2人とも審判に重なる／90秒地点で2人が同一人物に重なる）。
    ここでは「(Aの人物, Bの人物)」の組を1つの状態とし、
      移動費用(A) + 移動費用(B) + 組としての不自然さ + 見送り罰則
    の合計が最小になる経路をまとめて選ぶ。2人が同じ人物になる組は費用が極大なので
    構造的に発生しない。
    """
    n = len(assignments)
    order = list(range(start_i + step, n, step)) if step > 0 else list(range(start_i + step, -1, step))
    if not order:
        return {}, {}

    cands = {}
    for i in order:
        cands[i] = [(tid, det) for tid, det in assignments[i].items() if (i, tid) not in banned]

    # best[(i, ta, tb)] = (費用, 直前キー)
    best: dict = {}

    def relax(from_key, from_a, from_b, from_i):
        base = best[from_key][0] if from_key is not None else 0.0
        idx = order.index(from_i) if from_i in order else -1
        for j in order[idx + 1: idx + 1 + WALK_MAX_HOLD]:
            gap = abs(j - from_i)
            lst = cands.get(j, [])
            for ta, dka in lst:
                if not _plausible(from_a, dka, gap, max_court_move):
                    continue
                ca = _dist(from_a, dka) / max(1e-6, from_a["h"])
                for tb, dkb in lst:
                    if tb == ta:
                        continue
                    if not _plausible(from_b, dkb, gap, max_court_move):
                        continue
                    c = (base + ca + _dist(from_b, dkb) / max(1e-6, from_b["h"])
                         + _pair_cost(dka, dkb) + SKIP_PENALTY * (gap - 1) * 2)
                    key = (j, ta, tb)
                    if key not in best or c < best[key][0]:
                        best[key] = (c, from_key)

    # 起点からの辺
    for j in order[:WALK_MAX_HOLD]:
        gap = abs(j - start_i)
        lst = cands.get(j, [])
        for ta, dka in lst:
            if not _plausible(det_a, dka, gap, max_court_move):
                continue
            ca = _dist(det_a, dka) / max(1e-6, det_a["h"])
            for tb, dkb in lst:
                if tb == ta:
                    continue
                if not _plausible(det_b, dkb, gap, max_court_move):
                    continue
                c = (ca + _dist(det_b, dkb) / max(1e-6, det_b["h"])
                     + _pair_cost(dka, dkb) + SKIP_PENALTY * (gap - 1) * 2)
                key = (j, ta, tb)
                if key not in best or c < best[key][0]:
                    best[key] = (c, None)

    # 順に緩和
    for idx, i in enumerate(order):
        for ta, dka in cands.get(i, []):
            for tb, dkb in cands.get(i, []):
                if tb == ta:
                    continue
                key = (i, ta, tb)
                if key not in best:
                    continue
                relax(key, dka, dkb, i)

    if not best:
        return {}, {}
    far = max(abs(k[0] - start_i) for k in best)
    ends = [k for k in best if abs(k[0] - start_i) >= far * 0.9]
    end = min(ends, key=lambda k: best[k][0] / max(1, abs(k[0] - start_i)))

    out_a, out_b = {}, {}
    node = end
    while node is not None:
        i, ta, tb = node
        out_a[i] = (ta, assignments[i][ta])
        out_b[i] = (tb, assignments[i][tb])
        node = best[node][1]
    return out_a, out_b


def _walk(assignments, start_i, start_det, step, banned, reserved, max_court_move=None):
    """start_i から step 方向（+1=未来 / -1=過去）へ、妥当な人物だけを繋ぐ。

    妥当な相手が居ないフレームは「保持」して飛ばさない（別人に移らないため）。
    banned に入っている (フレーム, トラックID) は候補から外す（＝飛び移り先の除外）。
    """
    out = {}
    prev = start_det
    last_i = start_i
    i = start_i + step
    n = len(assignments)
    while 0 <= i < n:
        gap = abs(i - last_i)
        if gap > WALK_MAX_HOLD:
            break                     # 長く見失ったら、無理に繋がず打ち切る
        best, best_d = None, None
        for tid, det in assignments[i].items():
            if (i, tid) in banned:
                continue
            if reserved.get(i) == tid:
                continue              # 相手選手が使っている人物は奪わない
            if not _plausible(prev, det, gap, max_court_move):
                continue
            d = _dist(prev, det)
            if best_d is None or d < best_d:
                best_d, best = d, (tid, det)
        if best is not None:
            out[i] = best
            prev = best[1]
            last_i = i
        i += step
    return out


SEED_WINDOW = 100                 # 起点を置く間隔（フレーム）。10fpsなら約10秒ごと


def _seed_score(da, db):
    """その フレームを起点にする価値。姿勢の確からしさと体格の揃い具合で見る。"""
    hi, lo = max(da["h"], db["h"]), min(da["h"], db["h"])
    return (da.get("kconf", 0) + db.get("kconf", 0)) + (lo / hi if hi > 0 else 0)


def _seed_frames(assignments, id_a, id_b, window=SEED_WINDOW):
    """起点を動画全体に分散して複数選ぶ。

    起点が1つだけだと、そこから遠い時間帯ほど長く遡ることになり誤差が積み上がる
    （実測: 起点49.7秒に対し、冒頭付近で飛びが多発）。一定間隔ごとに
    「2人が同時に写る最も確かなフレーム」を起点にすれば、どの時刻も近くの起点から
    短い距離で辿れる。精度優先のため計算量は増えるが、そのぶん確実になる。
    """
    seeds = []
    n = len(assignments)
    for w0 in range(0, n, window):
        best, best_sc = None, None
        for i in range(w0, min(n, w0 + window)):
            fr = assignments[i]
            da, db = fr.get(id_a), fr.get(id_b)
            if da is None or db is None:
                continue
            sc = _seed_score(da, db)
            if best_sc is None or sc > best_sc:
                best_sc, best = sc, i
        if best is not None:
            seeds.append(best)
    return seeds


def _seed_frame(assignments, id_a, id_b):
    """2人が同時に写っていて、かつ検出が安定しているフレームを起点に選ぶ。"""
    best, best_score = None, None
    for i, fr in enumerate(assignments):
        da, db = fr.get(id_a), fr.get(id_b)
        if da is None or db is None:
            continue
        sc = _seed_score(da, db)
        if best_score is None or sc > best_score:
            best_score, best = sc, i
    return best


def track_players_multipass(assignments, id_a, id_b, max_court_move=None):
    """2人を、飛び移りを許さずに動画全体へ広げる（多段解析）。

    1) 2人が同時に写る最も確かなフレームを起点にする
    2) そこから未来・過去の両方向へ、物理的に妥当な人物だけを繋いでいく
    3) 2人が同じ人物を掴んでいたら、その人物を除外して解析し直す
    4) 変化がなくなるまで繰り返す

    戻り値: ({frame: det} のA/B、診断情報)
    """
    seeds = _seed_frames(assignments, id_a, id_b)
    if not seeds:
        return None, None, {"reason": "2人が同時に写るフレームが無い"}

    banned: set = set()
    passes = 0
    traj_a = traj_b = None
    for passes in range(1, MAX_TRACK_PASSES + 1):
        # 各起点から前後へ辿り、フレームごとに「最も近い起点の結果」を採用する。
        # 遡る距離が短いほど誤りが入りにくいので、近い起点を優先するのが最も確か。
        best_src: dict[int, dict[str, int]] = {}   # frame -> {role: 起点からの距離}
        traj_a, traj_b = {}, {}

        for seed in seeds:
            det_a = assignments[seed].get(id_a)
            det_b = assignments[seed].get(id_b)
            if det_a is None or det_b is None:
                continue

            # 2人を「組」のまま同時に最適化する。
            # 片方ずつ決めると、先に決めた側が審判を掴んだときに他方も引きずられ、
            # 2人分の骨格が同じ人物に重なる／両方が審判に乗る、という誤りが出る（実測）。
            # 組で確定できるのは両者が同時に検出されたフレームだけになるが、
            # 確証のないフレームは出力しない方が、誤った骨格を見せるより有用と判断する。
            a_seg = {seed: (id_a, det_a)}
            b_seg = {seed: (id_b, det_b)}
            pair_confirmed = {seed}      # 組として同時に確定できたフレーム（信頼度が高い）
            for step in (+1, -1):
                sa, sb = _dp_walk_pair(assignments, seed, det_a, det_b, step, banned, max_court_move)
                a_seg.update(sa)
                b_seg.update(sb)
                pair_confirmed |= set(sa)

            # 組で確定できるのは両者が同時に検出されたフレームだけ。
            # 片方しか写らないフレーム（相手が遮蔽された等）は単独の経路探索で補う。
            # ただし相手が使っている人物は避け、最後に重複を必ず取り除く（下の照合）。
            for step in (+1, -1):
                for role, seg, other in (("A", a_seg, b_seg), ("B", b_seg, a_seg)):
                    base = det_a if role == "A" else det_b
                    solo = _dp_walk(assignments, seed, base, step, banned,
                                    {i: t for i, (t, _) in other.items()}, max_court_move)
                    for i, hit in solo.items():
                        if i not in seg:
                            seg[i] = hit

            # 同じフレームで2人が同一人物を指していたら、片方を取り消す。
            # 「誤った骨格を見せる」より「その分は出さない」方が有用なため。
            for i in list(a_seg):
                if i in b_seg and _same_person(a_seg[i][1], b_seg[i][1]):
                    if i in pair_confirmed:
                        continue          # 組で確定済みなら本来重複しない（保険）
                    a_seg.pop(i, None)    # 単独補完どうしの衝突は、両方消して誤りを残さない
                    b_seg.pop(i, None)

            for role, seg, traj in (("A", a_seg, traj_a), ("B", b_seg, traj_b)):
                for i, hit in seg.items():
                    d = abs(i - seed)
                    cur = best_src.setdefault(i, {}).get(role)
                    if cur is None or d < cur:
                        best_src[i][role] = d
                        traj[i] = hit

        bad = set()
        # (1) 同じ人物を2人が掴んでいたら、その人物を除外してやり直す
        for i, (ta, _) in traj_a.items():
            tb = traj_b.get(i, (None, None))[0]
            if tb is not None and tb == ta:
                bad.add((i, ta))
        # (2) 出来上がった軌跡を見直し、不自然に飛んでいる箇所があれば
        #     「飛んだ先の人物」を除外して解析し直す（利用者の要望どおりの挙動）
        for traj in (traj_a, traj_b):
            keys = sorted(traj)
            for k in range(1, len(keys)):
                i_prev, i_cur = keys[k - 1], keys[k]
                _, dp = traj[i_prev]
                tc, dc = traj[i_cur]
                if not _plausible(dp, dc, i_cur - i_prev, max_court_move):
                    bad.add((i_cur, tc))
        if not bad or bad <= banned:
            break
        banned |= bad

    # --- 最終検査: 全フレームで「2人が同じ人物を指していない」ことを保証する ---
    # 複数の起点の結果を統合した後にも衝突は起こりうるので、ここで必ず取り除く。
    # 誤った骨格を見せるより、そのフレームを出さない方が有用という判断。
    dropped = 0
    if traj_a and traj_b:
        for i in list(traj_a):
            if i in traj_b and _same_person(traj_a[i][1], traj_b[i][1]):
                traj_a.pop(i, None)
                traj_b.pop(i, None)
                dropped += 1

    info = {
        "conflicts_dropped": dropped,
        "seeds": len(seeds),
        "seed_frames": seeds[:12],
        "passes": passes,
        "banned": len(banned),
        "coverage_a": round(len(traj_a) / max(1, len(assignments)), 3) if traj_a else 0,
        "coverage_b": round(len(traj_b) / max(1, len(assignments)), 3) if traj_b else 0,
    }
    return traj_a, traj_b, info


def extend_backward(assignments, id_a, id_b, max_court_move=None):
    """選ばれた2人を、トラックが始まる前の時間へ遡って延長する。

    ペア選定は動画全体を見て「最も対戦ペアらしい2つのトラック」を選ぶが、
    そのトラック自体は途中から始まっていることが多い（試合開始で動きが激しくなり、
    そこで新しいIDが振られるため）。開始前の区間は、スロットが「最後に見た位置」を
    持たないので前向きの再取得も働かず、丸ごと欠測になる（実測: 冒頭50秒が欠落）。

    そこで、各トラックの最初の観測から時間を逆向きにたどり、直前フレームで
    最も近い（かつ大きさと実寸移動量が矛盾しない）人物を繋いでいく。
    戻り値: {frame_index: {role: 検出}} の補完データ。
    """
    filled: dict[int, dict] = {}
    for role, tid in (("A", id_a), ("B", id_b)):
        if tid is None:
            continue
        # このトラックが最初に現れるフレーム
        start = next((i for i, fr in enumerate(assignments) if tid in fr), None)
        if start is None or start == 0:
            continue
        cur = assignments[start][tid]
        pos = (cur["cx"], cur["cy"])
        size = cur["h"]
        court = cur.get("court_xy")
        used_by_other = None
        for i in range(start - 1, -1, -1):
            fr = assignments[i]
            # 相手スロットが同じフレームで使っている人物は奪わない
            other_tid = id_b if role == "A" else id_a
            taken = {other_tid}
            best, best_d = None, REACQUIRE_DIST
            for t2, det in fr.items():
                if t2 in taken:
                    continue
                ratio = det["h"] / size if size else 0.0
                if not (REACQUIRE_SIZE_RANGE[0] <= ratio <= REACQUIRE_SIZE_RANGE[1]):
                    continue
                cw = det.get("court_xy")
                if max_court_move and cw and court:
                    move = ((cw[0] - court[0]) ** 2 + (cw[1] - court[1]) ** 2) ** 0.5
                    if move > max_court_move:
                        continue
                d = ((det["cx"] - pos[0]) ** 2 + (det["cy"] - pos[1]) ** 2) ** 0.5
                if d < best_d:
                    best_d, best = d, det
            if best is None:
                break                      # 遡れなくなったら打ち切り（無理に繋がない）
            filled.setdefault(i, {})[role] = best
            pos = (best["cx"], best["cy"])
            size = best["h"]
            if best.get("court_xy"):
                court = best["court_xy"]
    return filled


def emit_frames(assignments, id_a, id_b, max_court_move=None):
    """固定した2人のトラックIDから、フレームごとの骨格を出力する。

    IDで引くのでフレームごとに人物が入れ替わらない。担当トラックが途切れた場合は、
    LOST_TOLERANCE を超えてから、最後に見た位置の近くにいる同程度の大きさの人物へ
    引き継ぐ（相手スロットが使っている人物は奪わない）。
    """
    # --- 多段解析で、飛び移りを許さずに2人を動画全体へ広げる（精度優先）---
    traj_a, traj_b, mp_info = track_players_multipass(assignments, id_a, id_b, max_court_move)
    if traj_a is not None:
        out = []
        last = {"A": None, "B": None}
        last_pos = {"A": None, "B": None}
        last_h = {"A": None, "B": None}
        miss = {"A": 0, "B": 0}
        for i in range(len(assignments)):
            emitted = {}
            cur_det = {"A": None, "B": None}
            for role, traj in (("A", traj_a), ("B", traj_b)):
                hit = traj.get(i) if traj else None
                if hit is not None:
                    last[role] = hit[1]["joints"]
                    last_pos[role] = (hit[1]["cx"], hit[1]["cy"])
                    last_h[role] = hit[1]["h"]
                    cur_det[role] = hit[1]
                    miss[role] = 0
                else:
                    miss[role] += 1
                if last[role] is not None and miss[role] <= HOLD_FRAMES:
                    emitted[role] = (last[role], miss[role])

            # 見失い中は直前の骨格を保持するが、その保持した骨格が相手と同じ人物に
            # 重なってしまうことがある。その場合は「保持している側」を出さない
            # （新しく検出できている側を優先し、誤った重なりを見せない）。
            if "A" in emitted and "B" in emitted:
                ja, ma = emitted["A"]
                jb, mb = emitted["B"]
                da = _joints_center(ja)
                db = _joints_center(jb)
                if da and db and _center_close(da, db):
                    drop = "A" if ma >= mb else "B"
                    if ma > 0 or mb > 0:      # どちらかが保持中のときだけ落とす
                        emitted.pop(drop, None)

            # 骨格を出せなかった選手について、その理由を残す
            status = {}
            for ri, role in enumerate(("A", "B")):
                if role in emitted:
                    status[role] = STATUS_TRACKED
                else:
                    other = "B" if role == "A" else "A"
                    status[role] = _classify_missing(
                        last_pos[role], last_h[role], assignments[i], cur_det[other]
                    )

            poses = [emitted[r][0] for r in ("A", "B") if r in emitted]
            frame_out = {**poses[0], "poses": poses} if poses else {"poses": []}
            # 選手①=A / 選手②=B の順で、各フレームの状態を並べる
            frame_out["status"] = [status["A"], status["B"]]
            out.append(frame_out)
        return out, {"multipass": mp_info, "reacquired_a": 0, "reacquired_b": 0}

    # 多段解析が使えない場合（2人が同時に写らない等）は従来の逐次追跡にフォールバック
    slots = [LockedPlayer("A", id_a), LockedPlayer("B", id_b)]
    # 選ばれたトラックが始まる前の区間を、時間を遡って埋める
    back = extend_backward(assignments, id_a, id_b, max_court_move=max_court_move)
    out = []
    for fi, fr in enumerate(assignments):
        # 1) まず担当トラックがこのフレームに居るかを見る
        for sl in slots:
            det = fr.get(sl.track_id)
            if det is None:
                # 担当トラックが始まる前なら、遡って繋いだ人物を使う
                det = back.get(fi, {}).get(sl.role)
            if det is not None:
                sl.take(det)
            else:
                sl.miss += 1

        # 2) 長く見失っているスロットだけ、近くの人物へ引き継ぐ
        taken = {sl.track_id for sl in slots if sl.miss == 0}
        for sl in slots:
            if sl.miss <= LOST_TOLERANCE or sl.last_pos is None:
                continue
            best, best_d = None, REACQUIRE_DIST
            for tid, det in fr.items():
                if tid in taken:
                    continue  # 相手スロットが使っている人物は奪わない
                ratio = det["h"] / sl.last_h if sl.last_h else 0.0
                if not (REACQUIRE_SIZE_RANGE[0] <= ratio <= REACQUIRE_SIZE_RANGE[1]):
                    continue
                d = ((det["cx"] - sl.last_pos[0]) ** 2 + (det["cy"] - sl.last_pos[1]) ** 2) ** 0.5
                if d < best_d:
                    best_d, best = d, (tid, det)
            if best is not None:
                sl.track_id = best[0]
                sl.reacquired += 1
                sl.take(best[1])
                taken.add(best[0])

        # 3) 出力（見失い中は直前の骨格を HOLD_FRAMES まで保持）
        poses = []
        for sl in slots:
            if sl.miss == 0:
                poses.append(sl.last_joints)
            elif sl.miss <= HOLD_FRAMES and sl.last_joints is not None:
                poses.append(sl.last_joints)
        out.append({**poses[0], "poses": poses} if poses else {"poses": []})

    return out, {"reacquired_a": slots[0].reacquired, "reacquired_b": slots[1].reacquired}
