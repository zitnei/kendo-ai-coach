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

        per_frame = []  # 各サンプルフレームの {track_id: joints}
        idx = 0
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            if idx / vfps > max_seconds:
                break
            if idx % step == 0:
                h, w = frame.shape[:2]
                res = model.track(frame, persist=True, verbose=False)
                det = {}
                r = res[0]
                if r.keypoints is not None and r.boxes is not None and r.boxes.id is not None:
                    ids = r.boxes.id.cpu().numpy().astype(int)
                    kxy = r.keypoints.xy.cpu().numpy()
                    kconf = r.keypoints.conf.cpu().numpy() if r.keypoints.conf is not None else None
                    for i, pid in enumerate(ids):
                        det[int(pid)] = kpts_to_joints(kxy[i], kconf[i] if kconf is not None else None, w, h)
                per_frame.append(det)
            idx += 1
        cap.release()

        # タップ位置から追跡対象のIDを最初のフレームで特定
        chosen_ids = []
        if tgts and per_frame:
            first = per_frame[0]
            for tg in tgts:
                best_id, best_d = None, 1e9
                for pid, joints in first.items():
                    if pid in chosen_ids:
                        continue
                    c = pose_center(joints)
                    if not c:
                        continue
                    d = ((c[0] - tg["x"]) ** 2 + (c[1] - tg["y"]) ** 2) ** 0.5
                    if d < best_d:
                        best_d, best_id = d, pid
                if best_id is not None:
                    chosen_ids.append(best_id)

        frames_out = []
        for det in per_frame:
            if chosen_ids:
                poses = [det[i] for i in chosen_ids if i in det]
            else:
                # 指定なし：中央寄りの2人を選ぶ
                items = sorted(det.values(), key=lambda j: abs((pose_center(j) or (0.5, 0))[0] - 0.5))
                poses = items[:2]
            if poses:
                frames_out.append({**poses[0], "poses": poses})
            else:
                frames_out.append({"poses": []})

        return {"frames": frames_out}
    finally:
        os.unlink(tmp.name)
