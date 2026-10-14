# -*- coding: utf-8 -*-
"""エックスサーバーにアップロードする2つを、デスクトップの「エックスサーバー用」フォルダに作る。

  1. app.zip     … 画面一式（dist の中身）。ファイルマネージャで public_html に入れて「展開」すると
                   public_html/app/ に入る（エックスサーバーは zip と同じ名前のフォルダを作って展開する）
  2. .htaccess   … public_html の直下に置く。どのアドレスで来ても、中の app/ のアプリを出す
                   （アドレスに /app は付かない）

zip の中の区切りは必ず「/」にする（Windows の Compress-Archive は「\\」にすることがあり、
エックスサーバーで「assets¥index.js」のような1つの名前のファイルになってしまったため）。
"""
import os
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
DIST = os.path.normpath(os.path.join(HERE, "..", "dist"))
OUT = os.path.join(os.path.expanduser("~"), "Desktop", "エックスサーバー用")

# public_html/.htaccess … https に寄せ、すべてを app/ の中へ（app/ の中には .htaccess を置かない）。
# 2026-10-14、2段（直下と app/）の書き換えはエックスサーバーで何度も回って 500（AH00124）になったので、
# 直下の1つだけにして、何回目の書き換えかを REDIRECT_STATUS で見て、多くても2回で必ず止まるようにした
#   1回目: どのアドレスも app/ の中へ
#   2回目: app/ の中に本当のファイルが無ければ画面（app/index.html）へ
ROOT_HTACCESS = """DirectoryIndex index.html
RewriteEngine On
RewriteCond %{HTTPS} off
RewriteRule ^ https://%{HTTP_HOST}%{REQUEST_URI} [L,R=301]
RewriteCond %{ENV:REDIRECT_STATUS} ^$
RewriteRule ^(.*)$ app/$1 [L]
RewriteCond %{ENV:REDIRECT_STATUS} ^200$
RewriteCond %{ENV:REDIRECT_REDIRECT_STATUS} ^$
RewriteCond %{REQUEST_FILENAME} !-f
RewriteRule ^ app/index.html [L]
"""


def main() -> None:
    if not os.path.isfile(os.path.join(DIST, "index.html")):
        raise SystemExit("dist がありません。先に npm run build をしてください")
    os.makedirs(OUT, exist_ok=True)
    zip_path = os.path.join(OUT, "app.zip")
    n = 0
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as z:
        for root, dirs, files in os.walk(DIST):
            rel_root = os.path.relpath(root, DIST)
            if rel_root.split(os.sep)[0] == "presets":   # 確認用の動画は入れない
                continue
            for f in files:
                if rel_root == "." and f in (".htaccess", "_redirects"):
                    continue                              # app/ の中には .htaccess を置かない
                full = os.path.join(root, f)
                arc = f if rel_root == "." else rel_root.replace(os.sep, "/") + "/" + f
                z.write(full, arc)
                n += 1
    with open(os.path.join(OUT, ".htaccess"), "w", encoding="utf-8", newline="\n") as fh:
        fh.write(ROOT_HTACCESS)
    # 念のため、zip の中に「\\」が入っていないことを確かめる（Windows の zipfile は読むときに直してしまうので生の名前で見る）
    with zipfile.ZipFile(zip_path) as z:
        raw = [i.orig_filename for i in z.infolist()]
    if any("\\" in r for r in raw):
        raise SystemExit("zip の中に「\\」の名前があります")
    mb = os.path.getsize(zip_path) / 1024 / 1024
    print(f"作りました: {OUT}")
    print(f"  app.zip（{n}ファイル・{mb:.1f}MB）と .htaccess")


if __name__ == "__main__":
    main()
