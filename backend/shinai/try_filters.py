"""誤検出を弾く手を全部試し、どれがどれだけ効くかを測る。

検品済みの25コマ（正しい7 / 誤り17）に対して、次の手がかりを1件ずつ計算する:

  A 両手の向き   左手→右手 の向きと、モデルの竹刀の向きのずれ
  B 時間のつながり 前後のコマでも同じ向きの竹刀が出ているか
  C 試合中か     選手が動いているか（止まっていると誤検出が増える）
  D 直線の証拠   画像に実際に直線が写っているか（Hough変換・AIとは独立）

そのうえで、単独・組み合わせでの「正しさ」と「残る件数」を出す。

注意: 検品済みが24件しかないので、細かく条件を詰めると
その24件だけに都合よく合わせてしまう（過学習）。効果の大小を見る用途に留め、
採用は「理屈が通っていて、効果が大きいもの」に限ること。
"""
import json, math, os, sys
import cv2
import numpy as np

sys.stdout.reconfigure(encoding='utf-8')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import infer_shinai as I
import label_tool as L
import paths

HITS = os.path.join(paths.WORK, 'shinai', 'hits')
NEIGHBORS = (-2, -1, 1, 2)      # 前後0.2秒ぶん（10fps刻み）


def angdiff(a, b):
    return abs((a - b + 180) % 360 - 180)


def hand_axis(pose, w, h):
    lw, rw = pose.get('left_wrist'), pose.get('right_wrist')
    if not lw or not rw:
        return None
    if lw.get('visibility', 0) < 0.25 or rw.get('visibility', 0) < 0.25:
        return None
    dx, dy = (rw['x'] - lw['x']) * w, (rw['y'] - lw['y']) * h
    if math.hypot(dx, dy) < 2:
        return None
    return math.degrees(math.atan2(-dy, dx))


def body_center(pose, w, h):
    pts = [pose[k] for k in ('left_hip', 'right_hip', 'left_shoulder', 'right_shoulder')
           if pose.get(k)]
    if not pts:
        return None
    return (sum(p['x'] for p in pts) / len(pts) * w,
            sum(p['y'] for p in pts) / len(pts) * h)


def line_evidence(img, grip, tip, scale):
    """予測した線の上に、実際に直線が写っているか（AIとは独立の裏付け）。

    Hough変換で直線を拾い、予測線と向きが近く位置も重なるものを探す。
    戻り値は 0〜1（1に近いほど、そこに本当に直線がある）。
    """
    gx, gy = grip
    tx, ty = tip
    cx, cy = (gx + tx) / 2, (gy + ty) / 2
    half = int(max(40, scale * 3))
    h, w = img.shape[:2]
    x0, y0 = int(max(0, cx - half)), int(max(0, cy - half))
    x1, y1 = int(min(w, cx + half)), int(min(h, cy + half))
    sub = img[y0:y1, x0:x1]
    if sub.size == 0:
        return 0.0
    gray = cv2.cvtColor(sub, cv2.COLOR_BGR2GRAY)
    edges = cv2.Canny(gray, 40, 120)
    seg_len = math.hypot(tx - gx, ty - gy)
    lines = cv2.HoughLinesP(edges, 1, np.pi / 180, threshold=30,
                            minLineLength=max(15, int(seg_len * 0.35)), maxLineGap=8)
    if lines is None:
        return 0.0
    pang = math.degrees(math.atan2(-(ty - gy), tx - gx))
    best = 0.0
    for l in np.asarray(lines).reshape(-1, 4):
        ax, ay, bx, by = float(l[0]) + x0, float(l[1]) + y0, float(l[2]) + x0, float(l[3]) + y0
        lang = math.degrees(math.atan2(-(by - ay), bx - ax))
        da = min(angdiff(pang, lang), angdiff(pang, lang + 180))
        if da > 12:
            continue
        # 線分の中点が、予測線からどれだけ離れているか
        mx, my = (ax + bx) / 2, (ay + by) / 2
        vx, vy = tx - gx, ty - gy
        n = math.hypot(vx, vy) or 1
        dist = abs((mx - gx) * vy - (my - gy) * vx) / n
        if dist > scale * 0.35:
            continue
        ln = math.hypot(bx - ax, by - ay)
        best = max(best, min(1.0, ln / max(1e-6, seg_len)))
    return best


def main():
    verdicts = json.load(open(os.path.join(HITS, 'verdicts.json'), encoding='utf-8'))
    hits = json.load(open(os.path.join(HITS, 'hits.json'), encoding='utf-8'))
    frames = json.load(open(L.FRAMES, encoding='utf-8'))['frames']

    cap = cv2.VideoCapture(L.VIDEO)
    vfps = cap.get(cv2.CAP_PROP_FPS) or 30
    W = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    H = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))

    rows = []
    for hh in hits:
        v = verdicts.get(hh['file'])
        if not v:
            continue
        fi = int(round(hh['time'] * 10))
        pi = hh['player']
        pose = (frames[fi].get('poses') or [None, None])[pi]
        if not pose:
            continue

        cap.set(cv2.CAP_PROP_POS_FRAMES, int(round(fi / 10.0 * vfps)))
        ok, img = cap.read()
        if not ok:
            continue
        s = I.detect(img, pose, W, H)
        if s is None:
            continue

        # A 両手の向き
        ha = hand_axis(pose, W, H)
        a_diff = angdiff(hh['angle'], ha) if ha is not None else None

        # B 時間のつながり：前後のコマでも同じ向きの竹刀が出るか
        agree = 0
        seen = 0
        for d in NEIGHBORS:
            nf = fi + d
            if nf < 0 or nf >= len(frames):
                continue
            npose = (frames[nf].get('poses') or [None, None])[pi]
            if not npose:
                continue
            cap.set(cv2.CAP_PROP_POS_FRAMES, int(round(nf / 10.0 * vfps)))
            ok2, nimg = cap.read()
            if not ok2:
                continue
            seen += 1
            ns = I.detect(nimg, npose, W, H)
            if ns is not None and angdiff(ns['angle'], hh['angle']) <= 30:
                agree += 1
        b_agree = (agree / seen) if seen else None

        # C 試合中か：体の中心が前後でどれだけ動いたか（肩腰を1とした比）
        move = None
        c0 = body_center(pose, W, H)
        if c0:
            ds = []
            for d in (-2, 2):
                nf = fi + d
                if nf < 0 or nf >= len(frames):
                    continue
                npose = (frames[nf].get('poses') or [None, None])[pi]
                if not npose:
                    continue
                c1 = body_center(npose, W, H)
                if c1:
                    ds.append(math.hypot(c1[0] - c0[0], c1[1] - c0[1]))
            if ds:
                move = max(ds) / max(1e-6, s['scale'])

        # D 直線の証拠
        d_line = line_evidence(img, s['grip'], s['tip'], s['scale'])

        rows.append({'v': v, 'file': hh['file'], 'a': a_diff, 'b': b_agree,
                     'c': move, 'd': d_line,
                     'len': hh['length_ratio'], 'px': hh['pixels']})
    cap.release()

    good = [r for r in rows if r['v'] in ('correct', 'tip_off')]
    bad = [r for r in rows if r['v'] == 'wrong']
    print('検品済み %d件（良い%d / 誤り%d）\n' % (len(rows), len(good), len(bad)))

    names = {'a': 'A 両手の向きとのずれ(度)', 'b': 'B 前後コマの一致率',
             'c': 'C 体の動き(肩腰比)', 'd': 'D 直線の証拠(0-1)'}
    print('=== 手がかりごとの分布 ===\n')
    for k in ('a', 'b', 'c', 'd'):
        g = sorted(r[k] for r in good if r[k] is not None)
        b = sorted(r[k] for r in bad if r[k] is not None)
        if not g or not b:
            continue
        f = '%.2f' if k in ('b', 'c', 'd') else '%.0f'
        print('%s' % names[k])
        print('  良い: ' + ' '.join(f % x for x in g))
        print('  誤り: ' + ' '.join(f % x for x in b))
        print('  中央  良い %s / 誤り %s' % (f % np.median(g), f % np.median(b)))
        # 分離できているか（重なりの少なさ）を簡単に測る
        print('')

    print('=== 単独の足切りで、誤りを0にできるか ===\n')
    print('  手がかり | 条件            | 残る良い | 残る誤り')
    print('  ' + '-' * 50)
    tests = []
    for thr in (10, 15, 20, 30, 45, 60):
        tests.append(('A', 'ずれ<=%d度' % thr, lambda r, t=thr: r['a'] is not None and r['a'] <= t))
    for thr in (1.0, 0.75, 0.5, 0.25):
        tests.append(('B', '一致率>=%.2f' % thr, lambda r, t=thr: r['b'] is not None and r['b'] >= t))
    for thr in (0.1, 0.2, 0.3, 0.5):
        tests.append(('C', '動き>=%.1f' % thr, lambda r, t=thr: r['c'] is not None and r['c'] >= t))
    for thr in (0.3, 0.5, 0.7, 0.9):
        tests.append(('D', '直線証拠>=%.1f' % thr, lambda r, t=thr: r['d'] >= t))
    for tag, label, fn in tests:
        g = sum(1 for r in good if fn(r))
        b = sum(1 for r in bad if fn(r))
        mark = '  ★誤り0' if b == 0 and g > 0 else ''
        print('  %-8s | %-15s |    %2d    |    %2d%s' % (tag, label, g, b, mark))

    print('\n=== 組み合わせ（A+B+D）===\n')
    best = []
    for ta in (15, 20, 30, 45, 60, 180):
        for tb in (0, 0.25, 0.5, 0.75):
            for td in (0, 0.3, 0.5, 0.7):
                def ok(r):
                    if r['a'] is None or r['a'] > ta:
                        return False
                    if tb > 0 and (r['b'] is None or r['b'] < tb):
                        return False
                    return r['d'] >= td
                g = sum(1 for r in good if ok(r))
                b = sum(1 for r in bad if ok(r))
                if g == 0:
                    continue
                best.append((g / (g + b), g, b, ta, tb, td))
    best.sort(key=lambda x: (-x[0], -x[1]))
    print('  正しさ | 残る良い | 残る誤り | A:ずれ | B:一致率 | D:直線')
    print('  ' + '-' * 62)
    for prec, g, b, ta, tb, td in best[:10]:
        print('   %3.0f%%  |    %2d    |    %2d    |  %3d度 |   %.2f   |  %.1f'
              % (prec * 100, g, b, ta, tb, td))


if __name__ == '__main__':
    main()
