"""本番とまったく同じ切り出し方で背景を集める。

これまでは映像の適当な場所を切り出して背景にしていたが、本番でモデルが見るのは
「選手の手首を中心に、竹刀がちょうど収まる大きさで切り出した画像」。
床や観客ばかりの背景で学習しても、防具と竹刀が入り組んだ本番の画に対応できない。
追跡済みの骨格を使い、本番と同じ切り出しで背景を作る。
"""
import json, os, sys
import cv2
import numpy as np

sys.stdout.reconfigure(encoding='utf-8')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import synth_shinai as S

CROP = S.CROP
import paths

OUT = paths.BG_CACHE
V = (paths.videos() or [''])[0]
FRAMES = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'try_frames.json')


def hand_and_scale(pose, w, h):
    pts = []
    for k in ("left_wrist", "right_wrist"):
        p = pose.get(k)
        if p and p.get("visibility", 0.0) > 0.25:
            pts.append((p["x"] * w, p["y"] * h))
    if not pts:
        return None, None
    hand = (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
    try:
        sh = (pose["left_shoulder"]["y"] + pose["right_shoulder"]["y"]) / 2.0
        hp = (pose["left_hip"]["y"] + pose["right_hip"]["y"]) / 2.0
        sc = abs(hp - sh) * h
    except Exception:
        return hand, None
    return hand, (sc if sc > 6 else None)


def main():
    frames = json.load(open(FRAMES, encoding='utf-8'))['frames']
    cap = cv2.VideoCapture(V)
    vfps = cap.get(cv2.CAP_PROP_FPS) or 30
    w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    bgs = []
    n = 0
    while True:
        ok, img = cap.read()
        if not ok:
            break
        i = int(round(n / vfps * 10))
        if i >= len(frames):
            break
        if n % 5 == 0:                       # 6分の1秒おき。似た絵ばかりにしない
            ps = frames[i].get('poses') or [None, None]
            for p in ps:
                if not p:
                    continue
                hand, sc = hand_and_scale(p, w, h)
                if hand is None or sc is None:
                    continue
                win = sc * 5.5
                hx, hy = hand
                x0, y0 = int(round(hx - win / 2)), int(round(hy - win / 2))
                x1, y1 = x0 + int(round(win)), y0 + int(round(win))
                pl, pt = max(0, -x0), max(0, -y0)
                pr, pb = max(0, x1 - w), max(0, y1 - h)
                sub = img[max(0, y0):min(h, y1), max(0, x0):min(w, x1)]
                if sub.size == 0:
                    continue
                if pl or pt or pr or pb:
                    sub = cv2.copyMakeBorder(sub, pt, pb, pl, pr, cv2.BORDER_REPLICATE)
                bgs.append(cv2.resize(sub, (CROP, CROP), interpolation=cv2.INTER_AREA))
        n += 1
    cap.release()
    # 床や観客だけの背景も少し混ぜ、竹刀が無い場面にも強くする
    bgs += S.grab_backgrounds(n_per_video=120)
    arr = np.array(bgs, dtype=np.uint8)
    np.save(OUT, arr)
    print('背景 %d 枚（うち本番と同じ切り出し %d 枚）を保存: %s' % (len(arr), len(arr) - 360, OUT))


if __name__ == '__main__':
    main()
