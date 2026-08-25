"""検出の関門（確率の閾値・最小画素数）を調整して、全体の精度を上げる。

いま取りこぼしているのは「モデルが反応したのに関門で捨てられた」ものと
「そもそも反応しなかった」ものの2種類。前者は関門を緩めれば拾える。

調整は学習に使った印だけで行い、採点は学習に使っていない印で行う。
同じデータで調整と採点をすると、実力より良い数字が出てしまうため。
"""
import json, math, os, sys
import numpy as np

sys.stdout.reconfigure(encoding='utf-8')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import infer_shinai as I
import label_tool as L
import eval_vs_labels as _E
import paths

LABELS = os.path.join(paths.MODEL_DIR, 'real_labels.json')
HOLDOUT = os.path.join(paths.MODEL_DIR, 'holdout.json')
TIP_OK = 0.5
LEN_MIN, LEN_MAX = 1.0, 5.0


def load(split):
    d = json.load(open(LABELS, encoding='utf-8'))
    hold = set(tuple(t) for t in json.load(open(HOLDOUT))) if os.path.exists(HOLDOUT) else set()
    out = []
    for x in d['items'].values():
        if not x.get('visible'):
            continue
        r = math.hypot(x['tip'][0] - x['hand'][0], x['tip'][1] - x['hand'][1]) / x['scale']
        if not (LEN_MIN <= r <= LEN_MAX):
            continue
        inhold = (x['time'], x['player']) in hold
        if (split == 'holdout') != inhold:
            continue
        out.append(x)
    return out


def probs_for(truth):
    """各正解について、モデルの確率マップと切り出し情報を一度だけ計算する。"""
    import cv2
    import torch
    frames = json.load(open(L.FRAMES, encoding='utf-8'))['frames']
    cap = cv2.VideoCapture(_E.labeled_video())
    vfps = cap.get(cv2.CAP_PROP_FPS) or 30
    W = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    H = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    from train_shinai import CROP
    out = []
    for t in truth:
        fi = int(round(t['time'] * 10))
        if fi >= len(frames):
            continue
        pose = (frames[fi].get('poses') or [None, None])[t['player']]
        if not pose:
            continue
        cap.set(cv2.CAP_PROP_POS_FRAMES, int(round(t['time'] * vfps)))
        ok, img = cap.read()
        if not ok:
            continue
        hand, scale = I.hand_and_scale(pose, W, H)
        if hand is None or scale is None:
            continue
        win = scale * 5.5
        hx, hy = hand
        x0, y0 = int(round(hx - win / 2)), int(round(hy - win / 2))
        x1, y1 = x0 + int(round(win)), y0 + int(round(win))
        pl, pt = max(0, -x0), max(0, -y0)
        pr, pb = max(0, x1 - W), max(0, y1 - H)
        sub = img[max(0, y0):min(H, y1), max(0, x0):min(W, x1)]
        if sub.size == 0:
            continue
        if pl or pt or pr or pb:
            sub = cv2.copyMakeBorder(sub, pt, pb, pl, pr, cv2.BORDER_REPLICATE)
        crop = cv2.resize(sub, (CROP, CROP), interpolation=cv2.INTER_AREA)
        with torch.no_grad():
            x = torch.from_numpy(crop).to(I.dev).permute(2, 0, 1).float().div_(255.)[None]
            prob = torch.sigmoid(I.net()(x))[0, 0].float().cpu().numpy()
        out.append((prob, hand, scale, win, x0, y0, t))
    cap.release()
    return out


def score(items, thr, min_pix, ratio_max=0.45):
    """その関門での (正しく出せた数, 出した数)。detect() と同じ手順で判定する。"""
    from train_shinai import CROP
    n_hit = ok_close = 0
    for prob, hand, scale, win, x0, y0, t in items:
        ys, xs = np.where(prob > thr)
        if len(xs) < min_pix:
            continue
        k = win / CROP
        pts = np.stack([xs * k + x0, ys * k + y0], 1)
        mean = pts.mean(0)
        _, sv, vt = np.linalg.svd(pts - mean, full_matrices=False)
        if sv[0] < 1e-6 or (sv[1] / sv[0]) > ratio_max:
            continue
        d = vt[0]
        tt = (pts - mean) @ d
        e1, e2 = mean + d * tt.min(), mean + d * tt.max()
        hx, hy = hand
        tip = e2 if math.hypot(e1[0] - hx, e1[1] - hy) < math.hypot(e2[0] - hx, e2[1] - hy) else e1
        length = math.hypot(tip[0] - hx, tip[1] - hy)
        if length < scale * 1.2 or length > scale * 5.0:
            continue
        n_hit += 1
        if math.hypot(tip[0] - t['tip'][0], tip[1] - t['tip'][1]) / t['scale'] <= TIP_OK:
            ok_close += 1
    return ok_close, n_hit


def main():
    tr, ho = load('train'), load('holdout')
    print('学習に使った印 %d件 / 使っていない印 %d件' % (len(tr), len(ho)))
    print('確率マップを計算しています...')
    TR, HO = probs_for(tr), probs_for(ho)

    print('\n=== 学習に使った印での調整 ===')
    print('  確率  最小画素 細長さ | 正しく出せた / 全体 | 出したものの正しさ')
    print('  ' + '-' * 62)
    best = None
    for thr in (0.5, 0.4, 0.3, 0.2, 0.1, 0.05):
        for mp in (25, 15, 10, 6, 3):
            for rm in (0.45, 0.6):
                ok, hit = score(TR, thr, mp, rm)
                acc = ok / max(1, len(TR))
                prec = ok / max(1, hit)
                if best is None or acc > best[0] or (acc == best[0] and prec > best[1]):
                    best = (acc, prec, thr, mp, rm, ok, hit)
    for thr in (0.5, 0.3, 0.1, 0.05):
        for mp in (25, 10, 3):
            ok, hit = score(TR, thr, mp)
            print('  %.2f  %6d  %.2f  |  %2d / %2d (%3.0f%%)  | %3.0f%%'
                  % (thr, mp, 0.45, ok, len(TR), ok / max(1, len(TR)) * 100,
                     ok / max(1, hit) * 100))
    acc, prec, thr, mp, rm, ok, hit = best
    print('\n  最良: 確率>%.2f / 最小%d画素 / 細長さ<%.2f  → %d/%d (%.0f%%)'
          % (thr, mp, rm, ok, len(TR), acc * 100))

    print('\n=== その設定を、学習に使っていない印で採点 ===')
    ok0, hit0 = score(HO, 0.5, 25, 0.45)
    ok1, hit1 = score(HO, thr, mp, rm)
    print('  今の設定 (0.50 / 25画素) : %d/%d (%.0f%%)  出したものの正しさ %.0f%%'
          % (ok0, len(HO), ok0 / max(1, len(HO)) * 100, ok0 / max(1, hit0) * 100))
    print('  調整後   (%.2f / %d画素) : %d/%d (%.0f%%)  出したものの正しさ %.0f%%'
          % (thr, mp, ok1, len(HO), ok1 / max(1, len(HO)) * 100, ok1 / max(1, hit1) * 100))


if __name__ == '__main__':
    main()
