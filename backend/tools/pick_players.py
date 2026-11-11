"""動画を見て、選手①と選手②を人がクリックして決める道具。

自動で選手を選ぶと、審判・観客・奥の試合の選手に乗る。見分ける方法を5つ試して
全部だめだった（明るさ＝白シャツ前提で黒道着に効かない／竹刀の有無＝差6ポイント／
面の有無＝解析範囲が崩れる／動きの量＝差が出ない／赤白の旗＝差が出ない）。

人が見れば一目で分かるので、動画1本につき2回クリックしていただく。
その2人だけを追いかけて骨格を作り直す。

使い方:
    py -3 pick_players.py [動画]        （選手を決める.bat からも起動できる）

操作:
    左クリック  選手①→選手② の順に、体の中心あたりを1回ずつ
                （自分だけを追うときは、選手①だけクリックして Enter）
    space       再生 / 一時停止（二人が見やすいコマを探す）
    , / .       1コマ戻る / 進む      j / l  1秒 戻る / 進む（J / L で5秒）
    u           クリックをやり直す
    Enter       決定して保存
    q           保存せずに終了

拡大はしない。全体を見て、実際に打ち合っている二人を選んでいただくため。

出力: <KENDO_WORK>/targets/<動画名>.json
    ここに「どのコマで、どこをクリックしたか」を記録する。
    analyze_videos.py --targets が、これを使って骨格を作り直す。
"""
import json
import os
import sys

import cv2

sys.stdout.reconfigure(encoding='utf-8')

HERE = os.path.dirname(os.path.abspath(__file__))
BACKEND = os.path.dirname(HERE)
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(BACKEND, 'shinai'))
import label_strikes as LS
import paths

VIEW_W = 1280            # 表示の横幅（拡大も切り出しもしない）
POSE_FPS = 10.0


def targets_path(video):
    stem = os.path.splitext(os.path.basename(video))[0]
    return os.path.join(paths.WORK, 'targets', stem + '.json')


def main():
    if len(sys.argv) > 1 and sys.argv[1] in ('-h', '--help'):
        print(__doc__)
        return
    video = sys.argv[1] if len(sys.argv) > 1 else LS.choose_video()
    if not video:
        return
    if not os.path.exists(video):
        print('動画が見つかりません:', video)
        return

    cap = cv2.VideoCapture(video)
    vfps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    W = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    H = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    last_vf = max(0, int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 1) - 1)
    scale = VIEW_W / W
    view_h = int(round(H * scale))

    p = targets_path(video)
    prev = None
    if os.path.exists(p):
        prev = json.load(open(p, encoding='utf-8'))
        print('前回の指定があります: %.1f秒 のコマ' % prev.get('t', 0))

    print('動画: %s  (%.1f秒)' % (os.path.basename(video), last_vf / vfps))
    print('選手①→選手② の順に、体の中心あたりを1回ずつクリックしてください。')
    print('space=再生/停止  , .=1コマ  j l=1秒  u=やり直す  Enter=決定  q=保存せず終了')
    print('拡大はしません。実際に打ち合っている二人を選んでください（審判ではなく）。')

    win = 'pick players   click P1 then P2   [space]play [,][.]frame [u]redo [Enter]save [q]quit'
    cv2.namedWindow(win, cv2.WINDOW_AUTOSIZE)
    clicks = []

    def on_mouse(ev, x, y, flags, param):
        if ev == cv2.EVENT_LBUTTONDOWN and len(clicks) < 2:
            clicks.append((x / scale / W, y / scale / H))

    cv2.setMouseCallback(win, on_mouse)

    vf = int(round(prev['t'] * vfps)) if prev else 0
    pending_seek, playing, img = True, False, None

    while True:
        if pending_seek:
            cap.set(cv2.CAP_PROP_POS_FRAMES, vf)
            ok, im = cap.read()
            pending_seek = False
            if not ok:
                break
            img = im
        view = cv2.resize(img, (VIEW_W, view_h))

        for i, (nx, ny) in enumerate(clicks):
            x, y = int(nx * VIEW_W), int(ny * view_h)
            cv2.circle(view, (x, y), 26, LS.COLORS[i], 3, cv2.LINE_AA)
            cv2.putText(view, 'P%d' % (i + 1), (x + 30, y + 8),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.9, (0, 0, 0), 4, cv2.LINE_AA)
            cv2.putText(view, 'P%d' % (i + 1), (x + 30, y + 8),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.9, LS.COLORS[i], 2, cv2.LINE_AA)

        head = '%6.2fs   %s   %s' % (
            vf / vfps,
            'click PLAYER 1 (you)' if not clicks else ('click PLAYER 2, or Enter = only you' if len(clicks) == 1
                                                 else 'press Enter to save'),
            'PLAY' if playing else 'PAUSE')
        cv2.putText(view, head, (14, 32), cv2.FONT_HERSHEY_SIMPLEX, 0.75, (0, 0, 0), 5, cv2.LINE_AA)
        cv2.putText(view, head, (14, 32), cv2.FONT_HERSHEY_SIMPLEX, 0.75, (0, 220, 255), 2, cv2.LINE_AA)

        cv2.imshow(win, view)
        key = cv2.waitKey(max(1, int(1000 / vfps)) if playing else 30) & 0xFF

        if key in (ord('q'), 27):
            print('保存せずに終了しました')
            cap.release(); cv2.destroyAllWindows()
            return
        elif key in (13, 10):                       # Enter
            if len(clicks) in (1, 2):               # 1人だけ＝自分だけを追う（試し用）
                break
            print('選手を1人（自分だけ）か2人クリックしてから Enter を押してください')
        elif key == ord('u'):
            clicks.clear()
        elif key == ord(' '):
            playing = not playing
        elif key == ord(','):
            playing = False; vf = max(0, vf - 1); pending_seek = True
        elif key == ord('.'):
            playing = False; vf = min(last_vf, vf + 1); pending_seek = True
        elif key == ord('j'):
            playing = False; vf = max(0, vf - int(vfps)); pending_seek = True
        elif key == ord('l'):
            playing = False; vf = min(last_vf, vf + int(vfps)); pending_seek = True
        elif key == ord('J'):
            playing = False; vf = max(0, vf - int(vfps * 5)); pending_seek = True
        elif key == ord('L'):
            playing = False; vf = min(last_vf, vf + int(vfps * 5)); pending_seek = True
        elif playing:
            ok, im = cap.read()
            if ok:
                img, vf = im, vf + 1
            else:
                playing = False

    t = vf / vfps
    data = {'version': 1, 'video': os.path.abspath(video),
            'video_name': os.path.basename(video),
            't': round(t, 3), 'frame': vf,
            'pose_frame': int(round(t * POSE_FPS)),
            'targets': [{'x': round(x, 4), 'y': round(y, 4)} for x, y in clicks]}
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, 'w', encoding='utf-8') as fh:
        json.dump(data, fh, ensure_ascii=False, indent=1)
    cap.release()
    cv2.destroyAllWindows()
    print('保存しました:', p)
    print('  %.2f秒のコマで  選手① (%.3f, %.3f)  選手② (%.3f, %.3f)'
          % (t, clicks[0][0], clicks[0][1], clicks[1][0], clicks[1][1]))
    print('\n次はこれで骨格を作り直します:')
    print('  py -3 analyze_videos.py --targets "%s"' % video)


if __name__ == '__main__':
    main()
