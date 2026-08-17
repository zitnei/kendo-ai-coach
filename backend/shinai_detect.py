"""解析結果に竹刀の位置を足す（本体から呼ぶ入口）。

骨格の追跡が終わってからでないと「どの人が選手か」が決まらないため、
動画をもう一度読み直す第2パスとして実行する。1本目のパスで画像を全部
メモリに置くと数分の動画で数GBになるため、読み直す方を選んでいる。

既定では無効。竹刀の検出はまだ実用水準に達しておらず（実映像で約27%、
剣先の位置にずれが残る）、誤った線を画面に出す方が害が大きいため。
環境変数 KENDO_SHINAI=1 で有効になる。
"""
import os
import sys

import cv2

_HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(_HERE, "shinai"))

ENABLED = os.environ.get("KENDO_SHINAI", "") in ("1", "true", "yes", "on")

# この確率を下回る検出は捨てる。剣道の指導者が見るため、
# 「取れなかった」と示す方が、間違った竹刀を描くよりよい。
MIN_PIXELS = int(os.environ.get("KENDO_SHINAI_MIN_PIXELS", "25"))
THRESHOLD = float(os.environ.get("KENDO_SHINAI_THRESHOLD", "0.5"))

_detect = None


def _load():
    """モデルの読み込みは最初に使うときだけ。無効なら一切読み込まない。"""
    global _detect
    if _detect is None:
        import infer_shinai
        _detect = infer_shinai.detect
    return _detect


def available() -> bool:
    """竹刀の検出が使えるか（有効かつ学習済みモデルがある）。"""
    if not ENABLED:
        return False
    try:
        import paths
        return os.path.exists(paths.MODEL_PATH)
    except Exception:
        return False


def annotate(video_path, frames_out, fps):
    """frames_out の各コマに "shinai" を足す（画面座標は 0〜1 に正規化）。

    竹刀が出せなかったコマは None を入れる。呼び出し側はそれを見て
    「検出できませんでした」と示す。数を水増ししないことを優先する。
    """
    if not available():
        return {"enabled": False}

    detect = _load()
    cap = cv2.VideoCapture(video_path)
    try:
        vfps = cap.get(cv2.CAP_PROP_FPS) or 30
        w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        found = tried = 0

        idx = 0
        fi = 0
        step = max(1, int(round(vfps / fps)))
        while fi < len(frames_out):
            ok, img = cap.read()
            if not ok:
                break
            if idx % step == 0:
                poses = frames_out[fi].get("poses") or []
                out = []
                for pi in range(2):
                    pose = poses[pi] if pi < len(poses) else None
                    if not pose:
                        out.append(None)
                        continue
                    tried += 1
                    try:
                        s = detect(img, pose, w, h, thr=THRESHOLD)
                    except Exception:
                        s = None
                    if s is None or s.get("pixels", 0) < MIN_PIXELS:
                        out.append(None)
                        continue
                    found += 1
                    out.append({
                        "tip": {"x": s["tip"][0] / w, "y": s["tip"][1] / h},
                        "grip": {"x": s["grip"][0] / w, "y": s["grip"][1] / h},
                        "angle": round(s["angle"], 1),
                        "pixels": s["pixels"],
                    })
                frames_out[fi]["shinai"] = out
                fi += 1
            idx += 1

        return {
            "enabled": True,
            "detected": found,
            "attempted": tried,
            "rate": round(found / tried, 3) if tried else 0.0,
        }
    finally:
        cap.release()
