"""打突のまわりの短い動画（絵）から、技＝打った部位（面・小手・胴・突き）と分類（仕掛け・応じ・引き）を見分けるモデル。

材料は cg_waza_clips.py（CG）と real_waza_clips.py（本物）の出力（フォルダごとに 00〜07.jpg と clip.json）。
    ・打った人がいつも画面の左に来るよう、打った人が右のときは左右を反転する（部位は左右の反転で変わらない）
    ・8コマのうち 打つ0.4秒前・0.2秒前・打った瞬間・0.1秒後 の4コマを、二人を囲む範囲で切り出して見る
    ・学習のたびに 画質の荒さ（縮小して戻す・圧縮）・明るさ・ぼけ・切り出しのずれ を変えて足す（CG と本物の差を埋めるため）
    ・写真で学習済みの resnet18 を4コマで共有し、4コマ分をつないで答える

    py -3 waza_net.py train --cg <CGのフォルダ> [--hold-tech kihon2,kihon8] [--real <本物のフォルダ> --test-video <動画名,…>] [--steps 2000] [--out model.pt]
    py -3 waza_net.py eval  --model model.pt --data <フォルダ>       正しさと、正解×答えの表
採点: --test-video の動画（または --test のフォルダ）は学習に一切使わない。
"""
import glob
import json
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
PARTS = ['men', 'kote', 'dou', 'tsuki', 'none']      # none = 打突ではない場面（打突を見つけるため）
CATS = ['shikake', 'oji', 'hiki']
JP = {'men': '面', 'kote': '小手', 'dou': '胴', 'tsuki': '突き', 'none': '打突なし', 'shikake': '仕掛け', 'oji': '応じ', 'hiki': '引き'}
USE = [1, 3, 5, 6]          # 使うコマ（OFFSETS の番号）
SIZE = int(os.environ.get('WAZA_SIZE', '128'))
dev = 'cuda' if torch.cuda.is_available() else 'cpu'


def arg(name, default=None):
    return sys.argv[sys.argv.index(name) + 1] if name in sys.argv else default


def cat_of(J):
    if J.get('cat') in CATS: return J['cat']
    name = J.get('name') or ''
    if '引き' in name: return 'hiki'
    if '面抜き' in name or '面返し' in name: return 'oji'
    return 'shikake'


def load(folder):
    out = []
    for js in sorted(glob.glob(os.path.join(folder, '*', 'clip.json'))):
        J = json.load(open(js, encoding='utf-8'))
        base = J.get('base') or J['part'].split('_')[0]
        if base not in PARTS: continue
        d = os.path.dirname(js)
        if not all(os.path.exists(os.path.join(d, '%02d.jpg' % k)) for k in USE): continue
        out.append(dict(dir=d, part=PARTS.index(base), cat=CATS.index(cat_of(J)), flip=J.get('attacker_side') == 'R',
                        boxes=J['boxes'], video=J.get('video', 'cg'), tech=str(J.get('tech', ''))))
    return out


def crop_box(c, W, H, jitter=0.0):
    """二人の枠（全コマ）を囲む正方形（画素）"""
    xs, ys = [], []
    for b in c['boxes']:
        for k in ('attacker', 'opponent'):
            if b.get(k): xs += [b[k][0], b[k][2]]; ys += [b[k][1], b[k][3]]
    if not xs: return 0, 0, W, H
    x0, x1, y0, y1 = min(xs) * W, max(xs) * W, min(ys) * H, max(ys) * H
    s = max(x1 - x0, y1 - y0) * 1.1
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    if jitter:
        cx += random.uniform(-jitter, jitter) * s; cy += random.uniform(-jitter, jitter) * s; s *= random.uniform(1 - jitter, 1 + jitter)
    return cx - s / 2, cy - s / 2, cx + s / 2, cy + s / 2


def degrade(img):
    """本物の動画らしい荒さ: 小さくして戻す・圧縮・ぼけ・明るさ"""
    h, w = img.shape[:2]
    if random.random() < 0.8:
        f = random.uniform(0.25, 1.0)
        img = cv2.resize(cv2.resize(img, (max(16, int(w * f)), max(16, int(h * f))), interpolation=cv2.INTER_AREA), (w, h))
    if random.random() < 0.3:
        img = cv2.GaussianBlur(img, (0, 0), random.uniform(0.5, 1.5))
    img = np.clip(img.astype(np.float32) * random.uniform(0.7, 1.3) + random.uniform(-25, 25), 0, 255).astype(np.uint8)
    if random.random() < 0.7:
        ok, enc = cv2.imencode('.jpg', img, [cv2.IMWRITE_JPEG_QUALITY, random.randint(15, 85)])
        if ok: img = cv2.imdecode(enc, 1)
    if random.random() < 0.1:
        img = cv2.cvtColor(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY), cv2.COLOR_GRAY2BGR)
    return img


_cache = {}


def frames_of(c, train, mirror=False):
    out = []
    first = cv2.imread(os.path.join(c['dir'], '%02d.jpg' % USE[0]))
    H, W = first.shape[:2]
    x0, y0, x1, y1 = crop_box(c, W, H, 0.08 if train else 0.0)
    k = SIZE / max(1.0, x1 - x0)
    M = np.float32([[k, 0, -x0 * k], [0, k, -y0 * k]])
    seed = random.random()
    for j in USE:
        img = first if j == USE[0] else cv2.imread(os.path.join(c['dir'], '%02d.jpg' % j))
        im = cv2.warpAffine(img, M, (SIZE, SIZE), flags=cv2.INTER_AREA, borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0))
        if c['flip'] != mirror: im = cv2.flip(im, 1)               # mirror=True: 打った人が右に来る
        if train:
            st = random.getstate(); random.seed(seed); im = degrade(im); random.setstate(st)   # 4コマ同じ荒さ
        out.append(im)
    return out


MEAN = torch.tensor([0.485, 0.456, 0.406]).view(1, 1, 3, 1, 1)
STD = torch.tensor([0.229, 0.224, 0.225]).view(1, 1, 3, 1, 1)


def to_tensor(batch):
    x = torch.from_numpy(np.stack([np.stack([cv2.cvtColor(f, cv2.COLOR_BGR2RGB) for f in fs]) for fs in batch])).float() / 255
    x = x.permute(0, 1, 4, 2, 3)
    return ((x - MEAN) / STD).to(dev)


def resnet18():
    try:
        return torchvision.models.resnet18(weights='IMAGENET1K_V1')
    except Exception:
        r = torchvision.models.resnet18()
        p = os.environ.get('KENDO_RESNET18') or os.path.expanduser('~/.cache/torch/hub/checkpoints/resnet18_timm.pth')
        if os.path.exists(p):
            sd = torch.load(p, map_location='cpu', weights_only=True); r.load_state_dict(sd.get('state_dict', sd) if 'state_dict' in sd else sd)
        return r


class WazaNet(nn.Module):
    def __init__(self):
        super().__init__()
        r = resnet18()
        self.body = nn.Sequential(*list(r.children())[:-1])          # → 512
        # 前半（ふちや模様を見る所）は写真で学んだまま動かさない。CPU でも学べる速さにし、CG に寄りすぎるのも防ぐ
        if os.environ.get('WAZA_FREEZE', '1') == '1':
            for m in list(self.body.children())[:6]:                 # conv1, bn1, relu, maxpool, layer1, layer2
                for prm in m.parameters(): prm.requires_grad = False
        self.mix = nn.Sequential(nn.Linear(512 * len(USE), 256), nn.ReLU(inplace=True), nn.Dropout(0.3))
        self.part = nn.Linear(256, len(PARTS))
        self.cat = nn.Linear(256, len(CATS))
        self.side = nn.Linear(256, 2)                                # 打った人は 0=左 1=右（左右を知らない動画のため）

    def forward(self, x):                                            # (B, T, 3, H, W)
        B, T = x.shape[:2]
        f = self.body(x.flatten(0, 1)).view(B, T * 512)
        h = self.mix(f)
        return self.part(h), self.cat(h), self.side(h)


def batches(data, n, train, balance=True):
    if balance:                                                      # 部位を同じくらいに
        by = {}
        for c in data: by.setdefault(c['part'], []).append(c)
        keys = list(by)
        pick = [random.choice(by[random.choice(keys)]) for _ in range(n)]
    else:
        pick = random.sample(data, min(n, len(data)))
    return pick, to_tensor([frames_of(c, train) for c in pick])


@torch.no_grad()
def side_acc(net, data, bs=16):
    data = [c for c in data if c['part'] != PARTS.index('none')]
    net.eval(); ok = n = 0
    for i in range(0, len(data), bs):
        for m in (False, True):
            chunk = data[i:i + bs]
            _, _, ls = net(to_tensor([frames_of(c, False, m) for c in chunk]))
            ok += int((ls.argmax(1) == int(m)).sum()); n += len(chunk)
    net.train()
    return ok / max(1, n)


@torch.no_grad()
def predict(net, data, bs=16):
    net.eval(); P, C = [], []
    for i in range(0, len(data), bs):
        chunk = data[i:i + bs]
        lp, lc, _ = net(to_tensor([frames_of(c, False) for c in chunk]))
        P += lp.argmax(1).tolist(); C += lc.argmax(1).tolist()
    net.train()
    return P, C


def report(title, data, P, C):
    n = len(data)
    if not n: return
    ok = sum(p == c['part'] for p, c in zip(P, data))
    NONE = PARTS.index('none')
    hits = [(q, c) for q, c in zip(C, data) if c['part'] != NONE]
    okc = sum(q == c['cat'] for q, c in hits) * n / max(1, len(hits))
    tp = sum(1 for p, c in zip(P, data) if p != NONE and c['part'] != NONE)
    fp = sum(1 for p, c in zip(P, data) if p != NONE and c['part'] == NONE)
    fn = sum(1 for p, c in zip(P, data) if p == NONE and c['part'] != NONE)
    if any(c['part'] == NONE for c in data):
        print('  %s: 打突を見つける  見逃し %d%%  まちがい %d%%' % (title, round(100 * fn / max(1, tp + fn)), round(100 * fp / max(1, tp + fp))))
    print('  %s: 部位 %d%%（%d/%d）  分類 %d%%' % (title, round(100 * ok / n), ok, n, round(100 * okc / n)))
    present = sorted({c['part'] for c in data} | set(P))
    print('     正解＼答え ' + ''.join('%6s' % JP[PARTS[p]] for p in present))
    for t in present:
        if not any(c['part'] == t for c in data): continue
        print('     %-8s ' % JP[PARTS[t]] + ''.join('%7d' % sum(1 for p, c in zip(P, data) if c['part'] == t and p == q) for q in present))


def train(cg, real, tests, steps, out):
    random.seed(0); torch.manual_seed(0)
    net = WazaNet().to(dev)
    opt = torch.optim.AdamW([p for p in net.parameters() if p.requires_grad], lr=3e-4, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=3e-4, total_steps=steps, pct_start=0.1)
    bs = int(os.environ.get('WAZA_BATCH', '16'))
    t0 = time.time()
    for step in range(1, steps + 1):
        src = real if real and random.random() < 0.5 else cg          # 本物があれば半分は本物から
        pick, x = batches(src, bs, True)
        lp, lc, _ = net(x)
        yp = torch.tensor([c['part'] for c in pick], device=dev); yc = torch.tensor([c['cat'] for c in pick], device=dev)
        hit = yp != PARTS.index('none')                             # 打突ではない場面には分類の答えが無い
        loss = F.cross_entropy(lp, yp, label_smoothing=0.05)
        if hit.any(): loss = loss + 0.5 * F.cross_entropy(lc[hit], yc[hit], label_smoothing=0.05)
        # 打った人の左右: 半分を左右反転して、どちらが打ったかを当てる（打突だけ）
        strikes = [c for c in src if c['part'] != PARTS.index('none')]
        if strikes:                                                 # 本物が「打突なし」だけのときは飛ばす
            pk = random.sample(strikes, min(bs // 2, len(strikes))); mir = [random.random() < 0.5 for _ in pk]
            _, _, ls = net(to_tensor([frames_of(c, True, m) for c, m in zip(pk, mir)]))
            loss = loss + 0.5 * F.cross_entropy(ls, torch.tensor([int(m) for m in mir], device=dev))
        opt.zero_grad(); loss.backward(); opt.step(); sched.step()
        if step % 200 == 0 or step == steps:
            print('step %d/%d loss %.3f（%.0f秒）' % (step, steps, loss.item(), time.time() - t0), flush=True)
            for name, d in tests.items():
                if d: report(name, d, *predict(net, d)); print('     打った人の左右 %d%%' % round(100 * side_acc(net, d)))
    torch.save({'state': net.state_dict(), 'USE': USE, 'SIZE': SIZE, 'PARTS': PARTS, 'CATS': CATS}, out)
    print('保存:', out)
    return net


def main():
    cmd = sys.argv[1]
    if cmd == 'train':
        cg = sum((load(f) for f in arg('--cg').split(',')), []) if arg('--cg') else []   # フォルダはカンマで複数
        random.seed(1); random.shuffle(cg)
        ht = set((arg('--hold-tech') or '').split(',')) - {''}
        if ht:                                                       # 技（動き）ごと学びに使わない＝見たことのない動き
            tests = {'学んでいない技のCG': [c for c in cg if c['tech'] in ht]}
            cg = [c for c in cg if c['tech'] not in ht]
        else:
            n_hold = max(1, len(cg) // 10)
            tests = {'学んでいないCG': cg[:n_hold]}
            cg = cg[n_hold:]
        real = sum((load(f) for f in arg('--real').split(',')), []) if arg('--real') else []
        tv = set((arg('--test-video') or '').split(',')) - {''}
        if tv:
            tests['本物（学びに使っていない動画）'] = [c for c in real if c['video'] in tv]
            real = [c for c in real if c['video'] not in tv]
        if ht and real:                                              # 本物も同じ技を学ばせない。打突なしは --test-video の動画のものを採点に
            tests['本物（学んでいない技）'] = [c for c in real if c.get('tech') in ht]
            real = [c for c in real if c.get('tech') not in ht]
        if arg('--test'):
            tests['本物（採点用）'] = load(arg('--test'))
        print('学ぶ: CG %d / 本物 %d   採点: %s' % (len(cg), len(real), {k: len(v) for k, v in tests.items()}))
        train(cg, real, tests, int(arg('--steps', '2000')), arg('--out', 'waza_net.pt'))
    elif cmd == 'eval':
        ck = torch.load(arg('--model'), map_location='cpu', weights_only=True)
        net = WazaNet().to(dev); net.load_state_dict(ck['state'])
        data = load(arg('--data'))
        report('採点', data, *predict(net, data)); print('  打った人の左右 %d%%' % round(100 * side_acc(net, data)))


if __name__ == '__main__':
    main()
