"""正解ラベルと、管理者専用の評価動画保管（Phase A）。"""
import hashlib
import json
import mimetypes
import os
import re
import secrets
import shutil
import uuid
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import cv2
from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse

import accounts
from gt_completeness import check_complete

router = APIRouter(prefix="/api/gt")
MAX_LABEL_BYTES = 5 * 1024 * 1024
KINDS = {"positions", "strikes", "tracking", "shinai", "people", "men", "waza"}
# 技（動画1本＝技1つ）の正解。打った部位・技の種類（打ち方）
WAZA_PART = {"men", "kote", "do", "tsuki", "kote_men", "none", "mixed"}
WAZA_TYPE = {"ippon", "renzoku", "hiki", "nuki", "kaeshi", "suriage", "debana", "harai", "aimen", "none", "mixed"}
EVAL_DIR = Path(os.environ.get("KENDO_EVAL_DIR", "/root/kendo-eval"))
MAX_VIDEO_BYTES = 2 * 1024 ** 3
TOTAL_QUOTA_BYTES = int(float(os.environ.get("KENDO_EVAL_QUOTA_GB", "100")) * 1024 ** 3)
MIN_FREE_BYTES = int(float(os.environ.get("KENDO_EVAL_MIN_FREE_GB", "20")) * 1024 ** 3)
RETENTION_DAYS = int(os.environ.get("KENDO_EVAL_RETENTION_DAYS", "365"))
VIDEO_MIMES = {"video/mp4", "video/quicktime", "video/webm", "video/x-msvideo", "video/x-matroska", "application/octet-stream"}


def _init():
    with accounts.db() as c:
        c.execute("""CREATE TABLE IF NOT EXISTS gt_labels (
            id TEXT PRIMARY KEY, sha256 TEXT NOT NULL, video_name TEXT NOT NULL, kind TEXT NOT NULL,
            labeler TEXT NOT NULL, data TEXT NOT NULL, created_by TEXT NOT NULL, created_date TEXT NOT NULL)""")
        c.execute("CREATE INDEX IF NOT EXISTS gt_labels_sha ON gt_labels(sha256)")
        columns = {r["name"] for r in c.execute("PRAGMA table_info(gt_labels)")}
        if "attempt" not in columns:
            c.execute("ALTER TABLE gt_labels ADD COLUMN attempt INTEGER NOT NULL DEFAULT 1")
            counts = {}
            for row in c.execute("SELECT id,sha256,kind,created_by FROM gt_labels ORDER BY created_date,id").fetchall():
                key = (row["sha256"], row["kind"], row["created_by"])
                counts[key] = counts.get(key, 0) + 1
                c.execute("UPDATE gt_labels SET attempt=? WHERE id=?", (counts[key], row["id"]))
        if "complete" not in columns:
            c.execute("ALTER TABLE gt_labels ADD COLUMN complete INTEGER NOT NULL DEFAULT 0")
        if "missing" not in columns:
            c.execute("ALTER TABLE gt_labels ADD COLUMN missing TEXT NOT NULL DEFAULT '[]'")
        # 判定の決まりが変わったときのために、保存済みの位置データを今の決まりで判定し直す
        for row in c.execute("SELECT id,data FROM gt_labels WHERE kind='positions'").fetchall():
            try:
                result = check_complete(json.loads(row["data"]))
            except Exception:
                continue
            c.execute("UPDATE gt_labels SET complete=?, missing=? WHERE id=?",
                      (int(result["complete"]), json.dumps(result["missing"], ensure_ascii=False), row["id"]))
        c.execute("""CREATE TABLE IF NOT EXISTS gt_videos (
            sha256 TEXT PRIMARY KEY, original_name TEXT NOT NULL, stored_name TEXT NOT NULL,
            mime TEXT NOT NULL, bytes INTEGER NOT NULL, duration REAL NOT NULL, venue TEXT NOT NULL,
            shoot_date TEXT NOT NULL, consent INTEGER NOT NULL, created_by TEXT NOT NULL,
            created TEXT NOT NULL, expires TEXT NOT NULL)""")
        c.execute("""CREATE TABLE IF NOT EXISTS gt_jobs (
            id TEXT PRIMARY KEY, kind TEXT NOT NULL, sha256 TEXT NOT NULL, status TEXT NOT NULL,
            progress INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL, started TEXT, finished TEXT,
            error TEXT, result_path TEXT)""")
        c.execute("""CREATE TABLE IF NOT EXISTS gt_runs (
            id TEXT PRIMARY KEY, config_version TEXT NOT NULL, git_hash TEXT, model_tier TEXT NOT NULL,
            schema_version INTEGER NOT NULL, sha256 TEXT NOT NULL, mode TEXT NOT NULL,
            metrics_json TEXT NOT NULL, created TEXT NOT NULL)""")
        c.execute("""CREATE TABLE IF NOT EXISTS gt_audit (
            id TEXT PRIMARY KEY, actor_id TEXT NOT NULL, action TEXT NOT NULL, target_sha256 TEXT,
            detail TEXT NOT NULL, created TEXT NOT NULL)""")
        c.execute("""CREATE TABLE IF NOT EXISTS gt_proposals (
            id TEXT PRIMARY KEY, status TEXT NOT NULL, config_json TEXT NOT NULL,
            result_json TEXT NOT NULL, created TEXT NOT NULL, job_id TEXT NOT NULL)""")
        c.execute("CREATE INDEX IF NOT EXISTS gt_jobs_status ON gt_jobs(status,created)")
        c.execute("CREATE INDEX IF NOT EXISTS gt_runs_sha ON gt_runs(sha256,created)")


def _audit(user, action, sha=None, detail=None):
    with accounts.db() as c:
        c.execute("INSERT INTO gt_audit VALUES(?,?,?,?,?,?)", (uuid.uuid4().hex, user["id"], action, sha,
                  json.dumps(detail or {}, ensure_ascii=False), accounts.now_iso()))


def _holdout(venue, shoot_date):
    return hashlib.sha256(f"{venue}\0{shoot_date}".encode()).digest()[0] < 64


def _next_attempt(c, sha256, kind, created_by):
    return c.execute("SELECT COUNT(*) n FROM gt_labels WHERE sha256=? AND kind=? AND created_by=?",
                     (sha256, kind, created_by)).fetchone()["n"] + 1


def cleanup_expired():
    cutoff = datetime.now(timezone.utc) - timedelta(days=RETENTION_DAYS)
    with accounts.db() as c:
        rows = c.execute("SELECT sha256,stored_name,created FROM gt_videos").fetchall()
    for row in rows:
        try:
            expired = datetime.fromisoformat(row["created"].replace("Z", "+00:00")) < cutoff
        except ValueError:
            expired = False
        if expired:
            _delete_video(row["sha256"], "retention")


def _delete_video(sha, reason):
    if not re.fullmatch(r"[0-9a-f]{64}", sha):
        return False
    folder = EVAL_DIR / sha
    with accounts.db() as c:
        found = c.execute("SELECT 1 FROM gt_videos WHERE sha256=?", (sha,)).fetchone()
        c.execute("DELETE FROM gt_runs WHERE sha256=?", (sha,))
        c.execute("DELETE FROM gt_jobs WHERE sha256=?", (sha,))
        c.execute("DELETE FROM gt_videos WHERE sha256=?", (sha,))
    if folder.is_dir() and folder.parent.resolve() == EVAL_DIR.resolve():
        shutil.rmtree(folder)
    return bool(found)


def _validate(data):
    if not isinstance(data, dict) or data.get("kind") not in KINDS:
        raise HTTPException(400, "kind が正しくありません")
    manifest = data.get("manifest")
    if not isinstance(manifest, dict) or not re.fullmatch(r"[0-9a-fA-F]{64}", str(manifest.get("sha256", ""))):
        raise HTTPException(400, "manifest.sha256 が正しくありません")
    if manifest.get("time_base") != "browser_currentTime_sec":
        raise HTTPException(400, "manifest.time_base が正しくありません")
    for key in ("bytes", "duration", "width", "height"):
        if not isinstance(manifest.get(key), (int, float)) or manifest[key] <= 0:
            raise HTTPException(400, f"manifest.{key} が正しくありません")
    if manifest.get("fps_source") == "measured":
        if not isinstance(manifest.get("avg_fps"), (int, float)) or manifest["avg_fps"] <= 0:
            raise HTTPException(400, "manifest.avg_fps が正しくありません")
    elif manifest.get("fps_source") != "unknown" or manifest.get("avg_fps") is not None:
        raise HTTPException(400, "manifest.fps_source が正しくありません")
    if data["kind"] == "positions":
        if data.get("version") != 1 or data.get("schema_version") != 1 or not isinstance(data.get("items"), dict):
            raise HTTPException(400, "positions の形が正しくありません")
        for item in data["items"].values():
            if item.get("maai") not in (None, "toma", "issoku", "chikama", "tsubazeri", "unsure") or item.get("center") not in (None, "p1", "p2", "even", "unsure"):
                raise HTTPException(400, "positions の間合・中心が正しくありません")
    if data["kind"] == "strikes":
        if not isinstance(data.get("marks"), list) or not isinstance(data.get("seme", []), list):
            raise HTTPException(400, "strikes の形が正しくありません")
        allowed = {"attacker": {"p1", "p2", "unsure"}, "contact": {"hit", "miss", "unsure"}, "ippon": {"yes", "no", "unsure"},
                   "timing": {"before", "same", "after", "unsure"}, "zanshin": {"yes", "no", "full", "weak", "none", "unsure"},
                   "defense": {"dodge", "block", "counter", "hit_taken", "unsure"},
                   "part_side": {"center", "right", "left", "unsure"}, "center": {"self", "opp", "even", "unsure"},
                   "waza": {"tobikomi", "debana", "harai", "renzoku", "hiki", "katsugi", "maki", "feint", "hari", "osae", "katate",
                            "suriage", "kaeshi", "uchiotoshi", "nuki", "unsure"}}
        for mark in data["marks"]:
            if not isinstance(mark, dict) or not isinstance(mark.get("t"), (int, float)):
                raise HTTPException(400, "打突の時刻が正しくありません")
            if any(mark.get(k) is not None and mark[k] not in values for k, values in allowed.items()):
                raise HTTPException(400, "打突の追加項目が正しくありません")
        for span in data.get("tsuba", []) or []:
            if not isinstance(span, dict) or not isinstance(span.get("t_start"), (int, float)) \
                    or (span.get("t_end") is not None and not isinstance(span.get("t_end"), (int, float))) \
                    or span.get("end") not in (None, "hiki", "wakare", "hansoku", "other", "unsure"):
                raise HTTPException(400, "つばぜり合いの印が正しくありません")
        for seme in data.get("seme", []):
            if seme.get("by") not in ("p1", "p2") or seme.get("type") not in ("kensaki", "ashi", "feint", "kiai", "other") or seme.get("result") not in ("opp_retreat", "opp_attack", "no_reaction", "self_strike", "unsure"):
                raise HTTPException(400, "攻めの印が正しくありません")
    if data["kind"] == "tracking" and not isinstance(data.get("items"), dict):
        raise HTTPException(400, "tracking の形が正しくありません")
    if data["kind"] == "shinai":
        if data.get("version") != 1 or not isinstance(data.get("targets"), list) or not isinstance(data.get("items"), dict):
            raise HTTPException(400, "竹刀の先の印の形が正しくありません")
        num = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool)
        pt = lambda v: isinstance(v, dict) and num(v.get("x")) and num(v.get("y")) and -0.5 <= v["x"] <= 1.5 and -0.5 <= v["y"] <= 1.5
        for tg in data["targets"]:
            if not isinstance(tg, dict) or not num(tg.get("t")) or not isinstance(tg.get("players"), list) or not tg["players"] \
                    or any(p not in (0, 1) for p in tg["players"]):
                raise HTTPException(400, "竹刀の先の印のコマが正しくありません")
        for key, item in data["items"].items():
            if not isinstance(item, dict) or item.get("player") not in (0, 1) or not num(item.get("t")) or not isinstance(item.get("visible"), bool):
                raise HTTPException(400, "竹刀の先の印が正しくありません")
            # 印の名前（秒_選手）と中身の秒・選手が食い違うと、完成の判定と学習で別のコマを指してしまう
            if key != f"{float(item['t']):.3f}_{item['player']}":
                raise HTTPException(400, "竹刀の先の印の名前と中身が食い違っています")
            if item["visible"] and not (pt(item.get("tip")) and pt(item.get("hand")) and num(item.get("scale")) and item["scale"] > 0):
                raise HTTPException(400, "竹刀の先の位置が正しくありません")
            if item.get("side") not in (None, "L", "R"):
                raise HTTPException(400, "竹刀の先の印の左右が正しくありません")
            if not item["visible"] and item.get("reason") not in (None, "not_visible", "crossed", "not_player"):
                raise HTTPException(400, "竹刀が見えない理由が正しくありません")
    if data["kind"] == "people":
        # 審判・観客の枠（選手ではない人）。コマごとに囲んだ人の役割と四角
        if data.get("version") != 1 or not isinstance(data.get("targets"), list) or not isinstance(data.get("items"), dict):
            raise HTTPException(400, "審判・観客の印の形が正しくありません")
        num = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool)
        if any(not num(t) for t in data["targets"]):
            raise HTTPException(400, "審判・観客の印のコマが正しくありません")
        for key, item in data["items"].items():
            if not isinstance(item, dict) or not num(item.get("t")) or key != f"{float(item['t']):.3f}" or not isinstance(item.get("boxes"), list):
                raise HTTPException(400, "審判・観客の印が正しくありません")
            for b in item["boxes"]:
                box = (b or {}).get("box") if isinstance(b, dict) else None
                # other＝選手以外（今の画面）。referee/audience は前の版の印
                if not isinstance(b, dict) or b.get("role") not in ("other", "referee", "audience") or not isinstance(box, dict) \
                        or not all(num(box.get(k)) for k in ("x", "y", "w", "h")) \
                        or box["x"] < 0 or box["y"] < 0 or box["w"] <= 0 or box["h"] <= 0 \
                        or box["x"] + box["w"] > 1.001 or box["y"] + box["h"] > 1.001:
                    raise HTTPException(400, "審判・観客の枠が正しくありません")
            # 審判の旗を押した所（無くてもよい）
            flags = item.get("flags")
            if flags is not None and (not isinstance(flags, list) or any(
                    not isinstance(p, dict) or not num(p.get("x")) or not num(p.get("y"))
                    or not 0 <= p["x"] <= 1 or not 0 <= p["y"] <= 1 for p in flags)):
                raise HTTPException(400, "審判の旗の印が正しくありません")
    if data["kind"] == "waza":
        # 技の正解（動画1本＝技1つ。本人・指導者に確かめた名前）
        if data.get("version") != 1 or not isinstance(data.get("waza"), str) or not data["waza"].strip() \
                or len(data["waza"]) > 40 or data.get("part") not in WAZA_PART or data.get("type") not in WAZA_TYPE \
                or not isinstance(data.get("train", True), bool):
            raise HTTPException(400, "技の正解の形が正しくありません")
    if data["kind"] == "men":
        # 面の印: コマごとに、押した頭の位置と「面をかぶっているか」
        if data.get("version") != 1 or not isinstance(data.get("targets"), list) or not isinstance(data.get("items"), dict):
            raise HTTPException(400, "面の印の形が正しくありません")
        num = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool)
        if any(not num(t) for t in data["targets"]):
            raise HTTPException(400, "面の印のコマが正しくありません")
        for key, item in data["items"].items():
            if not isinstance(item, dict) or not num(item.get("t")) or key != f"{float(item['t']):.3f}" or not isinstance(item.get("heads"), list):
                raise HTTPException(400, "面の印が正しくありません")
            for h in item["heads"]:
                if not isinstance(h, dict) or not num(h.get("x")) or not num(h.get("y")) or not 0 <= h["x"] <= 1 \
                        or not 0 <= h["y"] <= 1 or not isinstance(h.get("men"), bool):
                    raise HTTPException(400, "面の印の頭が正しくありません")
    return manifest


@router.post("/labels")
async def add_label(request: Request, user: dict = Depends(accounts.require_admin_or_staff)):
    declared = request.headers.get("content-length")
    if declared and int(declared) > MAX_LABEL_BYTES:
        raise HTTPException(413, "正解ファイルは5MBまでです")
    raw = await request.body()
    if len(raw) > MAX_LABEL_BYTES:
        raise HTTPException(413, "正解ファイルは5MBまでです")
    try:
        data = json.loads(raw)
    except Exception:
        raise HTTPException(400, "JSONを読めません")
    manifest = _validate(data)
    labeler = str(data.get("labeler") or user.get("name") or "名前なし")[:100]
    data["labeler"] = labeler
    iid, now = uuid.uuid4().hex, accounts.now_iso()
    completeness = check_complete(data)
    with accounts.db() as c:
        attempt = _next_attempt(c, manifest["sha256"].lower(), data["kind"], user["id"])
        c.execute("""INSERT INTO gt_labels(id,sha256,video_name,kind,labeler,data,created_by,created_date,attempt,complete,missing)
                     VALUES(?,?,?,?,?,?,?,?,?,?,?)""", (iid, manifest["sha256"].lower(), str(data.get("video_name") or ""),
                  data["kind"], labeler, json.dumps(data, ensure_ascii=False), user["id"], now, attempt,
                  int(completeness["complete"]), json.dumps(completeness["missing"], ensure_ascii=False)))
        has_video = c.execute("SELECT 1 FROM gt_videos WHERE sha256=?", (manifest["sha256"].lower(),)).fetchone()
    # people（審判・観客の枠）も評価に回す: 骨格が審判・観客に乗ったコマの割合を測る
    if has_video and completeness["complete"] and data["kind"] not in ("shinai", "men", "waza"):
        import gt_worker
        gt_worker.enqueue(manifest["sha256"].lower())
    return {"id": iid, "ok": True, "attempt": attempt, **completeness}


@router.get("/labels")
def list_labels(user: dict = Depends(accounts.require_admin_or_staff)):
    with accounts.db() as c:
        if user["role"] == "admin":
            rows = c.execute("SELECT id,sha256,video_name,kind,labeler,created_by,created_date,attempt,complete,missing,data FROM gt_labels ORDER BY created_date DESC").fetchall()
        else:
            rows = c.execute("SELECT id,sha256,video_name,kind,labeler,created_by,created_date,attempt,complete,missing,data FROM gt_labels WHERE created_by=? ORDER BY created_date DESC", (user["id"],)).fetchall()
        return [{**dict(r), "complete": bool(r["complete"]), "missing": json.loads(r["missing"]), "data": json.loads(r["data"])} for r in rows]


@router.delete("/labels/{iid}")
def delete_label(iid: str, user: dict = Depends(accounts.require_admin_or_staff)):
    with accounts.db() as c:
        found = c.execute("SELECT id,created_by FROM gt_labels WHERE id=?", (iid,)).fetchone()
        if not found:
            raise HTTPException(404, "見つかりません")
        if user["role"] != "admin" and found["created_by"] != user["id"]:
            raise HTTPException(403, "自分が送った正解データだけ削除できます")
        c.execute("DELETE FROM gt_labels WHERE id=?", (iid,))
    return {"ok": True}


@router.post("/videos")
async def upload_video(file: UploadFile = File(...), consent: str = Form(...), venue: str = Form(...),
                       shoot_date: str = Form(...), user: dict = Depends(accounts.require_admin)):
    if consent.strip().lower() not in ("1", "true", "yes", "on"):
        raise HTTPException(400, "保護者の同意確認が必要です")
    venue = venue.strip()[:120]
    if not venue:
        raise HTTPException(400, "会場を入力してください")
    try:
        date.fromisoformat(shoot_date)
    except ValueError:
        raise HTTPException(400, "撮影日が正しくありません")
    mime = (file.content_type or mimetypes.guess_type(file.filename or "")[0] or "application/octet-stream").lower()
    if mime not in VIDEO_MIMES:
        raise HTTPException(415, "対応していない動画形式です")
    EVAL_DIR.mkdir(parents=True, exist_ok=True)
    with accounts.db() as c:
        used = c.execute("SELECT COALESCE(SUM(bytes),0) n FROM gt_videos").fetchone()["n"]
    declared = file.size
    if declared and declared > MAX_VIDEO_BYTES:
        raise HTTPException(413, "動画は1本2GBまでです")
    if used + (declared or 0) > TOTAL_QUOTA_BYTES or shutil.disk_usage(EVAL_DIR).free - (declared or 0) < MIN_FREE_BYTES:
        raise HTTPException(507, "評価動画の保存容量が不足しています")
    incoming = EVAL_DIR / f".upload-{secrets.token_hex(16)}"
    digest, size = hashlib.sha256(), 0
    try:
        with open(incoming, "xb") as dst:
            os.chmod(incoming, 0o600)
            while chunk := await file.read(1024 * 1024):
                size += len(chunk)
                if size > MAX_VIDEO_BYTES:
                    raise HTTPException(413, "動画は1本2GBまでです")
                if used + size > TOTAL_QUOTA_BYTES or shutil.disk_usage(EVAL_DIR).free < MIN_FREE_BYTES:
                    raise HTTPException(507, "評価動画の保存容量が不足しています")
                digest.update(chunk)
                dst.write(chunk)
        cap = cv2.VideoCapture(str(incoming))
        ok, frame = cap.read()
        fps, count = cap.get(cv2.CAP_PROP_FPS), cap.get(cv2.CAP_PROP_FRAME_COUNT)
        cap.release()
        if not ok or frame is None:
            raise HTTPException(400, "動画をデコードできません")
        sha = digest.hexdigest()
        suffix = Path(file.filename or "video").suffix.lower()[:12] or ".bin"
        folder = EVAL_DIR / sha
        folder.mkdir(mode=0o700, parents=False, exist_ok=True)
        stored = f"{secrets.token_hex(16)}{suffix}"
        destination = folder / stored
        os.replace(incoming, destination)
        os.chmod(destination, 0o600)
        now = accounts.now_iso()
        expires = (datetime.now(timezone.utc) + timedelta(days=RETENTION_DAYS)).isoformat()
        with accounts.db() as c:
            old = c.execute("SELECT stored_name FROM gt_videos WHERE sha256=?", (sha,)).fetchone()
            if old:
                destination.unlink(missing_ok=True)
                raise HTTPException(409, "同じ動画はすでに保存されています")
            c.execute("INSERT INTO gt_videos VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
                      (sha, (file.filename or "video")[:255], stored, mime, size, count / fps if fps else 0,
                       venue, shoot_date, 1, user["id"], now, expires))
        _audit(user, "video.upload", sha, {"bytes": size, "venue": venue, "shoot_date": shoot_date})
        with accounts.db() as c:
            has_labels = c.execute("SELECT 1 FROM gt_labels WHERE sha256=?", (sha,)).fetchone()
        if has_labels:
            import gt_worker
            gt_worker.enqueue(sha)
        return {"sha256": sha, "bytes": size, "queued": bool(has_labels)}
    finally:
        incoming.unlink(missing_ok=True)


def _video_rows():
    with accounts.db() as c:
        videos = [dict(r) for r in c.execute("SELECT * FROM gt_videos ORDER BY created DESC")]
        labels = c.execute("SELECT sha256,kind,COUNT(*) n FROM gt_labels WHERE complete=1 GROUP BY sha256,kind").fetchall()
        jobs = c.execute("SELECT * FROM gt_jobs ORDER BY created DESC").fetchall()
        runs = c.execute("SELECT * FROM gt_runs ORDER BY created DESC").fetchall()
    by_label = {}
    for r in labels:
        by_label.setdefault(r["sha256"], {})[r["kind"]] = r["n"]
    latest_job = {}
    for r in jobs:
        latest_job.setdefault(r["sha256"], dict(r))
    latest_runs = {}
    for r in runs:
        latest_runs.setdefault(r["sha256"], {}).setdefault(r["mode"], {**dict(r), "metrics": json.loads(r["metrics_json"])})
    out = []
    for v in videos:
        v.pop("stored_name", None)
        v.pop("created_by", None)
        v["consent"] = bool(v["consent"])
        v["holdout"] = _holdout(v["venue"], v["shoot_date"])
        v["labels"] = by_label.get(v["sha256"], {})
        v["job"] = latest_job.get(v["sha256"])
        if v["job"]:
            v["job"].pop("result_path", None)
        v["runs"] = latest_runs.get(v["sha256"], {})
        out.append(v)
    return out


@router.get("/videos")
def list_videos(user: dict = Depends(accounts.require_admin)):
    return _video_rows()


@router.delete("/videos/{sha}")
def delete_video(sha: str, user: dict = Depends(accounts.require_admin)):
    if not _delete_video(sha, "admin"):
        raise HTTPException(404, "動画が見つかりません")
    _audit(user, "video.delete", sha)
    return {"ok": True}


@router.get("/videos/{sha}/runs")
def list_runs(sha: str, user: dict = Depends(accounts.require_admin)):
    with accounts.db() as c:
        rows = c.execute("SELECT id,config_version,git_hash,model_tier,schema_version,sha256,mode,metrics_json,created FROM gt_runs WHERE sha256=? ORDER BY created DESC", (sha,)).fetchall()
    return [{**dict(r), "metrics": json.loads(r["metrics_json"])} for r in rows]


def _video_folder(sha):
    if not re.fullmatch(r"[0-9a-f]{64}", sha):
        raise HTTPException(404, "動画が見つかりません")
    with accounts.db() as c:
        row = c.execute("SELECT stored_name,mime FROM gt_videos WHERE sha256=?", (sha,)).fetchone()
    if not row:
        raise HTTPException(404, "動画が見つかりません")
    return EVAL_DIR / sha, row


@router.get("/assignments")
def assignments(user: dict = Depends(accounts.require_admin_or_staff)):
    """スタッフの「やる動画」。預けた評価動画の一覧と、その人の進み具合（位置・打突）を返す。"""
    with accounts.db() as c:
        videos = [dict(r) for r in c.execute("SELECT sha256,original_name,duration,created FROM gt_videos ORDER BY created")]
        mine = c.execute("SELECT sha256,kind,attempt,complete FROM gt_labels WHERE created_by=? ORDER BY created_date", (user["id"],)).fetchall()
        done = c.execute("SELECT sha256,kind,COUNT(DISTINCT created_by) n FROM gt_labels WHERE complete=1 GROUP BY sha256,kind").fetchall()
    my, everyone = {}, {}
    for row in mine:
        my.setdefault(row["sha256"], {})[row["kind"]] = {"attempt": row["attempt"], "complete": bool(row["complete"])}
    for row in done:
        everyone.setdefault(row["sha256"], {})[row["kind"]] = row["n"]
    out = []
    for v in videos:
        folder = EVAL_DIR / v["sha256"]
        out.append({"sha256": v["sha256"], "name": v["original_name"], "duration": v["duration"],
                    "has_skeleton": (folder / "skeleton_auto.json.gz").is_file(),
                    "mine": my.get(v["sha256"], {}), "people_done": everyone.get(v["sha256"], {})})
    return out


@router.get("/videos/{sha}/file")
def video_file(sha: str, user: dict = Depends(accounts.require_admin_or_staff)):
    """答え合わせ・印付け用。評価用に預かった動画をそのまま返す（管理者とスタッフだけ）。"""
    folder, row = _video_folder(sha)
    path = folder / row["stored_name"]
    if not path.is_file():
        raise HTTPException(404, "動画のファイルがありません")
    return FileResponse(path, media_type=row["mime"] or "video/mp4")


@router.post("/videos/{sha}/evaluate")
def reevaluate(sha: str, user: dict = Depends(accounts.require_admin)):
    """いまのアプリで、この動画をもう一度分析して正解と比べる（答え合わせ用の骨格も作り直す）。"""
    _video_folder(sha)
    import gt_worker
    gt_worker.enqueue(sha)
    _audit(user, "video.evaluate", sha)
    return {"ok": True}


@router.get("/videos/{sha}/skeleton")
def video_skeleton(sha: str, mode: str = "auto", user: dict = Depends(accounts.require_admin_or_staff)):
    """答え合わせ・印付け用。いちばん新しい評価で、アプリが出した骨格（①②）を返す（管理者とスタッフだけ）。"""
    if mode not in ("auto", "tap"):
        raise HTTPException(400, "mode は auto か tap です")
    folder, _ = _video_folder(sha)
    path = folder / f"skeleton_{mode}.json.gz"
    if not path.is_file():
        raise HTTPException(404, "まだ骨格がありません。評価が終わるまで待つか、評価をやり直してください")
    return FileResponse(path, media_type="application/json", headers={"Content-Encoding": "gzip", "Cache-Control": "no-store"})


@router.get("/summary")
def summary(user: dict = Depends(accounts.require_admin)):
    videos = _video_rows()
    buckets = {"train": [], "holdout": []}
    people = {"train": [0, 0, set()], "holdout": [0, 0, set()]}  # 乗った数・見た数・動画（自動で選んだ骨格だけ）
    for video in videos:
        bucket = "holdout" if video["holdout"] else "train"
        p = (video["runs"].get("auto") or {}).get("metrics", {}).get("people")
        if p and p.get("checked"):
            people[bucket][0] += p["on_other"]; people[bucket][1] += p["checked"]; people[bucket][2].add(video["sha256"])
        for mode, run in video["runs"].items():
            tracking = run["metrics"].get("tracking")
            if tracking:
                correct = sum(tracking[p]["correct"] for p in ("p1", "p2"))
                total = sum(tracking[p]["denominator"] for p in ("p1", "p2"))
                buckets[bucket].append({"sha256": video["sha256"], "mode": mode, "correct": correct, "total": total,
                                        "strikes": run["metrics"].get("strikes")})
    result = {}
    for name, values in buckets.items():
        total, correct = sum(v["total"] for v in values), sum(v["correct"] for v in values)
        strike_values = [v["strikes"] for v in values if v["strikes"]]
        hits = sum(v.get("hits", 0) for v in strike_values)
        detected = sum(v.get("detected", 0) for v in strike_values)
        truth = sum(v.get("truth", 0) for v in strike_values)
        result[name] = {"tracking": correct / total if total else None,
                        "strike_precision": hits / detected if detected else (1 if strike_values and not truth else None),
                        "strike_recall": hits / truth if truth else (1 if strike_values else None),
                        "videos": len({v["sha256"] for v in values}), "samples": total,
                        "on_other": people[name][0] / people[name][1] if people[name][1] else None,
                        "on_other_samples": people[name][1], "on_other_videos": len(people[name][2])}
    return result


@router.get("/tuning/readiness")
def tuning_readiness(user: dict = Depends(accounts.require_admin)):
    import gt_tune
    result = gt_tune.readiness()
    with accounts.db() as c:
        job = c.execute("SELECT id,status,progress,error,created,started,finished FROM gt_jobs WHERE kind='tune' ORDER BY created DESC LIMIT 1").fetchone()
    result["job"] = dict(job) if job else None
    return result


@router.post("/tuning")
def start_tuning(user: dict = Depends(accounts.require_admin)):
    # 学習は準備中。今の作りは本番の設定値を一時的に書きかえるため、同時に動く利用者の解析に影響しうる。
    # また候補ごとに骨格を取り直すので非常に遅い。設定を引数で渡す形と候補キャッシュ（段階B）ができるまで止める。
    if os.environ.get("KENDO_GT_TUNING_ENABLED") != "1":
        raise HTTPException(409, "学習は準備中です（安全に動かす仕組みを作っています）")
    import gt_tune
    ready = gt_tune.readiness()
    if not ready["enabled"]:
        raise HTTPException(409, f"あと{ready['remaining']}本で学習できます")
    import gt_worker
    job_id = gt_worker.enqueue_tune()
    _audit(user, "tuning.enqueue", None, {"job_id": job_id, "complete": ready["complete"]})
    return {"job_id": job_id, "status": "queued"}


@router.get("/proposals")
def list_proposals(user: dict = Depends(accounts.require_admin)):
    with accounts.db() as c:
        rows = c.execute("SELECT id,status,config_json,result_json,created,job_id FROM gt_proposals ORDER BY created DESC").fetchall()
    return [{"id": r["id"], "status": r["status"], "config": json.loads(r["config_json"]),
             "result": json.loads(r["result_json"]), "created": r["created"], "job_id": r["job_id"]} for r in rows]


# ---- 正解データまとめ（画面の「正解データまとめ」から1つにまとめて送られる） ----
MAX_DATASET_BYTES = 50 * 1024 * 1024


def _dataset_dir():
    return EVAL_DIR / "datasets"


@router.post("/dataset")
async def save_dataset(request: Request, user: dict = Depends(accounts.require_admin)):
    """動画ごとにまとめた正解を受け取り、送られた動画・種類の正解をこの内容に入れ替える。
    前の内容と送られたまとめは datasets/ に控えとして残す（知らない選手・会場で確かめる元データ）。"""
    raw = await request.body()
    if len(raw) > MAX_DATASET_BYTES:
        raise HTTPException(413, "まとめは50MBまでです")
    try:
        data = json.loads(raw)
    except Exception:
        raise HTTPException(400, "JSONを読めません")
    if not isinstance(data, dict) or data.get("kind") != "gt_dataset" or not isinstance(data.get("videos"), list):
        raise HTTPException(400, "正解データまとめの形が正しくありません")
    prepared = []
    for video in data["videos"]:
        sha = str((video or {}).get("sha256", "")).lower()
        if not re.fullmatch(r"[0-9a-f]{64}", sha):
            raise HTTPException(400, "動画の sha256 が正しくありません")
        for label in video.get("labels") or []:
            body = (label or {}).get("data")
            manifest = _validate(body)
            if manifest["sha256"].lower() != sha:
                raise HTTPException(400, "別の動画の正解が混ざっています")
            prepared.append((sha, body))
    if not prepared:
        raise HTTPException(400, "正解が1つも入っていません")

    sid = f"{datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S')}-{secrets.token_hex(3)}"
    folder = _dataset_dir()
    folder.mkdir(parents=True, exist_ok=True)
    targets = {(sha, body["kind"]) for sha, body in prepared}
    now = accounts.now_iso()
    with accounts.db() as c:
        old = [dict(r) for r in c.execute("SELECT * FROM gt_labels").fetchall() if (r["sha256"], r["kind"]) in targets]
        # 入れ替える前の内容を控えに残す（消す前に書く）
        (folder / f"{sid}-before.json").write_text(json.dumps(old, ensure_ascii=False), encoding="utf-8")
        owner = {(r["sha256"], r["kind"], r["labeler"]): r["created_by"] for r in old}
        for sha, kind in targets:
            c.execute("DELETE FROM gt_labels WHERE sha256=? AND kind=?", (sha, kind))
        for sha, body in prepared:
            labeler = str(body.get("labeler") or "名前なし")[:100]
            body["labeler"] = labeler
            created_by = owner.get((sha, body["kind"], labeler), user["id"])
            result = check_complete(body)
            c.execute("""INSERT INTO gt_labels(id,sha256,video_name,kind,labeler,data,created_by,created_date,attempt,complete,missing)
                         VALUES(?,?,?,?,?,?,?,?,?,?,?)""", (uuid.uuid4().hex, sha, str(body.get("video_name") or ""), body["kind"],
                      labeler, json.dumps(body, ensure_ascii=False), created_by, now,
                      _next_attempt(c, sha, body["kind"], created_by), int(result["complete"]),
                      json.dumps(result["missing"], ensure_ascii=False)))
        with_video = {r["sha256"] for r in c.execute("SELECT sha256 FROM gt_videos").fetchall()}
    snapshot = {**data, "id": sid, "saved_at": now, "saved_by": user.get("name") or user["id"]}
    text = json.dumps(snapshot, ensure_ascii=False)
    (folder / f"{sid}.json").write_text(text, encoding="utf-8")
    (folder / "latest.json").write_text(text, encoding="utf-8")
    _audit(user, "dataset.save", None, {"id": sid, "videos": len(data["videos"]), "labels": len(prepared), "replaced": len(old)})
    import gt_worker
    for sha in {sha for sha, _ in prepared} & with_video:
        gt_worker.enqueue(sha)
    return {"ok": True, "id": sid, "videos": len(data["videos"]), "labels": len(prepared), "replaced": len(old)}


@router.get("/dataset/latest")
def latest_dataset(user: dict = Depends(accounts.require_admin)):
    path = _dataset_dir() / "latest.json"
    if not path.exists():
        return {"id": None}
    data = json.loads(path.read_text(encoding="utf-8"))
    return {"id": data.get("id"), "saved_at": data.get("saved_at"), "saved_by": data.get("saved_by"),
            "videos": [{"sha256": v.get("sha256"), "title": v.get("title"), "labels": len(v.get("labels") or []),
                        "todos": v.get("todos") or []} for v in data.get("videos", [])]}


_init()
