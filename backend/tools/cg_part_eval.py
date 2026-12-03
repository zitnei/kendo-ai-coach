"""打った部位（面・小手・胴・突き）の見分けを、CG で学んで本物で測る。

表は frontend/scripts/part_dataset.mjs が作る（打突1本＝1行、part と特徴）。打った瞬間は正解の時刻を使う
（「打った瞬間を見つける」問題とは分けて、「どの技か」だけを測る）。

    py -3 cg_part_eval.py --cg <CGの表.jsonl> [--kihon <本物の演武の表>] [--match <本物の試合の表>]

比べるもの:
    いつも「面」と答える（いちばん多い答え） / CG だけで学ぶ / 本物の試合だけで学ぶ（試合ごとに学びに使わず採点） / CG＋本物の試合
"""
import json
import os
import sys
from collections import Counter

import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier

sys.stdout.reconfigure(encoding='utf-8')
PARTS = ['men', 'kote', 'dou', 'tsuki']
JP = {'men': '面', 'kote': '小手', 'dou': '胴', 'tsuki': '突き'}


def arg(name):
    return sys.argv[sys.argv.index(name) + 1] if name in sys.argv else None


def load(p):
    return [json.loads(l) for l in open(p, encoding='utf-8') if l.strip()]


def XY(rows):
    return np.array([r['f'] for r in rows], float), np.array([PARTS.index(r['part']) for r in rows], int)


def model():
    return HistGradientBoostingClassifier(max_depth=3, learning_rate=0.05, max_iter=300, min_samples_leaf=8,
                                          l2_regularization=1.0, class_weight='balanced', random_state=0)


def fit_predict(train, test):
    X, y = XY(train)
    m = model().fit(X, y)
    pr = m.predict(XY(test)[0])
    return [PARTS[i] for i in pr]


def report(title, rows, pred):
    truth = [r['part'] for r in rows]
    acc = sum(a == b for a, b in zip(truth, pred)) / max(1, len(rows))
    print('\n== %s: 正しい %d%%（%d本中 %d本）' % (title, round(100 * acc), len(rows), sum(a == b for a, b in zip(truth, pred))))
    present = [p for p in PARTS if p in truth or p in pred]
    print('   正解＼答え ' + ''.join('%6s' % JP[p] for p in present))
    for t in present:
        if t not in truth: continue
        print('   %-8s ' % JP[t] + ''.join('%7d' % sum(1 for a, b in zip(truth, pred) if a == t and b == p) for p in present))


def main():
    cg = load(arg('--cg'))
    print('CG: %d本 %s' % (len(cg), dict(Counter(r['part'] for r in cg))))
    for name in ('--kihon', '--match'):
        if not arg(name): continue
        real = load(arg(name))
        label = '本物の演武' if name == '--kihon' else '本物の試合'
        print('\n######## %s %d本 %s' % (label, len(real), dict(Counter(r['part'] for r in real))))
        report('いつも「面」と答える', real, ['men'] * len(real))
        if name == '--kihon':
            # CG の動きはこの演武から作ったので、技を2組に分け、学びに使っていない組で採点する
            seg = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'blender', 'kihon_segments.json'), encoding='utf-8'))
            def kihon_of(t):
                return next((x['id'] for x in seg['techniques'] if x['start'] - seg['t0'] <= t < x['end'] - seg['t0']), None)
            A = {'kihon1', 'kihon2', 'kihon3', 'kihon4', 'kihon5'}
            pred = [None] * len(real)
            for test in (A, None):
                te_set = A if test else {'kihon%d' % i for i in range(1, 10)} - A
                tr = [r for r in cg if r.get('kihon') not in te_set]
                idx = [i for i, r in enumerate(real) if kihon_of(r['t']) in te_set]
                if idx and tr:
                    for i, p in zip(idx, fit_predict(tr, [real[i] for i in idx])): pred[i] = p
            keep = [i for i, p in enumerate(pred) if p]
            report('CG だけで学ぶ（学びに使っていない技で採点）', [real[i] for i in keep], [pred[i] for i in keep])
        else:
            report('CG だけで学ぶ', real, fit_predict(cg, real))
        if name == '--match':
            vids = sorted({r['video'] for r in real})
            pr_real, pr_both = [None] * len(real), [None] * len(real)
            for v in vids:
                tr = [r for r in real if r['video'] != v]
                idx = [i for i, r in enumerate(real) if r['video'] == v]
                te = [real[i] for i in idx]
                for i, p in zip(idx, fit_predict(tr, te)): pr_real[i] = p
                for i, p in zip(idx, fit_predict(tr + cg, te)): pr_both[i] = p
            report('本物の試合だけで学ぶ（試合ごとに、その試合を学びに使わず採点）', real, pr_real)
            report('CG ＋ 本物の試合で学ぶ（同じく）', real, pr_both)


if __name__ == '__main__':
    main()
