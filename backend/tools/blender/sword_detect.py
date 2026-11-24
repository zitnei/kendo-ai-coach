"""木刀の向きを画像から拾う（手元から放射状に線を探す）。"""
import numpy as np, cv2

def edge_map(im):
    g = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY).astype(np.float32)
    g = cv2.GaussianBlur(g, (3, 3), 0)
    gx = cv2.Sobel(g, cv2.CV_32F, 1, 0); gy = cv2.Sobel(g, cv2.CV_32F, 0, 1)
    dark = (g < 75).astype(np.uint8)                      # 道着・袴
    near = cv2.dilate(dark, np.ones((7, 7), np.uint8))
    inner = cv2.erode(dark, np.ones((5, 5), np.uint8))
    return gx, gy, near, inner

ANG = np.deg2rad(np.arange(0, 360, 2.0))

def scores(gx, gy, near, inner, grip, L, block=None):
    """各角度の点数。線に直角な向きの明るさの変化（木刀の両ふち）を、手元から先まで足す。"""
    H, W = gx.shape
    rs = np.linspace(0.22 * L, L, 24)
    out = np.zeros(len(ANG), np.float32)
    for i, a in enumerate(ANG):
        dx, dy = np.cos(a), -np.sin(a)
        xs = grip[0] + rs * dx; ys = grip[1] + rs * dy
        ok = (xs >= 1) & (xs < W - 1) & (ys >= 1) & (ys < H - 1)
        if ok.sum() < 12: out[i] = 0; continue
        xi = xs[ok].round().astype(int); yi = ys[ok].round().astype(int)
        e = np.abs(gx[yi, xi] * (-dy) + gy[yi, xi] * dx)     # 線に直角な成分
        # 体の輪郭（暗い所のふち）は木刀ではない。ただし暗い所の内側を通る木刀は残す
        sil = (near[yi, xi] > 0) & (inner[yi, xi] == 0)
        e = np.where(sil, 0, e)
        if block is not None: e = np.where(block[yi, xi] > 0, 0, e)   # 相手の木刀の上は数えない
        e = np.minimum(e, 60)
        h = len(e) // 2
        # 手元側と先側の両方に線が無ければ木刀ではない（相手の木刀を横切っただけの線を落とす）
        out[i] = 2 * min(e[:h].sum(), e[h:].sum()) / len(rs)
    return out

def viterbi(S, jump=0.9):
    """時間方向につなぐ。S[t, angle]。急に向きが飛ぶのを嫌う。"""
    T, A = S.shape
    idx = np.arange(A)
    d = np.abs(idx[:, None] - idx[None, :]); d = np.minimum(d, A - d).astype(np.float32)
    pen = jump * np.minimum(d, 45) ** 1.0
    cost = np.zeros((T, A), np.float32); back = np.zeros((T, A), np.int32)
    cost[0] = S[0]
    for t in range(1, T):
        m = cost[t - 1][None, :] - pen
        back[t] = m.argmax(1); cost[t] = S[t] + m.max(1)
    path = np.zeros(T, int); path[-1] = cost[-1].argmax()
    for t in range(T - 1, 0, -1): path[t - 1] = back[t, path[t]]
    return ANG[path], S[np.arange(T), path]


def line_mask(shape, grip, a, L, width=7):
    m = np.zeros(shape, np.uint8)
    p0 = (int(grip[0] + 0.1 * L * np.cos(a)), int(grip[1] - 0.1 * L * np.sin(a)))
    p1 = (int(grip[0] + 1.15 * L * np.cos(a)), int(grip[1] - 1.15 * L * np.sin(a)))
    cv2.line(m, p0, p1, 1, width)
    return m
