"""毎日のデータベースのバックアップを、Google ドライブ（共有ドライブの「個人データ」/「サーバーのバックアップ」）にも送る。
サーバー（KAGOYA）の中だけにバックアップがあると、サーバーが壊れたときに一緒に消えるため。

送り先は成長の記録と同じ Apps Script（docs/tools/growth_to_drive.gs の saveBackup）。
URL と合言葉は /etc/kendo-backend.env の KENDO_DRIVE_GAS_URL / KENDO_DRIVE_GAS_TOKEN（無ければ何もしない）。
cron: 45 3 * * *  （/root/kendo-data-backup.py が 3:30 に作った当日のファイルを送る）

ドライブに置くファイル（app-YYYYMMDD.db.gz という名前）は、gzip したあと鍵をかけてある。開き方:
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass file:鍵のファイル -in app-YYYYMMDD.db.gz | gzip -d > app.db
  （鍵のファイル = 管理者が保管している合言葉を1行だけ書いたテキスト。Windows は Git Bash の openssl で開ける）
"""
import base64, gzip, json, os, pathlib, subprocess, sys, time, urllib.request

BACKUP_DIR = pathlib.Path("/root/kendo-data-backup")
KEY_FILE = pathlib.Path("/root/.kendo-backup-key")
ENV_FILE = "/etc/kendo-backend.env"


def env():
    vals = {}
    try:
        for line in open(ENV_FILE, encoding="utf-8-sig"):
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.rstrip("\n").split("=", 1)
                vals[k.strip()] = v.strip()
    except OSError:
        pass
    return vals.get("KENDO_DRIVE_GAS_URL", ""), vals.get("KENDO_DRIVE_GAS_TOKEN", "")


def main():
    url, token = env()
    if not url or not token:
        print("送り先が未設定（KENDO_DRIVE_GAS_URL / TOKEN）。何もしません")
        return 0
    name = time.strftime("app-%Y%m%d.db")
    src = BACKUP_DIR / name
    if not src.exists():
        print("今日のバックアップがありません:", src)
        return 1
    # 鍵をかける（AES-256。鍵は KEY_FILE。管理者も同じ鍵を別の場所に持っている）。鍵が無ければ送らない
    if not KEY_FILE.exists():
        print("鍵がありません（送りません）:", KEY_FILE)
        return 1
    enc = subprocess.run(["openssl", "enc", "-aes-256-cbc", "-pbkdf2", "-iter", "200000", "-salt",
                          "-pass", f"file:{KEY_FILE}"], input=gzip.compress(src.read_bytes(), 9),
                         capture_output=True, check=True).stdout
    data = base64.b64encode(enc).decode()
    body = json.dumps({"token": token, "kind": "backup", "name": name + ".gz", "data": data}).encode()
    req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=120) as r:
        res = json.loads(r.read().decode("utf-8", "replace") or "{}")
    print(time.strftime("%Y-%m-%d %H:%M"), res)
    return 0 if res.get("ok") else 1


if __name__ == "__main__":
    sys.exit(main())
