"""正しい技が分かっている本物の動画（お手本など）から、waza_net 用の短い動画（CG と同じ形）を切り出す。

    python real_kihon_clips.py <動画> <打突の一覧.json> <出力フォルダ> [--pose yolov8x-pose.pt] [--neg 2]

打突の一覧: [{"t": 秒, "part": "men|kote|dou|tsuki", "side": "L|R"（打った人の画面の側）, "cat": "shikake|oji|hiki",
             "tech": "kihon1", "name": "…"}, …]
--neg N: 打突と打突の間から、どの打突からも 0.6秒以上はなれた「打突ではない場面」を N 本ずつ切り出す（part=none）
人の絵は学習に使うあいだだけ置き、終わったら出力フォルダごと消すこと。
"""
import json
import os
import random
import sys

import cv2

OFFSETS = [-0.5, -0.4, -0.3, -0.2, -0.1, 0.0, 0.1, 0.2]


def arg(name, default=None):
    return sys.argv[sys.argv.index(name) + 1] if name in sys.argv else default


def main():
    from ultralytics import YOLO
    video, lst, out = sys.argv[1:4]
    pose = YOLO(arg('--pose', 'yolov8x-pose.pt'), task='pose')
    items = json.load(open(lst, encoding='utf-8'))
    neg = int(arg('--neg', '0'))
    rng = random.Random(0)
    ts = sorted(x['t'] for x in items)
    if neg:
        for a, b in zip(ts, ts[1:]):
            lo, hi = a + 0.6, b - 0.6
            if hi - lo < 0.3 or b - a > 8: continue                   # 遠すぎる間は場面が変わっていることがある
            for _ in range(neg):
                items.append(dict(t=round(rng.uniform(lo, hi), 2), part='none', side='L', cat='shikake', tech='neg', name='打突なし'))
    cap = cv2.VideoCapture(video); vfps = cap.get(cv2.CAP_PROP_FPS) or 30
    W, H = cap.get(3), cap.get(4)
    os.makedirs(out, exist_ok=True); n = 0
    for k, it in enumerate(items):
        d = os.path.join(out, 'r%04d' % k)
        boxes, ok_all = [], True
        os.makedirs(d, exist_ok=True)
        for j, off in enumerate(OFFSETS):
            cap.set(cv2.CAP_PROP_POS_FRAMES, int(round((it['t'] + off) * vfps)))
            ok, im = cap.read()
            if not ok: ok_all = False; break
            cv2.imwrite(os.path.join(d, '%02d.jpg' % j), im, [cv2.IMWRITE_JPEG_QUALITY, 92])
            r = pose(im, verbose=False, conf=0.25, imgsz=(384, 640))[0]
            ps = sorted(r.boxes.xyxy.tolist(), key=lambda b: -(b[3] - b[1]))[:2]
            ps = sorted(ps, key=lambda b: b[0] + b[2])
            ps = [[b[0] / W, b[1] / H, b[2] / W, b[3] / H] for b in ps]
            if len(ps) == 2:
                a = 0 if it['side'] == 'L' else 1
                boxes.append({'attacker': ps[a], 'opponent': ps[1 - a]})
            else:
                boxes.append({})
        if not ok_all or sum(1 for b in boxes if b) < 3:
            continue
        json.dump(dict(part=it['part'], base=it['part'], name=it.get('name'), tech=it.get('tech'), cat=it.get('cat', 'shikake'),
                       video=it.get('video', os.path.splitext(os.path.basename(video))[0]), t=it['t'], contact_index=5,
                       offsets=OFFSETS, attacker_side=it['side'], boxes=boxes),
                  open(os.path.join(d, 'clip.json'), 'w', encoding='utf-8'), ensure_ascii=False)
        n += 1
    print('切り出した', n)


if __name__ == '__main__':
    main()
