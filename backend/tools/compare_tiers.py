"""姿勢推定モデルの段階（t/s/m/l/x）を実映像で比べる。

「上位モデルにすれば精度が上がる」は当たり前に見えて、実際には
選手の写る大きさや動画の圧縮具合によって効かないことがある。
入れる前に測る。

比べるもの（正解データが無くても測れるもの）:
  検出人数        1コマあたり何人見つけたか
  関節の確信度    モデルがどれだけ自信を持って関節を出したか
  手首の確信度    竹刀の検出は手首の位置に依存するので特に重要
  脚が見える割合  頭や上半身だけを掴んでいないか
  処理時間        実用に耐えるか

使い方: py -3 compare_tiers.py [秒数] [段階...]
   例) py -3 compare_tiers.py 40 m l x
"""
import os, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
BACKEND = os.path.dirname(HERE)
sys.path.insert(0, BACKEND)
sys.stdout.reconfigure(encoding='utf-8')

import cv2
import numpy as np
import main as M

SECONDS = float(sys.argv[1]) if len(sys.argv) > 1 else 40.0
TIERS = sys.argv[2:] or ['m', 'l', 'x']

# 関節の並び（COCO17）。脚が見えているかの判定に使う。
LEG_IDX = [13, 14, 15, 16]     # 膝・足首
WRIST_IDX = [9, 10]


def main():
    sys.path.insert(0, os.path.join(BACKEND, 'shinai'))
    import paths
    video = paths.videos()[0]
    cap = cv2.VideoCapture(video)
    vfps = cap.get(cv2.CAP_PROP_FPS) or 30
    step = max(1, int(round(vfps / 10)))          # 10fps 相当

    imgs = []
    idx = 0
    while len(imgs) < int(SECONDS * 10):
        ok, fr = cap.read()
        if not ok:
            break
        if idx % step == 0:
            imgs.append(fr)
        idx += 1
    cap.release()
    print('比較に使うコマ数: %d（約%.0f秒）\n' % (len(imgs), len(imgs) / 10))

    det = M.get_det()
    # 人物検出は共通にする（姿勢推定の段階だけを比べるため）
    print('人物検出中...')
    boxes = [det(im) for im in imgs]
    n_people = sum(len(b) if b is not None else 0 for b in boxes)
    print('  検出した人物 のべ %d 人\n' % n_people)

    print('  段階 | 入力解像度 | 処理時間 | 1コマ | 関節の確信度 | 手首の確信度 | 脚が見える')
    print('  ' + '-' * 78)
    for tier in TIERS:
        url, size = M.TIERS[tier]
        model = M.get_pose(tier)
        t0 = time.time()
        kconf, wconf, legok, total = [], [], 0, 0
        for im, b in zip(imgs, boxes):
            if b is None or len(b) == 0:
                continue
            kpts, scores = model(im, bboxes=b)
            for ks in scores:
                total += 1
                kconf.append(float(np.mean(ks)))
                wconf.append(float(np.mean([ks[i] for i in WRIST_IDX])))
                if any(ks[i] > 0.3 for i in LEG_IDX):
                    legok += 1
        el = time.time() - t0
        print('  %4s | %10s | %6.1f秒 | %4.0fms | %10.3f | %10.3f | %8.0f%%'
              % (tier, '%dx%d' % size, el, el / max(1, len(imgs)) * 1000,
                 np.mean(kconf) if kconf else 0, np.mean(wconf) if wconf else 0,
                 legok / max(1, total) * 100))


if __name__ == '__main__':
    main()
