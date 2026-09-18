# VPS の骨格サーバーに、AIコーチのコメント用の Gemini APIキーを設定する。
#
# ・キーは画面に表示しない。このPCにも保存しない
# ・VPS の /etc/kendo-backend.env（root だけが読める）にだけ書く
# ・キーは SSH の中で渡すので、コマンドの記録にも残らない
#
# 流れ: 1) キーが使えるか確かめる  2) 最新のコードを VPS に送る
#       3) キーを設定して再起動（起動しなければ元に戻す）  4) 公開URLから本当に試す
# 何度実行してもよい。キーを変えたいときも、これをもう一度実行するだけ。

param(
  [string]$Ip   = '133.18.141.81',
  [int]$Port    = 2222,
  [string]$Key  = (Join-Path $env:USERPROFILE '.ssh\kendo_vps'),
  [switch]$SkipCodeUpdate
)

$ErrorActionPreference = 'Stop'
# 止まったときは、赤い英語の長いエラーではなく、理由だけを分かりやすく出す
trap {
  Write-Host ''
  Write-Host "X 途中で止まりました: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host '  この画面をそのまま見せてください。' -ForegroundColor Red
  exit 1
}
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$SshOpt = @('-i', $Key, '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=20', '-o', 'ConnectionAttempts=3')
$Public = 'https://133-18-141-81.sslip.io'
function Say($m, $c = 'Cyan') { Write-Host ''; Write-Host "== $m" -ForegroundColor $c }

if (-not (Test-Path $Key)) { throw "VPS の鍵がありません: $Key" }

# ---- 1/4 キーを受け取り、使えるか確かめる -------------------------------------
Say '1/4 Gemini のAPIキーを貼り付けて Enter（画面には * で表示されます）'
Write-Host '    キーを取る場所: https://aistudio.google.com/apikey'
$sec = Read-Host 'APIキー' -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
try { $apiKey = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
$apiKey = $apiKey -replace '\s', ''
if ($apiKey -notmatch '^[A-Za-z0-9._-]{20,200}$') { throw 'キーの形がおかしいようです。「鍵をコピー」で貼り直してください' }
Write-Host ("    受け取りました（{0}…{1}・{2}文字）" -f $apiKey.Substring(0, 4), $apiKey.Substring($apiKey.Length - 4), $apiKey.Length)

try {
  $models = Invoke-RestMethod -Uri 'https://generativelanguage.googleapis.com/v1beta/models' `
    -Headers @{ 'x-goog-api-key' = $apiKey } -TimeoutSec 20
  Write-Host ("    OK キーは使えます（使えるモデル {0}種類）" -f @($models.models).Count) -ForegroundColor Green
} catch {
  throw "このキーは使えませんでした（VPS には何も変更していません）: $($_.Exception.Message)"
}

# ---- 2/4 最新のコードを送る ---------------------------------------------------
if (-not $SkipCodeUpdate) {
  Say '2/4 最新のコードを VPS に送ります（AIコメントの仕組みが入ります）'
  & (Join-Path $PSScriptRoot 'update_vps.ps1') -Ip $Ip -Port $Port -Key $Key
} else {
  Say '2/4 コードの送信は省きます（-SkipCodeUpdate）'
}

# ---- 3/4 キーを設定して再起動 --------------------------------------------------
Say '3/4 キーを VPS に設定して再起動します（起動しなければ元に戻します）'
$utf8 = New-Object System.Text.UTF8Encoding $false
$sh = Join-Path $env:TEMP 'set_llm_key.sh'
$text = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'set_llm_key.sh')) -replace "`r`n", "`n"
[System.IO.File]::WriteAllText($sh, $text, $utf8)
& scp.exe @SshOpt -P $Port $sh "root@${Ip}:/root/set_llm_key.sh"
if ($LASTEXITCODE -ne 0) { throw 'VPS に送れませんでした（scp）' }
Remove-Item $sh -Force

# キーは引数ではなく標準入力で渡す（VPS のプロセス一覧や履歴に残さないため）
# Windows PowerShell はそのままだと頭に BOM を付けて渡すので、付けない設定にする
$OutputEncoding = New-Object System.Text.UTF8Encoding $false
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding $false
$apiKey | & ssh.exe @SshOpt -p $Port "root@$Ip" 'bash /root/set_llm_key.sh; rc=$?; rm -f /root/set_llm_key.sh; exit $rc'
$rc = $LASTEXITCODE
$apiKey = $null; Remove-Variable apiKey -ErrorAction SilentlyContinue
if ($rc -ne 0) { throw 'キーを設定できませんでした。上の表示をご確認ください（設定は元に戻しています）' }

# ---- 4/4 公開URLから本当に試す -------------------------------------------------
Say '4/4 公開URLから、AIコメントを本当に作ってみます'
$facts = @{
  facts = @{
    '選手' = 'テスト'
    '心' = @{ '検査' = '心理的競技能力診断検査（52問）'; '満点' = 100
             'いちばん高い因子' = @{ '因子' = '競技意欲'; '点' = 81 }
             'いちばん低い因子' = @{ '因子' = '精神の安定・集中'; '点' = 44 } }
    '技' = '未入力（骨格分析の点数なし）'
    '体' = @{ '合計点' = 48; '満点' = 80; '総合評価' = 'B'
             '全国平均との比較' = @{ '全国平均の合計点' = 41.7; '比べて' = '平均より上' } }
  }
} | ConvertTo-Json -Depth 6
$bytes = [System.Text.Encoding]::UTF8.GetBytes($facts)
$res = Invoke-WebRequest -Uri "$Public/comment" -Method Post -Body $bytes `
  -ContentType 'application/json; charset=utf-8' -UseBasicParsing -TimeoutSec 60
$body = [System.Text.Encoding]::UTF8.GetString($res.RawContentStream.ToArray()) | ConvertFrom-Json

if (-not $body.ok) {
  Write-Host "X AIコメントを作れませんでした: $($body.error)" -ForegroundColor Yellow
  Write-Host '  キーの設定は済んでいます。アプリは今までどおりの文章で動きます。'
  exit 1
}
Write-Host ("OK {0}秒で返ってきました（使ったAI: {1}）" -f $body.seconds, $body.provider) -ForegroundColor Green
foreach ($k in 'mental', 'technique', 'fitness', 'overall') {
  $t = $body.comments.$k
  if ($t) { Write-Host ("  [{0}] {1}" -f $k, ($(if ($t.Length -gt 60) { $t.Substring(0, 60) + '…' } else { $t }))) }
  else { Write-Host ("  [{0}] 使える文章なし（アプリの決まった文章が出ます）" -f $k) -ForegroundColor Yellow }
}
Say '終わりました。AIコーチのコメントが本番で使えます。' Green
