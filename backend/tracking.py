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

    def update(self, frame_idx, detections):
        """1フレーム分の検出を既存トラックへ割り当てる。戻り値は {track_id: 検出}。"""
        pairs = []
        for tid, tr in self.tracks.items():
            for di, det in enumerate(detections):
                # 大きさが違いすぎる相手は最初から除外（審判↔手前の観客の乗り移り防止）
                ratio = det["h"] / tr.h if tr.h > 0 else 0.0
                if not (SIZE_RATIO_RANGE[0] <= ratio <= SIZE_RATIO_RANGE[1]):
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
            tr = Track(track_id=tid, cx=det["cx"], cy=det["cy"], h=det["h"], bbox=det["bbox"])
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


def stitch_tracks(assignments, hist):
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
        spans[tid] = {
            "start": h["frames"][0],
            "end": h["frames"][-1],
            "start_pos": (h["cx"][0], h["cy"][0]),
            "end_pos": (h["cx"][-1], h["cy"][-1]),
            "start_h": h["h"][0],
            "end_h": h["h"][-1],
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
                root, {"frames": [], "cx": [], "cy": [], "h": [], "kconf": [], "skin": []}
            )
            for key in dst:
                dst[key].extend(h[key])
        for h in new_hist.values():
            if h["frames"]:
                order_idx = sorted(range(len(h["frames"])), key=lambda k: h["frames"][k])
                for key in ("frames", "cx", "cy", "h", "kconf"):
                    h[key] = [h[key][k] for k in order_idx]
        hist = new_hist

    return assignments, hist, len(merged_into)


def run_tracking(per_frame):
    """全フレームに追跡を通す。

    戻り値:
        assignments: [ {track_id: 検出}, ... ]  フレームごとの割当
        summaries:   {track_id: 集計値}          選手選定のスコア計算用
    """
    tracker = PersonTracker()
    assignments = []
    # 追跡途中で消えたトラックの履歴も残すため、観測を別途蓄積する
    hist: dict[int, dict] = {}

    for i, dets in enumerate(per_frame):
        res = tracker.update(i, dets)
        assignments.append(res)
        for tid, det in res.items():
            h = hist.setdefault(tid, {"frames": [], "cx": [], "cy": [], "h": [], "kconf": [], "skin": []})
            h["frames"].append(i)
            h["cx"].append(det["cx"])
            h["cy"].append(det["cy"])
            h["h"].append(det["h"])
            h["kconf"].append(det["kconf"])
            if det["skin"] is not None:
                h["skin"].append(det["skin"])

    # 断片化したトラック（同じ選手に別IDが振られたもの）を繋ぎ直す
    assignments, hist, merged_count = stitch_tracks(assignments, hist)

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
        }
    return assignments, summaries, merged_count


def score_track(s):
    """1人ぶんの「剣道選手らしさ」。ここでは落とさず、順位付けにのみ使う。"""
    score = 0.0
    score += s["presence"] * 3.0                      # 長く写り続けているか
    # 大きさの妥当性：手前の観客(大きすぎ)も背景(小さすぎ)も選手ではない
    hgt = s["h"]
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
    return score


def score_pair(a, b, assignments):
    """2人を「対戦しているペア」として評価する。単独スコアより審判を弾きやすい。"""
    gap = abs(a["cx"] - b["cx"])
    if gap < PAIR_GAP_MIN or gap > PAIR_GAP_MAX:
        return float("-inf")                            # 近すぎ＝二重検出／離れすぎ＝別々の人

    score = score_track(a) + score_track(b)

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
    # 同時に写っているフレームの割合（別々の時間に出てくる2人は対戦していない）
    both = sum(1 for fr in assignments if a["track_id"] in fr and b["track_id"] in fr)
    score += (both / max(1, len(assignments))) * 3.0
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
HOLD_FRAMES = 12            # 見失っても直前の骨格を保持するフレーム数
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


def emit_frames(assignments, id_a, id_b):
    """固定した2人のトラックIDから、フレームごとの骨格を出力する。

    IDで引くのでフレームごとに人物が入れ替わらない。担当トラックが途切れた場合は、
    LOST_TOLERANCE を超えてから、最後に見た位置の近くにいる同程度の大きさの人物へ
    引き継ぐ（相手スロットが使っている人物は奪わない）。
    """
    slots = [LockedPlayer("A", id_a), LockedPlayer("B", id_b)]
    out = []
    for fr in assignments:
        # 1) まず担当トラックがこのフレームに居るかを見る
        for sl in slots:
            det = fr.get(sl.track_id)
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
