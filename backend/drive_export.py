"""選手の成長の記録（1年分）を、Google の共有ドライブ「9 DX利用者用」の「個人データ」フォルダに書き出す。

【自動】分析が保存されるたびに（選手が決まっている分析だけ）、サーバーがその選手の記録を書き直す。
        子ども・保護者・スタッフは何もしなくてよい。失敗しても分析の保存は止めない（次の分析のときにまた書く）。
【手動】管理者・スタッフは、成長の欄の「Googleドライブに保存」でも書き出せる。

書き込みは Google Apps Script（docs/tools/growth_to_drive.gs）が行う。管理者が1回だけ、共有ドライブに書ける
Google アカウントでそのスクリプトを「ウェブアプリ」として公開し、URL と合言葉をサーバーに入れる（set_drive.ps1）:
  KENDO_DRIVE_GAS_URL / KENDO_DRIVE_GAS_TOKEN
アプリ（ブラウザ）は合言葉を知らない。
"""
import json
import math
import os
import queue
import threading
import time
import urllib.request
import urllib.error
from datetime import datetime, timezone

from fastapi import APIRouter, Body, Depends
from fastapi.responses import JSONResponse

import accounts

router = APIRouter(prefix="/api")
MAX_BYTES = 2_000_000


def _config():
    return os.environ.get("KENDO_DRIVE_GAS_URL", "").strip(), os.environ.get("KENDO_DRIVE_GAS_TOKEN", "").strip()


def _post(payload: dict) -> dict:
    """Apps Script に送る。返事は {"ok": bool, "url"?, "error"?}"""
    url, token = _config()
    if not (url and token):
        return {"ok": False, "error": "Googleドライブへの書き出しは、まだ設定されていません（管理者が設定します）", "code": 503}
    body = json.dumps({**payload, "token": token}, ensure_ascii=False).encode("utf-8")
    if len(body) > MAX_BYTES:
        return {"ok": False, "error": "送る量が多すぎます", "code": 413}
    req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json"}, method="POST")
    try:
        # Apps Script は POST のあと別のURLへ回す（302）。urllib はそこへ GET で取りに行く＝正しい動き
        with urllib.request.urlopen(req, timeout=60) as r:
            text = r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return {"ok": False, "error": f"Googleドライブに書けませんでした（HTTP {e.code}）", "code": 502}
    except Exception as e:
        return {"ok": False, "error": f"Googleドライブにつながりませんでした（{type(e).__name__}）", "code": 502}
    try:
        res = json.loads(text)
    except ValueError:
        return {"ok": False, "error": "Googleドライブの返事が読めませんでした（スクリプトの公開設定を確かめてください）", "code": 502}
    if not res.get("ok"):
        return {"ok": False, "error": str(res.get("error") or "書き出しに失敗しました"), "code": 502}
    return {"ok": True, "url": res.get("url"), "rows": res.get("rows")}


# ---- 画面と同じ「分析ごとの行」と「1年の成長」（frontend/src/lib/masterGrowth.ts と同じ決まり） ----

def _sd(a: dict) -> dict:
    sd = a.get("score_details")
    if isinstance(sd, str):
        try:
            sd = json.loads(sd)
        except ValueError:
            sd = None
    return sd if isinstance(sd, dict) else {}


def _date(a: dict) -> str:
    return str(a.get("performed_date") or a.get("created_date") or "")[:10]


def export_rows(analyses: list) -> list:
    rows = []
    for a in analyses:
        sd = _sd(a)
        mc = sd.get("masterComparison") or {}
        ps = mc.get("phaseScores") or {}
        cats = {c.get("key"): c.get("score") for c in ((sd.get("shinGiTai") or {}).get("categories") or []) if isinstance(c, dict)}
        rows.append({
            "id": a.get("id"), "date": _date(a),
            "overall": mc.get("overall"), "kamae": ps.get("kamae"), "furikaburi": ps.get("furikaburi"),
            "datotsu": ps.get("datotsu"), "zanshin": ps.get("zanshin"),
            "strikes": len(mc.get("strikes") or []) if mc else None,
            "main": ((mc.get("main") or {}).get("title") or "大きなずれなし") if mc else "",
            "teaching": (sd.get("teaching") or {}).get("text") or "",
            "total": a.get("total_score") if a.get("total_score") is not None else (sd.get("shinGiTai") or {}).get("total"),
            "shin": cats.get("shin"), "gi": cats.get("gi"), "tai": cats.get("tai"), "master": mc.get("master") or "",
        })
    return rows


def _mean(v):
    return sum(v) / len(v) if v else 0.0


def _var(v):
    m = _mean(v)
    return sum((x - m) ** 2 for x in v) / (len(v) - 1) if len(v) > 1 else 0.0


LABEL = {"up": "伸びた", "down": "下がった", "flat": "はっきりした差はまだ無い", "unknown": "まだ判断できない"}
ISSUE_LABEL = {"up": "直ってきた", "down": "増えた", "flat": "変わらない", "unknown": "判断できない"}


def growth(analyses: list, now: float = None) -> dict:
    now = now or time.time()
    rows = []
    for a in analyses:
        mc = _sd(a).get("masterComparison") or {}
        try:
            t = datetime.fromisoformat(_date(a)).replace(tzinfo=timezone.utc).timestamp()
        except ValueError:
            continue
        if mc.get("strikes") and now - t <= 366 * 86400:
            rows.append((t, mc))
    rows.sort(key=lambda x: x[0])
    if len(rows) < 2:
        return {"label": LABEL["unknown"], "reason": "八段の先生と比べた分析が2回以上たまると、伸びたかを判断します。", "issues": []}
    k = max(1, len(rows) // 3)
    early, late = rows[:k], rows[-k:]
    es = [s.get("score", 0) for _, mc in early for s in mc["strikes"]]
    ls = [s.get("score", 0) for _, mc in late for s in mc["strikes"]]
    day = lambda t: datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%d")
    before = {"mean": round(_mean(es), 1), "n": len(es), "from": day(early[0][0]), "to": day(early[-1][0])}
    after = {"mean": round(_mean(ls), 1), "n": len(ls), "from": day(late[0][0]), "to": day(late[-1][0])}
    diff = round(_mean(ls) - _mean(es), 1)
    enough = len(es) >= 20 and len(ls) >= 20
    titles = {}
    for _, mc in rows:
        for s in mc["strikes"]:
            for i in s.get("issues") or []:
                titles.setdefault(i.get("key"), i.get("title") or i.get("key"))

    def rate(rs, key):
        al = [s for _, mc in rs for s in mc["strikes"]]
        return sum(1 for s in al if any(i.get("key") == key for i in (s.get("issues") or []))) / len(al) if al else 0

    issues = []
    for key in titles:
        b, a_ = rate(early, key), rate(late, key)
        p = (b * len(es) + a_ * len(ls)) / max(1, len(es) + len(ls))
        se = math.sqrt(max(1e-9, p * (1 - p) * (1 / max(1, len(es)) + 1 / max(1, len(ls)))))
        v = "unknown" if not enough else "up" if a_ - b < -2 * se else "down" if a_ - b > 2 * se else "flat"
        if b >= 0.1 or a_ >= 0.1:
            issues.append({"key": key, "title": ISSUE_TITLE.get(key, titles[key]), "before": round(b * 100), "after": round(a_ * 100), "label": ISSUE_LABEL[v]})
    if not enough:
        return {"label": LABEL["unknown"], "before": before, "after": after, "diff": diff, "issues": issues,
                "reason": f"打突の数が少ないため（最初 {len(es)}本・最近 {len(ls)}本。それぞれ20本以上で判断します）、まだ判断しません。"}
    se = math.sqrt(_var(es) / len(es) + _var(ls) / len(ls))
    v = "up" if diff > 2 * se else "down" if diff < -2 * se else "flat"
    reason = (f"最初の時期より、八段の先生との近さが {diff} 点上がりました。打突の数（{len(es)}本と{len(ls)}本）から見て、たまたまではない差です。" if v == "up"
              else f"最初の時期より {abs(diff)} 点下がりました。撮り方（向き・距離）が変わっていないかも確かめてください。" if v == "down"
              else f"差は {diff} 点で、打突ごとのばらつきの範囲です。はっきり伸びた・下がったとはまだ言えません。")
    return {"label": LABEL[v], "reason": reason, "before": before, "after": after, "diff": diff, "issues": issues}


# 直す所の名前（frontend/src/lib/masterCompare.ts の ISSUE_JP と同じ）
ISSUE_TITLE = {
    "small_furikaburi": "振りかぶりが小さい", "big_furikaburi": "振りかぶりが大きすぎる", "bent_arms": "打つ瞬間に腕が伸びていない",
    "lean_forward": "打つときに前のめりになる", "lean_back": "打つときにのけぞる", "hip_drop": "打つときに腰が落ちる",
    "slow_hikitsuke": "打った後の左足の引きつけが遅い", "short_fumikomi": "踏み込みが小さい", "kamae_lean": "構えで体が傾いている",
}


# ---- 自動の書き出し（分析が保存されたら、裏で選手ごとに1回） ----

_q: "queue.Queue[str]" = queue.Queue()
_pending: set = set()
_lock = threading.Lock()
LAST: dict = {}        # 選手ID → 最後の結果（管理者が確かめる用）


def export_player(player_id: str) -> dict:
    with accounts.db() as c:
        p = c.execute("SELECT * FROM players WHERE id=?", (player_id,)).fetchone()
        if not p:
            return {"ok": False, "error": "選手が見つかりません"}
        name = str(json.loads(p["data"]).get("name") or "").strip()
        analyses = [accounts._row_out(r) for r in c.execute("SELECT * FROM analyses WHERE player_id=? ORDER BY created_date", (player_id,))]
    if not name:
        return {"ok": False, "error": "選手の名前がありません"}
    return _post({"player": name[:60], "playerId": player_id, "rows": export_rows(analyses), "growth": growth(analyses), "by": "自動"})


def _worker():
    while True:
        pid = _q.get()
        time.sleep(5)            # 同じ選手の保存が続いたら、まとめて1回にする
        with _lock:
            _pending.discard(pid)
        try:
            LAST[pid] = {**export_player(pid), "at": time.time()}
        except Exception as e:
            LAST[pid] = {"ok": False, "error": type(e).__name__, "at": time.time()}


def schedule(player_id: str) -> None:
    url, token = _config()
    if not (url and token):
        return
    with _lock:
        if player_id in _pending:
            return
        _pending.add(player_id)
    _q.put(player_id)


threading.Thread(target=_worker, daemon=True, name="drive-export").start()
accounts.ON_ANALYSIS_CHANGED.append(schedule)


# ---- 画面から ----

@router.get("/drive/status")
def drive_status(user: dict = Depends(accounts.require_admin_or_staff)):
    url, token = _config()
    return {"ok": True, "ready": bool(url and token)}


@router.post("/drive/growth")
def drive_growth(payload: dict = Body(...), user: dict = Depends(accounts.require_admin_or_staff)):
    player = str(payload.get("player") or "").strip()
    if not player:
        return JSONResponse({"ok": False, "error": "選手の名前がありません"}, status_code=400)
    pid = str(payload.get("playerId") or "")
    if pid:
        # 選手が分かれば、サーバーの記録から書く（画面の手元の分析だけに頼らない）。スタッフは担当の選手だけ
        with accounts.db() as c:
            accounts._get_player(c, user, pid)
        r = export_player(pid)
    else:
        r = _post({"player": player[:60], "playerId": "", "by": str(user.get("email") or ""),
                   "rows": payload.get("rows") if isinstance(payload.get("rows"), list) else [],
                   "growth": payload.get("growth") if isinstance(payload.get("growth"), dict) else {}})
    if not r.get("ok"):
        return JSONResponse({"ok": False, "error": r.get("error")}, status_code=r.get("code", 502))
    return r
