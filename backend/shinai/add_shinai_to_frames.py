"""骨格データ（try_frames.json）に、各コマの竹刀を書き足す。

打突部位（面・小手・胴）は、拳の高さだけでは判定できない。面を打っても小手を
打っても拳は胸のあたりに来るからで、実際に判定するには剣先がどこにあるかが要る。

本体（backend/main.py）でも同じことを shinai_detect.annotate が行うが、
こちらは手元の骨格データに後付けするための道具。分析ロジックの検証に使う。

    py -3 add_shinai_to_frames.py [出力先] [動画] [骨格json]
"""
import json, os, sys

import cv2

sys.stdout.reconfigure(encoding='utf-8')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import infer_shinai as I
import label_tool as L
from eval_vs_labels import labeled_video

import paths

OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(
    os.path.dirname(os.path.abspath(__file__)), 'try_frames_shinai.json')
# 動画は「フォルダの名前順の先頭」ではなく、印に記録してあるものを使う。
# 先頭を使うと、動画を1本足しただけで別の動画に竹刀を当ててしまう。
VIDEO = sys.argv[2] if len(sys.argv) > 2 else labeled_video()
FRAMES = sys.argv[3] if len(sys.argv) > 3 else L.FRAMES


def main():
    print('動画:', os.path.basename(VIDEO), '/ 骨格:', os.path.basename(FRAMES))
    frames = json.load(open(FRAMES, encoding='utf-8'))['frames']
    cap = cv2.VideoCapture(VIDEO)
    vfps = cap.get(cv2.CAP_PROP_FPS) or 30
    W = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    H = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))

    step = max(1, int(round(vfps / 10)))     # try_frames は 10fps 刻み
    idx = fi = 0
    found = tried = 0
    while fi < len(frames):
        ok, img = cap.read()
        if not ok:
            break
        if idx % step == 0:
            poses = frames[fi].get('poses') or []
            out = []
            for pi in range(2):
                pose = poses[pi] if pi < len(poses) else None
                if not pose:
                    out.append(None)
                    continue
                tried += 1
                try:
                    s = I.detect(img, pose, W, H)
                except Exception:
                    s = None
                if s is None:
                    out.append(None)
                    continue
                found += 1
                out.append({
                    "tip": {"x": s["tip"][0] / W, "y": s["tip"][1] / H},
                    "grip": {"x": s["grip"][0] / W, "y": s["grip"][1] / H},
                    "angle": round(s["angle"], 1),
                    "length": round(s["length"] / s["scale"], 2),
                })
            frames[fi]["shinai"] = out
            fi += 1
            if fi % 200 == 0:
                print('  %d / %d コマ' % (fi, len(frames)))
        idx += 1
    cap.release()

    json.dump({"frames": frames}, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False)
    print('竹刀を付けました: %d / %d (%.0f%%)' % (found, tried, found / max(1, tried) * 100))
    print('保存:', OUT)


if __name__ == '__main__':
    main()
