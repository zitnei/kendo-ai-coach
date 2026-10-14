# エックスサーバーにアップロードする画面のファイル一式を作り、デスクトップに zip で置く。
#
#   1. このスクリプトを実行する（PowerShell で  .\build-xserver.ps1 ）
#   2. デスクトップの「エックスサーバー用」フォルダの2つを、ファイルマネージャで
#      ai-coach.saishikan.com/public_html にアップロードする
#        app.zip   … アップロードして「展開」（public_html/app/ に入る）
#        .htaccess … そのままアップロード（public_html の直下）
#
# 管理者ページのパスワードは Base44 側で確かめるので、ここでは何も設定しない。
#
# 確認用の動画（public/presets、約115MB）は本番に要らないので入れない。
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

# Base44 のアプリの番号（公開されている値。本番の Vercel と同じ）
$env:VITE_BASE44_APP_ID = '6a3b43e5aa70599e88fb89d6'

# npm の注意書き（Browserslist など）は止めずに流す（PowerShell 5.1 はそれをエラー扱いにするため cmd で動かす）
cmd /c "npm run build 2>&1"
if ($LASTEXITCODE -ne 0) { throw 'ビルドに失敗しました' }

# zip は Python で作る（区切りを必ず「/」にするため。Compress-Archive は「\」になることがある）
# デスクトップの「エックスサーバー用」に app.zip と .htaccess ができる → scripts/make_xserver_upload.py
$env:PYTHONIOENCODING = 'utf-8'
py scripts/make_xserver_upload.py
if ($LASTEXITCODE -ne 0) { throw 'アップロード用のファイルを作れませんでした' }
