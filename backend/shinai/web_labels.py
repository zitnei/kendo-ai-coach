"""アプリの印付け画面（/label/shinai）で付けた「竹刀の先」の印を、学習・採点に使う。

画面の印は、動画の幅・高さを1とした割合で保存してある。ここで画素に直し、
動画ファイル（中身のハッシュで探す）と結び付けて MODEL_DIR/web_labels.json に置く。
finetune_shinai.py はこのファイルも読む（--test で指定した動画は学習に使わない）。

使い方:
    py -3 web_labels.py import <印のファイル or フォルダ> [...] [--videos 動画フォルダ]
    py -3 web_labels.py eval --test 動画の名前[,動画の名前...]
        学習に使っていない動画で、竹刀の先がどれだけ正しく出せるかを測る。
        「出したものの正しさ」が9割を超えるまでは、アプリで竹刀を表示しない。

印の形（画面の lib/shinaiLabels.ts）:
    {"kind": "shinai", "manifest": {"sha256", "width", "height"}, "items": {"<秒>_<選手>": {
        "t", "player", "visible", "tip": {"x","y"}, "hand": {"x","y"}, "scale", "reason"}}}
"""
import hashlib
import json
import math
import os
import sys

sys.stdout.reconfigure(encoding='utf-8')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import paths

OUT = os.path.join(paths.MODEL_DIR, 'web_labels.json')
TIP_OK = float(os.environ.get('KENDO_TIP_TOL', '0.5'))   # 剣先のずれを肩〜腰の何倍まで許すか（eval_vs_labels と同じ）
LEN_MIN, LEN_MAX = 1.0, 5.0                              # 押し間違いとみなす長さ（肩〜腰の倍数）


def sha256_of(path):
    h = hashlib.sha256()
    with open(path, 'rb') as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def _label_files(args):
    for a in args:
        if os.path.isdir(a):
            for name in sorted(os.listdir(a)):
                if name.lower().endswith('.json'):
                    yield os.path.join(a, name)
        elif a.lower().endswith('.json'):
            yield a


def _video_index(folders):
    """動画フォルダの mp4 を中身のハッシュで引けるようにする（名前が変わっても同じ動画と分かる）"""
    out = {}
    for d in folders:
        if not os.path.isdir(d):
            continue
        for name in sorted(os.listdir(d)):
            if name.lower().endswith(('.mp4', '.mov', '.m4v')):
                p = os.path.join(d, name)
                out[sha256_of(p)] = p
    return out


def do_import(args):
    folders = [paths.VIDEO_DIR]
    if '--videos' in args:
        i = args.index('--videos')
        folders = [args[i + 1]] + folders
        args = args[:i] + args[i + 2:]
    print('動画の中身を確かめています...')
    vids = _video_index(folders)
    print('  動画 %d本' % len(vids))
    old = json.load(open(OUT, encoding='utf-8')) if os.path.exists(OUT) else {'items': []}
    keep = {(x['video'], x['time'], x['player']): x for x in old['items']}
    added = skipped = 0
    for f in _label_files(args):
        try:
            d = json.load(open(f, encoding='utf-8'))
        except Exception as e:
            print('  読めません: %s (%s)' % (f, e))
            continue
        if d.get('kind') != 'shinai':
            continue
        m = d.get('manifest') or {}
        video = vids.get(str(m.get('sha256', '')).lower())
        if not video:
            print('  動画が見つかりません: %s（%s）' % (os.path.basename(f), d.get('video_name')))
            skipped += 1
            continue
        W, H = float(m.get('width') or 0), float(m.get('height') or 0)
        if W <= 0 or H <= 0:
            import cv2
            cap = cv2.VideoCapture(video)
            W, H = cap.get(cv2.CAP_PROP_FRAME_WIDTH), cap.get(cv2.CAP_PROP_FRAME_HEIGHT)
            cap.release()
        n = 0
        for it in (d.get('items') or {}).values():
            x = {'video': video, 'labeler': d.get('labeler'), 'time': float(it['t']), 'player': int(it['player']),
                 'visible': bool(it.get('visible'))}
            if it.get('side') in ('L', 'R'):
                x['side'] = it['side']          # 押したときに画面の左の選手か右の選手か
            if x['visible']:
                x['tip'] = [it['tip']['x'] * W, it['tip']['y'] * H]
                x['hand'] = [it['hand']['x'] * W, it['hand']['y'] * H]
                x['scale'] = it['scale'] * H
            else:
                x['reason'] = it.get('reason') or 'not_visible'
            keep[(video, x['time'], x['player'])] = x
            n += 1
        added += n
        print('  %s: %d件' % (os.path.basename(f), n))
    os.makedirs(paths.MODEL_DIR, exist_ok=True)
    items = sorted(keep.values(), key=lambda x: (x['video'], x['time'], x['player']))
    json.dump({'items': items}, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    by = {}
    for x in items:
        by.setdefault(os.path.basename(x['video']), [0, 0])[0 if x['visible'] else 1] += 1
    print('\n保存: %s（全部で %d件。読めなかったファイル %d）' % (OUT, len(items), skipped))
    for v, (a, b) in sorted(by.items()):
        print('  %s  押した %d・見えない %d' % (v, a, b))
    print('\n次: 1本を試験用に残して学習 → py -3 finetune_shinai.py 800 0.5 --test 動画の名前')


def _stem(path):
    return os.path.splitext(os.path.basename(path))[0]


def load_items(only=None, exclude=None):
    """印を読む。only / exclude は動画の名前（拡張子なし）の集まり"""
    if not os.path.exists(OUT):
        return []
    items = json.load(open(OUT, encoding='utf-8'))['items']
    out = []
    for x in items:
        s = _stem(x['video'])
        if only is not None and s not in only:
            continue
        if exclude and s in exclude:
            continue
        if x['visible']:
            r = math.hypot(x['tip'][0] - x['hand'][0], x['tip'][1] - x['hand'][1]) / x['scale']
            if not (LEN_MIN <= r <= LEN_MAX):
                continue
        out.append(x)
    return out


def test_videos(argv):
    """--test a,b → {'a','b'}。環境変数 KENDO_SHINAI_TEST でもよい"""
    v = os.environ.get('KENDO_SHINAI_TEST', '')
    if '--test' in argv:
        v = argv[argv.index('--test') + 1]
    return {_stem(s.strip()) for s in v.split(',') if s.strip()}


def _pose_from(x, W, H):
    """印の手元と大きさから、detect() が使う形の骨格を作る（手首=手元、肩〜腰=大きさ）"""
    hx, hy = x['hand'][0] / W, x['hand'][1] / H
    s = x['scale'] / H
    j = lambda xx, yy: {'x': xx, 'y': yy, 'visibility': 1.0}
    return {'left_wrist': j(hx, hy), 'right_wrist': j(hx, hy),
            'left_shoulder': j(hx, hy - s), 'right_shoulder': j(hx, hy - s),
            'left_hip': j(hx, hy), 'right_hip': j(hx, hy)}


def do_eval(argv):
    import cv2
    import infer_shinai as I
    test = test_videos(argv)
    if not test:
        print('--test で試験に使う動画の名前を指定してください（学習に使っていない動画）')
        return
    items = load_items(only=test)
    if not items:
        print('その動画の印がありません:', ', '.join(sorted(test)))
        return
    shown = correct = vis_n = false_pos = hidden_n = 0
    caps = {}
    for x in items:
        cap = caps.get(x['video']) or caps.setdefault(x['video'], cv2.VideoCapture(x['video']))
        W, H = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        fps = cap.get(cv2.CAP_PROP_FPS) or 30
        cap.set(cv2.CAP_PROP_POS_FRAMES, int(round(x['time'] * fps)))
        ok, img = cap.read()
        if not ok:
            continue
        if not x['visible']:
            # 竹刀が見えないコマ。手元が分からないので、ここでは数えない（出したかどうかだけ見る）
            hidden_n += 1
            continue
        vis_n += 1
        s = I.detect(img, _pose_from(x, W, H), W, H)
        if s is None:
            continue
        shown += 1
        d = math.hypot(s['tip'][0] - x['tip'][0], s['tip'][1] - x['tip'][1]) / x['scale']
        if d <= TIP_OK:
            correct += 1
        else:
            false_pos += 1
    for c in caps.values():
        c.release()
    print('\n=== 学んでいない動画: %s ===' % ', '.join(sorted(test)))
    print('  竹刀の先に印のある %d件のうち' % vis_n)
    print('    竹刀を出した       %3d件 (%.0f%%)' % (shown, shown / max(1, vis_n) * 100))
    print('    そのうち剣先が正しい %3d件 (%.0f%%)  ← 出したものの正しさ（9割を超えたら表示してよい）'
          % (correct, correct / max(1, shown) * 100))
    print('    全体で正しく出せた  %3d件 (%.0f%%)' % (correct, correct / max(1, vis_n) * 100))
    print('  （見えないと答えたコマ %d件は数えていません）' % hidden_n)


if __name__ == '__main__':
    if len(sys.argv) < 2 or sys.argv[1] not in ('import', 'eval'):
        print(__doc__)
    elif sys.argv[1] == 'import':
        do_import(sys.argv[2:])
    else:
        do_eval(sys.argv[2:])
