"""打った瞬間だけ、竹刀のまわりを縮めずに細かく見て、剣先を探す（学習しないやり方の試し）。

いまの tip_point.py は、手元のまわり（肩〜腰の7.5倍）を 256×256 に縮めてから見ている。
手元のまわりが 750 画素ある動画なら 1/3 に縮むので、太さ3画素の竹刀は1画素になって消えやすい。
ここでは縮めずに、動画のもとの細かさのまま、次のように探す。

  1. 印の時刻のコマと、その前後のコマ（動画のもとのコマ数で ±1）を読む
  2. 竹刀は「手元から伸びる、まっすぐで長さが肩〜腰の1〜5倍の棒」なので、
     手元を中心に角度を少しずつ回し、その向きに
       ・細い線らしさ（線の上と両脇の明るさの差）
       ・前後のコマとの差（ぶれた竹刀が通った跡）
     がどこまで続くかを数える
  3. いちばん棒らしい角度と長さから剣先を出す。2番目の候補と差が小さい（自信がない）ときは答えない

学習しないので、印が少なくても「その動画だけに合う」ことが起きにくい。
くらべるために、同じやり方を「いまと同じだけ縮めた画像」でも測る（細かく見ると本当に良くなるか）。

使い方（印は web_labels.py import で取り込んだもの = MODEL_DIR/web_labels.json）:
    py -3 fine_tip.py eval                 すべての印で測る
    py -3 fine_tip.py eval --test 動画名    その動画だけで測る
    py -3 fine_tip.py eval --images 16      結果の絵を MODEL_DIR/fine_tip_examples.jpg に16枚
    py -3 fine_tip.py tune                 失敗を減らす数字を自動で試す（動画ごとに分けて、ずるをしない）
    py -3 fine_tip.py selftest             動画なしで、描いた棒を見つけられるか確かめる

失敗すると、eval の最後に「なぜ失敗したか」を理由ごとに数えて、次に何を直すとよいかを出す
（画面のはし・選手が小さい・竹刀が写っていない・向きちがい・長すぎ・短すぎ など）。
失敗した例の絵は MODEL_DIR/fine_tip_failures.jpg（黄色の字が理由）。

正しさの決まりは web_labels.py eval と同じ（剣先のずれが肩〜腰の0.5倍以内）。
「出したものの正しさ」が9割を超えるまでは、アプリで竹刀を表示しない。
"""
import math
import os
import sys

import cv2
import numpy as np

sys.stdout.reconfigure(encoding='utf-8')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

TIP_OK = float(os.environ.get('KENDO_TIP_TOL', '0.5'))   # web_labels.TIP_OK と同じ
LEN_MIN, LEN_MAX = 1.0, 5.0       # 竹刀の長さ（肩〜腰の倍数）。web_labels と同じ
START = 0.3                       # 手元からこの長さ（肩〜腰の倍数）より先を見る（手・小手を避ける）
ANG_STEP = 1.0                    # 角度を何度ずつ回すか
OLD_WIN, OLD_IN = 7.5, 256        # tip_point.py の切り出し（くらべる用）
W_LINE = 1.0                      # 線らしさの重み
# 下の3つは tune で自動に試して変えられる数字（P に入れて持つ）
P = dict(
    w_move=0.6,     # 前後のコマとの差（ぶれの跡）の重み
    gain_th=1.5,    # まわりのふつうの値の何倍から「棒らしい」とみなすか
    gap_k=0.25,     # 棒らしさがこの長さ（肩〜腰の倍数）途切れたら、そこを剣先とする
)


def read_frames(cap, t):
    """時刻 t のコマと前後1コマ（動画のもとのコマ数で）。読めなければ None"""
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    i = int(round(t * fps))
    out = []
    for j in (i - 1, i, i + 1):
        cap.set(cv2.CAP_PROP_POS_FRAMES, max(0, j))
        ok, img = cap.read()
        if not ok:
            return None
        out.append(img)
    return out


def _gray(img):
    return cv2.cvtColor(img, cv2.COLOR_BGR2GRAY).astype(np.float32) if img.ndim == 3 else img.astype(np.float32)


def _bilinear(im, xs, ys):
    """画像 im の (xs, ys) の値（範囲外は nan）"""
    h, w = im.shape
    ok = (xs >= 0) & (ys >= 0) & (xs <= w - 1) & (ys <= h - 1)
    x0 = np.clip(np.floor(xs).astype(int), 0, w - 2)
    y0 = np.clip(np.floor(ys).astype(int), 0, h - 2)
    fx, fy = np.clip(xs - x0, 0, 1), np.clip(ys - y0, 0, 1)
    v = (im[y0, x0] * (1 - fx) * (1 - fy) + im[y0, x0 + 1] * fx * (1 - fy)
         + im[y0 + 1, x0] * (1 - fx) * fy + im[y0 + 1, x0 + 1] * fx * fy)
    return np.where(ok, v, np.nan)


def crop_frames(frames, hand, scale):
    """手元のまわり（竹刀が届く範囲）だけ切り出す。返り値: (切り出し3枚, 切り出しの中の手元, 左上) か None"""
    hx, hy = hand
    R = int(math.ceil(scale * (LEN_MAX + 0.5)))
    H, W = frames[1].shape[:2]
    x0, y0 = max(0, int(hx) - R), max(0, int(hy) - R)
    x1, y1 = min(W, int(hx) + R + 1), min(H, int(hy) + R + 1)
    if x1 - x0 < 8 or y1 - y0 < 8:
        return None
    return [_gray(f[y0:y1, x0:x1]) for f in frames], (hx - x0, hy - y0), (x0, y0)


def features(g, chand, scale, shrink=1.0):
    """切り出し3枚から、向きごと・手元からの長さごとの「棒らしさ」を出す。
    返り値: gain[向き, 長さ]（プラス = 棒らしい）, 向き(ラジアン), 長さ(画素), lo（最短の長さの番号）"""
    h, w = g[1].shape
    if shrink > 1.0:
        small = [cv2.resize(a, None, fx=1 / shrink, fy=1 / shrink, interpolation=cv2.INTER_AREA) for a in g]
        g = [cv2.resize(a, (w, h), interpolation=cv2.INTER_LINEAR) for a in small]
    cur = cv2.GaussianBlur(g[1], (0, 0), 0.7)
    move = np.abs(g[1] - g[0]) + np.abs(g[2] - g[1])
    move = cv2.GaussianBlur(move, (0, 0), 1.0)
    cx, cy = chand

    half = max(2.0, 0.035 * scale)                  # 竹刀の太さの半分くらい（両脇をどこで見るか）
    d = np.arange(START * scale, LEN_MAX * scale, 1.0)
    angs = np.deg2rad(np.arange(0.0, 360.0, ANG_STEP))
    ca, sa = np.cos(angs)[:, None], np.sin(angs)[:, None]
    px, py = cx + ca * d[None, :], cy + sa * d[None, :]
    nx, ny = -sa, ca                                 # 棒に直角の向き
    mid = _bilinear(cur, px, py)
    side = 0.5 * (_bilinear(cur, px + nx * half * 2, py + ny * half * 2)
                  + _bilinear(cur, px - nx * half * 2, py - ny * half * 2))
    line = np.abs(mid - side)                        # 細い線は、両脇と明るさがちがう
    mv = _bilinear(move, px, py)
    feat = W_LINE * line + P['w_move'] * mv
    feat = np.where(np.isnan(feat), 0.0, feat)
    base = float(np.median(feat)) + 1e-3             # そのあたり全体の「ふつうの」値
    gain = feat / base - P['gain_th']                # ふつうの何倍より強い所だけプラス
    lo = int(max(0, (LEN_MIN - START) * scale))
    return gain, angs, d, lo


def find_tip(frames, hand, scale, shrink=1.0, cropped=None):
    """frames = [前, いま, 後] (BGR)。hand = 手元(画素)、scale = 肩〜腰(画素)。
    shrink > 1 なら、いったんその倍率で縮めてから探す（いまのやり方と同じ細かさでくらべる用）。
    cropped に crop_frames の答えを渡すと、切り出しをやり直さない（tune で何度も試すとき用）。
    返り値: dict(tip, angle, length, score, margin) か、棒が無ければ None"""
    c = cropped or crop_frames(frames, hand, scale)
    if c is None:
        return None
    g, chand, _ = c
    hx, hy = hand
    gain, angs, d, lo = features(g, chand, scale, shrink)
    cum = np.cumsum(gain, axis=1)                    # 手元側から、棒らしさを足していく
    best_L = lo + np.argmax(cum[:, lo:], axis=1)
    score = cum[np.arange(len(angs)), best_L] / scale   # 長さで割らない（長く続くほど強い）
    k = int(np.argmax(score))
    s1 = float(score[k])
    if s1 <= 0:
        return None
    # 2番目の候補（ほぼ同じ向きはのぞく）
    far = np.abs(((np.arange(len(angs)) - k + len(angs) / 2) % len(angs)) - len(angs) / 2) * ANG_STEP > 12
    s2 = float(score[far].max()) if far.any() else 0.0
    L = float(d[_tip_index(gain[k], scale, lo)])
    a = float(angs[k])
    tip = (hx + math.cos(a) * L, hy + math.sin(a) * L)
    return dict(tip=tip, angle=math.degrees(a), length=L / scale, score=s1, margin=s1 / max(1e-6, s2))


def _tip_index(g, scale, lo):
    """選んだ向きで、棒らしさが「肩〜腰の0.25倍」以上続けて途切れた所の手前を剣先にする。
    足し算の最大だけで決めると、剣先の先でまたいだ床の線などまで伸ばしてしまうため"""
    w = max(3, int(0.08 * scale)) | 1
    sm = np.convolve(g, np.ones(w) / w, mode='same')
    gap = max(3, int(P['gap_k'] * scale))
    last_on, run = None, 0
    for i, v in enumerate(sm):
        if v > 0:
            last_on, run = i, 0
        else:
            run += 1
            if run >= gap and last_on is not None and last_on >= lo:
                break
    if last_on is None or last_on < lo:
        return lo
    return last_on


REASONS = [
    ('edge', '竹刀の先が画面のはし・外'),
    ('small', '選手が小さく写っている（肩〜腰が45画素未満）'),
    ('faint', '本当の竹刀の所に、棒らしさがほとんど無い（細い・ぶれ・背景と同じ色・隠れている）'),
    ('none', '自信のある棒が見つからなかった'),
    ('angle', '向きがちがう（腕・相手の竹刀・床の線などをえらんだ）'),
    ('long', '向きは合っているが長すぎ（先を越えて伸ばした）'),
    ('short', '向きは合っているが短すぎ（途中で切れた）'),
]


def diagnose(x, r, cropped, err):
    """失敗した1件の理由を1つ返す（REASONS のかぎ）。正しければ None"""
    if r is not None and err is not None and err <= TIP_OK:
        return None
    s = x['scale']
    (hx, hy), (tx, ty) = x['hand'], x['tip']
    if cropped is not None:
        g, chand, (x0, y0) = cropped
        h, w = g[1].shape
        lx, ly = tx - x0, ty - y0
        if lx < 2 or ly < 2 or lx > w - 3 or ly > h - 3:
            return 'edge'
    else:
        return 'edge'
    if s < 45:
        return 'small'
    a_true = math.atan2(ty - hy, tx - hx)
    l_true = math.hypot(tx - hx, ty - hy)
    gain, angs, d, lo = features(g, chand, s)
    k = int(round((math.degrees(a_true) % 360) / ANG_STEP)) % len(angs)
    seg = gain[k][d <= l_true]
    if len(seg) == 0 or float(np.mean(seg > 0)) < 0.25:
        return 'faint'
    if r is None:
        return 'none'
    da = abs(((math.degrees(a_true) - r['angle']) + 180) % 360 - 180)
    if da > 10:
        return 'angle'
    return 'long' if r['length'] * s > l_true else 'short'


def _shrink_now(scale):
    """いまのやり方（tip_point.py）が、この選手の大きさのとき何分の1に縮めているか"""
    return max(1.0, scale * OLD_WIN / OLD_IN)


def evaluate(items, images=0):
    import web_labels as WL
    caps = {}
    res = {'fine': [], 'now': []}
    shots, bad = [], []
    for x in items:
        if not x.get('visible'):
            continue
        cap = caps.get(x['video']) or caps.setdefault(x['video'], cv2.VideoCapture(x['video']))
        fr = read_frames(cap, x['time'])
        if fr is None:
            continue
        cropped = crop_frames(fr, x['hand'], x['scale'])
        for key, sh in (('fine', 1.0), ('now', _shrink_now(x['scale']))):
            r = find_tip(fr, x['hand'], x['scale'], shrink=sh, cropped=cropped)
            err = None if r is None else math.hypot(r['tip'][0] - x['tip'][0], r['tip'][1] - x['tip'][1]) / x['scale']
            why = diagnose(x, r, cropped, err) if key == 'fine' else None
            res[key].append(dict(r=r, err=err, video=os.path.basename(x['video']), shrink=sh, why=why))
            if key == 'fine' and images:
                if why is None and len(shots) < images // 2:
                    shots.append((fr[1], x, r, err))
                elif why is not None and len(bad) < images:
                    bad.append((fr[1], x, r, err, why))
    for c in caps.values():
        c.release()
    n = len(res['fine'])
    if not n:
        print('竹刀の先に印のあるコマがありません（web_labels.py import で取り込んでください）')
        return
    print('\n竹刀の先に印のあるコマ: %d件（正しい = 剣先のずれが肩〜腰の%.1f倍以内）' % (n, TIP_OK))
    shr = sorted(r['shrink'] for r in res['now'])
    print('いまのやり方が縮めている倍率: 中央値 1/%.1f（最小 1/%.1f・最大 1/%.1f）' % (shr[len(shr) // 2], shr[0], shr[-1]))
    for key, name in (('fine', '縮めずに細かく見る'), ('now', 'いまと同じだけ縮める')):
        rs = res[key]
        print('\n=== %s ===' % name)
        print('  自信のしきい  出した数        そのうち正しい（出したものの正しさ）  全体で正しく出せた')
        for th in (1.0, 1.2, 1.5, 2.0, 3.0):
            shown = [r for r in rs if r['r'] is not None and r['r']['margin'] >= th]
            good = [r for r in shown if r['err'] <= TIP_OK]
            print('   %4.1f        %3d (%3.0f%%)    %3d (%3.0f%%)                         %3.0f%%'
                  % (th, len(shown), len(shown) / n * 100, len(good), len(good) / max(1, len(shown)) * 100,
                     len(good) / n * 100))
    by = {}
    for r in res['fine']:
        b = by.setdefault(r['video'], [0, 0])
        b[0] += 1
        b[1] += int(r['err'] is not None and r['err'] <= TIP_OK)
    print('\n動画ごと（縮めずに・しきいなし）:')
    for v, (a, b) in sorted(by.items()):
        print('  %s  %d件中 %d件正しい (%.0f%%)' % (v, a, b, b / max(1, a) * 100))
    print('\n参考: いつも同じ点を答えるだけで約16%。tip_point.py は学んでいない動画で25〜30%。')
    print('「出したものの正しさ」が9割を超えるしきいが無ければ、まだアプリには出さない。')
    report_reasons(res['fine'])
    if shots:
        save_examples(shots, os.path.join(WL.paths.MODEL_DIR, 'fine_tip_examples.jpg'))
    if bad:
        save_examples([b[:4] for b in bad], os.path.join(WL.paths.MODEL_DIR, 'fine_tip_failures.jpg'),
                      labels=[b[4] for b in bad])


def report_reasons(rs):
    """失敗の理由ごとの数と、次に何を直すとよいか"""
    ng = [r for r in rs if r['why']]
    if not ng:
        print('\n失敗はありませんでした。')
        return
    print('\n=== なぜ失敗したか（縮めずに・しきいなし、失敗 %d件） ===' % len(ng))
    count = {}
    for r in ng:
        count[r['why']] = count.get(r['why'], 0) + 1
    hint = {
        'edge': '画面のはしで切れている。撮り方の問題なので、プログラムでは直しにくい',
        'small': '遠くから撮っている。打突の前後だけ、もっと大きく切り出しても画素が足りない。撮り方の案内か、ここは「分からない」にする',
        'faint': '竹刀そのものが写っていない。ぶれ・隠れ。前後のコマを増やす（±2コマ）か、ここは「分からない」にする',
        'none': '自信が足りなかった。tune で「棒らしさ」のしきいを下げる候補',
        'angle': 'ほかの線をえらんだ。腕の向き（ひじ→手首）や相手の竹刀を除く決まりを足す候補',
        'long': '先を越えた。tune で「途切れの長さ」を短くする候補',
        'short': '途中で切れた。tune で「途切れの長さ」を長くする候補',
    }
    for key, name in REASONS:
        if key in count:
            print('  %-6s %3d件 (%3.0f%%)  %s' % (key, count[key], count[key] / len(ng) * 100, name))
            print('         → %s' % hint[key])
    print('  自動で数字を試すには: py -3 fine_tip.py tune')


def save_examples(shots, path, S=320, labels=None):
    tiles = []
    for i, (img, x, r, err) in enumerate(shots):
        s = x['scale']
        R = s * (LEN_MAX + 0.5)
        hx, hy = x['hand']
        M = np.float32([[S / (2 * R), 0, S / 2 - hx * S / (2 * R)], [0, S / (2 * R), S / 2 - hy * S / (2 * R)]])
        t = cv2.warpAffine(img, M, (S, S), flags=cv2.INTER_AREA, borderMode=cv2.BORDER_CONSTANT)
        P = lambda p: (int(p[0] * M[0, 0] + M[0, 2]), int(p[1] * M[1, 1] + M[1, 2]))
        cv2.circle(t, P(x['hand']), 4, (255, 255, 255), -1)
        cv2.circle(t, P(x['tip']), 6, (0, 200, 0), 2)                 # 緑 = 人が押した剣先
        if r is not None:
            cv2.line(t, P(x['hand']), P(r['tip']), (255, 0, 255), 1)  # 紫 = 見つけた竹刀
            cv2.circle(t, P(r['tip']), 4, (255, 0, 255), -1)
            ok = err <= TIP_OK
            cv2.putText(t, '%s %.2f m%.1f' % ('OK' if ok else 'NG', err, r['margin']), (4, 18), 0, 0.5,
                        (0, 180, 0) if ok else (0, 0, 255), 2)
        else:
            cv2.putText(t, 'none', (4, 18), 0, 0.5, (0, 0, 255), 2)
        if labels:
            cv2.putText(t, labels[i], (4, S - 8), 0, 0.6, (0, 255, 255), 2)
        tiles.append(t)
    while len(tiles) % 4:
        tiles.append(np.zeros_like(tiles[0]))
    rows = [np.hstack(tiles[i:i + 4]) for i in range(0, len(tiles), 4)]
    os.makedirs(os.path.dirname(path), exist_ok=True)
    cv2.imwrite(path, np.vstack(rows))
    print('\n絵: %s（白=手元・緑の輪=人が押した剣先・紫=見つけた竹刀・黄=失敗の理由）' % path)


def selftest():
    """動画なしで確かめる: 散らかった背景に、ぶれた細い棒を描いて見つけられるか"""
    rng = np.random.default_rng(0)
    ok_fine = ok_now = n = 0
    for trial in range(60):
        W = H = 1200
        bg = cv2.GaussianBlur(rng.integers(60, 200, (H, W, 3)).astype(np.uint8), (0, 0), 6)
        for _ in range(25):   # 体育館の床の線・人の輪郭のような、まぎらわしい線
            p = tuple(int(v) for v in rng.integers(0, W, 2))
            q = tuple(int(v) for v in rng.integers(0, W, 2))
            cv2.line(bg, p, q, tuple(int(v) for v in rng.integers(40, 220, 3)), int(rng.integers(1, 4)))
        scale = float(rng.uniform(60, 140))
        hand = (600.0 + rng.uniform(-50, 50), 600.0 + rng.uniform(-50, 50))
        a = rng.uniform(0, 2 * math.pi)
        L = rng.uniform(2.5, 4.0) * scale
        tip = (hand[0] + math.cos(a) * L, hand[1] + math.sin(a) * L)
        frames = []
        for k, da in enumerate((-0.12, 0.0, 0.12)):   # 前後のコマでは竹刀が回っている（振っている）
            im = bg.copy()
            aa = a + da
            tt = (hand[0] + math.cos(aa) * L, hand[1] + math.sin(aa) * L)
            th = max(2, int(scale * 0.03))
            cv2.line(im, (int(hand[0]), int(hand[1])), (int(tt[0]), int(tt[1])), (225, 215, 180), th)
            frames.append(cv2.GaussianBlur(im, (0, 0), 1.2))
        n += 1
        for key, sh in (('fine', 1.0), ('now', max(1.0, scale * OLD_WIN / OLD_IN))):
            r = find_tip(frames, hand, scale, shrink=sh)
            good = r is not None and math.hypot(r['tip'][0] - tip[0], r['tip'][1] - tip[1]) / scale <= TIP_OK
            if key == 'fine':
                ok_fine += good
            else:
                ok_now += good
    print('描いた棒 %d本: 縮めずに %d本正しい (%.0f%%) / いまと同じだけ縮めると %d本 (%.0f%%)'
          % (n, ok_fine, ok_fine / n * 100, ok_now, ok_now / n * 100))
    print('（描いた絵での確かめです。本物の試合動画での正しさは eval で測ってください）')


GRID = dict(w_move=[0.0, 0.3, 0.6, 1.0], gain_th=[1.2, 1.5, 2.0], gap_k=[0.15, 0.25, 0.4])


def _score(data):
    """いまの P で、正しく出せた数"""
    ok = 0
    for x, cropped in data:
        r = find_tip(None, x['hand'], x['scale'], cropped=cropped)
        ok += int(r is not None and math.hypot(r['tip'][0] - x['tip'][0], r['tip'][1] - x['tip'][1]) / x['scale'] <= TIP_OK)
    return ok


def tune(items):
    """数字の組み合わせを自動で試す。ずるをしないように、動画ごとに
    「ほかの動画で一番よかった組み合わせ」を、その動画（学んでいない動画）で採点する。"""
    import itertools
    caps, data = {}, {}
    for x in items:
        if not x.get('visible'):
            continue
        cap = caps.get(x['video']) or caps.setdefault(x['video'], cv2.VideoCapture(x['video']))
        fr = read_frames(cap, x['time'])
        c = crop_frames(fr, x['hand'], x['scale']) if fr is not None else None
        if c is not None:
            data.setdefault(os.path.basename(x['video']), []).append((x, c))
    for c in caps.values():
        c.release()
    vids = sorted(data)
    if len(vids) < 2:
        print('動画が2本以上ないと、学んでいない動画で採点できません（いま %d本）。印のある動画を増やしてください。' % len(vids))
        return
    default = dict(P)
    combos = [dict(zip(GRID, v)) for v in itertools.product(*GRID.values())]
    n_all = sum(len(v) for v in data.values())
    print('印 %d件・動画 %d本で、%d通りを試します（数分〜十数分かかります）' % (n_all, len(vids), len(combos)))
    table = {}   # (組み合わせ番号, 動画) → 正しい数
    for ci, cb in enumerate(combos):
        P.update(cb)
        for v in vids:
            table[(ci, v)] = _score(data[v])
        print('  %2d/%d  %s' % (ci + 1, len(combos), ' '.join('%s=%s' % kv for kv in cb.items())), flush=True)
    P.clear()
    P.update(default)
    base = {v: _score(data[v]) for v in vids}
    print('\n=== 学んでいない動画での正しさ ===')
    print('  動画            いまの数字         自動で選んだ数字（ほかの動画で一番よかったもの）')
    got = 0
    for v in vids:
        others = [u for u in vids if u != v]
        best = max(range(len(combos)), key=lambda ci: sum(table[(ci, u)] for u in others))
        got += table[(best, v)]
        print('  %-14s %3d/%d (%3.0f%%)    %3d/%d (%3.0f%%)  %s' % (
            v[:14], base[v], len(data[v]), base[v] / len(data[v]) * 100,
            table[(best, v)], len(data[v]), table[(best, v)] / len(data[v]) * 100,
            ' '.join('%s=%s' % kv for kv in combos[best].items())))
    b = sum(base.values())
    print('  合計           %3d/%d (%3.0f%%)    %3d/%d (%3.0f%%)' % (b, n_all, b / n_all * 100, got, n_all, got / n_all * 100))
    whole = max(range(len(combos)), key=lambda ci: sum(table[(ci, u)] for u in vids))
    if got > b:
        print('\n学んでいない動画でも良くなりました。全部の動画で一番よかった数字:')
        print('  ' + ' '.join('%s=%s' % kv for kv in combos[whole].items()))
        print('  この数字を fine_tip.py の P に入れて、もう一度 eval で確かめてください。')
    else:
        print('\n学んでいない動画では良くなりませんでした。数字を変えても直らない失敗です。')
        print('eval の「なぜ失敗したか」を見て、決まり（やり方）を変える必要があります。')


def main():
    if len(sys.argv) < 2 or sys.argv[1] not in ('eval', 'selftest', 'tune'):
        print(__doc__)
        return
    if sys.argv[1] == 'selftest':
        selftest()
        return
    import web_labels as WL
    test = WL.test_videos(sys.argv)
    items = WL.load_items(only=test or None)
    if sys.argv[1] == 'tune':
        tune(items)
        return
    images = int(sys.argv[sys.argv.index('--images') + 1]) if '--images' in sys.argv else 0
    evaluate(items, images=images)


if __name__ == '__main__':
    main()
