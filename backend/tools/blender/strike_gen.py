"""打突の動きを「作る」。打つ部位・打ち方・振りかぶり・速さ・間合い・足さばきを毎回決めて、二人の動きを組み立てる。

出力は kihon_motion.json と同じ形（build_kihon.py がそのまま読む）。1つの「技」= 1回の打突のやりとり（2〜3.5秒）。
答えは作った時点で決まっている（打った人・部位・当たった瞬間のコマ・技の名前）。
竹刀の先を相手の部位に正確に当てるのは build_kihon.py（打つ瞬間の前後で木刀の向きと手元を寄せる）。

    python strike_gen.py <出力.json> [技の数=300] [乱数の種=0]

部位（part）: men 正面 / men_r 相手の右面 / men_l 相手の左面 / kote 小手 / dou 右胴 / dou_l 逆胴 / tsuki 突き
打ち方（kind）:
    shikake  一足一刀から踏み込んで打つ（振りかぶり大／小、速さいろいろ）
    debana   相手が出ようとした所へ打つ（相手が少し前へ出る）
    hiki     近い間合い（つばぜり合い）から下がりながら打つ（面・小手・胴）
    nuki     相手の面を右ななめ前へ抜けて胴（相手の面は空を切る）
    kaeshi   相手の面を受けて返して胴
座標: X＝二人を結ぶ線（掛かり手は +X 側で −X を向く）、Z＝上。長さはメートル、角度はラジアン（木刀の向き、X-Z 面）。
"""
import json
import math
import random
import sys

FPS = 30.0
PARTS = ['men', 'men_r', 'men_l', 'kote', 'dou', 'dou_l', 'tsuki']
PART_W = {'men': 3, 'men_r': 1, 'men_l': 1, 'kote': 3, 'dou': 3, 'dou_l': 1, 'tsuki': 1.5}
PART_NAME = {'men': '面', 'men_r': '右面', 'men_l': '左面', 'kote': '小手', 'dou': '胴', 'dou_l': '逆胴', 'tsuki': '突き'}
KIND_NAME = {'shikake': '', 'debana': '出ばな', 'hiki': '引き', 'nuki': '面抜き', 'kaeshi': '面返し'}


def ease(a, b, u):
    u = max(0.0, min(1.0, u))
    u = u * u * u * (u * (u * 6 - 15) + 10)            # 速さが滑らかに変わる補間（始めと終わりで加速度も0）
    return a + (b - a) * u


class Track:
    """時刻つきの値（数か、数の並び）を、コマごとに滑らかにつなぐ"""

    def __init__(self, v0):
        self.keys = [(0.0, v0)]

    def to(self, t, v):
        self.keys.append((t, v)); return self

    def hold(self, t):
        self.keys.append((t, self.keys[-1][1])); return self

    def at(self, t):
        ks = sorted(self.keys, key=lambda k: k[0])
        if t <= ks[0][0]: return ks[0][1]
        for (t0, a), (t1, b) in zip(ks, ks[1:]):
            if t0 <= t <= t1:
                u = (t - t0) / max(1e-6, t1 - t0)
                if isinstance(a, (list, tuple)): return [ease(x, y, u) for x, y in zip(a, b)]
                return ease(a, b, u)
        return ks[-1][1]


def sword_angle(f, elev):
    """向き f（+1 で +X を向く）の人の、水平からの上げ角 elev の木刀の角度（X-Z 面）"""
    return math.atan2(math.sin(elev), f * math.cos(elev))


def person(f, x0, R):
    """1人分の動きの材料（前へ＝ f の向き）。R は乱数"""
    stance = R.uniform(0.33, 0.45)                       # 足の前後の開き
    return dict(
        f=f,
        hip=Track(x0), hipz=Track(R.uniform(0.9, 0.96)), lean=Track(R.uniform(-0.01, 0.03)),
        gx=Track(R.uniform(0.30, 0.38)), gz=Track(R.uniform(1.0, 1.08)),     # 手元（腰からの前への出、高さ）
        elev=Track(math.radians(R.uniform(8, 20))),                            # 木刀の上げ角
        ff=Track(stance * 0.45), fb=Track(-stance * 0.55),                     # 前足・後ろ足（腰から）
        lf=Track(0.0), lb=Track(0.0), stance=stance,
    )


def sample(P, t):
    f = P['f']
    hx, hz, lean = P['hip'].at(t), P['hipz'].at(t), P['lean'].at(t)
    gx, gz, e = P['gx'].at(t), P['gz'].at(t), P['elev'].at(t)
    nx, nz = hx + f * lean * 0.5 + f * 0.02, hz + 0.5
    grip = [hx + f * gx, gz]
    sh = [nx, nz - 0.05]
    elbow = [(sh[0] + grip[0]) / 2 + f * 0.02, (sh[1] + grip[1]) / 2 - 0.09]
    return dict(hip=[hx, hz], neck=[nx, nz], head=[nx + f * 0.01, nz + 0.21], grip=grip, elbow=elbow,
                foot_front=hx + f * P['ff'].at(t), foot_back=hx + f * P['fb'].at(t),
                lift_front=max(0.0, P['lf'].at(t)), lift_back=max(0.0, P['lb'].at(t)), sword=sword_angle(f, e), sword_seen=1)


CONTACT = {   # 当たる瞬間の手元（腰からの前への出、高さ）と木刀の上げ角（度）。build_kihon が最後に部位へ寄せる
    'men': (0.50, 1.32, 8), 'men_r': (0.48, 1.30, 5), 'men_l': (0.48, 1.30, 5),
    'kote': (0.46, 1.10, 2), 'dou': (0.32, 1.02, -22), 'dou_l': (0.32, 1.02, -22), 'tsuki': (0.62, 1.10, 8),
}


def strike(P, R, ts, part, big, speed, lunge, retreat=False, follow=True):
    """P が時刻 ts から part を打つ。当たる時刻を返す。lunge: 腰が前へ出る量（retreat なら下がる量）"""
    f = P['f']
    tf = R.uniform(0.16, 0.34) / speed * (1.25 if big else 0.85)        # 振りかぶり
    td = R.uniform(0.09, 0.16) / speed                                   # 振り下ろし
    tc = ts + tf + td
    hx0 = P['hip'].at(ts)
    gx, gz, ce = CONTACT[part]
    gx += R.uniform(-0.05, 0.05); gz += R.uniform(-0.05, 0.05); ce += R.uniform(-8, 8)
    # 手元と木刀: 構え → 振りかぶり → 当たる → 残心（構えへ戻る）
    if part == 'tsuki':
        up_gx, up_gz, up_e = P['gx'].at(ts) - 0.05, P['gz'].at(ts) + 0.03, R.uniform(10, 18)
    elif big:
        up_gx, up_gz, up_e = R.uniform(0.05, 0.16), R.uniform(1.55, 1.75), R.uniform(95, 135)
    else:
        up_gx, up_gz, up_e = R.uniform(0.18, 0.28), R.uniform(1.22, 1.38), R.uniform(40, 75)
    for k, v0 in (('gx', up_gx), ('gz', up_gz)):
        P[k].hold(ts).to(ts + tf, v0)
    P['elev'].hold(ts).to(ts + tf, math.radians(up_e))
    P['gx'].to(tc, gx); P['gz'].to(tc, gz); P['elev'].to(tc, math.radians(ce))
    back = tc + R.uniform(0.35, 0.7)
    P['gx'].to(back, R.uniform(0.30, 0.38)); P['gz'].to(back, R.uniform(1.02, 1.12)); P['elev'].to(back, math.radians(R.uniform(10, 25)))
    # 体: 腰が前へ（引き技は後ろへ）。前足の踏み込み、後ろ足の引きつけ
    d = -lunge if retreat else lunge
    t_mid = ts + tf * 0.4
    P['hip'].hold(t_mid).to(tc + 0.05, hx0 + f * d)
    P['hipz'].hold(t_mid).to(tc, P['hipz'].at(ts) - R.uniform(0.0, 0.05)).to(tc + 0.3, P['hipz'].at(ts))
    P['lean'].hold(ts).to(tc, R.uniform(0.02, 0.08)).to(tc + 0.4, R.uniform(-0.01, 0.03))
    if not retreat:
        P['ff'].hold(t_mid).to(tc - 0.02, P['stance'] * 0.45 + 0.12)          # 前足を先に出す
        P['ff'].to(tc + 0.25, P['stance'] * 0.45)
        P['fb'].hold(tc).to(tc + 0.22, -P['stance'] * 0.55 + 0.1).to(tc + 0.4, -P['stance'] * 0.55)   # 後ろ足の引きつけ
        P['lf'].hold(t_mid).to((t_mid + tc) / 2, R.uniform(0.06, 0.14)).to(tc, 0.0)            # 踏み込みで前足が浮く
    else:
        P['fb'].hold(ts).to(tc - 0.05, -P['stance'] * 0.55 - 0.12).to(tc + 0.3, -P['stance'] * 0.55)
        P['lb'].hold(ts).to(tc - 0.15, R.uniform(0.04, 0.09)).to(tc, 0.0)
    if follow and not retreat:                                                   # 打った後、相手の横を抜ける／前へ送る
        P['hip'].to(tc + R.uniform(0.4, 0.7), hx0 + f * (d + R.uniform(0.25, 0.9)))
    return tc


def gen_one(i, R):
    part = R.choices(PARTS, [PART_W[p] for p in PARTS])[0]
    if part in ('dou', 'dou_l'):
        kind = R.choices(['shikake', 'hiki', 'nuki', 'kaeshi'], [3, 2, 2, 2])[0] if part == 'dou' else R.choice(['shikake', 'hiki'])
    elif part == 'tsuki':
        kind = 'shikake'
    elif part == 'kote':
        kind = R.choices(['shikake', 'debana', 'hiki'], [3, 2, 1.5])[0]
    else:
        kind = R.choices(['shikake', 'debana', 'hiki'], [4, 1.5, 1.5])[0]
    speed = R.uniform(0.75, 1.6)
    big = R.random() < (0.35 if kind in ('shikake',) else 0.15)
    # 二人の立ち位置（腰と腰の間）。一足一刀 1.9〜2.4m、つばぜり合い 0.55〜0.75m
    gap = R.uniform(0.55, 0.75) if kind == 'hiki' else R.uniform(1.9, 2.4)
    K = person(-1, gap / 2, R)                       # 掛かり手（+X 側、−X を向く）
    M = person(+1, -gap / 2, R)                      # 元立ち
    if kind == 'hiki':                               # つばぜり合い: 手元を高く寄せる
        for P in (K, M):
            P['gx'].to(0.0, 0.22); P['gz'].to(0.0, 1.18); P['elev'].to(0.0, math.radians(70))
    T0 = R.uniform(0.6, 1.2)
    strikes = []
    reach_need = {'men': 1.45, 'men_r': 1.45, 'men_l': 1.45, 'kote': 1.25, 'dou': 0.95, 'dou_l': 0.95, 'tsuki': 1.55}[part]
    sidestep = False
    if kind in ('shikake', 'debana'):
        if kind == 'debana':                         # 元立ちが出ようとする（少し前へ、手元が上がりかける）
            M['hip'].hold(T0 - 0.15).to(T0 + 0.35, -gap / 2 + 0.25)
            M['gz'].hold(T0 - 0.1).to(T0 + 0.2, 1.15)
        lunge = max(0.15, gap - reach_need - (0.25 if kind == 'debana' else 0) + R.uniform(-0.1, 0.15))
        tc = strike(K, R, T0, part, big, speed, lunge)
        strikes.append(dict(role='kakarite', part=part, t=tc, lands=True))
        M['hip'].hold(tc).to(tc + 0.5, M['hip'].at(tc) - R.uniform(0.0, 0.2))      # 打たれたあと少し下がる
    elif kind == 'hiki':
        tc = strike(K, R, T0, part, big=False, speed=speed, lunge=R.uniform(0.5, 0.9), retreat=True)
        strikes.append(dict(role='kakarite', part=part, t=tc, lands=True))
    else:                                            # 抜き胴・返し胴: 元立ちが面を打ち、掛かり手が胴を打つ
        tm = strike(M, R, T0, 'men', big=R.random() < 0.3, speed=R.uniform(0.8, 1.3), lunge=max(0.3, gap - 1.45))
        strikes.append(dict(role='motodachi', part='men', t=tm, lands=False))
        if kind == 'kaeshi':                         # 受ける: 手元を上げて相手の竹刀を受け、すぐ返す
            K['gz'].hold(tm - 0.25).to(tm - 0.02, 1.35); K['elev'].hold(tm - 0.25).to(tm - 0.02, math.radians(60))
        tc = strike(K, R, tm - (0.22 if kind == 'nuki' else 0.05), part, big=False, speed=speed * 1.2, lunge=R.uniform(0.4, 0.8))
        strikes.append(dict(role='kakarite', part=part, t=tc, lands=True))
        sidestep = True
    if part in ('dou', 'dou_l') and kind != 'hiki':
        sidestep = True                              # 胴は相手の横へ抜けながら打つ（まっすぐ踏み込むと体がぶつかる）
    end = max(s['t'] for s in strikes) + R.uniform(0.8, 1.3)
    n = int(end * FPS) + 1
    out = {'kakarite': {}, 'motodachi': {}}
    for role, P in (('kakarite', K), ('motodachi', M)):
        rows = [sample(P, k / FPS) for k in range(n)]
        out[role] = {key: [r[key] for r in rows] for key in rows[0]}
    name = KIND_NAME[kind] + ('胴' if kind in ('nuki', 'kaeshi') and part == 'dou' else PART_NAME[part])
    return dict(id='gen%05d' % i, name=name, kind=kind, part=part, speed=round(speed, 2), big=big, sidestep=sidestep,
                strikes=[dict(role=s['role'], part=s['part'], frame=int(round(s['t'] * FPS)), sec=round(s['t'], 3), lands=s['lands'])
                         for s in strikes], **out)


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else 'gen_motion.json'
    n = int(sys.argv[2]) if len(sys.argv) > 2 else 300
    seed = int(sys.argv[3]) if len(sys.argv) > 3 else 0
    R = random.Random(seed)
    techs = [gen_one(seed * 100000 + i, R) for i in range(n)]
    json.dump({'version': 1, 'fps': FPS, 'continuous': False, 'source': '作った打突（strike_gen.py）', 'techniques': techs},
              open(out, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    from collections import Counter
    print('技 %d: 部位 %s / 打ち方 %s' % (n, dict(Counter(t['part'] for t in techs)), dict(Counter(t['kind'] for t in techs))))


if __name__ == '__main__':
    main()
