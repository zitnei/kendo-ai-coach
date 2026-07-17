"""剣道AIコーチ ローカル骨格バックエンド (YOLOv8-pose + ByteTrack)

動画を受け取り、全員を検出＆ID追跡し、タップ指定した選手だけの骨格を返す。
審判・背景の人物を無視し、見失っても同一IDで再取得する。

起動:  py -m uvicorn main:app --host 127.0.0.1 --port 8000
"""
import os
import json
import tempfile

from fastapi import FastAPI, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
import cv2
from ultralytics import YOLO

app = FastAPI(title="Kendo Pose Backend")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

# 5段階のモデルティア（軽量←→高精度）。アプリのモデル選択キー t/s/m/l/x に対応。
# 精度/速度/VRAMの階層: t(軽量PC) < s(ノートPC) < m(バランス) < l(高精度) < x(最高精度)。
TIER_FILES = {
    "t": "yolov8n-pose.pt",  # 超軽量・最速・約2GB
    "s": "yolov8s-pose.pt",  # 軽量・約3GB
    "m": "yolov8m-pose.pt",  # バランス（既定）・約4GB
    "l": "yolov8l-pose.pt",  # 高精度・約6GB
    "x": "yolov8x-pose.pt",  # 最高精度・約8GB
}

# 既定モデル。環境変数 POSE_MODEL でティアキー(t/s/m/l/x)またはファイル名を指定可能。
DEFAULT_MODEL = TIER_FILES.get(os.environ.get("POSE_MODEL", ""), os.environ.get("POSE_MODEL", "yolov8m-pose.pt"))

# 読み込み済みモデルをキャッシュ（切替のたびに再ロードしない）。初回使用時に自動ダウンロード。
_models: dict = {}


def resolve_model_name(req: str) -> str:
    """リクエストのモデル指定を実ファイル名に解決する。
    ティアキー(t/s/m/l/x)、または yolov8*-pose.pt 形式のみ許可（未知の指定は既定にフォールバック）。"""
    req = (req or "").strip()
    if not req:
        return DEFAULT_MODEL
    if req in TIER_FILES:
        return TIER_FILES[req]
    if req.startswith("yolov8") and req.endswith("-pose.pt"):
        return req
    return DEFAULT_MODEL


def get_model(name: str):
    m = _models.get(name)
    if m is None:
        m = YOLO(name)  # 初回はダウンロード＆ロード
        _models[name] = m
    return m


# 既定モデルは起動時に温めておく（初回リクエストを速くする＆/healthで状態確認できるように）
get_model(DEFAULT_MODEL)

# 検出解像度・信頼度。CPU環境(Vercel等)で速度を上げたい時は POSE_IMGSZ を下げる(例:960)。
IMG_SIZE = int(os.environ.get("POSE_IMGSZ", "1280"))
CONF = float(os.environ.get("POSE_CONF", "0.25"))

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


@app.get("/")
def root():
    return {
        "service": "Kendo Pose Backend",
        "status": "running",
        "message": "サーバーは正常に稼働中です。アプリから自動で使われます。",
        "endpoints": ["/health", "/extract"],
    }


@app.get("/health")
def health():
    return {"ok": True, "model": DEFAULT_MODEL, "loaded": list(_models.keys())}


@app.get("/models")
def models():
    """アプリのモデル選択UI用。利用可能なティアと既定を返す。"""
    return {"tiers": TIER_FILES, "default": DEFAULT_MODEL, "loaded": list(_models.keys())}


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
    mdl = get_model(resolve_model_name(model))
    data = await file.read()
    tmp = tempfile.NamedTemporaryFile(delete=False, suffix=".mp4")
    tmp.write(data)
    tmp.close()

    try:
        cap = cv2.VideoCapture(tmp.name)
        vfps = cap.get(cv2.CAP_PROP_FPS) or 30
        step = max(1, int(round(vfps / fps)))

        per_frame = []  # 各サンプルフレームの {track_id: {"joints":..., "cx":..., "cy":...}}
        idx = 0
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            if idx / vfps > max_seconds:
                break
            if idx % step == 0:
                h, w = frame.shape[:2]
                # predict（フレーム独立で検出が安定）。imgsz1280で小さい選手も検出、追跡は自前で行う
                res = mdl.predict(frame, imgsz=IMG_SIZE, conf=CONF, verbose=False)
                det = []
                r = res[0]
                if r.keypoints is not None and r.boxes is not None:
                    kxy = r.keypoints.xy.cpu().numpy()
                    kconf = r.keypoints.conf.cpu().numpy() if r.keypoints.conf is not None else None
                    bxywh = r.boxes.xywh.cpu().numpy()
                    for i in range(len(bxywh)):
                        # 面（兜）をかぶった選手のみ対象。素顔（審判・観客）は除外
                        if face_is_bare(frame, kxy[i], w, h):
                            continue
                        det.append({
                            "joints": kpts_to_joints(kxy[i], kconf[i] if kconf is not None else None, w, h),
                            "cx": float(bxywh[i][0]) / w,
                            "cy": float(bxywh[i][1]) / h,
                            "h": float(bxywh[i][3]) / h,
                        })
                per_frame.append(det)
            idx += 1
        cap.release()

        # タップした各選手を、前フレームの位置に近い人物で追跡。
        # まずタップ位置から開始し、追跡中のIDが消えても近い人物へ付け直す（再取得）。
        # 近すぎない人物（審判等）を拾わないよう、再取得は REACQ_DIST 以内のみ。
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

        return {"frames": frames_out}
    finally:
        os.unlink(tmp.name)
