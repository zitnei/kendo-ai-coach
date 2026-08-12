"""竹刀モデルを実映像で評価し、結果を目視できる形で出す。

数値だけでは「本当に竹刀に乗っているか」が分からないので、
確率マップを重ねた画像も並べて出す。
"""
import json, os, sys
import cv2
import numpy as np
import torch

sys.stdout.reconfigure(encoding='utf-8')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import infer_shinai as I
from train_shinai import CROP

import paths

V = (paths.videos() or [''])[0]
OUT = os.path.join(paths.WORK, 'shinai')
TIMES = [5.0, 11.0, 20.0, 30.0, 40.0, 50.0, 60.0, 70.0, 75.0, 83.5, 90.0, 95.0]


def main():
    os.makedirs(OUT, exist_ok=True)
    frames = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                         'try_frames.json'), encoding='utf-8'))['frames']
    cap = cv2.VideoCapture(V)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    found = tried = 0
    tiles = []
    for t in TIMES:
        cap.set(cv2.CAP_PROP_POS_FRAMES, int(t * fps))
        ok, img = cap.read()
        if not ok:
            continue
        h, w = img.shape[:2]
        ps = frames[int(t * 10)].get('poses') or [None, None]
        txt = []
        for pi in range(2):
            p = ps[pi] if pi < len(ps) else None
            if not p:
                continue
            tried += 1
            hand, scale = I.hand_and_scale(p, w, h)
            if hand is None or scale is None:
                txt.append('P%d 手が見えない' % (pi + 1))
                continue
            # 切り出しは detect() と完全に同じにする（違うと「モデルが見ている画」を
            # 確認しているつもりで別物を見ることになる）
            win = scale * 5.5
            hx, hy = hand
            x0, y0 = int(round(hx - win / 2)), int(round(hy - win / 2))
            x1, y1 = x0 + int(round(win)), y0 + int(round(win))
            pad_l, pad_t = max(0, -x0), max(0, -y0)
            pad_r, pad_b = max(0, x1 - w), max(0, y1 - h)
            sub = img[max(0, y0):min(h, y1), max(0, x0):min(w, x1)]
            if sub.size == 0:
                continue
            if pad_l or pad_t or pad_r or pad_b:
                sub = cv2.copyMakeBorder(sub, pad_t, pad_b, pad_l, pad_r, cv2.BORDER_REPLICATE)
            crop = cv2.resize(sub, (CROP, CROP), interpolation=cv2.INTER_AREA)
            with torch.no_grad():
                x = torch.from_numpy(crop).to(I.dev).permute(2, 0, 1).float().div_(255.)[None]
                pr = torch.sigmoid(I.net()(x))[0, 0].float().cpu().numpy()
            s = I.detect(img, p, w, h)
            if s:
                found += 1
                txt.append('P%d %.0f度' % (pi + 1, s['angle']))
            else:
                txt.append('P%d なし(最大%.2f)' % (pi + 1, pr.max()))
            vis = crop.copy()
            m = pr > 0.5
            if m.any():
                vis[m] = (0.25 * vis[m] + 0.75 * np.array([0, 255, 255])).astype(np.uint8)
            cv2.putText(vis, '%.0fs P%d %.2f' % (t, pi + 1, pr.max()), (4, 14),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.42, (0, 255, 0), 1)
            tiles.append(cv2.resize(vis, (200, 200), interpolation=cv2.INTER_NEAREST))
        print('%5.1fs  %s' % (t, ' / '.join(txt)))
    cap.release()
    print('検出率 %d/%d (%.0f%%)' % (found, tried, found / max(1, tried) * 100))
    if tiles:
        rows = [np.hstack(tiles[i:i + 6]) for i in range(0, len(tiles) - 5, 6)]
        if rows:
            g = np.vstack(rows)
            cv2.imencode('.png', g)[1].tofile(os.path.join(OUT, 'eval.png'))
            print('確認用画像:', os.path.join(OUT, 'eval.png'))


if __name__ == '__main__':
    main()
