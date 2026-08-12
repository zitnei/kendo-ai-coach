"""確率の閾値と最小画素数を総当たりで試し、実映像での検出率を測る。

確率マップの計算（動画の読み込みとモデル実行）が重いので一度だけ行い、
そのあとは同じマップを使い回して閾値だけを変える。

検出率だけを見ると、ゆるくするほど「良く」見えてしまう。竹刀でないものを
拾っていないかは、長さ（肩〜腰の何倍か）の分布で確かめる。実際の竹刀は
握りから剣先まで肩〜腰のおよそ2.6倍なので、そこから離れた値ばかりが増える
設定は、数字が上がっていても信用できない。
"""
import json, math, os, sys
import cv2
import numpy as np
import torch

sys.stdout.reconfigure(encoding='utf-8')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import infer_shinai as I
from train_shinai import CROP

import paths

V = (paths.videos() or [''])[0]
TIMES = [t / 2 for t in range(6, 200)]
CACHE = os.path.join(paths.MODEL_DIR, 'probs_cache.npz')


def collect():
    """(確率マップ, 窓の情報) を実映像から集める。"""
    frames = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                         'try_frames.json'), encoding='utf-8'))['frames']
    cap = cv2.VideoCapture(V)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    probs, metas = [], []
    for t in TIMES:
        fi = int(t * 10)
        if fi >= len(frames):
            break
        ps = frames[fi].get('poses') or [None, None]
        if not any(ps):
            continue
        cap.set(cv2.CAP_PROP_POS_FRAMES, int(t * fps))
        ok, img = cap.read()
        if not ok:
            continue
        h, w = img.shape[:2]
        for pi in range(2):
            p = ps[pi] if pi < len(ps) else None
            if not p:
                continue
            hand, scale = I.hand_and_scale(p, w, h)
            if hand is None or scale is None:
                continue
            win = scale * 5.5
            hx, hy = hand
            x0, y0 = int(round(hx - win / 2)), int(round(hy - win / 2))
            x1, y1 = x0 + int(round(win)), y0 + int(round(win))
            pl, pt = max(0, -x0), max(0, -y0)
            pr_, pb = max(0, x1 - w), max(0, y1 - h)
            sub = img[max(0, y0):min(h, y1), max(0, x0):min(w, x1)]
            if sub.size == 0:
                continue
            if pl or pt or pr_ or pb:
                sub = cv2.copyMakeBorder(sub, pt, pb, pl, pr_, cv2.BORDER_REPLICATE)
            crop = cv2.resize(sub, (CROP, CROP), interpolation=cv2.INTER_AREA)
            with torch.no_grad():
                x = torch.from_numpy(crop).to(I.dev).permute(2, 0, 1).float().div_(255.)[None]
                prob = torch.sigmoid(I.net()(x))[0, 0].float().cpu().numpy()
            probs.append(prob.astype(np.float16))
            metas.append((hx, hy, x0, y0, win, scale))
    cap.release()
    return np.array(probs), np.array(metas, dtype=np.float64)


def evaluate(probs, metas, thr, min_pix, max_ratio=0.45):
    """その設定での検出数と、検出できた竹刀の長さ（肩〜腰の何倍か）を返す。"""
    n_ok = 0
    lengths = []
    for prob, (hx, hy, x0, y0, win, scale) in zip(probs, metas):
        ys, xs = np.where(prob.astype(np.float32) > thr)
        if len(xs) < min_pix:
            continue
        k = win / CROP
        pts = np.stack([xs * k + x0, ys * k + y0], 1)
        mean = pts.mean(0)
        _, sv, vt = np.linalg.svd(pts - mean, full_matrices=False)
        if sv[0] < 1e-6 or (sv[1] / sv[0]) > max_ratio:
            continue
        d = vt[0]
        tt = (pts - mean) @ d
        e1, e2 = mean + d * tt.min(), mean + d * tt.max()
        tip = e2 if math.hypot(e1[0] - hx, e1[1] - hy) < math.hypot(e2[0] - hx, e2[1] - hy) else e1
        length = math.hypot(tip[0] - hx, tip[1] - hy) / scale
        if length < 1.2 or length > 5.0:
            continue
        n_ok += 1
        lengths.append(length)
    return n_ok, np.array(lengths)


def main():
    if os.path.exists(CACHE) and '--recollect' not in sys.argv:
        d = np.load(CACHE)
        probs, metas = d['probs'], d['metas']
        print('確率マップを再利用: %d件' % len(probs))
    else:
        print('確率マップを計算しています...')
        probs, metas = collect()
        np.savez_compressed(CACHE, probs=probs, metas=metas)
        print('確率マップ %d件を保存: %s' % (len(probs), CACHE))

    total = len(probs)
    print('\n手が見えている %d件に対する検出率\n' % total)
    print('  確率  最小画素 |  検出率      | 長さ中央 (本来2.6前後)')
    print('  ' + '-' * 52)
    best = None
    for thr in (0.5, 0.35, 0.25, 0.15):
        for min_pix in (25, 12, 6):
            n, lens = evaluate(probs, metas, thr, min_pix)
            med = np.median(lens) if len(lens) else float('nan')
            mark = ''
            if best is None or n > best[0]:
                best = (n, thr, min_pix)
                mark = ' ←最多'
            print('  %.2f  %6d   |  %3d/%3d (%2.0f%%) | %.2f%s'
                  % (thr, min_pix, n, total, n / max(1, total) * 100, med, mark))
    print('\n最も多く取れた設定: 確率>%.2f / 最小%d画素 → %d/%d (%.0f%%)'
          % (best[1], best[2], best[0], total, best[0] / max(1, total) * 100))


if __name__ == '__main__':
    main()
