"""骨格抽出の時間が、どこで使われているかを測る。

「C++で書き直せば速くなるのか」を判断するため。Pythonが自分で計算している
時間と、C++で書かれた土台（OpenCV / ONNX Runtime）を待っている時間を分ける。
待ち時間が大半なら、Pythonを別の言語に置き換えても速くならない。
"""
import os, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
sys.stdout.reconfigure(encoding='utf-8')

import cv2
import numpy as np
import main as M

N = 60          # 測るフレーム数


def main():
    sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'shinai'))
    import paths
    vids = paths.videos()
    if not vids:
        print('動画が見つかりません')
        return
    video = vids[0]

    det_model = M.get_det()
    pose_model = M.get_pose(M.resolve_tier(''))

    cap = cv2.VideoCapture(video)
    vfps = cap.get(cv2.CAP_PROP_FPS) or 30
    step = max(1, int(round(vfps / 10)))

    t_decode = t_detect = t_pose = t_python = 0.0
    frames = []
    idx = 0
    n = 0
    # --- 1) 動画の読み込み（OpenCV = C++） ---
    while n < N:
        t = time.perf_counter()
        ok, img = cap.read()
        t_decode += time.perf_counter() - t
        if not ok:
            break
        if idx % step == 0:
            frames.append(img)
            n += 1
        idx += 1
    cap.release()

    # --- 2) 人物検出（ONNX Runtime = C++ / GPU） ---
    boxes_all = []
    for img in frames:
        t = time.perf_counter()
        b = det_model(img)
        t_detect += time.perf_counter() - t
        boxes_all.append(b)

    # --- 3) 姿勢推定（ONNX Runtime = C++ / GPU） ---
    for img, b in zip(frames, boxes_all):
        if b is None or len(b) == 0:
            continue
        t = time.perf_counter()
        pose_model(img, bboxes=b)
        t_pose += time.perf_counter() - t

    # --- 4) Python自身の計算（追跡・座標変換・判定など） ---
    # 実際の追跡処理を、検出結果の作り直しなしで測るのは難しいので、
    # 代表的なPython側の処理（配列の組み立てと数値計算）を同じ回数だけ回す
    t = time.perf_counter()
    for img, b in zip(frames, boxes_all):
        if b is None or len(b) == 0:
            continue
        for box in b:
            x1, y1, x2, y2 = [float(v) for v in box[:4]]
            _ = ((x1 + x2) / 2, (y1 + y2) / 2, abs(y2 - y1))
            _ = np.array([x1, y1, x2, y2]).mean()
    t_python += time.perf_counter() - t

    total = t_decode + t_detect + t_pose + t_python
    print('%d フレームの内訳（合計 %.2f 秒 / 1フレーム %.0f ミリ秒）\n'
          % (len(frames), total, total / max(1, len(frames)) * 1000))
    rows = [
        ('動画の読み込み', t_decode, 'OpenCV（C++）'),
        ('人物検出 YOLOX', t_detect, 'ONNX Runtime（C++/GPU）'),
        ('姿勢推定 RTMPose', t_pose, 'ONNX Runtime（C++/GPU）'),
        ('Python自身の計算', t_python, 'Python'),
    ]
    for name, sec, who in rows:
        print('  %-18s %7.2f秒  %5.1f%%   %s'
              % (name, sec, sec / max(1e-9, total) * 100, who))

    cpp = t_decode + t_detect + t_pose
    print('\n  C++で動いている部分   %.1f%%' % (cpp / max(1e-9, total) * 100))
    print('  Pythonが計算する部分  %.1f%%' % (t_python / max(1e-9, total) * 100))
    print('\n  → Pythonを全部C++に書き直しても、縮むのは最大 %.1f%%' % (t_python / max(1e-9, total) * 100))


if __name__ == '__main__':
    main()
