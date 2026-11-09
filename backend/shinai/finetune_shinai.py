"""人が付けた印（実映像の正解）で、学習済みモデルを微調整する。

合成データだけで学習したモデルは、実映像の竹刀にほとんど反応しなかった
（正解48件のうち出せたのは11件、うち剣先が合っていたのは2件）。
貼り付けた偽物の竹刀と、本物の竹刀の見え方の差が埋まっていない。

そこで、実映像に付けた印を正解として教え直す。

要点:
  ・実データは48件しかない。それだけで学習すると、その48件だけに
    都合よく合わせて他が壊れる。合成データと混ぜて学習する。
  ・ゼロからではなく、学習済みの重みから小さい学習率で始める。
  ・実データは回転・左右反転・明るさ・ぼけ・圧縮で水増しする。

使い方:
    py -3 finetune_shinai.py [ステップ数] [実データの割合]
    例) py -3 finetune_shinai.py 800 0.5
"""
import json, math, os, random, sys, time
import cv2
import numpy as np
import torch
import torch.nn.functional as F

sys.stdout.reconfigure(encoding='utf-8')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import synth_shinai as S
from train_shinai import UNet, CROP
import infer_shinai as I
import label_tool as L
import web_labels as WL
import eval_vs_labels as _E

import paths

LABELS = os.path.join(paths.MODEL_DIR, 'real_labels.json')
OUT = os.path.join(paths.MODEL_DIR, 'shinai_unet.pt')
BEFORE = os.path.join(paths.MODEL_DIR, 'shinai_unet_before_finetune.pt')
dev = 'cuda' if torch.cuda.is_available() else 'cpu'

LEN_MIN, LEN_MAX = 1.0, 5.0      # これを外れる印は誤クリックとみなす
WIN_MULT = 5.5                   # 本番の判定窓（detect と同じ）
# 竹刀の太さ。長さに対する比（直径3cm / 長さ110cm ≒ 1/37）
THICK_RATIO = 1.0 / 37.0
# 柄頭側。握りより少し後ろまで竹刀は続く
BUTT_RATIO = 0.15


def held_out_times(every=3):
    """検証用に取り分ける印の時刻。学習には使わない。

    学習に使った印で採点すると、実力より良い数字が出る（試験に出る問題で
    勉強したのと同じ）。何件かを最初から外しておき、そちらで採点する。
    時刻順に every 件に1件を外すので、動画の一部に偏らない。
    """
    if not os.path.exists(LABELS):
        return set()
    d = json.load(open(LABELS, encoding='utf-8'))
    vis = sorted((x['time'], x['player']) for x in d['items'].values() if x.get('visible'))
    return set(vis[::every])


def build_real_dataset(exclude=None, test_videos=None):
    """印から (切り出し画像, 竹刀のマスク) を作る。本番と同じ窓で切り出す。

    印は2か所から読む: label_tool.py の印（1本の動画）と、アプリの印付け画面の印
    （web_labels.py import で取り込んだもの。いろいろな動画）。
    test_videos の動画は学習に使わない（学んでいない動画で採点するため）。
    """
    items = []
    if os.path.exists(LABELS):
        d = json.load(open(LABELS, encoding='utf-8'))
        old = [x for x in d['items'].values() if x.get('visible')]
        if exclude:
            old = [x for x in old if (x['time'], x['player']) not in exclude]
        video = _E.labeled_video()
        if test_videos and os.path.splitext(os.path.basename(video))[0] in test_videos:
            old = []
        items += [dict(x, video=video) for x in old]
    web = [x for x in WL.load_items(exclude=test_videos) if x['visible']]
    if web:
        print('  アプリの印付け画面の印 %d件（%d本の動画）' % (len(web), len({x['video'] for x in web})))
    items += web

    X, Y = [], []
    dropped = 0
    caps = {}
    for it in items:
        cap = caps.get(it['video']) or caps.setdefault(it['video'], cv2.VideoCapture(it['video']))
        vfps = cap.get(cv2.CAP_PROP_FPS) or 30
        W = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        H = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        hx, hy = it['hand']
        tx, ty = it['tip']
        scale = it['scale']
        length = math.hypot(tx - hx, ty - hy)
        if not (LEN_MIN <= length / scale <= LEN_MAX):
            dropped += 1
            continue
        cap.set(cv2.CAP_PROP_POS_FRAMES, int(round(it['time'] * vfps)))
        ok, img = cap.read()
        if not ok:
            continue

        win = scale * WIN_MULT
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

        k = CROP / win                      # 元画像 → 切り出し画像
        gx, gy = (hx - x0) * k, (hy - y0) * k
        px, py = (tx - x0) * k, (ty - y0) * k
        seg = math.hypot(px - gx, py - gy)
        if seg < 8:
            dropped += 1
            continue
        ux, uy = (px - gx) / seg, (py - gy) / seg
        bx, by = gx - ux * seg * BUTT_RATIO, gy - uy * seg * BUTT_RATIO   # 柄頭側
        mask = np.zeros((CROP, CROP), np.uint8)
        thick = max(2, int(round(seg * THICK_RATIO)))
        cv2.line(mask, (int(round(bx)), int(round(by))), (int(round(px)), int(round(py))),
                 255, thick, cv2.LINE_AA)
        X.append(crop)
        Y.append(mask)
    for cap in caps.values():
        cap.release()
    if dropped:
        print('  誤クリックとみなして除外: %d件' % dropped)
    return X, Y


def augment(img, mask):
    """実データを水増しする。48件しかないので、同じ画をそのまま繰り返さない。"""
    if random.random() < 0.5:                       # 左右反転
        img = cv2.flip(img, 1)
        mask = cv2.flip(mask, 1)
    ang = random.uniform(-25, 25)                   # 少し回す
    sc = random.uniform(0.9, 1.15)
    M = cv2.getRotationMatrix2D((CROP / 2, CROP / 2), ang, sc)
    img = cv2.warpAffine(img, M, (CROP, CROP), flags=cv2.INTER_LINEAR,
                         borderMode=cv2.BORDER_REFLECT)
    mask = cv2.warpAffine(mask, M, (CROP, CROP), flags=cv2.INTER_LINEAR,
                          borderMode=cv2.BORDER_CONSTANT, borderValue=0)
    img = img.astype(np.float32) * random.uniform(0.7, 1.3) + random.uniform(-18, 18)
    img = np.clip(img, 0, 255).astype(np.uint8)
    if random.random() < 0.5:
        img = cv2.GaussianBlur(img, (3, 3), random.uniform(0.3, 1.2))
    if random.random() < 0.5:
        q = random.randint(35, 80)
        ok, enc = cv2.imencode('.jpg', img, [cv2.IMWRITE_JPEG_QUALITY, q])
        if ok:
            img = cv2.imdecode(enc, 1)
    return img, (mask > 60).astype(np.uint8) * 255


def main(steps=800, real_ratio=0.5, lr=2e-4, holdout=False, test_videos=None):
    print('実映像の印から学習データを作っています...')
    ex = held_out_times() if holdout else None
    if ex:
        print('  検証用に %d件を学習から外します（実力を正しく測るため）' % len(ex))
        json.dump([list(t) for t in sorted(ex)],
                  open(os.path.join(paths.MODEL_DIR, 'holdout.json'), 'w'), indent=1)
    if test_videos:
        print('  試験用に学習から外す動画: %s' % ', '.join(sorted(test_videos)))
    RX, RY = build_real_dataset(ex, test_videos)
    if not RX:
        print('使える印がありません。先に 印付け.bat を実行してください')
        return
    print('  実データ %d件' % len(RX))

    sb, sa = S.load_sprite()
    bgs = list(np.load(paths.BG_CACHE))
    print('  合成用の背景 %d枚' % len(bgs))

    net = UNet().to(dev)
    # 微調整前の重みから始める（前回の微調整の上に重ねない）
    start = BEFORE if os.path.exists(BEFORE) else OUT
    net.load_state_dict(torch.load(start, map_location=dev))
    print('  出発点:', os.path.basename(start))
    net.train()

    opt = torch.optim.AdamW(net.parameters(), lr=lr, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=steps)
    scaler = torch.amp.GradScaler('cuda', enabled=(dev == 'cuda'))

    batch = 16
    n_real = max(1, int(round(batch * real_ratio)))
    n_syn = batch - n_real
    print('\n1バッチ %d件 = 実データ %d + 合成 %d / %dステップ / 学習率 %.0e\n'
          % (batch, n_real, n_syn, steps, lr))

    t0 = time.time()
    for step in range(1, steps + 1):
        X = np.empty((batch, CROP, CROP, 3), np.uint8)
        Y = np.empty((batch, CROP, CROP), np.uint8)
        for i in range(n_real):
            j = random.randrange(len(RX))
            X[i], Y[i] = augment(RX[j], RY[j])
        for i in range(n_real, batch):
            img, m, *_ = S.make_sample(sb, sa, bgs[random.randrange(len(bgs))])
            X[i], Y[i] = img, m
        x = torch.from_numpy(X).to(dev).permute(0, 3, 1, 2).float().div_(255.0)
        y = torch.from_numpy(Y).to(dev).unsqueeze(1).float().div_(255.0)

        with torch.amp.autocast('cuda', enabled=(dev == 'cuda')):
            p = net(x)
            wmap = torch.where(y > 0.5, torch.ones_like(y), torch.full_like(y, 0.30))
            bce = F.binary_cross_entropy_with_logits(p, y, weight=wmap)
            ps = torch.sigmoid(p)
            inter = (ps * y).sum((1, 2, 3))
            dice = 1 - (2 * inter + 1) / (ps.sum((1, 2, 3)) + y.sum((1, 2, 3)) + 1)
            loss = bce + dice.mean()
        opt.zero_grad(set_to_none=True)
        scaler.scale(loss).backward()
        scaler.step(opt)
        scaler.update()
        sched.step()
        if step % 100 == 0 or step == 1:
            print('step %4d/%d  loss %.4f  (%.0f秒)' % (step, steps, loss.item(), time.time() - t0))

    torch.save(net.state_dict(), OUT)
    print('\n保存:', OUT)
    print('微調整前のモデル:', BEFORE, '（悪化していたらこれに戻せます）')
    print('\n次: py -3 web_labels.py eval --test 動画の名前 で、学んでいない動画の正しさを測ってください')


if __name__ == '__main__':
    st = int(sys.argv[1]) if len(sys.argv) > 1 else 800
    rr = float(sys.argv[2]) if len(sys.argv) > 2 else 0.5
    main(st, rr, holdout=('--holdout' in sys.argv), test_videos=WL.test_videos(sys.argv))
