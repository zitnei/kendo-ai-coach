"""音と骨格で打突を見つける。

骨格（1秒10コマ）だけでは、拳の動きから打突を当てられなかった
（正解の打突186本・動画6本、動画を1本ずつ外した採点で 見つけた37%・出した中の正しさ28%）。
竹刀が当たる音・踏み込みの音は1/100秒の細かさで取れるので、
  1. 音の立ち上がり（直前0.3秒より RISE_DB 以上大きい山）を候補にする（正解の91%が入る）
  2. その瞬間の音の形＋2人の骨格の動きから「この試合の打突か」（場の点）
  3. 2人それぞれの骨格の動きから「この選手が打ったか」（選手の点）
を学習した木（勾配ブースティング）で出し、場の点×選手の点 を打突らしさにする。
同じ採点で 見つけた54%・正しさ52%（2026-12-04）。

学習は tools/train_strike_sound.py（このファイルの特徴の計算をそのまま使う）。
重みは models/strike_sound.json。sklearn は学習のときだけ要る（本番は numpy だけ）。
音は ffmpeg で取り出す。ffmpeg が無い・音が無い動画では None を返し、アプリは骨格だけの方法に戻る。
"""
import json
import os
import shutil
import subprocess

import numpy as np

SR = 16000
N_FFT = 512
HOP = 160            # 1/100秒
RISE_DB = 4.0        # 候補にする立ち上がり
MIN_GAP = 25         # 候補どうしの間（1/100秒）
MODEL_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "models", "strike_sound.json")
_model = None


def ffmpeg_exe():
    exe = os.environ.get("KENDO_FFMPEG") or shutil.which("ffmpeg")
    if exe:
        return exe
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return None


def load_audio(video_path, timeout=120):
    """動画の音（モノラル16kHz、-1〜1）。取れなければ None"""
    exe = ffmpeg_exe()
    if not exe:
        return None
    try:
        raw = subprocess.run([exe, "-v", "error", "-i", video_path, "-vn", "-ac", "1", "-ar", str(SR), "-f", "s16le", "-"],
                             capture_output=True, timeout=timeout).stdout
    except Exception:
        return None
    if len(raw) < SR * 2:      # 1秒未満は音なし扱い
        return None
    return np.frombuffer(raw[:len(raw) // 2 * 2], np.int16).astype(np.float32) / 32768


def _mel_fb(nf=N_FFT // 2 + 1, nm=40):
    f = np.linspace(0, SR / 2, nf)
    m = lambda h: 2595 * np.log10(1 + h / 700)
    im = lambda q: 700 * (10 ** (q / 2595) - 1)
    pts = im(np.linspace(m(100), m(SR / 2), nm + 2))
    fb = np.zeros((nm, nf))
    for i in range(nm):
        a, b, c = pts[i:i + 3]
        fb[i] = np.clip(np.minimum((f - a) / (b - a), (c - f) / (c - b)), 0, None)
    return fb


_FB = _mel_fb()


class Sound:
    """音の強さの列（1/100秒ごと）"""

    def __init__(self, x):
        w = np.hanning(N_FFT).astype(np.float32)
        P = []
        fr = np.lib.stride_tricks.sliding_window_view(x, N_FFT)[::HOP]
        for a in range(0, len(fr), 4000):       # 長い動画でメモリを食わないよう分けて計算
            P.append(np.abs(np.fft.rfft(fr[a:a + 4000] * w, axis=1)) ** 2)
        P = np.concatenate(P) if P else np.zeros((0, N_FFT // 2 + 1))
        self.M = 10 * np.log10(P @ _FB.T + 1e-10)
        self.e = 10 * np.log10(P.sum(1) + 1e-10)
        self.hi = 10 * np.log10(P[:, 64:].sum(1) + 1e-10)      # 2kHzより上
        self.lo = 10 * np.log10(P[:, :32].sum(1) + 1e-10)      # 1kHzより下
        self.flux = np.r_[0, np.clip(np.diff(self.M, axis=0), 0, None).sum(1)] if len(P) else np.zeros(0)
        self.med = float(np.median(self.e)) if len(P) else 0.0

    def onsets(self):
        e, out, last = self.e, [], -99
        for i in range(30, len(e) - 60):
            if e[i] - e[i - 30:i - 2].mean() > RISE_DB and e[i] >= e[i - 1] and e[i] >= e[i + 1] and i - last > MIN_GAP:
                out.append(i)
                last = i
        return out

    def features(self, i):
        e, hi, lo, M, flux = self.e, self.hi, self.lo, self.M, self.flux
        b = e[i - 30:i - 2].mean()
        return [e[i] - b, hi[i] - hi[i - 30:i - 2].mean(), lo[i] - lo[i - 30:i - 2].mean(), e[i] - self.med,
                flux[i - 2:i + 3].max(), flux[i - 30:i - 2].mean(), e[i + 5:i + 50].mean() - b, e[i + 50:i + 60].mean() - b,
                hi[i] - lo[i], e[i - 100:i].std() if i > 100 else 0.0, e[i:i + 15].max() - e[i + 15:i + 30].mean(),
                float(np.argmax(M[i])), float((M[i] > M[i].max() - 10).sum())]


# ---------- 骨格の特徴 ----------
def _k(p, n):
    v = (p or {}).get(n)
    return (v["x"], v["y"]) if isinstance(v, dict) and "x" in v else None


def _mid(p, a, b):
    A, B = _k(p, a), _k(p, b)
    if A and B:
        return ((A[0] + B[0]) / 2, (A[1] + B[1]) / 2)
    return A or B


def _pose(frames, j, r):
    if not (0 <= j < len(frames)):
        return None
    ps = frames[j].get("poses") or []
    return ps[r] if len(ps) > r and ps[r] else None


def frame_times(frames, fps=10):
    return np.array([f.get("source_time_sec", i / fps) for i, f in enumerate(frames)], float)


def _nz(a, f):
    a = np.asarray(a, float)
    ok = ~np.isnan(a)
    return float(f(a[ok])) if ok.any() else np.nan


def pair_features(frames, i):
    """2人まとめての動き（9個）"""
    def hipc(p):
        a, b = _k(p, "left_hip"), _k(p, "right_hip")
        return ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) if a and b else None

    def size(p):
        a, b = _k(p, "left_shoulder"), _k(p, "left_hip")
        return abs(a[1] - b[1]) if a and b else None

    ws, seen, rise = [], [], []
    for r in (0, 1):
        best = n = up = 0
        for j in range(max(1, i - 4), min(len(frames), i + 4)):
            p0, p1 = _pose(frames, j - 1, r), _pose(frames, j, r)
            if not p0 or not p1:
                continue
            n += 1
            s = size(p1) or 0.1
            for w in ("left_wrist", "right_wrist"):
                a, b = _k(p0, w), _k(p1, w)
                if a and b:
                    best = max(best, float(np.hypot(b[0] - a[0], b[1] - a[1])) / s)
                    up = max(up, (a[1] - b[1]) / s)
        ws.append(best)
        seen.append(n / 8)
        rise.append(up)

    def dist(j):
        p0, p1 = _pose(frames, j, 0), _pose(frames, j, 1)
        if not p0 or not p1:
            return None
        a, b, s = hipc(p0), hipc(p1), (size(p0) or 0.1)
        return abs(a[0] - b[0]) / s if a and b else None

    d0, dm, dp = dist(i), dist(i - 5), dist(i + 5)
    nan = np.nan
    return [max(ws), min(ws), sum(ws), max(rise), max(seen), min(seen), d0 if d0 is not None else nan,
            (dm - d0) if d0 is not None and dm is not None else nan, (dp - d0) if d0 is not None and dp is not None else nan]


def player_features(frames, i, r):
    """選手 r から見た動き（27個）: 自分10・相手10・距離1・自分−相手6"""
    def series(q):
        W, H, Sh, sc = [], [], [], 0.15
        for j in range(i - 6, i + 7):
            p = _pose(frames, j, q)
            if p:
                h, s = _mid(p, "left_hip", "right_hip"), _mid(p, "left_shoulder", "right_shoulder")
                if h and s and abs(h[1] - s[1]) > 0.01:
                    sc = abs(h[1] - s[1])
                W.append(_mid(p, "left_wrist", "right_wrist")); H.append(h); Sh.append(s)
            else:
                W.append(None); H.append(None); Sh.append(None)
        return W, H, Sh, sc

    def feats(W, H, Sh, sc, Hopp):
        wy = [w[1] if w else np.nan for w in W]
        wx = [w[0] if w else np.nan for w in W]
        dv = np.diff(wy) / sc
        sp = np.hypot(np.diff(wx), np.diff(wy)) / sc
        c = slice(3, 9)
        hx = [h[0] if h else np.nan for h in H]
        ox = [h[0] if h else np.nan for h in Hopp]
        fac = 0.0 if (np.all(np.isnan(ox)) or np.all(np.isnan(hx))) else float(np.sign(np.nanmean(ox) - np.nanmean(hx)))
        adv = (_nz(hx[7:], np.mean) - _nz(hx[:6], np.mean)) * fac / sc if fac else np.nan
        up = [(s[1] - w[1]) / sc if (s and w) else np.nan for s, w in zip(Sh, W)]
        reach = _nz([(w[0] - h[0]) * fac / sc if (w and h) else np.nan for w, h in zip(W[4:9], H[4:9])], np.max) if fac else np.nan
        return [_nz(dv[c], np.max), _nz(dv[c], np.min), _nz(sp[c], np.max), _nz(sp, np.mean),
                float(np.mean([w is not None for w in W])), adv, _nz(up[:8], np.max), _nz(up[5:9], np.mean), sc, reach]

    Wm, Hm, Sm, scm = series(r)
    Wo, Ho, So, sco = series(1 - r)
    fm, fo = feats(Wm, Hm, Sm, scm, Ho), feats(Wo, Ho, So, sco, Hm)
    hm = Hm[6] or next((h for h in Hm if h), None)
    ho = Ho[6] or next((h for h in Ho if h), None)
    d = float(np.hypot(hm[0] - ho[0], hm[1] - ho[1])) / scm if hm and ho else np.nan
    return fm + fo + [d] + [a - b if not (np.isnan(a) or np.isnan(b)) else np.nan for a, b in zip(fm[:6], fo[:6])]


def sound_events(sound):
    """音だけで決まる部分: [(時刻, 音の特徴13)]。選び直し（/retrack）のために保存できる"""
    return [(i / 100, [float(v) for v in sound.features(i)]) for i in sound.onsets()]


def candidates_from_events(events, frames, fps=10, until=None):
    """候補ごとの (時刻, コマ, 場の特徴22, [選手0の特徴49, 選手1の特徴49])"""
    ts = frame_times(frames, fps)
    out = []
    if not len(ts):
        return out
    for t, af in events:
        if until is not None and t > until:
            continue
        if t < ts[0] - 0.5 or t > ts[-1] + 0.5:
            continue
        fi = int(np.argmin(np.abs(ts - t)))
        ev = list(af) + pair_features(frames, fi)
        out.append((t, fi, ev, [ev + player_features(frames, fi, r) for r in (0, 1)]))
    return out


def candidates(sound, frames, fps=10, until=None):
    return candidates_from_events(sound_events(sound), frames, fps, until)


# ---------- 学習した木 ----------
def _predict(trees, X):
    """trees: {"base": 数, "trees": [{"f","t","m","l","r","v"} …]}（sklearn の HistGradientBoosting と同じ読み方）"""
    X = np.asarray(X, float)
    raw = np.full(len(X), trees["base"], float)
    for tr in trees["trees"]:
        f, th, ml, L, R, v = (np.asarray(tr[k]) for k in ("f", "t", "m", "l", "r", "v"))
        node = np.zeros(len(X), int)
        for _ in range(64):
            leaf = L[node] < 0
            if leaf.all():
                break
            x = X[np.arange(len(X)), np.where(leaf, 0, f[node])]
            left = np.where(np.isnan(x), ml[node].astype(bool), x <= th[node])
            node = np.where(leaf, node, np.where(left, L[node], R[node]))
        raw += v[node]
    return 1 / (1 + np.exp(-raw))


def load_model(path=MODEL_PATH):
    global _model
    if _model is None:
        with open(path, encoding="utf-8") as f:
            _model = json.load(f)
    return _model


def score(cands, model, with_event=False):
    """候補ごとの [選手0の打突らしさ, 選手1の打突らしさ]。with_event なら (それ, 左右を問わない打突らしさ)"""
    if not cands:
        return (np.zeros((0, 2)), np.zeros(0)) if with_event else np.zeros((0, 2))
    pe = _predict(model["event"], [c[2] for c in cands])
    pp = np.stack([pe * _predict(model["player"], [c[3][r] for c in cands]) for r in (0, 1)], axis=1)
    return (pp, pe) if with_event else pp


def annotate(video_path, frames, fps=10, events=None):
    """コマに音の打突らしさを付ける。fr["snd_ev"] = 左右を問わない打突らしさ、fr["snd"] = [選手0, 選手1]（左右の見当）。
    最初のコマに snd_model（版）・snd_thr・snd_ev_thr（しきい値）を付ける＝「音で見た」印。
    events を渡すと動画を読まずにそれを使う（選び直しのとき）。返り値の events は保存用。"""
    if os.environ.get("KENDO_STRIKE_SOUND", "1") == "0":
        return {"enabled": False}
    if not frames or not os.path.exists(MODEL_PATH):
        return {"enabled": False, "reason": "no_model" if frames else "no_frames"}
    if events is None:
        x = load_audio(video_path)
        if x is None:
            return {"enabled": False, "reason": "no_audio"}
        events = sound_events(Sound(x))
    model = load_model()
    cands = candidates_from_events(events, frames, fps)
    p, pe = score(cands, model, with_event=True)
    thr = float(model["threshold"])
    # 「どちらが打ったか」は骨格からは五分五分でしか当たらない（打つ瞬間は2人が重なる）。
    # そこで、左右を問わない打突らしさ snd_ev も付け、アプリでは人が左右を押して決める。snd は左右の見当に使う。
    thr_ev = float(model.get("threshold_event", thr))
    n = 0
    for fr in frames:
        fr.pop("snd", None)
        fr.pop("snd_ev", None)
    for (t, fi, _, _), pr, ev in zip(cands, p, pe):
        if pr.max() < thr * 0.5 and ev < thr_ev * 0.5:      # 画面で「たぶん」を出せるよう、しきい値の半分まで残す
            continue
        fr = frames[fi]
        if ev >= fr.get("snd_ev", 0):
            fr["snd_ev"] = round(float(ev), 3)
            fr["snd"] = [round(float(pr[0]), 3), round(float(pr[1]), 3)]
        n += int(ev >= thr_ev)
    frames[0]["snd_model"] = model.get("version", "")
    frames[0]["snd_thr"] = thr
    frames[0]["snd_ev_thr"] = thr_ev
    return {"enabled": True, "candidates": len(cands), "strikes": n, "threshold": thr, "threshold_event": thr_ev, "version": model.get("version", ""),
            "events": events}


def save_events(cache_dir, token, events):
    with open(os.path.join(cache_dir, token + ".snd.json"), "w", encoding="utf-8") as f:
        json.dump(events, f)


def load_events(cache_dir, token):
    try:
        with open(os.path.join(cache_dir, token + ".snd.json"), encoding="utf-8") as f:
            return [(float(t), af) for t, af in json.load(f)]
    except Exception:
        return None
