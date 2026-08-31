"""師範に、16項目の正解を押していただく道具。

動画を1回ご覧いただく間に、打突ごとに「誰が・どの好機で・どの技か」を押していただく。
好機5・技3の8項目はこれで埋まる。残る駆け引き4・力4の8項目は、最後にまとめて
○×を押していただく。

なぜ時刻まで押していただくのか:
    動画1本につき○×だけだと 16項目×2選手＝32点しか集まらない。6本でも192点で、
    しきい値を調整するにも足りない。打突ごとに押していただくと、動画1本で
    数十件になる。しかも好機5・技3はもともと打突の上に乗っているので、
    打突に印を付けることが、そのまま8項目の正解になる。

使い方:
    py -3 label_teacher.py [動画] [骨格json]      （師範の印付け.bat からも起動できる）

操作:
    space   再生 / 一時停止
    1 / 2   選手①／② が打突した
            （自動で止まり、続けて 好機 → 技 を聞きます。
              好機で 6「その他」を選ぶと、打った部位も聞きます）
    その他  どのキーでも打突として受け取る
            （好機 → 技 → どちらの選手か、の順に聞きます）
    k       打突は無かったが「打つチャンス」があった（好機だけを記録する）
            例: 相手が居付いたのに打たなかった場面。指導ではここがいちばん大事で、
                AIも「逃した好機」を数えられるようになる
    , / .   1コマ戻る / 進む
    j / l   1秒 戻る / 進む（J / L で5秒）
    u       直前の打突を取り消す
    e       駆け引き4・力4 の採点に進む（動画の最後でなくても可）
    q       保存して終了（次回は続きから）

出力: <KENDO_WORK>/teacher_labels/<動画名>.json
"""
import json
import os
import sys

import cv2

sys.stdout.reconfigure(encoding='utf-8')

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import jptext                   # 画面に日本語を描く
import label_strikes as LS      # 再生・骨格描画・見た範囲の記録を共有する
import paths

POSE_FPS = LS.POSE_FPS
CONTROL_KEYS = {ord(' '), ord(','), ord('.'), ord('j'), ord('l'), ord('J'), ord('L'),
                ord('u'), ord('e'), ord('q'), ord('k'), 27, 255, 0}
VIEW_W = LS.VIEW_W
BAR_H = LS.BAR_H
COLORS = LS.COLORS

# 打突の好機5つ。matchAnalysis.ts の chance と同じ言葉にそろえる
CHANCES = [
    ('debana', '出頭（相手の打ち始め）'),
    ('itsuki', '居付いたところ（相手が止まった）'),
    ('uke', '受けたところ'),
    ('ato', '打った後'),
    ('sagari', '下がったところ'),
    # 5つのどれにも当てはまらない好機。師範の判断で使っていただく。
    # AI側にはこの分類が無いので、突き合わせでは「一致しない」として数える。
    ('other', 'その他'),
    # 鍔迫り合いから。引き技の出どころなので、分けて数えられると
    # 「引き技」の判定が当たっているかを確かめられる。
    ('tsuba', '鍔迫り合い'),
]
# 打突の部位。AIは当たったかどうかを判定できない（カメラ1台では奥行きが
# 分からず、竹刀が当たったのか手前を通ったのか区別できない）。
# ここは人の入力だけが正解になる。
TARGETS = [
    ('men', '面'),
    ('kote', '小手'),
    ('do', '胴'),
    ('tsuki', '突き'),
    ('miss', '当たらなかった（空振り・外れ）'),
]
# 技3種。matchAnalysis.ts の cat と同じ
TECHS = [
    ('shikake', '仕掛け技（自分から）'),
    ('oji', '応じ技（相手の打ちに応じて）'),
    ('hiki', '引き技（下がりながら）'),
]
# 動画全体で見ていただく8項目（駆け引き4／剣道の力4）
OVERALL = [
    ('center', '中心'),
    ('maai', '間合'),
    ('timing', '時間（タイミング）'),
    ('mental', '心・戦略'),
    ('miru', '観る力（観察・洞察）'),
    ('semeru', '動かす力（攻め）'),
    ('utsu', '打つ力（打突）'),
    ('kimeru', '決める力（残心）'),
]

# 画面に出す文字。jptext が日本語を描く（Pillow が無ければ英語に落ちる）
TARGET_TEXT = ['1  面', '2  小手', '3  胴', '4  突き',
               '5  当たらなかった（空振り・外れ）']
CHANCE_TEXT = ['1  出頭（相手の打ち始め）', '2  居付いたところ（相手が止まった）',
               '3  受けたところ', '4  打った後', '5  下がったところ',
               '6  その他', '7  鍔迫り合い']
TECH_TEXT = ['1  仕掛け技（自分から）', '2  応じ技（相手の打ちに応じて）',
             '3  引き技（下がりながら）']
OVERALL_TEXT = ['中心', '間合', '時間（タイミング）', '心・メンタル・戦略',
                '観る力（観察・洞察）', '動かす力（攻め）', '打つ力（打突）',
                '決める力（残心）']
PLAYER_TEXT = ['1  選手①（緑）', '2  選手②（シアン）']


def last_seen_map(frames):
    """各コマについて、選手ごとに「最後に骨格が取れたコマと位置」を返す。

    骨格が出ていないコマでも、どちらが選手①かを人が見分けられるようにするため。
    骨格そのものは描かない（止まった骨格を見せるのは嘘になる）。
    最後に見えた場所に小さな印と、何秒前かを出すだけにする。
    """
    out = []
    last = [None, None]
    for i, fr in enumerate(frames):
        ps = fr.get('poses') or [None, None]
        for k in range(2):
            p = ps[k] if k < len(ps) else None
            if p:
                lh, rh = p.get('left_hip'), p.get('right_hip')
                ls, rs = p.get('left_shoulder'), p.get('right_shoulder')
                pt = None
                if lh and rh:
                    pt = ((lh['x'] + rh['x']) / 2, (lh['y'] + rh['y']) / 2)
                elif ls and rs:
                    pt = ((ls['x'] + rs['x']) / 2, (ls['y'] + rs['y']) / 2)
                if pt:
                    last[k] = (i, pt)
        out.append(tuple(last))
    return out


def draw_last_seen(img, W, H, last, k, now_i):
    """最後に見えた位置に、薄い印と経過時間を出す。"""
    if not last:
        return
    i, (x, y) = last
    ago = (now_i - i) / POSE_FPS
    if ago > 8.0:                     # 古すぎる位置は、もう手掛かりにならない
        return
    px, py = int(x * W), int(y * H)
    c = COLORS[k]
    dim = tuple(int(v * 0.55) for v in c)
    cv2.circle(img, (px, py), 22, dim, 2, cv2.LINE_AA)
    cv2.drawMarker(img, (px, py), dim, cv2.MARKER_CROSS, 16, 2)
    jptext.put(img, '選手%s %.1f秒前' % ('①' if k == 0 else '②', ago),
               (px + 26, py + 8), 20, dim)


def draw_chance_marks(img, dur, chances):
    """打突の無かった好機を、時間の帯に別の高さで描く（打突の印と見分けるため）。"""
    h, w = img.shape[:2]
    y0 = h - BAR_H
    for m in chances:
        x = int(round(max(0.0, min(1.0, m['t'] / max(dur, 1e-6))) * (w - 1)))
        cv2.line(img, (x, y0 + 22), (x, y0 + 34), (0, 165, 255), 2)


def labels_path(video):
    stem = os.path.splitext(os.path.basename(video))[0]
    return os.path.join(paths.WORK, 'teacher_labels', stem + '.json')


def load(video, frames_file, vfps):
    p = labels_path(video)
    if os.path.exists(p):
        with open(p, encoding='utf-8') as fh:
            d = json.load(fh)
        if os.path.basename(d.get('video', '')) != os.path.basename(video):
            print('！ この印は別の動画のものです:', d.get('video'))
            sys.exit(1)
        d.setdefault('strikes', [])
        d.setdefault('chances', [])
        d.setdefault('reviewed', [])
        d.setdefault('overall', [{}, {}])
        d.setdefault('frames_path', os.path.abspath(frames_file))
        return d
    return {'version': 1, 'video': os.path.abspath(video),
            'video_name': os.path.basename(video), 'video_fps': vfps,
            'frames_file': os.path.basename(frames_file),
            'frames_path': os.path.abspath(frames_file), 'pose_fps': POSE_FPS,
            'strikes': [], 'chances': [], 'reviewed': [], 'overall': [{}, {}]}


def save(data):
    p = labels_path(data['video'])
    os.makedirs(os.path.dirname(p), exist_ok=True)
    data['strikes'].sort(key=lambda m: m['t'])
    data['chances'].sort(key=lambda m: m['t'])
    data['reviewed'][:] = LS.merge_spans(data['reviewed'])
    with open(p, 'w', encoding='utf-8') as fh:
        json.dump(data, fh, ensure_ascii=False, indent=1)


def ask_menu(win, view, title, options, allow_zero=True, zero_text='0  分からない'):
    """画面に選択肢を出して、番号を1つ押していただく。0 は「分からない」。"""
    h, w = view.shape[:2]
    panel = view.copy()
    cv2.rectangle(panel, (0, 0), (w, h), (0, 0, 0), -1)
    view = cv2.addWeighted(panel, 0.55, view, 0.45, 0)
    jptext.put(view, title, (40, 120), 30, (0, 200, 255))
    for i, text in enumerate(options):
        jptext.put(view, text, (60, 195 + i * 54), 28, (255, 255, 255))
    if allow_zero:
        jptext.put(view, zero_text, (60, 195 + len(options) * 54), 28, (150, 150, 150))
    jptext.put(view, 'u  この打突を取り消す', (60, 240 + (len(options) + 1) * 54),
               24, (150, 150, 150))
    cv2.imshow(win, view)
    while True:
        k = cv2.waitKey(0) & 0xFF
        if k == ord('u'):
            return 'undo'
        if allow_zero and k == ord('0'):
            return None
        if ord('1') <= k <= ord('0') + len(options):
            return k - ord('1')


def ask_overall(win, base_view, data):
    """駆け引き4・力4 の8項目を、選手ごとに○×で押していただく。"""
    for pi in range(2):
        for key, _label in OVERALL:
            i = [k for k, _ in OVERALL].index(key)
            h, w = base_view.shape[:2]
            view = base_view.copy()
            panel = view.copy()
            cv2.rectangle(panel, (0, 0), (w, h), (0, 0, 0), -1)
            view = cv2.addWeighted(panel, 0.65, view, 0.35, 0)
            jptext.put(view, '選手%s' % ('①' if pi == 0 else '②'), (40, 124), 34, COLORS[pi])
            jptext.put(view, OVERALL_TEXT[i], (40, 204), 40, (255, 255, 255))
            jptext.put(view, '1 = できていた    2 = できていなかった    0 = 飛ばす',
                       (40, 284), 28, (0, 200, 255))
            done = sum(1 for p in data['overall'] for _ in p)
            jptext.put(view, '%d / 16' % done, (40, 344), 24, (150, 150, 150))
            cv2.imshow(win, view)
            while True:
                k = cv2.waitKey(0) & 0xFF
                if k == ord('1'):
                    data['overall'][pi][key] = True
                    break
                if k == ord('2'):
                    data['overall'][pi][key] = False
                    break
                if k == ord('0'):
                    data['overall'][pi].pop(key, None)
                    break
                if k in (ord('q'), 27):
                    save(data)
                    return
            save(data)


def main():
    if len(sys.argv) > 1 and sys.argv[1] in ('-h', '--help'):
        print(__doc__)
        return
    video = sys.argv[1] if len(sys.argv) > 1 else LS.choose_video()
    if not video:
        return
    frames_file = sys.argv[2] if len(sys.argv) > 2 else LS.default_frames(video)
    if not os.path.exists(video) or not os.path.exists(frames_file):
        print('動画または骨格がありません:', video, frames_file)
        return

    frames = json.load(open(frames_file, encoding='utf-8'))['frames']
    cap = cv2.VideoCapture(video)
    vfps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    W = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    H = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    nvf = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    dur = min(nvf / vfps if nvf else 1e9, len(frames) / POSE_FPS)
    last_vf = max(0, int(dur * vfps) - 1)

    data = load(video, frames_file, vfps)
    strikes = data['strikes']
    chances = data['chances']       # 打突は無かったが好機はあった場面
    reviewed = data['reviewed']
    added = []                      # 押した順（u で取り消す用）

    print('動画: %s  (%.1f秒)' % (os.path.basename(video), dur))
    print('骨格: %s  (%d コマ)' % (os.path.basename(frames_file), len(frames)))
    print('すでに押していただいた打突 %d 本 / 見た範囲 %.1f秒'
          % (len(strikes), LS.spans_total(reviewed)))
    print('space=再生/停止  1 2=選手①②の打突  k=打たなかった好機  , .=1コマ  j l=1秒  u=取消  e=8項目の採点  q=保存して終了')
    print('打突を押すと自動で止まり、好機（1〜5／6 その他／7 鍔迫り合い）→ 技（1〜3）を聞きます。')
    print('好機で 6「その他」を選ぶと、打った部位（面・小手・胴・突き・当たらなかった）も聞きます。')
    print('分からなければ 0。どのキーを押しても打突として受け取ります（選手は後で選べます）。')

    win = ('kendo teacher   [space]再生  [1][2]打突  [k]打たなかった好機  '
           '[e]8項目  [q]保存して終了')
    cv2.namedWindow(win, cv2.WINDOW_AUTOSIZE)

    lastmap = last_seen_map(frames)
    vf, pending_seek, playing, last_t, msg, img = 0, True, False, None, '', None

    def jump(n):
        nonlocal vf, pending_seek, playing, last_t
        vf = max(0, min(int(n), last_vf))
        pending_seek, playing, last_t = True, False, None

    while True:
        if pending_seek:
            cap.set(cv2.CAP_PROP_POS_FRAMES, vf)
            ok, im = cap.read()
            pending_seek = False
            if not ok:
                break
            img = im
        t = vf / vfps
        if last_t is not None and 0 <= t - last_t <= LS.REVIEW_GAP:
            reviewed.append([last_t, t])
            if len(reviewed) > 400:
                reviewed[:] = LS.merge_spans(reviewed)
        last_t = t

        shown = img.copy()
        pi_frame = min(len(frames) - 1, int(round(t * POSE_FPS)))
        poses = frames[pi_frame].get('poses') or [None, None]
        status = frames[pi_frame].get('status') or []
        for k in range(2):
            p = poses[k] if k < len(poses) else None
            if p:
                LS.draw_pose(shown, p, COLORS[k], W, H, '選手%s' % ('①' if k == 0 else '②'),
                             LS.STATUS_TEXT.get(status[k] if k < len(status) else '', ''))
            else:
                # 骨格は出さない。最後に見えた位置だけ薄く示して、
                # どちらが選手①かを見分けられるようにする
                draw_last_seen(shown, W, H, lastmap[pi_frame][k], k, pi_frame)

        view = cv2.resize(shown, (VIEW_W, int(round(H * VIEW_W / W))))
        view = cv2.copyMakeBorder(view, 0, BAR_H, 0, 0, cv2.BORDER_CONSTANT, value=(32, 32, 32))
        LS.draw_bar(view, t, dur, strikes, LS.merge_spans(reviewed))
        draw_chance_marks(view, dur, chances)
        seen = LS.spans_total(LS.merge_spans(reviewed)) / max(dur, 1e-6) * 100
        head = '%.1f秒 / %.0f秒   打突 ①%d ②%d   打たなかった好機 %d   見た範囲 %.0f%%   %s' % (
            t, dur, sum(1 for m in strikes if m['player'] == 0),
            sum(1 for m in strikes if m['player'] == 1), len(chances), seen,
            '再生中' if playing else '一時停止')
        jptext.put(view, head, (12, 30), 24, (255, 255, 255))
        guide = ('1 = 選手①の打突    2 = 選手②の打突    その他のキー = 打突（後で選手を選ぶ）'
                 '    k = 打たなかった好機    e = 8項目の採点')
        jptext.put(view, guide, (12, 60), 22, (0, 200, 255))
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
        elif key in (ord('1'), ord('2')) or key not in CONTROL_KEYS:
            # 1 / 2 を押したときは選手が決まっている。
            # それ以外のキーは「打突があった」とだけ受け取り、選手は最後に聞く。
            # どのキーでも記録を始められる方が、押し間違いで取りこぼさない。
            p = 0 if key == ord('1') else (1 if key == ord('2') else None)
            playing = False
            who = '選手%s の打突' % ('①' if p == 0 else '②') if p is not None else '打突'
            # 聞く順番は 好機 → 技 → 部位。部位は当たった後でないと分からない
            # ことがあるので最後にする。
            ci = ask_menu(win, view, '%s — どの好機でしたか？' % who, CHANCE_TEXT,
                          zero_text='0  分からない')
            if ci == 'undo':
                msg = '取り消しました'
                continue
            # 好機で「その他」を選んだときだけ、打った部位を聞く
            gi = None
            if ci is not None and CHANCES[ci][0] == 'other':
                gi = ask_menu(win, view, '%s — どこを打ちましたか？' % who, TARGET_TEXT)
                if gi == 'undo':
                    msg = '取り消しました'
                    continue
            ti = ask_menu(win, view, '%s — どの技でしたか？' % who, TECH_TEXT)
            if ti == 'undo':
                msg = '取り消しました'
                continue
            if p is None:
                pi2 = ask_menu(win, view, 'どちらの選手が打ちましたか？',
                               PLAYER_TEXT, allow_zero=False)
                if pi2 == 'undo':
                    msg = '取り消しました'
                    continue
                p = pi2
            strikes.append({'t': round(t, 3), 'frame': vf, 'player': p,
                            'target': TARGETS[gi][0] if gi is not None else None,
                            'chance': CHANCES[ci][0] if ci is not None else None,
                            'cat': TECHS[ti][0] if ti is not None else None,
                            'struck': True})
            added.append(('strike', strikes[-1]))
            save(data)
            msg = '選手%s  %s / %s / %s' % (
                '①' if p == 0 else '②',
                TARGETS[gi][1] if gi is not None else '部位不明',
                CHANCES[ci][1] if ci is not None else '好機不明',
                TECHS[ti][1] if ti is not None else '技不明')
        elif key == ord('k'):
            # 打突は無かったが好機はあった場面。「打てたはずなのに打たなかった」を残す
            playing = False
            ci = ask_menu(win, view, '打たなかった好機 — どの好機でしたか？',
                          CHANCE_TEXT, allow_zero=False)
            if ci == 'undo':
                msg = 'cancelled'
                continue
            pl = ask_menu(win, view, 'どちらの選手の好機でしたか？',
                          PLAYER_TEXT, allow_zero=False)
            if pl == 'undo':
                msg = 'cancelled'
                continue
            chances.append({'t': round(t, 3), 'frame': vf, 'player': pl,
                            'chance': CHANCES[ci][0], 'struck': False})
            added.append(('chance', chances[-1]))
            save(data)
            msg = 'chance (no strike): P%d %s' % (pl + 1, CHANCES[ci][0])
        elif key == ord('u'):
            # 打突と好機のうち、いちばん最後に押したものを取り消す
            while added and not any(x is added[-1][1]
                                    for x in (strikes if added[-1][0] == 'strike' else chances)):
                added.pop()
            if added:
                kind, m = added.pop()
                lst = strikes if kind == 'strike' else chances
                lst[:] = [x for x in lst if x is not m]
                save(data)
                msg = 'undo %s P%d %.2fs' % (kind, m['player'] + 1, m['t'])
        elif key == ord('e'):
            ask_overall(win, view, data)
            msg = 'scored 8 items x 2 players'
        elif key == ord(','):
            keep = last_t
            jump(vf - 1)
            last_t = keep
        elif key == ord('.'):
            playing = False
            if vf < last_vf:
                ok, im = cap.read()
                if ok:
                    img, vf = im, vf + 1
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
                    img, vf = im, vf + 1
                else:
                    playing = False

    save(data)
    cap.release()
    cv2.destroyAllWindows()
    n1 = sum(1 for m in strikes if m['player'] == 0)
    print('保存しました:', labels_path(video))
    print('打突 %d 本（選手① %d / 選手② %d）/ 見た範囲 %.1f秒'
          % (len(strikes), n1, len(strikes) - n1, LS.spans_total(data['reviewed'])))
    print('打たなかった好機 %d 件' % len(chances))
    cnt = {}
    for m in strikes:
        k = m.get('target') or 'unknown'
        cnt[k] = cnt.get(k, 0) + 1
    if cnt:
        names = dict(TARGETS)
        names['unknown'] = '部位不明'
        print('  部位の内訳: ' + ' / '.join('%s %d' % (names.get(k, k), v)
                                          for k, v in sorted(cnt.items(), key=lambda kv: -kv[1])))
    for pi in range(2):
        done = len(data['overall'][pi])
        print('  選手%d の8項目: %d / 8 %s' % (pi + 1, done, '' if done == 8 else '（未入力あり）'))


if __name__ == '__main__':
    main()
