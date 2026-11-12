"""本番と同じやり方で、選んだ選手の骨格を作る（試し用。PCで動かす）。

pick_players.py で選んだ選手（<KENDO_WORK>/targets/<動画名>.json）を使い、
本番のサーバーと同じ処理（main._process_video）で骨格を作る。
  - 1人だけ選んだ: 自分だけ。相手は間合いを測る腰の位置だけ
  - 2人選んだ: 二人とも（相手の同意があるとき）
まず自動の追跡で2人を出し、タップした場面で「どちらが自分か」を決める。
自動の2人にタップした人がいなければ、タップした場面から前後に追う。

出力: <KENDO_WORK>/frames/<動画名>_選択.json

使い方:
    py -3 pick_self_analyze.py <動画>
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
BACKEND = os.path.dirname(HERE)
sys.path.insert(0, HERE)
sys.path.insert(0, BACKEND)
sys.path.insert(0, os.path.join(BACKEND, 'shinai'))
sys.stdout.reconfigure(encoding='utf-8')

import cv2  # noqa: E402
import paths  # noqa: E402


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return 1
    video = sys.argv[1]
    stem = os.path.splitext(os.path.basename(video))[0]
    tpath = os.path.join(paths.WORK, 'targets', stem + '.json')
    if not os.path.exists(tpath):
        print('選手が選ばれていません。先に pick_players.py で選んでください:', tpath)
        return 1
    tg = json.load(open(tpath, encoding='utf-8'))
    t = float(tg.get('t') or 0.0)
    taps = [{'x': p['x'], 'y': p['y'], 't': t} for p in tg.get('targets', [])][:2]
    if not taps:
        print('選手の印がありません:', tpath)
        return 1
    mode = 'position' if len(taps) == 1 else ''
    print('選んだ場面: %.1f秒 / %s' % (t, '自分だけ（相手は位置だけ）' if mode else '二人とも'))

    cap = cv2.VideoCapture(video)
    dur = (cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0) / (cap.get(cv2.CAP_PROP_FPS) or 30)
    cap.release()

    import main as M
    res = M._process_video(video, 10, max(dur + 1, 1), taps, M.resolve_tier(''), False,
                           lambda d, n: print('\r  骨格を作っています %d%%' % (100 * d // max(1, n)), end='', flush=True),
                           opponent_mode=mode)
    print()
    info = res['diagnostics']['tracking']
    frames = res['frames']
    got = sum(1 for f in frames if (f.get('poses') or [None])[0])
    how = {'tap_on_auto': '自動の追跡の2人から、タップした人を自分にした',
           'tap_targets': '自動の2人にタップした人がいなかったので、タップした場面から追った'}.get(info.get('mode'), info.get('mode'))
    print('追い方:', how)
    print('自分の骨格が出たコマ: %d / %d（%.0f%%）' % (got, len(frames), 100 * got / max(1, len(frames))))

    out = os.path.join(paths.WORK, 'frames', stem + '_選択.json')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, 'w', encoding='utf-8') as f:
        json.dump(res, f, ensure_ascii=False)
    print('保存しました:', out)
    return 0


if __name__ == '__main__':
    sys.exit(main())
