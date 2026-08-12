"""竹刀の学習・推論で使う置き場所。PCが変わっても動くよう環境変数で切り替える。

環境変数（未設定なら括弧内の既定値）:
  KENDO_WORK    作業用フォルダ（Windows: C:\\kendo-temp / それ以外: ~/kendo-temp）
  KENDO_VIDEOS  学習の背景に使う試合動画を置いたフォルダ
  KENDO_OBJ     竹刀の3Dモデル(.obj)のパス。スプライトを作り直すときだけ必要
"""
import os

WORK = os.environ.get("KENDO_WORK") or (
    r"C:\kendo-temp" if os.name == "nt" else os.path.expanduser("~/kendo-temp"))
VIDEO_DIR = os.environ.get("KENDO_VIDEOS") or (
    os.path.join(os.path.expanduser("~"), "Desktop", "剣道動画"))
OBJ_PATH = os.environ.get("KENDO_OBJ", "")

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(HERE, "assets")

# 3Dモデルから描いた竹刀の絵。リポジトリに入れてあるので学習をすぐ始められる
SPRITE = os.path.join(ASSETS, "shinai_side.png")

MODEL_DIR = os.path.join(WORK, "shinai_model")
MODEL_PATH = os.path.join(MODEL_DIR, "shinai_unet.pt")
BG_CACHE = os.path.join(MODEL_DIR, "backgrounds.npy")
DATA_DIR = os.path.join(WORK, "shinai_data")


def videos():
    """背景に使う動画の一覧。KENDO_VIDEOS 内の mp4 を全部使う。"""
    if not os.path.isdir(VIDEO_DIR):
        return []
    return [os.path.join(VIDEO_DIR, f) for f in sorted(os.listdir(VIDEO_DIR))
            if f.lower().endswith((".mp4", ".mov", ".m4v"))]


def ensure_dirs():
    for d in (WORK, MODEL_DIR, DATA_DIR):
        os.makedirs(d, exist_ok=True)
