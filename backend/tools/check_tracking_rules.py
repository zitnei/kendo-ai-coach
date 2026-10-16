"""人が付けた「正しい／正しくない」の印を使って、見分ける手がかりを探す。

人が80コマを判定した結果、骨格が正しい人物に乗っているのは 54% だった。
ここでは、正しいコマと誤ったコマで測れる量がどう違うかを1つずつ調べる。

推測で手を打つのをやめるための道具。思いついた条件をここに足せば、
人手を使わずに「その条件が本当に誤りを見分けられるか」を採点できる。

使い方:
    py -3 check_tracking_rules.py [印のjson]

    印を省くと <KENDO_WORK>/tracking_labels/ の中から探す。
"""
import glob
import json
import os
import sys

sys.stdout.reconfigure(encoding='utf-8')

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'shinai'))
import label_strikes as LS
import paths


def hip(p):
    lh, rh = (p or {}).get('left_hip'), (p or {}).get('right_hip')
    return ((lh['x'] + rh['x']) / 2, (lh['y'] + rh['y']) / 2) if lh and rh else None


def torso(p):
    ls, rs = (p or {}).get('left_shoulder'), (p or {}).get('right_shoulder')
    h = hip(p)
    if not (ls and rs and h):
        return None
    v = abs(h[1] - (ls['y'] + rs['y']) / 2)
    return v if v > 0.01 else None


def foot_y(p):
    """足元の高さ。奥にいる人ほど小さい（画面の上の方）。"""
    ys = [(p or {}).get(n, {}).get('y') for n in ('left_ankle', 'right_ankle')]
    ys = [y for y in ys if y is not None]
    if ys:
        return max(ys)
    h = hip(p)
    t = torso(p)
    return (h[1] + t * 2.0) if (h and t) else None


def build_rows(label_file):
    """判定1件＝骨格1つを1行にする。特徴量つき。"""
    d = json.load(open(label_file, encoding='utf-8'))
    frames = json.load(open(d['frames_path'], encoding='utf-8'))['frames']
    rows = []
    for key, v in d['items'].items():
        if v['verdict'] == 'unsure':
            continue
        fi = int(key)
        fr = frames[fi]
        ps = fr.get('poses') or [None, None]
        st = fr.get('status') or []
        t1, t2 = torso(ps[0] if len(ps) > 0 else None), torso(ps[1] if len(ps) > 1 else None)
        h1, h2 = hip(ps[0] if len(ps) > 0 else None), hip(ps[1] if len(ps) > 1 else None)
        ratio = (max(t1, t2) / min(t1, t2)) if (t1 and t2) else None
        gap = None
        if h1 and h2 and t1 and t2:
            sc = (t1 + t2) / 2
            gap = ((h1[0] - h2[0]) ** 2 + (h1[1] - h2[1]) ** 2) ** 0.5 / sc
        for k, who in ((0, 'p1'), (1, 'p2')):
            p = ps[k] if k < len(ps) else None
            if not p or not v.get('%s_present' % who):
                continue
            # 選手が画面に写っていない（offscreen）は採点から外す。入れ替わり（swapped）は2人とも違う
            if (v.get('cause') or {}).get(who) == 'offscreen':
                continue
            wrong = v['verdict'] in ('%s_ng' % who, 'both_ng', 'swapped')
            rows.append({
                't': v['t'], 'frame': fi, 'who': who, 'wrong': wrong,
                'cause': (v.get('cause') or {}).get(who),
                'conf': LS.pose_conf(p),
                'torso': torso(p),
                'foot_y': foot_y(p),
                'ratio': ratio,
                'gap': gap,
                'status': st[k] if k < len(st) else '',
                'group': v['group'],
            })
    return d, rows


def show(name, rows, key, thresholds, higher_is_wrong):
    """1つの手がかりについて、しきい値ごとの見分け具合を出す。"""
    vals = [(r[key], r['wrong']) for r in rows if r.get(key) is not None]
    if not vals:
        print('  %-22s 測れませんでした' % name)
        return
    ok = sorted(v for v, w in vals if not w)
    ng = sorted(v for v, w in vals if w)
    med = lambda a: a[len(a) // 2] if a else float('nan')
    print('  %-22s 正しい中央 %6.2f (%d件) / 誤り中央 %6.2f (%d件)'
          % (name, med(ok), len(ok), med(ng), len(ng)))
    for th in thresholds:
        # この条件で「捨てる」と決めたとき、何がどれだけ消えるか
        drop = [(v, w) for v, w in vals if (v > th if higher_is_wrong else v < th)]
        if not drop:
            continue
        keep = [(v, w) for v, w in vals if not (v > th if higher_is_wrong else v < th)]
        d_ng = sum(1 for _, w in drop if w)
        k_ng = sum(1 for _, w in keep if w)
        print('     %s %5.2f を捨てる → 捨てた %3d件中 誤り %3d件 (%3.0f%%) / '
              '残った %3d件中 正しい %3d件 (%3.0f%%)'
              % ('>' if higher_is_wrong else '<', th, len(drop), d_ng,
                 d_ng / len(drop) * 100, len(keep), len(keep) - k_ng,
                 (len(keep) - k_ng) / max(1, len(keep)) * 100))


def main():
    given = sys.argv[1] if len(sys.argv) > 1 else None
    files = [given] if given else sorted(
        glob.glob(os.path.join(paths.WORK, 'tracking_labels', '*.json')))
    files = [f for f in files if os.path.isfile(f)]
    if not files:
        print('印がありません。先に label_tracking.py で判定してください。')
        return

    allrows = []
    for f in files:
        d, rows = build_rows(f)
        allrows += rows
        print('印: %s（%d件）' % (os.path.basename(f), len(rows)))
    rows = allrows
    ng = sum(1 for r in rows if r['wrong'])
    print('\n骨格 %d 件のうち 正しい %d 件 (%.0f%%) / 誤り %d 件 (%.0f%%)\n'
          % (len(rows), len(rows) - ng, (len(rows) - ng) / len(rows) * 100,
             ng, ng / len(rows) * 100))

    print('=== 手がかりごとの見分け具合 ===')
    show('関節の確信度', rows, 'conf', [0.35, 0.40, 0.45, 0.50], higher_is_wrong=False)
    show('二人の大きさの比', rows, 'ratio', [1.4, 1.8, 2.2, 3.0], higher_is_wrong=True)
    show('二人の距離(胴体比)', rows, 'gap', [4.0, 6.0, 8.0], higher_is_wrong=True)
    show('体の大きさ', rows, 'torso', [0.03, 0.05, 0.07], higher_is_wrong=False)
    show('足元の高さ', rows, 'foot_y', [0.45, 0.55, 0.65], higher_is_wrong=False)

    print('\n=== 状態ごとの誤り率 ===')
    by = {}
    for r in rows:
        by.setdefault(r['status'] or '(なし)', [0, 0])
        by[r['status'] or '(なし)'][0] += 1
        by[r['status'] or '(なし)'][1] += 1 if r['wrong'] else 0
    for k, (n, w) in sorted(by.items(), key=lambda kv: -kv[1][0]):
        print('  %-16s %3d件中 誤り %3d件 (%3.0f%%)' % (k, n, w, w / n * 100))

    print('\n=== 誤りの原因ごとの特徴 ===')
    by = {}
    for r in rows:
        if not r['wrong']:
            continue
        by.setdefault(r['cause'] or '分からない', []).append(r)
    for k, rs in sorted(by.items(), key=lambda kv: -len(kv[1])):
        cf = [r['conf'] for r in rs]
        tz = [r['torso'] for r in rs if r['torso']]
        print('  %-14s %3d件  確信度 平均%.2f  体の大きさ 平均%.3f'
              % (k, len(rs), sum(cf) / len(cf), (sum(tz) / len(tz)) if tz else float('nan')))
    okr = [r for r in rows if not r['wrong']]
    cf = [r['conf'] for r in okr]
    tz = [r['torso'] for r in okr if r['torso']]
    print('  %-14s %3d件  確信度 平均%.2f  体の大きさ 平均%.3f'
          % ('（正しい）', len(okr), sum(cf) / len(cf), (sum(tz) / len(tz)) if tz else float('nan')))


if __name__ == '__main__':
    main()
