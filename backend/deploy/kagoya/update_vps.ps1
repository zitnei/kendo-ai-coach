# このPCの backend のコードを、KAGOYA の VPS の骨格サーバーに入れて再起動する。
#
# 起動しなければ自動で元のコードに戻す。何度実行してもよい。
# 事前に必要なもの（2026-09-14 に設定済み）:
#   ・このPCの鍵 %USERPROFILE%\.ssh\kendo_vps が VPS の root に登録されていること
#   ・KAGOYA のセキュリティで、このPCの IP から 2222 番が許可されていること

param(
  # VPS へは Tailscale（無料のVPN）の道で入る。ネットのIPが変わっても KAGOYA の設定を変えなくてよい。
  # 古い道（公開IP 133.18.141.81）を使うときは -Ip 133.18.141.81
  [string]$Ip   = '100.122.137.60',
  [int]$Port    = 2222,
  [string]$Key  = (Join-Path $env:USERPROFILE '.ssh\kendo_vps'),
  [switch]$CheckOnly
)

$ErrorActionPreference = 'Stop'
$Backend = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$Stamp   = Get-Date -Format 'yyyyMMdd-HHmmss'
$Remote  = '/root/kendo-ai-coach/backend'
$Files   = @('main.py', 'tracking.py', 'stabilize.py', 'accounts.py', 'ground_truth.py', 'gt_worker.py', 'gt_eval.py', 'gt_tune.py', 'gt_completeness.py', 'gt_scorer.bundle.js', 'shinai_detect.py', 'llm_comment.py', 'chat_ai.py', 'player_reid.py', 'drive_export.py', 'scene_cuts.py', 'backup_to_drive.py', 'tap_track.py', 'strike_sound.py')
# 選手の見た目を覚えて追う仕組みの部品（大きいので git に入れていない。このPCにあれば送る）
$ModelFiles = @('models/reid/r18_trunk.onnx', 'models/reid/men_lr.npz')
# 指示文（AIコーチのコメントの書き方）。文章の調子を変えるときはこのファイルを直す
$PromptFiles = @('prompts/coach_comment.txt', 'prompts/section_rules.txt')
$SshOpt  = @('-i', $Key, '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=20', '-o', 'ConnectionAttempts=3')

function Say($m, $c = 'Cyan') { Write-Host ''; Write-Host "== $m" -ForegroundColor $c }

function Test-LocalPythonDependencies {
  $sent = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
  foreach ($f in $Files) { [void]$sent.Add(($f -replace '\\', '/')) }
  $missing = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
  foreach ($f in $Files | Where-Object { $_ -like '*.py' }) {
    $text = [System.IO.File]::ReadAllText((Join-Path $Backend $f))
    $modules = @()
    foreach ($match in [regex]::Matches($text, '(?m)^\s*from\s+([A-Za-z_]\w*)\s+import\s+')) { $modules += $match.Groups[1].Value }
    foreach ($match in [regex]::Matches($text, '(?m)^\s*import\s+([^#\r\n]+)')) {
      foreach ($part in $match.Groups[1].Value.Split(',')) { $modules += (($part.Trim() -split '\s+as\s+')[0] -split '\.')[0] }
    }
    foreach ($module in $modules | Select-Object -Unique) {
      $local = "$module.py"
      if ((Test-Path (Join-Path $Backend $local)) -and -not $sent.Contains($local)) { [void]$missing.Add($local) }
    }
  }
  if ($missing.Count) { throw "送信対象に必要なローカル Python モジュールが不足しています: $(@($missing) -join ', ')。`$Files に追加してください。" }
  Say 'Python の依存ファイル確認: OK' Green
}

Test-LocalPythonDependencies
if ($CheckOnly) { Say '確認のみで終了しました（VPS には接続していません）' Green; exit 0 }
if (-not (Test-Path $Key)) { throw "鍵がありません: $Key" }

# ---- 送るファイル（Linux で動くよう改行を LF にそろえる）----------------------
$stage = Join-Path $env:TEMP "kendo-update-$Stamp"
New-Item -ItemType Directory -Force -Path $stage | Out-Null
$utf8 = New-Object System.Text.UTF8Encoding $false
$All  = $Files + $PromptFiles
foreach ($f in $All) {
  $src = Join-Path $Backend $f
  if (-not (Test-Path $src)) { throw "送るファイルがありません: $src" }
  $dst = Join-Path $stage ($f -replace '/', '\')
  New-Item -ItemType Directory -Force -Path (Split-Path $dst) | Out-Null
  $text = [System.IO.File]::ReadAllText($src) -replace "`r`n", "`n"
  [System.IO.File]::WriteAllText($dst, $text, $utf8)
}

Say "1/3 送ります（$Ip : $Port）"
& ssh.exe @SshOpt -p $Port "root@$Ip" "mkdir -p $Remote/_new-$Stamp/prompts"
if ($LASTEXITCODE -ne 0) { throw 'VPS に入れません。鍵と、KAGOYA のセキュリティ（2222番）をご確認ください' }
& scp.exe @SshOpt -P $Port ($Files | ForEach-Object { Join-Path $stage $_ }) "root@${Ip}:$Remote/_new-$Stamp/"
if ($LASTEXITCODE -ne 0) { throw '送れませんでした（scp）' }
& scp.exe @SshOpt -P $Port ($PromptFiles | ForEach-Object { Join-Path $stage ($_ -replace '/', '\') }) "root@${Ip}:$Remote/_new-$Stamp/prompts/"
if ($LASTEXITCODE -ne 0) { throw '送れませんでした（scp: 指示文）' }

# 部品（画像AI・面の重み）。無ければ送らない（その場合サーバーは今までの追跡を使う）
$haveModels = @($ModelFiles | Where-Object { Test-Path (Join-Path $Backend $_) })
if ($haveModels.Count -eq $ModelFiles.Count) {
  & ssh.exe @SshOpt -p $Port "root@$Ip" "mkdir -p $Remote/models/reid"
  & scp.exe @SshOpt -P $Port ($ModelFiles | ForEach-Object { Join-Path $Backend ($_ -replace '/', '\') }) "root@${Ip}:$Remote/models/reid/"
  if ($LASTEXITCODE -ne 0) { throw '送れませんでした（scp: 選手の見た目の部品）' }
} else {
  Write-Host '！ backend/models/reid の部品がこのPCに無いので送りません（サーバーは今までの追跡を使います）' -ForegroundColor Yellow
}

# 音と骨格で打突を見つける木（小さいので git に入っている）。動画の音は ffmpeg で取り出すので、無ければ入れる
$StrikeModel = Join-Path $Backend 'models\strike_sound.json'
if (Test-Path $StrikeModel) {
  & ssh.exe @SshOpt -p $Port "root@$Ip" "mkdir -p $Remote/models"
  & scp.exe @SshOpt -P $Port $StrikeModel "root@${Ip}:$Remote/models/strike_sound.json"
  if ($LASTEXITCODE -ne 0) { throw '送れませんでした（scp: 音の打突の部品）' }
  & ssh.exe @SshOpt -p $Port "root@$Ip" "cd $Remote && .venv/bin/python -c 'import strike_sound as s; print(\"ffmpeg:\", s.ffmpeg_exe() or \"なし（音の打突は付かず、骨格だけの方法のままになります。.venv/bin/pip install imageio-ffmpeg）\")' 2>&1 || true"
}

Say '2/3 入れ替えて再起動します（起動しなければ元に戻します）'
$FileList = $Files -join ' '
$script = @"
set -e
cd $Remote
mkdir -p _bak-$Stamp/prompts
for f in $FileList; do if [ -f "`$f" ]; then cp -p "`$f" _bak-$Stamp/; fi; done
if [ -d prompts ]; then cp -p prompts/* _bak-$Stamp/prompts/ 2>/dev/null || true; fi
for f in $FileList; do cp -p "_new-$Stamp/`$f" "`$f"; done
mkdir -p prompts
cp -p _new-$Stamp/prompts/* prompts/
systemctl restart kendo-backend
for i in `$(seq 1 60); do curl -fsS -m 3 http://127.0.0.1:8000/health >/dev/null 2>&1 && { echo "起動OK: `$(curl -sS http://127.0.0.1:8000/health)"; echo '__SWAP_OK__'; exit 0; }; sleep 2; done
echo 'X 起動しないので元に戻します'
journalctl -u kendo-backend -n 20 --no-pager
for f in $FileList; do if [ -f "_bak-$Stamp/`$f" ]; then cp -p "_bak-$Stamp/`$f" "`$f"; fi; done
cp -p _bak-$Stamp/prompts/* prompts/ 2>/dev/null || true
systemctl restart kendo-backend
for i in `$(seq 1 60); do curl -fsS -m 3 http://127.0.0.1:8000/health >/dev/null 2>&1 && { echo '__ROLLBACK_OK__'; exit 1; }; sleep 2; done
echo '__ROLLBACK_FAILED__'
exit 1
"@
$script = $script -replace "`r`n", "`n"
$tmp = Join-Path $stage 'swap.sh'
[System.IO.File]::WriteAllText($tmp, $script, $utf8)
& scp.exe @SshOpt -P $Port $tmp "root@${Ip}:$Remote/_new-$Stamp/swap.sh"
if ($LASTEXITCODE -ne 0) { throw '入れ替えスクリプトを送れませんでした（scp）' }
$Log = "$Remote/_new-$Stamp/swap.log"
& ssh.exe @SshOpt -p $Port "root@$Ip" "cd $Remote/_new-$Stamp && nohup bash swap.sh > swap.log 2>&1 < /dev/null &"
if ($LASTEXITCODE -ne 0) { throw '入れ替え処理を開始できませんでした。送信済みファイルは残っています' }
$finished = $false
for ($i = 0; $i -lt 135; $i++) {
  Start-Sleep -Seconds 2
  $logText = (& ssh.exe @SshOpt -p $Port "root@$Ip" "cat $Log 2>/dev/null || true") -join "`n"
  if ($logText -match '__SWAP_OK__') { $finished = $true; break }
  if ($logText -match '__ROLLBACK_OK__') { throw "新しいコードで起動しなかったため、元のコードへ戻して再起動しました。`n$logText" }
  if ($logText -match '__ROLLBACK_FAILED__') { throw "新旧どちらのコードでもヘルスチェックに失敗しました。至急 VPS を確認してください。`n$logText" }
}
if (-not $finished) { throw "VPS 側の処理完了を確認できませんでした。処理は nohup で継続します。ログ: $Log" }

Say '3/3 外から確認します'
$health = Invoke-RestMethod -Uri 'https://133-18-141-81.sslip.io/health' -TimeoutSec 20
Write-Host ("外から: ok={0} device={1} default={2}" -f $health.ok, $health.device, $health.default)
Say "終わりました（元のコードは $Remote/_bak-$Stamp にあります）" Green
