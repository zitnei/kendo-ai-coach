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
# 実測（正しく追えている区間）では 1コマあたりの移動は中央値0.028・95%点0.14体高で、
# 物理的な上限（5m/s ÷ 身長1.7m ＝ 0.29体高/コマ）とも整合する。
# 以前の0.55は緩すぎて、隣の人物へ飛び移るのを止められなかった。
MOVE_BODY_RATIO_PER_FRAME = 0.30
# 見失っている間も上限は伸びるが、無制限に伸ばすと「40フレーム保持＝身長40倍まで許可」に
# なって別人への飛び移りを止められない。実際には見失っても同じ辺りに居るので上限を設ける。
# 見失っている間も上限は伸びるが、伸ばしすぎると別人へ移ってしまう。
# 実測では2秒以上見失っても選手は体高の0.3倍程度しか動いていない（鍔迫り合いのため）。
# 見失っている間も上限は伸びるが、伸ばしすぎると別人へ移ってしまう。
# 総当たりで比較し、冒頭の誤検知が消えて表示も途切れない値を選んだ。
MOVE_BODY_RATIO_MAX = 1.0         # 何コマ見失っても、この倍率（骨格の肩〜足首比）は超えさせない
# 同一人物とみなせる大きさの比。骨格（肩〜足首）で測ると実測は1%点0.78/99%点1.24と安定する。
# 検出枠の高さで測っていたときは0.38〜2.74まで振れ、同一人物を別人と誤判定していた。
SIZE_JUMP_RANGE = (0.70, 1.45)
# 胴体の明るさがこれ以上変わったら別人。実測: 防具の選手26〜64 / 白シャツの審判86〜225。
# 同じ人物なら照明や向きで多少変わっても50程度には収まる。
TORSO_JUMP_MAX = 50.0
WALK_MAX_HOLD = 40                # 見失ったまま探し続けてよいフレーム数


def _dist(a, b):
    return ((a["cx"] - b["cx"]) ** 2 + (a["cy"] - b["cy"]) ** 2) ** 0.5


# 肩〜腰の長さから肩〜足首の長さを見積もる係数（実測の中央値2.44、四分位2.37〜2.52）
HIP_TO_FULL = 2.44


def _pose_metrics(det):
    """位置と大きさを、検出枠ではなく骨格から測る。

    検出枠は竹刀・防具・見切れで形が変わり、実測では1コマで高さが2倍になることもある。
    それを「別人になった」と誤判定して追跡が切れていた。骨格の腰の中点と
    肩〜足首の長さは姿勢が変わっても安定しているので、こちらを使う。
    測れない場合は None を返し、呼び出し側が検出枠での判定に戻る。
    """
    cached = det.get("_pm")
    if cached is not None:
        return cached
    j = det.get("joints") or {}
    result = None
    lh, rh = j.get("left_hip"), j.get("right_hip")
    ls, rs = j.get("left_shoulder"), j.get("right_shoulder")
    la, ra = j.get("left_ankle"), j.get("right_ankle")
    vis = lambda p: p and p.get("visibility", 0.0) > 0.3
    if vis(lh) and vis(rh) and (vis(ls) or vis(rs)):
        cx = (lh["x"] + rh["x"]) / 2.0
        cy = (lh["y"] + rh["y"]) / 2.0
        sy = [p["y"] for p in (ls, rs) if vis(p)]
        ay = [p["y"] for p in (la, ra) if vis(p)]
        # 測り方は必ず記録し、違う測り方どうしを比べないようにする。
        # 足首が見えるコマと見えないコマで別の尺度を混ぜると、同じ人物が
        # 1コマで1.8倍になったように見えて追跡が切れる（実測: 3.0秒）。
        if sy and ay:
            scale, kind = abs(sum(ay) / len(ay) - sum(sy) / len(sy)), "ankle"
        else:
            # 足首が見えないときは肩〜腰で測り、実測の比（中央値2.44）で
            # 肩〜足首の長さに換算する。移動量の基準を同じ単位に揃えるため。
            scale, kind = abs(cy - sum(sy) / len(sy)) * HIP_TO_FULL, "hip"
        if scale > 1e-3:
            result = (cx, cy, scale, kind)
    det["_pm"] = result if result is not None else False
    return result


def _move_metrics(prev, cand):
    """2つの検出の (移動距離, 大きさの比, 基準の大きさ) を返す。骨格が使えればそちらで測る。

    位置は骨格の腰が取れれば常にそちらを使う。大きさの比だけは、同じ測り方
    （肩〜足首どうし／肩〜腰どうし）が揃ったときにしか骨格の値を使わない。
    """
    pa, pb = _pose_metrics(prev), _pose_metrics(cand)
    if pa and pb:
        dist = ((pa[0] - pb[0]) ** 2 + (pa[1] - pb[1]) ** 2) ** 0.5
        if pa[3] == pb[3]:
            return dist, pb[2] / pa[2], pa[2]
        # 測り方が違うので、大きさの比は検出枠で見る（位置は骨格のまま）
        return dist, cand["h"] / max(prev["h"], 1e-6), pa[2]
    return _dist(prev, cand), cand["h"] / max(prev["h"], 1e-6), prev["h"] * 0.75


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
    dist, ratio, scale = _move_metrics(prev, cand)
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
    return dist <= ratio_limit * scale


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


# 骨格が重なってもよいのは、当事者2人が手前で大きく写って組み合っている場面だけ。
# 実測: 試合の当事者は検出枠の高さが0.25〜0.6、奥の別の組は0.1〜0.25。
CLINCH_MIN_HEIGHT = 0.25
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
STATUS_INTERPOLATED = "interpolated"  # 重なりで検出できず、前後の実位置から推定して表示
STATUS_NOT_FILMED = "not_filmed"      # 選手が画角に入っていない（カメラを外した等・評価対象外）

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

    # --- 解析対象区間の判定 ---
    # カメラを下ろした後や、試合の切れ目で選手が画角から外れている区間まで
    # 分母に含めると、解析の精度が実態より低く見える。
    # 「どちらの選手も一度も捉えられていない」前後の区間を対象外にする。
    if traj_a is not None and traj_b is not None:
        seen = sorted(set(traj_a) | set(traj_b))
        if seen:
            mp_range = (seen[0], seen[-1])
        else:
            mp_range = None
    else:
        mp_range = None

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
        # 解析対象とする区間（この外側は、選手が画角に入っていない＝評価に含めない）
        "analysis_range": list(mp_range) if mp_range else None,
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


# ①②の担当が入れ替わったと判断する基準（体高比）。実測では入れ替わりで 1.9 対 0.1 と
# はっきり差が出るので、通常の踏み込み（体高の0.3程度）を誤検出しない値にしてある。
LABEL_SWAP_MARGIN = 0.35
LABEL_SWAP_GAP_MAX = 3


# --- 動画全体を一度に見て2人を決める（起点に依存しない追跡）-------------
#
# 起点から前後へ辿る方式は、起点から遠い区間ほど誤りが積み重なる。実測では
# 起点が3つ（49.7秒付近）しか取れず、カバー率は選手① 52.8% / 選手② 30.8% で、
# 65.5秒では画面右奥の別試合の選手に乗り移っていた。
# ここでは全フレームの候補を並べ、最も無理のない組み合わせを一度に選ぶ。

# 面（防具）をつけた人物とみなす条件。実測: 選手の胴体は暗く(26〜74)、
# 白シャツの審判・観客は明るい(150〜235)。顔の肌色率は、面をつけていれば低い。
MEN_TORSO_MAX = 110.0
MEN_SKIN_MAX = 0.15      # 実測: 面をつけた選手は0.00〜0.07、素顔の審判は0.31以上
# 面での絞り込みが使えるのは、絞った後も2人そろうフレームが十分あるときだけ。
# 面をつけない稽古（素振り・形）の動画では絞らずに従来どおり扱う。
MEN_FILTER_MIN_RATIO = 0.20
PAIR_DIST_MAX = 0.42       # 対戦している2人の画面上の距離の上限（実測95%点 0.371）
PAIR_SIZE_MIN = 0.5        # 同じ試合の2人なら、大きさ（＝カメラからの距離）がそろう
GLOBAL_SKIP_PENALTY = 0.05
SINGLE_FILL_WINDOW = 15    # 単独補完で前後を探す範囲（フレーム）


# ---- 人が直した骨格から学んだ「選手らしさ」（tools/learn_tracking.py が作る） ----
# 学んだものが無ければ使わない（下の _is_men の決まりだけで動く）。
PLAYER_MODEL = None        # {"features": [...], "mean": [...], "std": [...], "w": [...], "b": 0.0}
PLAYER_PROB_MIN = 0.5      # これ以上「選手らしい」人だけを候補にする
PLAYER_PROB_WEIGHT = 1.0   # 2人組を選ぶときに「選手らしさ」をどれだけ効かせるか

PLAYER_FEATURES = ("h", "h_rel", "cx", "cy", "center_dist", "torso_v", "torso_none", "skin", "skin_none",
                   "kconf", "wrist", "bare", "aspect", "joints_seen", "rank")


def player_features(det, hmax, rank):
    """選手らしさを決める材料。学ぶときと使うときで同じものを使う。"""
    tv, sk = det.get("torso_v"), det.get("skin")
    bb = det.get("bbox") or (0, 0, 0, 0)
    w = max(0.0, bb[2] - bb[0])
    js = det.get("joints") or {}
    seen = sum(1 for j in js.values() if j and (j.get("visibility") or 0) > 0.3)
    return {
        "h": det.get("h", 0.0),
        "h_rel": det.get("h", 0.0) / max(hmax, 1e-6),
        "cx": det.get("cx", 0.5),
        "cy": det.get("cy", 0.5),
        "center_dist": det.get("center_dist", 0.0),
        "torso_v": (tv if tv is not None else 100.0) / 255.0,
        "torso_none": 1.0 if tv is None else 0.0,
        "skin": sk if sk is not None else 0.0,
        "skin_none": 1.0 if sk is None else 0.0,
        "kconf": det.get("kconf") or 0.0,
        "wrist": det.get("wrist") or 0.0,
        "bare": 1.0 if det.get("bare") else 0.0,
        "aspect": w / max(det.get("h", 0.0), 1e-6),
        "joints_seen": seen / 13.0,
        "rank": min(rank, 6) / 6.0,
    }


def player_prob(det, hmax, rank, model=None):
    import math
    m = model or PLAYER_MODEL
    f = player_features(det, hmax, rank)
    z = m["b"]
    for k, mu, sd, w in zip(m["features"], m["mean"], m["std"], m["w"]):
        z += w * (f.get(k, 0.0) - mu) / (sd or 1.0)
    return 1.0 / (1.0 + math.exp(-max(-30.0, min(30.0, z))))


def _mark_player_prob(frame_dets):
    """そのコマの全員に「選手らしさ」を付ける（学んだものがあるときだけ）。"""
    if not PLAYER_MODEL or not frame_dets:
        return
    hmax = max(d["h"] for d in frame_dets)
    for r, d in enumerate(sorted(frame_dets, key=lambda d: -d["h"])):
        d["_pp"] = player_prob(d, hmax, r)


def _is_men(det):
    """面（防具）をつけている人物か。審判・観客を解析対象から外すための判定。

    「胴体が暗い（防具）」かつ「顔が見えていない（面）」の両方を求める。

    【試したが失敗した案】明るさの条件を外し、顔の肌色だけで判定する。
    白い袴・上着の選手が明るさで落とされる動画があるため良さそうに見えたが、
    実測では審判・観客が候補に残り、追跡が細切れになって取得率が
    39.7% → 3.0% まで悪化した。明るさの条件は妨害者を減らす役割を担っている。
    """
    if PLAYER_MODEL and "_pp" in det:
        return det["_pp"] >= PLAYER_PROB_MIN
    tv = det.get("torso_v")
    skin = det.get("skin")
    if tv is None or tv >= MEN_TORSO_MAX:
        return False
    return skin is None or skin < MEN_SKIN_MAX


def _valid_pair(a, b):
    """この2人が「対戦している当事者」としてあり得るか。

    相手が検出できていないフレームで無理にペアを作らせると、遠くの別試合の
    選手を掴んでしまう（実測: 65.5秒）。距離と大きさで足切りする。
    """
    if _dist(a, b) > PAIR_DIST_MAX:
        return False
    ha, hb = a["h"], b["h"]
    return min(ha, hb) / max(ha, hb, 1e-6) >= PAIR_SIZE_MIN


def _pair_emission(a, b, hmax):
    """そのフレームで (a,b) を選手2人とみなす無理さ。小さいほど良い。"""
    cost = (1.0 - a["h"] / hmax) + (1.0 - b["h"] / hmax)   # 手前の2人ほど当事者らしい
    d = _dist(a, b)
    if d > PAIR_DIST_MAX:
        cost += (d - PAIR_DIST_MAX) * 10.0
    ratio = min(a["h"], b["h"]) / max(a["h"], b["h"], 1e-6)
    cost += (1.0 - ratio) * 2.0
    if PLAYER_MODEL and "_pp" in a and "_pp" in b:
        import math
        cost += PLAYER_PROB_WEIGHT * (-math.log(max(a["_pp"], 1e-4)) - math.log(max(b["_pp"], 1e-4)))
    return cost


# 見た目（胴体の色の分布）がどれだけ違えば別人とみなすかの重み。0 なら使わない。
# 鍔迫り合いで重なったあと、位置と大きさだけでは P1・P2 が入れ替わることがある。
# 人が直した骨格から tools/learn_tracking.py が決める。
APPEAR_LINK_WEIGHT = 0.0


def _appearance_sim(a, b):
    pa, pb = a.get("appearance"), b.get("appearance")
    if not pa or not pb or len(pa) != len(pb):
        return None
    return sum((x * y) ** 0.5 for x, y in zip(pa, pb) if x > 0 and y > 0)


def _link_cost(prev, cand, gap, max_court_move=None):
    """同一人物として繋いだときの無理さ。繋げないなら None。"""
    if not _plausible(prev, cand, gap, max_court_move):
        return None
    bh = max(prev["h"], cand["h"], 1e-6)
    ratio = cand["h"] / max(prev["h"], 1e-6)
    cost = _dist(prev, cand) / bh + abs(1.0 - ratio)
    if APPEAR_LINK_WEIGHT > 0:
        sim = _appearance_sim(prev, cand)
        if sim is not None:
            cost += APPEAR_LINK_WEIGHT * (1.0 - sim)
    return cost


def _men_candidates(assignments):
    """各フレームの候補を「面をつけた人物」に絞る。絞れない動画ではそのまま返す。"""
    men = []
    for frame in assignments:
        _mark_player_prob(list(frame.values()))
        m = [(tid, det) for tid, det in frame.items() if _is_men(det)]
        # 学んだ選手らしさがあれば、その高い順。無ければ手前（大きい）順
        m.sort(key=lambda t: -t[1].get("_pp", 0.0) if PLAYER_MODEL else -t[1]["h"])
        men.append(m[:5])              # 手前の5人まで見れば足りる
    pairs = sum(1 for m in men if len(m) >= 2)
    if pairs >= len(assignments) * MEN_FILTER_MIN_RATIO:
        return men, True
    allc = []
    for frame in assignments:
        m = sorted(frame.items(), key=lambda t: -t[1]["h"])
        allc.append([(tid, det) for tid, det in m[:5]])
    return allc, False


def _extend_outward(cand, traj_a, traj_b, rng, max_court_move=None):
    """試合区間の外へ、同じ選手を1コマずつ追えるところまで遡る／進める。

    冒頭は「選手が歩いてコートへ入る」場面で、本人はちゃんと写っている。
    1コマ前を見て、そこから無理なく繋がる人物が居ればその人を採用し、
    居なければそこで打ち切る。1コマずつ確かめて進むので、別人へ飛ぶことはない。
    """
    lo, hi = rng
    added = 0
    for step, edge, stop in ((-1, lo, -1), (+1, hi, len(cand))):
        ref = {}
        for role, traj in (("A", traj_a), ("B", traj_b)):
            if edge in traj:
                ref[role] = traj[edge]
        if not ref:
            continue
        i = edge + step
        while i != stop:
            picked = {}
            used = set()
            # 繋がりやすい組み合わせから順に決める（同じ人物を2人で取り合わない）
            options = []
            for role, prev in ref.items():
                for slot, (tid, det) in enumerate(cand[i]):
                    c = _link_cost(prev[1], det, 1, max_court_move)
                    if c is not None:
                        options.append((c, role, slot))
            options.sort()
            for _, role, slot in options:
                if role in picked or slot in used:
                    continue
                picked[role] = cand[i][slot]
                used.add(slot)
            if not picked:
                break                     # ここから先は追えない。別人を出すより出さない
            for role, hit in picked.items():
                (traj_a if role == "A" else traj_b)[i] = hit
                ref[role] = hit
                added += 1
            # 片方しか追えなくなったら、その役は以降たどらない
            for role in [r for r in ref if r not in picked]:
                ref.pop(role, None)
            i += step
    return added


def track_players_global(assignments, max_court_move=None):
    """動画全体を一度に見て、選手2人の軌跡を決める。

    1) 面をつけた人物だけを候補にする（審判・観客を最初から外す）
    2) 「対戦している2人」としてあり得る組を全フレームで列挙する
    3) 動画全体でつながりが最も自然になる組み合わせをDPで一度に選ぶ
    4) 片方しか検出できないフレームは、前後の確定位置から素直に繋がる分だけ補う
    """
    cand, men_used = _men_candidates(assignments)

    idx, states = [], []
    for i, m in enumerate(cand):
        if len(m) < 2:
            continue
        hmax = max(d["h"] for _, d in m)
        st = []
        for x in range(len(m)):
            for y in range(len(m)):
                if x == y or not _valid_pair(m[x][1], m[y][1]):
                    continue
                st.append(((x, y), _pair_emission(m[x][1], m[y][1], hmax)))
        if st:
            idx.append(i)
            states.append(st)
    if not idx:
        return None, None, {"reason": "対戦している2人として妥当な組が無い"}

    # --- 全フレームを貫く最良の組み合わせを求める（Viterbi）---
    cost = [e for _, e in states[0]]
    back = []
    breaks = 0
    for k in range(1, len(states)):
        gap = idx[k] - idx[k - 1]
        prev_m, cur_m = cand[idx[k - 1]], cand[idx[k]]
        nxt, bk = [], []
        for (x, y), emit in states[k]:
            best, bi = None, -1
            for pi, ((px, py), _) in enumerate(states[k - 1]):
                ca = _link_cost(prev_m[px][1], cur_m[x][1], gap, max_court_move)
                if ca is None:
                    continue
                cb = _link_cost(prev_m[py][1], cur_m[y][1], gap, max_court_move)
                if cb is None:
                    continue
                total = cost[pi] + ca + cb + GLOBAL_SKIP_PENALTY * gap
                if best is None or total < best:
                    best, bi = total, pi
            if best is None:
                # どの前状態からも繋がらない＝ここで軌跡が切れる。
                # 切れ目に費用を付けたうえで、改めて開始できるようにする
                best, bi = min(cost) + 20.0, -1
                breaks += 1
            nxt.append(best + emit)
            bk.append(bi)
        cost = nxt
        back.append(bk)

    path = [min(range(len(cost)), key=lambda i: cost[i])]
    for k in range(len(states) - 1, 0, -1):
        bi = back[k - 1][path[-1]]
        path.append(bi if bi >= 0 else 0)
    path.reverse()

    traj_a, traj_b = {}, {}
    for k, si in enumerate(path):
        (x, y), _ = states[k][si]
        i = idx[k]
        traj_a[i] = cand[i][x]
        traj_b[i] = cand[i][y]

    # --- 片方しか検出できないフレームを補う ---
    # 鍔迫り合いで1人分の枠にまとまる／相手が審判に隠れる、といった場面。
    # 前後の確定位置から素直に繋がる候補だけを採用し、繋がらなければ埋めない。
    filled = 0
    for i, m in enumerate(cand):
        if not m or i in traj_a or i in traj_b:
            continue
        options = []
        for role, traj in (("A", traj_a), ("B", traj_b)):
            for slot, (tid, det) in enumerate(m):
                best = None
                for j in range(i - 1, max(-1, i - SINGLE_FILL_WINDOW), -1):
                    if j in traj:
                        c = _link_cost(traj[j][1], det, i - j, max_court_move)
                        if c is not None:
                            best = c if best is None else min(best, c)
                        break
                for j in range(i + 1, min(len(cand), i + SINGLE_FILL_WINDOW)):
                    if j in traj:
                        c = _link_cost(det, traj[j][1], j - i, max_court_move)
                        if c is not None:
                            best = c if best is None else min(best, c)
                        break
                if best is not None:
                    options.append((best, role, slot))
        options.sort()
        used_role, used_slot = set(), set()
        for _, role, slot in options:
            if role in used_role or slot in used_slot:
                continue
            (traj_a if role == "A" else traj_b)[i] = m[slot]
            used_role.add(role)
            used_slot.add(slot)
            filled += 1

    # --- 試合が写っていない冒頭・末尾を切り、そこから追える分だけ遡る ---
    traj_a, traj_b, trimmed, rng = _trim_to_match_range(traj_a, traj_b, max_court_move)
    ext = 0
    if rng:
        ext = _extend_outward(cand, traj_a, traj_b, rng, max_court_move)

    seen = sorted(set(traj_a) | set(traj_b))
    info = {
        "mode": "global_pair",
        "trimmed": trimmed,
        "extended": ext,
        "men_filter": men_used,
        "analysis_range": [seen[0], seen[-1]] if seen else None,
        "pair_frames": len(idx),
        "single_filled": filled,
        "breaks": breaks,
        "coverage_a": round(len(traj_a) / max(1, len(assignments)), 3),
        "coverage_b": round(len(traj_b) / max(1, len(assignments)), 3),
    }
    return traj_a, traj_b, info


MATCH_RUN_MIN = 20        # 「試合が写っている」とみなす、2人そろって続く最短コマ数（2秒）


def _trim_to_match_range(traj_a, traj_b, max_court_move=None):
    """試合が写っている区間の外側（冒頭・末尾）を切り落とす。

    カメラを構えている冒頭は、本来の2人がまだ画角に入っていない。それでも
    「2人組」を探すと、画面奥で進行中の別の試合に付いてしまう
    （実測: 0.2秒で奥の別の組、2.0秒で2人とも同一人物に重なっていた）。
    2人そろって2秒以上続けて捉えられた区間を「試合」とみなし、その前後は出さない。
    """
    if not traj_a or not traj_b:
        return traj_a, traj_b, 0, None

    common = sorted(set(traj_a) & set(traj_b))
    if not common:
        return traj_a, traj_b, 0, None
    runs = [[common[0]]]
    for cur in common[1:]:
        prev = runs[-1][-1]
        gap = cur - prev
        if (_plausible(traj_a[prev][1], traj_a[cur][1], gap, max_court_move)
                and _plausible(traj_b[prev][1], traj_b[cur][1], gap, max_court_move)):
            runs[-1].append(cur)
        else:
            runs.append([cur])

    solid = [r for r in runs if len(r) >= MATCH_RUN_MIN]
    if not solid:
        solid = [max(runs, key=len)]
    lo = min(r[0] for r in solid)
    hi = max(r[-1] for r in solid)

    dropped = 0
    out = []
    for traj in (traj_a, traj_b):
        kept = {i: v for i, v in traj.items() if lo <= i <= hi}
        dropped += len(traj) - len(kept)
        out.append(kept)
    return out[0], out[1], dropped, (lo, hi)


def _fix_label_swaps(traj_a, traj_b):
    """選手①と②の担当が入れ替わったフレームを見つけ、元の選手へ戻す。

    追う人物2人自体は正しくても、2人が接近・交差した瞬間に担当が入れ替わることがある。
    入れ替わったままだと選手ごとの分析に相手の動きが混ざるため、前後フレームとの
    つながりが自然になる側へ揃え直す。
    """
    if not traj_a or not traj_b:
        return traj_a, traj_b, 0
    common = sorted(set(traj_a) & set(traj_b))
    if len(common) < 3:
        return traj_a, traj_b, 0

    def pos(traj, i):
        d = traj[i][1]
        return d["cx"], d["cy"], max(d["h"], 1e-6)

    def gap_ratio(p, q):
        # 体高で割ることで、カメラからの遠近によらず同じ尺度で比べられる
        return (((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2) ** 0.5) / max(p[2], q[2])

    flip = False
    flips = {common[0]: False}
    swapped = 0
    prev = common[0]
    for cur in common[1:]:
        if cur - prev <= LABEL_SWAP_GAP_MAX:
            a0, b0 = pos(traj_a, prev), pos(traj_b, prev)
            a1, b1 = pos(traj_a, cur), pos(traj_b, cur)
            keep = gap_ratio(a0, a1) + gap_ratio(b0, b1)
            cross = gap_ratio(a0, b1) + gap_ratio(b0, a1)
            # 「入れ替えた方が明らかに滑らか」なときだけ担当を交換する
            if cross < keep - LABEL_SWAP_MARGIN and cross < keep * 0.6:
                flip = not flip
                swapped += 1
        flips[cur] = flip
        prev = cur

    if not swapped:
        return traj_a, traj_b, 0

    # 片方しか写っていないフレームにも、その時点の交換状態を引き継ぐ
    all_frames = sorted(set(traj_a) | set(traj_b))
    new_a, new_b = {}, {}
    cur_flip = False
    ci = 0
    for i in all_frames:
        while ci < len(common) and common[ci] <= i:
            cur_flip = flips[common[ci]]
            ci += 1
        src_a, src_b = (traj_b, traj_a) if cur_flip else (traj_a, traj_b)
        if i in src_a:
            new_a[i] = src_a[i]
        if i in src_b:
            new_b[i] = src_b[i]
    return new_a, new_b, swapped


# 検出が抜けた区間を、前後の実データから補間して埋める条件。
#
# 抜けの大半は鍔迫り合いで、2人が1つの塊としてしか検出されない場面。実測すると
# 2秒を超える抜けでも前後の位置は体高の0.3倍程度しか動いておらず、選手はその場に
# 居続けている。この場合は前後を結んだ位置が実態に近く、骨格が消えて点滅するより
# 有用と判断する。逆に前後で大きく動いている抜けは、途中の経路が分からないので埋めない。
#
# 【重要】補間したフレームは「骨格を取得できた」には数えない（status は interpolated）。
# 表示は続くが精度の数字は水増ししない。
INTERP_MAX_GAP = 30
INTERP_MAX_MOVE = 0.6      # 抜けの前後で動いた距離（体高比）の上限


def _interp_joints(ja, jb, t):
    out = {}
    for name, a in ja.items():
        b = jb.get(name)
        if not b:
            continue
        out[name] = {
            "x": a["x"] + (b["x"] - a["x"]) * t,
            "y": a["y"] + (b["y"] - a["y"]) * t,
            "z": 0.0,
            # 補間なので、前後どちらか低い方の信頼度に合わせる
            "visibility": min(a.get("visibility", 1.0), b.get("visibility", 1.0)),
        }
    return out


def _fill_short_gaps(traj, max_court_move=None):
    """検出が数フレームだけ抜けた区間を、前後の実データから補間して埋める。

    抜けている間ずっと直前の骨格を出し続けると、選手が動いた分だけ骨格が
    取り残されて「離れて」見える。前後が分かっている短い抜けに限り、
    その間の位置を直線で結んで正しい場所に置く。
    """
    if not traj:
        return traj, 0
    keys = sorted(traj)
    filled = 0
    for a, b in zip(keys, keys[1:]):
        gap = b - a - 1
        if gap <= 0 or gap > INTERP_MAX_GAP:
            continue
        da, db = traj[a][1], traj[b][1]
        # 抜けの間に大きく動いていたら、途中の経路が分からないので埋めない。
        # 同一人物として無理のない移動であること（速度・大きさ・服装の明るさ）も確かめる。
        if _dist(da, db) > INTERP_MAX_MOVE * max(da["h"], db["h"], 1e-6):
            continue
        if not _plausible(da, db, b - a, max_court_move):
            continue
        for k in range(1, gap + 1):
            t = k / (gap + 1.0)
            traj[a + k] = (
                traj[a][0],
                {
                    "joints": _interp_joints(da["joints"], db["joints"], t),
                    "cx": da["cx"] + (db["cx"] - da["cx"]) * t,
                    "cy": da["cy"] + (db["cy"] - da["cy"]) * t,
                    "h": da["h"] + (db["h"] - da["h"]) * t,
                    "interpolated": True,
                },
            )
            filled += 1
    return traj, filled


def missing_boxes(assignments, max_court_move=None, max_gap=25):
    """追跡で見失ったフレームについて、「このあたりに居るはず」という枠を返す。

    鍔迫り合いで2人が1つの枠に融合すると、片方は検出結果に現れない。だが本人は
    確かにそこに居るので、前後の確定位置から枠を予測して姿勢推定をかけ直せば拾える
    （撮り方を変えられない以上、隠れた分を埋める最も現実的な手段）。

    戻り値: [(フレーム番号, 役割('A'/'B'), (x1,y1,x2,y2) 正規化), ...] と、
            そのまま使い回せる (traj_a, traj_b, info)
    """
    traj_a, traj_b, info = track_players_global(assignments, max_court_move)
    if traj_a is None:
        return [], None, None, info

    want = []
    for role, traj in (("A", traj_a), ("B", traj_b)):
        keys = sorted(traj)
        if len(keys) < 2:
            continue
        for a, b in zip(keys, keys[1:]):
            gap = b - a - 1
            if gap <= 0 or gap > max_gap:
                continue
            da, db = traj[a][1], traj[b][1]
            for k in range(1, gap + 1):
                t = k / (gap + 1.0)
                cx = da["cx"] + (db["cx"] - da["cx"]) * t
                cy = da["cy"] + (db["cy"] - da["cy"]) * t
                h = da["h"] + (db["h"] - da["h"]) * t
                w = h * 0.55                      # 剣道の構えの、おおよその縦横比
                want.append((a + k, role,
                             (cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2)))
    return want, traj_a, traj_b, info


def merge_recovered(traj_a, traj_b, recovered):
    """予測位置で拾い直した骨格を軌跡に取り込む。

    相手と同じ場所に出てしまったものは採用しない（2人分が1人に重なるのを防ぐ）。
    """
    added = 0
    for i, role, det in recovered:
        traj = traj_a if role == "A" else traj_b
        other = traj_b if role == "A" else traj_a
        if i in traj:
            continue
        od = other.get(i)
        if od is not None and _same_person(det, od[1]):
            continue
        det["recovered"] = True
        traj[i] = (-1, det)
        added += 1
    return added


def emit_frames(assignments, id_a, id_b, max_court_move=None, recovered=None):
    """固定した2人のトラックIDから、フレームごとの骨格を出力する。

    IDで引くのでフレームごとに人物が入れ替わらない。担当トラックが途切れた場合は、
    LOST_TOLERANCE を超えてから、最後に見た位置の近くにいる同程度の大きさの人物へ
    引き継ぐ（相手スロットが使っている人物は奪わない）。
    """
    # --- 動画全体を一度に見て2人を決める（起点に依存しないので遠い区間でも崩れない）---
    traj_a, traj_b, mp_info = track_players_global(assignments, max_court_move)
    if traj_a is not None and recovered:
        # 予測位置で拾い直した分を取り込む（鍔迫り合いで融合した場面を埋める）
        mp_info["recovered"] = merge_recovered(traj_a, traj_b, recovered)
    if traj_a is None:
        # 面をつけた2人が揃わない動画では、従来の多段解析に戻す
        traj_a, traj_b, mp_info = track_players_multipass(assignments, id_a, id_b, max_court_move)
    # 2人の担当が途中で入れ替わっていたら、元の選手へ戻す
    traj_a, traj_b, n_swap = _fix_label_swaps(traj_a, traj_b)
    # 数フレームだけの抜けは前後から補間する（長い抜けは埋めない）
    traj_a, fill_a = _fill_short_gaps(traj_a, max_court_move)
    traj_b, fill_b = _fill_short_gaps(traj_b, max_court_move)
    if mp_info is not None:
        mp_info["label_swaps_fixed"] = n_swap
        mp_info["interpolated"] = [fill_a, fill_b]
    # 選手が画角に入っている区間。この外側は評価の分母に含めない
    an_range = (mp_info or {}).get("analysis_range")
    if traj_a is not None:
        out = []
        last = {"A": None, "B": None}
        last_pos = {"A": None, "B": None}
        last_h = {"A": None, "B": None}
        miss = {"A": 0, "B": 0}
        for i in range(len(assignments)):
            emitted = {}
            interp = {}          # 前後から推定して出したもの（実測ではない）
            cur_det = {"A": None, "B": None}
            for role, traj in (("A", traj_a), ("B", traj_b)):
                hit = traj.get(i) if traj else None
                if hit is not None:
                    last[role] = hit[1]["joints"]
                    last_pos[role] = (hit[1]["cx"], hit[1]["cy"])
                    last_h[role] = hit[1]["h"]
                    cur_det[role] = hit[1]
                    miss[role] = 0
                    # 実際に検出できた（または前後から補間できた）フレームだけ骨格を出す。
                    # 見失っている間に直前の骨格を出し続けると、選手から離れた位置に
                    # 骨格が取り残されてしまう
                    emitted[role] = (hit[1]["joints"], 0)
                    if hit[1].get("interpolated"):
                        interp[role] = True
                else:
                    miss[role] += 1

            # 2人ぶんの骨格が完全に同じ場所に出てしまった場合は、片方を出さない。
            # 鍔迫り合いでは実際に重なるので、当事者2人が手前で大きく写っているときは
            # そのまま両方出す（消すと組み合っている間だけ骨格が消えて点滅する）。
            # 小さく写っている＝当事者ではない人物に2人ぶん乗った誤りなので、片方を落とす。
            if "A" in emitted and "B" in emitted:
                ja, _ = emitted["A"]
                jb, _ = emitted["B"]
                da = _joints_center(ja)
                db = _joints_center(jb)
                if da and db and _center_close(da, db):
                    big = max(last_h["A"] or 0.0, last_h["B"] or 0.0)
                    if big < CLINCH_MIN_HEIGHT:
                        emitted.pop("B", None)

            # 骨格を出せなかった選手について、その理由を残す
            in_range = an_range is None or (an_range[0] <= i <= an_range[1])
            status = {}
            for ri, role in enumerate(("A", "B")):
                if role in emitted:
                    # 推定して表示した分は「取得できた」に数えない（精度を水増ししない）
                    status[role] = STATUS_INTERPOLATED if interp.get(role) else STATUS_TRACKED
                elif not in_range:
                    # 選手がまだ／もう画角に入っていない区間。解析の成否とは無関係なので
                    # 精度の分母に含めない
                    status[role] = STATUS_NOT_FILMED
                else:
                    other = "B" if role == "A" else "A"
                    status[role] = _classify_missing(
                        last_pos[role], last_h[role], assignments[i], cur_det[other]
                    )

            # poses[0]=選手① / poses[1]=選手② と位置を固定する。
            # detected した分だけ詰めて並べると、選手①が写っていないフレームで
            # 選手②の骨格が①として読まれ、選手ごとの分析が入れ替わってしまう。
            poses = [emitted[r][0] if r in emitted else None for r in ("A", "B")]
            first = next((p for p in poses if p), None)
            frame_out = {**first, "poses": poses} if first else {"poses": poses}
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

        # 3) 出力。見失っている間は骨格を出さない
        #    （直前の骨格を貼り付けると、選手から離れた位置に取り残される）
        poses = []
        for sl in slots:
            if sl.miss == 0:
                poses.append(sl.last_joints)
        out.append({**poses[0], "poses": poses} if poses else {"poses": []})

    return out, {"reacquired_a": slots[0].reacquired, "reacquired_b": slots[1].reacquired}


# 人が直した骨格から覚えた数値があれば、それで上書きする（tools/learn_tracking.py が作る）
try:
    from learned_params import apply as _apply_learned
    LEARNED_PARAMS = _apply_learned(globals(), "tracking")
    from learned_params import load as _load_learned
    _pm = (_load_learned() or {}).get("player_model")
    if isinstance(_pm, dict) and len(_pm.get("w") or []) == len(_pm.get("features") or []):
        PLAYER_MODEL = _pm
except Exception:  # 読めなくても、今までの数値で動かす
    LEARNED_PARAMS = {}
