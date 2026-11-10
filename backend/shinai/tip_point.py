"""竹刀の先を「点」で直接当てるモデル（2026-11 から試している新しいやり方）。

これまで（train_shinai / finetune_shinai）は竹刀の形を塗り分けて直線を当て、その端を剣先にしていた。
打った瞬間は竹刀がぶれて細い線が写らないので、本物の試合では2〜4割しか当たらなかった。

ここでは、手元を真ん中にした切り出し画像を見せて「剣先はこの点」を直接答えさせる。
答え合わせに使うのは、人がアプリの印付け画面（/label/shinai）で押した剣先の点そのもの。
竹刀が写っていなくても、腕や体の向きから剣先の場所を当てられるようになることをねらう。
自信（いちばん高い点の確からしさ）も出すので、自信の低いものは出さない運用ができる。

使い方:
    py -3 tip_point.py cv       動画ごとに「1本で学んで、もう1本で採点」を入れ替えて測る
    py -3 tip_point.py train    全部の印で学んで MODEL_DIR/tip_point.pt に保存する
"""
import json
import math
import os
import random
import sys
import time

import cv2
import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
import torchvision

sys.stdout.reconfigure(encoding='utf-8')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import paths
import web_labels as WL

dev = 'cuda' if torch.cuda.is_available() else 'cpu'
OUT = os.path.join(paths.MODEL_DIR, 'tip_point.pt')
OLD_LABELS = os.path.join(paths.MODEL_DIR, 'real_labels.json')

WIN = 7.5          # 切り出す幅（肩〜腰の何倍）。剣先は手元から肩〜腰の1〜5倍の所なので、ほぼ収まる
IN = 256           # モデルに入れる大きさ
GRID = 64          # 答えの細かさ（IN の1/4）
CACHE_PAD = 1.35   # 回したりずらしたりしても端が欠けないよう、少し広めに切り出しておく
TIP_OK = WL.TIP_OK # 剣先のずれを肩〜腰の何倍まで「正しい」とするか（0.5）
ALIGN = os.environ.get('KENDO_TIP_ALIGN') == '1'   # 右の選手を反転して向きをそろえるか


def _stem(p):
    return os.path.splitext(os.path.basename(p))[0]


def load_items():
    """印を全部読む（画素の座標）。動画ごとに分けられるよう video を持たせる"""
    out = []
    if os.path.exists(OLD_LABELS):
        d = json.load(open(OLD_LABELS, encoding='utf-8'))
        v = d.get('video', '')
        local = os.path.join(paths.VIDEO_DIR, os.path.basename(v.replace('\\', '/')))
        if os.path.exists(local):
            for x in d['items'].values():
                if x.get('visible'):
                    out.append(dict(video=local, time=x['time'], player=x['player'],
                                    hand=x['hand'], tip=x['tip'], scale=x['scale'], src='old'))
    for x in WL.load_items():
        if x['visible']:
            out.append(dict(video=x['video'], time=x['time'], player=x['player'], side=x.get('side'),
                            hand=x['hand'], tip=x['tip'], scale=x['scale'], src='web'))
    # 左右が記録されていない印: 同じコマのもう一人の手元と比べて決める
    by = {}
    for x in out:
        by.setdefault((x['video'], round(x['time'], 2)), []).append(x)
    for xs in by.values():
        for x in xs:
            if x.get('side'):
                continue
            other = [y for y in xs if y['player'] != x['player']]
            if other:
                x['side'] = 'L' if x['hand'][0] <= other[0]['hand'][0] else 'R'
    ok = []
    for x in out:
        r = math.hypot(x['tip'][0] - x['hand'][0], x['tip'][1] - x['hand'][1]) / x['scale']
        if WL.LEN_MIN <= r <= WL.LEN_MAX:
            ok.append(x)
    return ok


def cut(items):
    """手元を真ん中に、広めに切り出す。tip は切り出し画像の中の座標にする"""
    S = int(IN * CACHE_PAD)
    caps, data = {}, []
    for x in items:
        cap = caps.get(x['video']) or caps.setdefault(x['video'], cv2.VideoCapture(x['video']))
        fps = cap.get(cv2.CAP_PROP_FPS) or 30
        cap.set(cv2.CAP_PROP_POS_FRAMES, int(round(x['time'] * fps)))
        ok, img = cap.read()
        if not ok:
            continue
        win = x['scale'] * WIN * CACHE_PAD
        hx, hy = x['hand']
        k = S / win
        M = np.float32([[k, 0, S / 2 - hx * k], [0, k, S / 2 - hy * k]])
        crop = cv2.warpAffine(img, M, (S, S), flags=cv2.INTER_AREA, borderMode=cv2.BORDER_REPLICATE)
        tx, ty = x['tip'][0] * k + M[0, 2], x['tip'][1] * k + M[1, 2]
        # 右の選手は左右を反転して、どの選手も「相手は右にいる」向きにそろえる
        # （2026-11-10 動画2本で試したところ、良くならなかったので今は使わない: KENDO_TIP_ALIGN=1 で有効）
        flipped = ALIGN and x.get('side') == 'R'
        if flipped:
            crop = cv2.flip(crop, 1)
            tx = S - 1 - tx
        data.append(dict(x, crop=crop, ctip=(tx, ty), k=k, flipped=flipped))
    for c in caps.values():
        c.release()
    return data


def sample(d, train):
    """切り出しから IN×IN を取る。学習のときは回す・広げる・ずらす・反転・明るさ・ぼけ"""
    S = d['crop'].shape[0]
    ang, sc, dx, dy, flip = 0.0, 1.0, 0.0, 0.0, False
    if train:
        ang = random.uniform(-30, 30)
        sc = random.uniform(0.85, 1.2)
        # 骨格の手元が少しずれていても答えられるように、手元の位置をずらす（肩〜腰の0.3倍まで）
        j = 0.3 * IN / WIN
        dx, dy = random.uniform(-j, j), random.uniform(-j, j)
        flip = not (ALIGN and d.get('side')) and random.random() < 0.5   # 向きをそろえた印は反転しない
    M = cv2.getRotationMatrix2D((S / 2, S / 2), ang, sc)
    M[0, 2] += IN / 2 - S / 2 + dx
    M[1, 2] += IN / 2 - S / 2 + dy
    img = cv2.warpAffine(d['crop'], M, (IN, IN), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    tx, ty = d['ctip']
    tx, ty = M[0, 0] * tx + M[0, 1] * ty + M[0, 2], M[1, 0] * tx + M[1, 1] * ty + M[1, 2]
    if flip:
        img = cv2.flip(img, 1)
        tx = IN - 1 - tx
    if train:
        img = img.astype(np.float32) * random.uniform(0.7, 1.3) + random.uniform(-20, 20)
        img = np.clip(img, 0, 255).astype(np.uint8)
        if random.random() < 0.4:   # 打った瞬間のぶれ
            n = random.choice([3, 5, 7, 9])
            kern = np.zeros((n, n), np.float32)
            a = random.uniform(0, math.pi)
            c, s_ = math.cos(a), math.sin(a)
            cv2.line(kern, (int(n / 2 - c * n / 2), int(n / 2 - s_ * n / 2)), (int(n / 2 + c * n / 2), int(n / 2 + s_ * n / 2)), 1, 1)
            img = cv2.filter2D(img, -1, kern / max(1, kern.sum()))
        if random.random() < 0.4:
            q = random.randint(35, 85)
            ok, enc = cv2.imencode('.jpg', img, [cv2.IMWRITE_JPEG_QUALITY, q])
            if ok:
                img = cv2.imdecode(enc, 1)
    return img, (tx, ty)


MEAN = torch.tensor([0.485, 0.456, 0.406]).view(1, 3, 1, 1)
STD = torch.tensor([0.229, 0.224, 0.225]).view(1, 3, 1, 1)


def to_tensor(imgs):
    x = torch.from_numpy(np.stack([cv2.cvtColor(i, cv2.COLOR_BGR2RGB) for i in imgs])).permute(0, 3, 1, 2).float() / 255
    return ((x - MEAN) / STD).to(dev)


class TipNet(nn.Module):
    """resnet18（写真で学習済み）の途中まで → 引き伸ばして 64×64 の「剣先らしさ」の地図"""

    def __init__(self, pretrained=True):
        super().__init__()
        r = torchvision.models.resnet18(weights='IMAGENET1K_V1' if pretrained else None)
        self.body = nn.Sequential(r.conv1, r.bn1, r.relu, r.maxpool, r.layer1, r.layer2, r.layer3)  # 1/16, 256ch
        self.up = nn.Sequential(
            nn.ConvTranspose2d(256, 128, 4, 2, 1), nn.BatchNorm2d(128), nn.ReLU(inplace=True),
            nn.ConvTranspose2d(128, 64, 4, 2, 1), nn.BatchNorm2d(64), nn.ReLU(inplace=True),
            nn.Conv2d(64, 1, 1))

    def forward(self, x):
        return self.up(self.body(x))[:, 0]   # (B, 64, 64)


def target(tips, sigma=1.5):
    ys, xs = torch.meshgrid(torch.arange(GRID, device=dev), torch.arange(GRID, device=dev), indexing='ij')
    out = []
    for tx, ty in tips:
        gx, gy = tx * GRID / IN, ty * GRID / IN
        g = torch.exp(-((xs - gx) ** 2 + (ys - gy) ** 2) / (2 * sigma ** 2))
        out.append(g / g.sum().clamp_min(1e-6))
    return torch.stack(out)


def decode(logits):
    """いちばん確からしい点（IN の座標）と、その自信（0〜1）"""
    B = logits.shape[0]
    p = F.softmax(logits.view(B, -1), 1).view(B, GRID, GRID)
    out = []
    for b in range(B):
        i = int(p[b].argmax())
        gy, gx = divmod(i, GRID)
        # 周りの3×3で重心を取って細かく
        y0, y1, x0, x1 = max(0, gy - 1), min(GRID, gy + 2), max(0, gx - 1), min(GRID, gx + 2)
        w = p[b, y0:y1, x0:x1]
        yy, xx = torch.meshgrid(torch.arange(y0, y1, device=dev), torch.arange(x0, x1, device=dev), indexing='ij')
        cx = float((w * xx).sum() / w.sum()) + 0.5
        cy = float((w * yy).sum() / w.sum()) + 0.5
        out.append(((cx * IN / GRID, cy * IN / GRID), float(w.sum())))
    return out


def train(data, steps=1500, batch=32, lr=3e-4, log=True):
    net = TipNet().to(dev)
    opt = torch.optim.AdamW(net.parameters(), lr=lr, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=lr, total_steps=steps, pct_start=0.1)
    net.train()
    t0 = time.time()
    for step in range(1, steps + 1):
        ims, tips = [], []
        for d in random.choices(data, k=batch):
            im, t = sample(d, True)
            ims.append(im)
            tips.append(t)
        logits = net(to_tensor(ims))
        tgt = target(tips)
        logp = F.log_softmax(logits.view(batch, -1), 1)
        loss = -(tgt.view(batch, -1) * logp).sum(1).mean()
        opt.zero_grad()
        loss.backward()
        opt.step()
        sched.step()
        if log and (step % 300 == 0 or step == 1):
            print('  step %4d/%d  loss %.3f  (%.0f秒)' % (step, steps, loss.item(), time.time() - t0))
    net.eval()
    return net


@torch.no_grad()
def predict(net, data):
    res = []
    for i in range(0, len(data), 32):
        chunk = data[i:i + 32]
        ims = [sample(d, False)[0] for d in chunk]
        lo = net(to_tensor(ims))
        # 向きの分からない選手は、左右反転したものも見て平均する
        lo2 = torch.flip(net(to_tensor([cv2.flip(m, 1) for m in ims])), dims=[2])
        known = torch.tensor([bool(ALIGN and d.get('side')) for d in chunk], device=dev).view(-1, 1, 1)
        for d, (pt, conf) in zip(chunk, decode(torch.where(known, lo, (lo + lo2) / 2))):
            # IN の座標 → 切り出しの座標 → 元の画像の座標
            S = d['crop'].shape[0]
            cx, cy = pt[0] - IN / 2 + S / 2, pt[1] - IN / 2 + S / 2
            if d.get('flipped'):
                cx = S - 1 - cx
            hx, hy = d['hand']
            px, py = hx + (cx - S / 2) / d['k'], hy + (cy - S / 2) / d['k']
            err = math.hypot(px - d['tip'][0], py - d['tip'][1]) / d['scale']
            res.append(dict(err=err, conf=conf, ok=err <= TIP_OK))
    return res


def report(name, res):
    n = len(res)
    if not n:
        print('  %s: 印がありません' % name)
        return
    errs = sorted(r['err'] for r in res)
    print('  %s: 印%d件  全部出すと正しい %d%%（ずれの真ん中 %.2f）' % (
        name, n, round(100 * sum(r['ok'] for r in res) / n), errs[n // 2]))
    by = sorted(res, key=lambda r: -r['conf'])
    for keep in (0.7, 0.5, 0.3):
        top = by[:max(1, int(round(n * keep)))]
        print('      自信の高い%d%%だけ出すと 正しい %d%%' % (round(keep * 100), round(100 * sum(r['ok'] for r in top) / len(top))))


def main():
    cmd = sys.argv[1] if len(sys.argv) > 1 else 'cv'
    seed = 0
    random.seed(seed); np.random.seed(seed); torch.manual_seed(seed)
    items = load_items()
    vids = sorted({_stem(x['video']) for x in items})
    print('印 %d件 / 動画 %d本: %s' % (len(items), len(vids), ', '.join('%s(%d)' % (v[:8], sum(_stem(x['video']) == v for x in items)) for v in vids)))
    print('切り出しています...')
    data = cut(items)
    if cmd == 'cv':
        for v in vids:
            tr = [d for d in data if _stem(d['video']) != v]
            te = [d for d in data if _stem(d['video']) == v]
            if not tr:
                continue
            print('\n学ぶ: %s 以外 %d件 → 採点: %s' % (v[:8], len(tr), v[:8]))
            net = train(tr)
            res = predict(net, te)
            report('学んでいない動画 %s' % v[:8], res)
            web = [r for r, d in zip(res, te) if d['src'] == 'web']
            if len(web) != len(res):
                report('  （そのうちアプリの印だけ）', web)
    else:
        net = train(data, steps=2000)
        os.makedirs(paths.MODEL_DIR, exist_ok=True)
        torch.save({'state': net.state_dict(), 'WIN': WIN, 'IN': IN, 'GRID': GRID}, OUT)
        print('保存:', OUT)


if __name__ == '__main__':
    main()
