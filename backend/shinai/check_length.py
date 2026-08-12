"""モデルが竹刀の長さを「測っている」のか「習った長さを出している」だけなのかを見る。

合成データなら正解の長さが分かるので、予測と正解を突き合わせられる。
  ・正解に連動して予測が変われば → 測れている
  ・正解がどうであれ同じ長さを出すなら → 習った平均を出しているだけ
後者なら、実映像で剣先がずれるのは当然で、学習データの偏りを直すのが先。
"""
import math, os, random, sys
import numpy as np
import torch

sys.stdout.reconfigure(encoding='utf-8')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import synth_shinai as S
import infer_shinai as I
from train_shinai import CROP

import paths

N = 400


def predict_length(img, gx, gy, thr=0.5):
    """握り位置から、マスクの一番遠い端までの距離（画素）。"""
    with torch.no_grad():
        x = torch.from_numpy(img).to(I.dev).permute(2, 0, 1).float().div_(255.)[None]
        prob = torch.sigmoid(I.net()(x))[0, 0].float().cpu().numpy()
    ys, xs = np.where(prob > thr)
    if len(xs) < 6:
        return None
    d = np.hypot(xs - gx, ys - gy)
    return float(d.max())


def main():
    bgs = list(np.load(paths.BG_CACHE))
    sb, sa = S.load_sprite()
    random.seed(4242)
    true_len, pred_len = [], []
    for _ in range(N):
        img, m, ang, length, grip, tip = S.make_sample(sb, sa, bgs[random.randrange(len(bgs))])
        t = math.hypot(tip[0] - grip[0], tip[1] - grip[1])
        p = predict_length(img, grip[0], grip[1])
        if p is None:
            continue
        true_len.append(t)
        pred_len.append(p)
    t = np.array(true_len)
    p = np.array(pred_len)
    print('合成データ %d件で検証\n' % len(t))
    print('  正解の長さ  中央 %.0f画素 (窓の%.2f倍)  範囲 %.0f〜%.0f'
          % (np.median(t), np.median(t) / CROP, t.min(), t.max()))
    print('  予測の長さ  中央 %.0f画素 (窓の%.2f倍)  範囲 %.0f〜%.0f'
          % (np.median(p), np.median(p) / CROP, p.min(), p.max()))
    r = np.corrcoef(t, p)[0, 1]
    print('\n  正解と予測の相関 r = %.2f' % r)
    if r > 0.8:
        print('  → 長さを測れている。実映像のずれは別の原因')
    elif r > 0.5:
        print('  → そこそこ測れているが、ぶれが大きい')
    else:
        print('  → 測れていない。習った平均を出しているだけ')

    # 正解を3段階に分け、それぞれで予測がどう出るかを見る
    print('\n  正解の長さ別に、予測がどう出るか:')
    qs = np.quantile(t, [0, 1 / 3, 2 / 3, 1.0])
    for i in range(3):
        sel = (t >= qs[i]) & (t <= qs[i + 1])
        if sel.sum() == 0:
            continue
        print('    正解 %3.0f〜%3.0f画素 (%3d件) → 予測 中央 %3.0f画素'
              % (qs[i], qs[i + 1], sel.sum(), np.median(p[sel])))

    # 学習データそのものの長さの分布（偏りの確認）
    random.seed(7)
    lens = []
    for _ in range(2000):
        full = random.uniform(0.40, 0.56) * CROP
        fore = random.uniform(0.28, 1.0)
        lens.append(max(18.0, full * fore))
    lens = np.array(lens)
    print('\n  学習データの竹刀の長さ: 中央 %.0f画素 (窓の%.2f倍 = 肩〜腰の%.2f倍)'
          % (np.median(lens), np.median(lens) / CROP, np.median(lens) / CROP * 5.5))
    print('  （真横を向いた本物の竹刀は 肩〜腰の約2.6倍 = 窓の0.47倍 = %.0f画素）'
          % (0.47 * CROP))


if __name__ == '__main__':
    main()
