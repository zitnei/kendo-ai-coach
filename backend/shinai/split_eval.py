"""骨格が「実測(tracked)」か「補間(interpolated)」かで分けて検出率を測る。

補間の骨格は位置を推測しただけなので、切り出しが竹刀から外れていても
モデルのせいではない。両者を混ぜたままだと、竹刀モデルの実力が分からない。
"""
import json, math, os, sys
import numpy as np

sys.stdout.reconfigure(encoding='utf-8')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import infer_shinai as I
from train_shinai import CROP
import sweep_shinai as W

import paths

CACHE = W.CACHE


def statuses_in_collect_order():
    """sweep_shinai.collect() と同じ順序で、各件の status を並べる。"""
    import cv2
    frames = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                         'try_frames.json'), encoding='utf-8'))['frames']
    cap = cv2.VideoCapture(W.V)
    w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    cap.release()
    out = []
    for t in W.TIMES:
        fi = int(t * 10)
        if fi >= len(frames):
            break
        f = frames[fi]
        ps = f.get('poses') or [None, None]
        st = f.get('status') or []
        if not any(ps):
            continue
        for pi in range(2):
            p = ps[pi] if pi < len(ps) else None
            if not p:
                continue
            hand, scale = I.hand_and_scale(p, w, h)
            if hand is None or scale is None:
                continue          # collect() もここで飛ばしている
            out.append(st[pi] if pi < len(st) else 'unknown')
    return out


def main():
    d = np.load(CACHE)
    probs, metas = d['probs'], d['metas']
    sts = statuses_in_collect_order()
    if len(sts) != len(probs):
        print('件数が合いません (status %d / cache %d)。--recollect が必要かもしれません'
              % (len(sts), len(probs)))
        return
    sts = np.array(sts)

    for thr, min_pix in ((0.5, 25), (0.25, 12)):
        print('\n=== 確率>%.2f / 最小%d画素 ===' % (thr, min_pix))
        for label in ('tracked', 'interpolated'):
            sel = sts == label
            if not sel.any():
                continue
            n, lens = W.evaluate(probs[sel], metas[sel], thr, min_pix)
            tot = int(sel.sum())
            med = np.median(lens) if len(lens) else float('nan')
            name = '実測' if label == 'tracked' else '補間'
            print('  %s骨格  %3d/%3d (%2.0f%%)  長さ中央 %.2f'
                  % (name, n, tot, n / max(1, tot) * 100, med))


if __name__ == '__main__':
    main()
