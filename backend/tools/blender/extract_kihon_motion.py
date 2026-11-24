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
    """コマごとに、大きく写っている2人を「左の人・右の人」に分ける"""
    T = len(frames)
    K = np.full((2, T, 17, 3), np.nan); B = np.full((2, T, 4), np.nan)
    for t, people in enumerate(frames):
        ps = sorted(people, key=lambda p: -(p['box'][3] - p['box'][1]))[:2]
        if len(ps) < 2: continue
        ps = sorted(ps, key=lambda p: (p['box'][0] + p['box'][2]) / 2)
        for r in (0, 1):
            K[r, t] = np.array(ps[r]['kp']); B[r, t] = ps[r]['box']
    return K, B


def main():
    pose_json, frame_dir, seg_json, out_json = sys.argv[1:5]
    frames = json.load(open(pose_json))
    seg = json.load(open(seg_json, encoding='utf-8'))
    fps, t0, cx = seg['fps'], seg['t0'], seg['center_x']
    files = sorted(f for f in os.listdir(frame_dir) if f.endswith('.jpg'))
    K, B = pick_two(frames)
    T = K.shape[1]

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
    wr = np.stack([medfilt(wr[r], 3) for r in (0, 1)])           # 1コマだけ手首を取り違えた所を落とす
    with np.errstate(all='ignore'):
        head = np.nanmean(raw[:, :, 0:5], axis=2)
    head = np.stack([interp_nan(head[r]) for r in (0, 1)])
    floor = medfilt(B[:, :, 3].T, 9).T                          # 足もと（枠の下の辺）

    # 1メートルが何ピクセルか。人は低くなることはあっても高くはならないので、二人の高い方を使う
    shh = floor - sh[:, :, 1]
    s = smooth(medfilt(np.max(shh, axis=0), 15), 4) / SHOULDER_H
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

    out = {'version': 1, 'fps': fps,
           'source': '木刀による剣道基本技稽古法（横から撮った演武）の動きを数字にしたもの。画像・人物は入っていない',
           'units': 'メートル。X＝二人を結ぶ線（＋が掛かり手の側）、Z＝上。身長170cmの人形に合わせ直してある',
           'techniques': []}
    for tq in seg['techniques']:
        a, b = int(round((tq['start'] - t0) * fps)), int(round((tq['end'] - t0) * fps))
        a, b = max(a, 0), min(b, T - 1)
        sl = slice(a, b + 1)
        x0 = None
        roles = {}
        for r, role, f in ((1, 'kakarite', -1), (0, 'motodachi', 1)):
            H = world(r, hip[r])[sl]; N = world(r, sh[r])[sl]; E = world(r, head[r])[sl]
            G = world(r, wr[r])[sl]; EL = world(r, el[r])[sl]
            # 足: すその端から少し内側。足首の点も見えていれば、その外側は使わない
            inset = 0.10
            hx = (hem[r] - cx) / s[:, None]
            lo_, hi_ = hx[sl, 0] + inset, hx[sl, 1] - inset
            front = hi_ if f > 0 else lo_
            back = lo_ if f > 0 else hi_
            # 木刀の角度は、信用できないコマ（振りの途中でぼやけた所）を前後からつなぐ
            # はっきり見えないコマ（振りの途中でぼやけた所）は、剣道の形からの見込みで埋める。
            # 見込み: 手首に対する剣先の上がり τ は、構えで約35°、振りかぶって腕が上を向くほど大きく（約80°）なる。
            # 見えたコマと見込みの差を前後からつないで足すので、見えた所とはなめらかにつながる。
            c = conf[r, sl]
            phi = np.arcsin(np.clip(np.sin(fang[r, sl]), -1, 1))            # 前腕が水平から上を向く角度
            prior = np.deg2rad(35) + np.deg2rad(45) * np.clip((phi - np.deg2rad(20)) / np.deg2rad(70), 0, 1)
            tau = f * wrap(ang[r, sl] - fang[r, sl])
            high = phi > np.deg2rad(45)                                     # 振りかぶっている間は、ぼやけるので厳しく見る
            bad = (c < np.where(high, 0.7, 0.45) * np.median(c)) | (np.abs(tau - prior) > np.deg2rad(np.where(high, 40, 60)))
            res = tau - prior
            if bad.sum() < len(tau) - 2:
                idx = np.arange(len(tau)); res[bad] = np.interp(idx[bad], idx[~bad], res[~bad])
            an = np.unwrap(fang[r, sl] + f * (prior + res))
            roles[role] = {
                'hip': smooth(H, 1.6), 'neck': smooth(N, 1.6), 'head': smooth(E, 2.0),
                'grip': smooth(G, 0.8), 'elbow': smooth(EL, 1.2),
                'foot_front': smooth(medfilt(front, 5), 1.5), 'foot_back': smooth(medfilt(back, 5), 1.5),
                'sword': smooth(an, 0.7), 'sword_seen': (~bad).astype(int),
            }
        # 真ん中を原点にする
        x0 = (roles['kakarite']['hip'][0, 0] + roles['motodachi']['hip'][0, 0]) / 2
        tech = {'id': tq['id'], 'name': tq['name'], 'sidestep': bool(tq.get('sidestep')), 'strikes': []}
        for role, m in roles.items():
            o = {}
            for k, v in m.items():
                v = np.array(v, float)
                if k in ('hip', 'neck', 'head', 'grip', 'elbow'): v[:, 0] -= x0
                if k in ('foot_front', 'foot_back'): v = v - x0
                o[k] = np.round(v, 3).tolist() if k != 'sword_seen' else v.astype(int).tolist()
            tech[role] = o
        # 打突のコマ: 目安の時刻のまわりで、手元がいちばん相手に近づいたコマ
        for st in tq.get('strikes', []):
            m = roles[st['role']]; f = -1 if st['role'] == 'kakarite' else 1
            c = int(round((st['near'] - tq['start']) * fps)); w = int(round(st.get('window', 0.5) * fps))
            lo, hi = max(c - w, 0), min(c + w, len(m['grip']) - 1)
            reach = (m['grip'][lo:hi + 1, 0] - m['hip'][lo:hi + 1, 0]) * f      # 手元の前への伸び
            fr = lo + int(np.argmax(reach))
            tech['strikes'].append({'role': st['role'], 'part': st['part'], 'frame': fr, 'sec': round(fr / fps, 2)})
        out['techniques'].append(tech)
        print(tq['id'], len(tech['kakarite']['hip']), 'コマ', [(x['role'][:1], x['part'], x['frame']) for x in tech['strikes']])
    json.dump(out, open(out_json, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('wrote', out_json, os.path.getsize(out_json) // 1024, 'KB')


if __name__ == '__main__':
    main()
