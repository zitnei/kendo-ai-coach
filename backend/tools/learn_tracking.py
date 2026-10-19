"""人が直した骨格（/label/fix で書き出したもの）を正解にして、
自動の骨格分析（選手の選び方・追いかけ方）の数値を覚えさせる。

    py -3 learn_tracking.py            測って、よくなる数値を探し、よくなったら保存する
    py -3 learn_tracking.py --check    まだ見ていない動画でもよくなるかを確かめる（1本ずつ外して覚えさせ、外した1本で測る）
    py -3 learn_tracking.py --measure  測るだけ（今の数値で何%正しいか）

置き場所（KENDO_WORK、Windows の既定は C:\\kendo-temp）:
    det/<動画名>.pkl       analyze_videos.py が残した検出結果（AIが見つけた全員）
    fixed/<動画名>.json    /label/fix で直して書き出した骨格（正解）

出力:
    backend/tracking_params.json   覚えた数値。tracking.py と stabilize.py が起動時に読む。
                                   新しくアップロードした動画の骨格分析も、この数値で動く。
                                   VPS には deploy/kagoya/update_vps.bat で一緒に送られる。
    <KENDO_WORK>/learn_report.json 動画ごとの結果

測り方（コマごと・選手ごと）:
    正しい   … 正解と同じ人に線が乗っている（体の中心が、体の高さの 0.3 倍以内）
    入れ替わり … P1 と P2 が逆（どちらを P1 と呼ぶかは動画ごとに合わせるので、途中で入れ替わった所だけ）
    別の人   … 正解とは別の人（審判など）に乗っている
    出すぎ   … 正解では選手がいない（写っていない）のに線を出した
    出ない   … 正解では選手がいるのに線が無い
    重なりのコマ（正解で clinch）と、正解が推定（前後からつないだ所）のコマは数えない。

「間違ったものを見せない」を優先するので、入れ替わり・別の人・出すぎは、出ないの 3 倍悪いとして数値を選ぶ。
"""
import argparse
import datetime
import json
import os
import pickle
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
BACKEND = os.path.dirname(HERE)
OUT_PATH = os.path.join(BACKEND, 'tracking_params.json')
# 覚える前の数値（tracking.py に書いてある元の数値）から始めるため、覚えた数値は読ませない
os.environ['KENDO_TRACKING_PARAMS'] = os.path.join(HERE, '__none__.json')
sys.path.insert(0, BACKEND)
sys.path.insert(0, os.path.join(BACKEND, 'shinai'))
try:
    sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    pass

import tracking  # noqa: E402
import stabilize  # noqa: E402

try:
    import paths  # noqa: E402
    WORK = paths.WORK
except Exception:
    WORK = os.environ.get('KENDO_WORK') or (r'C:\kendo-temp' if os.name == 'nt' else os.path.expanduser('~/kendo-temp'))

FPS = 10
GOAL = 95.0        # 目標: 見ていない動画で、正しい率がこれ以上
BAD_WEIGHT = 3.0
SAME_PERSON = 0.3   # 体の中心が、体の高さのこの倍以内なら同じ人

# 覚えさせる数値と、試す倍率。範囲（2つ組）は、広げる／狭める（指数）で試す
TUNABLE = {
    'tracking': {
        'MOVE_BODY_RATIO_PER_FRAME': (0.6, 0.8, 1.25, 1.5),
        'MOVE_BODY_RATIO_MAX': (0.6, 0.8, 1.25, 1.5),
        'SIZE_JUMP_RANGE': (0.6, 0.8, 1.25, 1.5),
        'TORSO_JUMP_MAX': (0.6, 0.8, 1.25, 1.5),
        'MEN_TORSO_MAX': (0.8, 0.9, 1.1, 1.25),
        'MEN_SKIN_MAX': (0.6, 0.8, 1.25, 1.6),
        'PAIR_DIST_MAX': (0.8, 0.9, 1.1, 1.25),
        'PAIR_SIZE_MIN': (0.8, 0.9, 1.1, 1.2),
        'GLOBAL_SKIP_PENALTY': (0.4, 0.7, 1.5, 2.5),
        'LABEL_SWAP_MARGIN': (0.6, 0.8, 1.25, 1.5),
        'INTERP_MAX_GAP': (0.5, 0.75, 1.5, 2.0),
        'INTERP_MAX_MOVE': (0.6, 0.8, 1.25, 1.5),
        'SINGLE_FILL_WINDOW': (0.5, 0.75, 1.5, 2.0),
        'MATCH_RUN_MIN': (0.5, 0.75, 1.5, 2.0),
        'IOU_MATCH_THR': (0.6, 0.8, 1.25, 1.5),
        'MAX_CENTER_MOVE': (0.7, 0.85, 1.2, 1.4),
        'STITCH_MAX_DIST': (0.7, 0.85, 1.2, 1.4),
        'BRIGHT_REF_MARGIN': (0.7, 0.85, 1.2, 1.4),
        'PLAYER_H_MIN': (0.6, 0.8, 1.25, 1.5),
        'PLAYER_H_MAX': (0.8, 0.9, 1.1, 1.25),
        # 学んだ「選手らしさ」を使うときだけ効く
        'PLAYER_PROB_MIN': (0.3, 0.6, 1.3, 1.6),
        'PLAYER_PROB_WEIGHT': (0.3, 0.6, 1.6, 2.5),
        # 見た目で同じ人を見分ける重み。元は 0（使わない）なので、倍率ではなく値そのものを試す
        'APPEAR_LINK_WEIGHT': (0.0, 0.5, 1.0, 2.0, 4.0),
    },
    'stabilize': {
        'OVERLAP_IOU': (0.7, 0.85, 1.2, 1.4),
        'OVERLAP_CENTER': (0.7, 0.85, 1.2, 1.4),
        'FILL_MAX_SEC': (0.4, 0.7, 1.4, 2.0),
        'FILL_MAX_SPEED': (0.6, 0.8, 1.25, 1.5),
    },
}
# 意味のある範囲に収める（例: 大きさの比は 1 未満）
CLAMP = {'PAIR_SIZE_MIN': (0.2, 0.95), 'MEN_SKIN_MAX': (0.01, 0.9), 'OVERLAP_IOU': (0.05, 0.9),
         'IOU_MATCH_THR': (0.02, 0.9), 'PLAYER_PROB_MIN': (0.03, 0.95), 'PLAYER_PROB_WEIGHT': (0.0, 10.0), 'PLAYER_H_MIN': (0.02, 0.5), 'PLAYER_H_MAX': (0.2, 1.0)}
MODULES = {'tracking': tracking, 'stabilize': stabilize}
DEFAULTS = {sec: {k: getattr(MODULES[sec], k) for k in names} for sec, names in TUNABLE.items()}


ABSOLUTE = {'APPEAR_LINK_WEIGHT'}   # 倍率ではなく、この値そのものを試す


def scaled(name, base, s):
    if name in ABSOLUTE:
        return float(s)
    if isinstance(base, tuple):
        return tuple(round(x ** s, 4) for x in base)   # 1 をはさむ範囲を、log で広げる／狭める
    v = base * s
    if name in CLAMP:
        v = min(max(v, CLAMP[name][0]), CLAMP[name][1])
    return max(1, int(round(v))) if isinstance(base, int) else round(v, 4)


def set_params(params):
    """params: {"tracking": {...}, "stabilize": {...}, "model": 学んだ選手らしさ or 無し}"""
    tracking.PLAYER_MODEL = params.get('model')
    for sec, vals in params.items():
        if sec in MODULES:
            for k, v in vals.items():
                setattr(MODULES[sec], k, v)


def copy_params(p):
    return {x: (dict(y) if x in MODULES else y) for x, y in p.items()}


# ---- 「選手らしさ」を学ぶ（ロジスティック回帰） ----
# AIが見つけた全員のうち、人が P1・P2 とした人を「選手」、それ以外（審判・観客・別の試合）を「選手でない」として学ぶ。

def player_dataset(videos):
    X, y = [], []
    for v in videos:
        per_frame = pickle.loads(v['det'])['per_frame']
        for i, tf in enumerate(v['truth']):
            if i >= len(per_frame) or _status(tf, 0) == 'clinch':
                continue
            if 'interpolated' in ((tf or {}).get('status') or []):
                continue
            dets = per_frame[i]
            if not dets:
                continue
            truth = [_pose(tf, k) for k in (0, 1) if _pose(tf, k) is not None]
            hmax = max(d['h'] for d in dets)
            for r, d in enumerate(sorted(dets, key=lambda d: -d['h'])):
                f = tracking.player_features(d, hmax, r)
                X.append([f[k] for k in tracking.PLAYER_FEATURES])
                y.append(1.0 if any(_near(d.get('joints') or {}, t) for t in truth) else 0.0)
    return X, y


def train_player_model(videos, l2=1e-2, iters=400):
    import numpy as np
    X, y = player_dataset(videos)
    if not X:
        return None
    X, y = np.array(X, float), np.array(y, float)
    if y.sum() < 10 or (1 - y).sum() < 10:
        return None
    mu, sd = X.mean(0), X.std(0)
    sd[sd < 1e-6] = 1.0
    Z = (X - mu) / sd
    # 選手と選手でない人の数をそろえて学ぶ（選手でない人の方がずっと多いため）
    wpos, wneg = 0.5 / y.mean(), 0.5 / (1 - y.mean())
    sw = np.where(y > 0.5, wpos, wneg)
    w, b = np.zeros(Z.shape[1]), 0.0
    for _ in range(iters):   # ニュートン法（数十回で収まる）
        p = 1 / (1 + np.exp(-np.clip(Z @ w + b, -30, 30)))
        g = Z.T @ (sw * (p - y)) / len(y) + l2 * w
        gb = float(np.sum(sw * (p - y)) / len(y))
        r = sw * p * (1 - p) / len(y)
        H = (Z * r[:, None]).T @ Z + l2 * np.eye(Z.shape[1])
        step = np.linalg.solve(H, g)
        w -= step
        b -= gb / max(float(r.sum()), 1e-9)
        if np.abs(step).max() < 1e-6:
            break
    p = 1 / (1 + np.exp(-np.clip(Z @ w + b, -30, 30)))
    acc = float(((p >= 0.5) == (y > 0.5)).mean())
    return {'features': list(tracking.PLAYER_FEATURES), 'mean': [round(float(x), 6) for x in mu],
            'std': [round(float(x), 6) for x in sd], 'w': [round(float(x), 6) for x in w], 'b': round(float(b), 6),
            'trained_on': len(y), 'players': int(y.sum()), 'train_acc': round(acc, 4)}


def with_model_if_better(videos, start, model, log=print):
    """出発点を選ぶ。「選手らしさ」と「見た目で見分ける重み」は、片方ずつでは効かず
    両方そろって効くことがある（1つずつ動かす探し方では見つからない）ので、組み合わせで試す。"""
    best, best_t = start, evaluate(videos, start)[0]
    log('    そのまま: 正しい %s%% / 間違い %s%%' % (rates(best_t)['正しい率'], rates(best_t)['間違い率']))
    for use_model in ((False, True) if model else (False,)):
        for aw in TUNABLE['tracking']['APPEAR_LINK_WEIGHT']:
            trial = copy_params(start)
            trial['tracking']['APPEAR_LINK_WEIGHT'] = float(aw)
            if use_model:
                trial['model'] = model
            else:
                trial.pop('model', None)
            t, _ = evaluate(videos, trial)
            if objective(t) > objective(best_t) and bad(t) <= bad(best_t):
                best, best_t = trial, t
                log('    選手らしさ %s・見た目の重み %s: 正しい %s%% / 間違い %s%%' % (
                    '使う' if use_model else '使わない', aw, rates(t)['正しい率'], rates(t)['間違い率']))
    return best, best_t


# ---- 自動の骨格分析（main.py と同じ順。recover_missing は動画が要るので使わない） ----

def run_auto(det_bytes):
    d = pickle.loads(det_bytes)
    per_frame, max_move = d['per_frame'], d.get('max_move')
    assignments, summaries, _ = tracking.run_tracking(per_frame, max_court_move=max_move)
    id_a, id_b, _ = tracking.select_player_pair(summaries, assignments)
    if id_a is not None:
        frames, _ = tracking.emit_frames(assignments, id_a, id_b, max_court_move=max_move)
    else:
        ranked = sorted(summaries.values(), key=tracking.score_track, reverse=True)[:2]
        ids = [s['track_id'] for s in ranked]
        frames = tracking.emit_frames(assignments, ids[0], ids[-1], max_court_move=max_move)[0] if ids else [{'poses': []} for _ in per_frame]
    frames, _ = stabilize.stabilize(frames, FPS)
    return frames


# ---- 正解と比べる ----

def _pose(f, k):
    ps = (f or {}).get('poses') or []
    return ps[k] if k < len(ps) else None


def _status(f, k):
    st = (f or {}).get('status') or []
    return st[k] if k < len(st) else None


def _near(pa, pb):
    ca, cb = stabilize._center(pa), stabilize._center(pb)
    if ca is None or cb is None:
        return False
    h = stabilize._height(pb)
    return ((ca[0] - cb[0]) ** 2 + (ca[1] - cb[1]) ** 2) ** 0.5 < SAME_PERSON * h


def compare(auto, truth):
    """どちらを P1 と呼ぶかは人と自動で違ってよいので、動画ごとに合う方の呼び方で数える。
    途中で入れ替わった所だけが「入れ替わり」になる。"""
    same = _compare(auto, truth, False)
    flip = _compare(auto, truth, True)
    return flip if objective(flip) > objective(same) else same


def _compare(auto, truth, flip):
    c = {'ok': 0, 'swap': 0, 'other': 0, 'extra': 0, 'miss': 0}
    for i, tf in enumerate(truth):
        af = auto[i] if i < len(auto) else {}
        if _status(tf, 0) == 'clinch':
            continue
        for k in (0, 1):
            t, a = _pose(tf, k), _pose(af, 1 - k if flip else k)
            if _status(tf, k) == 'interpolated':
                continue
            if t is None:
                if a is not None:
                    c['extra'] += 1
                continue
            if a is None:
                c['miss'] += 1
            elif _near(a, t):
                c['ok'] += 1
            elif _pose(tf, 1 - k) is not None and _near(a, _pose(tf, 1 - k)):
                c['swap'] += 1
            else:
                c['other'] += 1
    return c


def add(a, b):
    return {k: a.get(k, 0) + b.get(k, 0) for k in set(a) | set(b)}


def bad(c):
    return c['swap'] + c['other'] + c['extra']


def objective(c):
    return c['ok'] - BAD_WEIGHT * bad(c)


def rates(c):
    present = c['ok'] + c['swap'] + c['other'] + c['miss']
    judged = present + c['extra']
    return {
        '正しい率': round(100.0 * c['ok'] / present, 1) if present else None,
        '間違い率': round(100.0 * bad(c) / judged, 2) if judged else None,
        '出ない率': round(100.0 * c['miss'] / present, 1) if present else None,
    }


# ---- PCの複数のコアで、動画ごとに同時に測る ----
POOL = None
_WORKER_VIDEOS = {}


def _worker_init(fixed_dir, det_dir):
    global _WORKER_VIDEOS
    vs, _ = load_videos(fixed_dir, det_dir)
    _WORKER_VIDEOS = {v['stem']: v for v in vs}


def _measure_one(args):
    stem, params = args
    v = _WORKER_VIDEOS[stem]
    set_params(params)
    try:
        return stem, compare(run_auto(v['det']), v['truth']), None
    except Exception as e:  # 1本壊れていても、ほかで続ける
        return stem, {'ok': 0, 'swap': 0, 'other': 0, 'extra': 0, 'miss': 0}, str(e)


def evaluate(videos, params):
    per = {}
    if POOL is not None:
        res = POOL.map(_measure_one, [(v['stem'], params) for v in videos])
    else:
        for v in videos:
            _WORKER_VIDEOS.setdefault(v['stem'], v)
        res = [_measure_one((v['stem'], params)) for v in videos]
    for stem, c, err in res:
        if err:
            print('  ! %s: 測れませんでした（%s）' % (stem, err))
        per[stem] = c
    set_params(params)
    total = {}
    for c in per.values():
        total = add(total, c)
    return total, per


def search(videos, start, rounds=2, log=print):
    """1つずつ数値を動かして、よくなる方へ進める（座標降下）。"""
    best = copy_params(start)
    best_total, _ = evaluate(videos, best)
    best_obj = objective(best_total)
    for r in range(rounds):
        moved = False
        for sec, names in TUNABLE.items():
            for name, scales in names.items():
                base = best[sec][name]
                for s in scales:
                    if name.startswith('PLAYER_PROB') and not best.get('model'):
                        continue   # 選手らしさを使っていないときは、動かしても変わらない
                    trial = copy_params(best)
                    trial[sec][name] = scaled(name, base, s)
                    if trial[sec][name] == base:
                        continue
                    tot, _ = evaluate(videos, trial)
                    o = objective(tot)
                    # 間違いを増やさないことを条件にする（正しい率だけ上げて、別の人に乗るのは困る）
                    if o > best_obj + 1e-9 and bad(tot) <= bad(best_total):
                        best, best_obj, best_total, moved = trial, o, tot, True
                        log('    %s = %s  → 正しい %s%% / 間違い %s%%' % (
                            name, trial[sec][name], rates(tot)['正しい率'], rates(tot)['間違い率']))
        if not moved:
            break
    return best, best_total


# ---- 読み込み ----

def load_videos(fixed_dir, det_dir):
    out, skipped = [], []
    if not os.path.isdir(fixed_dir):
        return out, skipped
    for fn in sorted(os.listdir(fixed_dir)):
        if not fn.lower().endswith('.json'):
            continue
        try:
            d = json.load(open(os.path.join(fixed_dir, fn), encoding='utf-8'))
        except Exception:
            skipped.append((fn, '読めない'))
            continue
        if d.get('player_choice') != 'human_fixed' or not isinstance(d.get('frames'), list):
            skipped.append((fn, '「骨格を直す」で書き出したファイルではない'))
            continue
        stem = os.path.splitext(os.path.basename(d.get('video_name') or d.get('video') or fn))[0]
        dp = os.path.join(det_dir, stem + '.pkl')
        if not os.path.exists(dp):
            skipped.append((fn, 'det/%s.pkl が無い（先に analyze_videos.py で検出を残す）' % stem))
            continue
        out.append({'stem': stem, 'truth': d['frames'], 'det': open(dp, 'rb').read()})
    return out, skipped


def goal_line(c, where):
    r = rates(c)['正しい率']
    if r is None:
        return
    n = c['ok'] + c['swap'] + c['other'] + c['miss']
    mark = '達成' if r >= GOAL else 'あと %.1f ポイント' % (GOAL - r)
    print('\n【目標 %d%%（%s）】 %s%% → %s　（数えたコマ×選手: %d）' % (GOAL, where, r, mark, n))


def show(title, total, per):
    r = rates(total)
    print('\n%s: 正しい %s%%　間違い（入れ替わり・別の人・出すぎ） %s%%　出ない %s%%' % (
        title, r['正しい率'], r['間違い率'], r['出ない率']))
    for s, c in per.items():
        rr = rates(c)
        print('   %-44s 正しい %5s%%  間違い %5s%%  （入れ替わり %d / 別の人 %d / 出すぎ %d / 出ない %d）' % (
            s[:44], rr['正しい率'], rr['間違い率'], c['swap'], c['other'], c['extra'], c['miss']))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--fixed', default=os.path.join(WORK, 'fixed'))
    ap.add_argument('--det', default=os.path.join(WORK, 'det'))
    ap.add_argument('--measure', action='store_true', help='測るだけ')
    ap.add_argument('--check', action='store_true', help='1本ずつ外して、外した動画でもよくなるか確かめる')
    ap.add_argument('--rounds', type=int, default=2)
    ap.add_argument('--folds', type=int, default=5, help='--check で、動画をいくつのグループに分けて確かめるか')
    ap.add_argument('--jobs', type=int, default=0, help='同時に測る数（0 = PCのコア数）')
    a = ap.parse_args()

    videos, skipped = load_videos(a.fixed, a.det)
    for fn, why in skipped:
        print('  - 使わない: %s（%s）' % (fn, why))
    if not videos:
        print('正解の骨格がありません。/label/fix で直して書き出したファイルを %s に入れてください。' % a.fixed)
        return 1
    print('正解の骨格: %d本' % len(videos))
    global POOL
    jobs = a.jobs or os.cpu_count() or 1
    if jobs > 1 and len(videos) > 1:
        import multiprocessing as mp
        POOL = mp.Pool(min(jobs, len(videos)), initializer=_worker_init, initargs=(a.fixed, a.det))
        print('同時に測る数: %d' % min(jobs, len(videos)))

    before, per_before = evaluate(videos, DEFAULTS)
    show('元の数値', before, per_before)
    current = None
    if os.path.exists(OUT_PATH):
        try:
            saved = json.load(open(OUT_PATH, encoding='utf-8'))
            current = {s: {**DEFAULTS[s], **{k: (tuple(v) if isinstance(DEFAULTS[s].get(k), tuple) else v)
                                             for k, v in (saved.get(s) or {}).items() if k in DEFAULTS[s]}}
                       for s in DEFAULTS}
            if saved.get('player_model'):
                current['model'] = saved['player_model']
            cur_total, cur_per = evaluate(videos, current)
            show('いま使っている覚えた数値', cur_total, cur_per)
        except Exception as e:
            print('  ! いまの tracking_params.json が読めません: %s' % e)
            current = None
    if a.measure:
        return 0

    if a.check:
        if len(videos) < 2:
            print('確かめるには、正解が2本以上いります')
            return 1
        k = max(2, min(a.folds, len(videos)))
        print('\n動画を %d グループに分け、1グループずつ外して覚えさせ、外した動画で測ります（時間がかかります）' % k)
        held_b, held_a = {}, {}
        for g in range(k):
            test = [v for i, v in enumerate(videos) if i % k == g]
            rest = [v for i, v in enumerate(videos) if i % k != g]
            start, _ = with_model_if_better(rest, DEFAULTS, train_player_model(rest), log=lambda *_: None)
            p, _ = search(rest, start, rounds=1, log=lambda *_: None)
            _, pb = evaluate(test, DEFAULTS)
            _, pa = evaluate(test, p)
            for v in test:
                held_b = add(held_b, pb[v['stem']])
                held_a = add(held_a, pa[v['stem']])
                print('  %s  元 %s%% → 覚えた後 %s%%（この動画は覚えさせていない）' % (
                    v['stem'][:40], rates(pb[v['stem']])['正しい率'], rates(pa[v['stem']])['正しい率']))
        print('\n見ていない動画で: 元 正しい %s%% / 間違い %s%%  →  覚えた後 正しい %s%% / 間違い %s%%' % (
            rates(held_b)['正しい率'], rates(held_b)['間違い率'], rates(held_a)['正しい率'], rates(held_a)['間違い率']))
        print('（ここがよくなっていれば、新しい動画でもよくなる見込みがあります）')
        goal_line(held_a, '覚えさせていない動画で')
        if rates(held_a)['正しい率'] is not None and rates(held_a)['正しい率'] < GOAL:
            print('  届かないときは: 直した動画を増やす（特に、間違いが多かった動画と似た撮り方・会場の動画）')
        return 0

    print('\n「選手らしさ」を学びます（人が P1・P2 にした人＝選手、それ以外＝選手でない）')
    model = train_player_model(videos)
    if model:
        print('    学んだ人数: %d（うち選手 %d）　見分けの正しさ %.1f%%' % (
            model['trained_on'], model['players'], 100 * model['train_acc']))
    else:
        print('    正解が少なすぎて学べませんでした')
    start = current or DEFAULTS
    if current and current.get('model'):
        start = copy_params(current)
        start.pop('model')
    start, _ = with_model_if_better(videos, start, model)

    print('\nよくなる数値を探します（1本あたり数秒 × 試す回数。数分〜数十分かかります）')
    best, total = search(videos, start, rounds=a.rounds)
    _, per = evaluate(videos, best)
    show('覚えた後', total, per)
    goal_line(total, '覚えさせた動画で。新しい動画での見込みは --check で測る')

    ref = cur_total if current else before
    if objective(total) <= objective(ref) or bad(total) > bad(ref):
        print('\nよくならなかったので、保存しません。')
        return 0
    changed = {s: {k: (list(v) if isinstance(v, tuple) else v) for k, v in best[s].items() if v != DEFAULTS[s][k]}
               for s in best if s in MODULES}
    if best.get('model'):
        changed['player_model'] = best['model']
    if os.path.exists(OUT_PATH):
        os.replace(OUT_PATH, OUT_PATH + '.bak')
    meta = {
        'learned_at': datetime.datetime.now().isoformat(timespec='seconds'),
        'videos': [v['stem'] for v in videos],
        'before': rates(before), 'after': rates(total),
        'note': '人が直した骨格（/label/fix）から tools/learn_tracking.py で覚えた数値。元に戻すときはこのファイルを消す',
    }
    json.dump({**changed, 'meta': meta}, open(OUT_PATH, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    try:
        json.dump({'before': {s: c for s, c in per_before.items()}, 'after': per, 'meta': meta},
                  open(os.path.join(WORK, 'learn_report.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    except OSError:
        pass
    print('\n保存しました: %s' % OUT_PATH)
    print('VPS に入れると、新しくアップロードした動画の骨格分析もこの数値で動きます（deploy/kagoya/update_vps.bat）。')
    return 0


if __name__ == '__main__':
    sys.exit(main())
