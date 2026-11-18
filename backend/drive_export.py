"""選手の成長の記録（1年分）を、Google の共有ドライブ「9 DX利用者用」の「個人データ」フォルダに書き出す。

書き込みは Google Apps Script（docs/tools/growth_to_drive.gs）が行う。共有ドライブに書ける Google アカウントで
そのスクリプトを「ウェブアプリ」として公開し、URL と合言葉をサーバーの環境変数に入れる:
  KENDO_DRIVE_GAS_URL    … https://script.google.com/macros/s/.../exec
  KENDO_DRIVE_GAS_TOKEN  … スクリプトのプロパティ TOKEN と同じ文字列
アプリ（ブラウザ）は合言葉を知らない。管理者・スタッフがログインして送ったときだけ、サーバーが合言葉を付けて渡す。
"""
import json
import os
import urllib.request
import urllib.error

from fastapi import APIRouter, Body, Depends
from fastapi.responses import JSONResponse

import accounts

router = APIRouter(prefix="/api")
MAX_BYTES = 2_000_000


def _config():
    return os.environ.get("KENDO_DRIVE_GAS_URL", "").strip(), os.environ.get("KENDO_DRIVE_GAS_TOKEN", "").strip()


@router.get("/drive/status")
def drive_status(user: dict = Depends(accounts.require_admin_or_staff)):
    url, token = _config()
    return {"ok": True, "ready": bool(url and token)}


@router.post("/drive/growth")
def drive_growth(payload: dict = Body(...), user: dict = Depends(accounts.require_admin_or_staff)):
    url, token = _config()
    if not (url and token):
        return JSONResponse({"ok": False, "error": "Googleドライブへの書き出しは、まだ設定されていません（管理者が設定します）"}, status_code=503)
    player = str(payload.get("player") or "").strip()
    if not player:
        return JSONResponse({"ok": False, "error": "選手の名前がありません"}, status_code=400)
    body = json.dumps({
        "token": token,
        "player": player[:60],
        "playerId": str(payload.get("playerId") or "")[:80],
        "rows": payload.get("rows") if isinstance(payload.get("rows"), list) else [],
        "growth": payload.get("growth") if isinstance(payload.get("growth"), dict) else {},
        "by": str(user.get("email") or ""),
    }, ensure_ascii=False).encode("utf-8")
    if len(body) > MAX_BYTES:
        return JSONResponse({"ok": False, "error": "送る量が多すぎます"}, status_code=413)
    req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json"}, method="POST")
    try:
        # Apps Script は POST のあと別のURLへ回す（302）。urllib はそこへ GET で取りに行く＝正しい動き
        with urllib.request.urlopen(req, timeout=60) as r:
            text = r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return JSONResponse({"ok": False, "error": f"Googleドライブに書けませんでした（HTTP {e.code}）"}, status_code=502)
    except Exception as e:
        return JSONResponse({"ok": False, "error": f"Googleドライブにつながりませんでした（{type(e).__name__}）"}, status_code=502)
    try:
        res = json.loads(text)
    except ValueError:
        return JSONResponse({"ok": False, "error": "Googleドライブの返事が読めませんでした（スクリプトの公開設定を確かめてください）"}, status_code=502)
    if not res.get("ok"):
        return JSONResponse({"ok": False, "error": str(res.get("error") or "書き出しに失敗しました")}, status_code=502)
    return {"ok": True, "url": res.get("url"), "rows": res.get("rows")}
