"""打突（うちだし）の時刻に、人が印を付ける道具。

いま打突は骨格の「拳が落ちる速さ」だけで見つけている。正解データが無いため
精度を測れず、しきい値も推測で決めるしかない。竹刀で効果があったやり方
（人が実映像に印を付ける → 数字で測る → 微調整する）を打突でもやる。

師範の16項目のうち好機5・技3の計8点が打突検出の上に乗っているので、
ここが狂うと採点の半分が狂う。

使い方:
    py -3 label_strikes.py <動画> [骨格json]      （打突の印付け.bat からも起動できる）

    骨格jsonを省くと <KENDO_WORK>/frames/<動画名>.json を使う（analyze_videos.py が
    書く場所。動画を選べば骨格も自動で一致する）。無ければ ../shinai/try_frames.json。
左右で押していただくのは、追跡が途中で別人に飛ぶため。実測で12〜25%のコマで
飛んでいる。「選手①」は追跡の番号なので、飛ぶと意味が変わってしまい、正解
データ自体が壊れる。「画面の左にいる方」なら人には常に一意で、採点のときに
その時刻の位置から追跡の番号へ対応づけられる。

    骨格は緑とシアンで重ねて表示するが、これは追跡の結果であって
    印の付け方とは関係ない。左右だけ見て押していただければよい。

操作:
    space   再生 / 一時停止
    1       いま写っているコマで「画面の左の選手が打突した」と印を付ける（自動で一時停止）
    2       同じく「画面の右の選手」
    , / .   1コマ戻る / 進む     ← 印は一時停止して1コマずつ合わせると正確
    j / l   1秒 戻る / 進む
    J / L   5秒 戻る / 進む
    u       直前の印を取り消す
    x       いまの時刻に一番近い印を消す
    q       保存して終了（次回は続きから）

印は付けるたびに保存する。途中で落ちても手作業は消えない。

「見た範囲」も自動で記録する。再生・コマ送りで通った所だけを見た範囲とし、
飛ばした所は入れない。これが無いと「印が無い＝打突が無い」と言えず、
誤検出の数を測れない（見ていないだけかもしれないため）。

出力: <KENDO_WORK>/strike_labels/<動画名>.json
"""
import json
import os
import sys

import cv2

sys.stdout.reconfigure(encoding='utf-8')

HERE = os.path.dirname(os.path.abspath(__file__))
BACKEND = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(BACKEND, 'shinai'))
import paths  # noqa: E402

POSE_FPS = 10.0          # 骨格を取った間隔。try_track.py / analyzeMatch と同じ
VIEW_W = 1100            # 表示の横幅
BAR_H = 54               # 下に出す時間の帯の高さ
REVIEW_GAP = 0.5         # これ以内の移動なら「その間も見た」とみなす（秒）

LINKS = [('left_shoulder', 'right_shoulder'), ('left_shoulder', 'left_elbow'),
         ('left_elbow', 'left_wrist'), ('right_shoulder', 'right_elbow'),
         ('right_elbow', 'right_wrist'), ('left_shoulder', 'left_hip'),
         ('right_shoulder', 'right_hip'), ('left_hip', 'right_hip'),
         ('left_hip', 'left_knee'), ('left_knee', 'left_ankle'),
         ('right_hip', 'right_knee'), ('right_knee', 'right_ankle'),
         ('nose', 'left_shoulder'), ('nose', 'right_shoulder')]
COLORS = [(20, 255, 57), (255, 229, 0)]      # 追跡の①=緑 / ②=シアン（アプリの表示と同じ）
SIDE_COLORS = {'L': (80, 200, 255), 'R': (255, 140, 80)}   # 左=橙 / 右=青（印の色）
# 骨格の状態。render_video.py と同じ言葉にそろえる
STATUS_TEXT = {
    'tracked': '', 'interpolated': '(estimated)', 'clinch': '(hidden)',
    'occluded': '(hidden)', 'out_of_view': '(out of view)',
    'undetected': '(not found)', 'not_filmed': '(not filmed)', 'unknown': '',
}


def labels_path(video):
    stem = os.path.splitext(os.path.basename(video))[0]
    return os.path.join(paths.WORK, 'strike_labels', stem + '.json')


def load_labels(video, frames_file, vfps):
    """続きから始められるよう、前回の印を読む。

    印を付けた動画と別の動画を開いていないかを必ず確かめる。竹刀で同じ
    取り違えをやって「精度0%」という誤った結果を出したことがある。
    """
    p = labels_path(video)
    if os.path.exists(p):
        with open(p, encoding='utf-8') as fh:
            d = json.load(fh)
        if os.path.basename(d.get('video', '')) != os.path.basename(video):
            print('！ この印は別の動画のものです:', d.get('video'))
            sys.exit(1)
        d.setdefault('marks', [])
        d.setdefault('reviewed', [])
        d.setdefault('frames_path', os.path.abspath(frames_file))
        return d
    return {'version': 1, 'video': os.path.abspath(video),
            'video_name': os.path.basename(video), 'video_fps': vfps,
            'frames_file': os.path.basename(frames_file),
            'frames_path': os.path.abspath(frames_file), 'pose_fps': POSE_FPS,
            'marks': [], 'reviewed': [], 'attribution': 'side'}


def merge_spans(spans):
    """重なった「見た範囲」をまとめる。"""
    out = []
    for a, b in sorted([[round(a, 2), round(b, 2)] for a, b in spans if b > a]):
        if out and a <= out[-1][1] + 0.05:
            out[-1][1] = max(out[-1][1], b)
        else:
            out.append([a, b])
    return out


def spans_total(spans):
    return sum(b - a for a, b in spans)


def save_labels(data):
    p = labels_path(data['video'])
    os.makedirs(os.path.dirname(p), exist_ok=True)
    # 中身を作り直さず、その場で並べ替える。作り直すと呼び出し側が持っている
    # リストと切り離され、以後の追加が保存されなくなる
    data['marks'].sort(key=lambda m: m['t'])
    data['reviewed'][:] = merge_spans(data['reviewed'])
    with open(p, 'w', encoding='utf-8') as fh:
        json.dump(data, fh, ensure_ascii=False, indent=1)


# 骨格の確からしさ（関節の確信度の平均）がこれ未満なら、信用できない印を出す。
# 追跡が観客や審判に乗っているコマが実際にある（会場Aの47.7秒＝画面右下の観客、
# 70.0秒＝手前の観客の髪）。どちらも状態は 'tracked' なので、状態だけでは分からない。
# 確信度は正しいコマで0.5〜0.6、乗り移ったコマで0.13〜0.34だった。
WEAK_CONF = 0.40


def pose_conf(pose):
    """関節の確信度の平均。取れていなければ 0。"""
    vs = [p['visibility'] for p in pose.values()
          if isinstance(p, dict) and p.get('visibility') is not None]
    return sum(vs) / len(vs) if vs else 0.0


def draw_pose(img, pose, color, W, H, label='', status=''):
    """骨格を描く。信用できないものは細く描き、その旨を書く。

    嘘の骨格を堂々と描くと、人がどちらの選手か誤認したまま印を付けてしまう。
    間違った印は、印が無いことより害になる。
    """
    if not pose:
        return
    conf = pose_conf(pose)
    weak = conf < WEAK_CONF
    thick = 1 if weak else 2

    def pt(name):
        p = pose.get(name)
        if not p or not isinstance(p, dict) or 'x' not in p:
            return None
        v = p.get('visibility')
        if v is not None and v <= 0.3:
            return None
        return int(round(p['x'] * W)), int(round(p['y'] * H))

    for a, b in LINKS:
        pa, pb = pt(a), pt(b)
        if pa and pb:
            cv2.line(img, pa, pb, color, thick, cv2.LINE_AA)
    for name in ('left_wrist', 'right_wrist'):
        q = pt(name)
        if q:
            cv2.circle(img, q, 5, color, -1, cv2.LINE_AA)

    head = pt('nose') or pt('left_shoulder') or pt('left_hip')
    if head and label:
        text = '%s %s%s' % (label, status, '  ?? %.2f' % conf if weak else '')
        org = (head[0] + 10, max(18, head[1] - 10))
        cv2.putText(img, text, org, cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 0, 0), 3, cv2.LINE_AA)
        cv2.putText(img, text, org, cv2.FONT_HERSHEY_SIMPLEX, 0.5,
                    (0, 165, 255) if weak else color, 1, cv2.LINE_AA)


def mark_side(m):
    """印がどちら側か。古い形式（player）の印もそのまま読めるようにする。"""
    if 'side' in m:
        return m['side']
    return 'L' if m.get('player') == 0 else 'R'


def draw_bar(img, t, dur, marks, reviewed):
    """下に時間の帯を描く。印＝縦線、見た範囲＝下地の明るい所。"""
    h, w = img.shape[:2]
    y0 = h - BAR_H
    cv2.rectangle(img, (0, y0), (w, h), (32, 32, 32), -1)

    def x_of(sec):
        return int(round(max(0.0, min(1.0, sec / max(dur, 1e-6))) * (w - 1)))

    for a, b in reviewed:
        cv2.rectangle(img, (x_of(a), y0 + 8), (max(x_of(b), x_of(a) + 1), y0 + 20),
                      (110, 110, 110), -1)
    for m in marks:
        x = x_of(m['t'])
        cv2.line(img, (x, y0 + 24), (x, h - 10), SIDE_COLORS.get(mark_side(m), (200, 200, 200)), 2)
    x = x_of(t)
    cv2.line(img, (x, y0), (x, h), (0, 165, 255), 2)


def choose_video():
    """動画を選んでもらう。番号を出して選ばせ、勝手に先頭を選ばない。

    「フォルダの先頭の動画」を黙って使う作りにしていたせいで、印を付けた動画と
    別の動画を突き合わせ、精度0%という誤った結果を出したことがある。
    """
    vids = paths.videos()
    if not vids:
        print('動画が見つかりません（KENDO_VIDEOS を確認してください）:', paths.VIDEO_DIR)
        return None
    print('どの動画に印を付けますか。')
    for i, v in enumerate(vids):
        print('  %d) %s' % (i + 1, os.path.basename(v)))
    try:
        n = int(input('番号: ').strip())
    except (ValueError, EOFError):
        return None
    return vids[n - 1] if 1 <= n <= len(vids) else None


def default_frames(video):
    """その動画の骨格ファイル。動画名で決まる場所を先に見る。

    analyze_videos.py は <KENDO_WORK>/frames/<動画名>.json に書くので、
    動画さえ選べば骨格は自動で一致する。無ければ try_frames.json に落とすが、
    そちらは動画名を持たないので、合っているかは人が見て確かめること。
    """
    named = os.path.join(paths.WORK, 'frames',
                         os.path.splitext(os.path.basename(video))[0] + '.json')
    if os.path.exists(named):
        return named
    return os.path.join(BACKEND, 'shinai', 'try_frames.json')


def main():
    if len(sys.argv) > 1 and sys.argv[1] in ('-h', '--help'):
        print(__doc__)
        return
    video = sys.argv[1] if len(sys.argv) > 1 else choose_video()
    if not video:
        return
    frames_file = sys.argv[2] if len(sys.argv) > 2 else default_frames(video)
    if not os.path.exists(video):
        print('動画が見つかりません:', video)
        return
    if not os.path.exists(frames_file):
        print('骨格データがありません:', frames_file)
        return

    frames = json.load(open(frames_file, encoding='utf-8'))['frames']
    cap = cv2.VideoCapture(video)
    vfps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    W = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    H = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    nvf = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    # 骨格があるのは解析した範囲まで。その先に印を付けても採点に使えない
    dur = min(nvf / vfps if nvf else 1e9, len(frames) / POSE_FPS)
    last_vf = max(0, int(dur * vfps) - 1)

    data = load_labels(video, frames_file, vfps)
    marks = data['marks']
    reviewed = data['reviewed']

    def seen_pct():
        return spans_total(merge_spans(reviewed)) / max(dur, 1e-6) * 100

    print('動画: %s  (%.1f秒 / %.2f fps)' % (os.path.basename(video), dur, vfps))
    print('骨格: %s  (%d コマ / %.0f fps)' % (os.path.basename(frames_file), len(frames), POSE_FPS))
    print('印 %d 件 / 見た範囲 %.1f秒 (%.0f%%)' % (len(marks), spans_total(reviewed), seen_pct()))
    print('space=再生/停止  1=左の選手の打突  2=右の選手の打突  , .=1コマ  j l=1秒  u=取消  x=消す  q=保存して終了')
    print('迷ったら印を付けないでください。間違った印は、印が無いことより害になります。')
    print('押すのは「画面の左右」です。骨格の色（緑・シアン）は追跡の結果なので、気にしないでください。')
    print('追跡は12〜25%のコマで別人に飛びます。左右で押していただければ、その影響を受けません。')
    named = default_frames(video)
    if os.path.abspath(frames_file) != os.path.abspath(named) or named.endswith('try_frames.json'):
        print('！ 骨格 %s が、この動画のものか確かめてください。'
              % os.path.basename(frames_file))
        print('  骨格を動画に重ねて表示します。線が選手に乗っていなければ、別の動画の骨格です。')
        try:
            if sys.stdin.isatty() and input('  この骨格で進めますか？ [y/N]: ').strip().lower() != 'y':
                return
        except EOFError:
            pass          # 自動で動かしているとき（試験など）は止めない

    win = ('kendo strike label   [space]play [1][2]mark [,][.]frame '
           '[j][l]sec [u]undo [x]delete [q]save+quit')
    cv2.namedWindow(win, cv2.WINDOW_AUTOSIZE)

    vf = 0                 # いま表示している動画のフレーム番号
    pending_seek = True    # 次の描画前に cap を vf へ動かすか
    playing = False
    last_t = None          # 直前に見ていた時刻（見た範囲の記録用）。飛んだ後は None
    msg = ''
    img = None
    added = []             # このセッションで付けた順（u で取り消す用）

    def jump(n):
        """飛ぶ（見た範囲には入れない）。"""
        nonlocal vf, pending_seek, playing, last_t
        vf = max(0, min(int(n), last_vf))
        pending_seek = True
        playing = False
        last_t = None

    while True:
        if pending_seek:
            cap.set(cv2.CAP_PROP_POS_FRAMES, vf)
            ok, im = cap.read()
            pending_seek = False
            if not ok:
                break
            img = im
        t = vf / vfps

        # 見た範囲を記録する（飛ばした所は入れない）
        if last_t is not None and 0 <= t - last_t <= REVIEW_GAP:
            reviewed.append([last_t, t])
            if len(reviewed) > 400:
                reviewed[:] = merge_spans(reviewed)
        last_t = t

        shown = img.copy()
        pi = min(len(frames) - 1, int(round(t * POSE_FPS))) if frames else -1
        poses = (frames[pi].get('poses') or [None, None]) if pi >= 0 else [None, None]
        status = (frames[pi].get('status') or []) if pi >= 0 else []
        for k in range(2):
            draw_pose(shown, poses[k] if k < len(poses) else None, COLORS[k], W, H,
                      label='P%d' % (k + 1),
                      status=STATUS_TEXT.get(status[k] if k < len(status) else '', ''))

        view = cv2.resize(shown, (VIEW_W, int(round(H * VIEW_W / W))))
        view = cv2.copyMakeBorder(view, 0, BAR_H, 0, 0, cv2.BORDER_CONSTANT, value=(32, 32, 32))
        draw_bar(view, t, dur, marks, merge_spans(reviewed))

        head = '%6.2fs / %.0fs   LEFT:%d  RIGHT:%d   seen %.0f%%   %s' % (
            t, dur,
            sum(1 for m in marks if mark_side(m) == 'L'),
            sum(1 for m in marks if mark_side(m) == 'R'),
            seen_pct(), 'PLAY' if playing else 'PAUSE')
        guide = '1 = LEFT player struck        2 = RIGHT player struck'
        cv2.putText(view, guide, (12, 52), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 0, 0), 4, cv2.LINE_AA)
        cv2.putText(view, guide, (12, 52), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 200, 255), 1, cv2.LINE_AA)
        cv2.putText(view, head, (12, 26), cv2.FONT_HERSHEY_SIMPLEX, 0.62, (0, 0, 0), 4, cv2.LINE_AA)
        cv2.putText(view, head, (12, 26), cv2.FONT_HERSHEY_SIMPLEX, 0.62, (255, 255, 255), 1, cv2.LINE_AA)
        for j, m in enumerate([m for m in marks if abs(m['t'] - t) < 0.35]):
            sd = mark_side(m)
            cv2.putText(view, 'MARK %s' % ('LEFT' if sd == 'L' else 'RIGHT'), (12, 82 + j * 26),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.7, SIDE_COLORS[sd], 2, cv2.LINE_AA)
        if msg:
            cv2.putText(view, msg, (12, view.shape[0] - BAR_H - 14),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 165, 255), 2, cv2.LINE_AA)

        cv2.imshow(win, view)
        key = cv2.waitKey(max(1, int(1000 / vfps)) if playing else 0) & 0xFF
        msg = ''

        if key in (ord('q'), 27):
            break
        elif key == ord(' '):
            playing = not playing
        elif key in (ord('1'), ord('2')):
            p = 0 if key == ord('1') else 1
            playing = False
            m = {'t': round(t, 3), 'frame': vf, 'side': 'L' if p == 0 else 'R'}
            marks.append(m)
            added.append(m)
            save_labels(data)
            msg = 'marked %s at %.2fs  (u=undo)' % ('LEFT' if p == 0 else 'RIGHT', t)
        elif key == ord('u'):
            # 「時刻順で最後」ではなく「付けた順で最後」を取り消す。
            # 前に戻って付け足すことがあるので、この2つは一致しない
            while added and not any(x is added[-1] for x in marks):
                added.pop()
            if added:
                m = added.pop()
                marks[:] = [x for x in marks if x is not m]
                save_labels(data)
                msg = 'undo %s %.2fs' % (mark_side(m), m['t'])
            else:
                msg = 'nothing to undo in this session'
        elif key == ord('x'):
            if marks:
                m = min(marks, key=lambda z: abs(z['t'] - t))
                if abs(m['t'] - t) < 1.0:
                    marks[:] = [x for x in marks if x is not m]
                    save_labels(data)
                    msg = 'deleted %s %.2fs' % (mark_side(m), m['t'])
                else:
                    msg = 'no mark near here'
        elif key == ord(','):
            # 1コマ戻る。すぐ隣なので「見た範囲」は切らない
            keep = last_t
            jump(vf - 1)
            last_t = keep
        elif key == ord('.'):
            playing = False
            if vf < last_vf:
                ok, im = cap.read()
                if ok:
                    img = im
                    vf += 1
                else:
                    pending_seek = True
        elif key == ord('j'):
            jump(vf - vfps)
        elif key == ord('l'):
            jump(vf + vfps)
        elif key == ord('J'):
            jump(vf - vfps * 5)
        elif key == ord('L'):
            jump(vf + vfps * 5)
        elif playing:
            if vf >= last_vf:
                playing = False
            else:
                ok, im = cap.read()
                if ok:
                    img = im
                    vf += 1
                else:
                    playing = False

    save_labels(data)
    cap.release()
    cv2.destroyAllWindows()
    print('保存しました:', labels_path(video))
    print('印 %d 件（左 %d / 右 %d）/ 見た範囲 %.1f秒 (%.0f%%)'
          % (len(marks), sum(1 for m in marks if mark_side(m) == 'L'),
             sum(1 for m in marks if mark_side(m) == 'R'),
             spans_total(data['reviewed']), seen_pct()))


if __name__ == '__main__':
    main()
