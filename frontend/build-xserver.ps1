# エックスサーバーにアップロードする画面のファイル一式を作り、デスクトップに zip で置く。
#
#   1. 先に frontend\.env.production.local を作り、管理者ページのパスワードを書いておく（初回だけ）
#        VITE_ADMIN_PASSWORD=（いまの本番と同じもの）
#   2. このスクリプトを実行する（PowerShell で  .\build-xserver.ps1 ）
#   3. デスクトップの kendo-ai-coach-xserver.zip を、エックスサーバーのファイルマネージャで
#      アップロード先（例: ai.saishikan.com/public_html）に入れて「展開」する
#
# 確認用の動画（public/presets、約115MB）は本番に要らないので入れない。
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

if (-not (Test-Path '.env.production.local')) {
  throw '.env.production.local がありません。VITE_ADMIN_PASSWORD=（本番と同じ）を書いて作ってください。'
}
# Base44 のアプリの番号（公開されている値。本番の Vercel と同じ）
$env:VITE_BASE44_APP_ID = '6a3b43e5aa70599e88fb89d6'

npm run build
if ($LASTEXITCODE -ne 0) { throw 'ビルドに失敗しました' }

if (Test-Path 'dist\presets') { Remove-Item -Recurse -Force 'dist\presets' }
if (-not (Test-Path 'dist\.htaccess')) { throw 'dist\.htaccess がありません' }

$zip = Join-Path ([Environment]::GetFolderPath('Desktop')) 'kendo-ai-coach-xserver.zip'
if (Test-Path $zip) { Remove-Item -Force $zip }
# .htaccess（名前が . で始まる）も確実に入れるため、フォルダの中身を1つずつ渡す
$items = Get-ChildItem -Force 'dist' | ForEach-Object { $_.FullName }
Compress-Archive -Path $items -DestinationPath $zip
$mb = [math]::Round((Get-Item $zip).Length / 1MB, 1)
Write-Host "作りました: $zip （$mb MB）" -ForegroundColor Green
