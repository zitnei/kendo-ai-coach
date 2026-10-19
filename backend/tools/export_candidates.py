"""骨格の指し直し用に、動画の各コマで見つかった「全員」の骨格を書き出す。

    py -3 export_candidates.py [動画名…]    （省略すると det/ にある全部）

入力:  <KENDO_WORK>/det/<動画名>.pkl     （analyze_videos.py が残した検出結果）
出力:  <KENDO_WORK>/candidates/<動画名>.json

ブラウザの「骨格を直す」（/label/fix）で、動画と一緒に読み込む。
人が「この人がP1、この人がP2」と指し直すと、その人を前後に追いかけ直して、
選手①②の骨格（frames と同じ形）を作り直せる。

形（小さくするため、関節は配列にしている）:
    {"version": 1, "kind": "candidates", "video_name": ..., "pose_fps": 10,
     "joints": [関節の名前 13個],
     "frames": [ [ [cx, cy, h, [x,y,v, x,y,v, ...13個], [見た目のヒストグラム]], ...人数分 ], ...コマ数分 ]}
"""
import json
import os
import pickle
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'shinai'))
sys.stdout.reconfigure(encoding='utf-8')

import paths  # noqa: E402

FPS = 10
JOINTS = ['nose', 'left_shoulder', 'right_shoulder', 'left_elbow', 'right_elbow', 'left_wrist', 'right_wrist',
          'left_hip', 'right_hip', 'left_knee', 'right_knee', 'left_ankle', 'right_ankle']


def r(v, n=3):
    return round(float(v), n)


def person(p):
    js = []
    for k in JOINTS:
        j = (p.get('joints') or {}).get(k)
        if j and isinstance(j.get('x'), (int, float)):
            js += [r(j['x']), r(j['y']), r(j.get('visibility') if j.get('visibility') is not None else 1.0, 2)]
        else:
            js += [None, None, 0]
    app = [r(v, 3) for v in (p.get('appearance') or [])]
    return [r(p['cx']), r(p['cy']), r(p['h']), js, app]


def export(stem):
    src = os.path.join(paths.WORK, 'det', stem + '.pkl')
    d = pickle.load(open(src, 'rb'))
    frames = [[person(p) for p in f] for f in d['per_frame']]
    out_dir = os.path.join(paths.WORK, 'candidates')
    os.makedirs(out_dir, exist_ok=True)
    op = os.path.join(out_dir, stem + '.json')
    json.dump({'version': 1, 'kind': 'candidates', 'video_name': stem, 'pose_fps': FPS,
               'joints': JOINTS, 'frames': frames}, open(op, 'w', encoding='utf-8'), separators=(',', ':'))
    n = sum(len(f) for f in frames)
    print('  %s  %dコマ / 候補 %d人ぶん / %.1fMB' % (stem, len(frames), n, os.path.getsize(op) / 1e6))
    return op


def main():
    names = [os.path.splitext(os.path.basename(a))[0] for a in sys.argv[1:]]
    if not names:
        names = sorted(os.path.splitext(f)[0] for f in os.listdir(os.path.join(paths.WORK, 'det')) if f.endswith('.pkl'))
    for s in names:
        export(s)


if __name__ == '__main__':
    main()
