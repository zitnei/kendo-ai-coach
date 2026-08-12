"""合成データで竹刀の位置を出すモデルを学習する。

入力: 手首を中心に切り出した128x128の画像
出力: 竹刀が写っている画素のマスク（128x128）
      マスクに直線を当てはめれば、竹刀の向きと剣先が求まる。

学習データは3Dモデルを実映像に合成して作るので、人手の印付けは不要。
"""
import math, os, random, sys, time
import numpy as np
import cv2
import torch
import torch.nn as nn
import torch.nn.functional as F

sys.stdout.reconfigure(encoding='utf-8')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import synth_shinai as S

import paths

OUT = paths.MODEL_DIR
BG_CACHE = paths.BG_CACHE
CROP = S.CROP
dev = 'cuda' if torch.cuda.is_available() else 'cpu'


def conv(i, o):
    return nn.Sequential(nn.Conv2d(i, o, 3, padding=1), nn.BatchNorm2d(o), nn.ReLU(inplace=True),
                         nn.Conv2d(o, o, 3, padding=1), nn.BatchNorm2d(o), nn.ReLU(inplace=True))


class UNet(nn.Module):
    """小さめのU-Net。竹刀は細長い直線なので、この規模で足りる。"""

    def __init__(self, c=24):
        super().__init__()
        self.d1 = conv(3, c)
        self.d2 = conv(c, c * 2)
        self.d3 = conv(c * 2, c * 4)
        self.d4 = conv(c * 4, c * 8)
        self.u3 = conv(c * 8 + c * 4, c * 4)
        self.u2 = conv(c * 4 + c * 2, c * 2)
        self.u1 = conv(c * 2 + c, c)
        self.out = nn.Conv2d(c, 1, 1)

    def forward(self, x):
        x1 = self.d1(x)
        x2 = self.d2(F.max_pool2d(x1, 2))
        x3 = self.d3(F.max_pool2d(x2, 2))
        x4 = self.d4(F.max_pool2d(x3, 2))
        y = self.u3(torch.cat([F.interpolate(x4, scale_factor=2, mode='nearest'), x3], 1))
        y = self.u2(torch.cat([F.interpolate(y, scale_factor=2, mode='nearest'), x2], 1))
        y = self.u1(torch.cat([F.interpolate(y, scale_factor=2, mode='nearest'), x1], 1))
        return self.out(y)


def make_batch(sb, sa, bgs, n):
    X = np.empty((n, CROP, CROP, 3), np.uint8)
    Y = np.empty((n, CROP, CROP), np.uint8)
    for i in range(n):
        img, m, *_ = S.make_sample(sb, sa, bgs[random.randrange(len(bgs))])
        X[i] = img
        Y[i] = m
    x = torch.from_numpy(X).to(dev).permute(0, 3, 1, 2).float().div_(255.0)
    y = torch.from_numpy(Y).to(dev).unsqueeze(1).float().div_(255.0)
    return x, y


def main(steps=1800, batch=32):
    os.makedirs(OUT, exist_ok=True)
    random.seed(1)
    torch.manual_seed(1)
    sb, sa = S.load_sprite()
    if os.path.exists(BG_CACHE):
        bgs = list(np.load(BG_CACHE))
        print('背景を再利用 %d 枚' % len(bgs))
    else:
        print('背景を集めています...')
        bgs = S.grab_backgrounds()
        np.save(BG_CACHE, np.array(bgs))
        print('背景 %d 枚' % len(bgs))

    net = UNet().to(dev)
    opt = torch.optim.AdamW(net.parameters(), lr=2e-3, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=2e-3, total_steps=steps)
    scaler = torch.amp.GradScaler('cuda', enabled=(dev == 'cuda'))
    t0 = time.time()
    for step in range(1, steps + 1):
        x, y = make_batch(sb, sa, bgs, batch)
        with torch.amp.autocast('cuda', enabled=(dev == 'cuda')):
            p = net(x)
            # 背景には本物の竹刀が写り込んでいるが、印は付いていない。
            # 背景側を強く「竹刀ではない」と教えると、本物の竹刀まで打ち消してしまう。
            # そこで背景側の重みを下げ、印の付いた画素を確実に当てることを優先する。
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
    torch.save(net.state_dict(), os.path.join(OUT, 'shinai_unet.pt'))
    print('保存:', os.path.join(OUT, 'shinai_unet.pt'))

    # 検証（学習に使っていない乱数で作った合成データ）
    random.seed(999)
    net.eval()
    errs, hits = [], 0
    with torch.no_grad():
        for _ in range(300):
            img, m, ang, length, grip, tip = S.make_sample(sb, sa, bgs[random.randrange(len(bgs))])
            x = torch.from_numpy(img).to(dev).permute(2, 0, 1).float().div_(255.0)[None]
            pr = torch.sigmoid(net(x))[0, 0].cpu().numpy()
            ys, xs = np.where(pr > 0.5)
            if len(xs) < 20:
                continue
            pts = np.stack([xs, ys], 1).astype(np.float32)
            mean = pts.mean(0)
            u, s, vt = np.linalg.svd(pts - mean)
            d = vt[0]
            t = (pts - mean) @ d
            far = pts[np.argmax(np.abs(t))]
            pang = math.degrees(math.atan2(d[1], d[0])) % 180
            gang = ang % 180
            e = abs((pang - gang + 90) % 180 - 90)
            errs.append(e)
            if e < 10:
                hits += 1
    errs = np.array(errs)
    print('検証: 角度誤差 中央値 %.1f度 / 平均 %.1f度 / 10度以内 %.0f%% (n=%d)'
          % (np.median(errs), errs.mean(), hits / max(1, len(errs)) * 100, len(errs)))


if __name__ == '__main__':
    main(int(sys.argv[1]) if len(sys.argv) > 1 else 1800)
