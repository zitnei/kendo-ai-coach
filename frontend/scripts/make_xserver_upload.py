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

# public_html/.htaccess … https に寄せ、すべてを app/ の中へ
ROOT_HTACCESS = """# 剣道AIコーチ（public_html の直下に置く）。アプリ本体は app/ フォルダの中にある。
RewriteEngine On

# https に寄せる
RewriteCond %{HTTPS} off
RewriteRule ^ https://%{HTTP_HOST}%{REQUEST_URI} [L,R=301]

# どのアドレスで来ても、app/ の中を見る（アドレスに /app は付かない）
RewriteCond %{REQUEST_URI} !^/app/
RewriteRule ^(.*)$ /app/$1 [L]
"""

# public_html/app/.htaccess … 本当にあるファイルはそのまま、それ以外は画面（index.html）
APP_HTACCESS = """# 剣道AIコーチ（public_html/app/ の中）。Vercel の vercel.json と同じ動き。
RewriteEngine On
RewriteBase /app/

RewriteCond %{REQUEST_FILENAME} -f [OR]
RewriteCond %{REQUEST_FILENAME} -d
RewriteRule ^ - [L]
RewriteRule ^ /app/index.html [L]

<IfModule mod_headers.c>
  <FilesMatch "\\.html$">
    Header set Cache-Control "public, max-age=0, must-revalidate"
  </FilesMatch>
</IfModule>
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
                    continue                              # app 用の .htaccess を下で入れる
                full = os.path.join(root, f)
                arc = f if rel_root == "." else rel_root.replace(os.sep, "/") + "/" + f
                z.write(full, arc)
                n += 1
        z.writestr(".htaccess", APP_HTACCESS)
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
