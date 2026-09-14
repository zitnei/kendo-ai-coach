# このPCの backend のコードを、KAGOYA の VPS の骨格サーバーに入れて再起動する。
#
# 起動しなければ自動で元のコードに戻す。何度実行してもよい。
# 事前に必要なもの（2026-09-14 に設定済み）:
#   ・このPCの鍵 %USERPROFILE%\.ssh\kendo_vps が VPS の root に登録されていること
#   ・KAGOYA のセキュリティで、このPCの IP から 2222 番が許可されていること

param(
  [string]$Ip   = '133.18.141.81',
  [int]$Port    = 2222,
  [string]$Key  = (Join-Path $env:USERPROFILE '.ssh\kendo_vps')
)

$ErrorActionPreference = 'Stop'
$Backend = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$Stamp   = Get-Date -Format 'yyyyMMdd-HHmmss'
$Remote  = '/root/kendo-ai-coach/backend'
$Files   = @('main.py', 'tracking.py', 'shinai_detect.py')
$SshOpt  = @('-i', $Key, '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=20', '-o', 'ConnectionAttempts=3')

function Say($m, $c = 'Cyan') { Write-Host ''; Write-Host "== $m" -ForegroundColor $c }

if (-not (Test-Path $Key)) { throw "鍵がありません: $Key" }

# ---- 送るファイル（Linux で動くよう改行を LF にそろえる）----------------------
$stage = Join-Path $env:TEMP "kendo-update-$Stamp"
New-Item -ItemType Directory -Force -Path $stage | Out-Null
$utf8 = New-Object System.Text.UTF8Encoding $false
foreach ($f in $Files) {
  $text = [System.IO.File]::ReadAllText((Join-Path $Backend $f)) -replace "`r`n", "`n"
  [System.IO.File]::WriteAllText((Join-Path $stage $f), $text, $utf8)
}

Say "1/3 送ります（$Ip : $Port）"
& ssh.exe @SshOpt -p $Port "root@$Ip" "mkdir -p $Remote/_new-$Stamp"
if ($LASTEXITCODE -ne 0) { throw 'VPS に入れません。鍵と、KAGOYA のセキュリティ（2222番）をご確認ください' }
& scp.exe @SshOpt -P $Port (Join-Path $stage 'main.py') (Join-Path $stage 'tracking.py') (Join-Path $stage 'shinai_detect.py') "root@${Ip}:$Remote/_new-$Stamp/"
if ($LASTEXITCODE -ne 0) { throw '送れませんでした（scp）' }

Say '2/3 入れ替えて再起動します（起動しなければ元に戻します）'
$script = @"
set -e
cd $Remote
mkdir -p _bak-$Stamp
cp -p main.py tracking.py shinai_detect.py _bak-$Stamp/
cp -p _new-$Stamp/main.py _new-$Stamp/tracking.py _new-$Stamp/shinai_detect.py ./
systemctl restart kendo-backend
for i in `$(seq 1 60); do curl -fsS -m 3 http://127.0.0.1:8000/health >/dev/null 2>&1 && { echo "起動OK: `$(curl -sS http://127.0.0.1:8000/health)"; exit 0; }; sleep 2; done
echo 'X 起動しないので元に戻します'
journalctl -u kendo-backend -n 20 --no-pager
cp -p _bak-$Stamp/main.py _bak-$Stamp/tracking.py _bak-$Stamp/shinai_detect.py ./
systemctl restart kendo-backend
exit 1
"@
$script = $script -replace "`r`n", "`n"
$tmp = Join-Path $stage 'swap.sh'
[System.IO.File]::WriteAllText($tmp, $script, $utf8)
& scp.exe @SshOpt -P $Port $tmp "root@${Ip}:$Remote/_new-$Stamp/swap.sh"
& ssh.exe @SshOpt -p $Port "root@$Ip" "bash $Remote/_new-$Stamp/swap.sh"
if ($LASTEXITCODE -ne 0) { throw '新しいコードで起動しなかったので、元のコードに戻しました。上のログをご確認ください' }

Say '3/3 外から確認します'
$health = Invoke-RestMethod -Uri 'https://133-18-141-81.sslip.io/health' -TimeoutSec 20
Write-Host ("外から: ok={0} device={1} default={2}" -f $health.ok, $health.device, $health.default)
Say "終わりました（元のコードは $Remote/_bak-$Stamp にあります）" Green
