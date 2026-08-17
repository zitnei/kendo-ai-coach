"""両手の向きを手がかりにすれば、誤検出を弾けるかを検証する。

剣道では竹刀を両手で握る。左手が柄頭、右手が鍔の手前なので、
「左手 → 右手」の向きは竹刀の向きとほぼ一致するはず。
骨格から無料で得られるのに、今のモデルはこれを使っていない。

検品済みの24コマで、
  ・モデルが出した竹刀の向き
  ・両手から決まる向き
のずれ角を測り、「正しい」と「誤り」を分けられるかを見る。
長さや画素数では分けられなかったので、これが分ければ突破口になる。
"""
import json, math, os, sys
import numpy as np

sys.stdout.reconfigure(encoding='utf-8')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import infer_shinai as I
import label_tool as L
import paths

HITS = os.path.join(paths.WORK, 'shinai', 'hits')


def hand_axis(pose, w, h):
    """左手→右手 の向き（度）。両手が見えていなければ None。"""
    lw, rw = pose.get('left_wrist'), pose.get('right_wrist')
    if not lw or not rw:
        return None, None
    if lw.get('visibility', 0) < 0.25 or rw.get('visibility', 0) < 0.25:
        return None, None
    dx = (rw['x'] - lw['x']) * w
    dy = (rw['y'] - lw['y']) * h
    d = math.hypot(dx, dy)
    if d < 2:
        return None, None
    return math.degrees(math.atan2(-dy, dx)), d


def main():
    verdicts = json.load(open(os.path.join(HITS, 'verdicts.json'), encoding='utf-8'))
    hits = json.load(open(os.path.join(HITS, 'hits.json'), encoding='utf-8'))
    frames = json.load(open(L.FRAMES, encoding='utf-8'))['frames']

    import cv2
    cap = cv2.VideoCapture(L.VIDEO)
    W = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    H = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    cap.release()

    rows = []
    for h in hits:
        v = verdicts.get(h['file'])
        if not v:
            continue
        fi = int(round(h['time'] * 10))
        pose = (frames[fi].get('poses') or [None, None])[h['player']]
        if not pose:
            continue
        ha, hd = hand_axis(pose, W, H)
        if ha is None:
            rows.append((v, None, h))
            continue
        # モデルの竹刀の向きと、両手の向きのずれ（0〜180度）
        diff = abs((h['angle'] - ha + 180) % 360 - 180)
        rows.append((v, diff, h))

    good = [d for v, d, _ in rows if v in ('correct', 'tip_off') and d is not None]
    bad = [d for v, d, _ in rows if v == 'wrong' and d is not None]
    nohand = sum(1 for v, d, _ in rows if d is None)

    print('両手の向きと、モデルが出した竹刀の向きのずれ（度）\n')
    print('  良い(n=%d): %s' % (len(good), ' '.join('%.0f' % x for x in sorted(good))))
    print('  誤り(n=%d): %s' % (len(bad), ' '.join('%.0f' % x for x in sorted(bad))))
    if nohand:
        print('  両手が見えず判定不能: %d件' % nohand)

    if not good or not bad:
        return
    print('\n  良い 中央%.0f度 / 誤り 中央%.0f度' % (np.median(good), np.median(bad)))

    print('\n=== この「ずれ角」で足切りしたら ===\n')
    print('  許容ずれ | 残る良い | 残る誤り | 正しさ')
    print('  ' + '-' * 42)
    for thr in (15, 20, 25, 30, 40, 50, 60, 90, 180):
        g = sum(1 for x in good if x <= thr)
        b = sum(1 for x in bad if x <= thr)
        if g + b == 0:
            continue
        mark = '  ★誤り0' if b == 0 and g > 0 else ''
        print('  %4d度   |   %2d件   |   %2d件   |  %3.0f%%%s'
              % (thr, g, b, g / (g + b) * 100, mark))


if __name__ == '__main__':
    main()
