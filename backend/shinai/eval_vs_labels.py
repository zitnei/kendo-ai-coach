"""人が付けた印（正解）とモデルの出力を突き合わせ、客観的に精度を測る。

これまでは目視でしか評価できず、判定する人によってぶれた。
印付けができたので、以降はこのスクリプトが唯一の成績表になる。

測るもの:
  検出率     正解がある場面で、モデルが竹刀を出せた割合
  正しさ     出したもののうち、剣先が正解に近い割合
  剣先の誤差  正解の剣先からの距離（肩〜腰を1とした比）
  角度の誤差  正解の向きとのずれ

剣先が「近い」の基準は肩〜腰の0.5倍以内。竹刀の全長が2.2倍前後なので、
全長の2割強のずれまでを許容する。剣道の分析で使うにはこれでも粗いが、
まずはこの基準で改善を追う。
"""
import json, math, os, sys
import numpy as np

sys.stdout.reconfigure(encoding='utf-8')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import infer_shinai as I1
import label_tool as L
import paths

LABELS = os.path.join(paths.MODEL_DIR, 'real_labels.json')
TIP_OK = float(os.environ.get('KENDO_TIP_TOL', '0.5'))    # 肩〜腰の何倍まで許すか
LEN_MIN, LEN_MAX = 1.0, 5.0                               # 誤クリックを除く範囲


def labeled_video():
    """印を付けた動画。印のファイルに記録してあるものを使う。

    paths.videos()[0]（フォルダ内の名前順の先頭）を使ってはいけない。
    動画を1本足しただけで「先頭」が入れ替わり、別の動画の映像に対して
    この印を当てることになる。実際にそれで精度が0%と出た。
    ファイル名だけ突き合わせるのは、PCが変わってフォルダの場所が
    変わっても動くようにするため。
    """
    try:
        rec = json.load(open(LABELS, encoding='utf-8')).get('video')
    except Exception:
        rec = None
    if rec and os.path.exists(rec):
        return rec
    if rec:
        name = os.path.basename(rec)
        for v in paths.videos():
            if os.path.basename(v) == name:
                return v
        print('印を付けた動画が見つかりません: %s' % name)
    return (paths.videos() or [''])[0]


def load_truth(only_holdout=False):
    d = json.load(open(LABELS, encoding='utf-8'))
    hold = None
    if only_holdout:
        hp = os.path.join(paths.MODEL_DIR, 'holdout.json')
        if os.path.exists(hp):
            hold = set(tuple(t) for t in json.load(open(hp)))
    out = []
    for k, x in d['items'].items():
        if not x.get('visible'):
            continue
        r = math.hypot(x['tip'][0] - x['hand'][0], x['tip'][1] - x['hand'][1]) / x['scale']
        if not (LEN_MIN <= r <= LEN_MAX):
            continue                     # 明らかな誤クリックは除く
        if hold is not None and (x['time'], x['player']) not in hold:
            continue                     # 学習から外した分だけで採点する
        x = dict(x)
        x['ratio'] = r
        out.append(x)
    return out


def evaluate(detect, name, truth, frames, cap, W, H, vfps):
    import cv2
    n_hit = 0
    tip_err, ang_err = [], []
    ok_close = 0
    for t in truth:
        fi = int(round(t['time'] * 10))
        if fi >= len(frames):
            continue
        pose = (frames[fi].get('poses') or [None, None])[t['player']]
        if not pose:
            continue
        cap.set(cv2.CAP_PROP_POS_FRAMES, int(round(t['time'] * vfps)))
        ok, img = cap.read()
        if not ok:
            continue
        s = detect(img, pose, W, H)
        if s is None:
            continue
        n_hit += 1
        d = math.hypot(s['tip'][0] - t['tip'][0], s['tip'][1] - t['tip'][1]) / t['scale']
        tip_err.append(d)
        if d <= TIP_OK:
            ok_close += 1
        ta = math.degrees(math.atan2(-(t['tip'][1] - t['hand'][1]), t['tip'][0] - t['hand'][0]))
        ang_err.append(abs((s['angle'] - ta + 180) % 360 - 180))

    n = len(truth)
    print('\n=== %s ===' % name)
    print('  正解のある %d 件のうち' % n)
    print('    竹刀を出せた           %3d 件 (%.0f%%)' % (n_hit, n_hit / max(1, n) * 100))
    if n_hit:
        print('    そのうち剣先が近い     %3d 件 (%.0f%%)  ← 出したものの正しさ'
              % (ok_close, ok_close / n_hit * 100))
        print('    最終的に正しく出せた   %3d 件 (%.0f%%)  ← 全体の精度'
              % (ok_close, ok_close / max(1, n) * 100))
        te = np.array(tip_err)
        ae = np.array(ang_err)
        print('    剣先の誤差（肩腰比）  中央 %.2f / 平均 %.2f' % (np.median(te), te.mean()))
        print('    角度の誤差            中央 %.0f度 / 10度以内 %.0f%%'
              % (np.median(ae), (ae <= 10).mean() * 100))
    return ok_close, n_hit, n


def main():
    import cv2
    only = '--holdout' in sys.argv
    truth = load_truth(only)
    if only:
        print('※ 学習に使っていない分だけで採点します（本当の実力）\n')
    if not truth:
        print('使える正解がありません。先に 印付け.bat を実行してください')
        return
    rs = np.array([t['ratio'] for t in truth])
    print('正解データ %d 件' % len(truth))
    print('  竹刀の長さ（肩〜腰の何倍）中央 %.2f / 範囲 %.2f〜%.2f'
          % (np.median(rs), rs.min(), rs.max()))
    print('  剣先が「近い」の基準: 肩〜腰の %.1f 倍以内' % TIP_OK)

    frames = json.load(open(L.FRAMES, encoding='utf-8'))['frames']
    cap = cv2.VideoCapture(labeled_video())
    vfps = cap.get(cv2.CAP_PROP_FPS) or 30
    W = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    H = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))

    evaluate(I1.detect, '従来（マスク全体に直線を当てる）', truth, frames, cap, W, H, vfps)
    try:
        import infer_shinai2 as I2
        evaluate(I2.detect, '新版（両手の向きに沿って探す）', truth, frames, cap, W, H, vfps)
    except Exception as e:
        print('新版の評価に失敗:', e)
    cap.release()


if __name__ == '__main__':
    main()
