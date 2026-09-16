"""AIコーチのコメントを作る。

考え方（指導者に間違ったことを見せないため）:
  1. AIには数字を作らせない。こちらで計算した事実（点数・全国平均・比較）だけを渡す。
  2. 返ってきた文章に出てくる数字を、渡した事実の数字と突き合わせる。
     事実に無い数字が入っていたら、その文章は捨てる（アプリ側の決まった文章が出る）。
  3. 失敗しても例外を投げない。使えるものだけ返す。画面が止まらないことを最優先にする。

設定（/etc/kendo-backend.env）:
  KENDO_LLM_PROVIDER = gemini | echo | off   （echo は鍵なしの動作確認用）
  KENDO_LLM_KEY      = APIキー
  KENDO_LLM_MODEL    = gemini-2.5-flash など
指示文は prompts/coach_comment.txt。文章の調子を変えたいときは、このファイルだけ直す。
外部ライブラリは使わない（標準の urllib のみ）。入れ替えや更新で壊れないようにするため。
"""
from __future__ import annotations

import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request

PROVIDER = os.environ.get("KENDO_LLM_PROVIDER", "off").strip().lower()
API_KEY = os.environ.get("KENDO_LLM_KEY", "").strip()
MODEL = os.environ.get("KENDO_LLM_MODEL", "gemini-2.5-flash").strip()
TIMEOUT = float(os.environ.get("KENDO_LLM_TIMEOUT", "25"))
MAX_CHARS = int(os.environ.get("KENDO_LLM_MAX_CHARS", "400"))

_PROMPT_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "prompts", "coach_comment.txt")

SECTIONS = ("mental", "technique", "fitness", "overall")


def available() -> bool:
    """AIコメントを出せる状態か。"""
    if PROVIDER == "echo":
        return True
    return PROVIDER == "gemini" and bool(API_KEY)


def status() -> dict:
    return {"provider": PROVIDER, "model": MODEL if PROVIDER == "gemini" else None, "ready": available()}


def load_prompt() -> str:
    with open(_PROMPT_PATH, encoding="utf-8") as f:
        return f.read()


# ---- 数字の突き合わせ --------------------------------------------------------

_NUM = re.compile(r"\d+(?:\.\d+)?")


def numbers_in(text: str) -> set[str]:
    """文章に出てくる数字。表記ゆれを吸収するため、末尾の 0 と小数点を落として比べる。"""
    out = set()
    for m in _NUM.findall(text or ""):
        out.add(_norm_num(m))
    return out


def _norm_num(s: str) -> str:
    try:
        v = float(s)
    except ValueError:
        return s
    return str(int(v)) if v == int(v) else str(round(v, 2))


def allowed_numbers(facts: dict) -> set[str]:
    """事実の中に出てくる数字を全部集める（入れ子も見る）。"""
    out: set[str] = set()

    def walk(x):
        if isinstance(x, dict):
            for v in x.values():
                walk(v)
        elif isinstance(x, (list, tuple)):
            for v in x:
                walk(v)
        elif isinstance(x, bool):
            pass
        elif isinstance(x, (int, float)):
            out.add(_norm_num(str(x)))
        elif isinstance(x, str):
            for m in _NUM.findall(x):
                out.add(_norm_num(m))

    walk(facts)
    # 1〜10 は「10点満点」「5段階」など言い回しに使われるので許す
    out.update(str(i) for i in range(1, 11))
    return out


# こちらが渡していない種類の話。1つでも入っていたら、その文章は使わない。
# （数字の検査だけでは「県内で3位」のような作り話を止められなかったため）
BANNED: list[tuple[str, str]] = [
    (r"第?\s*\d+\s*位", "順位の断定"),
    (r"順位|ランキング|上位入賞|入賞|優勝|全国大会|県大会|地区大会", "大会・順位の話（渡していない）"),
    (r"偏差値", "偏差値（出していない）"),
    (r"診断|病気|疾患|治療|受診|骨折|捻挫|肉離れ|故障して", "医療の話"),
    (r"必ず勝|絶対に勝|確実に勝", "勝敗の断定"),
    (r"才能がな|向いていな|センスがな|ダメ", "選手を否定する言い方"),
]


def check_text(text: str, allowed: set[str]) -> tuple[bool, list[str]]:
    """事実に無い数字・渡していない種類の話が入っていないか。入っていたら使わない。"""
    if not text or not text.strip():
        return False, ["空の文章"]
    if len(text) > MAX_CHARS:
        return False, [f"長すぎる({len(text)}字)"]
    for pattern, reason in BANNED:
        if re.search(pattern, text):
            return False, [reason]
    bad = sorted(n for n in numbers_in(text) if n not in allowed)
    return (not bad), (["事実に無い数字: " + "・".join(bad)] if bad else [])


# ---- AIの呼び出し ------------------------------------------------------------

def _call_gemini(prompt: str) -> str:
    url = (f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent"
           f"?key={urllib.parse.quote(API_KEY)}")
    body = json.dumps({
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": 0.4, "maxOutputTokens": 1200, "responseMimeType": "application/json"},
    }).encode("utf-8")
    req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=TIMEOUT) as res:
        data = json.loads(res.read().decode("utf-8"))
    return data["candidates"][0]["content"]["parts"][0]["text"]


def _call_echo(prompt: str) -> str:
    """鍵なしで仕組みだけ確かめるための偽物。事実に無い数字は出さない。"""
    return json.dumps({k: f"（動作確認用の文章です。{k}）" for k in SECTIONS}, ensure_ascii=False)


def _parse(raw: str) -> dict:
    """JSONを取り出す。前後に説明が付いていても拾えるようにする。"""
    raw = (raw or "").strip()
    if raw.startswith("```"):
        raw = re.sub(r"^```[a-zA-Z]*\s*|\s*```$", "", raw)
    try:
        return json.loads(raw)
    except Exception:
        m = re.search(r"\{.*\}", raw, re.S)
        if not m:
            return {}
        try:
            return json.loads(m.group(0))
        except Exception:
            return {}


def generate(facts: dict) -> dict:
    """
    事実からコメントを作る。返すもの:
      {"ok": bool, "comments": {section: text}, "rejected": {section: 理由}, "model": str, "seconds": float, "error": str|None}
    ok=False でも例外は投げない。呼び出し側は、使える項目だけ使い、
    残りはアプリの決まった文章を出せばよい。
    """
    t0 = time.monotonic()
    result = {"ok": False, "comments": {}, "rejected": {}, "model": MODEL, "seconds": 0.0, "error": None}
    if not available():
        result["error"] = "AIコメントは設定されていません"
        return result

    prompt = load_prompt().replace("{facts}", json.dumps(facts, ensure_ascii=False, indent=1))
    try:
        raw = _call_echo(prompt) if PROVIDER == "echo" else _call_gemini(prompt)
    except urllib.error.HTTPError as e:
        result["error"] = f"AIの呼び出しに失敗しました（HTTP {e.code}）"
        result["seconds"] = round(time.monotonic() - t0, 2)
        return result
    except Exception as e:
        result["error"] = f"AIの呼び出しに失敗しました（{type(e).__name__}）"
        result["seconds"] = round(time.monotonic() - t0, 2)
        return result

    parsed = _parse(raw)
    allowed = allowed_numbers(facts)
    for key in SECTIONS:
        text = (parsed.get(key) or "").strip()
        ok, bad = check_text(text, allowed)
        if ok:
            result["comments"][key] = text
        elif text:
            result["rejected"][key] = bad[0] if bad else "使えない文章"
    result["ok"] = bool(result["comments"])
    result["seconds"] = round(time.monotonic() - t0, 2)
    return result
