# n8n の編集画面を、このPCのブラウザで開く。
#
# 編集画面はインターネットには出していない（VPS の中だけで動いている）。
# ここでは SSH の暗号化トンネルを作り、このPCの http://localhost:5678 を VPS の n8n につなぐ。
# この黒い画面を閉じると、トンネルも閉じる（編集画面は開けなくなる。アプリの動きには影響しない）。

param(
  [string]$Ip   = '133.18.141.81',
  [int]$Port    = 2222,
  [string]$Key  = (Join-Path $env:USERPROFILE '.ssh\kendo_vps'),
  [int]$Local   = 5678
)
$ErrorActionPreference = 'Stop'
trap {
  Write-Host ''
  Write-Host "X 開けませんでした: $($_.Exception.Message)" -ForegroundColor Red
  exit 1
}
if (-not (Test-Path $Key)) { throw "VPS の鍵がありません: $Key" }

Write-Host '== n8n の編集画面につなぎます' -ForegroundColor Cyan
$sshArgs = @('-i', $Key, '-o', 'BatchMode=yes', '-o', 'ExitOnForwardFailure=yes', '-o', 'ServerAliveInterval=30',
          '-N', '-L', "${Local}:127.0.0.1:5678", '-p', $Port, "root@$Ip")
$ssh = Start-Process -FilePath 'ssh.exe' -ArgumentList $sshArgs -PassThru -WindowStyle Hidden

$ok = $false
for ($i = 0; $i -lt 20; $i++) {
  Start-Sleep -Milliseconds 700
  if ($ssh.HasExited) { throw 'トンネルを作れませんでした（鍵と、KAGOYA のセキュリティの 2222 番をご確認ください。5678 番を他で使っている場合も失敗します）' }
  try { Invoke-WebRequest -Uri "http://localhost:$Local/healthz" -UseBasicParsing -TimeoutSec 3 | Out-Null; $ok = $true; break } catch { }
}
if (-not $ok) { Stop-Process -Id $ssh.Id -Force -ErrorAction SilentlyContinue; throw 'n8n が返事をしません（VPS で kendo-n8n が止まっている可能性があります）' }

Start-Process "http://localhost:$Local/"
Write-Host ''
Write-Host "OK ブラウザで http://localhost:$Local/ を開きました" -ForegroundColor Green
Write-Host ''
Write-Host '  ・はじめての時だけ、n8n の管理者アカウント（メールとパスワード）を作る画面が出ます'
Write-Host '    → ご自分で作ってください。パスワードは他人に教えないでください'
Write-Host '  ・直すのは「指示文（ここを直す）」の箱だけで大丈夫です'
Write-Host '  ・直したら右上の「Publish（公開）」を押すと、アプリに反映されます'
Write-Host ''
Write-Host '編集が終わったら、この画面で何かキーを押してください（トンネルを閉じます）' -ForegroundColor Yellow
[void][System.Console]::ReadKey($true)
Stop-Process -Id $ssh.Id -Force -ErrorAction SilentlyContinue
Write-Host 'トンネルを閉じました。'
