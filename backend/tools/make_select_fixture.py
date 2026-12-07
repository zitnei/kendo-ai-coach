"""対戦選手の認識（player_select.py）の回帰テスト用に、画像から検出結果の fixture を作る（開発用）。

本番の検出器（YOLOX＋RTMPose）は手元で動かせないことがあるので、ここでは Ultralytics YOLO-pose
（同じ COCO17 の関節）で人物の枠・検出の信頼度・関節を出し、本番と同じ見た目の手がかり
（胴の明るさ・顔の肌色・服の色）を付けて JSON にする。正解（①②・背景）は枠で人が付ける。

    py -3 make_select_fixture.py <画像のフォルダ> <yolo-pose の .pt> <正解の json>

正解の json: {"frame_00.jpg": {"time": 0.0, "p1": [x1,y1,x2,y2], "p2": [...]}, ...}（正規化座標）
枠が正解の枠と IoU 0.5 以上で重なれば、その人とみなす。どちらでもない人は "bg"（背景）。
"""
import json
import os
import sys

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import player_reid  # noqa: E402  服の色（cv2 だけで計算できる）

COCO = ["nose", "left_eye", "right_eye", "left_ear", "right_ear", "left_shoulder", "right_shoulder",
        "left_elbow", "right_elbow", "left_wrist", "right_wrist", "left_hip", "right_hip",
        "left_knee", "right_knee", "left_ankle", "right_ankle"]


def _iou(a, b):
    ix = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    u = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return inter / u if u > 0 else 0.0


# 以下3つは main.py と同じ計算（main.py は検出器の読み込みで外部に繋ぐため import しない）
def torso_brightness(frame, bb):
    h, w = frame.shape[:2]
    x1, y1, x2, y2 = bb[0] * w, bb[1] * h, bb[2] * w, bb[3] * h
    bw, bh = x2 - x1, y2 - y1
    p = frame[int(y1 + bh * 0.2):int(y1 + bh * 0.6), int(x1 + bw * 0.25):int(x1 + bw * 0.75)]
    return float(np.median(cv2.cvtColor(p, cv2.COLOR_BGR2HSV)[..., 2])) if p.size else None


def face_skin_ratio(frame, kxy):
    h, w = frame.shape[:2]
    cx, cy = kxy[0]
    if cx <= 0 and cy <= 0:
        return None
    ear, eye = abs(kxy[3][0] - kxy[4][0]), abs(kxy[1][0] - kxy[2][0])
    span = ear if ear > 5 else (eye * 2 if eye > 3 else 14)
    rad = int(max(6, span * 0.55))
    p = frame[max(0, int(cy - rad)):min(h, int(cy + rad)), max(0, int(cx - rad)):min(w, int(cx + rad))].astype("int32")
    if not p.size:
        return None
    b, g, r = p[..., 0], p[..., 1], p[..., 2]
    return float(((r > 95) & (g > 40) & (b > 20) & ((r - g) > 15) & (r > g) & (r > b)).mean())


def main():
    folder, weights, gt_path = sys.argv[1:4]
    from ultralytics import YOLO
    model = YOLO(weights)
    gt = json.load(open(gt_path, encoding="utf-8"))
    out = {"source": "Ultralytics YOLO-pose (" + os.path.basename(weights) + ")", "frames": []}
    for name in sorted(gt):
        frame = cv2.imread(os.path.join(folder, name))
        H, W = frame.shape[:2]
        r = model(frame, conf=0.15, verbose=False)[0]
        dets = []
        for bb, sc, kxy, kc in zip(r.boxes.xyxyn.tolist(), r.boxes.conf.tolist(),
                                   r.keypoints.xy.tolist(), r.keypoints.conf.tolist()):
            joints = {n: {"x": kxy[i][0] / W, "y": kxy[i][1] / H, "z": 0.0, "visibility": kc[i]}
                      for i, n in enumerate(COCO)}
            label = "bg"
            for role in ("p1", "p2"):
                if _iou(bb, gt[name][role]) >= 0.5:
                    label = role
            dets.append({
                "bbox": [round(v, 4) for v in bb], "cx": (bb[0] + bb[2]) / 2, "cy": (bb[1] + bb[3]) / 2,
                "h": bb[3] - bb[1], "det_score": round(sc, 3), "joints": joints,
                "kconf": float(np.mean(kc)), "wrist": float((kc[9] + kc[10]) / 2),
                "torso_v": torso_brightness(frame, bb), "skin": face_skin_ratio(frame, kxy),
                "gt": label,
            })
        for d, c in zip(dets, player_reid.color_features(frame, dets, all_people=True)):
            d["color"] = [round(float(v), 4) for v in c] if c is not None else None
        out["frames"].append({"image": name, "time": gt[name]["time"], "dets": dets})
    json.dump(out, sys.stdout, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
