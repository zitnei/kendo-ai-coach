"""キャッシュした検出結果で、追跡ロジックだけを高速に試す。

使い方: py -3 try_track.py [men]
  men を付けると、面をつけていない人物（審判・観客）を除外してから追跡する。
"""
import pickle, sys, importlib

sys.path.insert(0, r'C:\Users\DX16B\Downloads\kendo-ai-coach-main\kendo-ai-coach-main\backend')
sys.stdout.reconfigure(encoding='utf-8')
import tracking as T
importlib.reload(T)

d = pickle.load(open(r'C:\kendo-temp\det_match.pkl', 'rb'))
per_frame = d['per_frame']
max_move = d['max_move']

USE_MEN = 'men' in sys.argv

if USE_MEN:
    kept, dropped = 0, 0
    out = []
    for f in per_frame:
        nf = []
        for p in f:
            tv = p.get('torso_v')
            skin = p.get('skin')
            is_men = (tv is not None and tv < 110) and (skin is None or skin < 0.15)
            if is_men:
                nf.append(p); kept += 1
            else:
                dropped += 1
        out.append(nf)
    per_frame = out
    print('面フィルタ: 残 %d / 除外 %d' % (kept, dropped))

assignments, summaries, merged = T.run_tracking(per_frame, max_court_move=max_move)
id_a, id_b, dbg = T.select_player_pair(summaries, assignments)
print('選ばれたペア: A=%s B=%s  tracks=%d merged=%d' % (id_a, id_b, len(summaries), merged))
if id_a is None:
    sys.exit(0)
frames, info = T.emit_frames(assignments, id_a, id_b, max_court_move=max_move)
mp = info.get('multipass') or {}
print('multipass:', {k: mp.get(k) for k in
                     ('analysis_range', 'seeds', 'passes', 'banned', 'coverage_a',
                      'coverage_b', 'label_swaps_fixed', 'interpolated', 'conflicts_dropped')})

n = len(frames)
counts = [{}, {}]
for f in frames:
    st = f.get('status') or []
    for i in range(2):
        s = st[i] if i < len(st) else 'unknown'
        counts[i][s] = counts[i].get(s, 0) + 1
for i in range(2):
    c = counts[i]
    tr = c.get('tracked', 0); nf = c.get('not_filmed', 0)
    hid = c.get('clinch', 0) + c.get('occluded', 0) + c.get('out_of_view', 0)
    vis = (n - nf) - hid
    print('選手%d: 見えていた %d → 取得 %d  ★%.1f%%  %s'
          % (i + 1, vis, tr, tr / max(1, vis) * 100, {k: v for k, v in c.items() if v}))

# 描画スクリプトがそのまま読める形で保存する
import json
json.dump({'frames': frames}, open('try_frames.json', 'w', encoding='utf-8'))
print('wrote try_frames.json')
