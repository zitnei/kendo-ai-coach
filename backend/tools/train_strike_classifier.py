"""打突の候補が「本物の打突か」を見分ける判定を、人が付けた正解の印で学ぶ。

入力は frontend/scripts/strike_dataset.mjs が作る表（候補1つ＝1行、特徴と y=本物か）。

    py -3 train_strike_classifier.py <strike_dataset.jsonl> [--export <出力.json>]

測り方: 動画ごとに「その動画を学びに使わず、ほかの動画で学んで、その動画で採点」（会場が変わっても通用するか）。
出すもの: しきい値ごとの「出したもののうち本物（正しさ）」と「正解のうち見つけた割合（取りこぼしの無さ）」。
    取りこぼしの無さの分母は、候補で拾えなかった印も含めた「印の全部」（今の検出と同じ物差し）。
--export: 全部の動画で学んだ判定を、アプリ（frontend/src/lib/strikeClassifier.ts）が読める JSON にする。
"""
import json
import sys
from collections import defaultdict

import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler

sys.stdout.reconfigure(encoding='utf-8')
path = sys.argv[1]
export = sys.argv[sys.argv.index('--export') + 1] if '--export' in sys.argv else None
rows = [json.loads(l) for l in open(path, encoding='utf-8') if l.strip()]
names = json.load(open(path.replace('.jsonl', '') + '.features.json', encoding='utf-8'))
X = np.array([r['f'] for r in rows], float)
y = np.array([r['y'] for r in rows], int)
vids = np.array([r['video'] for r in rows])
# 動画ごとの印の数（候補で拾えなかったものも含む）。strike_dataset.mjs の出力から数え直せないので、ここで渡す
LABELS = json.load(open(path.replace('.jsonl', '') + '.labels.json', encoding='utf-8'))

V = sorted(set(vids))
print('候補 %d 個（本物 %d）/ 動画 %d 本 / 印 %d 本' % (len(y), y.sum(), len(V), sum(LABELS.values())))


def models():
    return {
        '木の判定（勾配ブースティング）': lambda: HistGradientBoostingClassifier(max_depth=3, learning_rate=0.05, max_iter=200,
                                                                     min_samples_leaf=20, l2_regularization=1.0,
                                                                     class_weight='balanced', random_state=0),
        '直線の判定（ロジスティック回帰）': lambda: LogisticRegression(C=0.3, class_weight='balanced', max_iter=2000),
    }


def fit(make, Xtr, ytr):
    m = make()
    if isinstance(m, LogisticRegression):
        sc = StandardScaler().fit(Xtr)
        m.fit(sc.transform(Xtr), ytr)
        return lambda Z: m.predict_proba(sc.transform(Z))[:, 1]
    m.fit(Xtr, ytr)
    return lambda Z: m.predict_proba(Z)[:, 1]


def nms(prob, idx, sep=0.5):
    """同じ選手で 0.5秒以内に2つ出したら、確からしい方だけ残す（アプリでも同じことをする）"""
    keep = []
    by = defaultdict(list)
    for i in idx:
        by[(vids[i], rows[i]['player'])].append(i)
    for k, ids in by.items():
        ids = sorted(ids, key=lambda i: -prob[i])
        taken = []
        for i in ids:
            if all(abs(rows[i]['t'] - rows[j]['t']) > sep for j in taken):
                taken.append(i)
        keep += taken
    return keep


results = {}
for name, make in models().items():
    prob = np.zeros(len(y))
    for v in V:
        tr, te = vids != v, vids == v
        prob[te] = fit(make, X[tr], y[tr])(X[te])
    results[name] = prob
    print('\n== %s（動画ごとに、その動画を学びに使わずに採点）' % name)
    print('  しきい値  出した数  当たり  正しさ  取りこぼしの無さ')
    for th in (0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9):
        idx = [i for i in range(len(y)) if prob[i] >= th]
        idx = nms(prob, idx)
        hit = sum(y[i] for i in idx)
        print('  %5.2f  %8d  %6d  %5d%%  %8d%%' % (th, len(idx), hit, round(100 * hit / max(1, len(idx))), round(100 * hit / sum(LABELS.values()))))
    print('  動画ごと（しきい値 0.6）:')
    for v in V:
        idx = nms(prob, [i for i in range(len(y)) if vids[i] == v and prob[i] >= 0.6])
        hit = sum(y[i] for i in idx)
        print('    %-12s 出した %3d  当たり %3d  正しさ %3d%%  見つけた %3d%%（印 %d）' % (v[:12], len(idx), hit, round(100 * hit / max(1, len(idx))), round(100 * hit / max(1, LABELS[v])), LABELS[v]))

if export:
    # アプリに入れるのは木の判定。全部の動画で学ぶ
    m = HistGradientBoostingClassifier(max_depth=3, learning_rate=0.05, max_iter=200, min_samples_leaf=20,
                                       l2_regularization=1.0, class_weight='balanced', random_state=0).fit(X, y)
    trees = []
    for pred in m._predictors:
        nodes = pred[0].nodes
        trees.append([[int(n['feature_idx']), float(n['num_threshold']), int(n['left']), int(n['right']), bool(n['is_leaf']),
                       float(n['value']), bool(n['missing_go_to_left'])] for n in nodes])
    baseline = float(m._baseline_prediction.ravel()[0])
    json.dump({'version': 1, 'features': names, 'baseline': baseline, 'trees': trees,
               'trained_on': {'videos': len(V), 'candidates': int(len(y)), 'strikes': int(y.sum())}},
              open(export, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    # 書き出した判定を、同じ計算で読み直して確かめる
    def run(x):
        s = baseline
        for t in trees:
            k = 0
            while not t[k][4]:
                f, th, l, r = t[k][0], t[k][1], t[k][2], t[k][3]
                k = l if x[f] <= th else r
            s += t[k][5]
        return 1 / (1 + np.exp(-s))
    diff = max(abs(run(X[i]) - m.predict_proba(X[i:i + 1])[0, 1]) for i in range(0, len(y), 7))
    print('\n書き出し: %s（木 %d 本、読み直しの差 %.2e）' % (export, len(trees), diff))
