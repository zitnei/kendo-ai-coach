"""追跡の頑健性を測る。入力がわずかに変わったとき、結果がどれだけ揺れるか。

姿勢推定を上位モデルに替えたら、検出は良くなったのに追跡の解析範囲が
715コマ→115コマに崩れた。原因は起点(seed)の選び方が姿勢の確信度に
直結していて、確信度がわずかに変わると起点が入れ替わり、そこから辿る
軌跡が別物になること。

「良い入力を入れたら悪い出力が出る」系は、精度を上げようとするたびに
足をすくわれる。まず、揺れの大きさを数値で持つ。

    py -3 check_stability.py [試行回数]

各試行で確信度に小さな雑音を加え、解析範囲・取得コマ数がどれだけ
ばらつくかを見る。安定していれば、どの試行でもほぼ同じ数字になるはず。
"""
import os, pickle, random, sys

HERE = os.path.dirname(os.path.abspath(__file__))
BACKEND = os.path.dirname(HERE)
sys.path.insert(0, BACKEND)
sys.stdout.reconfigure(encoding='utf-8')

import numpy as np
import tracking as T

PKL = os.path.join(os.environ.get('KENDO_WORK', r'C:\kendo-temp'), 'det_match.pkl')
N = int(sys.argv[1]) if len(sys.argv) > 1 else 6
NOISE = 0.02          # 確信度に加える雑音の大きさ
# 関節座標に加える雑音（画面の幅を1としたときの大きさ）。
# 上位モデルへの差し替えで実際に動く量より小さくしてある。
JOINT_NOISE = float(os.environ.get('JOINT_NOISE', '0.002'))
MODE = os.environ.get('STAB_MODE', 'kconf')   # kconf / joints


def run(per_frame, max_move):
    for f in per_frame:
        for q in f:
            q.pop('_pm', None)
    assign, summ, merged = T.run_tracking(per_frame, max_court_move=max_move)
    ia, ib, _ = T.select_player_pair(summ, assign)
    if ia is None:
        return None
    frames, info = T.emit_frames(assign, ia, ib, max_court_move=max_move)
    mp = info.get('multipass') or {}
    rng = mp.get('analysis_range')
    span = (rng[1] - rng[0] + 1) if rng else 0
    got = [0, 0]
    for fr in frames:
        st = fr.get('status') or []
        for i in range(2):
            if i < len(st) and st[i] == 'tracked':
                got[i] += 1
    return {'pair': (ia, ib), 'span': span, 'tracked_a': got[0], 'tracked_b': got[1],
            'cov_a': mp.get('coverage_a'), 'cov_b': mp.get('coverage_b')}


def main():
    base = pickle.load(open(PKL, 'rb'))
    max_move = base['max_move']

    print('雑音なし（基準）')
    ref = run([[dict(q) for q in f] for f in base['per_frame']], max_move)
    print('  ペア %s / 解析範囲 %d コマ / 取得 選手1=%d 選手2=%d\n'
          % (ref['pair'], ref['span'], ref['tracked_a'], ref['tracked_b']))

    if MODE == 'kconf':
        print('確信度に ±%.2f の雑音を加えた %d 回の試行' % (NOISE, N))
    else:
        print('関節座標に ±%.4f（画面幅比）の雑音を加えた %d 回の試行' % (JOINT_NOISE, N))
    print('  試行 | ペア        | 解析範囲 | 取得1 | 取得2')
    print('  ' + '-' * 50)
    rows = []
    for t in range(N):
        rnd = random.Random(1000 + t)
        pf = []
        for f in base['per_frame']:
            nf = []
            for q in f:
                d = dict(q)
                if MODE == 'kconf':
                    d['kconf'] = max(0.0, min(1.0, d.get('kconf', 0) + rnd.uniform(-NOISE, NOISE)))
                else:
                    j = {}
                    for k, v in (d.get('joints') or {}).items():
                        if isinstance(v, dict) and 'x' in v:
                            j[k] = {**v,
                                    'x': v['x'] + rnd.uniform(-JOINT_NOISE, JOINT_NOISE),
                                    'y': v['y'] + rnd.uniform(-JOINT_NOISE, JOINT_NOISE)}
                        else:
                            j[k] = v
                    d['joints'] = j
                nf.append(d)
            pf.append(nf)
        r = run(pf, max_move)
        if r is None:
            print('  %4d | ペアが選べない' % (t + 1))
            continue
        rows.append(r)
        print('  %4d | %-11s | %8d | %5d | %5d'
              % (t + 1, str(r['pair']), r['span'], r['tracked_a'], r['tracked_b']))

    if not rows:
        return
    spans = np.array([r['span'] for r in rows])
    ta = np.array([r['tracked_a'] for r in rows])
    tb = np.array([r['tracked_b'] for r in rows])
    pairs = set(r['pair'] for r in rows)
    print('\n  揺れの大きさ')
    print('    解析範囲  最小 %d / 最大 %d / ばらつき %.0f コマ' % (spans.min(), spans.max(), spans.std()))
    print('    取得(選手1) 最小 %d / 最大 %d / ばらつき %.0f' % (ta.min(), ta.max(), ta.std()))
    print('    取得(選手2) 最小 %d / 最大 %d / ばらつき %.0f' % (tb.min(), tb.max(), tb.std()))
    print('    選ばれたペアの種類 %d 通り %s' % (len(pairs), pairs))
    worst = spans.max() - spans.min()
    print('\n  判定: 解析範囲が最大 %d コマ（%.0f%%）ぶれる → %s'
          % (worst, worst / max(1, ref['span']) * 100,
             '頑健' if worst <= ref['span'] * 0.1 else '不安定。直す必要がある'))


if __name__ == '__main__':
    main()
