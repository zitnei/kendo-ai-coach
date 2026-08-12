"""竹刀の3Dモデルを真横から描画し、学習データ合成用の絵（スプライト）を作る。

竹刀は長い軸のまわりでほぼ回転対称なので、真横から1枚描いておけば、
あとは2次元の回転・拡大・奥行き方向の縮み（見かけの短縮）で
どの向きから見た竹刀も十分な精度で再現できる。
"""
import os, sys, numpy as np, cv2

sys.stdout.reconfigure(encoding='utf-8')
import paths

OBJ = paths.OBJ_PATH
D = os.path.dirname(OBJ)
MTL = os.path.splitext(OBJ)[0] + '.mtl'
TEX = os.path.join(D, 'sword_bamboo_diff.jpg')
OUT = paths.ASSETS
os.makedirs(OUT, exist_ok=True)

# --- マテリアルの色（テクスチャを持つものはテクスチャを使う）---
mats, cur = {}, None
for line in open(MTL, encoding='utf-8', errors='ignore'):
    s = line.strip()
    if s.startswith('newmtl'):
        cur = s.split()[1]
        mats[cur] = {'kd': (1.0, 1.0, 1.0), 'tex': False}
    elif s.startswith('Kd ') and cur:
        v = [float(x) for x in s.split()[1:4]]
        mats[cur]['kd'] = (v[2], v[1], v[0])         # BGR
    elif s.startswith('map_Kd') and cur:
        mats[cur]['tex'] = True

verts, uvs, faces = [], [], []
cur_mat = None
for line in open(OBJ, encoding='utf-8', errors='ignore'):
    if line.startswith('v '):
        verts.append([float(x) for x in line.split()[1:4]])
    elif line.startswith('vt '):
        uvs.append([float(x) for x in line.split()[1:3]])
    elif line.startswith('usemtl'):
        cur_mat = line.split()[1]
    elif line.startswith('f '):
        idx = []
        for tok in line.split()[1:]:
            parts = tok.split('/')
            vi = int(parts[0]) - 1
            ti = int(parts[1]) - 1 if len(parts) > 1 and parts[1] else -1
            idx.append((vi, ti))
        for k in range(1, len(idx) - 1):
            faces.append((idx[0], idx[k], idx[k + 1], cur_mat))

V = np.array(verts, dtype=np.float64)
UV = np.array(uvs, dtype=np.float64) if uvs else np.zeros((1, 2))
print('頂点 %d / 三角形 %d / マテリアル %s' % (len(V), len(faces), list(mats)))
print('範囲 X %.1f〜%.1f  Y %.1f〜%.1f  Z %.1f〜%.1f'
      % (V[:, 0].min(), V[:, 0].max(), V[:, 1].min(), V[:, 1].max(), V[:, 2].min(), V[:, 2].max()))

tex = cv2.imread(TEX)
th, tw = (tex.shape[:2] if tex is not None else (1, 1))

# --- 真横から見た絵にする。長い軸をX、太さ方向をYにとる ---
ax = int(np.argmax(V.max(0) - V.min(0)))            # 最も長い軸＝竹刀の軸
others = [i for i in range(3) if i != ax]
# 太さ方向は、残り2軸のうち広い方
th_ax = others[int(np.argmax((V.max(0) - V.min(0))[others]))]
dep_ax = [i for i in others if i != th_ax][0]

W_OUT = 1600
lo, hi = V[:, ax].min(), V[:, ax].max()
scale = (W_OUT - 20) / (hi - lo)
tlo, thi = V[:, th_ax].min(), V[:, th_ax].max()
H_OUT = int((thi - tlo) * scale) + 20

img = np.zeros((H_OUT, W_OUT, 3), np.uint8)
alpha = np.zeros((H_OUT, W_OUT), np.uint8)
zbuf = np.full((H_OUT, W_OUT), -1e9)

px = (V[:, ax] - lo) * scale + 10
py = (thi - V[:, th_ax]) * scale + 10
pz = V[:, dep_ax]

for (a, b, c, m) in faces:
    ia, ib, ic = a[0], b[0], c[0]
    xs = np.array([px[ia], px[ib], px[ic]])
    ys = np.array([py[ia], py[ib], py[ic]])
    x0, x1 = int(np.floor(xs.min())), int(np.ceil(xs.max()))
    y0, y1 = int(np.floor(ys.min())), int(np.ceil(ys.max()))
    if x1 <= x0 or y1 <= y0:
        x1, y1 = x0 + 1, y0 + 1
    x0, y0 = max(0, x0), max(0, y0)
    x1, y1 = min(W_OUT, x1 + 1), min(H_OUT, y1 + 1)
    if x1 <= x0 or y1 <= y0:
        continue
    yy, xx = np.mgrid[y0:y1, x0:x1]
    d = ((ys[1] - ys[2]) * (xs[0] - xs[2]) + (xs[2] - xs[1]) * (ys[0] - ys[2]))
    if abs(d) < 1e-9:
        continue
    l0 = ((ys[1] - ys[2]) * (xx - xs[2]) + (xs[2] - xs[1]) * (yy - ys[2])) / d
    l1 = ((ys[2] - ys[0]) * (xx - xs[2]) + (xs[0] - xs[2]) * (yy - ys[2])) / d
    l2 = 1.0 - l0 - l1
    inside = (l0 >= -1e-6) & (l1 >= -1e-6) & (l2 >= -1e-6)
    if not inside.any():
        continue
    z = l0 * pz[ia] + l1 * pz[ib] + l2 * pz[ic]
    sub = zbuf[y0:y1, x0:x1]
    upd = inside & (z > sub)
    if not upd.any():
        continue
    mat = mats.get(m, {'kd': (0.8, 0.8, 0.8), 'tex': False})
    if mat['tex'] and tex is not None and a[1] >= 0:
        u = l0 * UV[a[1], 0] + l1 * UV[b[1], 0] + l2 * UV[c[1], 0]
        v = l0 * UV[a[1], 1] + l1 * UV[b[1], 1] + l2 * UV[c[1], 1]
        tu = np.clip((u % 1.0) * (tw - 1), 0, tw - 1).astype(int)
        tv = np.clip(((1 - (v % 1.0)) * (th - 1)), 0, th - 1).astype(int)
        col = tex[tv, tu]
    else:
        col = np.zeros((*upd.shape, 3), np.uint8)
        col[:] = np.array(mat['kd']) * 255
    region = img[y0:y1, x0:x1]
    region[upd] = col[upd] if col.ndim == 3 else col
    sub[upd] = z[upd]
    alpha[y0:y1, x0:x1][upd] = 255

rgba = np.dstack([img, alpha])
cv2.imencode('.png', rgba)[1].tofile(os.path.join(OUT, 'shinai_side.png'))
print('描画しました', os.path.join(OUT, 'shinai_side.png'), rgba.shape)

# --- 柄頭と剣先の位置（軸方向の端）を記録しておく ---
cols = np.where(alpha.max(0) > 0)[0]
info = {'width': W_OUT, 'height': H_OUT, 'x_min': int(cols.min()), 'x_max': int(cols.max())}
import json
json.dump(info, open(os.path.join(OUT, 'shinai_side.json'), 'w'))
print(info)
