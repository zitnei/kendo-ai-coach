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

# n=速い / m=高精度。環境変数 POSE_MODEL で切替可能。初回実行時に自動ダウンロード。
MODEL_NAME = os.environ.get("POSE_MODEL", "yolov8m-pose.pt")
model = YOLO(MODEL_NAME)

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
    return {"ok": True, "model": MODEL_NAME}


@app.post("/extract")
async def extract(
    file: UploadFile = File(...),
    fps: float = Form(10),
    max_seconds: float = Form(30),
    targets: str = Form(""),
):
    tgts = json.loads(targets) if targets else []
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
                # imgsz を上げて小さく写る選手も検出（1280）、conf を下げて拾いやすく
                res = model.track(frame, persist=True, verbose=False, imgsz=1280, conf=0.25)
                det = {}
                r = res[0]
                if r.keypoints is not None and r.boxes is not None and r.boxes.id is not None:
                    ids = r.boxes.id.cpu().numpy().astype(int)
                    kxy = r.keypoints.xy.cpu().numpy()
                    kconf = r.keypoints.conf.cpu().numpy() if r.keypoints.conf is not None else None
                    bxywh = r.boxes.xywh.cpu().numpy()
                    for i, pid in enumerate(ids):
                        # 面（兜）をかぶった選手のみ対象。素顔（審判・観客）は除外
                        if face_is_bare(frame, kxy[i], w, h):
                            continue
                        joints = kpts_to_joints(kxy[i], kconf[i] if kconf is not None else None, w, h)
                        det[int(pid)] = {
                            "joints": joints,
                            "cx": float(bxywh[i][0]) / w,
                            "cy": float(bxywh[i][1]) / h,
                            "h": float(bxywh[i][3]) / h,  # 体の大きさ（審判との判別に使う）
                        }
                per_frame.append(det)
            idx += 1
        cap.release()

        # タップした各選手を、前フレームの位置に近い人物で追跡。
        # まずタップ位置から開始し、追跡中のIDが消えても近い人物へ付け直す（再取得）。
        # 近すぎない人物（審判等）を拾わないよう、再取得は REACQ_DIST 以内のみ。
        HOLD = 18  # 見失った時、直前の骨格を保持するフレーム数（遮蔽が長めでも消えにくく）
        frames_out = []
        if tgts:
            state = [{"pos": (tg["x"], tg["y"]), "id": None, "size": None, "last": None, "miss": 0} for tg in tgts]
            for det in per_frame:
                poses = []
                used = set()
                for st in state:
                    chosen = None
                    # 最初に①②で選んだ人物のID。居ればそのまま使う（速く動いても別人へ移らない）
                    if st["id"] is not None and st["id"] in det and st["id"] not in used:
                        chosen = st["id"]
                    else:
                        # 未取得 or 一時的に見失い。同じ大きさ・近くの同一人物のみ再取得（別人には移らない）
                        # 長く見失っているほど、出てきた選手を捕まえやすいよう探索範囲を少し広げる
                        radius = 0.18 if st["size"] is None else min(0.22, 0.13 + st["miss"] * 0.015)
                        best_d = radius
                        for pid, info in det.items():
                            if pid in used:
                                continue
                            if st["size"] and st["size"] > 0:
                                ratio = info["h"] / st["size"]
                                if ratio < 0.6 or ratio > 1.7:
                                    continue
                            d = ((info["cx"] - st["pos"][0]) ** 2 + (info["cy"] - st["pos"][1]) ** 2) ** 0.5
                            if d < best_d:
                                best_d, chosen = d, pid
                    if chosen is not None:
                        used.add(chosen)
                        st["id"] = chosen
                        st["pos"] = (det[chosen]["cx"], det[chosen]["cy"])
                        st["size"] = det[chosen]["h"]
                        st["last"] = det[chosen]["joints"]
                        st["miss"] = 0
                        poses.append(det[chosen]["joints"])
                    else:
                        # 見失い中は直前の骨格を保持（すぐ消さない）
                        st["miss"] += 1
                        if st["miss"] <= HOLD and st["last"] is not None:
                            poses.append(st["last"])
                frames_out.append({**poses[0], "poses": poses} if poses else {"poses": []})
        else:
            # 指定なし：中央寄りの2人を選ぶ
            for det in per_frame:
                items = sorted(det.values(), key=lambda info: abs(info["cx"] - 0.5))
                poses = [info["joints"] for info in items[:2]]
                frames_out.append({**poses[0], "poses": poses} if poses else {"poses": []})

        return {"frames": frames_out}
    finally:
        os.unlink(tmp.name)
