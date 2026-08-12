"""解析結果の骨格を元動画に重ねて、確認用のmp4を書き出す。

骨格は 10fps で取っているので、元動画の各フレームに対して一番近い解析フレームを当てる。
骨格が出せなかったときは、その理由（隠れている／画面外など）を画面に出す。
"""
import json, os, sys, cv2

SC = r'C:\Users\DX16B\AppData\Local\Temp\claude\C--Users-DX16B-Downloads-kendo-ai-coach-main-kendo-ai-coach-main\3e13d00e-8c99-4f76-8b78-b6150e393baa\scratchpad'

json_name = sys.argv[1]
video = sys.argv[2]
out_path = sys.argv[3]
pose_fps = float(sys.argv[4]) if len(sys.argv) > 4 else 10.0

d = json.load(open(os.path.join(SC, json_name), encoding='utf-8'))
frames = d['frames']

LINKS = [('left_shoulder', 'right_shoulder'), ('left_shoulder', 'left_elbow'), ('left_elbow', 'left_wrist'),
         ('right_shoulder', 'right_elbow'), ('right_elbow', 'right_wrist'), ('left_shoulder', 'left_hip'),
         ('right_shoulder', 'right_hip'), ('left_hip', 'right_hip'), ('left_hip', 'left_knee'),
         ('left_knee', 'left_ankle'), ('right_hip', 'right_knee'), ('right_knee', 'right_ankle'),
         ('nose', 'left_shoulder'), ('nose', 'right_shoulder')]
COLORS = [(60, 60, 255), (255, 170, 40)]     # 選手①=赤 / 選手②=青
LABEL = ['P1', 'P2']
STATUS_TEXT = {
    'tracked': '',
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
total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))

os.makedirs(os.path.dirname(out_path), exist_ok=True)
vw = cv2.VideoWriter(out_path, cv2.VideoWriter_fourcc(*'mp4v'), vfps, (w, h))

n = 0
while True:
    ok, img = cap.read()
    if not ok:
        break
    fi = int(round(n / vfps * pose_fps))
    if fi >= len(frames):
        break
    fr = frames[fi]
    poses = fr.get('poses') or []
    status = fr.get('status') or []
    for pi in range(2):
        # poses[0]=選手① / poses[1]=選手② と位置が固定（写っていなければ None）
        p = poses[pi] if pi < len(poses) else None
        col = COLORS[pi]
        if p:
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
    # 右上に各選手の状態を出す（骨格が無いときの理由が分かる）
    for pi in range(2):
        st = status[pi] if pi < len(status) else 'unknown'
        txt = STATUS_TEXT.get(st, st)
        line = '%s %s' % (LABEL[pi], txt if txt else 'OK')
        cv2.putText(img, line, (w - 430, 60 + pi * 45),
                    cv2.FONT_HERSHEY_SIMPLEX, 1.0, COLORS[pi], 3)
    cv2.putText(img, '%.1fs' % (n / vfps), (20, 55),
                cv2.FONT_HERSHEY_SIMPLEX, 1.3, (0, 255, 0), 3)
    vw.write(img)
    n += 1

cap.release()
vw.release()
print('WROTE', out_path, n, 'frames', os.path.exists(out_path))
