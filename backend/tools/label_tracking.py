"""骨格が「正しい人物」に乗っているかに、人が印を付ける道具。

いま出している取得率（平均94.9%）は「骨格を出せたか」であって「正しい人物か」
ではない。追跡が観客や審判、隣の試合の選手に乗ったコマも成功と数えている。
実測で、腰が人体にあり得ない速さ（胴体長の1.5倍/0.1秒＝秒速8m）で飛ぶコマが
12〜25%あり、目視でも観客に乗った例を確認している。

正しい人物に乗っている割合が分からないと、打突・竹刀・16項目のどれについても
「これ以上は上がらない」という上限が分からない。

やり方: 動画から少数のコマを抜き出して1つずつ見ていただき、
        キーを1回押すだけで判定する。80コマで5分ほど。

    py -3 label_tracking.py [動画] [骨格json] [--n 80]

操作:
    1   両方とも正しい（P1もP2も、手前の試合の選手に乗っている）
    2   P1（緑）だけ違う
    3   P2（シアン）だけ違う
    4   両方とも違う
    5   P1とP2が入れ替わっている（2人とも試合の選手に乗っているが、前のコマと逆の人）
    0   分からない・判断できない（飛ばす。迷ったらこれ）
    b   1つ前のコマに戻ってやり直す（「何に乗っているか」の画面では、
        押し間違いを取り消してこのコマを押し直す）
    q   保存して終了（次回は続きから）

2・3・4 を押すと、続けて「何に乗っているか」を聞きます。

    1 審判      2 奥の試合の選手      3 観客・関係者      4 床・背景・物
    5 骨格が出ていない      6 その選手が画面に写っていない（採点から外す）

**手前の試合だけが対象です。** 奥でやっている別の試合の選手に乗っていたら
「違う（2 奥の試合の選手）」としてください。正しいのは、手前で向かい合って
打ち合っている2人の体に線が沿っていることです。

抜き出すコマは2種類:
    ふつうのコマ  … 動画全体から等間隔。ここから「正しい人物に乗っている割合」を出す
    飛んだコマ    … 自動判定が「乗り換えた」と見なしたコマ。その判定が
                     当たっているかを確かめる（当たっていれば人手が要らなくなる）

出力: <KENDO_WORK>/tracking_labels/<動画名>.json
"""
import json
import os
import sys

import cv2

sys.stdout.reconfigure(encoding='utf-8')

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import jptext
import label_strikes as LS
import paths

POSE_FPS = LS.POSE_FPS
VIEW = 940                    # 表示の大きさ（正方形）
MARGIN_BODY = 2.5             # 骨格の外側にどれだけ余白を取るか（胴体長の何倍）
MAX_HIP_MOVE_BODY = 1.5       # matchAnalysis.ts の MAX_HIP_MOVE_BODY と同じ値
N_DEFAULT = 80                # 見ていただくコマ数
FLAGGED_RATIO = 0.25          # そのうち「飛んだコマ」に充てる割合

VERDICTS = {ord('1'): 'both_ok', ord('2'): 'p1_ng', ord('3'): 'p2_ng',
            ord('4'): 'both_ng', ord('5'): 'swapped', ord('0'): 'unsure'}

# 「違う」ときに、何に乗っていたか。原因が分かれば直し方が決まる。
#   審判        … 面をつけていない人を除く仕組みで減らせる
#   奥の試合    … 手前の試合だけに絞る仕組みで減らせる（写る大きさで見分けられる）
#   観客・関係者… 同上
#   背景・床    … 検出そのものの誤り
#   骨格が出ていない … 別人に乗っているのではなく、そもそも線が出ていない。
#     これは「間違い」ではなく「取りこぼし」なので、分けて数える。
#     持ち越しをやめた分ここが増えるが、嘘の骨格を出すよりはよい。
CAUSES = [('referee', '審判'), ('far_match', '奥の試合の選手'),
          ('spectator', '観客・関係者'), ('background', '床・背景・物'),
          ('not_shown', '骨格が出ていない'),
          ('offscreen', 'その選手が画面に写っていない')]
CAUSE_TEXT = ['1  審判', '2  奥の試合の選手', '3  観客・関係者',
              '4  床・背景・物', '5  骨格が出ていない（線が無い）',
              '6  その選手が画面に写っていない']


def labels_path(video):
    stem = os.path.splitext(os.path.basename(video))[0]
    return os.path.join(paths.WORK, 'tracking_labels', stem + '.json')


def hip_and_scale(pose):
    """腰の位置と胴体の長さ。取れていなければ (None, None)。"""
    if not pose:
        return None, None
    lh, rh = pose.get('left_hip'), pose.get('right_hip')
    ls, rs = pose.get('left_shoulder'), pose.get('right_shoulder')
    if not (lh and rh and ls and rs):
        return None, None
    hip = ((lh['x'] + rh['x']) / 2, (lh['y'] + rh['y']) / 2)
    sh_y = (ls['y'] + rs['y']) / 2
    torso = abs(hip[1] - sh_y)
    return hip, (torso if torso > 0.01 else None)


def find_jumps(frames):
    """追跡が乗り換えたと自動判定されるコマ（matchAnalysis.ts と同じ考え方）。"""
    out = set()
    for k in range(2):
        prev, prev_i, sc = None, -2, 0.15
        for i, fr in enumerate(frames):
            p = (fr.get('poses') or [None, None])
            pose = p[k] if k < len(p) else None
            hip, torso = hip_and_scale(pose)
            if hip is None:
                continue
            if torso:
                sc = torso
            if prev is not None and prev_i == i - 1:
                moved = ((hip[0] - prev[0]) ** 2 + (hip[1] - prev[1]) ** 2) ** 0.5
                if moved / sc > MAX_HIP_MOVE_BODY:
                    out.add(i)
            prev, prev_i = hip, i
    return out


def build_worklist(frames, n):
    """見ていただくコマを選ぶ。ふつうのコマと「飛んだコマ」を混ぜる。"""
    # 骨格が1つも出ていないコマも含める。取りこぼしを数えるには、
    # 「出ていないコマに選手が写っていたか」を見ていただく必要がある。
    usable = list(range(len(frames)))
    if not usable:
        return []
    jumps = sorted(find_jumps(frames) & set(usable))

    n_flag = min(len(jumps), int(n * FLAGGED_RATIO))
    n_uni = n - n_flag

    def spread(lst, k):
        if not lst or k <= 0:
            return []
        step = max(1, len(lst) // k)
        return lst[::step][:k]

    picked = [(i, 'uniform') for i in spread(usable, n_uni)]
    picked += [(i, 'flagged') for i in spread(jumps, n_flag) if i not in dict(picked)]
    picked.sort()
    return picked


def crop_box(poses, W, H):
    """写っている骨格が収まる正方形の切り出し範囲。小さく写る選手を見やすくする。"""
    xs, ys, scales = [], [], []
    for p in poses:
        if not p:
            continue
        for name in ('nose', 'left_shoulder', 'right_shoulder', 'left_hip', 'right_hip',
                     'left_ankle', 'right_ankle', 'left_wrist', 'right_wrist'):
            q = p.get(name)
            if q and (q.get('visibility') is None or q['visibility'] > 0.3):
                xs.append(q['x'] * W)
                ys.append(q['y'] * H)
        _hip, torso = hip_and_scale(p)
        if torso:
            scales.append(torso * H)
    if not xs:
        return 0, 0, min(W, H)
    m = (max(scales) if scales else H * 0.1) * MARGIN_BODY
    x0, x1 = min(xs) - m, max(xs) + m
    y0, y1 = min(ys) - m, max(ys) + m
    side = max(x1 - x0, y1 - y0, 80)
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    return int(round(cx - side / 2)), int(round(cy - side / 2)), int(round(side))


def ask_cause(win, view, who):  # noqa: D401
    """何に乗っていたかを1キーで聞く。原因別に数えられると直し方が決まる。"""
    h, w = view.shape[:2]
    panel = view.copy()
    cv2.rectangle(panel, (0, 0), (w, h), (0, 0, 0), -1)
    v = cv2.addWeighted(panel, 0.6, view, 0.4, 0)
    jptext.put(v, '%s は何に乗っていますか？' % who, (36, 76), 30, (0, 200, 255))
    for i, text in enumerate(CAUSE_TEXT):
        jptext.put(v, text, (56, 156 + i * 56), 28, (255, 255, 255))
    jptext.put(v, '0  分からない', (56, 156 + len(CAUSE_TEXT) * 56), 28, (150, 150, 150))
    jptext.put(v, 'b  このコマを押し直す', (56, 156 + (len(CAUSE_TEXT) + 1) * 56),
               24, (0, 165, 255))
    cv2.imshow(win, v)
    while True:
        k = cv2.waitKey(0) & 0xFF
        if k in (ord('b'), 27):
            return 'cancel'          # このコマの判定をやめて、押し直せるようにする
        if k == ord('0'):
            return None
        if ord('1') <= k <= ord('0') + len(CAUSES):
            return CAUSES[k - ord('1')][0]


def main():
    if len(sys.argv) > 1 and sys.argv[1] in ('-h', '--help'):
        print(__doc__)
        return
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    n = N_DEFAULT
    if '--n' in sys.argv:
        n = int(sys.argv[sys.argv.index('--n') + 1])

    video = args[0] if args else LS.choose_video()
    if not video:
        return
    frames_file = args[1] if len(args) > 1 else LS.default_frames(video)
    if not os.path.exists(video) or not os.path.exists(frames_file):
        print('動画または骨格がありません:', video, frames_file)
        return

    frames = json.load(open(frames_file, encoding='utf-8'))['frames']
    cap = cv2.VideoCapture(video)
    vfps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    W = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    H = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))

    p = labels_path(video)
    if os.path.exists(p):
        data = json.load(open(p, encoding='utf-8'))
        if os.path.basename(data.get('video', '')) != os.path.basename(video):
            print('！ この印は別の動画のものです:', data.get('video'))
            return
    else:
        data = {'version': 1, 'video': os.path.abspath(video),
                'video_name': os.path.basename(video),
                'frames_file': os.path.basename(frames_file),
                'frames_path': os.path.abspath(frames_file),
                'pose_fps': POSE_FPS, 'items': {}}
    items = data['items']

    work = build_worklist(frames, n)
    if not work:
        print('骨格が入っているコマがありません')
        return
    n_flag = sum(1 for _, g in work if g == 'flagged')
    print('動画: %s' % os.path.basename(video))
    print('見ていただくコマ %d 個（ふつう %d / 自動判定が「飛んだ」と見たコマ %d）'
          % (len(work), len(work) - n_flag, n_flag))
    print('済 %d 個' % len(items))
    print('1=両方正しい  2=P1だけ違う  3=P2だけ違う  4=両方違う  0=分からない  b=1つ前に戻る  q=保存して終了')
    print('違うときは続けて 1=審判 2=奥の試合 3=観客 4=床背景 5=骨格が出ていない を押してください。')
    print('★ 手前の試合だけが対象です。奥の試合の選手に乗っていたら「違う」です。')
    print('迷ったら 0 を押してください。間違った印は、印が無いことより害になります。')

    win = 'kendo tracking check   [1]both ok [2]P1 wrong [3]P2 wrong [4]both wrong [0]unsure [b]back [q]quit'
    cv2.namedWindow(win, cv2.WINDOW_AUTOSIZE)

    def save():
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, 'w', encoding='utf-8') as fh:
            json.dump(data, fh, ensure_ascii=False, indent=1)

    i = 0
    while i < len(work):
        fi, group = work[i]
        key_name = str(fi)
        if key_name in items:
            i += 1
            continue
        t = fi / POSE_FPS
        cap.set(cv2.CAP_PROP_POS_FRAMES, int(round(t * vfps)))
        ok, img = cap.read()
        if not ok:
            i += 1
            continue

        fr = frames[fi]
        poses = fr.get('poses') or [None, None]
        status = fr.get('status') or []
        for k in range(2):
            LS.draw_pose(img, poses[k] if k < len(poses) else None, LS.COLORS[k], W, H,
                         'P%d' % (k + 1),
                         LS.STATUS_TEXT.get(status[k] if k < len(status) else '', ''))

        if not any(poses[:2]):
            # 骨格が無いので切り出せない。画面全体を見ていただく
            bx, by, side = 0, 0, min(W, H)
            bx = (W - side) // 2
        else:
            bx, by, side = crop_box(poses[:2], W, H)
        pl, pt_, pr, pb = max(0, -bx), max(0, -by), max(0, bx + side - W), max(0, by + side - H)
        sub = img[max(0, by):min(H, by + side), max(0, bx):min(W, bx + side)]
        if sub.size == 0:
            i += 1
            continue
        if pl or pt_ or pr or pb:
            sub = cv2.copyMakeBorder(sub, pt_, pb, pl, pr, cv2.BORDER_REPLICATE)
        view = cv2.resize(sub, (VIEW, VIEW), interpolation=cv2.INTER_CUBIC)

        done = len(items)
        head = '%d / %d   %.1fs   %s' % (done + 1, len(work), t,
                                         'auto-flagged' if group == 'flagged' else '')
        cv2.putText(view, head, (14, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 0, 0), 4, cv2.LINE_AA)
        cv2.putText(view, head, (14, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 1, cv2.LINE_AA)
        guide = '1 両方正しい   2 P1が違う   3 P2が違う   4 両方違う   5 入れ替わり   0 分からない'
        jptext.put(view, guide, (14, VIEW - 16), 20, (0, 200, 255))

        cv2.imshow(win, view)
        k = cv2.waitKey(0) & 0xFF
        if k in (ord('q'), 27):
            break
        if k == ord('b'):
            j = i - 1
            while j >= 0 and str(work[j][0]) not in items:
                j -= 1
            if j >= 0:
                items.pop(str(work[j][0]), None)
                save()
                i = j
            continue
        if k in VERDICTS:
            verdict = VERDICTS[k]
            cause = {}
            cancelled = False
            if verdict in ('p1_ng', 'both_ng'):
                c = ask_cause(win, view, 'P1 (green)')
                cancelled = c == 'cancel'
                cause['p1'] = None if cancelled else c
            if not cancelled and verdict in ('p2_ng', 'both_ng'):
                c = ask_cause(win, view, 'P2 (cyan)')
                cancelled = c == 'cancel'
                cause['p2'] = None if cancelled else c
            if cancelled:
                continue          # このコマを押し直す（判定は保存しない）
            items[key_name] = {'t': round(t, 2), 'group': group, 'verdict': verdict,
                               'cause': cause,
                               'p1_present': bool(poses[0]),
                               'p2_present': bool(len(poses) > 1 and poses[1])}
            save()
            i += 1

    save()
    cap.release()
    cv2.destroyAllWindows()
    report(data)


def report(data):
    """判定の集計。ふつうのコマからは割合を、飛んだコマからは自動判定の当たりを出す。"""
    items = list(data['items'].values())
    if not items:
        print('まだ判定がありません')
        return
    print('\n保存しました:', labels_path(data['video']))

    def stat(group):
        g = [x for x in items if x['group'] == group and x['verdict'] != 'unsure']
        if not g:
            return None
        ok = sum(1 for x in g if x['verdict'] == 'both_ok')
        # 骨格1つずつで数える（片方だけ違う場合を正しく反映する）
        # 骨格1つずつで数える。「骨格が出ていない」と答えられたものは
        # 間違いではなく取りこぼしなので、この母数から外す。
        tot = wrong = miss = 0
        for x in g:
            for who, flag in (('p1', 'p1_ng'), ('p2', 'p2_ng')):
                bad = x['verdict'] in (flag, 'both_ng', 'swapped')
                if bad and (x.get('cause') or {}).get(who) == 'offscreen':
                    continue   # 選手が写っていないコマは採点から外す
                if bad and (x.get('cause') or {}).get(who) == 'not_shown':
                    miss += 1
                    continue
                if not x['%s_present' % who]:
                    continue
                tot += 1
                if bad:
                    wrong += 1
        return len(g), ok, tot, wrong, miss

    u = stat('uniform')
    if u:
        n, ok, tot, wrong, miss = u
        print('')
        print('=== 正しい人物に乗っている割合（ふつうのコマ %d 個）===' % n)
        print('  両方とも正しいコマ   %d / %d (%.0f%%)' % (ok, n, ok / n * 100))
        print('  骨格1つずつで見ると  正しい %d / %d (%.0f%%)'
              % (tot - wrong, tot, (tot - wrong) / max(1, tot) * 100))
        if miss:
            print('  取りこぼし（線が出ていない） %d 件' % miss)
            print('    ※間違いではない。持ち越しをやめた分ここが増える')
    f = stat('flagged')
    if f:
        n, ok, tot, wrong, miss = f
        print('\n=== 自動判定が「飛んだ」と見たコマ %d 個 ===' % n)
        print('  実際に間違っていた骨格 %d / %d (%.0f%%)'
              % (wrong, tot, wrong / max(1, tot) * 100))
        print('  ここが高いほど、自動判定が当たっている（人手で探す必要がない）')
    counts = {}
    for x in items:
        for c in (x.get('cause') or {}).values():
            counts[c or 'unknown'] = counts.get(c or 'unknown', 0) + 1
    if counts:
        names = dict(CAUSES)
        names['unknown'] = '分からない'
        total = sum(counts.values())
        print('')
        print('=== 何に乗っていたか（%d 件）===' % total)
        for k2, v2 in sorted(counts.items(), key=lambda kv: -kv[1]):
            print('  %-16s %3d 件 (%.0f%%)' % (names.get(k2, k2), v2, v2 / total * 100))

    uns = sum(1 for x in items if x['verdict'] == 'unsure')
    if uns:
        print('\n  分からないとして飛ばしたコマ %d 個' % uns)


if __name__ == '__main__':
    main()
