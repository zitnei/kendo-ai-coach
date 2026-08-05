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
import uuid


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

from fastapi import FastAPI, UploadFile, File, Form, BackgroundTasks
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
import cv2
import numpy as np
from rtmlib import YOLOX, RTMPose
from rtmlib.tools.pose_estimation.post_processings import get_simcc_maximum

from tracking import run_tracking, select_player_pair, emit_frames, score_track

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


def _process_video(video_path, fps, max_seconds, tgts, tier, want_debug, progress_cb=None):
    """動画1本を解析して結果dictを返す（処理の本体・同期）。

    短い動画は /extract から、長い動画（数分）は /jobs のバックグラウンド処理から呼ばれる。
    progress_cb(processed, total) を渡すと、サンプリング1フレームごとに進捗を通知する。
    """
    det_model = get_det()
    pose_model = get_pose(tier)

    cap = None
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
                    keypoints, scores = pose_batch(pose_model, frame, bboxes)  # (N,17,2),(N,17)
                    for i in range(len(bboxes)):
                        kxy = keypoints[i]  # (17,2)
                        x1, y1, x2, y2 = (float(v) for v in bboxes[i])
                        joints = kpts_to_joints(kxy, scores[i], w, h)
                        cx = ((x1 + x2) / 2.0) / w
                        cy = ((y1 + y2) / 2.0) / h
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
                            # --- 診断情報（除外には使わない） ---
                            "skin": skin,                                   # 顔の肌色率。高い=素顔(審判/観客)の疑い
                            "bare": (skin is not None and skin > BARE_FACE_THR),
                            "kconf": _mean(scores[i]),                      # 姿勢推定の平均信頼度
                            "wrist": wrist,                                 # 手首の平均信頼度
                            "center_dist": ((cx - 0.5) ** 2 + (cy - 0.5) ** 2) ** 0.5,
                        })
                per_frame.append(det)
                if progress_cb is not None:
                    progress_cb(len(per_frame), total_samples)
            idx += 1
        cap.release()

        # タップした各選手を、前フレームの位置に近い人物で追跡。
        # まずタップ位置から開始し、追跡中のIDが消えても近い人物へ付け直す（再取得）。
        # 近すぎない人物（審判等）を拾わないよう、再取得は radius 以内のみ。
        HOLD = 18  # 見失った時、直前の骨格を保持するフレーム数（遮蔽が長めでも消えにくく）
        frames_out = []
        tracking_info = {"mode": "tap_targets"}  # 追跡・選手選定の結果（診断用）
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
            # 指定なし：全員にIDを付けて追跡し、履歴から「対戦しているペア」を選んで固定する。
            # フレームごとに選び直さないので、選手が途中で入れ替わらない。
            assignments, summaries, merged = run_tracking(per_frame)
            id_a, id_b, pair_debug = select_player_pair(summaries, assignments)
            if id_a is not None:
                frames_out, lock_info = emit_frames(assignments, id_a, id_b)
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
                    frames_out, _ = emit_frames(assignments, ids[0], ids[-1])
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
        result = {"frames": frames_out, "truncated": truncated, "diagnostics": diagnostics}

        # debug=1 のときだけ、人物ごとの明細を返す（重いので既定は返さない）。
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


@app.post("/extract")
async def extract(
    file: UploadFile = File(...),
    fps: float = Form(10),
    max_seconds: float = Form(MAX_SECONDS_DEFAULT),
    targets: str = Form(""),
    model: str = Form(""),
    debug: str = Form(""),
):
    """同期版。接続したまま処理するので、長い動画は /jobs を使うこと。"""
    want_debug = str(debug).strip().lower() in ("1", "true", "yes", "on")
    tgts = json.loads(targets) if targets else []
    tier = resolve_tier(model)
    path = await _save_upload(file)
    try:
        return _process_video(path, fps, max_seconds, tgts, tier, want_debug)
    finally:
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


def _run_job(job_id: str, path: str, fps, max_seconds, tgts, tier, want_debug):
    job = _jobs.get(job_id)
    if job is None:
        _cleanup(path)
        return
    job["status"] = "running"
    job["started_at"] = time.time()

    def on_progress(done, total):
        job["processed"] = done
        job["total"] = total
        job["progress"] = round(done / total * 100) if total else 0

    try:
        job["result"] = _process_video(path, fps, max_seconds, tgts, tier, want_debug, on_progress)
        job["status"] = "done"
        job["progress"] = 100
    except Exception as e:  # 失敗も状態として残す（クライアントが理由を出せるように）
        job["status"] = "error"
        job["error"] = f"{type(e).__name__}: {e}"
    finally:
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
):
    """動画を受け取り、解析ジョブを開始して jobId を返す（すぐ返る）。"""
    want_debug = str(debug).strip().lower() in ("1", "true", "yes", "on")
    tgts = json.loads(targets) if targets else []
    tier = resolve_tier(model)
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
    background_tasks.add_task(_run_job, job_id, path, fps, max_seconds, tgts, tier, want_debug)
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


@app.delete("/jobs/{job_id}")
def delete_job(job_id: str):
    """結果を受け取った後に呼ぶとメモリを解放できる（呼ばなくても一定時間で消える）。"""
    _jobs.pop(job_id, None)
    return {"ok": True}
