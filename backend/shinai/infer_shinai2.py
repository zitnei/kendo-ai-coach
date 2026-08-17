"""両手の向きに沿って竹刀を探す版の検出。

従来（infer_shinai.detect）は、マスクに出た画素全部に直線を当てていた。
そのため背景の柱・他人の竹刀・自分の袴を掴んで、実際とは逆向きの線を引く
誤りが多発していた（検品25コマ中、向き違いが9件）。

剣道では竹刀を両手で握る。左手が柄頭、右手が鍔の手前なので、
「左手 → 右手」の向きは竹刀の向きとほぼ一致する。この向きから大きく外れた
画素を最初から相手にしなければ、向き違いの誤りは原理的に起きない。

検品データでの実測では、両手の向きとのずれが15度以内なら誤りは0件だった。
ここでは「捨てる」のではなく「その方向だけを見る」ため、
正しく取れる件数を減らさずに誤りを減らせる可能性がある。
"""
import math
import os
import sys

import cv2
import numpy as np
import torch

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from train_shinai import CROP
import infer_shinai as I

# 両手の向きから何度まで離れた画素を竹刀とみなすか。
# 狭すぎると振りかぶりなど手首がひねられる場面で取れなくなる。
CORRIDOR_DEG = float(os.environ.get("KENDO_SHINAI_CORRIDOR_DEG", "35"))
# 竹刀の軸から横方向にどれだけ離れた画素まで拾うか（肩〜腰を1とした比）
CORRIDOR_WIDTH = float(os.environ.get("KENDO_SHINAI_CORRIDOR_W", "0.45"))


def hand_axis(pose, w, h):
    """左手→右手 の向き（度）。両手が見えていなければ None。"""
    lw, rw = pose.get("left_wrist"), pose.get("right_wrist")
    if not lw or not rw:
        return None
    if lw.get("visibility", 0.0) < 0.25 or rw.get("visibility", 0.0) < 0.25:
        return None
    dx = (rw["x"] - lw["x"]) * w
    dy = (rw["y"] - lw["y"]) * h
    if math.hypot(dx, dy) < 2:
        return None
    return math.degrees(math.atan2(-dy, dx))


@torch.no_grad()
def detect(frame, pose, w, h, thr=0.5, min_pixels=25):
    """竹刀を返す。両手の向きが取れない場合は None（推測で出さない）。"""
    hand, scale = I.hand_and_scale(pose, w, h)
    if hand is None or scale is None:
        return None
    axis = hand_axis(pose, w, h)
    if axis is None:
        return None                      # 向きの裏付けが無いなら出さない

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

    x = torch.from_numpy(crop).to(I.dev).permute(2, 0, 1).float().div_(255.0)[None]
    pr = torch.sigmoid(I.net()(x))[0, 0].float().cpu().numpy()
    ys, xs = np.where(pr > thr)
    if len(xs) < min_pixels:
        return None

    k = win / CROP
    px = xs * k + x0
    py = ys * k + y0

    # 両手の向きに沿った帯の中の画素だけを残す
    ux, uy = math.cos(math.radians(axis)), -math.sin(math.radians(axis))
    dx, dy = px - hx, py - hy
    along = dx * ux + dy * uy                     # 手元から先方向への距離
    across = np.abs(dx * (-uy) + dy * ux)         # 軸から横方向のずれ
    ok = (along > 0) & (across <= scale * CORRIDOR_WIDTH)
    # 帯からはみ出す角度も見る（手元近くは横ずれが小さくても角度が大きい）
    with np.errstate(divide='ignore', invalid='ignore'):
        ang = np.degrees(np.arctan2(across, np.maximum(along, 1e-6)))
    ok &= ang <= CORRIDOR_DEG
    if ok.sum() < min_pixels:
        return None

    px, py, along = px[ok], py[ok], along[ok]
    pts = np.stack([px, py], 1)
    mean = pts.mean(0)
    _, sv, vt = np.linalg.svd(pts - mean, full_matrices=False)
    if sv[0] < 1e-6 or (sv[1] / sv[0]) > 0.45:
        return None

    # 剣先は「手元から最も遠い、帯の中の画素」。向きは両手が決めているので
    # 従来のように手前・奥を取り違えることがない
    far = int(np.argmax(along))
    tip = (float(px[far]), float(py[far]))
    length = math.hypot(tip[0] - hx, tip[1] - hy)
    if length < scale * 1.2 or length > scale * 5.0:
        return None

    return {
        "tip": tip,
        "grip": (float(hx), float(hy)),
        "butt": (float(hx), float(hy)),
        "angle": math.degrees(math.atan2(-(tip[1] - hy), tip[0] - hx)),
        "length": float(length),
        "scale": float(scale),
        "pixels": int(len(px)),
        "hand_axis": float(axis),
    }
