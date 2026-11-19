# 「パスワードを忘れた」のメールを送るための設定を、VPS に入れる。
# メールのパスワードは、この画面で入れてもらい、画面にもファイルにも残さずに VPS へ送る。
#   使い方:  powershell -ExecutionPolicy Bypass -File set_mail.ps1
param(
  # VPS へは Tailscale（無料のVPN）の道で入る。ネットのIPが変わっても KAGOYA の設定を変えなくてよい。
  # 古い道（公開IP 133.18.141.81）を使うときは -Ip 133.18.141.81
  [string]$Ip   = '100.122.137.60',
  [int]   $Port = 2222,
  [string]$Key  = (Join-Path $env:USERPROFILE '.ssh\kendo_vps'),
  [string]$SmtpHost = 'sv13044.xserver.jp'
)
$ErrorActionPreference = 'Stop'

$addr = Read-Host '送り元のメールアドレス（例: noreply@saishikan.com）'
if ($addr -notmatch '^[^@\s]+@[^@\s]+\.[^@\s]+$') { Write-Host 'メールアドレスの形が正しくありません' -ForegroundColor Red; exit 1 }
$sec = Read-Host 'そのメールのパスワード（画面には出ません）' -AsSecureString
$pw = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
if (-not $pw) { Write-Host 'パスワードが空です' -ForegroundColor Red; exit 1 }

# systemd の設定ファイルでは、" と \ を前に \ を付けて書く（パスワードに記号があっても正しく読ませる）
$pwq = $pw.Replace('\', '\\').Replace('"', '\"')
$lines = @(
  "SMTP_HOST=$SmtpHost",
  "SMTP_PORT=465",
  "SMTP_USER=$addr",
  "SMTP_PASSWORD=""$pwq""",
  "MAIL_FROM=$addr"
) -join "`n"

# 古いメールの設定を消して、新しい設定を足し、サーバーを入れなおす（設定は標準入力で送る）
$remote = "umask 077; cp -p /etc/kendo-backend.env /etc/kendo-backend.env.bak-mail; grep -v -E '^(SMTP_|MAIL_FROM=)' /etc/kendo-backend.env > /tmp/k.env; sed 's/^\xEF\xBB\xBF//' >> /tmp/k.env; echo >> /tmp/k.env; cat /tmp/k.env > /etc/kendo-backend.env; rm -f /tmp/k.env; systemctl restart kendo-backend; sleep 6; curl -s http://127.0.0.1:8000/api/auth/config"
$OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$out = $lines | & ssh.exe -i $Key -o BatchMode=yes -p $Port "root@$Ip" $remote
$pw = $null; $pwq = $null; $lines = $null
Write-Host "サーバーの返事: $out"
if ($out -match '"mail_enabled":\s*true') { Write-Host 'メールの設定ができました' -ForegroundColor Green } else { Write-Host 'メールの設定が入っていないようです' -ForegroundColor Red }
