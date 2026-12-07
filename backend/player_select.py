"""対戦選手の認識: 人物検出 → 対戦選手の選択 → 骨格推定 を分けて行う。

【なぜ作り直したか】（2026-12 の不具合）
画面手前の左に大きく写る選手を選ばず、奥で稽古している別の人（防具を着けている）を②にした。
原因は3つ重なっていた（tests/fixtures/regress_bg_kendoka で再現）:
  1. 「対戦している2人」の距離の上限が画面の幅で決め打ち（0.42）。近くから撮ると選手2人は
     画面の半分（0.46）より離れて写り、正しい2人が「対戦相手ではない」と捨てられた
  2. 「面をつけている」判定が顔の肌色に頼っていて、照明（茶色い壁・面金の反射）で
     面をつけた選手が「素顔」、奥の小さい人が「面」と判定された
  3. 2人のどちらかを選べないときに、骨格の信頼度や「大きさ」の点数だけで代わりの人を選んでいた

【ここでの考え方】
  1. 人物検出の結果（枠・検出の信頼度）は誰も捨てない。全員に「選手らしさ」の手がかりと、
     選ばなかった理由を付けてログに出す
  2. 対戦選手は「2人組」として選ぶ。1人ずつの点数ではなく、2人の関係で決める:
       - 大きさがそろう（＝カメラからの距離が同じ。同じ床の上で向かい合っている）
       - 足元の高さがそろう（＝奥行きが同じ）
       - 2人の間隔が「体の高さの何倍か」で自然（画面の幅では決めない）
       - 2人とも防具（胴が暗い／面の確率）
       - 竹刀を相手に向けて構えている（手首が相手の側に出ている）
       - 画面の中で目立つ（大きさは手がかりの1つにすぎない。いちばん大きい2人を選ぶのではない）
     骨格の信頼度は使わない（骨格が取れない選手も選手）
  3. 動画全体で決める。全員にIDを付けて追跡し、ID の組ごとに、2人そろって写っている全コマの
     点数を足し合わせて選ぶ。最初の数コマで間違えても、動画全体の証拠で決まる
  4. 2人が決まってから、各選手を動画の最初から最後まで一度に（前向き・後ろ向きの両方の証拠で）
     追い直す（Viterbi）。見失ったコマは「出さない（保持）」にして、背景の人を代わりにしない。
     その選手と同じコマに別の場所で写っている人（＝明らかに別人）は代わりにしない
  5. ①②は左右ではなく「その人」に付く（最初に2人そろって写ったコマで左にいる人が①）。
     2人が近づいたあと入れ替わっていないかを、服の色で区間ごとに確かめる
  6. 骨格は、選手が決まった後に「その選手の枠」で取り直す（呼び出し側 main.py）。
     骨格が取れなかったコマも選手IDは消さず、枠（見失った間は前後から予測した枠）の中で
     人物を検出し直して骨格を取る
"""
from __future__ import annotations

import json
import logging
import math
import os
import time

import numpy as np

LOG = logging.getLogger("kendo.player_select")
if not LOG.handlers:          # サーバー（uvicorn）の既定では INFO が出ないので、この記録だけは標準エラーに出す
    _h = logging.StreamHandler()
    _h.setFormatter(logging.Formatter("[%(name)s] %(message)s"))
    LOG.addHandler(_h)
    LOG.setLevel(logging.INFO)
    LOG.propagate = False

# ---- 1人ずつの手がかり --------------------------------------------------------
MIN_H = 0.10              # これより小さく写る人は遠くの人（選手にしない）
CAMERA_FRONT_H = 0.85     # 画面の下の端で切れていて、これより大きい人はカメラの前を横切る人
FULL_H = 0.97             # 画面の縦いっぱいに写る人も同じ
ARMOR_TV_DARK = 60.0      # 胴の明るさがこれ以下なら防具（実測: 防具の選手 26〜64）
ARMOR_TV_BRIGHT = 140.0   # これ以上なら白い服（実測: 審判・観客 86〜225）
SKIN_W = 0.3              # 顔の肌色の重み。照明で面をつけた選手でも0.5を超える動画がある（回帰テストの動画）ので弱く
MENP_W = 1.5              # 面の確率（画像AI。あれば）の重み

# ---- 2人組の手がかり ----------------------------------------------------------
PAIR_SIZE_MIN = 0.45      # 大きさの比がこれ未満なら、同じ試合の2人ではない
PAIR_DN_MIN = 0.15        # 2人の中心の距離（体の高さの倍）がこれ未満は同じ人の二重検出
PAIR_DN_MAX = 3.5         # これより離れていれば対戦相手ではない
PAIR_DN_OK = (0.35, 1.9)  # この範囲なら自然な間合い（一足一刀〜遠間。実測: 回帰テストの動画で 0.74）
DEPTH_SCALE = 0.30        # 足元の高さの差（体の高さの倍）の許容の目安
W_SIZE, W_DEPTH, W_DIST, W_ARMOR, W_PROM, W_KAMAE, W_COURT = 2.0, 1.5, 1.5, 2.0, 1.2, 0.8, 1.0
TOP_K = 8                 # 1コマで2人組を作る候補の人数（選手らしさの順。大きさの順ではない）

# ---- 動画全体での選択 ---------------------------------------------------------
MIN_TRACK_FRAMES = 3      # これより短いIDは選手の候補にしない
CONFIRM_MARGIN = 0.15     # 1位と2位の組の点数の差がこれ未満なら「画面で確かめてもらう」

# ---- 追い直し（Viterbi）--------------------------------------------------------
HOLD_COST = 1.2           # 1コマ「出さない（保持）」にする費用
ENTER_COST = 1.0          # 出さない ⇔ 出す の切り替え
W_APP = 4.0               # 見た目（服の色）が違う人を選ぶ費用の重み
W_NOTPLAYER = 2.0         # 選手らしくない人を選ぶ費用の重み
OTHER_TRACK_COST = 6.0    # その選手と同じコマに別の場所で写っていたIDの人を選ぶ費用（＝別人）
STEP_MAX = 0.8            # 1コマで動ける距離（体の高さの倍。10fps で秒速13m 相当まで）
SIZE_STEP = (0.6, 1.6)    # 1コマでの大きさの変化
EXPECT_SIZE = (0.6, 1.6)  # 前後で分かっているその選手の大きさとの比（背景の小さい人を代わりにしない）
REENTER_SPEED = 0.25      # 見失っている間に1コマで動けるとみなす距離（体の高さの倍）
W_REENTER = 2.0
INF = 1e9

# ---- ①②の入れ替わり -----------------------------------------------------------
SEG_CLOSE = 0.6           # 2人の中心がこれ（体の高さの倍）より近いコマで区間を切る
SWAP_MARGIN = 0.05        # 入れ替えたほうが見た目の差がこれ以上小さいときだけ入れ替える

# ---- 骨格 -------------------------------------------------------------------
POSE_OK = 0.30            # 骨格の平均信頼度がこれ未満なら、選手の枠で骨格を取り直す
POSE_KEEP = 0.20          # 取り直しても、これ未満なら骨格は出さない（選手IDは保持）
HOLD_MAX = 30             # 見失ったまま枠を予測して骨格を取り直してよいコマ数（10fps で3秒）
REDETECT_PAD = 0.25       # 予測した枠を広げる割合（その中で人物を検出し直す）

REASONS = {
    "player": "対戦選手",
    "too_small": "遠くに小さく写る人",
    "camera_front": "カメラの前で大きすぎる（横切る人・観客）",
    "no_armor": "防具を着けていないように見える（審判・観客）",
    "size_mismatch": "選手と大きさが合わない（奥行きが違う）",
    "depth_mismatch": "選手と足元の高さが合わない（奥行きが違う）",
    "far_from_pair": "選手の2人から離れている",
    "same_time_as_player": "選手と同じコマに別の場所で写っている（別人）",
    "short_track": "写っている時間が短い",
    "lower_pair_score": "もっと対戦している2人らしい組がある",
    "outside_court": "試合場の外",
}


def _clip(x, lo=0.0, hi=1.0):
    return lo if x < lo else hi if x > hi else x


def _dist(a, b):
    return math.hypot(a["cx"] - b["cx"], a["cy"] - b["cy"])


def _foot(d):
    return d["bbox"][3]


# ============================================================================
# 1. 1人ずつの手がかり（骨格の信頼度は使わない）
# ============================================================================

def armor_score(d, dark_ref=None):
    """防具（剣道着・胴・面）を着けていそうか 0〜1。手がかりが無ければ 0.5。

    胴の明るさ（その動画で暗い側を基準にする）を主にし、顔の肌色は弱くだけ使う。
    画像AIの面の確率（menp）があれば強く使う。"""
    parts = []
    tv = d.get("torso_v")
    if tv is not None:
        dark = ARMOR_TV_DARK if dark_ref is None else max(ARMOR_TV_DARK, dark_ref + 25.0)
        parts.append((1.0, _clip((ARMOR_TV_BRIGHT - tv) / max(1.0, ARMOR_TV_BRIGHT - dark))))
    sk = d.get("skin")
    if sk is not None:
        parts.append((SKIN_W, 1.0 - _clip((sk - 0.15) / 0.5)))
    mp = d.get("menp")
    if mp is not None:
        parts.append((MENP_W, float(mp)))
    if not parts:
        return 0.5
    return sum(w * v for w, v in parts) / sum(w for w, _ in parts)


def person_cues(d, dark_ref=None, roi_ok=None):
    """1人の手がかりと、選手にしない理由（あれば）。"""
    h = d["h"]
    y2 = _foot(d)
    flags = []
    if h < MIN_H:
        flags.append("too_small")
    if (y2 >= 0.985 and h >= CAMERA_FRONT_H) or h >= FULL_H:
        flags.append("camera_front")
    arm = armor_score(d, dark_ref)
    if arm < 0.25:
        flags.append("no_armor")
    if roi_ok is False:
        flags.append("outside_court")
    size_ok = _clip((h - MIN_H) / 0.15) * (0.0 if "camera_front" in flags else 1.0)
    det = d.get("det_score")
    det = 0.6 if det is None else float(det)
    # 選手らしさ（候補を絞る順位と、ログ用）。大きさは「小さすぎない」ことだけを見る
    score = 0.55 * arm + 0.30 * size_ok + 0.15 * det
    if "camera_front" in flags or "too_small" in flags or "outside_court" in flags:
        score *= 0.3
    return {"armor": round(arm, 3), "person_score": round(score, 3), "flags": flags}


def kamae_toward(d, other):
    """竹刀を相手に向けて構えているか 0〜1（両手首が相手の側に出ていて、そろっている）。
    手首が見えなければ None（減点しない）。"""
    j = d.get("joints") or {}
    lw, rw = j.get("left_wrist"), j.get("right_wrist")
    if not lw or not rw or min(lw.get("visibility", 0), rw.get("visibility", 0)) < 0.3:
        return None
    lh, rh = j.get("left_hip"), j.get("right_hip")
    if lh and rh and min(lh.get("visibility", 0), rh.get("visibility", 0)) >= 0.3:
        body_x = (lh["x"] + rh["x"]) / 2
    else:
        body_x = d["cx"]
    direction = 1.0 if other["cx"] >= d["cx"] else -1.0
    hands_x = (lw["x"] + rw["x"]) / 2
    reach = (hands_x - body_x) * direction / max(d["h"], 1e-6)
    together = math.hypot(lw["x"] - rw["x"], lw["y"] - rw["y"]) / max(d["h"], 1e-6) < 0.25
    return _clip(reach / 0.15) * (1.0 if together else 0.5)


def pair_cues(a, b, ca, cb, hmax):
    """1コマで (a, b) を対戦している2人とみなす点数 0〜1 と、だめな理由。

    ca, cb は person_cues の結果。hmax はそのコマで選手になりうる人の最大の大きさ。"""
    ha, hb = a["h"], b["h"]
    mh = (ha + hb) / 2
    ratio = min(ha, hb) / max(ha, hb, 1e-6)
    dn = _dist(a, b) / max(mh, 1e-6)
    depth = abs(_foot(a) - _foot(b)) / max(mh, 1e-6)
    why = []
    if ratio < PAIR_SIZE_MIN:
        why.append("size_mismatch")
    if dn < PAIR_DN_MIN:
        why.append("duplicate")
    if dn > PAIR_DN_MAX:
        why.append("far_from_pair")
    if depth > 3 * DEPTH_SCALE:
        why.append("depth_mismatch")
    for c in (ca, cb):
        for f in ("too_small", "camera_front", "outside_court"):
            if f in c["flags"] and f not in why:
                why.append(f)
    if why:
        return 0.0, why
    parts = [
        (W_SIZE, _clip((ratio - PAIR_SIZE_MIN) / (0.85 - PAIR_SIZE_MIN))),
        (W_DEPTH, math.exp(-(depth / DEPTH_SCALE) ** 2)),
        (W_DIST, 1.0 if PAIR_DN_OK[0] <= dn <= PAIR_DN_OK[1] else
         _clip(dn / PAIR_DN_OK[0]) if dn < PAIR_DN_OK[0] else _clip((PAIR_DN_MAX - dn) / (PAIR_DN_MAX - PAIR_DN_OK[1]))),
        (W_ARMOR, math.sqrt(ca["armor"] * cb["armor"])),
        (W_PROM, _clip(mh / max(hmax, 1e-6))),
    ]
    ka, kb = kamae_toward(a, b), kamae_toward(b, a)
    ks = [k for k in (ka, kb) if k is not None]
    if ks:
        parts.append((W_KAMAE, sum(ks) / len(ks)))
    if a.get("court_xy") is not None and b.get("court_xy") is not None:
        parts.append((W_COURT, 1.0))
    return sum(w * v for w, v in parts) / sum(w for w, _ in parts), []


def dark_reference(per_frame):
    """その動画で「暗い側」の胴の明るさ（下から25%点）。防具の選手の基準。"""
    vs = sorted(d["torso_v"] for fr in per_frame for d in fr if d.get("torso_v") is not None)
    return vs[len(vs) // 4] if len(vs) >= 8 else None


# ============================================================================
# 2. 動画全体で対戦選手の2人（IDの組）を選ぶ
# ============================================================================

def _track_ids(assignments, per_frame):
    """各コマの各検出に追跡のID（無ければ None）。"""
    out = []
    for f, fr in enumerate(per_frame):
        m = {id(d): tid for tid, d in assignments[f].items()} if f < len(assignments) else {}
        out.append([m.get(id(d)) for d in fr])
    return out


def select_pair(per_frame, assignments=None, roi_flags=None):
    """動画全体で、対戦している2人のIDの組を選ぶ。

    戻り値 dict:
      pair: (tid_a, tid_b) or None, score, runner_up, needs_confirm,
      tids: 各コマ各人のID, cues: 各コマ各人の手がかり, pair_scores: 各コマの組の点数（ログ用）
    """
    if assignments is None:
        from tracking import run_tracking
        assignments, _, _ = run_tracking(per_frame)
    n = len(per_frame)
    tids = _track_ids(assignments, per_frame)
    dref = dark_reference(per_frame)
    cues = []
    for f, fr in enumerate(per_frame):
        cf = []
        for j, d in enumerate(fr):
            roi_ok = None if roi_flags is None else roi_flags[f][j]
            cf.append(person_cues(d, dref, roi_ok))
        cues.append(cf)
    count = {}
    for fr in tids:
        for t in fr:
            if t is not None:
                count[t] = count.get(t, 0) + 1
    min_frames = max(MIN_TRACK_FRAMES, int(0.05 * n))
    sums, both = {}, {}
    frame_best = []
    for f, fr in enumerate(per_frame):
        idx = [j for j in range(len(fr)) if tids[f][j] is not None and count.get(tids[f][j], 0) >= min_frames]
        idx = sorted(idx, key=lambda j: -cues[f][j]["person_score"])[:TOP_K]
        plaus = [j for j in idx if not ({"too_small", "camera_front"} & set(cues[f][j]["flags"]))]
        hmax = max((fr[j]["h"] for j in plaus), default=1.0)
        best = None
        for x in range(len(idx)):
            for y in range(x + 1, len(idx)):
                i, j = idx[x], idx[y]
                s, _ = pair_cues(fr[i], fr[j], cues[f][i], cues[f][j], hmax)
                if s <= 0:
                    continue
                key = tuple(sorted((tids[f][i], tids[f][j])))
                sums[key] = sums.get(key, 0.0) + s
                both[key] = both.get(key, 0) + 1
                if best is None or s > best[0]:
                    best = (s, i, j)
        frame_best.append(best)
    # 組の点数 = 2人そろって写るコマの点数の合計 ÷ 全コマ数（長く・はっきり対戦している組ほど高い）
    ranked = sorted(((sums[k] / max(1, n), k) for k in sums), reverse=True)
    if not ranked:
        return {"pair": None, "score": 0.0, "runner_up": 0.0, "needs_confirm": True,
                "tids": tids, "cues": cues, "frame_best": frame_best, "ranked": []}
    top, pair = ranked[0]
    # 2位は「1位と同じ人を含まない組」ではなく、1位以外の組（1人だけ違う組も含めて迷いを測る）
    second = ranked[1][0] if len(ranked) > 1 else 0.0
    needs = (top - second) < CONFIRM_MARGIN * max(top, 1e-6) or top < 0.25
    return {"pair": pair, "score": round(top, 4), "runner_up": round(second, 4), "needs_confirm": bool(needs),
            "tids": tids, "cues": cues, "frame_best": frame_best,
            "ranked": [(round(s, 4), list(k)) for s, k in ranked[:6]]}


# ============================================================================
# 3. 選んだ2人を動画全体で追い直す（前後どちらの証拠も使う）
# ============================================================================

def _app(d):
    """見た目の特徴（服の色の分布の平方根。長さ1にそろえる）。無ければ None。"""
    c = d.get("color")
    if c is None:
        a = d.get("appearance")
        if a is None:
            return None
        c = np.sqrt(np.maximum(np.asarray(a, np.float32), 0))
    v = np.asarray(c, np.float32)
    nrm = float(np.linalg.norm(v))
    return v / nrm if nrm > 1e-6 else None


def _app_dist(v, ref):
    if v is None or ref is None:
        return 0.5
    return _clip(1.0 - float(v @ ref))


def _ref(vs):
    vs = [v for v in vs if v is not None]
    if not vs:
        return None
    m = np.mean(np.stack(vs), 0)
    n = float(np.linalg.norm(m))
    return m / n if n > 1e-6 else None


def _expected_size(per_frame, own):
    """その選手の、各コマで見込まれる大きさ（自分のIDで写っている前後のコマから）。"""
    n = len(per_frame)
    known = sorted(own)
    out = [None] * n
    if not known:
        return out
    k = 0
    for f in range(n):
        while k + 1 < len(known) and known[k + 1] <= f:
            k += 1
        a = known[k]
        if f <= known[0]:
            out[f] = per_frame[known[0]][own[known[0]]]["h"]
        elif f >= known[-1]:
            out[f] = per_frame[known[-1]][own[known[-1]]]["h"]
        else:
            b = known[k + 1] if known[k] < f else known[k]
            ha, hb = per_frame[a][own[a]]["h"], per_frame[b][own[b]]["h"]
            t = 0.0 if b == a else (f - a) / (b - a)
            out[f] = ha + (hb - ha) * t
    return out


def _viterbi(per_frame, emis, size_exp):
    """1人ぶん。emis[f] は長さ K+1（最後が「出さない」）。戻り値 {コマ: 番号}。"""
    n = len(per_frame)
    back, prev = [], None
    pcx = pcy = ph = None
    lost = None
    for f in range(n):
        dets = per_frame[f]
        K = len(dets)
        cx = np.array([d["cx"] for d in dets], np.float64)
        cy = np.array([d["cy"] for d in dets], np.float64)
        hh = np.array([d["h"] for d in dets], np.float64)
        em = np.asarray(emis[f], np.float64)
        if prev is None:
            cost = em.copy()
            back.append(None)
        else:
            PK = len(pcx)
            tr = np.full((PK + 1, K + 1), INF)
            if PK and K:
                phs = np.maximum(ph, 1e-6)[:, None]
                r = hh[None, :] / phs
                dd = np.hypot(cx[None, :] - pcx[:, None], cy[None, :] - pcy[:, None]) / phs
                ok = (r >= SIZE_STEP[0]) & (r <= SIZE_STEP[1]) & (dd <= STEP_MAX)
                tr[:PK, :K] = np.where(ok, dd + np.abs(np.log(np.maximum(r, 1e-9))), INF)
            tr[PK, :K] = ENTER_COST
            if lost is not None and K:
                lx, ly, lh, age = lost
                far = np.hypot(cx - lx, cy - ly) / max(lh, 1e-6) - REENTER_SPEED * age
                tr[PK, :K] += W_REENTER * np.maximum(0.0, far)
            tr[:PK, K] = ENTER_COST
            tr[PK, K] = 0.0
            tot = prev[:, None] + tr
            bi = tot.argmin(0)
            cost = tot[bi, np.arange(K + 1)] + em
            back.append(bi)
            src = int(bi[K])
            if src < PK:
                lost = (float(pcx[src]), float(pcy[src]), float(ph[src]), 1)
            elif lost is not None:
                lost = (lost[0], lost[1], lost[2], lost[3] + 1)
        prev = cost
        pcx, pcy, ph = cx, cy, hh
    if prev is None:
        return {}
    path = [int(prev.argmin())]
    for f in range(n - 1, 0, -1):
        path.append(int(back[f][path[-1]]))
    path.reverse()
    return {f: j for f, j in enumerate(path) if j < len(per_frame[f])}


def follow(per_frame, sel, pair=None, forced=None):
    """選んだ2人（IDの組）を、動画全体で追い直す。

    forced: {role: (frame, det_index)} 人が画面で指定した人（その人を必ず通る）
    戻り値: picks [ {コマ: 番号}, {コマ: 番号} ]（①, ②）, info
    """
    n = len(per_frame)
    tids, cues = sel["tids"], sel["cues"]
    pair = pair or sel["pair"]
    apps = [[_app(d) for d in fr] for fr in per_frame]
    # 各選手が自分のIDで写っているコマ
    own = [{}, {}]
    for f in range(n):
        for j, t in enumerate(tids[f]):
            for r in (0, 1):
                if pair[r] is not None and t == pair[r]:
                    own[r][f] = j
    if forced:
        for r, (f, j) in forced.items():
            own[r][f] = j
    # その選手と同じコマに別の場所で写ったID（＝別人）
    others = [set(), set()]
    for r in (0, 1):
        for f, j in own[r].items():
            for k, t in enumerate(tids[f]):
                if k != j and t is not None and t != pair[r]:
                    others[r].add(t)
    refs = [_ref([apps[f][j] for f, j in own[r].items()]) for r in (0, 1)]
    sizes = [_expected_size(per_frame, own[r]) for r in (0, 1)]

    def emissions(r, banned):
        em = []
        for f, fr in enumerate(per_frame):
            K = len(fr)
            e = np.empty(K + 1)
            for j, d in enumerate(fr):
                if own[r].get(f) == j:
                    e[j] = 0.0
                else:
                    c = W_APP * _app_dist(apps[f][j], refs[r]) + W_NOTPLAYER * (1.0 - cues[f][j]["person_score"])
                    if tids[f][j] is not None and tids[f][j] in others[r]:
                        c += OTHER_TRACK_COST
                    hx = sizes[r][f]
                    if hx and not (EXPECT_SIZE[0] <= d["h"] / hx <= EXPECT_SIZE[1]):
                        c = INF        # 見込みの大きさと違う人（奥の小さい人）は代わりにしない
                    if {"too_small", "camera_front"} & set(cues[f][j]["flags"]):
                        c = INF
                    e[j] = c
                if j in banned.get(f, ()):
                    e[j] = INF
            e[K] = HOLD_COST
            if forced and r in forced and forced[r][0] == f:
                e[:] = INF
                e[forced[r][1]] = 0.0
            em.append(e)
        return em

    picks = [{}, {}]
    for _ in range(2):          # ①→②→①…と、相手が使った人を除いて選び直す
        for r in (0, 1):
            banned = {f: (j,) for f, j in picks[1 - r].items()}
            picks[r] = _viterbi(per_frame, emissions(r, banned), sizes[r])
    picks, swaps = fix_swaps(per_frame, picks, apps)
    info = {
        "own_frames": [len(own[0]), len(own[1])],
        "shown": [len(picks[0]), len(picks[1])],
        "filled_from_other_ids": [sum(1 for f, j in picks[r].items() if own[r].get(f) != j) for r in (0, 1)],
        "swaps_fixed": swaps,
    }
    return picks, info


def fix_swaps(per_frame, picks, apps):
    """2人が近づいたあとに①②が入れ替わっていないかを、区間ごとに服の色で確かめて直す。

    区間は、2人が近づく・どちらかを見失ったコマで切る。最初の区間の見た目を基準にし、
    区間を決めるたびに基準を更新する。見た目の手がかりが無ければ何もしない。"""
    n = len(per_frame)
    a, b = dict(picks[0]), dict(picks[1])

    def close(f):
        if f not in a or f not in b:
            return True
        p, q = per_frame[f][a[f]], per_frame[f][b[f]]
        return _dist(p, q) < SEG_CLOSE * max(p["h"], q["h"])

    segs, f = [], 0
    while f < n:
        if close(f):
            f += 1
            continue
        g = f
        while g + 1 < n and not close(g + 1):
            g += 1
        segs.append((f, g))
        f = g + 1
    if not segs:
        return [a, b], 0
    refs = [[], []]
    swaps = 0
    for s, (f0, f1) in enumerate(segs):
        va = [apps[k][a[k]] for k in range(f0, f1 + 1)]
        vb = [apps[k][b[k]] for k in range(f0, f1 + 1)]
        ma, mb = _ref(va), _ref(vb)
        if s > 0 and ma is not None and mb is not None and refs[0] and refs[1]:
            ra, rb = _ref(refs[0]), _ref(refs[1])
            keep = _app_dist(ma, ra) + _app_dist(mb, rb)
            swap = _app_dist(ma, rb) + _app_dist(mb, ra)
            if swap + SWAP_MARGIN < keep:
                for k in range(f0, f1 + 1):
                    a[k], b[k] = b[k], a[k]
                # 区間の後ろ（次の区間まで、片方だけ写るコマ）も入れ替える
                nxt = segs[s + 1][0] if s + 1 < len(segs) else n
                for k in range(f1 + 1, nxt):
                    ak, bk = a.pop(k, None), b.pop(k, None)
                    if bk is not None:
                        a[k] = bk
                    if ak is not None:
                        b[k] = ak
                swaps += 1
                va, vb = vb, va
        refs[0].extend(v for v in va if v is not None)
        refs[1].extend(v for v in vb if v is not None)
    return [a, b], swaps


# ============================================================================
# 4. まとめ: 出力のフレーム列・骨格の取り直しが要る枠・ログ
# ============================================================================

def _lerp_box(b0, b1, t):
    return tuple(b0[i] + (b1[i] - b0[i]) * t for i in range(4))


def predicted_boxes(per_frame, picks):
    """見失ったコマ（前後 HOLD_MAX 以内に写っている）の、選手の枠の予測。{(コマ, 役): 枠}"""
    out = {}
    n = len(per_frame)
    for r in (0, 1):
        known = sorted(picks[r])
        for a, b in zip(known, known[1:]):
            if b - a <= 1 or b - a - 1 > HOLD_MAX:
                continue
            ba, bb = per_frame[a][picks[r][a]]["bbox"], per_frame[b][picks[r][b]]["bbox"]
            for f in range(a + 1, b):
                out[(f, r)] = _lerp_box(ba, bb, (f - a) / (b - a))
        if known:   # 端: 最後に見た枠のまま少しだけ保持
            for f in range(known[-1] + 1, min(n, known[-1] + 1 + HOLD_MAX // 3)):
                out[(f, r)] = tuple(per_frame[known[-1]][picks[r][known[-1]]]["bbox"])
            for f in range(max(0, known[0] - HOLD_MAX // 3), known[0]):
                out[(f, r)] = tuple(per_frame[known[0]][picks[r][known[0]]]["bbox"])
    return out


def build_frames(per_frame, picks):
    """今までと同じ形のフレーム列。選手の枠（player_bbox）と、骨格を取り直す枠の一覧も返す。

    骨格の信頼度が低い・見失ったコマは、選手IDを消さずに枠を残し、取り直しの対象にする。"""
    pred = predicted_boxes(per_frame, picks)
    frames, repose = [], []
    for f in range(len(per_frame)):
        poses, st, boxes, state = [], [], [], []
        for r in (0, 1):
            j = picks[r].get(f)
            if j is not None:
                d = per_frame[f][j]
                boxes.append([round(float(v), 4) for v in d["bbox"]])
                kc = d.get("kconf")
                if kc is not None and kc < POSE_OK:
                    repose.append((f, r, tuple(d["bbox"]), "pose_failed"))
                    if kc < POSE_KEEP:
                        poses.append(None); st.append("undetected"); state.append("pose_failed")
                        continue
                poses.append(d["joints"]); st.append("tracked"); state.append("seen")
            else:
                pb = pred.get((f, r))
                boxes.append([round(float(v), 4) for v in pb] if pb else None)
                if pb:
                    repose.append((f, r, pb, "held"))
                poses.append(None); st.append("undetected"); state.append("held" if pb else "absent")
        frames.append({"poses": poses, "status": st, "player_bbox": boxes, "player_state": state})
    return frames, repose


def apply_repose(frames, recovered):
    """取り直した骨格を入れる。recovered: [(コマ, 役, 検出dict)]（検出dict は joints・kconf・bbox を持つ）"""
    filled = 0
    for f, r, det in recovered:
        if f >= len(frames) or det is None:
            continue
        kc = det.get("kconf") or 0.0
        if kc < POSE_KEEP:
            continue
        fr = frames[f]
        cur = fr["poses"][r]
        if cur is not None and fr.get("player_state", ["", ""])[r] == "seen":
            continue
        fr["poses"][r] = det["joints"]
        fr["status"][r] = "tracked"
        fr["player_state"][r] = "redetected"
        fr["player_bbox"][r] = [round(float(v), 4) for v in det["bbox"]]
        filled += 1
    return filled


def selection_log(per_frame, sel, picks):
    """全人物の 枠・検出の信頼度・骨格の信頼度・選手らしさ・選ばなかった理由（コマごと）。"""
    tids, cues = sel["tids"], sel["cues"]
    pair = sel.get("pair") or (None, None)
    others = set()
    for f in range(len(per_frame)):
        mine = {picks[r].get(f) for r in (0, 1)} - {None}
        if mine:
            for j, t in enumerate(tids[f]):
                if j not in mine and t is not None:
                    others.add(t)
    rows = []
    for f, fr in enumerate(per_frame):
        people = []
        for j, d in enumerate(fr):
            role = next((r for r in (0, 1) if picks[r].get(f) == j), None)
            c = cues[f][j]
            if role is not None:
                reason = "player"
            else:
                fl = list(c["flags"])
                reason = fl[0] if fl else None
                if reason is None and picks[0].get(f) is not None:
                    p = per_frame[f][picks[0][f]]
                    q = per_frame[f][picks[1][f]] if picks[1].get(f) is not None else p
                    hp = (p["h"] + q["h"]) / 2
                    if d["h"] / max(hp, 1e-6) < PAIR_SIZE_MIN:
                        reason = "size_mismatch"
                    elif abs(_foot(d) - (_foot(p) + _foot(q)) / 2) / max(hp, 1e-6) > 3 * DEPTH_SCALE:
                        reason = "depth_mismatch"
                if reason is None and tids[f][j] in others and tids[f][j] not in pair:
                    reason = "same_time_as_player"
                if reason is None:
                    reason = "lower_pair_score"
            people.append({
                "idx": j, "track": tids[f][j], "bbox": [round(float(v), 4) for v in d["bbox"]],
                "det_score": None if d.get("det_score") is None else round(float(d["det_score"]), 3),
                "pose_conf": None if d.get("kconf") is None else round(float(d["kconf"]), 3),
                "armor": c["armor"], "player_score": c["person_score"],
                "role": role, "excluded": None if role is not None else reason,
            })
        rows.append({"frame": f, "people": people})
    return rows


def write_log(rows, summary, path=None):
    """ログを書く。KENDO_SELECT_LOG_DIR（既定: 書かない）があればコマごとの JSON Lines を1本のファイルに。
    要約はいつも logging に出す。"""
    LOG.info("player_select %s", json.dumps(summary, ensure_ascii=False))
    d = path or os.environ.get("KENDO_SELECT_LOG_DIR")
    if not d:
        return None
    try:
        os.makedirs(d, exist_ok=True)
        p = os.path.join(d, time.strftime("select_%Y%m%d_%H%M%S_") + f"{os.getpid()}.jsonl")
        with open(p, "w", encoding="utf-8") as fh:
            fh.write(json.dumps({"summary": summary}, ensure_ascii=False) + "\n")
            for r in rows:
                fh.write(json.dumps(r, ensure_ascii=False) + "\n")
        return p
    except OSError as e:
        LOG.warning("player_select log write failed: %s", e)
        return None


def _label_left_right(per_frame, picks):
    """①＝最初に2人そろって写ったコマで左にいる人（その後の左右の入れ替わりでは変えない）。"""
    for f in range(len(per_frame)):
        if f in picks[0] and f in picks[1]:
            if per_frame[f][picks[0][f]]["cx"] > per_frame[f][picks[1][f]]["cx"]:
                return [picks[1], picks[0]]
            return picks
    return picks


def run(per_frame, assignments=None, roi_flags=None, forced_seed=None):
    """検出結果から、対戦選手2人を選び、追い直して、フレーム列を作る（骨格の取り直しは呼び出し側）。

    forced_seed: (コマ, [i, j]) 人が画面で選んだ2人（①, ②の順）。あればその2人のIDを使う。
    戻り値: frames, repose（骨格を取り直す枠の一覧）, info, log_rows。選べなければ frames は None。"""
    t0 = time.monotonic()
    if assignments is None:
        from tracking import run_tracking
        assignments, _, _ = run_tracking(per_frame)
    sel = select_pair(per_frame, assignments, roi_flags)
    forced = None
    if forced_seed is not None:
        f, (i, j) = forced_seed
        ti, tj = sel["tids"][f][i], sel["tids"][f][j]
        sel["pair"] = (ti, tj)
        sel["needs_confirm"] = False
        forced = {0: (f, i), 1: (f, j)}
    if sel["pair"] is None:
        info = {"mode": "player_select", "ok": False, "reason": "対戦している2人の組が見つからない"}
        return None, [], info, selection_log(per_frame, sel, [{}, {}])
    picks, finfo = follow(per_frame, sel, forced=forced)
    if forced is None:
        picks = _label_left_right(per_frame, picks)
    frames, repose = build_frames(per_frame, picks)
    rows = selection_log(per_frame, sel, picks)
    seed = seed_frame(per_frame, picks)
    info = {
        "mode": "player_select", "ok": True,
        "pair_tracks": [sel["pair"][0], sel["pair"][1]],
        "pair_score": sel["score"], "runner_up": sel["runner_up"], "needs_confirm": sel["needs_confirm"],
        "ranked_pairs": sel["ranked"],
        "seed_frame": None if seed is None else seed[0],
        "seed": None if seed is None else seed[1],
        "repose_targets": len(repose),
        "sec": round(time.monotonic() - t0, 2),
        **finfo,
    }
    return frames, repose, info, rows


def seed_frame(per_frame, picks):
    """画面で「この2人で合っていますか？」と見せるコマ: 2人とも写っていて、離れていて、2人の大きさが最大のコマ。"""
    best = None
    for f in range(len(per_frame)):
        if f in picks[0] and f in picks[1]:
            a, b = per_frame[f][picks[0][f]], per_frame[f][picks[1][f]]
            if _dist(a, b) < 0.5 * max(a["h"], b["h"]):
                continue
            s = min(a["h"], b["h"])
            if best is None or s > best[0]:
                best = (s, f, [picks[0][f], picks[1][f]])
    return None if best is None else (best[1], best[2])
