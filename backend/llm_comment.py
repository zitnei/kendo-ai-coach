"""AIコーチのコメントを作る。

考え方（指導者に間違ったことを見せないため）:
  1. AIには数字を作らせない。こちらで計算した事実（点数・全国平均・比較）だけを渡す。
  2. 返ってきた文章に出てくる数字を、渡した事実の数字と突き合わせる。
     事実に無い数字が入っていたら、その文章は捨てる（アプリ側の決まった文章が出る）。
  3. 失敗しても例外を投げない。使えるものだけ返す。画面が止まらないことを最優先にする。

  4. AIは何社か並べておく。上限に当たった・落ちた・作り話をしたときは、
     自動で次のAIに聞き直す（無料枠のまま長く使うため）。

設定（/etc/kendo-backend.env）:
  KENDO_LLM_PROVIDERS = "gemini,groq,cerebras,openrouter"  上から順に試す
        使えるもの: gemini / gemini-lite / groq / cloudflare / openrouter / mistral / openai / local
        cloudflare は KENDO_LLM_CF_ACCOUNT（アカウントID）も必要
        echo は鍵なしの動作確認用、off は使わない
  KENDO_LLM_KEY_GEMINI / _GROQ / _CEREBRAS ... = AIごとのAPIキー
  KENDO_LLM_KEY        = 上が無いときに使う共通のキー
  KENDO_LLM_MODEL_GROQ ... = モデルを変えたいときだけ
  KENDO_LLM_COOLDOWN   = 上限に当たったAIを休ませる秒数（既定1800＝30分）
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

_PROMPT_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "prompts", "coach_comment.txt")

SECTIONS = ("mental", "technique", "fitness", "overall")

# 使うAIを、上から順に並べる。上限に当たった／失敗した／文章が検査を通らなかったときは、
# 自動で次のAIに聞き直す。すべて無料枠で使える。
#   例: KENDO_LLM_PROVIDERS="gemini,groq,cerebras,openrouter"
# Google の AI（generativelanguage.googleapis.com）は IPv4 でつなぐ。
# 2026-10-13、VPS から IPv6 で行くと「User location is not supported」（400）で断られ、
# IPv4 では普通に答えた（同じキー・同じ中身で確認）。サーバー全体の設定は変えず、ここだけ IPv4 にする。
import socket as _socket
_orig_getaddrinfo = _socket.getaddrinfo


def _getaddrinfo_v4_for_google(host, *args, **kwargs):
    res = _orig_getaddrinfo(host, *args, **kwargs)
    if isinstance(host, str) and host.endswith("googleapis.com"):
        v4 = [r for r in res if r[0] == _socket.AF_INET]
        if v4:
            return v4
    return res


_socket.getaddrinfo = _getaddrinfo_v4_for_google

# 鍵は、まとめて KENDO_LLM_KEY か、AIごとに KENDO_LLM_KEY_GEMINI などで指定する。
_ORDER_RAW = os.environ.get("KENDO_LLM_PROVIDERS") or os.environ.get("KENDO_LLM_PROVIDER", "off")
PROVIDERS = [p.strip().lower() for p in _ORDER_RAW.split(",") if p.strip()]
TIMEOUT = float(os.environ.get("KENDO_LLM_TIMEOUT", "25"))
MAX_CHARS = int(os.environ.get("KENDO_LLM_MAX_CHARS", "400"))
# 上限に当たったAIを、次に試すまで休ませる時間（秒）。既定30分
COOLDOWN = float(os.environ.get("KENDO_LLM_COOLDOWN", "1800"))

# OpenAI と同じ形で呼べるAIたち: (呼び出し先, 既定のモデル)
OPENAI_COMPAT: dict[str, tuple[str, str]] = {
    # Groq は 2026-08-16 に Llama 3.3 を無料枠から外した。gpt-oss-120b は無料（1日1,000回・20万トークン）
    "groq":       ("https://api.groq.com/openai/v1/chat/completions", "openai/gpt-oss-120b"),
    # Cloudflare Workers AI（1日1万ニューロン無料・学習に使わないと明記）。アカウントIDが必要
    "cloudflare": ("https://api.cloudflare.com/client/v4/accounts/{account}/ai/v1/chat/completions",
                   "@cf/openai/gpt-oss-120b"),
    "cerebras":   ("https://api.cerebras.ai/v1/chat/completions", "llama-3.3-70b"),
    "openrouter": ("https://openrouter.ai/api/v1/chat/completions", "meta-llama/llama-3.3-70b-instruct:free"),
    "mistral":    ("https://api.mistral.ai/v1/chat/completions", "mistral-large-latest"),
    "openai":     ("https://api.openai.com/v1/chat/completions", "gpt-4o-mini"),
    # このVPSの中で動かす自前のAI（llama.cpp の llama-server）。鍵も上限も無い。
    # 場所を変えるときは KENDO_LLM_URL_LOCAL で指定する。
    "local":      (os.environ.get("KENDO_LLM_URL_LOCAL", "http://127.0.0.1:8090/v1/chat/completions"), "local"),
}
# Gemini はモデルごとに上限（1分・1日の回数）が別枠。同じキーのまま別モデルを並べると、
# Flash が上限のときに Flash-Lite へ自動で回せる（例: KENDO_LLM_PROVIDERS=gemini,gemini-lite）
# 2026-09-18 に同じ事実で比べた結果（検査はすべて合格）:
#   3.8 Flash（考える量 low）… 文章が最も具体的で正確。12秒。1回約0.26円（2027年1月から約2倍）
#   3.5 Flash-Lite          … 1秒。正確。1回約0.11円
#   2.5 Flash               … 以前「平均くらい」を「上回る」と言い換えた
GEMINI_MODELS = {"gemini": "gemini-3.8-flash", "gemini-lite": "gemini-3.5-flash-lite"}
DEFAULT_MODEL = {**GEMINI_MODELS, **{k: v[1] for k, v in OPENAI_COMPAT.items()}}


def _env_name(provider: str) -> str:
    return provider.upper().replace("-", "_")


def key_for(provider: str) -> str:
    """そのAIの鍵。AIごとの設定が無ければ、共通の KENDO_LLM_KEY を使う。
    Gemini の別モデル（gemini-lite など）は、Gemini の鍵をそのまま使う。"""
    return (os.environ.get(f"KENDO_LLM_KEY_{_env_name(provider)}")
            or (os.environ.get("KENDO_LLM_KEY_GEMINI") if provider in GEMINI_MODELS else None)
            or os.environ.get("KENDO_LLM_KEY", "")).strip()


def model_for(provider: str) -> str:
    return (os.environ.get(f"KENDO_LLM_MODEL_{_env_name(provider)}")
            or os.environ.get("KENDO_LLM_MODEL", "")
            or DEFAULT_MODEL.get(provider, "")).strip()


def provider_ready(provider: str) -> bool:
    if provider in ("echo", "local"):
        return True      # 自前のAIは鍵がいらない（動いていなければ、次のAIに回る）
    if provider not in DEFAULT_MODEL:
        return False
    if provider == "cloudflare" and not os.environ.get("KENDO_LLM_CF_ACCOUNT", "").strip():
        return False     # Cloudflare はアカウントIDも必要
    return bool(key_for(provider))


def timeout_for(provider: str) -> float:
    """待つ秒数。自前のAIはCPUで動かすぶん遅いので、既定を長くする。"""
    v = os.environ.get(f"KENDO_LLM_TIMEOUT_{_env_name(provider)}")
    if v:
        return float(v)
    return 180.0 if provider == "local" else TIMEOUT


# 上限に当たったAIを休ませる置き場（このプロセスが動いている間だけ覚える）
_cooldown_until: dict[str, float] = {}


def _resting(provider: str) -> bool:
    return time.monotonic() < _cooldown_until.get(provider, 0.0)


def _rest(provider: str, seconds: float | None = None) -> None:
    _cooldown_until[provider] = time.monotonic() + (seconds if seconds else COOLDOWN)


def usable_providers() -> list[str]:
    """設定されていて、いま休んでいないAI。並び順はそのまま（上ほど優先）"""
    return [p for p in PROVIDERS if provider_ready(p) and not _resting(p)]


def available() -> bool:
    """AIコメントを出せる状態か。"""
    return any(provider_ready(p) for p in PROVIDERS)


def status() -> dict:
    now = time.monotonic()
    return {
        "providers": [
            {
                "name": p,
                "model": model_for(p) if p != "echo" else None,
                "ready": provider_ready(p),
                "resting_seconds": max(0, round(_cooldown_until.get(p, 0.0) - now)) or None,
            }
            for p in PROVIDERS
        ],
        "ready": available(),
    }


def load_prompt() -> str:
    with open(_PROMPT_PATH, encoding="utf-8") as f:
        return f.read()


# ---- 個人情報を外に出さない ------------------------------------------------------
# アプリは名前を送らないが、古い版のアプリや n8n の指示の書き換えで入ってきても、ここで必ず消す。
PERSONAL_KEYS = {"選手", "名前", "氏名", "なまえ", "name", "player", "playerName", "email", "メール", "学校", "所属", "道場"}


def strip_personal(x):
    """事実から、名前などの個人を特定できる欄を取り除いた写しを返す（入れ子も見る）。"""
    if isinstance(x, dict):
        return {k: strip_personal(v) for k, v in x.items() if k not in PERSONAL_KEYS}
    if isinstance(x, list):
        return [strip_personal(v) for v in x]
    return x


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
    # 「心理的競技能力診断検査」「自己診断シート」は検査の名前なので、医療の話ではない
    (r"診断(?!検査|シート)|病気|疾患|治療|受診|骨折|捻挫|肉離れ|故障して", "医療の話"),
    (r"必ず勝|絶対に勝|確実に勝", "勝敗の断定"),
    (r"才能がな|向いていな|センスがな|ダメ", "選手を否定する言い方"),
]


# ---- 全国平均との比べ方の突き合わせ ------------------------------------------------
# 数字が正しくても、「平均くらい」の項目を「上回る」と書けば判定を言い換えたことになる。
# 事実に書いた判定（平均より上／平均くらい／平均より下）と、文章の言い方が食い違えば使わない。

_UP = r"上回|より上|より高|より速|超え|勝って"
_DOWN = r"下回|より下|より低|より遅|届かな|及ばな"
_FORBID = {"平均くらい": f"{_UP}|{_DOWN}", "平均より上": _DOWN, "平均より下": _UP}


def average_bands(facts) -> dict[str, str]:
    """事実の中から「項目 → 全国平均と比べた判定」を集める（入れ子も見る）。合計点は「合計」で扱う。"""
    out: dict[str, str] = {}

    def walk(x):
        if isinstance(x, dict):
            label, band = x.get("項目"), x.get("平均と比べて")
            if isinstance(label, str) and band in _FORBID:
                out[label] = band
            if "全国平均の合計点" in x and x.get("比べて") in _FORBID:
                out["合計"] = x["比べて"]
            for v in x.values():
                walk(v)
        elif isinstance(x, (list, tuple)):
            for v in x:
                walk(v)

    walk(facts)
    return out


def check_bands(text: str, bands: dict[str, str]) -> str | None:
    """判定を言い換えた文があれば、その理由を返す（無ければ None）。文ごとに見る。"""
    if not bands:
        return None
    for sentence in re.split(r"[。！？\n]", text or ""):
        if "平均" not in sentence:
            continue          # 全国平均の話をしていない文は見ない
        for label, band in bands.items():
            if label in sentence and re.search(_FORBID[band], sentence):
                return f"判定の言い換え（{label}は「{band}」）"
    return None


def check_text(text: str, allowed: set[str], bands: dict[str, str] | None = None) -> tuple[bool, list[str]]:
    """事実に無い数字・渡していない種類の話・判定の言い換えが入っていないか。入っていたら使わない。"""
    if not text or not text.strip():
        return False, ["空の文章"]
    if len(text) > MAX_CHARS:
        return False, [f"長すぎる({len(text)}字)"]
    for pattern, reason in BANNED:
        if re.search(pattern, text):
            return False, [reason]
    bad = sorted(n for n in numbers_in(text) if n not in allowed)
    if bad:
        return False, ["事実に無い数字: " + "・".join(bad)]
    why = check_bands(text, bands or {})
    return (why is None), ([why] if why else [])


# ---- AIの呼び出し ------------------------------------------------------------

def _call_gemini(prompt: str, model: str, key: str) -> str:
    # キーはURLではなくヘッダーで送る（新しい形式のキーに対応。URLに残らないので安全）
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    config = {"temperature": 0.4, "maxOutputTokens": 2048, "responseMimeType": "application/json"}
    if "2.5-flash" in model:
        # 2.5 Flash は答える前に「考える」ぶんの文字数も上限に数える。
        # そのせいで文章が途中で切れることがあるので、考える時間は使わない（速く・安くもなる）
        config["thinkingConfig"] = {"thinkingBudget": 0}
    elif model.startswith("gemini-3") and "lite" not in model:
        # Gemini 3 系は考える量を段階で決める。考えた分も料金に入るので少なめにする
        # （3.5 Flash で標準のままだと、1回の料金が約6倍・時間も15秒かかった）
        config["thinkingConfig"] = {"thinkingLevel": os.environ.get("KENDO_LLM_THINKING", "low")}
    body = json.dumps({
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": config,
    }).encode("utf-8")
    req = urllib.request.Request(url, data=body, headers={
        "Content-Type": "application/json",
        "x-goog-api-key": key,
    })
    with urllib.request.urlopen(req, timeout=TIMEOUT) as res:
        data = json.loads(res.read().decode("utf-8"))
    return data["candidates"][0]["content"]["parts"][0]["text"]


def _call_openai_compat(prompt: str, model: str, key: str, url: str, timeout: float = 0) -> str:
    """Groq・Cerebras・OpenRouter・Mistral など、OpenAI と同じ形で呼べるAI。"""
    body = json.dumps({
        "model": model,
        "temperature": 0.4,
        "max_tokens": 1200,
        "response_format": {"type": "json_object"},
        "messages": [{"role": "user", "content": prompt}],
    }).encode("utf-8")
    req = urllib.request.Request(url, data=body, headers={
        "Content-Type": "application/json",
        "Authorization": f"Bearer {key}",
    })
    with urllib.request.urlopen(req, timeout=timeout or TIMEOUT) as res:
        data = json.loads(res.read().decode("utf-8"))
    return data["choices"][0]["message"]["content"]


def _call_echo(prompt: str, model: str = "", key: str = "") -> str:
    """鍵なしで仕組みだけ確かめるための偽物。事実に無い数字は出さない。"""
    out = {k: f"（動作確認用の文章です。{k}）" for k in SECTIONS}
    out["text"] = "（動作確認用の文章です。text）"
    return json.dumps(out, ensure_ascii=False)


def call_provider(provider: str, prompt: str) -> str:
    """1つのAIに聞く。失敗したら例外を投げる（呼び出し側が次のAIに回す）。"""
    if provider == "echo":
        return _call_echo(prompt)
    model, key = model_for(provider), key_for(provider)
    if provider in GEMINI_MODELS:
        return _call_gemini(prompt, model, key)
    url = OPENAI_COMPAT[provider][0].replace(
        "{account}", urllib.parse.quote(os.environ.get("KENDO_LLM_CF_ACCOUNT", "").strip()))
    return _call_openai_compat(prompt, model, key, url, timeout_for(provider))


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


def _check_all(parsed: dict, allowed: set[str], bands: dict[str, str] | None = None) -> tuple[dict, dict]:
    """返ってきた文章を項目ごとに検査し、（使える文章, 捨てた理由）に分ける。"""
    good, rejected = {}, {}
    for key in SECTIONS:
        text = (parsed.get(key) or "").strip()
        ok, bad = check_text(text, allowed, bands)
        if ok:
            good[key] = text
        elif text:
            rejected[key] = bad[0] if bad else "使えない文章"
    return good, rejected


# ---- 上限（HTTP 429）の扱い ------------------------------------------------------
# 無料枠には「1日の回数」とは別に「1分あたりの回数」の上限がある。
# 1分の上限は数秒〜数十秒で空くので、そのたびに長く休ませると、AIコメントが長い間止まってしまう。
# Google が返す「◯秒後にどうぞ」を読み、短ければ待ってもう一度、長ければその時間だけ休ませる。

MAX_INLINE_WAIT = 20.0      # これ以下なら、その場で待ってもう一度聞く（秒）


def _seconds_until_daily_reset() -> float:
    """Gemini の「1日の回数」は、アメリカ太平洋時間の0時（日本時間の16時か17時）に戻る。"""
    try:
        from datetime import datetime, timedelta
        from zoneinfo import ZoneInfo
        now = datetime.now(ZoneInfo("America/Los_Angeles"))
        reset = (now + timedelta(days=1)).replace(hour=0, minute=5, second=0, microsecond=0)
        return max(60.0, (reset - now).total_seconds())
    except Exception:
        return 3600.0


def _limit_info(e: urllib.error.HTTPError) -> tuple[float | None, bool]:
    """上限の中身を読む。（何秒後に空くか, 1日の上限か）
    Gemini は1日の上限を使い切っても「34秒後にどうぞ」と返すので、1日の上限かどうかを本文で見分ける。"""
    body = getattr(e, "_kendo_body", None)
    if body is None:
        try:
            body = e.read().decode("utf-8", "replace")
        except Exception:
            body = ""
        e._kendo_body = body
    if "PerDay" in body:
        return _seconds_until_daily_reset(), True
    try:
        v = e.headers.get("Retry-After") if e.headers else None
        if v:
            return float(v), False
    except Exception:
        pass
    m = re.search(r'"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"', body)
    return (float(m.group(1)) if m else None), False


def _retry_delay(e: urllib.error.HTTPError) -> float | None:
    return _limit_info(e)[0]


def _ask(provider: str, prompt: str, note: dict) -> str:
    """1つのAIに聞く。1分の上限で「すぐ空く」と言われたら、待ってもう一度だけ聞く。"""
    try:
        return call_provider(provider, prompt)
    except urllib.error.HTTPError as e:
        if e.code != 429:
            raise
        delay, per_day = _limit_info(e)
        if per_day or delay is None or delay > MAX_INLINE_WAIT:
            e.kendo_delay = delay           # 呼び出し側で、この時間だけ休ませる
            e.kendo_per_day = per_day
            raise
        note["待った秒"] = round(delay + 1, 1)
        time.sleep(delay + 1)
        return call_provider(provider, prompt)   # 2回目も 429 なら、呼び出し側で休ませる


def _on_http_error(provider: str, e: urllib.error.HTTPError, note: dict) -> None:
    note["error"] = f"HTTP {e.code}"
    if e.code == 429 or e.code >= 500:
        delay = getattr(e, "kendo_delay", None)
        per_day = getattr(e, "kendo_per_day", False)
        if delay is None:
            delay, per_day = _limit_info(e)
        if delay is None:
            delay = 60.0 if e.code == 429 else 120.0
        # 1日の上限なら、戻る時刻まで休ませる（それまで何度聞いても断られるだけなので）
        delay = max(10.0, min(delay, 86400.0 if per_day else 3600.0))
        _rest(provider, delay)
        note["休ませた秒"] = round(delay)
        if per_day:
            note["1日の上限"] = True


def generate(facts: dict) -> dict:
    """
    事実からコメントを作る。
    設定した順にAIへ聞き、うまくいかなければ次のAIに回す:
      ・上限（HTTP 429）やサーバー障害 → 言われた時間だけ休ませて、次へ（すぐ空くなら待って聞き直す）
      ・文章が1つも検査を通らなかった → 作り話をしたということなので、次のAIへ
    返すもの:
      {"ok": bool, "comments": {...}, "rejected": {...}, "provider": str, "model": str,
       "tried": [...], "seconds": float, "error": str|None}
    どんな場合も例外は投げない。呼び出し側は、使える項目だけ使い、
    残りはアプリの決まった文章を出せばよい。
    """
    t0 = time.monotonic()
    facts = strip_personal(facts) if isinstance(facts, dict) else facts
    result: dict = {"ok": False, "comments": {}, "rejected": {}, "provider": None,
                    "model": None, "tried": [], "seconds": 0.0, "error": None}
    order = usable_providers()
    if not order:
        result["error"] = ("AIコメントは設定されていません" if not available()
                           else "いま使えるAIがありません（上限のため少し時間をおいてください）")
        result["seconds"] = round(time.monotonic() - t0, 2)
        return result

    prompt = load_prompt().replace("{facts}", json.dumps(facts, ensure_ascii=False, indent=1))
    allowed = allowed_numbers(facts)
    bands = average_bands(facts)
    best: dict | None = None      # どのAIも完璧でなければ、いちばん多く通ったものを使う

    for provider in order:
        note = {"provider": provider, "model": model_for(provider) or None}
        try:
            raw = _ask(provider, prompt, note)
        except urllib.error.HTTPError as e:
            _on_http_error(provider, e, note)
            result["tried"].append(note)
            continue
        except Exception as e:
            note["error"] = type(e).__name__
            _rest(provider, 300)   # つながらない時は5分休ませる
            result["tried"].append(note)
            continue

        good, rejected = _check_all(_parse(raw), allowed, bands)
        note["採用"] = len(good)
        note["不採用"] = rejected or None
        result["tried"].append(note)

        if len(good) == len(SECTIONS):
            result.update(ok=True, comments=good, rejected=rejected,
                          provider=provider, model=model_for(provider) or None)
            result["seconds"] = round(time.monotonic() - t0, 2)
            return result
        if good and (best is None or len(good) > len(best["comments"])):
            best = {"comments": good, "rejected": rejected, "provider": provider}
        # 1つも通らなかった＝事実に無いことを書いた。次のAIに聞き直す

    if best:
        result.update(ok=True, comments=best["comments"], rejected=best["rejected"],
                      provider=best["provider"], model=model_for(best["provider"]) or None)
    else:
        result["error"] = "AIコメントを作れませんでした"
    result["seconds"] = round(time.monotonic() - t0, 2)
    return result


# ---- 分野ごとに1つ書く（n8n の各箱から呼ばれる） ---------------------------------
# n8n では「体 → 技 → 心 → 総合」を1つずつ書かせる。指示文は n8n の画面で直せるが、
# 決まり（事実だけを使う等）と検査・AIの切り替えはここで必ず通すので、指示文をどう直しても外れない。

SECTION_LABEL = {"fitness": "体（新体力テスト）", "technique": "技（動画の骨格分析）",
                 "mental": "心（心の自己チェック）", "overall": "総合（心技体をまとめて）"}
NO_INPUT_TEXT = "まだ入力がないので、入れるとここも見られるようになります。"
MAX_INSTRUCTION = 2000
_SECTION_PROMPT_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "prompts", "section_rules.txt")


def _is_no_input(v) -> bool:
    return v is None or (isinstance(v, str) and v.startswith("未入力"))


def generate_section(section: str, instruction: str, facts: dict) -> dict:
    """
    1つの分野のコメントを書く。返すもの:
      {"ok": bool, "section": str, "text": str|None, "by": "ai"|"fixed"|None,
       "provider": str|None, "rejected": str|None, "tried": [...], "seconds": float, "error": str|None}
    ・その分野が未入力なら、AIを呼ばずに決まった1文を返す（回数を使わない）
    ・検査に通らなければ、理由を伝えて同じAIに1回だけ書き直させる。それでもだめなら次のAIへ
    ・全部だめなら ok=False（アプリ側の決まった文章が出る）
    """
    t0 = time.monotonic()
    out: dict = {"ok": False, "section": section, "text": None, "by": None, "provider": None,
                 "rejected": None, "tried": [], "seconds": 0.0, "error": None}

    def done():
        out["seconds"] = round(time.monotonic() - t0, 2)
        return out

    if section not in SECTION_LABEL:
        out["error"] = f"分野の名前が違います（{section}）"
        return done()
    if not isinstance(facts, dict) or not facts:
        out["error"] = "事実がありません"
        return done()
    facts = strip_personal(facts)

    own = {"fitness": "体", "technique": "技", "mental": "心"}.get(section)
    if own and _is_no_input(facts.get(own)):
        out.update(ok=True, text=f"{SECTION_LABEL[section].split('（')[0]}は、{NO_INPUT_TEXT}", by="fixed")
        return done()

    # 総合は、心・技・体のうち2つ以上そろったときだけAIに書かせる。
    # 1つだけで「総合」を書かせると、その分野のコメントのくり返しになり、
    # 「心・技・体を総合して」と事実と違う書き方になる（無料枠の回数もむだに使う）。
    if section == "overall":
        have = [k for k in ("心", "技", "体") if not _is_no_input(facts.get(k))]
        if len(have) < 2:
            out.update(ok=True, by="fixed",
                       text="総合は、心・技・体のうち2つ以上の結果がそろうと出ます。"
                            "ほかの分野も入れると、全体を見たアドバイスができます。")
            return done()

    order = usable_providers()
    if not order:
        out["error"] = ("AIコメントは設定されていません" if not available()
                        else "いま使えるAIがありません（上限のため少し時間をおいてください）")
        return done()

    instruction = (instruction or "").strip()[:MAX_INSTRUCTION]
    with open(_SECTION_PROMPT_PATH, encoding="utf-8") as f:
        rules = f.read()
    # 技は、骨格の点・八段のお手本との比較・古文書・試合分析をまとめて書くので少し長くてよい
    length = "200〜320字" if section == "technique" else "120〜200字"
    prompt = (rules.replace("{section}", SECTION_LABEL[section])
                   .replace("{length}", length)
                   .replace("{instruction}", instruction or "（特になし）")
                   .replace("{facts}", json.dumps(facts, ensure_ascii=False, indent=1)))
    allowed = allowed_numbers(facts)
    bands = average_bands(facts)

    for provider in order:
        ask = prompt
        for attempt in (1, 2):
            note = {"provider": provider, "model": model_for(provider) or None, "回": attempt}
            try:
                raw = _ask(provider, ask, note)
            except urllib.error.HTTPError as e:
                _on_http_error(provider, e, note)
                out["tried"].append(note)
                break
            except Exception as e:
                note["error"] = type(e).__name__
                _rest(provider, 300)
                out["tried"].append(note)
                break

            parsed = _parse(raw)
            text = (parsed.get("text") or parsed.get(section) or "").strip() if isinstance(parsed, dict) else ""
            ok, bad = check_text(text, allowed, bands)
            note["採用"] = ok
            if not ok:
                note["不採用"] = bad[0] if bad else "使えない文章"
                out["rejected"] = note["不採用"]
            out["tried"].append(note)
            if ok:
                out.update(ok=True, text=text, by="ai", provider=provider, rejected=None)
                return done()
            # 検査に通らなかった。理由を伝えて、同じAIに1回だけ書き直させる
            ask = (prompt + "\n\n【書き直し】前に書いた文章は「" + note["不採用"] + "」のため使えませんでした。"
                   "この点を直し、上の決まりを守って書き直してください。")

    out["error"] = "AIコメントを作れませんでした"
    return done()
