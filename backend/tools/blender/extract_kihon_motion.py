"""横から撮った二人の稽古の骨格（COCO17）と画像から、「動きの数字」だけを作る。

出力 kihon_motion.json には、人物の画像・顔・名前は入らない。入るのは
    腰・首・頭・手元・肘・前足・後ろ足の位置（メートル。体の大きさは170cmの人形に合わせ直す）
    木刀の向き（角度）
    打突のコマと部位
だけ。元の動画は、この数字を作ったら消してよい。

使い方:
    python extract_kihon_motion.py <骨格json> <コマ画像のフォルダ> <区間json> <出力json>

    骨格json … コマごとの人物の一覧 [[{box:[x1,y1,x2,y2], kp:[[x,y,確信度]×17]}, …], …]
    区間json … {"fps":15, "t0":秒, "center_x":画面の中心, "techniques":[{id,name,start,end,strikes:[{role,part,near}]}]}

カメラは三脚の上でズームだけする（左右に振らない）前提。二人の肩の高さから、
コマごとの「1メートルが何ピクセルか」を決める。
"""
import json
import math
import os
import sys

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sword_detect as sword  # noqa: E402

SHOULDER_H = 1.40     # 立ったときの肩の高さ（身長170cm）
BLADE = 0.80          # 右手から剣先まで（木刀の線を探す長さ）


def interp_nan(a):
    a = np.array(a, float)
    flat = a.reshape(len(a), -1)
    idx = np.arange(len(a))
    for c in range(flat.shape[1]):
        ok = ~np.isnan(flat[:, c])
        if ok.sum() == 0: flat[:, c] = 0
        elif ok.sum() < len(a): flat[:, c] = np.interp(idx, idx[ok], flat[ok, c])
    return flat.reshape(a.shape)


def medfilt(a, k):
    a = np.asarray(a, float); h = k // 2
    p = np.pad(a, [(h, h)] + [(0, 0)] * (a.ndim - 1), mode='edge')
    return np.array([np.median(p[i:i + k], axis=0) for i in range(len(a))])


def smooth(a, sigma):
    """ガウスでならす（時間方向）"""
    if sigma <= 0: return np.asarray(a, float)
    r = max(1, int(sigma * 3)); x = np.arange(-r, r + 1)
    w = np.exp(-x * x / (2 * sigma * sigma)); w /= w.sum()
    a = np.asarray(a, float)
    p = np.pad(a, [(r, r)] + [(0, 0)] * (a.ndim - 1), mode='edge')
    return np.array([np.tensordot(w, p[i:i + 2 * r + 1], axes=(0, 0)) for i in range(len(a))])


def pick_two(frames):
    """コマごとに「左の人・右の人」を決める。
    大きく写っている2人を取り、前のコマの位置から大きく飛んだもの（取り違え・写りこみ）は捨てて前後からつなぐ。"""
    T = len(frames)
    K = np.full((2, T, 17, 3), np.nan); B = np.full((2, T, 4), np.nan)
    last = [None, None]; lost = [0, 0]
    for t, people in enumerate(frames):
        ps = sorted(people, key=lambda p: -(p['box'][3] - p['box'][1]))[:3]
        cand = [(p, (p['box'][0] + p['box'][2]) / 2, p['box'][3] - p['box'][1]) for p in ps]
        if last[0] is None:
            if len(cand) < 2: continue
            two = sorted(cand[:2], key=lambda c: c[1])
            for r in (0, 1):
                K[r, t] = np.array(two[r][0]['kp']); B[r, t] = two[r][0]['box']; last[r] = (two[r][1], two[r][2])
            continue
        used = set()
        for r in (0, 1):
            best, bd = None, 1e9
            for i, (p, x, h) in enumerate(cand):
                if i in used: continue
                d = abs(x - last[r][0]) / max(last[r][1], 1)
                if d < bd: best, bd = i, d
            # 1コマで背丈の 0.35倍（しばらく見失ったあとは広げる）より動いていたら別人
            if best is not None and bd < 0.35 + 0.1 * lost[r] and 0.6 < cand[best][2] / last[r][1] < 1.6:
                p, x, h = cand[best]; used.add(best)
                K[r, t] = np.array(p['kp']); B[r, t] = p['box']; last[r] = (x, h); lost[r] = 0
            else:
                lost[r] = min(lost[r] + 1, 30)
    return K, B


def strike_form(me, opp, at, fps, pre=10, post=8):
    """1本の打突の「形の流れ」。frontend/src/lib/masterCompare.ts の strikeForm と同じ計算（10コマ/秒で19点×6項目）。
    me / opp: 関節番号 → [コマ, 2]（0〜1 の画面座標。見えないコマは NaN）"""
    def pt(J, j, t):
        if t < 0 or t >= len(J[j]): return None
        v = J[j][t]
        return None if np.isnan(v).any() else v
    def mid(J, a, b, t):
        p, q = pt(J, a, t), pt(J, b, t)
        if p is not None and q is not None: return (p + q) / 2
        return p if p is not None else q
    def angle(a, b, c):
        if a is None or b is None or c is None: return None
        v1, v2 = a - b, c - b
        m1, m2 = np.hypot(*v1), np.hypot(*v2)
        if m1 < 1e-6 or m2 < 1e-6: return None
        return float(np.degrees(np.arccos(np.clip(np.dot(v1, v2) / (m1 * m2), -1, 1))))
    facing = 0
    mh, oh = mid(me, 11, 12, at), mid(opp, 11, 12, at)
    if mh is not None and oh is not None: facing = float(np.sign(oh[0] - mh[0]))
    rows, hipx = [], []
    for k in range(-pre, post + 1):
        t = int(round(at + k * fps / 10.0))
        sh, hip = mid(me, 5, 6, t), mid(me, 11, 12, t)
        sc = float(np.hypot(*(sh - hip))) if sh is not None and hip is not None else 0
        if sh is None or hip is None or sc < 1e-3:
            rows.append([None] * 6); hipx.append(None); continue
        wr = mid(me, 9, 10, t)
        el = [x for x in (angle(pt(me, 5, t), pt(me, 7, t), pt(me, 9, t)), angle(pt(me, 6, t), pt(me, 8, t), pt(me, 10, t))) if x is not None]
        la, ra = pt(me, 15, t), pt(me, 16, t)
        ank = mid(me, 15, 16, t)
        rows.append([
            float((sh[1] - wr[1]) / sc) if wr is not None else None,
            float(np.mean(el)) if el else None,
            float(np.degrees(np.arctan2(sh[0] - hip[0], hip[1] - sh[1]))),
            float((ank[1] - hip[1]) / sc) if ank is not None else None,
            float(abs(la[0] - ra[0]) / sc) if la is not None and ra is not None else None,
            None])
        hipx.append(float(hip[0] / sc))
    if not facing:
        a, b = hipx[0], hipx[pre + 2]
        facing = (float(np.sign(b - a)) or 1.0) if a is not None and b is not None else 1.0
    x0 = next((v for v in hipx if v is not None), None)
    for row, hx in zip(rows, hipx):
        if row[2] is not None: row[2] *= facing
        row[5] = (hx - x0) * facing if hx is not None and x0 is not None else None
    if sum(1 for row in rows if row[0] is not None and row[2] is not None) < len(rows) * 0.6: return None
    return [[None if v is None else round(v, 3) for v in row] for row in rows]


def main():
    pose_json, frame_dir, seg_json, out_json = sys.argv[1:5]
    frames = json.load(open(pose_json))
    seg = json.load(open(seg_json, encoding='utf-8'))
    fps, t0, cx = seg['fps'], seg['t0'], seg['center_x']
    files = sorted(f for f in os.listdir(frame_dir) if f.endswith('.jpg'))
    K, B = pick_two(frames)
    T = K.shape[1]
    print('見失ったコマ: 左 %d / 右 %d（全 %d）' % (np.isnan(B[0, :, 0]).sum(), np.isnan(B[1, :, 0]).sum(), T))
    F = fps / 15.0                                   # ならす幅は秒で決めてある（15コマ/秒のときの値 × F）
    odd = lambda k: int(round(k * F)) // 2 * 2 + 1

    raw = K[..., :2].copy()
    raw[K[..., 2] < 0.35] = np.nan
    xy = np.stack([interp_nan(raw[r]) for r in (0, 1)])
    B = np.stack([interp_nan(B[r]) for r in (0, 1)])

    def mid(a, b):
        """左右の関節の中点。片方しか見えないコマは見えている方を使う"""
        with np.errstate(all='ignore'):
            m = np.nanmean(raw[:, :, [a, b]], axis=2)
        return np.stack([interp_nan(m[r]) for r in (0, 1)])
    sh, hip, wr, el = mid(5, 6), mid(11, 12), mid(9, 10), mid(7, 8)
    wr = np.stack([medfilt(wr[r], odd(3)) for r in (0, 1)])           # 1コマだけ手首を取り違えた所を落とす
    with np.errstate(all='ignore'):
        head = np.nanmean(raw[:, :, 0:5], axis=2)
    head = np.stack([interp_nan(head[r]) for r in (0, 1)])
    floor = medfilt(B[:, :, 3].T, odd(9)).T                          # 足もと（枠の下の辺）

    # 1メートルが何ピクセルか。人は低くなることはあっても高くはならないので、二人の高い方を使う
    shh = floor - sh[:, :, 1]
    s = smooth(medfilt(np.max(shh, axis=0), odd(15)), 4 * F) / SHOULDER_H
    ratio = [np.median(shh[r] / (s * SHOULDER_H)) for r in (0, 1)]    # 二人の背の違い → 同じ人形に合わせる
    print('scale px/m: min %.0f max %.0f / ratio L %.2f R %.2f' % (s.min(), s.max(), ratio[0], ratio[1]))

    def world(r, p, own=True):
        """画面の点 → 人形の世界（X: 右が＋、Z: 上）。体の中の位置は腰からの差を自分の縮尺で"""
        sp = s * (ratio[r] if own else 1)
        hx = (hip[r, :, 0] - cx) / s
        return np.stack([hx + (p[:, 0] - hip[r, :, 0]) / sp, (floor[r] - p[:, 1]) / sp], axis=1)

    # 木刀の向き。手首に対する傾き τ（＋で剣先が上がる向き）で考える。
    # 人の手首は −30°〜＋115° しか曲がらないので、その外の線は木刀ではない（相手の木刀・体の輪郭）。
    FACE = (1, -1)                                             # 左の人は右向き、右の人は左向き
    fore = wr - el
    fang = np.arctan2(-fore[..., 1], fore[..., 0])              # 前腕の向き（画面。上が＋）
    wrap = lambda x: (x + np.pi) % (2 * np.pi) - np.pi

    def allowed(r):
        tau = FACE[r] * wrap(sword.ANG[None, :] - fang[r][:, None])
        return np.where((tau > np.deg2rad(-30)) & (tau < np.deg2rad(115)), 1.0, 0.08)

    imgs = [os.path.join(frame_dir, f) for f in files]
    S = np.zeros((2, T, len(sword.ANG)), np.float32)
    Ls = [BLADE * s * ratio[r] for r in (0, 1)]
    hem = np.full((2, T, 2), np.nan)       # 袴のすそ（暗い所）の左右の端 → 前足・後ろ足の位置
    for t in range(T):
        mp = sword.edge_map(cv2.imread(imgs[t]))
        inner = mp[3]
        cxm = int((hip[0, t, 0] + hip[1, t, 0]) / 2)        # 二人が近いときは、真ん中で分ける
        for r in (0, 1):
            S[r, t] = sword.scores(*mp, wr[r, t], Ls[r][t])
            y1 = int(floor[r, t] - 0.02 * s[t]); y0 = int(floor[r, t] - 0.14 * s[t])
            x0 = int(max(B[r, t, 0] - 12, 0)); x1 = int(min(B[r, t, 2] + 12, inner.shape[1]))
            if r == 0: x1 = min(x1, cxm)
            else: x0 = max(x0, cxm)
            cols = np.where(inner[max(y0, 0):max(y1, 1), x0:x1].sum(0) > 0)[0]
            if len(cols) > 4: hem[r, t] = (x0 + cols.min(), x0 + cols.max())
    hem = np.stack([interp_nan(hem[r]) for r in (0, 1)])
    ang = np.zeros((2, T)); conf = np.zeros((2, T))
    for r in (0, 1): ang[r], conf[r] = sword.viterbi(S[r] * allowed(r))
    # 2回目: 相手の木刀（はっきり見えているコマ）を消してから探し直す
    base = [np.median(conf[r]) for r in (0, 1)]
    for t in range(T):
        todo = [r for r in (0, 1) if conf[1 - r, t] >= 0.6 * base[1 - r] and conf[1 - r, t] >= conf[r, t]]
        if not todo: continue
        mp = sword.edge_map(cv2.imread(imgs[t]))
        for r in todo:
            o = 1 - r
            blk = sword.line_mask(mp[0].shape, wr[o, t], ang[o, t], Ls[o][t])
            S[r, t] = sword.scores(*mp, wr[r, t], Ls[r][t], blk)
    for r in (0, 1): ang[r], conf[r] = sword.viterbi(S[r] * allowed(r))
    if os.environ.get('KIHON_DEBUG'):      # 確認用（元のコマに線を重ねて見るとき）。ふだんは書かない
        np.savez(out_json + '.debug.npz', ang=ang, conf=conf, wr=wr, el=el, s=s, hem=hem, floor=floor, ratio=np.array(ratio))

    out = {'version': 2, 'fps': fps, 'continuous': True,
           'source': '木刀による剣道基本技稽古法（横から撮った演武）の動きを数字にしたもの。画像・人物は入っていない',
           'units': 'メートル。X＝二人を結ぶ線（＋が掛かり手の側）、Z＝上。身長170cmの人形に合わせ直してある',
           'techniques': []}
    # まず全部のコマで作ってから、技ごとに切る（技のつなぎ目で動きが飛ばないように）
    roles = {}
    for r, role, f in ((1, 'kakarite', -1), (0, 'motodachi', 1)):
        H = world(r, hip[r]); N = world(r, sh[r]); E = world(r, head[r])
        G = world(r, wr[r]); EL = world(r, el[r])
        # 足: すその端から少し内側
        inset = 0.10
        hx = (hem[r] - cx) / s[:, None]
        lo_, hi_ = hx[:, 0] + inset, hx[:, 1] - inset
        front = hi_ if f > 0 else lo_
        back = lo_ if f > 0 else hi_
        # はっきり見えないコマ（振りの途中でぼやけた所）は、剣道の形からの見込みで埋める。
        # 見込み: 手首に対する剣先の上がり τ は、構えで約35°、振りかぶって腕が上を向くほど大きく（約80°）なる。
        # 見えたコマと見込みの差を前後からつないで足すので、見えた所とはなめらかにつながる。
        c = conf[r]
        phi = np.arcsin(np.clip(np.sin(fang[r]), -1, 1))            # 前腕が水平から上を向く角度
        prior = np.deg2rad(35) + np.deg2rad(45) * np.clip((phi - np.deg2rad(20)) / np.deg2rad(70), 0, 1)
        tau = f * wrap(ang[r] - fang[r])
        high = phi > np.deg2rad(45)                                 # 振りかぶっている間は、ぼやけるので厳しく見る
        cmed = smooth(medfilt(c, odd(45)), 10 * F)                  # その場面（引き・寄り）での普通の見え方
        bad = (c < np.where(high, 0.7, 0.45) * cmed) | (np.abs(tau - prior) > np.deg2rad(np.where(high, 40, 60)))
        res = tau - prior
        idx = np.arange(T); res[bad] = np.interp(idx[bad], idx[~bad], res[~bad])
        an = np.unwrap(fang[r] + f * (prior + res))
        # 足の上がり（踏み込み・送り足）: 足首の点が床からどれだけ上がったか。前にある方を前足とする
        A = [world(r, raw[r, :, j]) for j in (15, 16)]
        with np.errstate(all='ignore'):
            ax = np.stack([A[0][:, 0], A[1][:, 0]], 1); az = np.stack([A[0][:, 1], A[1][:, 1]], 1)
        fi = np.where(np.nan_to_num(ax[:, 0] * f, nan=-9) >= np.nan_to_num(ax[:, 1] * f, nan=-9), 0, 1)
        zf = az[np.arange(T), fi]; zb = az[np.arange(T), 1 - fi]
        base = np.nanpercentile(az, 10)
        lift_f = np.clip(interp_nan(zf) - base, 0, 0.3); lift_b = np.clip(interp_nan(zb) - base, 0, 0.3)
        roles[role] = {
            'lift_front': smooth(medfilt(lift_f, odd(5)), 1.2 * F), 'lift_back': smooth(medfilt(lift_b, odd(5)), 1.2 * F),
            'hip': smooth(medfilt(H, odd(3)), 1.6 * F), 'neck': smooth(medfilt(N, odd(3)), 1.6 * F), 'head': smooth(medfilt(E, odd(3)), 2.0 * F),
            'grip': smooth(G, 0.7 * F), 'elbow': smooth(medfilt(EL, odd(3)), 1.2 * F),
            'foot_front': smooth(medfilt(front, odd(5)), 1.5 * F), 'foot_back': smooth(medfilt(back, odd(5)), 1.5 * F),
            'sword': smooth(an, 0.6 * F), 'sword_seen': (~bad).astype(int),
        }
    for tq in seg['techniques']:
        a, b = int(round((tq['start'] - t0) * fps)), int(round((tq['end'] - t0) * fps)) - 1
        a, b = max(a, 0), min(b, T - 1)
        sl = slice(a, b + 1)
        tech = {'id': tq['id'], 'name': tq['name'], 'sidestep': bool(tq.get('sidestep')), 'strikes': []}
        for role, m in roles.items():
            tech[role] = {k: (np.round(np.asarray(v, float)[sl], 3).tolist() if k != 'sword_seen' else np.asarray(v)[sl].astype(int).tolist())
                          for k, v in m.items()}
        # 打突のコマ: 目安の時刻のまわりで、手元がいちばん相手に近づいたコマ
        for st in tq.get('strikes', []):
            m = roles[st['role']]; f = -1 if st['role'] == 'kakarite' else 1
            c0 = int(round((st['near'] - t0) * fps)); w = int(round(st.get('window', 0.5) * fps))
            lo, hi = max(c0 - w, a), min(c0 + w, b)
            reach = (m['grip'][lo:hi + 1, 0] - m['hip'][lo:hi + 1, 0]) * f      # 手元の前への伸び
            fr = lo + int(np.argmax(reach)) - a
            tech['strikes'].append({'role': st['role'], 'part': st['part'], 'frame': fr, 'sec': round(fr / fps, 2),
                                    'lands': st.get('lands', True), **({'note': st['note']} if st.get('note') else {}),
                                    **({'stop_m': st['stop_m']} if st.get('stop_m') else {})})
        out['techniques'].append(tech)
        print(tq['id'], len(tech['kakarite']['hip']), 'コマ', [(x['role'][:1], x['part'], x['frame']) for x in tech['strikes']])
    # アプリ用のお手本（実際の人の打突と比べる型）。frontend/src/lib/masterCompare.ts の strikeForm と同じ量を、
    # 掛かり手の打突ごとに作る。カメラのズームを取り除いた世界の座標を、動かない 640×360 のカメラで撮り直した形にする。
    tpl = {'version': 1, 'source': out['source'], 'fps': 10, 'pre': 10, 'post': 8,
           'keys': ['wristUp', 'elbow', 'lean', 'hipH', 'stance', 'advance'], 'strikes': []}
    virt = {}
    for r in (0, 1):
        J = {}
        for j in (5, 6, 7, 8, 9, 10, 11, 12, 15, 16):
            w = world(r, raw[r, :, j])                          # 見えないコマは NaN のまま
            J[j] = np.stack([(320 + 100 * w[:, 0]) / 640, (300 - 100 * w[:, 1]) / 360], axis=1)
        virt[r] = J
    PART_JP = {'men': '面', 'kote': '小手', 'dou': '胴', 'tsuki': '突き'}
    for tq, tech in zip(seg['techniques'], out['techniques']):
        a = max(int(round((tq['start'] - t0) * fps)), 0)
        n_of = {}
        for st in tech['strikes']:
            if st['role'] != 'kakarite': continue
            at = a + st['frame']
            form = strike_form(virt[1], virt[0], at, fps)
            if form is None: print('  型を作れなかった打突:', tq['id'], st['part']); continue
            n_of[st['part']] = n_of.get(st['part'], 0) + 1
            tpl['strikes'].append({'id': '%s_%s' % (tq['id'], st['part']), 'kihon': tq['id'], 'name': tq['name'],
                                   'part': st['part'], 'partJp': PART_JP[st['part']], 'sec': st['sec'], 'form': form})
    json.dump(tpl, open(os.path.splitext(out_json)[0] + '_template.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('お手本の型', len(tpl['strikes']), '本')
    json.dump(out, open(out_json, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('wrote', out_json, os.path.getsize(out_json) // 1024, 'KB')


if __name__ == '__main__':
    main()
