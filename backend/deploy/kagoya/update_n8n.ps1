# n8n の流れ（AIコメントの作り方）を、VPS の n8n に入れ直す。
#
#   kendo-comment … アプリから呼ぶ流れ（体→技→心→総合）
#   kendo-intake  … GAS（心・体の入力サイト）から呼ぶ流れ
#
# 流れのもとは n8n\make_workflow.py。直したら、先に py make_workflow.py を実行してから、これを実行する。
# 入れ直したあと n8n を再起動し、外から webhook が応答するところまで確かめる。
# 何度実行してもよい。

param(
  [string]$Ip   = '133.18.141.81',
  [int]$Port    = 2222,
  [string]$Key  = (Join-Path $env:USERPROFILE '.ssh\kendo_vps')
)

$ErrorActionPreference = 'Stop'
$Here   = Join-Path $PSScriptRoot 'n8n'
$Flows  = @(
  @{ File = 'kendo-comment.workflow.json'; Id = 'KendoAiComment01' },
  @{ File = 'kendo-intake.workflow.json';  Id = 'KendoGasIntake01' }
)
$SshOpt = @('-i', $Key, '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=20', '-o', 'ConnectionAttempts=3')
$N8n    = 'sudo -u n8n env N8N_USER_FOLDER=/var/lib/n8n PATH=/opt/n8n/node/bin:/usr/bin:/bin /opt/n8n/node/bin/node /opt/n8n/app/node_modules/n8n/bin/n8n'

function Say($m, $c = 'Cyan') { Write-Host ''; Write-Host "== $m" -ForegroundColor $c }

if (-not (Test-Path $Key)) { throw "鍵がありません: $Key" }

Say 'n8n の流れを VPS に送ります'
foreach ($f in $Flows) {
  $src = Join-Path $Here $f.File
  if (-not (Test-Path $src)) { throw "流れのファイルがありません: $src（先に py make_workflow.py を実行してください）" }
  & scp.exe @SshOpt -P $Port $src "root@${Ip}:/tmp/$($f.File)"
  if ($LASTEXITCODE -ne 0) { throw "送れませんでした（scp）: $($f.File)" }
}

Say 'n8n に取り込み、有効にします'
$cmds = @()
foreach ($f in $Flows) {
  $cmds += "chown n8n:n8n /tmp/$($f.File)"
  $cmds += "$N8n import:workflow --input=/tmp/$($f.File)"
  $cmds += "$N8n publish:workflow --id=$($f.Id) || $N8n update:workflow --id=$($f.Id) --active=true"
  $cmds += "rm -f /tmp/$($f.File)"
}
$cmds += 'systemctl restart kendo-n8n'
$cmds += 'sleep 8'
$cmds += 'systemctl is-active kendo-n8n'
& ssh.exe @SshOpt -p $Port "root@$Ip" ($cmds -join ' && ')
if ($LASTEXITCODE -ne 0) { throw 'n8n に取り込めませんでした' }

Say '外から応答するか確かめます'
Start-Sleep -Seconds 5
try {
  $r = Invoke-WebRequest -UseBasicParsing -Method Options -Uri 'https://133-18-141-81.sslip.io/webhook/kendo-intake' -TimeoutSec 20
  Say "webhook 応答あり（$($r.StatusCode)）。入れ直しが終わりました。" 'Green'
} catch {
  $code = $_.Exception.Response.StatusCode.value__
  if ($code) { Say "webhook 応答あり（$code）。入れ直しが終わりました。" 'Green' }
  else { Say "webhook に届きませんでした: $($_.Exception.Message)" 'Yellow' }
}
