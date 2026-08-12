"""detect() のどの関門で落ちているかを1件ずつ出す。

「モデルは反応しているのに検出されない」が続いているので、
画素数・細長さ・長さのどれで捨てているのかを数字で見る。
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
TIMES = [t / 2 for t in range(6, 200)]     # 3秒〜100秒を0.5秒刻み


def main():
    frames = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                         'try_frames.json'), encoding='utf-8'))['frames']
    cap = cv2.VideoCapture(V)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    reasons = {}
    rows = []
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
                reasons['手が見えない'] = reasons.get('手が見えない', 0) + 1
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
            ys, xs = np.where(prob > 0.5)
            npix = len(xs)
            if npix < 25:
                reasons['画素が足りない(<25)'] = reasons.get('画素が足りない(<25)', 0) + 1
                rows.append((t, pi, prob.max(), npix, None, None))
                continue
            k = win / CROP
            pts = np.stack([xs * k + x0, ys * k + y0], 1)
            mean = pts.mean(0)
            _, sv, vt = np.linalg.svd(pts - mean, full_matrices=False)
            ratio = (sv[1] / sv[0]) if sv[0] > 1e-6 else 9.9
            if ratio > 0.45:
                reasons['細長くない(>0.45)'] = reasons.get('細長くない(>0.45)', 0) + 1
                rows.append((t, pi, prob.max(), npix, ratio, None))
                continue
            d = vt[0]
            tt = (pts - mean) @ d
            e1, e2 = mean + d * tt.min(), mean + d * tt.max()
            tip = e2 if math.hypot(e1[0] - hx, e1[1] - hy) < math.hypot(e2[0] - hx, e2[1] - hy) else e1
            length = math.hypot(tip[0] - hx, tip[1] - hy) / scale
            if length < 1.2:
                reasons['短すぎる(<1.2)'] = reasons.get('短すぎる(<1.2)', 0) + 1
            elif length > 5.0:
                reasons['長すぎる(>5.0)'] = reasons.get('長すぎる(>5.0)', 0) + 1
            else:
                reasons['検出できた'] = reasons.get('検出できた', 0) + 1
            rows.append((t, pi, prob.max(), npix, ratio, length))
    cap.release()

    total = sum(reasons.values())
    print('=== 落ちた理由の内訳（%d件） ===' % total)
    for k, v in sorted(reasons.items(), key=lambda kv: -kv[1]):
        print('  %-22s %4d件 (%.0f%%)' % (k, v, v / max(1, total) * 100))

    ok_rows = [r for r in rows if r[4] is not None]
    if ok_rows:
        print('\n=== 参考：関門を通った画の数値分布 ===')
        for name, idx in (('最大確率', 2), ('画素数', 3), ('細長さ比', 4), ('長さ/肩腰', 5)):
            vals = [r[idx] for r in ok_rows if r[idx] is not None]
            if vals:
                vals = np.array(vals, float)
                print('  %-8s 中央%.2f  下位10%%=%.2f  上位10%%=%.2f'
                      % (name, np.median(vals), np.percentile(vals, 10), np.percentile(vals, 90)))


if __name__ == '__main__':
    main()
