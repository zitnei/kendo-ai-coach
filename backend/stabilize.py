"""骨格の仕上げ: 追跡が終わった後に、選手①②の骨格を「消えにくく・重なったら出さない」に整える。

追跡（tracking.py / main.py のタップ追跡 / analyze_videos.py --targets）が出した
フレームごとの poses=[選手①, 選手②] と status を受け取り、次の2つだけを行う。

1. 重なり（overlap）
   2人の骨格が画面上で重なっている（体の枠が大きく重なる・体の中心がほぼ同じ）コマは、
   どちらの骨格がどちらの選手か取り違えやすく、関節も混ざる。
   **このコマは2人とも骨格を出さない**（status = "clinch"）。解析にも使わない。

2. 見失った間を埋める（interpolated）
   同じ選手を、見失う前と後の両方で捉えていて、その間の移動が人として無理のない範囲なら、
   前後の骨格からなめらかにつないで出す（status = "interpolated"、画面では「（推定）」）。
   実測ではないので、骨格の取得率や打突の検出では「取れた」に数えない。
   ・動画の最初と最後（片側しか無い所）は埋めない
   ・重なりのコマは埋めない（1. を優先）
   ・長すぎる抜け・移動が大きすぎる抜けは埋めない（別人をつなぐおそれ）

選手①②の割り当て（誰が①か）は変えない。①②の固定は追跡側（タップで選んだ2人）で決める。
"""

FPS_DEFAULT = 10

# 重なりの判定
OVERLAP_IOU = 0.35          # 2人の体の枠がこれ以上重なっていたら「重なり」
OVERLAP_CENTER = 0.25       # 体の中心の距離が、体の高さのこの割合未満なら「重なり」

# 見失った間を埋める条件
FILL_MAX_SEC = 5.0          # これより長く見失った間は埋めない
FILL_MAX_SPEED = 1.5        # 1秒あたり、体の高さのこの倍まで動いてよい（踏み込みでも収まる）

STATUS_TRACKED = "tracked"
STATUS_INTERPOLATED = "interpolated"
STATUS_CLINCH = "clinch"

JOINTS = ('nose', 'left_shoulder', 'right_shoulder', 'left_elbow', 'right_elbow',
          'left_wrist', 'right_wrist', 'left_hip', 'right_hip', 'left_knee', 'right_knee',
          'left_ankle', 'right_ankle')


def _pts(pose):
    out = []
    for k in JOINTS:
        j = pose.get(k) if pose else None
        if j and isinstance(j.get('x'), (int, float)) and (j.get('visibility') is None or j['visibility'] > 0.3):
            out.append((j['x'], j['y']))
    return out


def _box(pose):
    pts = _pts(pose)
    if len(pts) < 4:
        return None
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    return (min(xs), min(ys), max(xs), max(ys))


def _center(pose):
    b = _box(pose)
    return None if b is None else ((b[0] + b[2]) / 2, (b[1] + b[3]) / 2)


def _height(pose):
    b = _box(pose)
    return None if b is None else max(1e-3, b[3] - b[1])


def _iou(a, b):
    ix = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    ua = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return inter / ua if ua > 0 else 0.0


def is_overlap(pa, pb):
    """2人の骨格が画面上で重なっているか。"""
    ba, bb = _box(pa), _box(pb)
    if ba is None or bb is None:
        return False
    if _iou(ba, bb) >= OVERLAP_IOU:
        return True
    ca, cb = _center(pa), _center(pb)
    h = (_height(pa) + _height(pb)) / 2
    return ((ca[0] - cb[0]) ** 2 + (ca[1] - cb[1]) ** 2) ** 0.5 < OVERLAP_CENTER * h


def _lerp_pose(pa, pb, t):
    out = {}
    for k in JOINTS:
        ja, jb = pa.get(k), pb.get(k)
        if ja and jb and isinstance(ja.get('x'), (int, float)) and isinstance(jb.get('x'), (int, float)):
            va, vb = ja.get('visibility'), jb.get('visibility')
            out[k] = {
                'x': ja['x'] + (jb['x'] - ja['x']) * t,
                'y': ja['y'] + (jb['y'] - ja['y']) * t,
                'visibility': min(va if va is not None else 1.0, vb if vb is not None else 1.0),
            }
    return out


def stabilize(frames, fps=FPS_DEFAULT):
    """frames を書き換えて返す。集計（何コマ消した・埋めたか）も返す。"""
    n = len(frames)
    info = {'overlap_frames': 0, 'filled': [0, 0], 'gaps_left': [0, 0]}

    def poses_of(f):
        ps = list(f.get('poses') or [])
        while len(ps) < 2:
            ps.append(None)
        return ps

    def status_of(f):
        st = list(f.get('status') or [])
        while len(st) < 2:
            st.append(None)
        return st

    # 1. 重なり: 2人とも出さない
    overlap = [False] * n
    for i, f in enumerate(frames):
        ps = poses_of(f)
        if ps[0] and ps[1] and is_overlap(ps[0], ps[1]):
            overlap[i] = True
            f['poses'] = [None, None]
            f['status'] = [STATUS_CLINCH, STATUS_CLINCH]
            info['overlap_frames'] += 1

    # 2. 見失った間を埋める（選手ごと）
    max_gap = int(round(FILL_MAX_SEC * fps))
    for k in (0, 1):
        known = [i for i, f in enumerate(frames) if poses_of(f)[k]]
        for a, b in zip(known, known[1:]):
            gap = b - a - 1
            if gap <= 0:
                continue
            # 重なりのコマが挟まっていれば、そのコマは埋めない（重なり以外の所だけ埋める）
            pa, pb = poses_of(frames[a])[k], poses_of(frames[b])[k]
            ca, cb = _center(pa), _center(pb)
            ha, hb = _height(pa), _height(pb)
            ok = gap <= max_gap and ca and cb and ha and hb
            if ok:
                dist = ((ca[0] - cb[0]) ** 2 + (ca[1] - cb[1]) ** 2) ** 0.5
                secs = (gap + 1) / fps
                ok = dist <= FILL_MAX_SPEED * ((ha + hb) / 2) * secs
            if not ok:
                info['gaps_left'][k] += 1
                continue
            for i in range(a + 1, b):
                if overlap[i]:
                    continue
                f = frames[i]
                ps, st = poses_of(f), status_of(f)
                ps[k] = _lerp_pose(pa, pb, (i - a) / (b - a))
                st[k] = STATUS_INTERPOLATED
                f['poses'], f['status'] = ps, st
                info['filled'][k] += 1

    # 先頭の関節（古い形式で frame 直下に選手①の関節を置いているもの）を poses[0] に合わせる
    for f in frames:
        for j in JOINTS:
            f.pop(j, None)
        first = next((p for p in (f.get('poses') or []) if p), None)
        if first:
            f.update(first)
    return frames, info


# 人が直した骨格から覚えた数値があれば、それで上書きする（tools/learn_tracking.py が作る）
try:
    from learned_params import apply as _apply_learned
    LEARNED_PARAMS = _apply_learned(globals(), "stabilize")
except Exception:  # 読めなくても、今までの数値で動かす
    LEARNED_PARAMS = {}
