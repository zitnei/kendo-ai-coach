# このPCから KAGOYA の VPS に骨格サーバーを送って、setup.sh を実行する。
#
# GitHub のリポジトリは非公開なので、VPS からは取りに行けない。こちらから送る。
# パスワードは ssh / scp が聞いてくるので、ご自身で入力する（2回聞かれます）。

param(
  [string]$Ip   = '133.18.141.81',
  [string]$User = 'root',
  [switch]$DryRun            # 送らずに、まとめた中身だけ確認する
)

$ErrorActionPreference = 'Stop'
$Backend = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$Here    = $PSScriptRoot

function Say($m, $c = 'Cyan') { Write-Host ''; Write-Host "== $m" -ForegroundColor $c }

Say "送り先: $User@$Ip"

# ---- 送るファイルをまとめる --------------------------------------------------
# Windows で取り出すと改行が CRLF になることがあり、そのままだと Linux で動かない。
# 送る前に LF にそろえる。
$stage = Join-Path $env:TEMP ('kendo-backend-' + (Get-Date -Format 'yyyyMMddHHmmss'))
New-Item -ItemType Directory -Force -Path $stage | Out-Null

$files = @(
  @{ src = Join-Path $Backend 'main.py';           name = 'main.py' },
  @{ src = Join-Path $Backend 'tracking.py';       name = 'tracking.py' },
  @{ src = Join-Path $Backend 'shinai_detect.py';  name = 'shinai_detect.py' },
  @{ src = Join-Path $Here 'setup.sh';             name = 'setup.sh' },
  @{ src = Join-Path $Here 'kendo-pose.service';   name = 'kendo-pose.service' },
  @{ src = Join-Path $Here 'Caddyfile.template';   name = 'Caddyfile.template' },
  @{ src = Join-Path $Here 'nginx-kendo-pose.conf.template'; name = 'nginx-kendo-pose.conf.template' }
)
$utf8 = New-Object System.Text.UTF8Encoding $false
foreach ($f in $files) {
  $text = [System.IO.File]::ReadAllText($f.src) -replace "`r`n", "`n"
  [System.IO.File]::WriteAllText((Join-Path $stage $f.name), $text, $utf8)
}

$tar = Join-Path $env:TEMP 'kendo-backend.tar'
& tar.exe -cf $tar -C $stage .
if ($LASTEXITCODE -ne 0) { throw 'まとめるのに失敗しました（tar）' }
Say ("まとめました: {0:N0} KB" -f ((Get-Item $tar).Length / 1KB)) Green

if ($DryRun) {
  & tar.exe -tvf $tar
  Say 'DryRun のため、ここで止めます（VPS には送っていません）' Yellow
  exit 0
}

# ---- 送る ------------------------------------------------------------------
Say '1/2 VPS に送ります（パスワードを聞かれたら入力してください）'
& scp.exe -o StrictHostKeyChecking=accept-new $tar "${User}@${Ip}:/tmp/kendo-backend.tar"
if ($LASTEXITCODE -ne 0) { throw '送れませんでした（scp）。IPアドレス・ユーザー名・パスワードをご確認ください' }

# ---- 実行する --------------------------------------------------------------
Say '2/2 VPS で設定を実行します（初回は10分ほどかかります。もう一度パスワードを聞かれます）'
$remote = 'rm -rf /tmp/kendo-backend && mkdir -p /tmp/kendo-backend && tar -xf /tmp/kendo-backend.tar -C /tmp/kendo-backend && bash /tmp/kendo-backend/setup.sh'
& ssh.exe -t -o StrictHostKeyChecking=accept-new "${User}@${Ip}" $remote
if ($LASTEXITCODE -ne 0) { throw 'VPS での設定が途中で止まりました。上に出ているメッセージをご確認ください' }

Say '終わりました' Green
