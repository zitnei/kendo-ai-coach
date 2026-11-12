"""解析結果の骨格と竹刀を元動画に重ねて、確認用のmp4を書き出す。

骨格は 10fps で取っているので、元動画の各フレームに対して一番近い解析フレームを当てる。
骨格が出せなかったときは、その理由（隠れている／画面外など）を画面に出す。
竹刀は、骨格データに shinai が入っていればそれを、無ければその場で検出して描く。

使い方:
    py -3 render_video.py <骨格json> <元動画> <出力mp4> [解析fps] [開始秒] [長さ秒]

    例) py -3 render_video.py ../shinai/try_frames_new1.json  D:\\v.mp4  out.mp4  10  30  20
"""
import json, os, sys

import cv2

json_path = sys.argv[1]
video = sys.argv[2]
out_path = sys.argv[3]
pose_fps = float(sys.argv[4]) if len(sys.argv) > 4 else 10.0
start_sec = float(sys.argv[5]) if len(sys.argv) > 5 else 0.0
dur_sec = float(sys.argv[6]) if len(sys.argv) > 6 else 0.0     # 0 なら最後まで

frames = json.load(open(json_path, encoding='utf-8'))['frames']

# 竹刀がデータに無ければ、その場で検出する（学習済みモデルがあるときだけ）
_detect = None
if not any((f.get('shinai') for f in frames)):
    try:
        sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'shinai'))
        import infer_shinai as _I
        _detect = _I.detect
    except Exception as e:
        print('竹刀モデルを読めないので骨格だけ描きます:', e)

LINKS = [('left_shoulder', 'right_shoulder'), ('left_shoulder', 'left_elbow'), ('left_elbow', 'left_wrist'),
         ('right_shoulder', 'right_elbow'), ('right_elbow', 'right_wrist'), ('left_shoulder', 'left_hip'),
         ('right_shoulder', 'right_hip'), ('left_hip', 'right_hip'), ('left_hip', 'left_knee'),
         ('left_knee', 'left_ankle'), ('right_hip', 'right_knee'), ('right_knee', 'right_ankle'),
         ('nose', 'left_shoulder'), ('nose', 'right_shoulder')]
COLORS = [(20, 255, 57), (255, 229, 0)]      # 選手①=緑 / 選手②=シアン（アプリの表示と同じ）
LABEL = ['P1', 'P2']
STATUS_TEXT = {
    'tracked': 'OK',
    'interpolated': 'estimated',
    'clinch': 'hidden: clinch',
    'occluded': 'hidden: blocked',
    'out_of_view': 'out of view',
    'undetected': 'not found',
    'unknown': '-',
    'not_filmed': 'not filmed',
}

cap = cv2.VideoCapture(video)
vfps = cap.get(cv2.CAP_PROP_FPS) or 30.0
w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
if start_sec > 0:
    cap.set(cv2.CAP_PROP_POS_FRAMES, int(round(start_sec * vfps)))

os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
vw = cv2.VideoWriter(out_path, cv2.VideoWriter_fourcc(*'mp4v'), vfps, (w, h))

n = 0
limit = int(dur_sec * vfps) if dur_sec > 0 else None
while True:
    ok, img = cap.read()
    if not ok:
        break
    if limit is not None and n >= limit:
        break
    fi = int(round((start_sec + n / vfps) * pose_fps))
    if fi >= len(frames):
        break
    fr = frames[fi]
    poses = fr.get('poses') or []
    status = fr.get('status') or []
    shinai = fr.get('shinai') or []
    for pi in range(2):
        # poses[0]=選手① / poses[1]=選手② と位置が固定（写っていなければ None）
        p = poses[pi] if pi < len(poses) else None
        col = COLORS[pi]
        if not p:
            continue
        if p.get('position_only'):
            # 自分だけ選んだときの相手: 間合いを測る腰の位置だけ（骨格は持っていない）
            hs = [p[k] for k in ('left_hip', 'right_hip') if isinstance(p.get(k), dict)]
            if hs:
                c = (int(sum(q['x'] for q in hs) / len(hs) * w), int(sum(q['y'] for q in hs) / len(hs) * h))
                cv2.circle(img, c, 14, col, 3)
                cv2.putText(img, 'opponent', (c[0] - 50, c[1] - 24), cv2.FONT_HERSHEY_SIMPLEX, 0.8, col, 2)
            continue
        for a, b in LINKS:
            pa, pb = p.get(a), p.get(b)
            if not pa or not pb:
                continue
            if pa.get('visibility', 1) < 0.3 or pb.get('visibility', 1) < 0.3:
                continue
            cv2.line(img, (int(pa['x'] * w), int(pa['y'] * h)),
                     (int(pb['x'] * w), int(pb['y'] * h)), col, 3)
        for j in p.values():
            if isinstance(j, dict) and j.get('visibility', 1) >= 0.3:
                cv2.circle(img, (int(j['x'] * w), int(j['y'] * h)), 4, col, -1)
        lh, rh = p.get('left_hip'), p.get('right_hip')
        if lh and rh:
            cx = int((lh['x'] + rh['x']) / 2 * w)
            cy = int((lh['y'] + rh['y']) / 2 * h)
            cv2.putText(img, LABEL[pi], (cx - 18, cy - 60),
                        cv2.FONT_HERSHEY_SIMPLEX, 1.1, col, 3)

        # --- 竹刀（手元→剣先。剣先に白丸） ---
        s = shinai[pi] if pi < len(shinai) else None
        g = t = None
        if s and s.get('tip'):
            g = (int(s['grip']['x'] * w), int(s['grip']['y'] * h))
            t = (int(s['tip']['x'] * w), int(s['tip']['y'] * h))
        elif _detect is not None and (status[pi] if pi < len(status) else '') == 'tracked':
            r = _detect(img, p, w, h)
            if r:
                g = (int(r['grip'][0]), int(r['grip'][1]))
                t = (int(r['tip'][0]), int(r['tip'][1]))
        if g and t:
            cv2.line(img, g, t, col, 5)
            cv2.circle(img, t, 9, (255, 255, 255), -1)
            cv2.circle(img, t, 9, col, 3)

    # 右上に各選手の状態を出す（骨格が無いときの理由が分かる）
    for pi in range(2):
        st = status[pi] if pi < len(status) else 'unknown'
        line = '%s %s' % (LABEL[pi], STATUS_TEXT.get(st, st))
        cv2.putText(img, line, (w - 430, 60 + pi * 45),
                    cv2.FONT_HERSHEY_SIMPLEX, 1.0, COLORS[pi], 3)
    cv2.putText(img, '%.1fs' % (start_sec + n / vfps), (20, 55),
                cv2.FONT_HERSHEY_SIMPLEX, 1.3, (0, 255, 0), 3)
    vw.write(img)
    n += 1

cap.release()
vw.release()
print('書き出し: %s（%d コマ / %.1f秒）' % (out_path, n, n / vfps))
