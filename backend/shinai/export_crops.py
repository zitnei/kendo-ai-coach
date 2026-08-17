"""印を付けるコマを、座標の目盛り付きの画像として書き出す。

label_tool.py はマウスで印を付ける道具だが、画像を見て座標を読み取る形でも
印を付けられるようにする（目盛りがあれば位置を数値で指定できる）。

書き出し先: <WORK>/shinai/crops/NNN_f<フレーム>_p<選手>.png
"""
import json, os, sys
import cv2
import numpy as np

sys.stdout.reconfigure(encoding='utf-8')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import infer_shinai as I
import label_tool as L

import paths

OUT = os.path.join(paths.WORK, 'shinai', 'crops')
VIEW = 840
GRID = 60


def draw_grid(img):
    """目盛りを薄く重ねる。竹刀は細いので、線は暗く細くして隠さないようにする。"""
    vis = img.copy()
    for g in range(GRID, VIEW, GRID):
        cv2.line(vis, (g, 0), (g, VIEW), (40, 40, 40), 1)
        cv2.line(vis, (0, g), (VIEW, g), (40, 40, 40), 1)
    for g in range(GRID, VIEW, GRID):
        cv2.putText(vis, str(g), (g + 2, 14), cv2.FONT_HERSHEY_SIMPLEX, 0.35, (0, 255, 0), 1)
        cv2.putText(vis, str(g), (2, g - 3), cv2.FONT_HERSHEY_SIMPLEX, 0.35, (0, 255, 0), 1)
    return vis


def main(limit=None, win_mult=5.5, tag=''):
    out_dir = OUT + (('_' + tag) if tag else '')
    os.makedirs(out_dir, exist_ok=True)
    work = L.build_worklist()
    if limit:
        # 全体に散らしたまま数を絞る
        step = max(1, len(work) // limit)
        work = work[::step][:limit]
    frames = json.load(open(L.FRAMES, encoding='utf-8'))['frames']
    cap = cv2.VideoCapture(L.VIDEO)
    vfps = cap.get(cv2.CAP_PROP_FPS) or 30
    W = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    H = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))

    index = []
    for n, (fi, pi) in enumerate(work):
        pose = (frames[fi].get('poses') or [None, None])[pi]
        hand, scale = I.hand_and_scale(pose, W, H)
        if hand is None or scale is None:
            continue
        cap.set(cv2.CAP_PROP_POS_FRAMES, int(round(fi / 10.0 * vfps)))
        ok, img = cap.read()
        if not ok:
            continue
        wsz = scale * win_mult
        hx, hy = hand
        x0, y0 = int(round(hx - wsz / 2)), int(round(hy - wsz / 2))
        x1, y1 = x0 + int(round(wsz)), y0 + int(round(wsz))
        pl, pt = max(0, -x0), max(0, -y0)
        pr, pb = max(0, x1 - W), max(0, y1 - H)
        sub = img[max(0, y0):min(H, y1), max(0, x0):min(W, x1)]
        if sub.size == 0:
            continue
        if pl or pt or pr or pb:
            sub = cv2.copyMakeBorder(sub, pt, pb, pl, pr, cv2.BORDER_REPLICATE)
        view = cv2.resize(sub, (VIEW, VIEW), interpolation=cv2.INTER_CUBIC)
        vis = draw_grid(view)
        # 手の位置（この選手の竹刀を選ぶ目印）
        hvx, hvy = int(round((hx - x0) / (wsz / VIEW))), int(round((hy - y0) / (wsz / VIEW)))
        cv2.circle(vis, (hvx, hvy), 12, (0, 165, 255), 2)
        cv2.line(vis, (hvx - 18, hvy), (hvx - 6, hvy), (0, 165, 255), 2)
        cv2.line(vis, (hvx + 6, hvy), (hvx + 18, hvy), (0, 165, 255), 2)

        name = '%03d_f%d_p%d.png' % (n, fi, pi)
        cv2.imencode('.png', vis)[1].tofile(os.path.join(out_dir, name))
        index.append({"n": n, "frame": fi, "player": pi, "file": name,
                      "hand_view": [hvx, hvy], "x0": x0, "y0": y0,
                      "win": wsz, "view": VIEW, "scale": scale,
                      "hand": [hx, hy], "time": fi / 10.0})
    cap.release()
    with open(os.path.join(out_dir, 'index.json'), 'w', encoding='utf-8') as fh:
        json.dump(index, fh, ensure_ascii=False, indent=1)
    print('%d枚(窓%.1f倍)を書き出しました: %s' % (len(index), win_mult, out_dir))


if __name__ == '__main__':
    n = int(sys.argv[1]) if len(sys.argv) > 1 else None
    wm = float(sys.argv[2]) if len(sys.argv) > 2 else 5.5
    main(n, wm, '' if wm == 5.5 else ('w%g' % wm))
