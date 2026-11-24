"""作った合成動画に、正解の骨格と竹刀の先を重ねた確認用の画像を作る（目で確かめるため）。

使い方:
    python check_overlay.py <名前のついた .mp4> [出力.jpg]
同じフォルダの <名前>.frames.json と <名前>.labels.json を読む。
打つ前・振りかぶり・打った瞬間・打ったあとの6コマに、骨格（①緑・②水色）、
隠れている関節（赤い点）、竹刀の先（紫）を重ねる。
"""
import json
import os
import sys

import cv2
import numpy as np

E = [("left_shoulder", "right_shoulder"), ("left_shoulder", "left_elbow"), ("left_elbow", "left_wrist"),
     ("right_shoulder", "right_elbow"), ("right_elbow", "right_wrist"), ("left_shoulder", "left_hip"),
     ("right_shoulder", "right_hip"), ("left_hip", "right_hip"), ("left_hip", "left_knee"), ("left_knee", "left_ankle"),
     ("right_hip", "right_knee"), ("right_knee", "right_ankle")]


def main():
    mp4 = sys.argv[1]
    base = mp4[:-4]
    out = sys.argv[2] if len(sys.argv) > 2 else base + ".check.jpg"
    fr = json.load(open(base + ".frames.json"))
    lab = json.load(open(base + ".labels.json", encoding="utf-8"))
    fps = fr["pose_fps"]
    frames = fr["frames"]
    if "strikes" in lab:                      # 古い形
        t_hit, tech = lab["strikes"][0]["t"], lab["strikes"][0]["tech"]
    else:                                     # 技の名前つきの形: 打つ人の当たった打ち（無ければ最初の出来事）
        evs = lab.get("events", [])
        hits = [e for e in evs if e.get("kind") == "strike" and e.get("by") == lab.get("attacker") and e.get("result") == "hit"]
        ev = hits[-1] if hits else (evs[0] if evs else {"t": 2.6})
        t_hit, tech = ev["t"], lab.get("technique", "")
    cap = cv2.VideoCapture(mp4)
    tiles = []
    for t in (0.5, t_hit - 0.3, t_hit - 0.1, t_hit, t_hit + 0.4, t_hit + 1.6):
        i = min(len(frames) - 1, max(0, int(round(t * fps))))
        cap.set(cv2.CAP_PROP_POS_FRAMES, i)
        ok, im = cap.read()
        if not ok:
            continue
        h, w = im.shape[:2]
        for pi, col in ((0, (0, 255, 0)), (1, (255, 255, 0))):
            p = frames[i]["poses"][pi]
            for a, b in E:
                cv2.line(im, (int(p[a]["x"] * w), int(p[a]["y"] * h)), (int(p[b]["x"] * w), int(p[b]["y"] * h)), col, 1)
            for v in p.values():
                cv2.circle(im, (int(v["x"] * w), int(v["y"] * h)), 3, col if v["visibility"] > 0 else (0, 0, 255), -1)
            s = frames[i]["shinai"][pi]
            cv2.circle(im, (int(s["tip"]["x"] * w), int(s["tip"]["y"] * h)), 4, (255, 0, 255), -1)
        tag = f"{t:.1f}s" + ("  HIT" if abs(t - t_hit) < 1e-6 else "")
        cv2.putText(im, tag, (6, 22), 0, 0.6, (0, 255, 255), 2)
        tiles.append(im)
    while len(tiles) % 3:
        tiles.append(np.zeros_like(tiles[0]))
    rows = [np.hstack(tiles[i:i + 3]) for i in range(0, len(tiles), 3)]
    cv2.imwrite(out, np.vstack(rows))
    print(out)


if __name__ == "__main__":
    main()
