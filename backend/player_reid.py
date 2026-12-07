"""選手の見た目を覚えて追う骨格追跡（設計: docs/design/player-reid.md）。

1. 出発点のコマで選手2人を決める（面をかぶった2人を自動で提案 → 画面で「この2人で合っていますか？」）
2. 出発点の前後2秒を位置だけで追い、「その2人＝選手」「離れた人＝それ以外」として、
   その動画だけの見分け方（体の見た目の特徴 → ロジスティック回帰）を作る
3. 1人ずつ、動画全体を Viterbi で一度に選ぶ（選手らしい・無理なく動く。いなければ「出さない」）
4. 自信の高いコマで覚え直して、もう一度（×2）

手元の正解6本（重なりの場面を除く）で 正しい選手87%・別の人5%（今までの追跡は 正37%・別35%）。
VPS には torch・scikit-learn が無いので、numpy・opencv・onnxruntime だけで動かす。
"""
import gzip
import json
import math
import os
import time
import uuid

import cv2
import numpy as np

MODEL_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "models", "reid")
ONNX_PATH = os.path.join(MODEL_DIR, "r18_trunk.onnx")
MEN_PATH = os.path.join(MODEL_DIR, "men_lr.npz")
CACHE_DIR = os.environ.get("KENDO_REID_CACHE", "/root/kendo-data/reid_cache")
CACHE_KEEP_SEC = 24 * 3600

# 手元の実験でいちばん良かった設定（C:/kendo-temp/player_ai/tools/gt_reid.py）
SIM0 = 0.5          # これより選手らしさが低い人より「出さない」を選ぶ
WA = 10.0           # 選手らしさの重み
WM = 1.0            # 動いた距離の重み
STEP_MAX = 1.2      # 1コマで動ける距離（体の高さの倍）
SIZE = (0.6, 1.6)   # 1コマでの大きさの変化
ENTER = 2.0         # 出ていない ⇔ 出ているの切り替えの費用
WB = 2.0            # ①②の見分けの重み（2人が近づいたあとに入れ替わらないように）
WN = 0.0            # 面をかぶっていない人（審判など）を選ぶ費用の重み
MEN_NO = 0.3        # 面の確率がこれ未満の人に、その費用をかける
WR = 2.0            # 見失った場所から遠い所に再登場する費用の重み
REENTER_SPEED = 0.15  # 見失っている間に1コマで動けるとみなす距離（体の高さの倍）
ROUNDS = 2          # ①②を交互に選び直す回数
SELF_ROUNDS = 2     # 自信の高いコマで覚え直す回数
SPAN = 20           # 出発点の前後何コマを位置だけで追って覚えるか（2秒）
C_REG = 1.0         # ロジスティック回帰の正則化（scikit-learn の C と同じ意味）
MEN_THR = 0.7       # 出発点の候補にする面の確率
SEP = 0.5           # 出発点の2人は体の高さの0.5倍以上離れている（重なっていると見た目を覚えにくい）
MIN_H = 0.05        # これより小さく写る人は見た目を計算しない（遠くの観客）
MEN_MIN_H = 0.08    # 面の確率を計算する人の大きさ
MEN_EVERY = 3       # 面の確率は3コマに1コマだけ計算する（出発点の提案にしか使わない。10コマおきだと出発点を外す動画があった）
TOP_N = 10          # 見た目を計算するのは1コマで大きく写る上位10人まで（正解6本で選手の99.7%が入る。VPS の時間を減らす）
MEN_TOP_N = 8       # 面の確率も上位8人まで
INF = 1e9

_sess = None
_men = None


def available():
    """部品（画像AI・面の重み）がそろっているか。そろっていなければ今までの追跡を使う。"""
    return os.path.exists(ONNX_PATH) and os.path.exists(MEN_PATH)


def _session():
    global _sess
    if _sess is None:
        if not os.path.exists(ONNX_PATH):
            raise FileNotFoundError(f"選手の見た目を出す画像AIがありません: {ONNX_PATH}")
        import onnxruntime as ort
        so = ort.SessionOptions()
        so.intra_op_num_threads = int(os.environ.get("KENDO_REID_THREADS", "4"))
        # 計算が終わったあとに CPU を空回りして待たない。空回りすると、すぐ後の人物検出・姿勢推定が遅くなる
        # （VPS 実測: 30秒の動画で全体 151秒 → 292秒。この画像AIの計算そのものは21秒）
        so.add_session_config_entry("session.intra_op.allow_spinning", "0")
        so.add_session_config_entry("session.inter_op.allow_spinning", "0")
        _sess = ort.InferenceSession(ONNX_PATH, so, providers=["CPUExecutionProvider"])
    return _sess


def _men_weights():
    global _men
    if _men is None:
        if not os.path.exists(MEN_PATH):
            raise FileNotFoundError(f"面の見分けの重みがありません: {MEN_PATH}")
        z = np.load(MEN_PATH)
        _men = (z["w"].astype(np.float32), float(z["b"]))
    return _men


def _fmap(batch):
    """(n,H,W,3) の BGR 0〜255 → ResNet18 の特徴マップ (n,512,h,w)"""
    return _session().run(None, {"x": np.ascontiguousarray(batch, dtype=np.float32)})[0]


# ---- 見た目の特徴 ----------------------------------------------------------

def _largest(dets, min_h, top_n):
    """大きく写る順に top_n 人（min_h より小さい人は除く）の番号"""
    idx = sorted((i for i, d in enumerate(dets) if d["h"] >= min_h), key=lambda i: -dets[i]["h"])
    return sorted(idx[:top_n])


def _body_crop(frame, bb):
    h, w = frame.shape[:2]
    x1, y1, x2, y2 = int(bb[0] * w), int(bb[1] * h), int(bb[2] * w), int(bb[3] * h)
    x1, y1 = max(0, x1), max(0, y1)
    x2, y2 = min(w, max(x1 + 2, x2)), min(h, max(y1 + 2, y2))
    c = frame[y1:y2, x1:x2]
    return cv2.resize(c, (128, 256)) if c.size else np.full((256, 128, 3), 114, np.uint8)


def body_features(frame, dets):
    """各人の体の見た目（上半身・下半身それぞれ512を長さ1にして並べた1024）。小さく写る人は None。"""
    out = [None] * len(dets)
    idx = _largest(dets, MIN_H, TOP_N)
    for s in range(0, len(idx), 32):
        part = idx[s:s + 32]
        fm = _fmap(np.stack([_body_crop(frame, dets[i]["bbox"]) for i in part]))
        hh = fm.shape[2] // 2
        top, bot = fm[:, :, :hh].mean((2, 3)), fm[:, :, hh:].mean((2, 3))
        top /= np.maximum(np.linalg.norm(top, axis=1, keepdims=True), 1e-12)
        bot /= np.maximum(np.linalg.norm(bot, axis=1, keepdims=True), 1e-12)
        f = np.concatenate([top, bot], 1).astype(np.float16)
        for k, i in enumerate(part):
            out[i] = f[k]
    return out


COLOR_DIM = 96      # 服の色: 色合い12×明るさ4 を上半身・下半身で


def color_features(frame, dets, all_people=False):
    """各人の服の色の分布（①②を見分けるため。体の見た目の特徴より2人の違いが出やすい）。
    体の特徴と同じ人（大きく写る上位 TOP_N 人）だけ計算する。all_people=True なら全員（手元の試験用）。"""
    out = [None] * len(dets)
    idx = [i for i, d in enumerate(dets) if d["h"] >= MIN_H] if all_people else _largest(dets, MIN_H, TOP_N)
    for i in idx:
        hsv = cv2.cvtColor(_body_crop(frame, dets[i]["bbox"]), cv2.COLOR_BGR2HSV)
        parts = []
        for part in (hsv[:128], hsv[128:]):
            h = cv2.calcHist([part], [0, 1], None, [12, 4], [0, 180, 0, 256]).flatten()
            parts.append(np.sqrt(h / max(1.0, float(h.sum()))))
        out[i] = np.concatenate(parts).astype(np.float16)
    return out


def _head_xy(d):
    n = (d.get("joints") or {}).get("nose")
    if n:
        return n["x"], n["y"]
    return (d["bbox"][0] + d["bbox"][2]) / 2, d["bbox"][1] + 0.08 * d["h"]


def _head_crop(frame, d):
    H, W = frame.shape[:2]
    x, y = _head_xy(d)
    s = max(8, int(0.13 * d["h"] * H))
    pad = cv2.copyMakeBorder(frame, s, s, s, s, cv2.BORDER_CONSTANT, value=(114, 114, 114))
    cx, cy = int(x * W) + s, int(y * H) + s
    c = pad[max(0, cy - s):cy + s, max(0, cx - s):cx + s]
    c = cv2.resize(c, (96, 96)) if c.size else np.full((96, 96, 3), 114, np.uint8)
    return cv2.resize(c, (160, 160), interpolation=cv2.INTER_LINEAR)


def head_men_prob(frame, dets):
    """各人が面をかぶっている確率（小さく写る人は None）。"""
    w, b = _men_weights()
    out = [None] * len(dets)
    idx = _largest(dets, MEN_MIN_H, MEN_TOP_N)
    for s in range(0, len(idx), 32):
        part = idx[s:s + 32]
        f = _fmap(np.stack([_head_crop(frame, dets[i]) for i in part])).mean((2, 3))
        p = 1.0 / (1.0 + np.exp(-(f @ w + b)))
        for k, i in enumerate(part):
            out[i] = float(p[k])
    return out


# ---- 出発点 ----------------------------------------------------------------

def _valid_pair(a, b):
    from tracking import _valid_pair as vp
    return vp(a, b)


def propose_seed(per_frame):
    """面をかぶった2人がはっきり写っているコマと、その2人（左, 右）。見つからなければ None。"""
    best = None
    for f, dets in enumerate(per_frame):
        hi = sorted(((d.get("menp"), j) for j, d in enumerate(dets) if d.get("menp") is not None and d["menp"] >= MEN_THR
                     and d.get("feat") is not None), reverse=True)
        if len(hi) < 2:
            continue
        for x in range(min(4, len(hi))):
            for y in range(x + 1, min(4, len(hi))):
                a, b = dets[hi[x][1]], dets[hi[y][1]]
                if not _valid_pair(a, b):
                    continue
                if math.hypot(a["cx"] - b["cx"], a["cy"] - b["cy"]) < SEP * max(a["h"], b["h"]):
                    continue
                others = [p for p, j in hi if j not in (hi[x][1], hi[y][1])]
                sc = hi[x][0] + hi[y][0] - (max(others) if others else 0.0) + 0.5 * min(a["h"], b["h"]) / max(a["h"], b["h"])
                # 前後の場面でも、同じあたりに面をかぶった人が続けて2人とも見えているか（たまたまの組を選ばない）
                sc += SUPPORT_W * _support(per_frame, f, a, b)
                if best is None or sc > best[0]:
                    best = (sc, f, [hi[x][1], hi[y][1]])
    if best is None:
        return None
    _, f, pair = best
    return f, _left_right(per_frame[f], pair)


SUPPORT_SPAN = 30   # 前後3秒
SUPPORT_W = 1.0     # 前後の続きの重み（0.3 だと1コマだけの組を選ぶ動画があった。1.0 で正解6本すべて出発点が正しい）


def _support(per_frame, f, a, b):
    """前後 SUPPORT_SPAN コマで、a・b それぞれの近く（体の高さの0.3×離れたコマ数/3 以内）に面をかぶった人がいた割合"""
    hit = n = 0
    for g in range(max(0, f - SUPPORT_SPAN), min(len(per_frame), f + SUPPORT_SPAN + 1)):
        if g == f:
            continue
        ms = [d for d in per_frame[g] if d.get("menp") is not None]
        if not ms:
            continue
        n += 1
        ok = 0
        for p in (a, b):
            r = max(0.3, 0.1 * abs(g - f)) * p["h"]
            if any(d["menp"] >= MEN_THR and math.hypot(d["cx"] - p["cx"], d["cy"] - p["cy"]) <= r for d in ms):
                ok += 1
        hit += ok == 2
    return hit / n if n else 0.0


def _left_right(dets, pair):
    i, j = pair
    return [i, j] if dets[i]["cx"] <= dets[j]["cx"] else [j, i]


# ---- その動画だけの見分け方 ------------------------------------------------

def _apart(q, p):
    return math.hypot(q["cx"] - p["cx"], q["cy"] - p["cy"]) / max(p["h"], 1e-6) > 0.5


def learn_examples(per_frame, feats, seed_frame, seeds, by_role=None, span=None):
    """出発点の2人を前後 SPAN コマだけ位置で追い、本人たち＝選手、離れた人＝それ以外の例を集める。
    by_role（[[], []]）を渡すと、①・②それぞれの例も入れる（2人を見分けるため）。"""
    pos, neg = [], []
    n = len(per_frame)
    SPAN_ = SPAN if span is None else span
    for step in (1, -1):
        cur = {r: per_frame[seed_frame][j] for r, j in enumerate(seeds)}
        curj = {r: j for r, j in enumerate(seeds)}
        f = seed_frame
        while 0 <= f < n and abs(f - seed_frame) <= SPAN_ and cur:
            if f != seed_frame:
                nxt = {}
                for r, p in cur.items():
                    best = None
                    for j, q in enumerate(per_frame[f]):
                        dd = math.hypot(q["cx"] - p["cx"], q["cy"] - p["cy"]) / max(p["h"], 1e-6)
                        if dd < 0.3 and (best is None or dd < best[0]):
                            best = (dd, j)
                    if best:
                        nxt[r] = best[1]
                if len(set(nxt.values())) < len(nxt):     # 2人が同じ人に重なったら止める
                    break
                curj = nxt
                cur = {r: per_frame[f][j] for r, j in nxt.items()}
            for j, q in enumerate(per_frame[f]):
                e = feats[f][j]
                if e is None:
                    continue
                if j in curj.values():
                    pos.append(e)
                    if by_role is not None:
                        by_role[[r for r, jj in curj.items() if jj == j][0]].append(e)
                elif all(_apart(q, p) for p in cur.values()):
                    neg.append(e)
            f += step
    return pos, neg


def fit_logreg(X, y, C=C_REG, iters=50):
    """scikit-learn の LogisticRegression(C, class_weight="balanced") と同じ問題をニュートン法で解く。
    最小化: 0.5|w|^2 + C Σ s_i log(1+exp(-y_i(w·x_i+b)))  （b は罰しない、s_i はクラスの数で釣り合わせる重み）"""
    X = np.asarray(X, dtype=np.float64)
    y = np.asarray(y, dtype=np.float64)
    n, d = X.shape
    n1 = max(1.0, y.sum()); n0 = max(1.0, n - y.sum())
    s = np.where(y > 0.5, n / (2 * n1), n / (2 * n0))
    Xb = np.hstack([X, np.ones((n, 1))])
    beta = np.zeros(d + 1)
    reg = np.ones(d + 1); reg[-1] = 0.0

    def loss(bv):
        z = Xb @ bv
        return 0.5 * np.sum(reg * bv * bv) + C * np.sum(s * (np.logaddexp(0, z) - y * z))

    cur = loss(beta)
    for _ in range(iters):
        z = Xb @ beta
        p = 1.0 / (1.0 + np.exp(-z))
        g = reg * beta + C * (Xb.T @ (s * (p - y)))
        wv = C * s * p * (1 - p)
        Hm = (Xb * wv[:, None]).T @ Xb + np.diag(reg + 1e-8)
        try:
            step = np.linalg.solve(Hm, g)
        except np.linalg.LinAlgError:
            step = g
        t = 1.0
        while t > 1e-6:
            nb = beta - t * step
            nl = loss(nb)
            if nl <= cur:
                break
            t *= 0.5
        if cur - nl < 1e-9 * max(1.0, abs(cur)):
            beta, cur = nb, nl
            break
        beta, cur = nb, nl
    return beta[:-1].astype(np.float32), float(beta[-1])


def _probs(feats, w, b):
    """コマごと・人ごとの選手らしさ（見た目の特徴が無い人は0）"""
    out = []
    for fs in feats:
        p = np.zeros(len(fs), np.float64)
        idx = [j for j, e in enumerate(fs) if e is not None]
        if idx:
            X = np.stack([fs[j] for j in idx]).astype(np.float32)
            p[idx] = 1.0 / (1.0 + np.exp(-(X @ w + b)))
        out.append(p)
    return out


# ---- 動画全体で一度に選ぶ ----------------------------------------------------

def viterbi(per_frame, prob, seed_frame, seed_j, banned, role_q=None):
    """1人ぶんの並びを選ぶ。戻り値 {コマ: (番号, 選手らしさ)}（出していないコマは入らない）。"""
    n = len(per_frame)
    back = []
    prev = None
    pcx = pcy = ph = None
    # 「出ていない」状態が覚えている、最後に見えた場所（cx, cy, h）と、見失ってからのコマ数。
    # 見失った所から遠い人に急に再登場する（＝もう1人の選手に乗り移る）ことを防ぐ
    lost = None
    for f in range(n):
        dets = per_frame[f]
        K = len(dets)
        cx = np.array([d["cx"] for d in dets], np.float64)
        cy = np.array([d["cy"] for d in dets], np.float64)
        hh = np.array([d["h"] for d in dets], np.float64)
        em = np.empty(K + 1)
        em[:K] = WA * (1 - prob[f])
        em[K] = WA * (1 - SIM0)
        if role_q is not None:
            # ①②のどちらに見えるか（2人を見分ける）。迷う人（0.5）と出さないときは同じ費用
            em[:K] += WB * (1 - role_q[f])
            em[K] += WB * 0.5
        if WN > 0:
            # 面をかぶっていない人（審判・観客）は選手にしない。面の確率を計算したコマだけ効く
            for j, d in enumerate(dets):
                mp = d.get("menp")
                if mp is not None and mp < MEN_NO:
                    em[j] += WN * (MEN_NO - mp) / MEN_NO
        for j in banned.get(f, ()):
            if j < K:
                em[j] = INF
        if f == seed_frame:
            em[:] = INF
            em[seed_j] = 0.0
        if prev is None:
            cost = em.copy()
            back.append(None)
        else:
            PK = len(pcx)
            tr = np.full((PK + 1, K + 1), INF)
            if PK and K:
                phs = np.maximum(ph, 1e-6)[:, None]
                r = hh[None, :] / phs
                dist = np.hypot(cx[None, :] - pcx[:, None], cy[None, :] - pcy[:, None]) / phs
                ok = (r >= SIZE[0]) & (r <= SIZE[1]) & (dist <= STEP_MAX)
                tr[:PK, :K] = np.where(ok, WM * dist + np.abs(np.log(np.maximum(r, 1e-9))), INF)
            tr[PK, :K] = ENTER          # 出ていない → 現れる
            if lost is not None and K and WR > 0:
                # 見失った場所から、見失っていた間に動ける距離より遠い所に現れるほど高くつく
                lx, ly, lh, age = lost
                far = np.hypot(cx - lx, cy - ly) / max(lh, 1e-6) - REENTER_SPEED * age
                tr[PK, :K] += WR * np.maximum(0.0, far)
            tr[:PK, K] = ENTER          # 見失う
            tr[PK, K] = 0.0             # 出ていないまま
            tot = prev[:, None] + tr
            bi = tot.argmin(0)
            cost = tot[bi, np.arange(K + 1)] + em
            back.append(bi)
            # 「出ていない」状態の、最後に見えた場所を引き継ぐ
            src = int(bi[K])
            if src < PK:
                lost = (float(pcx[src]), float(pcy[src]), float(ph[src]), 1)
            elif lost is not None:
                lost = (lost[0], lost[1], lost[2], lost[3] + 1)
        prev = cost
        pcx, pcy, ph = cx, cy, hh
    path = [int(prev.argmin())]
    for f in range(n - 1, 0, -1):
        path.append(int(back[f][path[-1]]))
    path.reverse()
    picks = {}
    for f, j in enumerate(path):
        if j < len(per_frame[f]):
            picks[f] = (j, float(prob[f][j]))
    return picks


def _more_examples(per_frame, feats, picks, prob, every=5, conf=0.8, by_role=None, role_q=None, role_feats=None):
    pos, neg = [], []
    frames = sorted(set(picks[0]) | set(picks[1]))
    for f in frames[::every]:
        mine = [picks[r][f] for r in range(2) if f in picks[r]]
        if not mine or min(prob[f][j] for j, _ in mine) < conf:
            continue
        if by_role is not None and role_q is not None:
            # ①②それぞれ、はっきりその人に見えるコマだけ、2人を見分ける例に足す
            for r in range(2):
                if f in picks[r]:
                    j = picks[r][f][0]
                    qq = role_q[f][j] if r == 0 else 1 - role_q[f][j]
                    rf = (role_feats or feats)[f][j]
                    if qq >= conf and rf is not None:
                        by_role[r].append(rf)
        ps = [per_frame[f][j] for j, _ in mine]
        for j, q in enumerate(per_frame[f]):
            e = feats[f][j]
            if e is None:
                continue
            if any(j == m[0] for m in mine):
                pos.append(e)
            elif all(_apart(q, p) for p in ps):
                neg.append(e)
    return pos, neg


SEGMENT_VOTE = True
SEG_CLOSE = 0.6     # 2人の中心がこれ（体の高さの倍）より近いコマで区間を切る（入れ替わりが起きうる所）


def _vote_segments(per_frame, picks, role_q):
    """①②を「区間ごと」に決め直す。1コマの見た目だけでは①②を8割しか当てられないが、
    2人が離れて続けて写っている区間の合計で決めれば、ずっと確かになる。
    区間は、2人が近づく・重なる・どちらかを見失ったコマで切る。区間の中では入れ替えない。"""
    n = len(per_frame)
    a, b = dict(picks[0]), dict(picks[1])

    def close(f):
        if f not in a or f not in b:
            return True
        p, q = per_frame[f][a[f][0]], per_frame[f][b[f][0]]
        return math.hypot(p["cx"] - q["cx"], p["cy"] - q["cy"]) < SEG_CLOSE * max(p["h"], q["h"])

    swaps = 0
    f = 0
    while f < n:
        if f not in a and f not in b:
            f += 1
            continue
        g = f
        # どちらか一方しか出ていないコマも区間に入れる（その間に見失った方が別の人に変わることは無い）
        if not close(f):
            while g + 1 < n and not close(g + 1):
                g += 1
        seg = range(f, g + 1)
        # ①に見える度合いの合計（①の人で高く、②の人で低ければ今のまま）
        s = 0.0
        for k in seg:
            if k in a: s += role_q[k][a[k][0]] - 0.5
            if k in b: s -= role_q[k][b[k][0]] - 0.5
        both = all(k in a and k in b for k in seg)
        if s < 0 and both:      # 片方しか出ていないコマは決め直さない（見失った方の印が無く、決め手が弱い）
            for k in seg:
                a_k, b_k = a.pop(k, None), b.pop(k, None)
                if b_k is not None: a[k] = b_k
                if a_k is not None: b[k] = a_k
            swaps += 1
        f = g + 1
    return [a, b], swaps


ID_W = 3.0      # ①②を見分けるときの服の色の重み


def track(per_frame, feats, seed_frame, seeds, id_feats=None):
    """出発点の2人（左＝①, 右＝②）を動画全体で追い、今までと同じ形のフレーム列を返す。"""
    seeds = _left_right(per_frame[seed_frame], seeds)
    if feats[seed_frame][seeds[0]] is None or feats[seed_frame][seeds[1]] is None:
        raise ValueError("出発点の人が小さすぎて見た目を覚えられません")
    # ①②を見分ける特徴: 体の特徴＋服の色（服の色があれば。無ければ検出の "color" から）
    if id_feats is None and any(d.get("color") is not None for fr in per_frame for d in fr):
        id_feats = [[d.get("color") for d in fr] for fr in per_frame]
    if id_feats is not None:
        rfeats = [[None if (e is None or c is None) else np.concatenate([np.asarray(e, np.float32), ID_W * np.asarray(c, np.float32)])
                   for e, c in zip(fe, fc)] for fe, fc in zip(feats, id_feats)]
    else:
        rfeats = feats
    by_role = [[], []]
    # 出発点の前後 SPAN コマで、選手とそれ以外の例を集める。人の少ない動画（画面に3人ほど）では
    # 「それ以外」が足りないことがあるので、足りなければ範囲を3倍・10倍に広げて集め直す
    for mult in (1, 3, 10):
        span = SPAN * mult
        pos, neg = learn_examples(per_frame, feats, seed_frame, seeds, span=span)
        if len(pos) >= 2 and len(neg) >= 2:
            break
    learn_examples(per_frame, rfeats, seed_frame, seeds, by_role, span=span)
    if len(pos) < 2 or len(neg) < 2:
        raise ValueError("選手とそれ以外の例が足りません")
    w, b = fit_logreg(pos + neg, [1] * len(pos) + [0] * len(neg))
    prob = _probs(feats, w, b)

    def fit_roles(ra, rb):
        """①に見えるか（②なら0）の見分け方。例が足りなければ使わない"""
        if WB <= 0 or len(ra) < 2 or len(rb) < 2:
            return None
        wq, bq = fit_logreg(ra + rb, [1] * len(ra) + [0] * len(rb))
        return _probs(rfeats, wq, bq)

    role_q = fit_roles(*by_role)
    picks = [{}, {}]
    for it in range(1 + SELF_ROUNDS):
        if it > 0:
            more_role = [[], []]
            p2, n2 = _more_examples(per_frame, feats, picks, prob, by_role=more_role, role_q=role_q, role_feats=rfeats)
            w, b = fit_logreg(pos + p2 + neg + n2, [1] * (len(pos) + len(p2)) + [0] * (len(neg) + len(n2)))
            prob = _probs(feats, w, b)
            role_q = fit_roles(by_role[0] + more_role[0], by_role[1] + more_role[1])
        for _ in range(ROUNDS):
            for role in (0, 1):
                banned = {f: (j,) for f, (j, _) in picks[1 - role].items()}
                rq = None if role_q is None else (role_q if role == 0 else [1 - q for q in role_q])
                picks[role] = viterbi(per_frame, prob, seed_frame, seeds[role], banned, rq)
    swaps = 0
    if role_q is not None and SEGMENT_VOTE:
        picks, swaps = _vote_segments(per_frame, picks, role_q)
    frames = []
    for f in range(len(per_frame)):
        poses, st = [], []
        for role in (0, 1):
            pk = picks[role].get(f)
            if pk:
                poses.append(per_frame[f][pk[0]]["joints"]); st.append("tracked")
            else:
                poses.append(None); st.append("undetected")
        frames.append({"poses": poses, "status": st})
    info = {
        "mode": "player_reid",
        "seed_frame": seed_frame,
        "seed": seeds,
        "examples": [len(pos), len(neg)],
        "shown": [len(picks[0]), len(picks[1])],
        "segment_swaps": swaps,
    }
    return frames, info


# ---- 選び直し用の保存 --------------------------------------------------------

def save_cache(per_frame, fps, sampled_times):
    """選び直し（/retrack）のために、追跡に要る分だけ保存して、キーを返す。"""
    os.makedirs(CACHE_DIR, exist_ok=True)
    now = time.time()
    for name in os.listdir(CACHE_DIR):        # 古いものを消す
        p = os.path.join(CACHE_DIR, name)
        try:
            if now - os.path.getmtime(p) > CACHE_KEEP_SEC:
                os.remove(p)
        except OSError:
            pass
    token = uuid.uuid4().hex
    feats, colors, off, dets = [], [], [0], []
    for fr in per_frame:
        for d in fr:
            e = d.get("feat")
            feats.append(e if e is not None else np.zeros(1024, np.float16))
            c = d.get("color")
            colors.append(c if c is not None else np.zeros(COLOR_DIM, np.float16))
            dets.append({"joints": d["joints"], "cx": d["cx"], "cy": d["cy"], "h": d["h"],
                         "bbox": list(d["bbox"]), "has": e is not None, "hasc": d.get("color") is not None,
                         # 見た目の部品が無いときの選び直し（player_select.py）で使う手がかり
                         "kconf": d.get("kconf"), "skin": d.get("skin"), "torso_v": d.get("torso_v"),
                         "det_score": d.get("det_score")})
        off.append(off[-1] + len(fr))
    np.savez_compressed(os.path.join(CACHE_DIR, token + ".npz"),
                        feat=np.array(feats, np.float16).reshape(-1, 1024),
                        color=np.array(colors, np.float16).reshape(-1, COLOR_DIM), off=np.array(off, np.int64))
    with gzip.open(os.path.join(CACHE_DIR, token + ".json.gz"), "wt", encoding="utf-8") as f:
        json.dump({"fps": fps, "sampled_times": list(sampled_times), "dets": dets}, f)
    return token


def load_cache(token):
    """保存した追跡の材料を読む。無い・古いときは None。"""
    if not token or not all(c in "0123456789abcdef" for c in token) or len(token) != 32:
        return None
    npz = os.path.join(CACHE_DIR, token + ".npz")
    js = os.path.join(CACHE_DIR, token + ".json.gz")
    if not (os.path.exists(npz) and os.path.exists(js)):
        return None
    if time.time() - os.path.getmtime(npz) > CACHE_KEEP_SEC:
        return None
    z = np.load(npz)
    with gzip.open(js, "rt", encoding="utf-8") as f:
        meta = json.load(f)
    feat, off, flat = z["feat"], z["off"], meta["dets"]
    color = z["color"] if "color" in z.files else None
    per_frame, feats = [], []
    for i in range(len(off) - 1):
        fr, fs = [], []
        for k in range(int(off[i]), int(off[i + 1])):
            d = flat[k]
            fr.append({"joints": d["joints"], "cx": d["cx"], "cy": d["cy"], "h": d["h"], "bbox": tuple(d["bbox"]),
                       "color": color[k] if (color is not None and d.get("hasc")) else None,
                       "kconf": d.get("kconf") if d.get("kconf") is not None else 0.5, "skin": d.get("skin"),
                       "torso_v": d.get("torso_v"), "det_score": d.get("det_score")})
            fs.append(feat[k] if d["has"] else None)
        per_frame.append(fr)
        feats.append(fs)
    return per_frame, feats, meta["fps"], meta["sampled_times"]


def candidates(dets):
    """出発点のコマで、画面で選べる人（小さく写る人は除く）。
    見た目の特徴が無いとき（部品が無いサーバー）は大きさだけで決める（選び直しは player_select.py が行う）"""
    return [{"idx": j, "bbox": [round(float(v), 4) for v in d["bbox"]]} for j, d in enumerate(dets)
            if d.get("feat") is not None or d["h"] >= MIN_H]
