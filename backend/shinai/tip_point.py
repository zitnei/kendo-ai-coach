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

CG で先に学ばせる（2026-11-25〜）:
    CG は backend/tools/blender/cg_shinai_data.py が作る（剣先の位置が自動で正確に分かる）。
    背景が透明なので、学習のときに本物の試合の切り出しに重ねる（背景の作り方は下の --bg）。
    py -3 tip_point.py cv --cg <CGのフォルダ>
        動画ごとに「本物だけで学ぶ」と「CGで先に学んでから本物で学ぶ」を同じ条件で比べる
    py -3 tip_point.py single --cg <CGのフォルダ> [--test-from 0.6]
        印のある動画が1本しかないとき: 時間の前60%で学び、後ろ40%で採点。
        「本物だけ」「CGだけ」「CG→本物」の3つを比べる
    py -3 tip_point.py cgself --cg <CGのフォルダ>
        CG の1割を残して採点する（仕組みが正しく学べるかの確かめ。本物の成績ではない）
    py -3 tip_point.py train --cg <CGのフォルダ>
        CG→本物 で学んで保存する
    --bg <npy または 動画のフォルダ>   背景に使う本物の切り出し。動画なら <KENDO_WORK>/frames/<動画名>.json の骨格で
                                       手元のまわりを切り出す（採点に使う動画は自動で外す）。無ければ作り物の背景
    --occluded                         剣先が隠れている CG も使う（ふだんは見えているものだけ）
    環境変数 KENDO_TIP_STEPS（学ぶ回数、既定1500）、KENDO_CG_STEPS（CGで学ぶ回数、既定2000）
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
STEPS = int(os.environ.get('KENDO_TIP_STEPS', '1500'))
CG_STEPS = int(os.environ.get('KENDO_CG_STEPS', '2000'))
BATCH = int(os.environ.get('KENDO_TIP_BATCH', '32'))
BGS = []           # 背景（S×S の BGR）。load_backgrounds で入れる


def _arg(name, default=None):
    a = sys.argv
    return a[a.index(name) + 1] if name in a and a.index(name) + 1 < len(a) else default


def load_cg(folder, occluded=False):
    """CG の切り出し（RGBA）と剣先。cut() の出力と同じ形にする"""
    out = []
    for line in open(os.path.join(folder, 'labels.jsonl'), encoding='utf-8'):
        x = json.loads(line)
        if x.get('occluded') and not occluded:
            continue
        img = cv2.imread(os.path.join(folder, x['file']), cv2.IMREAD_UNCHANGED)
        if img is None or img.shape[2] != 4:
            continue
        out.append(dict(video='cg', src='cg', file=x['file'], crop=img, ctip=tuple(x['ctip']), hand=x['hand'], tip=x['tip'],
                        scale=x['scale'], k=img.shape[0] / (x['scale'] * WIN * CACHE_PAD), flipped=False))
    return out


def load_backgrounds(spec, exclude=()):
    """本物の試合の、手元のまわりの切り出し（cut と同じ大きさの決まり）を背景にする"""
    S = int(IN * CACHE_PAD)
    if not spec:
        return []
    if spec.endswith('.npy'):
        arr = np.load(spec)
        return [cv2.resize(a, (S, S)) for a in arr]
    bgs = []
    vids = [os.path.join(spec, f) for f in sorted(os.listdir(spec)) if f.lower().endswith(('.mp4', '.mov', '.m4v'))]
    for v in vids:
        stem = _stem(v)
        if stem in exclude:
            print('  背景から外す（採点に使う動画）:', stem)
            continue
        fj = os.path.join(paths.WORK, 'frames', stem + '.json')
        if not os.path.exists(fj):
            print('  骨格が無いので背景に使えない:', fj)
            continue
        frames = json.load(open(fj, encoding='utf-8'))
        pfps = frames.get('pose_fps', 10); frames = frames['frames']
        cap = cv2.VideoCapture(v)
        W, H = cap.get(cv2.CAP_PROP_FRAME_WIDTH), cap.get(cv2.CAP_PROP_FRAME_HEIGHT)
        vfps = cap.get(cv2.CAP_PROP_FPS) or 30
        for i in range(0, len(frames), 5):
            ps = frames[i].get('poses') or []
            got = None
            for p in ps:
                if not p: continue
                pts = [(p[k]['x'] * W, p[k]['y'] * H) for k in ('left_wrist', 'right_wrist') if p.get(k) and p[k].get('visibility', 1) > 0.25]
                try:
                    sc = abs((p['left_hip']['y'] + p['right_hip']['y']) / 2 - (p['left_shoulder']['y'] + p['right_shoulder']['y']) / 2) * H
                except (KeyError, TypeError):
                    continue
                if not pts or sc < 6: continue
                if got is None:
                    cap.set(cv2.CAP_PROP_POS_FRAMES, int(round(i / pfps * vfps)))
                    ok, got = cap.read()
                    if not ok: break
                hx, hy = sum(q[0] for q in pts) / len(pts), sum(q[1] for q in pts) / len(pts)
                k = S / (sc * WIN * CACHE_PAD)
                M = np.float32([[k, 0, S / 2 - hx * k], [0, k, S / 2 - hy * k]])
                bgs.append(cv2.warpAffine(got, M, (S, S), flags=cv2.INTER_AREA, borderMode=cv2.BORDER_REPLICATE))
        cap.release()
        print('  背景 %s: %d枚' % (stem[:8], len(bgs)))
    return bgs


def fake_background(S):
    """本物の背景が無いときの作り物（床・壁・暗い人影・細い線）"""
    top = np.array([random.randint(60, 230) for _ in range(3)], np.float32)
    bot = np.array([random.randint(40, 200) for _ in range(3)], np.float32)
    t = np.linspace(0, 1, S, dtype=np.float32)[:, None, None]
    img = (top * (1 - t) + bot * t) * np.ones((S, S, 3), np.float32)
    for _ in range(random.randint(0, 4)):
        c = [random.randint(0, 80)] * 3
        x, y = random.randint(0, S), random.randint(0, S)
        cv2.ellipse(img, (x, y), (random.randint(10, 60), random.randint(30, 120)), random.uniform(0, 180), 0, 360, c, -1)
    for _ in range(random.randint(0, 3)):
        c = [random.randint(150, 255)] * 3
        cv2.line(img, (random.randint(0, S), random.randint(0, S)), (random.randint(0, S), random.randint(0, S)), c, random.randint(1, 3))
    img += np.random.normal(0, random.uniform(2, 10), img.shape).astype(np.float32)
    return np.clip(img, 0, 255).astype(np.uint8)


def composite(rgba, rng=random):
    """CG（背景が透明）を、本物の背景（無ければ作り物）に重ねる"""
    S = rgba.shape[0]
    bg = BGS[rng.randrange(len(BGS))] if BGS else fake_background(S)
    if bg.shape[0] != S: bg = cv2.resize(bg, (S, S))
    a = rgba[..., 3:4].astype(np.float32) / 255
    fg = rgba[..., :3].astype(np.float32) * rng.uniform(0.75, 1.25)      # 人形の明るさを背景と少し変える
    return np.clip(fg * a + bg.astype(np.float32) * (1 - a), 0, 255).astype(np.uint8)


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
    crop = d['crop']
    if crop.ndim == 3 and crop.shape[2] == 4:      # CG: 毎回ちがう背景に重ねる（採点のときは動画ごとに決まった背景）
        crop = composite(crop, random if train else d.setdefault('_rng', random.Random(hash(d['hand'][0]))))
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
    img = cv2.warpAffine(crop, M, (IN, IN), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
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


def _resnet18(pretrained):
    """写真で学習済みの resnet18。ネットから取れないときは手元の重み（KENDO_RESNET18、
    または ~/.cache/torch/hub/checkpoints/resnet18_timm.pth: timm の GitHub リリースの resnet18_a1_0）を使う"""
    if not pretrained:
        return torchvision.models.resnet18()
    try:
        return torchvision.models.resnet18(weights='IMAGENET1K_V1')
    except Exception as e:
        for p in (os.environ.get('KENDO_RESNET18'), os.path.expanduser('~/.cache/torch/hub/checkpoints/resnet18_timm.pth')):
            if p and os.path.exists(p):
                r = torchvision.models.resnet18()
                sd = torch.load(p, map_location='cpu', weights_only=True)
                r.load_state_dict(sd.get('state_dict', sd) if isinstance(sd, dict) and 'state_dict' in sd else sd)
                print('  写真で学習済みの重み:', p)
                return r
        print('  ！写真で学習済みの重みが取れない（%s）。一から学ぶ' % str(e)[:80])
        return torchvision.models.resnet18()


class TipNet(nn.Module):
    """resnet18（写真で学習済み）の途中まで → 引き伸ばして 64×64 の「剣先らしさ」の地図"""

    def __init__(self, pretrained=True):
        super().__init__()
        r = _resnet18(pretrained)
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


def train(data, steps=None, batch=None, lr=3e-4, log=True, net=None):
    """net を渡すと、その続きから学ぶ（CG で学んだものを本物で仕上げるとき）"""
    steps = steps or STEPS
    batch = batch or BATCH
    net = net or TipNet().to(dev)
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


def save_examples(net, data, res, path, n=16):
    """採点した絵に、答え（緑）と当てた所（赤）を描いて並べる"""
    tiles = []
    for d, r in list(zip(data, res))[:n]:
        img, (tx, ty) = sample(d, False)
        with torch.no_grad():
            (px, py), conf = decode(net(to_tensor([img])))[0]
        img = img.copy()
        cv2.circle(img, (int(tx), int(ty)), 7, (0, 200, 0), 2)
        cv2.circle(img, (int(px), int(py)), 4, (0, 0, 255), -1)
        cv2.putText(img, '%s %.2f' % ('OK' if r['ok'] else 'NG', r['err']), (4, 16), 0, 0.5, (0, 0, 255) if not r['ok'] else (0, 160, 0), 2)
        tiles.append(img)
    while len(tiles) % 4: tiles.append(np.zeros_like(tiles[0]))
    cv2.imwrite(path, np.vstack([np.hstack(tiles[i:i + 4]) for i in range(0, len(tiles), 4)]))
    print('  例:', path)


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


def cg_pretrain(cg):
    print('  CG %d枚で先に学ぶ（%d回）' % (len(cg), CG_STEPS))
    return train(cg, steps=CG_STEPS)


def finetune(net, real):
    """CG で学んだものを本物で仕上げる（学ぶ速さを下げて、CG で覚えたことを壊しすぎない）"""
    return train(real, lr=1e-4, net=net)


def main():
    cmd = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith('--') else 'cv'
    seed = 0
    random.seed(seed); np.random.seed(seed); torch.manual_seed(seed)
    cg_dir = _arg('--cg') or os.environ.get('KENDO_CG_DIR')
    cg = load_cg(cg_dir, occluded='--occluded' in sys.argv) if cg_dir else []
    if cg_dir:
        print('CG %d枚: %s' % (len(cg), cg_dir))
    if cmd == 'cgself':
        # 同じ描画の2人が学びと採点に分かれないよう、描画ごとに分ける
        groups = sorted({d['file'].split('_')[0] for d in cg})
        random.shuffle(groups)
        test_g = set(groups[:max(1, len(groups) // 10)])
        tr = [d for d in cg if d['file'].split('_')[0] not in test_g]
        te = [d for d in cg if d['file'].split('_')[0] in test_g]
        BGS[:] = load_backgrounds(_arg('--bg'))
        print('学ぶ CG %d枚 / 採点 CG %d枚（描画 %d回分）/ 背景 %s' % (len(tr), len(te), len(test_g), '本物 %d枚' % len(BGS) if BGS else '作り物'))
        net = train(tr, steps=CG_STEPS)
        res = predict(net, te)
        report('学んでいない CG', res)
        out = _arg('--save-examples')
        if out:
            save_examples(net, te, res, out)
        return
    items = load_items()
    vids = sorted({_stem(x['video']) for x in items})
    print('印 %d件 / 動画 %d本: %s' % (len(items), len(vids), ', '.join('%s(%d)' % (v[:8], sum(_stem(x['video']) == v for x in items)) for v in vids)))
    print('切り出しています...')
    data = cut(items)
    if cmd == 'single':
        # 印のある動画が1本のとき: 時間で分ける（前で学び、後ろで採点）
        frac = float(_arg('--test-from', '0.6'))
        ts = sorted(d['time'] for d in data)
        cut_t = ts[int(len(ts) * frac)] if ts else 0
        tr = [d for d in data if d['time'] < cut_t]; te = [d for d in data if d['time'] >= cut_t]
        BGS[:] = load_backgrounds(_arg('--bg'), exclude=set(vids))
        print('\n学ぶ: %.1f秒より前 %d件 → 採点: それより後 %d件（背景 %d枚）' % (cut_t, len(tr), len(te), len(BGS)))
        print('\n[1] 本物だけ'); report('本物だけ', predict(train(tr), te))
        if cg:
            print('\n[2] CG だけ'); net = cg_pretrain(cg); report('CG だけ', predict(net, te))
            print('\n[3] CG → 本物'); report('CG → 本物', predict(finetune(net, tr), te))
        return
    if cmd == 'cv':
        for v in vids:
            tr = [d for d in data if _stem(d['video']) != v]
            te = [d for d in data if _stem(d['video']) == v]
            if not tr:
                continue
            BGS[:] = load_backgrounds(_arg('--bg'), exclude={v})
            print('\n学ぶ: %s 以外 %d件 → 採点: %s' % (v[:8], len(tr), v[:8]))
            res = predict(train(tr), te)
            report('本物だけ / 学んでいない動画 %s' % v[:8], res)
            web = [r for r, d in zip(res, te) if d['src'] == 'web']
            if len(web) != len(res):
                report('  （そのうちアプリの印だけ）', web)
            if cg:
                res2 = predict(finetune(cg_pretrain(cg), tr), te)
                report('CG → 本物 / 学んでいない動画 %s' % v[:8], res2)
    else:
        BGS[:] = load_backgrounds(_arg('--bg'))
        net = finetune(cg_pretrain(cg), data) if cg else train(data, steps=2000)
        os.makedirs(paths.MODEL_DIR, exist_ok=True)
        torch.save({'state': net.state_dict(), 'WIN': WIN, 'IN': IN, 'GRID': GRID, 'cg': bool(cg)}, OUT)
        print('保存:', OUT)


if __name__ == '__main__':
    main()
