"""学習したモデルで、実際の試合映像から竹刀を出す。

手首を中心に切り出してモデルにかけ、出てきたマスクに直線を当てはめて
竹刀の向きと剣先を求める。手を含む側が柄、反対側が剣先。
"""
import json, math, os, sys
import cv2
import numpy as np
import torch

sys.stdout.reconfigure(encoding='utf-8')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from train_shinai import UNet, CROP

import paths

MODEL = paths.MODEL_PATH
dev = 'cuda' if torch.cuda.is_available() else 'cpu'

# マスクの「細長さ」の上限（短辺÷長辺）。これを超えたら竹刀とみなさない。
# 人が付けた印で調整した値（tune_threshold.py）。
ELONGATION_MAX = float(os.environ.get('KENDO_SHINAI_ELONGATION', '0.60'))
_net = None


def net():
    global _net
    if _net is None:
        _net = UNet().to(dev)
        _net.load_state_dict(torch.load(MODEL, map_location=dev))
        _net.eval()
    return _net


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
        scale = abs(hp - sh) * h
    except Exception:
        return hand, None
    return hand, (scale if scale > 6 else None)


@torch.no_grad()
def detect(frame, pose, w, h, thr=0.5):
    hand, scale = hand_and_scale(pose, w, h)
    if hand is None or scale is None:
        return None
    # 握りを中心に切り出すので、窓は「握り→剣先」(肩〜腰の約2.6倍)の2倍強が要る。
    # これより小さいと剣先が枠の外に出てしまい、竹刀が途中で切れて検出できない。
    win = scale * 5.5
    hx, hy = hand
    x0, y0 = int(round(hx - win / 2)), int(round(hy - win / 2))
    x1, y1 = x0 + int(round(win)), y0 + int(round(win))
    pad_l, pad_t = max(0, -x0), max(0, -y0)
    pad_r, pad_b = max(0, x1 - w), max(0, y1 - h)
    sub = frame[max(0, y0):min(h, y1), max(0, x0):min(w, x1)]
    if sub.size == 0:
        return None
    if pad_l or pad_t or pad_r or pad_b:
        sub = cv2.copyMakeBorder(sub, pad_t, pad_b, pad_l, pad_r, cv2.BORDER_REPLICATE)
    crop = cv2.resize(sub, (CROP, CROP), interpolation=cv2.INTER_AREA)

    x = torch.from_numpy(crop).to(dev).permute(2, 0, 1).float().div_(255.0)[None]
    pr = torch.sigmoid(net()(x))[0, 0].float().cpu().numpy()
    ys, xs = np.where(pr > thr)
    if len(xs) < 25:
        return None

    # 切り出し座標 → 元画像の座標
    k = win / CROP
    px = xs * k + x0
    py = ys * k + y0
    pts = np.stack([px, py], 1)
    mean = pts.mean(0)
    _, sv, vt = np.linalg.svd(pts - mean, full_matrices=False)
    # 細長くない＝竹刀ではない。0.45 だと、竹刀がこちらを向いて短く写った場面や
    # マスクがにじんだ場面で、正しい竹刀まで捨てていた（実測: 全体の精度 60%→73%、
    # 出したものの正しさ 90%→92%）。人が付けた印で調整した値。
    if sv[0] < 1e-6 or (sv[1] / sv[0]) > ELONGATION_MAX:
        return None
    d = vt[0]
    t = (pts - mean) @ d
    # 手に近い端が柄、遠い端が剣先
    e1 = mean + d * t.min()
    e2 = mean + d * t.max()
    if math.hypot(e1[0] - hx, e1[1] - hy) < math.hypot(e2[0] - hx, e2[1] - hy):
        grip_end, tip = e1, e2
    else:
        grip_end, tip = e2, e1
    length = math.hypot(tip[0] - hx, tip[1] - hy)
    if length < scale * 1.2 or length > scale * 5.0:
        return None
    return {
        "tip": (float(tip[0]), float(tip[1])),
        "grip": (float(hx), float(hy)),
        "butt": (float(grip_end[0]), float(grip_end[1])),
        "angle": math.degrees(math.atan2(-(tip[1] - hy), tip[0] - hx)),
        "length": float(length),
        "scale": float(scale),
        "pixels": int(len(xs)),
    }
