"""試合場（コート）の四隅を、人がクリックして決める道具。

人が80コマを判定した結果、骨格が正しい人物に乗っているのは 53/108（49%）で、
間違いの内訳は 観客・関係者 54% / 審判 30% だった。

観客は試合場の外に座っている。だから四隅さえ分かれば、誤りの半分以上が
原理的に消える。推測ではなく、実際に測った内訳から言えること。

使い方:
    py -3 pick_court.py [動画]        （試合場を決める.bat からも起動できる）

操作:
    左クリック  試合場の四隅を4回。順番はどちら回りでもよいが、
                隣どうしを続けてクリックすること（対角に飛ばない）
    space       再生 / 一時停止      , . j l  コマ送り・秒送り
    u           クリックをやり直す
    Enter       決定して保存
    q           保存せずに終了

床に引かれた線（試合場の境界）の角を4か所クリックしてください。
線が見えない場合は、選手が動く範囲より少し外側で構いません。
少しはみ出す人を除きすぎないよう、内部で 10% 外側に広げて判定します。

出力: <KENDO_WORK>/court/<動画名>.json
"""
import json
import os
import sys

import cv2

sys.stdout.reconfigure(encoding='utf-8')

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'shinai'))
import label_strikes as LS
import paths

VIEW_W = 1280
MARGIN = 0.10            # 判定に使うとき、四角形をどれだけ外側へ広げるか


def court_path(video):
    stem = os.path.splitext(os.path.basename(video))[0]
    return os.path.join(paths.WORK, 'court', stem + '.json')


def main():
    if len(sys.argv) > 1 and sys.argv[1] in ('-h', '--help'):
        print(__doc__)
        return
    video = sys.argv[1] if len(sys.argv) > 1 else LS.choose_video()
    if not video or not os.path.exists(video):
        print('動画が見つかりません:', video)
        return

    cap = cv2.VideoCapture(video)
    vfps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    W = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    H = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    last_vf = max(0, int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 1) - 1)
    scale = VIEW_W / W
    view_h = int(round(H * scale))

    print('動画: %s' % os.path.basename(video))
    print('試合場の四隅を4回クリックしてください（隣どうしを続けて）。')
    print('space=再生/停止  , . j l=コマ送り  u=やり直す  Enter=決定  q=保存せず終了')

    win = 'pick court   click 4 corners   [u]redo  [Enter]save  [q]quit'
    cv2.namedWindow(win, cv2.WINDOW_AUTOSIZE)
    clicks = []

    def on_mouse(ev, x, y, flags, param):
        if ev == cv2.EVENT_LBUTTONDOWN and len(clicks) < 4:
            clicks.append((x / scale / W, y / scale / H))

    cv2.setMouseCallback(win, on_mouse)

    vf, pending_seek, playing, img = 0, True, False, None
    while True:
        if pending_seek:
            cap.set(cv2.CAP_PROP_POS_FRAMES, vf)
            ok, im = cap.read()
            pending_seek = False
            if not ok:
                break
            img = im
        view = cv2.resize(img, (VIEW_W, view_h))

        pts = [(int(x * VIEW_W), int(y * view_h)) for x, y in clicks]
        for i, q in enumerate(pts):
            cv2.circle(view, q, 12, (0, 220, 255), 2, cv2.LINE_AA)
            cv2.putText(view, str(i + 1), (q[0] + 14, q[1] - 8),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 220, 255), 2, cv2.LINE_AA)
        for i in range(len(pts) - 1):
            cv2.line(view, pts[i], pts[i + 1], (0, 220, 255), 2, cv2.LINE_AA)
        if len(pts) == 4:
            cv2.line(view, pts[3], pts[0], (0, 220, 255), 2, cv2.LINE_AA)

        head = '%6.2fs   corner %d / 4   %s' % (
            vf / vfps, len(clicks), 'press Enter to save' if len(clicks) == 4 else '')
        cv2.putText(view, head, (14, 32), cv2.FONT_HERSHEY_SIMPLEX, 0.75, (0, 0, 0), 5, cv2.LINE_AA)
        cv2.putText(view, head, (14, 32), cv2.FONT_HERSHEY_SIMPLEX, 0.75, (0, 220, 255), 2, cv2.LINE_AA)

        cv2.imshow(win, view)
        key = cv2.waitKey(max(1, int(1000 / vfps)) if playing else 30) & 0xFF

        if key in (ord('q'), 27):
            print('保存せずに終了しました')
            cap.release(); cv2.destroyAllWindows()
            return
        elif key in (13, 10):
            if len(clicks) == 4:
                break
            print('四隅を4回クリックしてから Enter を押してください')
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

    p = court_path(video)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, 'w', encoding='utf-8') as fh:
        json.dump({'version': 1, 'video': os.path.abspath(video),
                   'video_name': os.path.basename(video), 'margin': MARGIN,
                   'corners': [{'x': round(x, 4), 'y': round(y, 4)} for x, y in clicks]},
                  fh, ensure_ascii=False, indent=1)
    cap.release()
    cv2.destroyAllWindows()
    print('保存しました:', p)
    print('\n次はこれで骨格を作り直します:')
    print('  py -3 analyze_videos.py --court "%s"' % video)


if __name__ == '__main__':
    main()
