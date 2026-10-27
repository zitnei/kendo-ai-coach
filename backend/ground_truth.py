"""社内スタッフ用の正解ラベル保管。動画本体は保存しない。"""
import json
import re
import uuid

from fastapi import APIRouter, Depends, HTTPException, Request

import accounts

router = APIRouter(prefix="/api/gt")
MAX_LABEL_BYTES = 5 * 1024 * 1024
KINDS = {"positions", "strikes", "tracking"}


def _init():
    with accounts.db() as c:
        c.execute("""CREATE TABLE IF NOT EXISTS gt_labels (
            id TEXT PRIMARY KEY, sha256 TEXT NOT NULL, video_name TEXT NOT NULL, kind TEXT NOT NULL,
            labeler TEXT NOT NULL, data TEXT NOT NULL, created_by TEXT NOT NULL, created_date TEXT NOT NULL)""")
        c.execute("CREATE INDEX IF NOT EXISTS gt_labels_sha ON gt_labels(sha256)")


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
    if data["kind"] == "positions" and (data.get("version") != 1 or data.get("schema_version") != 1 or not isinstance(data.get("items"), dict)):
        raise HTTPException(400, "positions の形が正しくありません")
    if data["kind"] == "strikes" and not isinstance(data.get("marks"), list):
        raise HTTPException(400, "strikes の形が正しくありません")
    if data["kind"] == "tracking" and not isinstance(data.get("items"), dict):
        raise HTTPException(400, "tracking の形が正しくありません")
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
    with accounts.db() as c:
        c.execute("INSERT INTO gt_labels VALUES(?,?,?,?,?,?,?,?)", (iid, manifest["sha256"].lower(), str(data.get("video_name") or ""),
                  data["kind"], labeler, json.dumps(data, ensure_ascii=False), user["id"], now))
    return {"id": iid, "ok": True}


@router.get("/labels")
def list_labels(user: dict = Depends(accounts.require_admin_or_staff)):
    with accounts.db() as c:
        if user["role"] == "admin":
            rows = c.execute("SELECT id,sha256,video_name,kind,labeler,created_by,created_date,data FROM gt_labels ORDER BY created_date DESC").fetchall()
        else:
            rows = c.execute("SELECT id,sha256,video_name,kind,labeler,created_by,created_date,data FROM gt_labels WHERE created_by=? ORDER BY created_date DESC", (user["id"],)).fetchall()
        return [{**dict(r), "data": json.loads(r["data"])} for r in rows]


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


_init()
