"""剣道AIコーチ ローカル骨格バックエンド (RTMPose top-down + 自前追跡)

YOLOX(人物検出) → RTMPose(姿勢推定, COCO17) の2段構え。全員を検出＆ID追跡し、
タップ指定した選手だけの骨格を返す。審判・背景の人物を無視し、見失っても同一IDで再取得する。
骨格モデルは5段階ティア t/s/m/l/x から選択可能（アプリのモデル選択UIと連動）。

GPU(CUDA)対応: onnxruntime-gpu(CUDA12) + PyTorch 同梱の CUDA/cuDNN DLL を使う。
GPUが使えない場合は自動的にCPUで動作する。

起動:  py -m uvicorn main:app --host 127.0.0.1 --port 8000
"""
import os
import hashlib
import json
import re
import tempfile
import time
import uuid
import threading


# --- CUDA の DLL を onnxruntime に見つけさせる（PyTorch 同梱の CUDA12/cuDNN9 を流用） ---
# これをやらないと onnxruntime-gpu は cudart/cudnn を見つけられず CPU にフォールバックする。
# rtmlib(onnxruntime) を読み込む前に呼ぶ必要がある。
def _enable_cuda_dlls():
    try:
        import torch
        lib = os.path.join(os.path.dirname(torch.__file__), "lib")
        if os.path.isdir(lib):
            os.add_dll_directory(lib)
            try:
                import onnxruntime as ort
                ort.preload_dlls(cuda=True, cudnn=True, directory=lib)
            except Exception:
                pass  # preload_dlls が無い/失敗しても add_dll_directory で足りる
            return lib
    except Exception:
        pass
    return None


_CUDA_LIB = _enable_cuda_dlls()

from fastapi import FastAPI, UploadFile, File, Form, BackgroundTasks, Body, Request, Depends, HTTPException
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
import cv2
import numpy as np
from rtmlib import YOLOX, RTMPose
from rtmlib.tools.pose_estimation.post_processings import get_simcc_maximum

from tap_track import track_taps, appearance_similarity, blend_appearance  # noqa: F401
from tracking import run_tracking, select_player_pair, emit_frames, score_track, missing_boxes
from stabilize import stabilize as stabilize_frames
import shinai_detect
import scene_cuts
import strike_sound
import player_reid
import player_select
import llm_comment
import chat_ai

app = FastAPI(title="Kendo Pose Backend")
# 骨格サーバーを使ってよいサイト。VPS で常時起動するときは公開アプリだけに絞る
# （deploy/kagoya/kendo-pose.service で指定）。手元で動かすときは指定なし＝どこからでも。
_ALLOWED_ORIGINS = [o.strip() for o in os.environ.get("ALLOWED_ORIGINS", "*").split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ログインとデータの保存（Base44 の代わり）。/api/... で受ける → accounts.py
import accounts  # noqa: E402
app.include_router(accounts.router)
import ground_truth  # noqa: E402
app.include_router(ground_truth.router)
import drive_export  # noqa: E402
app.include_router(drive_export.router)
import gt_worker  # noqa: E402


@app.on_event("startup")
def _start_gt_worker():
    ground_truth.cleanup_expired()
    gt_worker.start()


@app.on_event("shutdown")
def _stop_gt_worker():
    gt_worker.stop()

# OpenMMLab 公式 RTMPose ONNX（body7 = COCO17キーポイント）。初回使用時に自動ダウンロード＆キャッシュ。
_BASE = "https://download.openmmlab.com/mmpose/v1/projects/rtmposev1/onnx_sdk/"

# 人物検出器（全ティア共通）。YOLOX-m(humanart)。
DET_URL = _BASE + "yolox_m_8xb8-300e_humanart-c2c7a14a.zip"
# 【変更不可】このONNXは入力640x640固定でエクスポートされている。
# 1280等を指定すると ONNXRuntime が INVALID_ARGUMENT (Got invalid dimensions for input) で落ちる。
# → 遠景の小さい選手を検出したい場合、ここを上げる手は使えない。タイル分割推論、
#    試合場のクロップ、または入力可変の検出器（Ultralytics YOLO等）への差し替えが必要。
DET_INPUT = (640, 640)

# 5段階のモデルティア（軽量←→高精度）。アプリのモデル選択キー t/s/m/l/x に対応。
# 値は (RTMPose ONNX の URL, 入力サイズ(幅, 高さ))。
# 精度/速度/VRAMの階層: t(軽量PC) < s(ノートPC) < m(バランス) < l(高精度) < x(最高精度)。
TIERS = {
    "t": (_BASE + "rtmpose-t_simcc-body7_pt-body7_420e-256x192-026a1439_20230504.zip", (192, 256)),
    "s": (_BASE + "rtmpose-s_simcc-body7_pt-body7_420e-256x192-acd4a1ef_20230504.zip", (192, 256)),
    "m": (_BASE + "rtmpose-m_simcc-body7_pt-body7_420e-256x192-e48f03d0_20230504.zip", (192, 256)),
    "l": (_BASE + "rtmpose-l_simcc-body7_pt-body7_420e-256x192-4dba18fc_20230504.zip", (192, 256)),
    "x": (_BASE + "rtmpose-x_simcc-body7_pt-body7_700e-384x288-71d7b7e9_20230629.zip", (288, 384)),
}

# 既定ティア。環境変数 POSE_MODEL でティアキー(t/s/m/l/x)を指定可能。
DEFAULT_TIER = os.environ.get("POSE_MODEL", "m").strip().lower()
if DEFAULT_TIER not in TIERS:
    DEFAULT_TIER = "m"

# デバイス希望。既定は cuda（実際にCUDAが有効かはセッション作成時に確認しフォールバック）。
_DEVICE_PREF = os.environ.get("POSE_DEVICE", "cuda").strip().lower()

# 処理時間の上限（秒）。0以下なら無効。Vercel等サーバーレスの実行時間制限（Hobbyは60秒）で
# ハードキルされて何も返せなくなるのを防ぐため、制限に近づいたら処理を打ち切り、
# そこまでの結果を "truncated": true 付きで返す（無反応より部分結果の方が有用なため）。
POSE_TIME_BUDGET = float(os.environ.get("POSE_TIME_BUDGET", "0") or 0)

# 人物検出(YOLOX)のスコアしきい値。遠景で小さく写る選手は信頼度が低く出るため低めにする。
# ここで落とすと後段では絶対に拾えない（＝検出0の主因）ので、候補は広く取り、選別は後段に任せる。
DET_SCORE_THR = float(os.environ.get("DET_SCORE_THR", "0.15"))

# 解析する最大秒数の既定値。数分の動画も扱えるようにする（実測: 3分/5fps で約80秒、10fps で約160秒）。
# 長い動画は /jobs（非同期ジョブ）を使うこと。/extract は接続を掴んだまま処理する。
MAX_SECONDS_DEFAULT = float(os.environ.get("MAX_SECONDS_DEFAULT", "300"))

# 顔の肌色率がこの値を超えたら「素顔（面を着けていない＝審判・観客の疑い）」とみなす。
# 【重要】これは除外条件ではなく“診断・順位付け用のスコア”。ここで人物を捨ててはいけない。
BARE_FACE_THR = float(os.environ.get("BARE_FACE_THR", "0.15"))

# 自動で対戦選手を選ぶ仕組み。select = player_select.py（2人組として動画全体で選ぶ。2026-12〜の既定）、
# reid = 今までの順（見た目を覚えて追う仕組み → 今までの追跡）。うまくいかない動画が出たら reid に戻せる
SELECT_MODE = os.environ.get("KENDO_SELECT", "select").strip().lower()


def _cuda_available() -> bool:
    try:
        import onnxruntime as ort
        return "CUDAExecutionProvider" in ort.get_available_providers()
    except Exception:
        return False


DEVICE = "cuda" if (_DEVICE_PREF == "cuda" and _cuda_available()) else "cpu"

# 読み込み済みモデルをキャッシュ（切替のたびに再ロードしない）。
_det = None            # YOLOX 検出器（共通）
_pose: dict = {}       # tier -> RTMPose
_actual_device = {"value": None}  # 実際に使われた実行デバイス（cuda/cpu）を記録
_user_analysis_lock = threading.Lock()
_active_user_analyses = 0


def user_analysis_running() -> bool:
    """GT worker が通常利用者の解析を追い越さないための軽量な状態確認。"""
    with _user_analysis_lock:
        return _active_user_analyses > 0 or any(j.get("status") in ("queued", "running") for j in globals().get("_jobs", {}).values())


def _set_user_analysis(delta: int):
    global _active_user_analyses
    with _user_analysis_lock:
        _active_user_analyses = max(0, _active_user_analyses + delta)


# ONNX Runtime の「スピン待ち」を切るか。
# 既定では、計算が終わったあともスレッドが少しの間CPUを回し続けて次の仕事を待つ。
# このアプリは1コマごとに「検出 → 骨格」を交互に呼ぶので、片方のスレッドが空回りしている間に
# もう片方が同じCPUを取り合い、CPUしか無い環境では両方とも遅くなる。
# 切っても計算の中身は変わらない（待ち方だけの設定）。
# 実測（KAGOYA 4コア・10秒の動画・100コマ・m）: 115〜117秒 → 57秒、関節の位置は元と同じ。
# 元に戻すときは KENDO_ORT_SPIN=1。
ORT_ALLOW_SPINNING = os.environ.get("KENDO_ORT_SPIN", "0").strip() == "1"


def _without_spinning(session):
    """同じモデル・同じ実行方式のまま、スピン待ちを切ったセッションを作り直す。"""
    import onnxruntime as ort
    path = getattr(session, "_model_path", None)
    if not path:
        return session          # 作り直せないときは元のまま使う（速さ以外は変わらない）
    so = ort.SessionOptions()
    so.add_session_config_entry("session.intra_op.allow_spinning", "0")
    so.add_session_config_entry("session.inter_op.allow_spinning", "0")
    return ort.InferenceSession(path, so, providers=session.get_providers())


def _make(cls, **kw):
    """指定デバイスでモデルを作る。CUDAが使えなければCPUで作り直し、実デバイスを記録する。"""
    try:
        obj = cls(backend="onnxruntime", device=DEVICE, **kw)
    except Exception:
        obj = cls(backend="onnxruntime", device="cpu", **kw)
    if not ORT_ALLOW_SPINNING:
        obj.session = _without_spinning(obj.session)
    providers = obj.session.get_providers()
    _actual_device["value"] = "cuda" if "CUDAExecutionProvider" in providers else "cpu"
    return obj


def get_det():
    global _det
    if _det is None:
        _det = _make(YOLOX, onnx_model=DET_URL, model_input_size=DET_INPUT, score_thr=DET_SCORE_THR)
    return _det


def get_pose(tier: str):
    tier = tier if tier in TIERS else DEFAULT_TIER
    m = _pose.get(tier)
    if m is None:
        url, input_size = TIERS[tier]
        m = _make(RTMPose, onnx_model=url, model_input_size=input_size)
        _pose[tier] = m
    return m


def resolve_tier(req: str) -> str:
    """リクエストのモデル指定をティアキー(t/s/m/l/x)に解決する。未知の指定は既定にフォールバック。"""
    req = (req or "").strip().lower()
    if req in TIERS:
        return req
    # 旧YOLOv8ファイル名との互換: yolov8[n/s/m/l/x]-pose.pt → t/s/m/l/x
    legacy = {"n": "t", "s": "s", "m": "m", "l": "l", "x": "x"}
    if req.startswith("yolov8") and len(req) > 6 and req[6] in legacy:
        return legacy[req[6]]
    return DEFAULT_TIER


# COCO 17キーポイント → アプリの関節名
COCO_MAP = {
    0: "nose",
    5: "left_shoulder", 6: "right_shoulder",
    7: "left_elbow", 8: "right_elbow",
    9: "left_wrist", 10: "right_wrist",
    11: "left_hip", 12: "right_hip",
    13: "left_knee", 14: "right_knee",
    15: "left_ankle", 16: "right_ankle",
}


def detect_people(det_model, frame):
    """人物検出。枠と検出の信頼度を返す（信頼度が取れない形のモデルなら None）。

    rtmlib の YOLOX は枠だけを返して信頼度を捨てるので、同じ前処理・推論・後処理をここで行い、
    信頼度も残す（ログと、対戦選手の選択の手がかりに使う）。足切りは rtmlib と同じ（NMS入りのONNXは 0.3 超）
    なので、候補になる人は今までと変わらない。うまくいかなければ今までどおりの呼び出しに戻す。"""
    try:
        img, ratio = det_model.preprocess(frame)
        out = det_model.inference(img)[0]
        if out.shape[-1] == 5:        # NMS 入りの ONNX（YOLOX-m humanart）: [x1, y1, x2, y2, 信頼度]
            boxes = out[0, :, :4] / ratio
            scores = out[0, :, 4]
            keep = scores > 0.3
            return boxes[keep], scores[keep]
        return det_model.postprocess(out, ratio), None
    except Exception:
        return det_model(frame), None


def kpts_to_joints(kxy, kconf, w, h):
    joints = {}
    for idx, name in COCO_MAP.items():
        x, y = kxy[idx]
        c = float(kconf[idx]) if kconf is not None else 0.9
        joints[name] = {"x": float(x) / w, "y": float(y) / h, "z": 0.0, "visibility": c}
    return joints


def pose_center(joints):
    pts = []
    for key in ("left_shoulder", "right_shoulder", "left_hip", "right_hip"):
        p = joints.get(key)
        if p and p["visibility"] > 0.2:
            pts.append(p)
    if not pts:
        return None
    return (sum(p["x"] for p in pts) / len(pts), sum(p["y"] for p in pts) / len(pts))


def face_skin_ratio(frame, kxy_person, w, h):
    """頭部領域の「肌色ピクセルの割合」を返す（0.0〜1.0）。判定不能なら None。

    剣道選手は面（兜）で顔が隠れるため低く、素顔の審判・観客は高くなる傾向がある。
    【重要】これは診断・順位付け用の“スコア”であり、除外条件ではない。
    遠景では顔が数ピクセルしかなく判定が当てにならないため、この値だけで人物を捨てないこと。
    """
    try:
        nose = kxy_person[0]
        leye, reye = kxy_person[1], kxy_person[2]
        lear, rear = kxy_person[3], kxy_person[4]
        cx, cy = float(nose[0]), float(nose[1])
        if cx <= 0 and cy <= 0:
            return None  # 顔キーポイント無し→判定不能
        ear = abs(float(lear[0]) - float(rear[0]))
        eye = abs(float(leye[0]) - float(reye[0]))
        span = ear if ear > 5 else (eye * 2 if eye > 3 else 14)
        rad = int(max(6, span * 0.55))
        x0, x1 = max(0, int(cx - rad)), min(w, int(cx + rad))
        y0, y1 = max(0, int(cy - rad)), min(h, int(cy + rad))
        if x1 <= x0 or y1 <= y0:
            return None
        patch = frame[y0:y1, x0:x1].astype("int32")
        b, g, r = patch[..., 0], patch[..., 1], patch[..., 2]
        skin = (r > 95) & (g > 40) & (b > 20) & ((r - g) > 15) & (r > g) & (r > b)
        return float(skin.mean())
    except Exception:
        return None


def pose_batch(pose_model, frame, bboxes):
    """RTMPoseを「検出人数ぶんまとめて1回」で呼ぶ（rtmlib標準は1人ずつ session.run() する）。

    剣道の映像は毎フレーム選手2人＋審判・観客が写り込むことが多く、標準呼び出しだと
    フレームごとに人数分のGPU往復が発生して素朴に遅い。前処理(preprocess)・座標復元の数式は
    rtmlibのものをそのまま使い、モデルへの入力だけをバッチ化するので、結果は
    RTMPose.__call__を1人ずつ呼んだ場合と数値的に同一（精度への影響なし・純粋な高速化）。
    ONNXの入力形状が ['batch', 3, H, W] と可変長であることを確認済み（固定1ではない）。
    """
    if len(bboxes) == 0:
        bboxes = [[0, 0, frame.shape[1], frame.shape[0]]]

    imgs, centers, scales = [], [], []
    for bbox in bboxes:
        img, center, scale = pose_model.preprocess(frame, bbox)
        imgs.append(img)
        centers.append(center)
        scales.append(scale)

    batch = np.stack(imgs, axis=0).transpose(0, 3, 1, 2)  # (N,H,W,3) -> (N,3,H,W)
    batch = np.ascontiguousarray(batch, dtype=np.float32)

    sess = pose_model.session
    input_name = sess.get_inputs()[0].name
    output_names = [o.name for o in sess.get_outputs()]
    simcc_x, simcc_y = sess.run(output_names, {input_name: batch})  # 各 (N,K,W)

    locs, vals = get_simcc_maximum(simcc_x, simcc_y)  # (N,K,2), (N,K) — バッチ対応済みの関数
    keypoints = locs / 2.0  # simcc_split_ratio（RTMPose.postprocessの既定値と同じ）

    centers_arr = np.asarray(centers)[:, None, :]  # (N,1,2)
    scales_arr = np.asarray(scales)[:, None, :]    # (N,1,2)
    input_size = np.asarray(pose_model.model_input_size)  # (2,) = (W,H)
    keypoints = keypoints / input_size * scales_arr
    keypoints = keypoints + centers_arr - scales_arr / 2

    return keypoints, vals


def torso_brightness(frame, bbox_px, w, h):
    """胴体まわりの明度（0〜255）。剣道の選手と審判を見分けるのに使う。

    実測（大会映像）: 黒い防具の選手は 26〜64 / 白シャツの審判・観客は 86〜225。
    ただし稽古着や普段着で稽古する映像では選手も明るいので、絶対値で切ってはいけない。
    「その動画の中で相対的に暗い側が選手」という使い方をする（呼び出し側で判定）。
    """
    try:
        x1, y1, x2, y2 = bbox_px
        bw, bh = x2 - x1, y2 - y1
        ty1 = int(max(0, min(h - 1, y1 + bh * 0.20)))
        ty2 = int(max(0, min(h, y1 + bh * 0.60)))
        tx1 = int(max(0, min(w - 1, x1 + bw * 0.25)))
        tx2 = int(max(0, min(w, x1 + bw * 0.75)))
        if tx2 - tx1 < 2 or ty2 - ty1 < 2:
            return None
        patch = frame[ty1:ty2, tx1:tx2]
        if patch.size == 0:
            return None
        hsv = cv2.cvtColor(patch, cv2.COLOR_BGR2HSV)
        return float(np.median(hsv[..., 2]))
    except Exception:
        return None


def appearance_feature(frame, bbox_px, w, h):
    """人物の「見た目の指紋」（色ヒストグラム）を返す。追跡で本人を識別し続けるために使う。

    位置の近さだけで追うと、会場全体を映した引きの映像（1フレームに10〜20人）では、
    見失った瞬間に隣の試合の別人へ乗り移ってしまう。そこで胴体まわりの色分布を持たせ、
    「近いか」だけでなく「同じ見た目か」でも判定できるようにする。

    剣道は全員が黒い防具で似て見えるが、ゼッケン（赤/白）・袴の色味・体格の差が出るため、
    完全一致でなくても「明らかな別人」を弾く役には立つ。

    HSVのH(色相)16bin × S(彩度)4bin の結合ヒストグラムを、正規化して返す。
    暗すぎる画素(V<40)は色が定まらないので除外する。判定不能なら None。
    """
    try:
        x1, y1, x2, y2 = bbox_px
        bw, bh = x2 - x1, y2 - y1
        if bw <= 2 or bh <= 2:
            return None
        # 胴体（上端20%〜65%）に絞る。頭部は面で真っ黒、脚は床の映り込みが混ざるため。
        ty1 = int(max(0, min(h - 1, y1 + bh * 0.20)))
        ty2 = int(max(0, min(h, y1 + bh * 0.65)))
        tx1 = int(max(0, min(w - 1, x1 + bw * 0.15)))
        tx2 = int(max(0, min(w, x1 + bw * 0.85)))
        if tx2 - tx1 < 2 or ty2 - ty1 < 2:
            return None
        patch = frame[ty1:ty2, tx1:tx2]
        if patch.size == 0:
            return None
        hsv = cv2.cvtColor(patch, cv2.COLOR_BGR2HSV)
        mask = (hsv[..., 2] >= 40).astype("uint8")   # 暗すぎる画素は除外
        if int(mask.sum()) < 20:
            return None
        hist = cv2.calcHist([hsv], [0, 1], mask, [16, 4], [0, 180, 0, 256])
        total = float(hist.sum())
        if total <= 0:
            return None
        return (hist / total).flatten().tolist()
    except Exception:
        return None


# 見た目（色ヒストグラム）の一致判定パラメータ


def _mean(values, default=0.0):
    """numpy配列/リストどちらでも平均を返す小ヘルパー。"""
    try:
        return float(sum(float(v) for v in values) / len(values))
    except Exception:
        return default


# 既定モデル（検出器＋既定ティアの姿勢モデル）は起動時に温めておく。
# 初回リクエストを速くする＆/healthで実デバイス(cuda/cpu)を確認できるように。
get_det()
get_pose(DEFAULT_TIER)


@app.get("/")
def root():
    return {
        "service": "Kendo Pose Backend",
        "status": "running",
        "engine": "rtmpose",
        "device": _actual_device["value"] or DEVICE,
        "message": "サーバーは正常に稼働中です。アプリから自動で使われます。",
        "endpoints": ["/health", "/models", "/extract"],
    }


@app.get("/health")
def health():
    return {
        "ok": True,
        "engine": "rtmpose",
        "device": _actual_device["value"] or DEVICE,
        "default": DEFAULT_TIER,
        "loaded": list(_pose.keys()),
        "llm": llm_comment.status(),
    }


# --- GAS（心・体の入力サイト）からの受け取り -------------------------------------
# GAS のサイトで回答すると、ここに結果が送られて「受検コード」を返す。
# アプリの画面でそのコードを入れると、結果を取り込める。
# ・名前などはこのサーバーの中だけに置く（外のAIには llm_comment.strip_personal で渡さない）
# ・置き場所は1件1ファイル。30日を過ぎたものは自動で消す

INTAKE_DIR = os.environ.get(
    "KENDO_INTAKE_DIR", os.path.join(os.path.dirname(os.path.abspath(__file__)), "intake"))
INTAKE_KEEP_DAYS = float(os.environ.get("KENDO_INTAKE_KEEP_DAYS", "30"))
INTAKE_MAX_BYTES = 200 * 1024
# 読み間違えにくい文字だけ（0とO、1とIは使わない）
_CODE_CHARS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"


def _intake_path(code: str) -> str:
    return os.path.join(INTAKE_DIR, f"{code}.json")


def _new_code() -> str:
    import secrets
    for _ in range(50):
        code = "".join(secrets.choice(_CODE_CHARS) for _ in range(6))
        if not os.path.exists(_intake_path(code)):
            return code
    return "".join(secrets.choice(_CODE_CHARS) for _ in range(8))


def _prune_intake() -> None:
    try:
        limit = time.time() - INTAKE_KEEP_DAYS * 86400
        for name in os.listdir(INTAKE_DIR):
            p = os.path.join(INTAKE_DIR, name)
            # DEMO で始まるのはサンプル選手（「（例）」）の記録。見本として残すので消さない
            # （本物のコードには O が入らないので、DEMO… と重なることはない）
            if name.startswith("DEMO"):
                continue
            if name.endswith(".json") and os.path.getmtime(p) < limit:
                os.remove(p)
    except Exception:
        pass


@app.post("/intake")
def intake_save(request: Request, payload: dict = Body(...)):
    """GAS のサイトから結果を受け取り、受検コードを返す。"""
    ip = _client_ip(request)
    if _too_many(f"intake:{ip}", 60):
        return JSONResponse({"ok": False, "error": "しばらく時間をおいてからお試しください"}, status_code=429)
    kind = str(payload.get("kind") or "")
    if kind not in ("mental", "fitness"):
        return JSONResponse({"ok": False, "error": "kind は mental か fitness"}, status_code=400)
    data = payload.get("data")
    if not isinstance(data, dict) or not data:
        return JSONResponse({"ok": False, "error": "data がありません"}, status_code=400)
    body = json.dumps(data, ensure_ascii=False)
    if len(body.encode("utf-8")) > INTAKE_MAX_BYTES:
        return JSONResponse({"ok": False, "error": "データが大きすぎます"}, status_code=413)

    os.makedirs(INTAKE_DIR, exist_ok=True)
    _prune_intake()
    code = str(payload.get("code") or "").strip().upper()
    # DEMO… はアプリの「デモを作る」から（サンプル選手の記録。_prune_intake で消さない）
    is_demo = re.fullmatch(r"DEMO[0-9A-Z]{4,16}", code or "") is not None
    if is_demo:
        user = accounts.current_user(request)
        if user["role"] not in ("admin", "staff"):
            raise HTTPException(403, "管理者またはスタッフだけがデモを保存できます")
    if not is_demo and not (code and len(code) in (6, 8) and all(c in _CODE_CHARS for c in code)):
        code = _new_code()

    # 同じコードに心と体の両方を入れられる（同じ人の2つの検査を1つにまとめるため）
    rec = {"code": code, "created": time.time(), "mental": None, "fitness": None}
    if os.path.exists(_intake_path(code)):
        try:
            with open(_intake_path(code), encoding="utf-8") as f:
                rec.update(json.load(f))
        except Exception:
            pass
    rec[kind] = {"data": data, "comments": payload.get("comments") or None, "at": time.time()}
    rec["updated"] = time.time()
    tmp = _intake_path(code) + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(rec, f, ensure_ascii=False)
    os.replace(tmp, _intake_path(code))
    return {"ok": True, "code": code, "kind": kind}


def _name_key(name: str) -> str:
    """名前のゆれ（全角・半角、空白の有無）をそろえて、同じ人を1つにまとめるためのキー。"""
    import unicodedata
    return "".join(unicodedata.normalize("NFKC", str(name or "")).split())


@app.get("/intake-players")
def intake_players(request: Request, user: dict = Depends(accounts.current_user)):
    """GAS で答えた人を名前ごとにまとめて返す（選手管理に自動で出すため）。
    同じ名前で何度も答えたときは、心・体それぞれいちばん新しい結果を使う。
    ログインした人に見える選手と同じ名前の結果だけを返す（管理者は全員分）。"""
    ip = _client_ip(request)
    if _too_many(f"intake-list:{ip}", 120):
        return JSONResponse({"ok": False, "error": "しばらく時間をおいてからお試しください"}, status_code=429)
    allowed_names = None
    if user["role"] != "admin":
        with accounts.db() as c:
            where, values = accounts._player_where(c, user)
            rows = c.execute(f"SELECT data FROM players WHERE {where}", values).fetchall()
        allowed_names = set()
        for row in rows:
            try:
                key = _name_key(json.loads(row["data"]).get("name"))
                if key:
                    allowed_names.add(key)
            except Exception:
                continue
    people: dict = {}
    try:
        names = os.listdir(INTAKE_DIR)
    except FileNotFoundError:
        names = []
    for fn in names:
        if not fn.endswith(".json"):
            continue
        try:
            with open(os.path.join(INTAKE_DIR, fn), encoding="utf-8") as f:
                rec = json.load(f)
        except Exception:
            continue
        for kind in ("mental", "fitness"):
            part = rec.get(kind)
            if not isinstance(part, dict) or not isinstance(part.get("data"), dict):
                continue
            # 心は今の52問（独自版）の形だけ使う。前の検査の記録は形が違い、点を読み違えるので出さない
            if kind == "mental" and part["data"].get("method") != "kokoro52":
                continue
            raw = str(part["data"].get("name") or "").strip()
            key = _name_key(raw)
            if not key:
                continue
            if allowed_names is not None and key not in allowed_names:
                continue
            p = people.setdefault(key, {"name": raw, "mental": None, "fitness": None, "updated": 0})
            at = float(part.get("at") or rec.get("updated") or 0)
            old = p[kind]
            if old is None or at > old["at"]:
                p[kind] = {"code": rec.get("code"), "data": part["data"],
                           "comments": part.get("comments"), "at": at}
            if at >= p["updated"]:
                p["updated"] = at
                p["name"] = raw
    rows = sorted(people.values(), key=lambda p: -p["updated"])
    return {"ok": True, "players": rows}


def _intake_names(rec: dict) -> set:
    """その受検記録に入っている人の名前（心・体それぞれの data.name）。"""
    out = set()
    for kind in ("mental", "fitness"):
        part = rec.get(kind)
        if isinstance(part, dict) and isinstance(part.get("data"), dict):
            k = _name_key(part["data"].get("name"))
            if k:
                out.add(k)
    return out


@app.get("/intake/{code}")
def intake_get(request: Request, code: str, user: dict = Depends(accounts.current_user)):
    """アプリの画面から、受検コードで結果を取り込む。
    心・体の自己検査は繊細な個人情報。管理者以外は、自分に見える選手（家族・担当）と
    同じ名前の記録しか取り込めない（コードが漏れても、ほかの家の結果は読めないように）。"""
    ip = _client_ip(request)
    if _too_many(f"intake-get:{ip}", 120):
        return JSONResponse({"ok": False, "error": "しばらく時間をおいてからお試しください"}, status_code=429)
    code = (code or "").strip().upper()
    if not (len(code) in (6, 8) and all(c in _CODE_CHARS for c in code)):
        return JSONResponse({"ok": False, "error": "コードの形が違います"}, status_code=400)
    path = _intake_path(code)
    if not os.path.exists(path):
        return JSONResponse({"ok": False, "error": "この受検コードの結果は見つかりません"}, status_code=404)
    with open(path, encoding="utf-8") as f:
        rec = json.load(f)
    # 管理者はそのまま。それ以外は、自分に見える選手と名前が合うときだけ返す
    if user["role"] != "admin":
        names = _intake_names(rec)
        allowed = set()
        with accounts.db() as c:
            where, values = accounts._player_where(c, user)
            for row in c.execute(f"SELECT data FROM players WHERE {where}", values).fetchall():
                try:
                    k = _name_key(json.loads(row["data"]).get("name"))
                    if k:
                        allowed.add(k)
                except Exception:
                    continue
        # 名前が1つも入っていない記録は判断できないので渡さない（安全側）
        if not names or not (names & allowed):
            return JSONResponse(
                {"ok": False, "error": "この受検コードの結果は、あなたの選手の記録ではないため取り込めません（選手の名前と一致しません）。"},
                status_code=403)
    return {"ok": True, **rec}


# --- AIコーチのコメント -------------------------------------------------------
# アプリが計算した「事実」（点数・全国平均・比較）を受け取り、AIに文章を書かせて返す。
# APIキーはこのサーバーの中だけに置く（アプリの画面やGitHubには出さない）。
# 失敗しても 200 で返し、使える項目だけ返す。アプリは足りない分を自前の文章で埋める。

_LLM_HITS: dict = {}          # IP -> [時刻, ...] 使いすぎを防ぐだけの簡単な制限
LLM_PER_HOUR = int(os.environ.get("KENDO_LLM_PER_HOUR", "60"))


def _too_many(ip: str, limit: int = 0) -> bool:
    now = time.monotonic()
    hits = [t for t in _LLM_HITS.get(ip, []) if now - t < 3600]
    hits.append(now)
    _LLM_HITS[ip] = hits
    return len(hits) > (limit or LLM_PER_HOUR)


def _client_ip(request: Request) -> str:
    """使っている人のIP。VPSでは nginx を通るので、そのままだと全員 127.0.0.1 になる。
    nginx が書き足した X-Forwarded-For の末尾だけを使う（先頭は利用者が偽れるため）。
    nginx を通っていない（直接つないできた）ときは、ヘッダーを信用しない。"""
    direct = request.client.host if request.client else "?"
    if direct in ("127.0.0.1", "::1"):
        fwd = request.headers.get("x-forwarded-for", "")
        last = fwd.split(",")[-1].strip() if fwd else ""
        if last:
            return last
    return direct


@app.post("/ai/section")
def ai_section(request: Request, payload: dict = Body(...)):
    """n8n の各箱（体・技・心・総合）から呼ばれる。1つの分野のコメントを書く。
    指示文を自由に渡せるので、外（nginx 経由）からは呼べないようにする。
    同じVPSの n8n からの呼び出しは、nginx を通らないので X-Forwarded-For が付かない。"""
    direct = request.client.host if request.client else "?"
    if direct not in ("127.0.0.1", "::1") or request.headers.get("x-forwarded-for"):
        return JSONResponse({"ok": False, "error": "この入口はサーバーの中からだけ使えます"}, status_code=403)
    # n8n が受け取った利用者のIP（X-Forwarded-For の末尾）で数える。無ければ n8n 全体で数える
    client = str(payload.get("client") or "").split(",")[-1].strip() or "n8n"
    if _too_many(f"section:{client}", LLM_PER_HOUR * 4):
        return {"ok": False, "section": payload.get("section"), "text": None,
                "error": "しばらく時間をおいてからお試しください（1時間あたりの上限）"}
    try:
        return llm_comment.generate_section(
            str(payload.get("section") or ""), str(payload.get("instruction") or ""),
            payload.get("facts") if isinstance(payload.get("facts"), dict) else {})
    except Exception as e:      # ここで落ちても n8n の流れは止めない
        return {"ok": False, "section": payload.get("section"), "text": None,
                "error": f"内部エラー（{type(e).__name__}）"}


# --- AIチャット（アプリの「AIチャット」画面） -------------------------------------
# 有料の Gemini で答える。1日の回数の上限は chat_ai.py（1台20回・1回線100回・全体500回が既定）。
# device はアプリが端末ごとに作る目印（名前などは入っていない）。

def _chat_device(payload_or_query) -> str:
    d = str(payload_or_query or "").strip()
    return d if re.fullmatch(r"[A-Za-z0-9_-]{8,64}", d) else ""


@app.post("/chat")
def chat_post(request: Request, payload: dict = Body(...)):
    ip = _client_ip(request)
    if _too_many(f"chat:{ip}", 60):
        return {"ok": False, "error": "短い時間に送りすぎです。少し時間をおいてからお試しください。"}
    device = _chat_device(payload.get("device")) or f"ip:{ip}"
    try:
        persona = payload.get("persona") if payload.get("persona") in chat_ai.PERSONAS else "coach"
        return chat_ai.chat(payload.get("messages"), device, ip, persona, str(payload.get("memo") or ""))
    except Exception as e:      # ここで落ちてもアプリの画面は止めない
        return {"ok": False, "error": f"内部エラー（{type(e).__name__}）"}


@app.get("/chat/remaining")
def chat_remaining(request: Request, device: str = ""):
    ip = _client_ip(request)
    d = _chat_device(device) or f"ip:{ip}"
    return {"ok": True, "remaining": chat_ai.remaining(d, ip), "limit": chat_ai.PER_DEVICE}


@app.post("/comment")
def comment(request: Request, payload: dict = Body(...)):
    ip = _client_ip(request)
    if _too_many(ip):
        return {"ok": False, "comments": {}, "error": "しばらく時間をおいてからお試しください（1時間あたりの上限）"}
    facts = payload.get("facts") if isinstance(payload, dict) else None
    if not isinstance(facts, dict) or not facts:
        return {"ok": False, "comments": {}, "error": "facts がありません"}
    # 有料のAIなので、同じ分析（同じ事実）には1回だけ書く。どの端末から開いても、2回目からは保存した文章を返す
    key = hashlib.sha256(json.dumps(facts, ensure_ascii=False, sort_keys=True).encode("utf-8")).hexdigest()
    hit = _comment_cache_get(key)
    if hit:
        return {**hit, "cached": True}
    try:
        r = llm_comment.generate(facts)
    except Exception as e:      # ここで落ちてもアプリの画面は止めない
        return {"ok": False, "comments": {}, "error": f"内部エラー（{type(e).__name__}）"}
    if r.get("ok") and len(r.get("comments") or {}) >= 4:
        _comment_cache_put(key, {"ok": True, "comments": r["comments"], "rejected": {}, "error": None})
    return r


COMMENT_CACHE = os.path.join(os.environ.get("KENDO_DATA_DIR", "/root/kendo-data"), "comment_cache.json")
COMMENT_CACHE_DAYS = 800      # 1年分の成長を見比べられるよう、2年あまり残す
_comment_lock = threading.Lock()


def _comment_cache_load() -> dict:
    try:
        with open(COMMENT_CACHE, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}


def _comment_cache_get(key: str):
    with _comment_lock:
        row = _comment_cache_load().get(key)
    if row and time.time() - row.get("at", 0) < COMMENT_CACHE_DAYS * 86400:
        return row.get("result")
    return None


def _comment_cache_put(key: str, result: dict) -> None:
    with _comment_lock:
        all_ = _comment_cache_load()
        now = time.time()
        all_ = {k: v for k, v in all_.items() if now - v.get("at", 0) < COMMENT_CACHE_DAYS * 86400}
        all_[key] = {"at": now, "result": result}
        try:
            os.makedirs(os.path.dirname(COMMENT_CACHE), exist_ok=True)
            tmp = COMMENT_CACHE + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(all_, f, ensure_ascii=False)
            os.replace(tmp, COMMENT_CACHE)
        except OSError:
            pass


@app.get("/models")
def models():
    """アプリのモデル選択UI用。利用可能なティアと既定・実デバイスを返す。"""
    return {
        "engine": "rtmpose",
        "tiers": {k: os.path.basename(v[0]) for k, v in TIERS.items()},
        "default": DEFAULT_TIER,
        "device": _actual_device["value"] or DEVICE,
        "loaded": list(_pose.keys()),
    }


# 剣道の試合場は規格で一辺9〜11mの正方形（全日本剣道連盟 試合・審判規則）。
# 四隅を指定してもらえば、画面の座標を「床の上の実寸(メートル)」へ変換できる。
COURT_SIZE_DEFAULT = 11.0
# 人が1秒間に移動しうる現実的な上限(m/s)。踏み込みの瞬間でもこれを超えることはない。
# 画面上のピクセル距離と違い、実寸なら遠近に関わらず同じ基準で判定できる。
MAX_PLAYER_SPEED_MPS = 9.0


def build_court_homography(corners_norm, w, h, court_w, court_h):
    """試合場の四隅（画面の正規化座標）から、画面→床の実寸(m)への変換行列を作る。

    corners_norm は左上→右上→右下→左下 の順の [(x,y), ...]（0〜1）。
    カメラが動かない映像なら、この1つの行列を動画全体で使い回せる。
    """
    if not corners_norm or len(corners_norm) != 4:
        return None
    try:
        src = np.array([[float(x) * w, float(y) * h] for x, y in corners_norm], dtype=np.float32)
        dst = np.array(
            [[0.0, 0.0], [court_w, 0.0], [court_w, court_h], [0.0, court_h]], dtype=np.float32
        )
        return cv2.getPerspectiveTransform(src, dst)
    except Exception:
        return None


def floor_horizon_y(H, w):
    """床面の消失線（地平線）の画面上のY座標を、変換行列から求める。

    床の上に立つ人は、カメラから遠いほど小さく写り、その見た目の身長は
    「足元Y − 地平線Y」にほぼ比例する（ピンホールカメラの性質）。
    この関係を使うと、手前に立つ審判のように“床の上に居るはずがない大きさ”の
    人物を、物理的な根拠をもって除外できる。

    実装: 床(y=∞方向)の消失点は H の逆行列で無限遠点を写すことで得られる。
    画面左右2点ぶん求めて平均する（レンズ歪み等のばらつきを均すため）。
    """
    if H is None:
        return None
    try:
        Hi = np.linalg.inv(H)
        ys = []
        for X in (0.0, 1.0):
            # 床座標の無限遠方向 (X, 1, 0) を画面へ写す＝消失点
            v = Hi @ np.array([X, 1.0, 0.0], dtype=np.float64)
            if abs(v[2]) > 1e-9:
                ys.append(v[1] / v[2])
        if not ys:
            return None
        return float(sum(ys) / len(ys))
    except Exception:
        return None


def to_court_xy(H, px, py):
    """画面上の点(ピクセル)を床の実寸(m)へ。H が無ければ None。"""
    if H is None:
        return None
    try:
        v = H @ np.array([px, py, 1.0], dtype=np.float64)
        if abs(v[2]) < 1e-9:
            return None
        return (float(v[0] / v[2]), float(v[1] / v[2]))
    except Exception:
        return None


def in_court(court_xy, court_w, court_h, margin=1.5):
    """床の実寸座標が試合場の中（少しの余白込み）にあるか。

    余白を持たせるのは、境界際で打ち合う場面や、四隅の指定が多少ずれても
    選手を取りこぼさないため。審判は通常この余白より外側に立つ。
    """
    if court_xy is None:
        return True                      # 変換できないときは絞り込まない（従来通り）
    x, y = court_xy
    return -margin <= x <= court_w + margin and -margin <= y <= court_h + margin


def in_roi(cx, foot_y, roi):
    """検出した人物が、指定された試合場エリアの中にいるか。

    判定は「足元（bboxの下端中央）」で行う。頭や竹刀が枠から出ていても、
    立っている位置がコート内なら対象にしたいため。roi が None なら常に True。
    """
    if not roi:
        return True
    x1, y1, x2, y2 = roi
    return x1 <= cx <= x2 and y1 <= foot_y <= y2


def recover_missing(video_path, per_frame, assignments, pose_model, fps, max_seconds, max_move):
    """見失ったフレームを、予測した枠への姿勢推定で拾い直す。

    検出器が2人を1つの枠にまとめてしまう鍔迫り合いでは、片方が結果に出てこない。
    しかし本人はその枠の中に確かに居るので、前後の確定位置から枠を予測して
    姿勢推定だけを走らせれば骨格を取り出せる。動画をもう一度読み直す分だけ遅くなるが、
    撮り方を変えられない以上、隠れた区間を埋める最も確実な手段。
    """
    try:
        want, traj_a, traj_b, _ = missing_boxes(assignments, max_court_move=max_move)
    except Exception:
        return []
    if not want:
        return []

    by_frame = {}
    for i, role, box in want:
        by_frame.setdefault(i, []).append((role, box))

    out = []
    cap = cv2.VideoCapture(video_path)
    try:
        vfps = cap.get(cv2.CAP_PROP_FPS) or 30
        step = max(1, int(round(vfps / fps)))
        idx = 0
        n = 0
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            if idx / vfps > max_seconds:
                break
            if idx % step == 0:
                items = by_frame.get(n)
                if items:
                    h, w = frame.shape[:2]
                    boxes = np.array([[b[0] * w, b[1] * h, b[2] * w, b[3] * h]
                                      for _, b in items], dtype=np.float32)
                    kps, scores = pose_batch(pose_model, frame, boxes)
                    for k, (role, b) in enumerate(items):
                        conf = _mean(list(scores[k]))
                        if conf is None or conf < 0.35:
                            continue          # 何も写っていない枠に無理やり出した骨格は捨てる
                        x1, y1, x2, y2 = boxes[k]
                        joints = kpts_to_joints(kps[k], scores[k], w, h)
                        out.append((n, role, {
                            "joints": joints,
                            "cx": (x1 + x2) / 2.0 / w,
                            "cy": (y1 + y2) / 2.0 / h,
                            "h": (y2 - y1) / h,
                            "bbox": (x1 / w, y1 / h, x2 / w, y2 / h),
                            "torso_v": torso_brightness(frame, (x1, y1, x2, y2), w, h),
                            "skin": face_skin_ratio(frame, kps[k], w, h),
                            "court_xy": None,
                            "kconf": conf,
                        }))
                n += 1
            idx += 1
    finally:
        cap.release()
    return out


REPOSE_MAX = 3000           # 選手の枠で骨格を取り直すのは最大この数まで（長い動画で時間がかかりすぎないように）
REPOSE_MIN_CONF = 0.35      # 取り直した骨格の平均信頼度がこれ未満なら使わない（何も写っていない枠に無理に出した骨格）


def repose_players(video_path, targets, det_model, pose_model, fps, max_seconds):
    """選手が決まった後、骨格が取れなかった・見失ったコマで、選手の枠の中を検出し直して骨格を取る。

    targets: [(コマ, 役, 枠(正規化 xyxy), 理由)]（player_select.build_frames の repose）
    枠を少し広げて切り抜き、その中で人物を検出し直す。予測した枠と重なる人が見つかればその枠で、
    見つからなければ予測した枠のまま骨格を推定する。戻り値 [(コマ, 役, 検出dict)]"""
    if not targets:
        return []
    by_frame = {}
    for f, r, box, _why in targets[:REPOSE_MAX]:
        by_frame.setdefault(f, []).append((r, box))
    out = []
    cap = cv2.VideoCapture(video_path)
    try:
        vfps = cap.get(cv2.CAP_PROP_FPS) or 30
        step = max(1, int(round(vfps / fps)))
        idx = n = 0
        while by_frame:
            ok, frame = cap.read()
            if not ok or idx / vfps > max_seconds:
                break
            if idx % step == 0:
                items = by_frame.pop(n, None)
                if items:
                    H, W = frame.shape[:2]
                    boxes = []
                    for r, b in items:
                        bw, bh = b[2] - b[0], b[3] - b[1]
                        pad = player_select.REDETECT_PAD
                        x1, y1 = max(0, int((b[0] - pad * bw) * W)), max(0, int((b[1] - pad * bh) * H))
                        x2, y2 = min(W, int((b[2] + pad * bw) * W)), min(H, int((b[3] + pad * bh) * H))
                        best = None
                        if x2 - x1 > 8 and y2 - y1 > 8:
                            try:
                                found, _ = detect_people(det_model, frame[y1:y2, x1:x2])
                            except Exception:
                                found = []
                            want = (b[0] * W, b[1] * H, b[2] * W, b[3] * H)
                            for fb in found:
                                cand = (fb[0] + x1, fb[1] + y1, fb[2] + x1, fb[3] + y1)
                                ov = _box_iou(cand, want)
                                if ov >= 0.3 and (best is None or ov > best[0]):
                                    best = (ov, cand)
                        boxes.append(best[1] if best else (b[0] * W, b[1] * H, b[2] * W, b[3] * H))
                    arr = np.array(boxes, dtype=np.float32)
                    kps, scores = pose_batch(pose_model, frame, arr)
                    for k, (r, _b) in enumerate(items):
                        conf = _mean(list(scores[k]))
                        if conf is None or conf < REPOSE_MIN_CONF:
                            continue
                        x1, y1, x2, y2 = (float(v) for v in arr[k])
                        out.append((n, r, {
                            "joints": kpts_to_joints(kps[k], scores[k], W, H),
                            "kconf": conf,
                            "bbox": (x1 / W, y1 / H, x2 / W, y2 / H),
                        }))
                n += 1
            idx += 1
    finally:
        cap.release()
    return out


def _box_iou(a, b):
    ix = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    u = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return inter / u if u > 0 else 0.0


def _process_video(video_path, fps, max_seconds, tgts, tier, want_debug, progress_cb=None, roi=None,
                   court_corners=None, court_w=COURT_SIZE_DEFAULT, court_h=COURT_SIZE_DEFAULT):
    """動画1本を解析して結果dictを返す（処理の本体・同期）。

    短い動画は /extract から、長い動画（数分）は /jobs のバックグラウンド処理から呼ばれる。
    progress_cb(processed, total) を渡すと、サンプリング1フレームごとに進捗を通知する。
    roi=(x1,y1,x2,y2) を渡すと、その範囲（試合場）に足元がある人物だけを解析対象にする。
    会場全体を映した映像では、隣のコートの選手や審判・観客が大量に写り込んで追跡が
    乱れるため、コートを指定できると精度が大きく上がる（実測: 平均16.3人→4.6人）。
    """
    det_model = get_det()
    pose_model = get_pose(tier)

    cap = None
    court_H = None      # 画面→床の実寸(m) 変換。四隅が指定された時だけ作る
    horizon_y = None    # 床面の消失線（Y座標, px）。見た目の身長の妥当性判定に使う
    try:
        cap = cv2.VideoCapture(video_path)
        vfps = cap.get(cv2.CAP_PROP_FPS) or 30
        step = max(1, int(round(vfps / fps)))
        # 進捗計算用の総サンプル数（動画長と max_seconds の短い方から求める）
        total_src = cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0
        limit_src = max_seconds * vfps
        span = min(total_src, limit_src) if total_src > 0 else limit_src
        total_samples = max(1, int(span / step))

        per_frame = []  # 各サンプルフレームの検出リスト [{"joints":..., "cx":..., "cy":..., "h":...}]
        # 選手の見た目を覚えて追う仕組み（player_reid.py）。タップ指定が無く、部品がそろっているときだけ使う
        reid_on = (not tgts) and player_reid.available() and os.environ.get("KENDO_REID", "1") != "0"
        reid_error = None
        reid_time = {"features": 0.0, "track": 0.0, "cache": 0.0}   # 段階ごとの時間（秒。診断用）
        reid_frames = None
        reid_seed = None
        reid_info = None
        sel_frames = None       # 対戦選手の認識（player_select.py）の結果
        sel_info = None
        sel_rows = None
        sel_error = None
        sampled_times = []  # 元動画上の秒。GT は browser currentTime 秒なので必ず保持する。
        idx = 0
        truncated = False
        t_start = time.monotonic()
        # 映像の切り替え・暗転・スロー再生の印（打突を数えない場面。scene_cuts.py）
        scene_watch = scene_cuts.SceneWatch()
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            if idx / vfps > max_seconds:
                break
            if POSE_TIME_BUDGET > 0 and (time.monotonic() - t_start) > POSE_TIME_BUDGET:
                truncated = True  # 処理時間の上限に到達。ここまでの結果を返す
                break
            try:
                scene_watch.feed(frame)
            except Exception:
                pass
            if idx % step == 0:
                scene_watch.mark()
                pts_ms = cap.get(cv2.CAP_PROP_POS_MSEC)
                sampled_times.append((pts_ms / 1000.0) if pts_ms and pts_ms >= 0 else (idx / vfps))
                h, w = frame.shape[:2]
                if court_H is None and court_corners:
                    court_H = build_court_homography(court_corners, w, h, court_w, court_h)
                    horizon_y = floor_horizon_y(court_H, w)
                # 人物検出(YOLOX) → 検出枠ごとに姿勢推定(RTMPose)。追跡は自前で行う。
                bboxes, det_scores = detect_people(det_model, frame)  # (N,4) xyxy（画素座標）, (N,) or None
                det = []
                if len(bboxes) > 0:
                    keypoints, scores = pose_batch(pose_model, frame, bboxes)  # (N,17,2),(N,17)
                    for i in range(len(bboxes)):
                        kxy = keypoints[i]  # (17,2)
                        x1, y1, x2, y2 = (float(v) for v in bboxes[i])
                        cx = ((x1 + x2) / 2.0) / w
                        cy = ((y1 + y2) / 2.0) / h
                        # 試合場エリアが指定されていれば、その外に立っている人物は無視する。
                        # （隣のコートの選手・審判・観客を最初から候補に入れないため）
                        if not in_roi(cx, y2 / h, roi):
                            continue
                        # 四隅指定があれば、足元を床の実寸(m)に変換して試合場の内外で絞る。
                        # 画面上の矩形と違い、遠近が補正されるので奥のコートを正しく除外できる。
                        cxy = to_court_xy(court_H, (x1 + x2) / 2.0, y2)
                        if court_H is not None and not in_court(cxy, court_w, court_h):
                            continue
                        joints = kpts_to_joints(kxy, scores[i], w, h)
                        skin = face_skin_ratio(frame, kxy, w, h)
                        wrist = _mean([
                            joints["left_wrist"]["visibility"],
                            joints["right_wrist"]["visibility"],
                        ])
                        # 【第1段階】ここでは誰も除外しない。
                        # 「剣士らしくない人物を捨てる」のではなく、全員を候補として残し、
                        # 判定材料（肌色率・信頼度・中央からの距離）だけを記録して後段に渡す。
                        det.append({
                            "joints": joints,
                            "cx": cx,
                            "cy": cy,
                            "h": (y2 - y1) / h,
                            "bbox": (x1 / w, y1 / h, x2 / w, y2 / h),  # 追跡のIoU計算用（正規化）
                            # 見た目の指紋（服装の色分布）。混雑した映像で本人を識別し続けるために使う
                            "appearance": appearance_feature(frame, (x1, y1, x2, y2), w, h),
                            # 胴体の明度。防具の選手は暗く、白シャツの審判は明るい
                            "torso_v": torso_brightness(frame, (x1, y1, x2, y2), w, h),
                            # 床の上の実寸位置(m)。四隅を指定した時だけ入る。
                            # 遠近によらず同じ尺度で距離・速度を測れるので、追跡の判定が安定する。
                            "court_xy": cxy,
                            # 見た目の身長 ÷ (足元Y − 地平線Y)。床に立つ人なら誰でもほぼ同じ値になる。
                            # 手前を横切る審判のようにカメラに近すぎる人物は、この値が大きく外れる。
                            "height_ratio": (
                                (y2 - y1) / (y2 - horizon_y)
                                if horizon_y is not None and (y2 - horizon_y) > 1e-6
                                else None
                            ),
                            # --- 診断情報（除外には使わない） ---
                            "skin": skin,                                   # 顔の肌色率。高い=素顔(審判/観客)の疑い
                            "bare": (skin is not None and skin > BARE_FACE_THR),
                            "kconf": _mean(scores[i]),                      # 姿勢推定の平均信頼度
                            "det_score": (float(det_scores[i]) if det_scores is not None else None),  # 人物検出の信頼度
                            "wrist": wrist,                                 # 手首の平均信頼度
                            "center_dist": ((cx - 0.5) ** 2 + (cy - 0.5) ** 2) ** 0.5,
                        })
                if det and not reid_on:
                    try:   # 服の色（①②を見分ける。player_select.py が使う）
                        for d_, c_ in zip(det, player_reid.color_features(frame, det)):
                            d_["color"] = c_
                    except Exception:
                        pass
                if reid_on and det:
                    # 体の見た目（全員）と面の確率（3コマに1コマ）。動画を読み直さないよう、ここで計算する
                    _t0 = time.monotonic()
                    try:
                        for d_, f_ in zip(det, player_reid.body_features(frame, det)):
                            d_["feat"] = f_
                        for d_, c_ in zip(det, player_reid.color_features(frame, det)):
                            d_["color"] = c_     # 服の色（①②を見分ける）
                        if len(per_frame) % player_reid.MEN_EVERY == 0:
                            for d_, m_ in zip(det, player_reid.head_men_prob(frame, det)):
                                d_["menp"] = m_
                    except Exception as e:  # 失敗したら今までの追跡に戻す
                        reid_on = False
                        reid_error = f"{type(e).__name__}: {e}"
                    reid_time["features"] += time.monotonic() - _t0
                per_frame.append(det)
                if progress_cb is not None:
                    progress_cb(len(per_frame), total_samples)
            idx += 1
        cap.release()

        # --- 床に立つ人として不自然な大きさの人物を除外する（四隅指定がある時だけ）---
        # 床に立つ人は「見た目の身長 ÷ (足元Y − 地平線Y)」がほぼ一定になる。
        # カメラのすぐ手前を横切る審判・観客はこの値が大きく外れるので、
        # 全体の中央値から離れすぎるものを落とす。遠近を正しく考慮した判定になる。
        height_outliers = 0
        if court_H is not None and horizon_y is not None:
            ratios = [p["height_ratio"] for d in per_frame for p in d if p.get("height_ratio")]
            if len(ratios) >= 20:
                ratios.sort()
                med = ratios[len(ratios) // 2]
                lo, hi = med * 0.55, med * 1.9
                for d in per_frame:
                    keep = []
                    for p in d:
                        r = p.get("height_ratio")
                        if r is not None and not (lo <= r <= hi):
                            height_outliers += 1
                            continue
                        keep.append(p)
                    d[:] = keep

        # タップした各選手を、前フレームの位置に近い人物で追跡。
        # まずタップ位置から開始し、追跡中のIDが消えても近い人物へ付け直す（再取得）。
        # 近すぎない人物（審判等）を拾わないよう、再取得は radius 以内のみ。
        frames_out = []
        tracking_info = {"mode": "tap_targets"}  # 追跡・選手選定の結果（診断用）
        if tgts:
            frames_out, tap_info = track_taps(per_frame, tgts)
            tracking_info.update(tap_info)
        else:
            # 指定なし：全員にIDを付けて追跡し、履歴から「対戦しているペア」を選んで固定する。
            # フレームごとに選び直さないので、選手が途中で入れ替わらない。
            # 四隅が指定されていれば、1フレームで人が動ける実寸の上限で足切りする
            max_move = (MAX_PLAYER_SPEED_MPS / max(1e-6, fps)) if court_H is not None else None
            # 開発時に追跡ロジックだけを繰り返し検証できるよう、検出結果を保存できる。
            # 通常運用では環境変数が無いので何もしない。
            dump_path = os.environ.get("KENDO_DUMP_DETECTIONS")
            if dump_path:
                import pickle
                with open(dump_path, "wb") as f:
                    pickle.dump({"per_frame": per_frame, "max_move": max_move}, f)
            # 対戦選手の認識（player_select.py）: 人物検出 → 2人組として選ぶ → 動画全体で追い直す → 選手の枠で骨格。
            # KENDO_SELECT=reid にすると今までの順（見た目を覚えて追う仕組み → 今までの追跡）に戻せる
            if SELECT_MODE == "select":
                _t0 = time.monotonic()
                try:
                    ps_assign, _, _ = run_tracking(per_frame, max_court_move=max_move)
                    sel_frames, sel_repose, sel_info, sel_rows = player_select.run(per_frame, ps_assign)
                    if sel_frames is not None:
                        # 骨格が取れなかった・見失ったコマは、選手の枠の中で人物を検出し直して骨格を取る
                        _t1 = time.monotonic()
                        rec = repose_players(video_path, sel_repose, det_model, pose_model, fps, max_seconds)
                        sel_info["repose_filled"] = player_select.apply_repose(sel_frames, rec)
                        sel_info["repose_sec"] = round(time.monotonic() - _t1, 1)
                    sel_info["log_file"] = player_select.write_log(sel_rows, {
                        k: sel_info.get(k) for k in ("ok", "pair_tracks", "pair_score", "runner_up", "needs_confirm",
                                                     "shown", "filled_from_other_ids", "swaps_fixed",
                                                     "repose_targets", "repose_filled")})
                except Exception as e:
                    sel_frames = None
                    sel_error = f"{type(e).__name__}: {e}"
                reid_time["select"] = time.monotonic() - _t0
            if sel_frames is not None:
                pass
            elif reid_on:
                # 見た目を覚えて追う仕組み。出発点が見つからない・失敗したときは今までの追跡
                _t0 = time.monotonic()
                try:
                    seed = player_reid.propose_seed(per_frame)
                    if seed is not None:
                        feats = [[d.get("feat") for d in fr] for fr in per_frame]
                        reid_frames, reid_info = player_reid.track(per_frame, feats, seed[0], seed[1])
                        reid_seed = seed
                except Exception as e:
                    reid_frames = None
                    reid_error = f"{type(e).__name__}: {e}"
                reid_time["track"] = time.monotonic() - _t0
            if sel_frames is not None:
                frames_out = sel_frames
                tracking_info = dict(sel_info)
            elif reid_frames is not None:
                # 新しい追跡がうまくいったときは、今までの追跡（動画を読み直して姿勢を取り直す重い処理を含む）は動かさない
                frames_out = reid_frames
                tracking_info = dict(reid_info)
            else:
                assignments, summaries, merged = run_tracking(per_frame, max_court_move=max_move)
                id_a, id_b, pair_debug = select_player_pair(summaries, assignments)
                # 見失った区間は「このあたりに居るはず」という枠を予測し、そこへ姿勢推定を
                # かけ直して拾う。鍔迫り合いで2人が1つの枠に融合する場面を埋めるため。
                recovered = recover_missing(video_path, per_frame, assignments, pose_model,
                                            fps, max_seconds, max_move)
            if sel_frames is not None or reid_frames is not None:
                pass
            elif id_a is not None:
                frames_out, lock_info = emit_frames(assignments, id_a, id_b,
                                                    max_court_move=max_move,
                                                    recovered=recovered)
                tracking_info = {
                    "mode": "auto_pair",
                    "player_a_track_id": id_a,
                    "player_b_track_id": id_b,
                    "tracks_total": len(summaries),
                    "tracks_merged": merged,
                    **lock_info,
                    **pair_debug,
                }
            else:
                # ペアが成立しない（人が少ない等）→ 単独スコア上位を最大2人まで
                ranked = sorted(summaries.values(), key=score_track, reverse=True)[:2]
                ids = [s["track_id"] for s in ranked]
                if ids:
                    frames_out, _ = emit_frames(assignments, ids[0], ids[-1], max_court_move=max_move)
                else:
                    frames_out = [{"poses": []} for _ in per_frame]
                tracking_info = {
                    "mode": "fallback_single",
                    "tracks_total": len(summaries),
                    "tracks_merged": merged,
                    **pair_debug,
                }

        # --- 診断サマリ（第1段階の合格条件「検出0のフレームが無い」を確認するため常に返す） ---
        counts = [len(d) for d in per_frame]
        zero_idx = [i for i, n in enumerate(counts) if n == 0]
        flat = [p for d in per_frame for p in d]
        diagnostics = {
            "det_score_thr": DET_SCORE_THR,
            "bare_face_thr": BARE_FACE_THR,
            "roi": list(roi) if roi else None,
            "court": (
                {
                    "used": court_H is not None,
                    "size_m": court_w,
                    "horizon_y": round(horizon_y, 1) if horizon_y is not None else None,
                    "height_outliers_removed": height_outliers,
                }
                if court_corners else None
            ),
            "tier": tier,
            "device": _actual_device["value"],
            "sampled_frames": len(per_frame),
            "detections_total": len(flat),
            "people_per_frame_avg": round(_mean(counts), 2) if counts else 0.0,
            "people_per_frame_max": max(counts) if counts else 0,
            "frames_with_zero": len(zero_idx),
            "zero_frame_indices_head": zero_idx[:20],
            "bare_flagged": sum(1 for p in flat if p["bare"]),
            "skin_undeterminable": sum(1 for p in flat if p["skin"] is None),
            "kconf_avg": round(_mean([p["kconf"] for p in flat]), 3) if flat else 0.0,
            "wrist_conf_avg": round(_mean([p["wrist"] for p in flat]), 3) if flat else 0.0,
            "tracking": tracking_info,
        }
        # 仕上げ: 2人が重なったコマは骨格を出さない／見失った間を前後からつなぐ（stabilize.py）
        try:
            frames_out, stab_info = stabilize_frames(frames_out, fps)
            diagnostics["stabilize"] = stab_info
        except Exception as e:
            diagnostics["stabilize"] = {"error": str(e)}

        # 骨格が出せなかった理由の内訳（選手ごと）。UIで「なぜ見えないか」を示すために使う。
        try:
            reasons = [{}, {}]
            for fr in frames_out:
                st = fr.get("status")
                if not st:
                    continue
                for i in range(min(2, len(st))):
                    reasons[i][st[i]] = reasons[i].get(st[i], 0) + 1
            diagnostics["status_counts"] = reasons
        except Exception:
            pass

        for i, fr in enumerate(frames_out):
            fr["source_time_sec"] = float(sampled_times[i] if i < len(sampled_times) else i / fps)

        # 切り替え・暗転・スローの印をコマに付ける（立っている印だけ。アプリはこのコマの近くの打突を数えない）
        try:
            scene_marks = scene_watch.finish()
            for i, fr in enumerate(frames_out):
                if i < len(scene_marks):
                    for k, v in scene_marks[i].items():
                        if v:
                            fr[k] = True
            diagnostics["scene"] = scene_cuts.summary(scene_marks)
        except Exception as e:
            diagnostics["scene"] = {"error": str(e)}

        snd_events = None
        # 音と骨格で見つけた打突らしさをコマに付ける（strike_sound.py）。音が無い・ffmpeg が無いときは付けない
        try:
            _t0 = time.monotonic()
            diagnostics["strike_sound"] = strike_sound.annotate(video_path, frames_out, fps)
            snd_events = diagnostics["strike_sound"].pop("events", None)
            diagnostics["strike_sound"]["sec"] = round(time.monotonic() - _t0, 1)
        except Exception as e:
            diagnostics["strike_sound"] = {"enabled": False, "error": str(e)}

        # 竹刀の位置を足す（動画を読み直す第2パス）。既定では無効。
        # 竹刀の検出はまだ実用水準に達しておらず、誤った線を出す方が害が大きい。
        try:
            diagnostics["shinai"] = shinai_detect.annotate(video_path, frames_out, fps)
        except Exception as e:
            diagnostics["shinai"] = {"enabled": False, "error": str(e)}

        result = {"frames": frames_out, "pose_fps": fps, "truncated": truncated, "diagnostics": diagnostics}
        if reid_error:
            diagnostics["reid_error"] = reid_error
        if sel_error:
            diagnostics["select_error"] = sel_error
        diagnostics["timing"] = {"total": round(time.monotonic() - t_start, 1),
                                 **{k: round(v, 1) for k, v in reid_time.items()}}
        # 画面で「この2人で合っていますか？」と確かめ、違えば /retrack で選び直せるようにする
        if not tgts and per_frame:
            try:
                if sel_frames is not None and sel_info.get("seed_frame") is not None:
                    seed_f, chosen = sel_info["seed_frame"], sel_info["seed"]
                elif reid_frames is not None:
                    seed_f, chosen = reid_seed
                else:
                    seed_f, chosen = _fallback_seed(per_frame, frames_out)
                if seed_f is not None:
                    _t0 = time.monotonic()
                    result["reid"] = {
                        "token": player_reid.save_cache(per_frame, fps, sampled_times),
                        "seed_frame": int(seed_f),
                        "seed_time": float(sampled_times[seed_f] if seed_f < len(sampled_times) else seed_f / fps),
                        "chosen": [int(c) for c in chosen],
                        "candidates": player_reid.candidates(per_frame[seed_f]),
                        # 自動の選択に自信が無い（1位と2位の組が近い等）。画面で確かめてもらう
                        "needs_confirm": bool(sel_info.get("needs_confirm")) if sel_frames is not None else True,
                    }
                    if snd_events:      # 選び直したあとも音の打突を付け直せるように
                        strike_sound.save_events(player_reid.CACHE_DIR, result["reid"]["token"], snd_events)
                    diagnostics["timing"]["cache"] = round(time.monotonic() - _t0, 1)
            except Exception as e:
                diagnostics["reid_cache_error"] = f"{type(e).__name__}: {e}"

        # debug=1 のときだけ、人物ごとの明細を返す（重いので既定は返さない）。
        if want_debug and sel_rows is not None:
            # 全人物の 枠・検出の信頼度・骨格の信頼度・選手らしさ・選ばなかった理由
            result["selection_log"] = sel_rows
        if want_debug:
            result["debug_frames"] = [
                {
                    "frame": i,
                    "count": len(det),
                    "people": [
                        {
                            "id": j,
                            "cx": round(p["cx"], 3),
                            "cy": round(p["cy"], 3),
                            "h": round(p["h"], 3),
                            "center_dist": round(p["center_dist"], 3),
                            "kconf": round(p["kconf"], 3),
                            "wrist": round(p["wrist"], 3),
                            "skin": (round(p["skin"], 3) if p["skin"] is not None else None),
                            "bare": p["bare"],
                        }
                        for j, p in enumerate(det)
                    ],
                }
                for i, det in enumerate(per_frame)
            ]
        return result
    finally:
        if cap is not None:
            cap.release()


def _fallback_seed(per_frame, frames_out):
    """新しい追跡の出発点が見つからなかったとき、今までの追跡で2人とも出ていて離れているコマを、確かめる場面にする。
    出した骨格の関節は検出のものをそのまま使っているので、同じものを指す検出の番号を探す。"""
    for i, fr in enumerate(frames_out):
        ps = fr.get("poses") or []
        if len(ps) < 2 or not ps[0] or not ps[1] or i >= len(per_frame):
            continue
        idx = [next((j for j, d in enumerate(per_frame[i]) if d["joints"] is p), None) for p in ps[:2]]
        if None in idx or idx[0] == idx[1]:
            continue
        a, b = per_frame[i][idx[0]], per_frame[i][idx[1]]
        if player_reid.available() and (a.get("feat") is None or b.get("feat") is None):
            continue
        if ((a["cx"] - b["cx"]) ** 2 + (a["cy"] - b["cy"]) ** 2) ** 0.5 >= player_reid.SEP * max(a["h"], b["h"]):
            return i, idx
    return None, None


async def _save_upload(file: UploadFile) -> str:
    """アップロードされた動画を一時ファイルへ保存し、そのパスを返す。"""
    data = await file.read()
    tmp = tempfile.NamedTemporaryFile(delete=False, suffix=".mp4")
    tmp.write(data)
    tmp.close()
    return tmp.name


def _cleanup(path: str):
    """一時ファイルを消す。Windowsでは掴まれたままのことがあるので失敗は無視する
    （ここで例外を投げると本来のエラーが握り潰されて原因不明の500になるため）。"""
    try:
        os.unlink(path)
    except OSError:
        pass


def parse_court(court_str):
    """試合場の四隅 "[[x,y],[x,y],[x,y],[x,y]]"（正規化・左上→右上→右下→左下）を読む。"""
    s = (court_str or "").strip()
    if not s:
        return None
    try:
        pts = json.loads(s)
        if not isinstance(pts, list) or len(pts) != 4:
            return None
        out = []
        for p in pts:
            if isinstance(p, dict):
                x, y = float(p["x"]), float(p["y"])
            else:
                x, y = float(p[0]), float(p[1])
            out.append((x, y))
        return out
    except Exception:
        return None


def parse_roi(roi_str):
    """"x1,y1,x2,y2"（正規化0〜1）を受け取り、正規化タプルにする。不正なら None。"""
    s = (roi_str or "").strip()
    if not s:
        return None
    try:
        vals = json.loads(s) if s.startswith("[") else [float(v) for v in s.split(",")]
        if len(vals) != 4:
            return None
        x1, y1, x2, y2 = (float(v) for v in vals)
        x1, x2 = min(x1, x2), max(x1, x2)
        y1, y2 = min(y1, y2), max(y1, y2)
        # 明らかに範囲外／面積ゼロの指定は無効扱い（全体を対象にする）
        if not (0.0 <= x1 < x2 <= 1.0 and 0.0 <= y1 < y2 <= 1.0):
            return None
        return (x1, y1, x2, y2)
    except Exception:
        return None


@app.post("/extract")
async def extract(
    file: UploadFile = File(...),
    fps: float = Form(10),
    max_seconds: float = Form(MAX_SECONDS_DEFAULT),
    targets: str = Form(""),
    model: str = Form(""),
    debug: str = Form(""),
    roi: str = Form(""),
    court: str = Form(""),
    court_size: float = Form(COURT_SIZE_DEFAULT),
):
    """同期版。接続したまま処理するので、長い動画は /jobs を使うこと。"""
    want_debug = str(debug).strip().lower() in ("1", "true", "yes", "on")
    tgts = json.loads(targets) if targets else []
    tier = resolve_tier(model)
    path = await _save_upload(file)
    _set_user_analysis(1)
    try:
        return _process_video(
            path, fps, max_seconds, tgts, tier, want_debug,
            roi=parse_roi(roi), court_corners=parse_court(court),
            court_w=court_size, court_h=court_size,
        )
    finally:
        _set_user_analysis(-1)
        _cleanup(path)


# ---------------------------------------------------------------------
# 非同期ジョブAPI（数分の動画向け）
#
# 3分の動画は 5fps で約80秒、10fps で約160秒かかる。HTTP接続を掴んだまま
# 処理すると進捗が出せず、途中で切れると全部やり直しになる。そこで
#   POST /jobs        → jobId を即返し、裏で処理
#   GET  /jobs/{id}   → 進捗（何フレーム処理したか）
#   GET  /jobs/{id}/result → 完了後の結果
# の3本立てにする。
# ---------------------------------------------------------------------
_jobs: dict = {}          # job_id -> 状態
JOB_KEEP_SECONDS = 3600   # 完了したジョブを保持する時間（メモリ解放のため）


def _run_job(job_id: str, path: str, fps, max_seconds, tgts, tier, want_debug, roi=None):
    job = _jobs.get(job_id)
    if job is None:
        _cleanup(path)
        return
    job["status"] = "running"
    job["started_at"] = time.time()
    _set_user_analysis(1)

    def on_progress(done, total):
        job["processed"] = done
        job["total"] = total
        job["progress"] = round(done / total * 100) if total else 0

    try:
        job["result"] = _process_video(path, fps, max_seconds, tgts, tier, want_debug, on_progress, roi=roi)
        job["status"] = "done"
        job["progress"] = 100
    except Exception as e:  # 失敗も状態として残す（クライアントが理由を出せるように）
        job["status"] = "error"
        job["error"] = f"{type(e).__name__}: {e}"
    finally:
        _set_user_analysis(-1)
        job["finished_at"] = time.time()
        _cleanup(path)
        _purge_old_jobs()


def _purge_old_jobs():
    now = time.time()
    for jid, j in list(_jobs.items()):
        done_at = j.get("finished_at")
        if done_at and now - done_at > JOB_KEEP_SECONDS:
            del _jobs[jid]


@app.post("/jobs")
async def create_job(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    fps: float = Form(10),
    max_seconds: float = Form(MAX_SECONDS_DEFAULT),
    targets: str = Form(""),
    model: str = Form(""),
    debug: str = Form(""),
    roi: str = Form(""),
):
    """動画を受け取り、解析ジョブを開始して jobId を返す（すぐ返る）。"""
    want_debug = str(debug).strip().lower() in ("1", "true", "yes", "on")
    tgts = json.loads(targets) if targets else []
    tier = resolve_tier(model)
    roi_t = parse_roi(roi)
    path = await _save_upload(file)

    job_id = uuid.uuid4().hex
    _jobs[job_id] = {
        "job_id": job_id,
        "status": "queued",
        "progress": 0,
        "processed": 0,
        "total": 0,
        "created_at": time.time(),
    }
    background_tasks.add_task(_run_job, job_id, path, fps, max_seconds, tgts, tier, want_debug, roi_t)
    return {"jobId": job_id, "status": "queued"}


@app.get("/jobs/{job_id}")
def get_job(job_id: str):
    """進捗を返す（結果本体は含めない＝ポーリングを軽くするため）。"""
    job = _jobs.get(job_id)
    if job is None:
        return JSONResponse({"error": "job not found"}, status_code=404)
    return {
        "jobId": job_id,
        "status": job["status"],
        "progress": job.get("progress", 0),
        "processed": job.get("processed", 0),
        "total": job.get("total", 0),
        "error": job.get("error"),
    }


@app.get("/jobs/{job_id}/result")
def get_job_result(job_id: str):
    """完了したジョブの結果（/extract と同じ形）を返す。"""
    job = _jobs.get(job_id)
    if job is None:
        return JSONResponse({"error": "job not found"}, status_code=404)
    if job["status"] == "error":
        return JSONResponse({"error": job.get("error", "unknown error")}, status_code=500)
    if job["status"] != "done":
        return JSONResponse(
            {"error": "not finished", "status": job["status"], "progress": job.get("progress", 0)},
            status_code=409,
        )
    return job["result"]


@app.post("/retrack")
def retrack(body: dict = Body(...)):
    """画面で選び直した2人を出発点に、骨格を追い直す（検出は /extract・/jobs のときに保存したものを使う）。"""
    cached = player_reid.load_cache(str(body.get("token") or ""))
    if cached is None:
        return JSONResponse({"error": "選び直しの情報が見つかりません（時間がたって消えた可能性があります）"}, status_code=404)
    per_frame, feats, fps, sampled_times = cached
    try:
        frame = int(body.get("frame"))
        idx = [int(v) for v in body.get("idx")]
    except Exception:
        return JSONResponse({"error": "frame と idx（2人の番号）を指定してください"}, status_code=400)
    if not (0 <= frame < len(per_frame)) or len(idx) != 2 or idx[0] == idx[1] \
            or not all(0 <= j < len(per_frame[frame]) for j in idx):
        return JSONResponse({"error": "選んだ場面か人の番号が正しくありません"}, status_code=400)
    try:
        frames_out, info = player_reid.track(per_frame, feats, frame, idx)
    except ValueError as e:
        # 見た目の特徴が無い・例が足りないときは、指定された2人を出発点に player_select.py で追い直す
        try:
            frames_out, _, info, _ = player_select.run(per_frame, forced_seed=(frame, idx))
        except Exception:
            frames_out = None
        if frames_out is None:
            return JSONResponse({"error": str(e)}, status_code=400)
    frames_out, stab_info = stabilize_frames(frames_out, fps)
    for i, fr in enumerate(frames_out):
        fr["source_time_sec"] = float(sampled_times[i] if i < len(sampled_times) else i / fps)
    diag = {"tracking": info, "stabilize": stab_info}
    try:
        ev = strike_sound.load_events(player_reid.CACHE_DIR, str(body.get("token")))
        if ev:
            diag["strike_sound"] = strike_sound.annotate("", frames_out, fps, events=ev)
            diag["strike_sound"].pop("events", None)
    except Exception as e:
        diag["strike_sound"] = {"enabled": False, "error": str(e)}
    return {"frames": frames_out, "pose_fps": fps, "diagnostics": diag}


@app.delete("/jobs/{job_id}")
def delete_job(job_id: str):
    """結果を受け取った後に呼ぶとメモリを解放できる（呼ばなくても一定時間で消える）。"""
    _jobs.pop(job_id, None)
    return {"ok": True}
