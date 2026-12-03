# 成長の記録を Google の共有ドライブ「個人データ」に書き出すための設定を、VPS に入れる。
# 1) Apps Script（docs/tools/growth_to_drive.gs）を「ウェブアプリ」として公開して、URL をコピーしておく
# 2) これを動かして URL を貼る。合言葉はここで作り、VPS に入れて、クリップボードにだけ写す（画面には出さない）
# 3) Apps Script の「スクリプト プロパティ」に TOKEN という名前で、クリップボードの合言葉を貼る
#   使い方:  powershell -ExecutionPolicy Bypass -File set_drive.ps1
param(
  # VPS へは Tailscale（無料のVPN）の道で入る。ネットのIPが変わっても KAGOYA の設定を変えなくてよい。
  # 古い道（公開IP 133.18.141.81）を使うときは -Ip 133.18.141.81
  [string]$Ip   = '100.122.137.60',
  [int]   $Port = 2222,
  [string]$Key  = (Join-Path $env:USERPROFILE '.ssh\kendo_vps')
)
$ErrorActionPreference = 'Stop'

$url = (Read-Host 'Apps Script のウェブアプリの URL（https://script.google.com/macros/s/.../exec）').Trim()
if ($url -notmatch '^https://script\.google\.com/(a/macros/[A-Za-z0-9.-]+|macros)/s/[A-Za-z0-9_-]+/exec$') { Write-Host 'URL の形が正しくありません（最後が /exec のもの）' -ForegroundColor Red; exit 1 }

# 合言葉（48文字のランダムな英数字）
$bytes = New-Object byte[] 36; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$token = ([Convert]::ToBase64String($bytes) -replace '[+/=]', 'x')

$lines = @("KENDO_DRIVE_GAS_URL=$url", "KENDO_DRIVE_GAS_TOKEN=$token") -join "`n"
$remote = "umask 077; cp -p /etc/kendo-backend.env /etc/kendo-backend.env.bak-drive; grep -v -E '^KENDO_DRIVE_GAS_' /etc/kendo-backend.env > /tmp/k.env; sed 's/^\xEF\xBB\xBF//' >> /tmp/k.env; echo >> /tmp/k.env; cat /tmp/k.env > /etc/kendo-backend.env; rm -f /tmp/k.env; systemctl restart kendo-backend; sleep 6; grep -c '^KENDO_DRIVE_GAS_' /etc/kendo-backend.env"
$OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$out = $lines | & ssh.exe -i $Key -o BatchMode=yes -p $Port "root@$Ip" $remote
$lines = $null
if ("$out".Trim() -eq '2') {
  Set-Clipboard -Value $token
  $token = $null
  Write-Host 'VPS に設定しました。合言葉をクリップボードに写しました。' -ForegroundColor Green
  Write-Host 'Apps Script の「プロジェクトの設定」→「スクリプト プロパティ」に、名前 TOKEN・値 に貼り付けて保存してください。'
} else {
  $token = $null
  Write-Host "設定が入っていないようです（返事: $out）" -ForegroundColor Red
}
