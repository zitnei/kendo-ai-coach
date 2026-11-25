"""CG で描いた基本技の動画で「打突の瞬間」の見分けを学び、本物の動画で見つけられるかを測る。

材料（どれも frontend/scripts/strike_dataset.mjs が作る表。候補1つ＝1行）:
    --cg    CG の表（backend/tools/blender/cg_kihon_video.py で描いて骨格を取ったもの）と、そのカメラ（cameras.json）のフォルダ
    --kihon 本物の基本技の演武の表（打突の答えは 3D で確かめた時刻）
    --match 本物の試合の表（人が付けた打突の印）

    py -3 cg_strike_eval.py --cg <表.jsonl> --cg-cams <passのフォルダの親> --kihon <表.jsonl> --match <表.jsonl>

比べ方:
    1) CG で学ぶ → 本物の演武で採点。CG の動きは同じ演武から作ったので、同じ技で採点すると答えを見ながら解くのと同じになる。
       技を2組（基本1〜5 / 基本6〜9）に分け、学びに使っていない組の技で採点する
    2) CG で学ぶ → 本物の試合で採点（防具を着けた別の選手。本当に新しい動画）
    3) 本物の試合で学ぶ（試合ごとに、その試合を学びに使わず採点）と、CG＋本物の試合 で学ぶ
物差しは train_strike_classifier.py と同じ: 「出したもののうち本物（正しさ）」と「正解のうち見つけた割合」。
"""
import json
import os
import sys
from collections import defaultdict

import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier

sys.stdout.reconfigure(encoding='utf-8')


def arg(name, default=None):
    return sys.argv[sys.argv.index(name) + 1] if name in sys.argv else default


def load(path):
    rows = [json.loads(l) for l in open(path, encoding='utf-8') if l.strip()]
    labels = json.load(open(path.replace('.jsonl', '') + '.labels.json', encoding='utf-8'))
    return rows, labels


GROUP_A = {'kihon1', 'kihon2', 'kihon3', 'kihon4', 'kihon5'}


def kihon_of_real(t, segs, t0):
    for s in segs:
        if s['start'] - t0 <= t < s['end'] - t0:
            return s['id']
    return None


def model():
    return HistGradientBoostingClassifier(max_depth=3, learning_rate=0.05, max_iter=250, min_samples_leaf=20,
                                          l2_regularization=1.0, class_weight='balanced', random_state=0)


def score(rows, prob, n_labels, ths=(0.3, 0.5, 0.7, 0.8, 0.9)):
    out = []
    for th in ths:
        by = defaultdict(list)
        for r, p in zip(rows, prob):
            if p >= th: by[(r['video'], r['player'])].append((p, r))
        kept = []
        for ids in by.values():
            ids.sort(key=lambda x: -x[0]); taken = []
            for p, r in ids:
                if all(abs(r['t'] - q['t']) > 0.5 for q in taken): taken.append(r)
            kept += taken
        hit = sum(r['y'] for r in kept)
        out.append((th, len(kept), hit, hit / max(1, len(kept)), hit / max(1, n_labels)))
    return out


def show(title, res):
    print('\n== ' + title)
    print('  しきい値  出した数  当たり  正しさ  見つけた')
    for th, n, hit, p, r in res:
        print('  %5.2f  %8d  %6d  %5d%%  %6d%%' % (th, n, hit, round(100 * p), round(100 * r)))


def X(rows):
    return np.array([r['f'] for r in rows], float), np.array([r['y'] for r in rows], int)


def main():
    cg, cg_lab = load(arg('--cg'))
    cams_root = arg('--cg-cams')
    # CG の候補に技を付ける（cameras.json の from_frame から）
    lab_dir = arg('--cg-labels')
    cache = {}
    for r in cg:
        if r['video'].startswith('clip'):              # 短いクリップ: 答えのファイルにどの技かが書いてある
            if r['video'] not in cache:
                cache[r['video']] = json.load(open(os.path.join(lab_dir, r['video'] + '.json'), encoding='utf-8'))['camera']['kihon']
            r['kihon'] = cache[r['video']]
            continue
        p = r['video'].replace('cg_', '')
        cams = json.load(open(os.path.join(cams_root, p, 'cameras.json'), encoding='utf-8'))
        fi = round(r['t'] * 10)
        r['kihon'] = max((c for c in cams if c['from_frame'] <= fi), key=lambda c: c['from_frame'])['tech']
    print('CG: 候補 %d（本物 %d）/ %d回分 / 打突 %d' % (len(cg), sum(r['y'] for r in cg), len(cg_lab), sum(cg_lab.values())))

    if arg('--kihon'):
        kh, kh_lab = load(arg('--kihon'))
        seg = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'blender', 'kihon_segments.json'), encoding='utf-8'))
        for r in kh: r['kihon'] = kihon_of_real(r['t'], seg['techniques'], seg['t0'])
        n_kh = sum(kh_lab.values())
        prob = np.zeros(len(kh))
        for test in (GROUP_A, None):
            te_set = GROUP_A if test else {f'kihon{i}' for i in range(1, 10)} - GROUP_A
            tr = [r for r in cg if r['kihon'] not in te_set]
            m = model().fit(*X(tr))
            idx = [i for i, r in enumerate(kh) if r['kihon'] in te_set]
            if idx: prob[idx] = m.predict_proba(X([kh[i] for i in idx])[0])[:, 1]
        show('1) CG で学ぶ → 本物の演武（学びに使っていない技で採点。打突 %d本）' % n_kh, score(kh, prob, n_kh))

    if arg('--match'):
        mt, mt_lab = load(arg('--match'))
        n_mt = sum(mt_lab.values())
        m = model().fit(*X(cg))
        show('2) CG だけで学ぶ → 本物の試合 %d本（打突 %d本）' % (len(mt_lab), n_mt), score(mt, m.predict_proba(X(mt)[0])[:, 1], n_mt))
        vids = sorted(mt_lab)
        p_real = np.zeros(len(mt)); p_both = np.zeros(len(mt))
        for v in vids:
            tr = [r for r in mt if r['video'] != v]
            idx = [i for i, r in enumerate(mt) if r['video'] == v]
            te = X([mt[i] for i in idx])[0]
            p_real[idx] = model().fit(*X(tr)).predict_proba(te)[:, 1]
            p_both[idx] = model().fit(*X(tr + cg)).predict_proba(te)[:, 1]
        show('3a) 本物の試合だけで学ぶ（試合ごとに、その試合を学びに使わず採点）', score(mt, p_real, n_mt))
        show('3b) CG ＋ 本物の試合で学ぶ（同じく）', score(mt, p_both, n_mt))


if __name__ == '__main__':
    main()
