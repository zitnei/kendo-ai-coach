"""剣道AIコーチ ローカル骨格バックエンド (RTMPose top-down + 自前追跡)

YOLOX(人物検出) → RTMPose(姿勢推定, COCO17) の2段構え。全員を検出＆ID追跡し、
タップ指定した選手だけの骨格を返す。審判・背景の人物を無視し、見失っても同一IDで再取得する。
骨格モデルは5段階ティア t/s/m/l/x から選択可能（アプリのモデル選択UIと連動）。

GPU(CUDA)対応: onnxruntime-gpu(CUDA12) + PyTorch 同梱の CUDA/cuDNN DLL を使う。
GPUが使えない場合は自動的にCPUで動作する。

起動:  py -m uvicorn main:app --host 127.0.0.1 --port 8000
"""
import os
import json
import tempfile
import time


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

from fastapi import FastAPI, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
import cv2
from rtmlib import YOLOX, RTMPose

app = FastAPI(title="Kendo Pose Backend")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

# OpenMMLab 公式 RTMPose ONNX（body7 = COCO17キーポイント）。初回使用時に自動ダウンロード＆キャッシュ。
_BASE = "https://download.openmmlab.com/mmpose/v1/projects/rtmposev1/onnx_sdk/"

# 人物検出器（全ティア共通）。YOLOX-m(humanart)。
DET_URL = _BASE + "yolox_m_8xb8-300e_humanart-c2c7a14a.zip"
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


def _make(cls, **kw):
    """指定デバイスでモデルを作る。CUDAが使えなければCPUで作り直し、実デバイスを記録する。"""
    try:
        obj = cls(backend="onnxruntime", device=DEVICE, **kw)
    except Exception:
        obj = cls(backend="onnxruntime", device="cpu", **kw)
    providers = obj.session.get_providers()
    _actual_device["value"] = "cuda" if "CUDAExecutionProvider" in providers else "cpu"
    return obj


def get_det():
    global _det
    if _det is None:
        _det = _make(YOLOX, onnx_model=DET_URL, model_input_size=DET_INPUT, score_thr=0.5)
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


def face_is_bare(frame, kxy_person, w, h):
    """頭部の色から「素顔（面を着けていない＝審判・観客）」かどうかを判定する。
    剣道選手は面（兜）で顔が隠れて暗い。審判は素顔＝肌色が多い。
    肌色の割合が高ければ True（素顔＝除外対象）。"""
    try:
        nose = kxy_person[0]
        leye, reye = kxy_person[1], kxy_person[2]
        lear, rear = kxy_person[3], kxy_person[4]
        cx, cy = float(nose[0]), float(nose[1])
        if cx <= 0 and cy <= 0:
            return False  # 顔キーポイント無し→判定不能。除外しない
        ear = abs(float(lear[0]) - float(rear[0]))
        eye = abs(float(leye[0]) - float(reye[0]))
        span = ear if ear > 5 else (eye * 2 if eye > 3 else 14)
        rad = int(max(6, span * 0.55))
        x0, x1 = max(0, int(cx - rad)), min(w, int(cx + rad))
        y0, y1 = max(0, int(cy - rad)), min(h, int(cy + rad))
        if x1 <= x0 or y1 <= y0:
            return False
        patch = frame[y0:y1, x0:x1].astype("int32")
        b, g, r = patch[..., 0], patch[..., 1], patch[..., 2]
        skin = (r > 95) & (g > 40) & (b > 20) & ((r - g) > 15) & (r > g) & (r > b)
        # 肌色の割合がこの値を超えたら素顔（面なし）とみなす。剣道選手は面で顔が隠れ低くなる。
        return float(skin.mean()) > 0.15
    except Exception:
        return False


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
    }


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


@app.post("/extract")
async def extract(
    file: UploadFile = File(...),
    fps: float = Form(10),
    max_seconds: float = Form(30),
    targets: str = Form(""),
    model: str = Form(""),
):
    tgts = json.loads(targets) if targets else []
    # 選択されたモデルティア(t/s/m/l/x)を解決してロード（キャッシュ利用）
    tier = resolve_tier(model)
    det_model = get_det()
    pose_model = get_pose(tier)
    data = await file.read()
    tmp = tempfile.NamedTemporaryFile(delete=False, suffix=".mp4")
    tmp.write(data)
    tmp.close()

    try:
        cap = cv2.VideoCapture(tmp.name)
        vfps = cap.get(cv2.CAP_PROP_FPS) or 30
        step = max(1, int(round(vfps / fps)))

        per_frame = []  # 各サンプルフレームの検出リスト [{"joints":..., "cx":..., "cy":..., "h":...}]
        idx = 0
        truncated = False
        t_start = time.monotonic()
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            if idx / vfps > max_seconds:
                break
            if POSE_TIME_BUDGET > 0 and (time.monotonic() - t_start) > POSE_TIME_BUDGET:
                truncated = True  # 処理時間の上限に到達。ここまでの結果を返す
                break
            if idx % step == 0:
                h, w = frame.shape[:2]
                # 人物検出(YOLOX) → 検出枠ごとに姿勢推定(RTMPose)。追跡は自前で行う。
                bboxes = det_model(frame)  # (N,4) xyxy（画素座標）
                det = []
                if len(bboxes) > 0:
                    keypoints, scores = pose_model(frame, bboxes=bboxes)  # (N,17,2),(N,17)
                    for i in range(len(bboxes)):
                        kxy = keypoints[i]  # (17,2)
                        # 面（兜）をかぶった選手のみ対象。素顔（審判・観客）は除外
                        if face_is_bare(frame, kxy, w, h):
                            continue
                        x1, y1, x2, y2 = (float(v) for v in bboxes[i])
                        det.append({
                            "joints": kpts_to_joints(kxy, scores[i], w, h),
                            "cx": ((x1 + x2) / 2.0) / w,
                            "cy": ((y1 + y2) / 2.0) / h,
                            "h": (y2 - y1) / h,
                        })
                per_frame.append(det)
            idx += 1
        cap.release()

        # タップした各選手を、前フレームの位置に近い人物で追跡。
        # まずタップ位置から開始し、追跡中のIDが消えても近い人物へ付け直す（再取得）。
        # 近すぎない人物（審判等）を拾わないよう、再取得は radius 以内のみ。
        HOLD = 18  # 見失った時、直前の骨格を保持するフレーム数（遮蔽が長めでも消えにくく）
        frames_out = []
        if tgts:
            state = [{"pos": (tg["x"], tg["y"]), "size": None, "last": None, "miss": 0} for tg in tgts]
            for det in per_frame:
                # 各選手(①②)×各検出の候補ペアを作り、近い順に重複なく割り当てる。
                # これにより2つの骨格が同じ人物に重ならず、競合時は近い方が取り、もう一方は保持で待つ。
                pairs = []
                for ti, st in enumerate(state):
                    radius = 0.20 if st["size"] is None else 0.15
                    for di, info in enumerate(det):
                        if st["size"] and st["size"] > 0:
                            ratio = info["h"] / st["size"]
                            if ratio < 0.5 or ratio > 2.2:  # 極端に大きさが違う人物のみ除外
                                continue
                        d = ((info["cx"] - st["pos"][0]) ** 2 + (info["cy"] - st["pos"][1]) ** 2) ** 0.5
                        if d < radius:
                            pairs.append((d, ti, di))
                pairs.sort()
                assigned = {}
                used_det = set()
                for d, ti, di in pairs:
                    if ti in assigned or di in used_det:
                        continue
                    assigned[ti] = di
                    used_det.add(di)
                poses = []
                for ti, st in enumerate(state):
                    if ti in assigned:
                        di = assigned[ti]
                        st["pos"] = (det[di]["cx"], det[di]["cy"])
                        st["size"] = det[di]["h"]
                        st["last"] = det[di]["joints"]
                        st["miss"] = 0
                        poses.append(det[di]["joints"])
                    else:
                        # 見失い中は直前の骨格を保持（すぐ消さない）
                        st["miss"] += 1
                        if st["miss"] <= HOLD and st["last"] is not None:
                            poses.append(st["last"])
                frames_out.append({**poses[0], "poses": poses} if poses else {"poses": []})
        else:
            # 指定なし：中央寄りの2人を選ぶ
            for det in per_frame:
                items = sorted(det, key=lambda info: abs(info["cx"] - 0.5))
                poses = [info["joints"] for info in items[:2]]
                frames_out.append({**poses[0], "poses": poses} if poses else {"poses": []})

        return {"frames": frames_out, "truncated": truncated}
    finally:
        os.unlink(tmp.name)
