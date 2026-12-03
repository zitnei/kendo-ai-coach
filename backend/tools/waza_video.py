"""知らない動画の打突について、技（面・小手・胴・突き と 仕掛け・応じ・引き）を waza_net のモデルで答える。

人の見た目は保存しない: 骨格検出で二人の枠だけを数字で取り、切り出した絵はメモリの中だけで使う。

    python waza_video.py <動画> --model waza_net.pt --labels <strike_labels の json>   正解と比べて採点
    python waza_video.py <動画> --model waza_net.pt --times 7.45:R,17.85:L               打った時刻:打った人の側（L/R）
    python waza_video.py <動画> --model waza_net.pt --times 7.45,17.85                   側はモデルが決める（知らない選手）
    --auto-side を付けると、正解の json に側があってもモデルに決めさせる（採点用）
    python waza_video.py <動画> --model waza_net.pt --scan [--labels …] [--thr 0.5]
        打突の時刻も知らないとき: 0.1秒ごとに「打突か・どの部位か」を見て、打突らしさの山を打突とする。
        --labels があれば、見つけた打突を正解（±0.3秒）と比べて 見逃し・まちがい・部位 を採点する

骨格検出は ultralytics の YOLO pose（--pose に重みかフォルダ。既定 yolov8x-pose.pt）。
"""
import json
import os
import sys

import cv2
import numpy as np
import torch

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import waza_net as WN  # noqa: E402

OFFSETS = [-0.5, -0.4, -0.3, -0.2, -0.1, 0.0, 0.1, 0.2]
PART = {'men': 'men', 'kote': 'kote', 'do': 'dou', 'dou': 'dou', 'tsuki': 'tsuki'}


def arg(name, default=None):
    return sys.argv[sys.argv.index(name) + 1] if name in sys.argv else default


def two_players(people, W, H):
    """いちばん大きい二人（審判や観客より手前で大きい）。左→右の順"""
    ps = sorted(people, key=lambda b: -(b[3] - b[1]))[:2]
    ps = sorted(ps, key=lambda b: b[0] + b[2])
    return [[b[0] / W, b[1] / H, b[2] / W, b[3] / H] for b in ps]


AUTO_SIDE = '--auto-side' in sys.argv


def side_and_part(net, raw_list):
    """二人を囲んだ4コマ（反転なし）の束 → [(打突らしさ, 側, 部位の確率, 分類)]"""
    out = []
    with torch.no_grad():
        for i in range(0, len(raw_list), 32):
            ch = raw_list[i:i + 32]
            a = net(WN.to_tensor(ch))
            b = net(WN.to_tensor([[cv2.flip(f, 1) for f in fs] for fs in ch]))
            for j in range(len(ch)):
                sa, sb = a[2][j].softmax(0), b[2][j].softmax(0)
                side = 'R' if (sa[1] + sb[0]) > (sa[0] + sb[1]) else 'L'
                lp, lc = (b if side == 'R' else a)[0][j].softmax(0), (b if side == 'R' else a)[1][j]
                pn = (a[0][j].softmax(0) + b[0][j].softmax(0)) / 2
                out.append((1 - pn[WN.PARTS.index('none')].item(), side, lp, WN.CATS[lc.argmax().item()]))
    return out


def scan(video, net, pose):
    """動画を 10コマ/秒で読み、二人の枠を取り、0.1秒ごとの窓で打突らしさと部位を出す"""
    cap = cv2.VideoCapture(video); vfps = cap.get(cv2.CAP_PROP_FPS) or 30
    W, H = cap.get(3), cap.get(4)
    step = max(1, round(vfps / 10)); small_w = 320; k0 = small_w / W
    frames, boxes, i = [], [], 0
    while True:
        ok, im = cap.read()
        if not ok: break
        if i % step == 0:
            r = pose(im, verbose=False, conf=0.25, imgsz=(384, 640))[0]
            boxes.append(two_players(r.boxes.xyxy.tolist(), W, H))
            frames.append(cv2.resize(im, (small_w, int(H * k0)), interpolation=cv2.INTER_AREA))
        i += 1
    fps = vfps / step
    sh, sw = frames[0].shape[:2]
    idx = [int(round(o * fps)) for o in OFFSETS]
    ts, raws = [], []
    for c in range(-idx[0], len(frames) - idx[-1]):
        bx = [{'attacker': boxes[c + d][0], 'opponent': boxes[c + d][1]} for d in idx if len(boxes[c + d]) == 2]
        if len(bx) < 3: continue
        x0, y0, x1, y1 = WN.crop_box(dict(boxes=bx), sw, sh)
        k = WN.SIZE / max(1.0, x1 - x0)
        M = np.float32([[k, 0, -x0 * k], [0, k, -y0 * k]])
        raws.append([cv2.warpAffine(frames[c + idx[j]], M, (WN.SIZE, WN.SIZE), flags=cv2.INTER_AREA) for j in WN.USE])
        ts.append(c / fps)
    res = side_and_part(net, raws)
    thr = float(arg('--thr', '0.5'))
    found = []
    for n, (t, r) in enumerate(zip(ts, res)):
        near = [res[m][0] for m in range(len(ts)) if abs(ts[m] - t) <= 0.4]
        if r[0] >= thr and r[0] >= max(near):
            found.append(dict(t=round(t, 2), score=round(r[0], 2), side=r[1], part=WN.PARTS[r[2][:4].argmax().item()], cat=r[3]))
    for f in found:
        print('%7.2f秒 打突らしさ %3.0f%%  %s が打った  %s  %s' % (f['t'], 100 * f['score'], '左' if f['side'] == 'L' else '右', WN.JP[f['part']], WN.JP[f['cat']]))
    if arg('--labels'):
        L = json.load(open(arg('--labels'), encoding='utf-8'))
        marks = L['marks']; used = set(); tp = okp = oks = 0
        for f in found:
            m = min((m for m in range(len(marks)) if m not in used), key=lambda m: abs(marks[m]['t'] - f['t']), default=None)
            if m is not None and abs(marks[m]['t'] - f['t']) <= 0.3:
                used.add(m); tp += 1
                okp += PART.get(marks[m].get('tech')) == f['part']; oks += marks[m].get('side') == f['side']
        print('正解 %d本  見つけた %d本  当たり %d本  見逃し %d%%  まちがい %d%%  部位 %d%%（当たりのうち）  打った人の左右 %d%%' % (
            len(marks), len(found), tp, round(100 * (1 - tp / max(1, len(marks)))), round(100 * (1 - tp / max(1, len(found)))),
            round(100 * okp / max(1, tp)), round(100 * oks / max(1, tp))))
    if arg('--out'):
        json.dump(found, open(arg('--out'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)


def main():
    from ultralytics import YOLO
    video = sys.argv[1]
    ck = torch.load(arg('--model'), map_location='cpu', weights_only=True)
    net = WN.WazaNet().to(WN.dev); net.load_state_dict(ck['state']); net.eval()
    pose = YOLO(arg('--pose', 'yolov8x-pose.pt'), task='pose')
    if '--scan' in sys.argv:
        return scan(video, net, pose)
    if arg('--labels'):
        L = json.load(open(arg('--labels'), encoding='utf-8'))
        marks = [m for m in L['marks'] if PART.get(m.get('tech'))]
    else:
        marks = [{'t': float(x.split(':')[0]), 'side': (x.split(':') + [None])[1]} for x in arg('--times').split(',')]
    cap = cv2.VideoCapture(video); vfps = cap.get(cv2.CAP_PROP_FPS) or 30
    W, H = cap.get(3), cap.get(4)
    rows, P, C, D = [], [], [], []
    for m in marks:
        imgs, boxes = [], []
        for off in OFFSETS:
            cap.set(cv2.CAP_PROP_POS_FRAMES, int(round((m['t'] + off) * vfps)))
            ok, im = cap.read()
            if not ok: break
            r = pose(im, verbose=False, conf=0.25)[0]
            two = two_players(r.boxes.xyxy.tolist(), W, H)
            imgs.append(im)
            boxes.append(two)
        if len(imgs) < len(OFFSETS) or sum(len(b) == 2 for b in boxes) < 3:
            print('%.2f秒: 二人が見つからない' % m['t']); continue
        bx = [{'attacker': b[0], 'opponent': b[1]} if len(b) == 2 else {} for b in boxes]
        x0, y0, x1, y1 = WN.crop_box(dict(boxes=bx), W, H)          # 二人を囲む範囲（どちらが打ったかに関係ない）
        k = WN.SIZE / max(1.0, x1 - x0)
        M = np.float32([[k, 0, -x0 * k], [0, k, -y0 * k]])
        raw = [cv2.warpAffine(imgs[j], M, (WN.SIZE, WN.SIZE), flags=cv2.INTER_AREA) for j in WN.USE]
        side = m.get('side') if not AUTO_SIDE else None
        guessed = side is None
        if guessed:                                                  # 打った人の左右をモデルが決める（反転して両方見て平均）
            with torch.no_grad():
                a = net(WN.to_tensor([raw]))[2].softmax(1)[0]
                b = net(WN.to_tensor([[cv2.flip(f, 1) for f in raw]]))[2].softmax(1)[0]
            side = 'R' if (a[1] + b[0]) > (a[0] + b[1]) else 'L'
        frames = [cv2.flip(f, 1) for f in raw] if side == 'R' else raw
        with torch.no_grad():
            lp, lc, _ = net(WN.to_tensor([frames]))
        p, q = lp.softmax(1)[0], lc.argmax(1).item()
        part = WN.PARTS[p[:4].argmax().item()]                       # 時刻は分かっているので「打突なし」は選ばない
        truth = PART.get(m.get('tech'))
        rows.append(dict(t=m['t'], side=side, side_truth=m.get('side'), part=part, conf=round(p[:4].max().item(), 2), cat=WN.CATS[q], truth=truth, truth_cat=m.get('cat')))
        print('%7.2f秒 %s%s 答え %-3s(%.0f%%) %-4s  %s' % (m['t'], side, '?' if guessed else ' ', WN.JP[part], 100 * p[:4].max().item(), WN.JP[WN.CATS[q]],
                                                    ('正解 ' + WN.JP[truth] + (' ○' if truth == part else ' ×')) if truth else ''))
    scored = [r for r in rows if r['truth']]
    if scored:
        ok = sum(r['part'] == r['truth'] for r in scored)
        okc = sum(r['cat'] == r['truth_cat'] for r in scored if r['truth_cat'])
        nc = sum(1 for r in scored if r['truth_cat'])
        print('部位 %d%%（%d/%d）  分類 %s' % (round(100 * ok / len(scored)), ok, len(scored), '%d%%' % round(100 * okc / nc) if nc else '-'))
        sd = [r for r in rows if r['side_truth']]
        if AUTO_SIDE and sd:
            print('打った人の左右 %d%%（%d本）' % (round(100 * sum(r['side'] == r['side_truth'] for r in sd) / len(sd)), len(sd)))
        print('いつも「面」と答えた場合: %d%%' % round(100 * sum(r['truth'] == 'men' for r in scored) / len(scored)))
    if arg('--out'):
        json.dump(rows, open(arg('--out'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)


if __name__ == '__main__':
    main()
