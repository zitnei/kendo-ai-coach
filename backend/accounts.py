"""ログインとデータの保存（Base44 の代わりに VPS で持つ）。

立場（role）は4つ。見える範囲:
    admin  … すべて。管理者ページ（利用者・家族・スタッフの担当）を使える
    staff  … 管理者が割り当てた「担当の選手」と、その選手の分析だけ
    parent … 自分の家族（家族コードでつながった親・子ども）の選手と分析だけ
    child  … 同じく自分の家族の分だけ（他の家族は一切見えない）

家族: 親か子どもが登録すると、家族コード（例 K7Q3-XP9M）が付く。もう一方が登録のときに
そのコードを入れると、同じ家族になる。管理者・スタッフは家族に入らない。

保存先: SQLite（KENDO_DATA_DIR/app.db、既定 /root/kendo-data）。選手・分析などの中身は
画面がもともと Base44 に保存していた形（JSON）のまま data 列に入れ、見える範囲を決める列
（family_id・player_id・created_by）だけを別に持つ。画面の作りをほとんど変えずに移せる。

ログインの印: ランダムな長い文字列（トークン）。画面は Authorization: Bearer <トークン> で送る。
サーバーにはトークンそのものではなく SHA-256 だけを保存する（DB が漏れても使えない）。
パスワードは PBKDF2-SHA256（20万回）で保存する。

環境変数（/etc/kendo-backend.env）:
    KENDO_DATA_DIR       データの置き場所
    KENDO_ADMIN_EMAILS   最初から管理者にするメール（カンマ区切り）
    GOOGLE_CLIENT_ID     Google ログインを使うときの クライアントID（無ければ Google ログインは出さない）
    SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASSWORD / MAIL_FROM
                         パスワード再設定のメールを送るとき（無ければ再設定メールは送らない）
    APP_URL              メールに載せる画面のアドレス（既定 https://ai-coach.saishikan.com）
"""
import hashlib
import hmac
import json
import os
import re
import secrets
import smtplib
import sqlite3
import threading
import time
import unicodedata
import urllib.parse
import urllib.request
import uuid
from contextlib import contextmanager
from email.mime.text import MIMEText
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse

DATA_DIR = os.environ.get("KENDO_DATA_DIR", "/root/kendo-data")
DB_PATH = os.path.join(DATA_DIR, "app.db")
UPLOAD_DIR = os.path.join(DATA_DIR, "uploads")
ADMIN_EMAILS = {e.strip().lower() for e in os.environ.get("KENDO_ADMIN_EMAILS", "").split(",") if e.strip()}
GOOGLE_CLIENT_ID = os.environ.get("GOOGLE_CLIENT_ID", "").strip()
APP_URL = os.environ.get("APP_URL", "https://ai-coach.saishikan.com").rstrip("/")

SESSION_DAYS = 60
RESET_MINUTES = 60
PBKDF2_ROUNDS = 200_000
MAX_UPLOAD = 300 * 1024 * 1024
ROLES = ("admin", "staff", "parent", "child")

router = APIRouter(prefix="/api")
_lock = threading.Lock()

SCHEMA = """
CREATE TABLE IF NOT EXISTS families (
  id TEXT PRIMARY KEY, code TEXT UNIQUE NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL, password_hash TEXT, google_sub TEXT UNIQUE,
  family_id TEXT REFERENCES families(id), created_at TEXT NOT NULL, last_login TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at REAL NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS players (
  id TEXT PRIMARY KEY, family_id TEXT, user_id TEXT, created_by TEXT,
  data TEXT NOT NULL, created_date TEXT NOT NULL, updated_date TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS analyses (
  id TEXT PRIMARY KEY, family_id TEXT, player_id TEXT, created_by TEXT,
  data TEXT NOT NULL, created_date TEXT NOT NULL, updated_date TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS reference_videos (
  id TEXT PRIMARY KEY, created_by TEXT, data TEXT NOT NULL, created_date TEXT NOT NULL, updated_date TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS proposals (
  id TEXT PRIMARY KEY, created_by TEXT, data TEXT NOT NULL, created_date TEXT NOT NULL, updated_date TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS staff_players (
  staff_id TEXT NOT NULL, player_id TEXT NOT NULL, PRIMARY KEY (staff_id, player_id)
);
CREATE INDEX IF NOT EXISTS players_family ON players(family_id);
CREATE INDEX IF NOT EXISTS analyses_family ON analyses(family_id);
CREATE INDEX IF NOT EXISTS analyses_player ON analyses(player_id);
"""


def now_iso() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime()) + ".000Z"


@contextmanager
def db():
    """使うたびに開いて、終わったら確定して閉じる（途中で失敗したら取り消す）。"""
    os.makedirs(DATA_DIR, exist_ok=True)
    c = sqlite3.connect(DB_PATH, timeout=30)
    c.row_factory = sqlite3.Row
    c.execute("PRAGMA foreign_keys = ON")
    c.execute("PRAGMA journal_mode = WAL")
    try:
        yield c
        c.commit()
    except Exception:
        c.rollback()
        raise
    finally:
        c.close()


def init_db() -> None:
    os.makedirs(UPLOAD_DIR, exist_ok=True)
    with db() as c:
        c.executescript(SCHEMA)
        # ID（ログイン用の名前）。あとから足した列なので、古い DB には足してから索引を作る
        cols = {r["name"] for r in c.execute("PRAGMA table_info(users)")}
        if "login_id" not in cols:
            c.execute("ALTER TABLE users ADD COLUMN login_id TEXT")
        c.execute("CREATE UNIQUE INDEX IF NOT EXISTS users_login_id ON users(login_id COLLATE NOCASE)")
        # 停止（管理者がアカウントを止める。消さずにログインできなくする）
        if "disabled" not in cols:
            c.execute("ALTER TABLE users ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0")
        # 指導者（管理者・スタッフ）の補足コメント。分析ごと・場所ごと（AIコメント／練習メニュー）
        c.execute("""CREATE TABLE IF NOT EXISTS analysis_notes (
            id TEXT PRIMARY KEY, analysis_id TEXT NOT NULL, section TEXT NOT NULL,
            author_id TEXT, author_name TEXT, author_role TEXT, body TEXT NOT NULL,
            created_at TEXT NOT NULL, updated_at TEXT NOT NULL)""")
        c.execute("CREATE INDEX IF NOT EXISTS analysis_notes_a ON analysis_notes(analysis_id)")
        # 人が押して決めた打突の部位（正解データ）。分析ごとに1行（打突の一覧と、前後の骨格の数字。動画は持たない）
        c.execute("""CREATE TABLE IF NOT EXISTS strike_labels (
            analysis_id TEXT PRIMARY KEY, player_id TEXT, updated_by TEXT, updated_date TEXT NOT NULL,
            data TEXT NOT NULL)""")
        # Colab の鍵（Colab が学習の答えをこのサーバーへ送るためだけの鍵。ログインには使えない。1人1つ）
        c.execute("""CREATE TABLE IF NOT EXISTS colab_keys (
            key_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL, last_used TEXT)""")
        # わたしの師匠動画（親・子どもが自分の家族だけのために登録する動画。ほかの家族には見えない）
        c.execute("""CREATE TABLE IF NOT EXISTS my_refs (
            id TEXT PRIMARY KEY, family_id TEXT, created_by TEXT, data TEXT NOT NULL,
            created_date TEXT NOT NULL, updated_date TEXT NOT NULL)""")
        c.execute("CREATE INDEX IF NOT EXISTS my_refs_family ON my_refs(family_id)")
        # AIチャットの記録（本人だけ。人格ごとに1つ）
        c.execute("""CREATE TABLE IF NOT EXISTS chat_history (
            user_id TEXT NOT NULL, persona TEXT NOT NULL, messages TEXT NOT NULL DEFAULT '[]',
            memo TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL, PRIMARY KEY (user_id, persona))""")


# ---- パスワード・トークン ----


ID_RULE = "IDは3〜20文字で、ひらがな・カタカナ・漢字・英字・数字と「_ - .」が使えます"


def norm_login_id(v) -> str:
    """ID の形をそろえて確かめる。全角英数は半角に（NFKC）。日本語の文字も使える。"""
    s = unicodedata.normalize("NFKC", str(v or "")).strip()
    if not (3 <= len(s) <= 20) or not re.fullmatch(r"[\w.\-]+", s):
        raise HTTPException(400, ID_RULE)
    return s


def norm_name(v) -> str:
    s = unicodedata.normalize("NFKC", str(v or "")).strip()
    if not s:
        raise HTTPException(400, "名前を入れてください")
    if len(s) > 30:
        raise HTTPException(400, "名前は30文字までにしてください")
    return s


def kana_swap(s: str) -> str:
    """ひらがな⇔カタカナを入れかえる（ID を「からふる」と入れても「カラフル」で見つかるように）。"""
    out = []
    for ch in s:
        o = ord(ch)
        if 0x3041 <= o <= 0x3096:
            out.append(chr(o + 0x60))
        elif 0x30A1 <= o <= 0x30F6:
            out.append(chr(o - 0x60))
        else:
            out.append(ch)
    return "".join(out)


def _id_taken(c, login_id: str, except_uid: str = "") -> bool:
    return bool(c.execute("SELECT 1 FROM users WHERE login_id=? COLLATE NOCASE AND id<>?", (login_id, except_uid)).fetchone())


PW_RULE = "パスワードは8文字以上で、英字と数字を両方、大文字を1つ以上入れてください"


def check_pw_rule(pw: str) -> None:
    """新しく決めるパスワードの決まり: 8文字以上・英字と数字・大文字1つ以上。"""
    if len(pw) < 8 or not re.search(r"[A-Za-z]", pw) or not re.search(r"[0-9]", pw) or not re.search(r"[A-Z]", pw):
        raise HTTPException(400, PW_RULE)

def hash_password(pw: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", pw.encode(), salt, PBKDF2_ROUNDS)
    return f"pbkdf2${PBKDF2_ROUNDS}${salt.hex()}${dk.hex()}"


def check_password(pw: str, stored: Optional[str]) -> bool:
    try:
        _, rounds, salt, dk = (stored or "").split("$")
        got = hashlib.pbkdf2_hmac("sha256", pw.encode(), bytes.fromhex(salt), int(rounds))
        return hmac.compare_digest(got.hex(), dk)
    except Exception:
        return False


def sha(s: str) -> str:
    return hashlib.sha256(s.encode()).hexdigest()


def new_family_code() -> str:
    # 読み間違えやすい文字（0/O・1/I/L）は使わない
    alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
    raw = "".join(secrets.choice(alphabet) for _ in range(8))
    return raw[:4] + "-" + raw[4:]


def norm_code(code: str) -> str:
    c = re.sub(r"[^A-Za-z0-9]", "", code or "").upper()
    return c[:4] + "-" + c[4:] if len(c) == 8 else ""


EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

# 同じメールへのログイン失敗が続いたら、しばらく受け付けない（総当たり対策）
_fail: dict = {}


def _too_many(email: str) -> bool:
    n, until = _fail.get(email, (0, 0))
    return until > time.time()


def _note_fail(email: str) -> None:
    n, _ = _fail.get(email, (0, 0))
    n += 1
    _fail[email] = (n, time.time() + 60 * min(30, 2 ** max(0, n - 5)) if n >= 5 else 0)


# ---- 利用者の形 ----

def public_user(u: sqlite3.Row, c: sqlite3.Connection) -> dict:
    fam = None
    if u["family_id"]:
        f = c.execute("SELECT code FROM families WHERE id=?", (u["family_id"],)).fetchone()
        fam = f["code"] if f else None
    return {
        "id": u["id"], "email": u["email"], "login_id": u["login_id"], "full_name": u["name"], "name": u["name"],
        "role": u["role"], "family_id": u["family_id"], "family_code": fam,
        "has_password": bool(u["password_hash"]), "has_google": bool(u["google_sub"]),
        "created_date": u["created_at"], "disabled": bool(u["disabled"]) if "disabled" in u.keys() else False,
    }


def issue_session(c: sqlite3.Connection, user_id: str) -> str:
    token = secrets.token_urlsafe(32)
    c.execute("INSERT INTO sessions(token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?)",
              (sha(token), user_id, time.time() + SESSION_DAYS * 86400, now_iso()))
    c.execute("UPDATE users SET last_login=? WHERE id=?", (now_iso(), user_id))
    c.execute("DELETE FROM sessions WHERE expires_at < ?", (time.time(),))
    return token


def current_user(request: Request) -> dict:
    auth = request.headers.get("authorization", "")
    token = auth[7:].strip() if auth.lower().startswith("bearer ") else ""
    if not token:
        raise HTTPException(401, "ログインしてください")
    with db() as c:
        s = c.execute("SELECT user_id, expires_at FROM sessions WHERE token_hash=?", (sha(token),)).fetchone()
        if not s or s["expires_at"] < time.time():
            raise HTTPException(401, "ログインの期限が切れました。もう一度ログインしてください")
        u = c.execute("SELECT * FROM users WHERE id=?", (s["user_id"],)).fetchone()
        if not u:
            raise HTTPException(401, "利用者が見つかりません")
        if u["disabled"]:
            raise HTTPException(401, "このアカウントは止められています。管理者に聞いてください")
        out = public_user(u, c)
        out["_token_hash"] = sha(token)
        return out


def require_admin(user: dict = Depends(current_user)) -> dict:
    if user["role"] != "admin":
        raise HTTPException(403, "管理者だけが使えます")
    return user


def require_admin_or_staff(user: dict = Depends(current_user)) -> dict:
    if user["role"] not in ("admin", "staff"):
        raise HTTPException(403, "管理者またはスタッフだけが使えます")
    return user


def _create_user(c, email, name, role, password=None, google_sub=None, family_code=None, login_id=None,
                 any_role: bool = False) -> sqlite3.Row:
    """any_role=True は管理者が作るとき（スタッフ・管理者も選べる）。"""
    email = (email or "").strip().lower()
    if not EMAIL_RE.match(email):
        raise HTTPException(400, "メールアドレスの形が正しくありません")
    if c.execute("SELECT 1 FROM users WHERE email=?", (email,)).fetchone():
        raise HTTPException(409, "このメールアドレスはもう登録されています。ログインしてください")
    name = norm_name(name)
    if login_id is not None:
        login_id = norm_login_id(login_id)
        if _id_taken(c, login_id):
            raise HTTPException(409, "このIDはもう使われています。ほかのIDにしてください")
    if email in ADMIN_EMAILS:
        role = "admin"
    elif any_role:
        if role not in ROLES:
            raise HTTPException(400, "立場が正しくありません")
    elif role not in ("parent", "child"):
        raise HTTPException(400, "登録できるのは「親」か「子ども（選手）」です")
    fam_id = None
    if role in ("parent", "child"):
        code = norm_code(family_code or "")
        if family_code and not code:
            raise HTTPException(400, "家族コードは「ABCD-EFGH」のような8文字です")
        if code:
            f = c.execute("SELECT id FROM families WHERE code=?", (code,)).fetchone()
            if not f:
                raise HTTPException(404, "その家族コードは見つかりません。親（または子ども）の画面に出ているコードを確かめてください")
            fam_id = f["id"]
        else:
            fam_id = uuid.uuid4().hex
            c.execute("INSERT INTO families(id,code,created_at) VALUES(?,?,?)", (fam_id, new_family_code(), now_iso()))
    uid = uuid.uuid4().hex
    c.execute("INSERT INTO users(id,email,login_id,name,role,password_hash,google_sub,family_id,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
              (uid, email, login_id, name, role, hash_password(password) if password else None,
               google_sub, fam_id, now_iso()))
    # 子ども（選手）は、登録した時点で自分の選手カードを1枚持つ
    if role == "child":
        pid = uuid.uuid4().hex
        c.execute("INSERT INTO players(id,family_id,user_id,created_by,data,created_date,updated_date) VALUES(?,?,?,?,?,?,?)",
                  (pid, fam_id, uid, uid, json.dumps({"name": name}, ensure_ascii=False), now_iso(), now_iso()))
    return c.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()


# ---- ログイン ----

@router.get("/auth/config")
def auth_config():
    return {"google_client_id": GOOGLE_CLIENT_ID or None, "mail_enabled": bool(os.environ.get("SMTP_HOST"))}


@router.post("/auth/register")
async def register(request: Request):
    b = await request.json()
    pw = str(b.get("password") or "")
    check_pw_rule(pw)
    with _lock, db() as c:
        u = _create_user(c, b.get("email"), b.get("name") or "", b.get("role") or "", password=pw,
                         family_code=b.get("family_code"), login_id=b.get("login_id") or "")
        token = issue_session(c, u["id"])
        return {"token": token, "user": public_user(u, c)}


@router.post("/auth/login")
async def login(request: Request):
    b = await request.json()
    # メールアドレスか ID のどちらでもログインできる（@ があればメールアドレス）
    ident = unicodedata.normalize("NFKC", str(b.get("login") or b.get("email") or "")).strip()
    key = ident.lower()
    if _too_many(key):
        raise HTTPException(429, "失敗が続いたため、しばらく待ってからお試しください")
    with db() as c:
        if "@" in ident:
            u = c.execute("SELECT * FROM users WHERE email=?", (key,)).fetchone()
        else:
            u = c.execute("SELECT * FROM users WHERE login_id=? COLLATE NOCASE", (ident,)).fetchone()
            if not u:   # ひらがなとカタカナのちがいは同じ ID とみなす
                u = c.execute("SELECT * FROM users WHERE login_id=? COLLATE NOCASE", (kana_swap(ident),)).fetchone()
        # 日本語入力のまま打って全角（＃１２など）になったパスワードも、半角に直して確かめる
        pw = str(b.get("password") or "")
        pw_half = unicodedata.normalize("NFKC", pw)
        if not u or not (check_password(pw, u["password_hash"]) or (pw_half != pw and check_password(pw_half, u["password_hash"]))):
            _note_fail(key)
            raise HTTPException(401, "メールアドレス（またはID）かパスワードが違います")
        _fail.pop(key, None)
        if u["disabled"]:
            raise HTTPException(403, "このアカウントは止められています。管理者に聞いてください")
        if u["email"] in ADMIN_EMAILS and u["role"] != "admin":
            c.execute("UPDATE users SET role='admin' WHERE id=?", (u["id"],))
            u = c.execute("SELECT * FROM users WHERE id=?", (u["id"],)).fetchone()
        return {"token": issue_session(c, u["id"]), "user": public_user(u, c)}


def _verify_google(id_token: str) -> dict:
    if not GOOGLE_CLIENT_ID:
        raise HTTPException(400, "Google ログインはまだ使えません")
    url = "https://oauth2.googleapis.com/tokeninfo?" + urllib.parse.urlencode({"id_token": id_token})
    try:
        with urllib.request.urlopen(url, timeout=10) as r:
            info = json.loads(r.read().decode())
    except Exception:
        raise HTTPException(401, "Google の確認に失敗しました")
    if info.get("aud") != GOOGLE_CLIENT_ID or info.get("email_verified") not in ("true", True):
        raise HTTPException(401, "Google の確認に失敗しました")
    return info


@router.post("/auth/google")
async def google_login(request: Request):
    b = await request.json()
    info = _verify_google(str(b.get("id_token") or ""))
    email = str(info.get("email") or "").lower()
    with _lock, db() as c:
        u = c.execute("SELECT * FROM users WHERE google_sub=? OR email=?", (info["sub"], email)).fetchone()
        if u:
            if not u["google_sub"]:
                c.execute("UPDATE users SET google_sub=? WHERE id=?", (info["sub"], u["id"]))
        else:
            if not b.get("role") and email not in ADMIN_EMAILS:
                # 初めての人は、親か子どもかを選んでもらってから登録する
                return {"need_register": True, "email": email, "name": info.get("name") or ""}
            u = _create_user(c, email, b.get("name") or info.get("name") or "", b.get("role") or "",
                             google_sub=info["sub"], family_code=b.get("family_code"),
                             login_id=b.get("login_id") if b.get("role") else None)
        u = c.execute("SELECT * FROM users WHERE id=?", (u["id"],)).fetchone()
        if u["disabled"]:
            raise HTTPException(403, "このアカウントは止められています。管理者に聞いてください")
        return {"token": issue_session(c, u["id"]), "user": public_user(u, c)}


@router.get("/auth/me")
def me(user: dict = Depends(current_user)):
    return {k: v for k, v in user.items() if not k.startswith("_")}


@router.post("/auth/logout")
def logout(user: dict = Depends(current_user)):
    with db() as c:
        c.execute("DELETE FROM sessions WHERE token_hash=?", (user["_token_hash"],))
    return {"ok": True}


@router.post("/auth/profile")
async def update_profile(request: Request, user: dict = Depends(current_user)):
    b = await request.json()
    with db() as c:
        if "name" in b:
            c.execute("UPDATE users SET name=? WHERE id=?", (norm_name(b["name"]), user["id"]))
        if "login_id" in b:
            lid = norm_login_id(b["login_id"])
            if _id_taken(c, lid, user["id"]):
                raise HTTPException(409, "このIDはもう使われています。ほかのIDにしてください")
            c.execute("UPDATE users SET login_id=? WHERE id=?", (lid, user["id"]))
        if b.get("new_password"):
            u = c.execute("SELECT password_hash FROM users WHERE id=?", (user["id"],)).fetchone()
            if u["password_hash"] and not check_password(str(b.get("password") or ""), u["password_hash"]):
                raise HTTPException(401, "いまのパスワードが違います")
            check_pw_rule(str(b["new_password"]))
            c.execute("UPDATE users SET password_hash=? WHERE id=?", (hash_password(str(b["new_password"])), user["id"]))
        u = c.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
        return public_user(u, c)


def _send_mail(to: str, subject: str, body: str) -> bool:
    host = os.environ.get("SMTP_HOST")
    if not host:
        return False
    msg = MIMEText(body, "plain", "utf-8")
    msg["Subject"] = subject
    msg["From"] = os.environ.get("MAIL_FROM") or os.environ.get("SMTP_USER", "")
    msg["To"] = to
    port = int(os.environ.get("SMTP_PORT", "465"))
    try:
        if port == 465:
            s = smtplib.SMTP_SSL(host, port, timeout=20)
        else:
            s = smtplib.SMTP(host, port, timeout=20)
            s.starttls()
        s.login(os.environ.get("SMTP_USER", ""), os.environ.get("SMTP_PASSWORD", ""))
        s.send_message(msg)
        s.quit()
        return True
    except Exception as e:
        print("メールを送れませんでした:", type(e).__name__)
        return False


@router.post("/auth/forgot")
async def forgot(request: Request):
    b = await request.json()
    email = str(b.get("email") or "").strip().lower()
    with db() as c:
        u = c.execute("SELECT id FROM users WHERE email=?", (email,)).fetchone()
        if u:
            token = secrets.token_urlsafe(32)
            c.execute("INSERT INTO password_resets(token_hash,user_id,expires_at) VALUES(?,?,?)",
                      (sha(token), u["id"], time.time() + RESET_MINUTES * 60))
            link = f"{APP_URL}/reset-password?token={token}"
            _send_mail(email, "【剣道AIコーチ】パスワードの再設定",
                       f"次のリンクを開いて、新しいパスワードを決めてください（{RESET_MINUTES}分間有効）。\n\n{link}\n\n"
                       "心当たりがない場合は、このメールは無視してください。")
    # 登録の有無を外から分からないよう、いつも同じ返事にする
    return {"ok": True}


@router.post("/auth/reset")
async def reset(request: Request):
    b = await request.json()
    pw = str(b.get("password") or "")
    check_pw_rule(pw)
    with db() as c:
        r = c.execute("SELECT user_id, expires_at FROM password_resets WHERE token_hash=?", (sha(str(b.get("token") or "")),)).fetchone()
        if not r or r["expires_at"] < time.time():
            raise HTTPException(400, "このリンクは使えません。もう一度「パスワードを忘れた」からやり直してください")
        c.execute("UPDATE users SET password_hash=? WHERE id=?", (hash_password(pw), r["user_id"]))
        c.execute("DELETE FROM password_resets WHERE user_id=?", (r["user_id"],))
        c.execute("DELETE FROM sessions WHERE user_id=?", (r["user_id"],))
    return {"ok": True}


# ---- 家族 ----

@router.get("/family")
def family(user: dict = Depends(current_user)):
    if not user["family_id"]:
        return {"code": None, "members": []}
    with db() as c:
        rows = c.execute("SELECT id,name,login_id,role,email FROM users WHERE family_id=? ORDER BY role, created_at", (user["family_id"],)).fetchall()
        return {"code": user["family_code"], "members": [dict(r) for r in rows]}


@router.post("/family/join")
async def family_join(request: Request, user: dict = Depends(current_user)):
    if user["role"] not in ("parent", "child"):
        raise HTTPException(400, "家族に入れるのは親と子どもだけです")
    code = norm_code(str((await request.json()).get("code") or ""))
    with _lock, db() as c:
        f = c.execute("SELECT id FROM families WHERE code=?", (code,)).fetchone()
        if not f:
            raise HTTPException(404, "その家族コードは見つかりません")
        old = user["family_id"]
        c.execute("UPDATE users SET family_id=? WHERE id=?", (f["id"], user["id"]))
        # 自分が作った選手・分析も一緒に移す（前の家族に自分しかいなかった場合だけ）
        if old and not c.execute("SELECT 1 FROM users WHERE family_id=? AND id<>?", (old, user["id"])).fetchone():
            c.execute("UPDATE players SET family_id=? WHERE family_id=?", (f["id"], old))
            c.execute("UPDATE analyses SET family_id=? WHERE family_id=?", (f["id"], old))
            c.execute("UPDATE my_refs SET family_id=? WHERE family_id=?", (f["id"], old))
            c.execute("DELETE FROM families WHERE id=?", (old,))
    return {"ok": True}


# ---- 見える範囲 ----

def _staff_player_ids(c, staff_id) -> list:
    return [r["player_id"] for r in c.execute("SELECT player_id FROM staff_players WHERE staff_id=?", (staff_id,))]


def _player_where(c, user) -> tuple:
    """その人に見える選手の条件（SQL と値）"""
    r = user["role"]
    if r == "admin":
        return "1=1", []
    if r == "staff":
        ids = _staff_player_ids(c, user["id"])
        return ("id IN (%s)" % ",".join("?" * len(ids)) if ids else "0=1"), ids
    if not user["family_id"]:
        return "0=1", []
    return "family_id=?", [user["family_id"]]


def _analysis_where(c, user) -> tuple:
    r = user["role"]
    if r == "admin":
        return "1=1", []
    if r == "staff":
        ids = _staff_player_ids(c, user["id"])
        q = "created_by=?"
        if ids:
            q += " OR player_id IN (%s)" % ",".join("?" * len(ids))
        return q, [user["id"]] + ids
    if not user["family_id"]:
        return "created_by=?", [user["id"]]
    return "family_id=?", [user["family_id"]]


def _row_out(r: sqlite3.Row) -> dict:
    d = json.loads(r["data"])
    d.update(id=r["id"], created_date=r["created_date"], updated_date=r["updated_date"], created_by=r["created_by"])
    for k in ("family_id", "player_id", "user_id"):
        if k in r.keys():
            d[k] = r[k]
    return d


_RESERVED = {"id", "created_date", "updated_date", "created_by", "family_id", "user_id"}


def _clean(b: dict) -> dict:
    return {k: v for k, v in (b or {}).items() if k not in _RESERVED}


# ---- 選手 ----

@router.get("/players")
def list_players(user: dict = Depends(current_user)):
    with db() as c:
        w, a = _player_where(c, user)
        return [_row_out(r) for r in c.execute(f"SELECT * FROM players WHERE {w} ORDER BY created_date DESC", a)]


def _get_player(c, user, pid):
    w, a = _player_where(c, user)
    r = c.execute(f"SELECT * FROM players WHERE id=? AND ({w})", [pid] + a).fetchone()
    if not r:
        raise HTTPException(404, "選手が見つかりません")
    return r


@router.post("/players")
async def create_player(request: Request, user: dict = Depends(current_user)):
    b = _clean(await request.json())
    pid, now = uuid.uuid4().hex, now_iso()
    fam = user["family_id"] if user["role"] in ("parent", "child") else None
    with db() as c:
        c.execute("INSERT INTO players(id,family_id,user_id,created_by,data,created_date,updated_date) VALUES(?,?,?,?,?,?,?)",
                  (pid, fam, None, user["id"], json.dumps(b, ensure_ascii=False), now, now))
        if user["role"] == "staff":   # スタッフが作った選手は、そのスタッフの担当にする
            c.execute("INSERT OR IGNORE INTO staff_players(staff_id,player_id) VALUES(?,?)", (user["id"], pid))
        return _row_out(c.execute("SELECT * FROM players WHERE id=?", (pid,)).fetchone())


@router.put("/players/{pid}")
async def update_player(pid: str, request: Request, user: dict = Depends(current_user)):
    b = _clean(await request.json())
    with db() as c:
        r = _get_player(c, user, pid)
        d = json.loads(r["data"]); d.update(b)
        c.execute("UPDATE players SET data=?, updated_date=? WHERE id=?", (json.dumps(d, ensure_ascii=False), now_iso(), pid))
        return _row_out(c.execute("SELECT * FROM players WHERE id=?", (pid,)).fetchone())


@router.delete("/players/{pid}")
def delete_player(pid: str, user: dict = Depends(current_user)):
    with db() as c:
        r = _get_player(c, user, pid)
        if r["user_id"] and user["role"] != "admin":
            raise HTTPException(400, "子どものアカウントの選手カードは消せません（管理者に頼んでください）")
        c.execute("DELETE FROM players WHERE id=?", (pid,))
        c.execute("DELETE FROM staff_players WHERE player_id=?", (pid,))
    return {"ok": True}


# ---- 分析 ----

@router.get("/analyses")
def list_analyses(player_id: Optional[str] = None, user: dict = Depends(current_user)):
    with db() as c:
        w, a = _analysis_where(c, user)
        q, args = f"SELECT * FROM analyses WHERE ({w})", list(a)
        if player_id:
            q += " AND player_id=?"; args.append(player_id)
        return [_row_out(r) for r in c.execute(q + " ORDER BY created_date DESC LIMIT 2000", args)]


def _get_analysis(c, user, aid):
    w, a = _analysis_where(c, user)
    r = c.execute(f"SELECT * FROM analyses WHERE id=? AND ({w})", [aid] + a).fetchone()
    if not r:
        raise HTTPException(404, "分析が見つかりません")
    return r


# ---- 指導者の補足コメント（AIコメント・練習メニューに付ける） ----
# 書けるのは管理者とスタッフ（スタッフは担当の選手の分析だけ）。親・子どもは読むだけ。
NOTE_SECTIONS = ("ai_comment", "practice_menu")


def _note_out(r) -> dict:
    return {"id": r["id"], "analysis_id": r["analysis_id"], "section": r["section"], "author_id": r["author_id"],
            "author_name": r["author_name"], "author_role": r["author_role"], "body": r["body"],
            "created_date": r["created_at"], "updated_date": r["updated_at"]}


@router.get("/analyses/{aid}/notes")
def list_notes(aid: str, user: dict = Depends(current_user)):
    with db() as c:
        _get_analysis(c, user, aid)   # 見てよい分析か
        return [_note_out(r) for r in c.execute(
            "SELECT * FROM analysis_notes WHERE analysis_id=? ORDER BY created_at", (aid,))]


@router.post("/analyses/{aid}/notes")
async def add_note(aid: str, request: Request, user: dict = Depends(current_user)):
    if user["role"] not in ("admin", "staff"):
        raise HTTPException(403, "コメントを書けるのは管理者とスタッフだけです")
    b = await request.json()
    section = str(b.get("section") or "")
    body = str(b.get("body") or "").strip()
    if section not in NOTE_SECTIONS:
        raise HTTPException(400, "コメントを付ける場所が正しくありません")
    if not body:
        raise HTTPException(400, "コメントを入れてください")
    if len(body) > 2000:
        raise HTTPException(400, "コメントは2000文字までにしてください")
    with db() as c:
        _get_analysis(c, user, aid)
        i, now = uuid.uuid4().hex, now_iso()
        c.execute("INSERT INTO analysis_notes(id,analysis_id,section,author_id,author_name,author_role,body,created_at,updated_at) "
                  "VALUES(?,?,?,?,?,?,?,?,?)", (i, aid, section, user["id"], user["name"], user["role"], body, now, now))
        return _note_out(c.execute("SELECT * FROM analysis_notes WHERE id=?", (i,)).fetchone())


def _own_note(c, user, aid, nid):
    if user["role"] not in ("admin", "staff"):
        raise HTTPException(403, "コメントを変えられるのは管理者とスタッフだけです")
    _get_analysis(c, user, aid)
    r = c.execute("SELECT * FROM analysis_notes WHERE id=? AND analysis_id=?", (nid, aid)).fetchone()
    if not r:
        raise HTTPException(404, "コメントが見つかりません")
    if user["role"] != "admin" and r["author_id"] != user["id"]:
        raise HTTPException(403, "直したり消したりできるのは、書いた本人と管理者だけです")
    return r


@router.put("/analyses/{aid}/notes/{nid}")
async def edit_note(aid: str, nid: str, request: Request, user: dict = Depends(current_user)):
    body = str((await request.json()).get("body") or "").strip()
    if not body:
        raise HTTPException(400, "コメントを入れてください")
    if len(body) > 2000:
        raise HTTPException(400, "コメントは2000文字までにしてください")
    with db() as c:
        _own_note(c, user, aid, nid)
        c.execute("UPDATE analysis_notes SET body=?, updated_at=? WHERE id=?", (body, now_iso(), nid))
        return _note_out(c.execute("SELECT * FROM analysis_notes WHERE id=?", (nid,)).fetchone())


@router.delete("/analyses/{aid}/notes/{nid}")
def delete_note(aid: str, nid: str, user: dict = Depends(current_user)):
    with db() as c:
        _own_note(c, user, aid, nid)
        c.execute("DELETE FROM analysis_notes WHERE id=?", (nid,))
    return {"ok": True}


@router.get("/analyses/{aid}")
def get_analysis(aid: str, user: dict = Depends(current_user)):
    with db() as c:
        return _row_out(_get_analysis(c, user, aid))


@router.post("/analyses")
async def create_analysis(request: Request, user: dict = Depends(current_user)):
    b = await request.json()
    player_id = b.get("player_id") or None
    b.pop("player_id", None)  # 専用列だけに持ち、JSON内と食い違わせない
    b = _clean(b)
    aid, now = uuid.uuid4().hex, now_iso()
    with db() as c:
        fam = user["family_id"] if user["role"] in ("parent", "child") else None
        if player_id:
            p = _get_player(c, user, player_id)   # 見えない選手には付けられない
            fam = p["family_id"]
        c.execute("INSERT INTO analyses(id,family_id,player_id,created_by,data,created_date,updated_date) VALUES(?,?,?,?,?,?,?)",
                  (aid, fam, player_id, user["id"], json.dumps(b, ensure_ascii=False), now, now))
        out = _row_out(c.execute("SELECT * FROM analyses WHERE id=?", (aid,)).fetchone())
    _analysis_changed(player_id)
    return out


# 分析が増えた・変わったときに呼ぶもの（drive_export が、選手の成長の記録を Google ドライブに自動で書き出す）
ON_ANALYSIS_CHANGED: list = []


def _analysis_changed(player_id) -> None:
    if not player_id:
        return
    for f in ON_ANALYSIS_CHANGED:
        try:
            f(player_id)
        except Exception:
            pass


@router.put("/analyses/{aid}")
async def update_analysis(aid: str, request: Request, user: dict = Depends(current_user)):
    b = _clean(await request.json())
    b.pop("player_id", None)  # 分析の選手は更新では変えない
    with db() as c:
        r = _get_analysis(c, user, aid)
        d = json.loads(r["data"]); d.update(b)
        c.execute("UPDATE analyses SET data=?, updated_date=? WHERE id=?", (json.dumps(d, ensure_ascii=False), now_iso(), aid))
        out = _row_out(c.execute("SELECT * FROM analyses WHERE id=?", (aid,)).fetchone())
        pid = r["player_id"]
    _analysis_changed(pid)
    return out


@router.delete("/analyses/{aid}")
def delete_analysis(aid: str, user: dict = Depends(current_user)):
    with db() as c:
        _get_analysis(c, user, aid)
        c.execute("DELETE FROM analyses WHERE id=?", (aid,))
        c.execute("DELETE FROM strike_labels WHERE analysis_id=?", (aid,))
    return {"ok": True}


# ---- Colab の答えを受け取る ----
# Colab（colab_train_part.ipynb / colab_train_waza.ipynb）が学習を終えたら、答えを分析に直接送ってくる。
# 送るのに使うのは「Colab の鍵」（管理者・スタッフがアプリで作る）。この鍵でできるのは答えを送ることだけで、
# ログインや分析を読むことはできない。送れるのは、鍵を作った人が見てよい分析だけ。
COLAB_KINDS = {"kendo-part-ai": "partModel", "kendo-waza-ai": "wazaModel"}
COLAB_MAX_PREDS = 3000
COLAB_MAX_BYTES = 2_000_000


@router.get("/colab-key")
def colab_key_status(user: dict = Depends(require_admin_or_staff)):
    with db() as c:
        r = c.execute("SELECT created_at, last_used FROM colab_keys WHERE user_id=?", (user["id"],)).fetchone()
    return {"has_key": bool(r), "created_at": r["created_at"] if r else None, "last_used": r["last_used"] if r else None}


@router.post("/colab-key")
def colab_key_create(user: dict = Depends(require_admin_or_staff)):
    """新しい鍵を作る（前の鍵は使えなくなる）。鍵はこのときだけ返す（サーバーには暗号にした形だけ残す）"""
    key = "kc_" + secrets.token_urlsafe(32)
    with db() as c:
        c.execute("DELETE FROM colab_keys WHERE user_id=?", (user["id"],))
        c.execute("INSERT INTO colab_keys(key_hash,user_id,created_at) VALUES(?,?,?)", (sha(key), user["id"], now_iso()))
    return {"key": key}


@router.delete("/colab-key")
def colab_key_delete(user: dict = Depends(require_admin_or_staff)):
    with db() as c:
        c.execute("DELETE FROM colab_keys WHERE user_id=?", (user["id"],))
    return {"ok": True}


def _colab_user(request: Request) -> dict:
    key = request.headers.get("x-kendo-colab-key", "").strip()
    if not key:
        raise HTTPException(401, "Colab の鍵がありません")
    with db() as c:
        k = c.execute("SELECT user_id FROM colab_keys WHERE key_hash=?", (sha(key),)).fetchone()
        if not k:
            raise HTTPException(401, "Colab の鍵がちがうか、作り直されています。アプリで鍵を作り直してください")
        u = c.execute("SELECT * FROM users WHERE id=?", (k["user_id"],)).fetchone()
        if not u or u["disabled"] or u["role"] not in ("admin", "staff"):
            raise HTTPException(403, "この鍵は使えません")
        c.execute("UPDATE colab_keys SET last_used=? WHERE key_hash=?", (now_iso(), sha(key)))
        return public_user(u, c)


@router.put("/colab/answers/{aid}")
async def colab_put_answers(aid: str, request: Request):
    raw = await request.body()
    if len(raw) > COLAB_MAX_BYTES:
        raise HTTPException(413, "答えが大きすぎます")
    user = _colab_user(request)
    try:
        b = json.loads(raw)
    except Exception:
        raise HTTPException(400, "答えの形がちがいます")
    field = COLAB_KINDS.get(b.get("kind")) if isinstance(b, dict) else None
    preds = b.get("preds") if field else None
    if not field or not isinstance(preds, list) or not preds or len(preds) > COLAB_MAX_PREDS:
        raise HTTPException(400, "Colab の答え（部位か技）ではありません")
    with db() as c:
        r = _get_analysis(c, user, aid)
        d = json.loads(r["data"])
        sd = d.get("score_details")
        try:
            sdo = json.loads(sd) if isinstance(sd, str) and sd else (sd if isinstance(sd, dict) else {})
        except Exception:
            sdo = {}
        sdo[field] = {"kind": b["kind"], "model": b.get("model") or {}, "video": str(b.get("video") or ""), "preds": preds,
                      "sentAt": now_iso()}
        d["score_details"] = json.dumps(sdo, ensure_ascii=False)
        c.execute("UPDATE analyses SET data=?, updated_date=? WHERE id=?", (json.dumps(d, ensure_ascii=False), now_iso(), aid))
    return {"ok": True, "field": field, "n": len(preds), "title": d.get("title") or ""}


# ---- 人が決めた打突の部位（正解データ）----
# 試合ビューアで部位・「打っていない」・打った選手・見逃した打突を押すと、その分析の印を丸ごと送ってくる。
# 竹刀と部位の見分け方を学び直すための材料。見てよい分析にだけ書ける。動画は受け取らない（骨格の数字だけ）。
LABEL_PARTS = ("men", "kote", "do", "tsuki", "none")
# 部位は決めずに技だけ決めた打突は part="unknown" で来る（部位の数には入れない）
LABEL_PARTS_IN = LABEL_PARTS + ("unknown",)
# 技（frontend/src/lib/wazaKinds.ts と同じ鍵）と、外れのとき何が起きたか
LABEL_WAZA = ("ippon", "nidan", "harai", "maki", "katsugi", "hiki", "katate",
              "kaeshi", "suriage", "uchiotoshi", "nuki", "debana", "tsuba")
LABEL_FAIL = ("blocked", "dodged", "shallow", "offTarget", "beaten", "broken", "other")
LABEL_MAX = 500
LABEL_MAX_BYTES = 4_000_000


@router.put("/analyses/{aid}/strike-labels")
async def put_strike_labels(aid: str, request: Request, user: dict = Depends(current_user)):
    raw = await request.body()
    if len(raw) > LABEL_MAX_BYTES:
        raise HTTPException(413, "印の量が多すぎます")
    b = json.loads(raw or b"{}")
    labels = b.get("labels") if isinstance(b, dict) else None
    if not isinstance(labels, list) or len(labels) > LABEL_MAX:
        raise HTTPException(400, "印の形が正しくありません")
    clean = []
    for x in labels:
        if not isinstance(x, dict) or x.get("part") not in LABEL_PARTS_IN:
            continue
        try:
            t = float(x["t"]); striker = int(x["striker"])
        except (KeyError, TypeError, ValueError):
            continue
        if striker not in (0, 1) or not (0 <= t < 36000):
            continue
        pose = x.get("pose") if isinstance(x.get("pose"), list) else None
        clean.append({"t": round(t, 2), "part": x["part"], "striker": striker, "added": bool(x.get("added")),
                      # hit = 人が見た当たり（True）／外れ（False）。決めていなければ入れない
                      **({"hit": x["hit"]} if isinstance(x.get("hit"), bool) else {}),
                      # waza = 人が確かめた技 / wazaAi = そのとき AI が出していた見立て / fail = 外れのとき何が起きたか
                      **({"waza": x["waza"]} if x.get("waza") in LABEL_WAZA else {}),
                      **({"wazaAi": x["wazaAi"]} if x.get("waza") in LABEL_WAZA and x.get("wazaAi") in LABEL_WAZA else {}),
                      **({"fail": x["fail"]} if x.get("hit") is False and x.get("fail") in LABEL_FAIL else {}),
                      "pose": pose[:40] if pose else None})
    fps = b.get("fps") if isinstance(b.get("fps"), (int, float)) else 10
    # 「近づいて重なった（つばぜり合い？）」を人が確かめた印。ok=False はつばぜり合いではなかった
    tsuba = []
    for x in (b.get("tsuba") if isinstance(b.get("tsuba"), list) else [])[:LABEL_MAX]:
        if isinstance(x, dict) and isinstance(x.get("ok"), bool) and isinstance(x.get("t"), (int, float)) and 0 <= x["t"] < 36000:
            tsuba.append({"t": round(float(x["t"]), 2), "ok": x["ok"]})
    with db() as c:
        r = _get_analysis(c, user, aid)    # 見てよい分析だけ
        if not clean and not tsuba:
            c.execute("DELETE FROM strike_labels WHERE analysis_id=?", (aid,))
        else:
            c.execute("INSERT INTO strike_labels(analysis_id,player_id,updated_by,updated_date,data) VALUES(?,?,?,?,?) "
                      "ON CONFLICT(analysis_id) DO UPDATE SET player_id=excluded.player_id, updated_by=excluded.updated_by, "
                      "updated_date=excluded.updated_date, data=excluded.data",
                      (aid, r["player_id"], user["id"], now_iso(), json.dumps({"fps": fps, "labels": clean, **({"tsuba": tsuba} if tsuba else {})}, ensure_ascii=False)))
    return {"ok": True, "saved": len(clean) + len(tsuba)}


@router.get("/strike-labels/summary")
def strike_labels_summary(user: dict = Depends(current_user)):
    """集まった正解の数（管理者・スタッフ）。学び直しに足りるかの目安も返す"""
    if user["role"] not in ("admin", "staff"):
        raise HTTPException(403, "管理者とスタッフだけが見られます")
    parts = {p: 0 for p in LABEL_PARTS}
    n_an = with_pose = added = waza_n = waza_ai_ok = 0
    waza = {}
    with db() as c:
        for (d,) in c.execute("SELECT data FROM strike_labels"):
            n_an += 1
            for x in json.loads(d).get("labels", []):
                if x.get("waza"):
                    waza[x["waza"]] = waza.get(x["waza"], 0) + 1
                    waza_n += 1
                    waza_ai_ok += x.get("wazaAi") == x["waza"]
                if x["part"] != "unknown":
                    parts[x["part"]] = parts.get(x["part"], 0) + 1
                with_pose += bool(x.get("pose"))
                added += bool(x.get("added"))
    # waza_ai_ok = 人が確かめた技のうち、AI の見立てがそのまま合っていた数
    return {"analyses": n_an, "parts": parts, "with_pose": with_pose, "added": added,
            "goal": STRIKE_LABEL_GOAL, "waza": waza, "waza_checked": waza_n, "waza_ai_ok": waza_ai_ok}


# 学び直しの目安: 面・小手・胴それぞれこの本数（今ある試合6本の正解は 面118・小手49・胴19）
STRIKE_LABEL_GOAL = {"men": 300, "kote": 150, "do": 80}


@router.get("/strike-labels/export")
def strike_labels_export(user: dict = Depends(current_user)):
    """学び直し用に書き出す（管理者だけ）。名前は入れない"""
    if user["role"] != "admin":
        raise HTTPException(403, "管理者だけが書き出せます")
    with db() as c:
        return [{"analysis_id": r["analysis_id"], "player_id": r["player_id"], "updated_date": r["updated_date"],
                 **json.loads(r["data"])} for r in c.execute("SELECT * FROM strike_labels ORDER BY updated_date")]


# ---- お手本動画（ログインしている人は誰でも見られる。登録・変更は管理者とスタッフ） ----

def _simple_table(name: str, write_roles: tuple, delete_own_only: bool = False):
    @router.get(f"/{name}")
    def _list(user: dict = Depends(current_user)):
        with db() as c:
            return [_row_out(r) for r in c.execute(f"SELECT * FROM {name} ORDER BY created_date DESC")]

    @router.post(f"/{name}")
    async def _create(request: Request, user: dict = Depends(current_user)):
        if user["role"] not in write_roles:
            raise HTTPException(403, "この操作はできません")
        b = _clean(await request.json())
        i, now = uuid.uuid4().hex, now_iso()
        with db() as c:
            c.execute(f"INSERT INTO {name}(id,created_by,data,created_date,updated_date) VALUES(?,?,?,?,?)",
                      (i, user["id"], json.dumps(b, ensure_ascii=False), now, now))
            return _row_out(c.execute(f"SELECT * FROM {name} WHERE id=?", (i,)).fetchone())

    @router.put(f"/{name}/{{iid}}")
    async def _update(iid: str, request: Request, user: dict = Depends(current_user)):
        if user["role"] not in write_roles:
            raise HTTPException(403, "この操作はできません")
        b = _clean(await request.json())
        with db() as c:
            r = c.execute(f"SELECT * FROM {name} WHERE id=?", (iid,)).fetchone()
            if not r:
                raise HTTPException(404, "見つかりません")
            d = json.loads(r["data"]); d.update(b)
            c.execute(f"UPDATE {name} SET data=?, updated_date=? WHERE id=?", (json.dumps(d, ensure_ascii=False), now_iso(), iid))
            return _row_out(c.execute(f"SELECT * FROM {name} WHERE id=?", (iid,)).fetchone())

    @router.delete(f"/{name}/{{iid}}")
    def _delete(iid: str, user: dict = Depends(current_user)):
        with db() as c:
            r = c.execute(f"SELECT created_by FROM {name} WHERE id=?", (iid,)).fetchone()
            if not r:
                raise HTTPException(404, "見つかりません")
            if user["role"] != "admin" and (user["role"] not in write_roles or (delete_own_only and r["created_by"] != user["id"])):
                raise HTTPException(403, "消せるのは、出した本人か管理者だけです")
            c.execute(f"DELETE FROM {name} WHERE id=?", (iid,))
        return {"ok": True}


# お手本教材（動画・スライド）の登録・変更・削除は管理者だけ
_simple_table("reference_videos", ("admin",))
# 提案: ログインしている人なら誰でも出せて、コメント（更新）できる。消せるのは出した本人と管理者
_simple_table("proposals", ROLES, delete_own_only=True)


# ---- ファイル（お手本動画・スライドなど） ----

# ---- わたしの師匠動画（親・子ども専用。自分の家族だけが見られる） ----
VIDEO_EXTS = (".mp4", ".mov", ".m4v", ".webm")


def _my_refs_where(user) -> tuple:
    if user["role"] == "admin":
        return "1=1", []
    if user["role"] in ("parent", "child"):
        if user["family_id"]:
            return "family_id=?", [user["family_id"]]
        return "created_by=?", [user["id"]]
    return "1=0", []   # スタッフは見ない


def _get_my_ref(c, user, iid):
    w, a = _my_refs_where(user)
    r = c.execute(f"SELECT * FROM my_refs WHERE id=? AND ({w})", [iid] + a).fetchone()
    if not r:
        raise HTTPException(404, "見つかりません")
    return r


@router.get("/my_refs")
def list_my_refs(user: dict = Depends(current_user)):
    w, a = _my_refs_where(user)
    with db() as c:
        return [_row_out(r) for r in c.execute(f"SELECT * FROM my_refs WHERE {w} ORDER BY created_date DESC", a)]


@router.post("/my_refs")
async def create_my_ref(request: Request, user: dict = Depends(current_user)):
    if user["role"] not in ("parent", "child"):
        raise HTTPException(403, "わたしの師匠動画を登録できるのは、親と子どもだけです")
    b = _clean(await request.json())
    if not str(b.get("title") or "").strip():
        raise HTTPException(400, "タイトルを入れてください")
    if not (b.get("video_url") or b.get("source_url")):
        raise HTTPException(400, "動画のファイルか、YouTube のアドレスを入れてください")
    i, now = uuid.uuid4().hex, now_iso()
    with db() as c:
        c.execute("INSERT INTO my_refs(id,family_id,created_by,data,created_date,updated_date) VALUES(?,?,?,?,?,?)",
                  (i, user["family_id"], user["id"], json.dumps(b, ensure_ascii=False), now, now))
        return _row_out(c.execute("SELECT * FROM my_refs WHERE id=?", (i,)).fetchone())


@router.put("/my_refs/{iid}")
async def update_my_ref(iid: str, request: Request, user: dict = Depends(current_user)):
    b = _clean(await request.json())
    with db() as c:
        r = _get_my_ref(c, user, iid)
        d = json.loads(r["data"]); d.update(b)
        c.execute("UPDATE my_refs SET data=?, updated_date=? WHERE id=?", (json.dumps(d, ensure_ascii=False), now_iso(), iid))
        return _row_out(c.execute("SELECT * FROM my_refs WHERE id=?", (iid,)).fetchone())


@router.delete("/my_refs/{iid}")
def delete_my_ref(iid: str, user: dict = Depends(current_user)):
    with db() as c:
        _get_my_ref(c, user, iid)
        c.execute("DELETE FROM my_refs WHERE id=?", (iid,))
    return {"ok": True}


# ---- AIチャットの記録（自分専用。人格ごと: coach＝AIコーチ、kenta＝けんたくん） ----
# 続きから見られるように、会話と「覚えておいてほしいこと」を本人のアカウントに残す。見られるのは本人だけ。
CHAT_PERSONAS = ("coach", "kenta")
CHAT_KEEP = 200          # 残す発言の数（古いものから消す）
CHAT_MSG_CHARS = 4000
CHAT_MEMO_CHARS = 1000


def _chat_row(c, uid, persona):
    return c.execute("SELECT * FROM chat_history WHERE user_id=? AND persona=?", (uid, persona)).fetchone()


@router.get("/chat_history/{persona}")
def get_chat_history(persona: str, user: dict = Depends(current_user)):
    if persona not in CHAT_PERSONAS:
        raise HTTPException(404, "見つかりません")
    with db() as c:
        r = _chat_row(c, user["id"], persona)
        return {"messages": json.loads(r["messages"]) if r else [], "memo": r["memo"] if r else ""}


@router.put("/chat_history/{persona}")
async def put_chat_history(persona: str, request: Request, user: dict = Depends(current_user)):
    if persona not in CHAT_PERSONAS:
        raise HTTPException(404, "見つかりません")
    b = await request.json()
    with db() as c:
        r = _chat_row(c, user["id"], persona)
        msgs = json.loads(r["messages"]) if r else []
        memo = r["memo"] if r else ""
        if "messages" in b:
            clean = []
            for m in (b.get("messages") or [])[-CHAT_KEEP:]:
                if isinstance(m, dict) and m.get("role") in ("user", "assistant") and str(m.get("content") or "").strip():
                    clean.append({"role": m["role"], "content": str(m["content"])[:CHAT_MSG_CHARS], **({"error": True} if m.get("error") else {})})
            msgs = clean
        if "memo" in b:
            memo = str(b.get("memo") or "").strip()[:CHAT_MEMO_CHARS]
        c.execute("INSERT INTO chat_history(user_id,persona,messages,memo,updated_at) VALUES(?,?,?,?,?) "
                  "ON CONFLICT(user_id,persona) DO UPDATE SET messages=excluded.messages, memo=excluded.memo, updated_at=excluded.updated_at",
                  (user["id"], persona, json.dumps(msgs, ensure_ascii=False), memo, now_iso()))
        return {"ok": True, "count": len(msgs)}


@router.post("/files")
async def upload_file(file: UploadFile = File(...), user: dict = Depends(current_user)):
    ext = os.path.splitext(file.filename or "")[1].lower()[:10]
    if not re.match(r"^\.[a-z0-9]+$", ext or ".bin"):
        ext = ".bin"
    # 親・子どもは「わたしの師匠動画」用に、動画のファイルだけ置ける
    if user["role"] not in ("admin", "staff") and ext not in VIDEO_EXTS:
        raise HTTPException(403, "置けるのは動画のファイル（mp4・mov・m4v・webm）だけです")
    name = uuid.uuid4().hex + ext
    path = os.path.join(UPLOAD_DIR, name)
    size = 0
    with open(path, "wb") as f:
        while True:
            chunk = await file.read(1 << 20)
            if not chunk:
                break
            size += len(chunk)
            if size > MAX_UPLOAD:
                f.close(); os.remove(path)
                raise HTTPException(413, "ファイルが大きすぎます（300MBまで）")
            f.write(chunk)
    return {"file_url": f"/api/files/{name}"}


@router.get("/files/{name}")
def get_file(name: str):
    if not re.match(r"^[0-9a-f]{32}\.[a-z0-9]+$", name):
        raise HTTPException(404)
    path = os.path.join(UPLOAD_DIR, name)
    if not os.path.exists(path):
        raise HTTPException(404)
    return FileResponse(path)


# ---- 管理者 ----

@router.post("/admin/users")
async def admin_create_user(request: Request, user: dict = Depends(require_admin)):
    """管理者が利用者を作る。立場（管理者・スタッフ・親・子ども）を選べる。最初のパスワードは管理者が決めて本人に伝える。"""
    b = await request.json()
    pw = str(b.get("password") or "")
    check_pw_rule(pw)
    with _lock, db() as c:
        u = _create_user(c, b.get("email"), b.get("name") or "", b.get("role") or "", password=pw,
                         family_code=b.get("family_code"), login_id=b.get("login_id") or "", any_role=True)
        if u["role"] == "staff" and b.get("player_ids"):
            for pid in b["player_ids"]:
                c.execute("INSERT OR IGNORE INTO staff_players(staff_id,player_id) VALUES(?,?)", (u["id"], str(pid)))
        return public_user(u, c)


@router.get("/admin/users")
def admin_users(user: dict = Depends(require_admin)):
    with db() as c:
        rows = c.execute("SELECT * FROM users ORDER BY created_at DESC").fetchall()
        out = []
        for r in rows:
            u = public_user(r, c)
            u["last_login"] = r["last_login"]
            if r["role"] == "staff":
                u["player_ids"] = _staff_player_ids(c, r["id"])
            out.append(u)
        return out


@router.put("/admin/users/{uid}")
async def admin_update_user(uid: str, request: Request, user: dict = Depends(require_admin)):
    b = await request.json()
    with db() as c:
        u = c.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
        if not u:
            raise HTTPException(404, "利用者が見つかりません")
        if "disabled" in b:
            if uid == user["id"]:
                raise HTTPException(400, "自分を止めることはできません")
            c.execute("UPDATE users SET disabled=? WHERE id=?", (1 if b["disabled"] else 0, uid))
            if b["disabled"]:
                c.execute("DELETE FROM sessions WHERE user_id=?", (uid,))   # ログイン中の人もすぐ外す
        if "role" in b:
            role = b["role"]
            if role not in ROLES:
                raise HTTPException(400, "立場が正しくありません")
            if uid == user["id"] and role != "admin":
                raise HTTPException(400, "自分を管理者から外すことはできません")
            c.execute("UPDATE users SET role=? WHERE id=?", (role, uid))
        if "family_code" in b:
            code = norm_code(str(b["family_code"] or ""))
            if b["family_code"] and not code:
                raise HTTPException(400, "家族コードの形が正しくありません")
            fam = None
            if code:
                f = c.execute("SELECT id FROM families WHERE code=?", (code,)).fetchone()
                if not f:
                    raise HTTPException(404, "その家族コードは見つかりません")
                fam = f["id"]
            c.execute("UPDATE users SET family_id=? WHERE id=?", (fam, uid))
        if "login_id" in b:
            lid = norm_login_id(b["login_id"])
            if _id_taken(c, lid, uid):
                raise HTTPException(409, "このIDはもう使われています")
            c.execute("UPDATE users SET login_id=? WHERE id=?", (lid, uid))
        if "name" in b:
            c.execute("UPDATE users SET name=? WHERE id=?", (norm_name(b["name"]), uid))
        if "player_ids" in b:   # スタッフの担当の選手
            c.execute("DELETE FROM staff_players WHERE staff_id=?", (uid,))
            for pid in b["player_ids"] or []:
                c.execute("INSERT OR IGNORE INTO staff_players(staff_id,player_id) VALUES(?,?)", (uid, str(pid)))
        return public_user(c.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone(), c)


@router.delete("/admin/users/{uid}")
def admin_delete_user(uid: str, user: dict = Depends(require_admin)):
    if uid == user["id"]:
        raise HTTPException(400, "自分は消せません")
    with db() as c:
        c.execute("DELETE FROM sessions WHERE user_id=?", (uid,))
        c.execute("DELETE FROM staff_players WHERE staff_id=?", (uid,))
        c.execute("UPDATE players SET user_id=NULL WHERE user_id=?", (uid,))
        c.execute("DELETE FROM users WHERE id=?", (uid,))
    return {"ok": True}


@router.get("/admin/families")
def admin_families(user: dict = Depends(require_admin)):
    with db() as c:
        fams = c.execute("SELECT * FROM families ORDER BY created_at DESC").fetchall()
        out = []
        for f in fams:
            members = [dict(r) for r in c.execute("SELECT id,name,login_id,role,email FROM users WHERE family_id=?", (f["id"],))]
            players = [{"id": r["id"], "name": json.loads(r["data"]).get("name", "")}
                       for r in c.execute("SELECT id,data FROM players WHERE family_id=?", (f["id"],))]
            out.append({"id": f["id"], "code": f["code"], "members": members, "players": players})
        return out


@router.post("/admin/users/{uid}/reset-password")
async def admin_reset_password(uid: str, request: Request, user: dict = Depends(require_admin)):
    """メールが届かない人のために、管理者が仮のパスワードを決める。"""
    pw = str((await request.json()).get("password") or "")
    check_pw_rule(pw)
    with db() as c:
        c.execute("UPDATE users SET password_hash=? WHERE id=?", (hash_password(pw), uid))
        c.execute("DELETE FROM sessions WHERE user_id=?", (uid,))
    return {"ok": True}


@router.get("/admin/stats")
def admin_stats(user: dict = Depends(require_admin)):
    with db() as c:
        one = lambda q: c.execute(q).fetchone()[0]
        return {
            "users": {r["role"]: r["n"] for r in c.execute("SELECT role, COUNT(*) n FROM users GROUP BY role")},
            "families": one("SELECT COUNT(*) FROM families"),
            "players": one("SELECT COUNT(*) FROM players"),
            "analyses": one("SELECT COUNT(*) FROM analyses"),
            "reference_videos": one("SELECT COUNT(*) FROM reference_videos"),
            "proposals": one("SELECT COUNT(*) FROM proposals"),
        }


init_db()
