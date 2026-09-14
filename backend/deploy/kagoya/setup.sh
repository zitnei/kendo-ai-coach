#!/usr/bin/env bash
# 剣道AIコーチ 骨格サーバーを KAGOYA CLOUD VPS（Ubuntu/Debian）に入れて、常時起動にする。
#
# 何度実行してもよい（更新するときも同じようにこれを流す）。
#   ・骨格サーバー本体 … /opt/kendo-pose に置き、systemd で常時起動
#                         （SSHを切っても、VPSを再起動しても、落ちても自動で上がる）
#   ・HTTPS           … 公開アプリ（https）から直接つなぐために必要
#       - nginx が既に動いていれば、専用の設定を1つ足すだけにする（既存のサイトには触らない）
#       - 何も無ければ Caddy を入れる
#
# 使い方（root で）:  bash setup.sh
#   独自ドメインを使うとき:  DOMAIN=pose.example.jp bash setup.sh
#   ドメインが無ければ、IPアドレスから 133-18-141-81.sslip.io のような名前を作って使う。
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
APP_DIR=/opt/kendo-pose
SERVICE=kendo-pose

say() { printf '\n\033[1;36m== %s\033[0m\n' "$*"; }
ng()  { printf '\n\033[1;31mX %s\033[0m\n' "$*"; }

if [ "$(id -u)" -ne 0 ]; then ng "root で実行してください（sudo bash setup.sh）"; exit 1; fi

. /etc/os-release
case "${ID:-}" in
  ubuntu|debian) ;;
  *) ng "Ubuntu か Debian で実行してください（いまは ${PRETTY_NAME:-不明}）"; exit 1 ;;
esac

# ---- 公開する名前 ------------------------------------------------------------
if [ -z "${DOMAIN:-}" ]; then
  IP="$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="src"){print $(i+1); exit}}')"
  if [ -z "$IP" ]; then ng "IPアドレスが分かりません。DOMAIN=... を付けて実行してください"; exit 1; fi
  DOMAIN="${IP//./-}.sslip.io"
fi
say "公開する名前: https://${DOMAIN}"

# ---- どのやり方で https にするか、先に決める ---------------------------------
# 80/443 を何が使っているかで決める。知らないものが使っていたら、何も変えずに止める。
listeners="$(ss -ltnpH '( sport = :80 or sport = :443 )' 2>/dev/null || true)"
if echo "$listeners" | grep -q '"nginx"'; then
  WEB=nginx
elif echo "$listeners" | grep -q '"caddy"'; then
  WEB=caddy
elif [ -z "$listeners" ]; then
  WEB=caddy
else
  ng "80番か443番を、nginx でも Caddy でもないものが使っています。何も変えずに止めます。"
  echo "$listeners"
  exit 1
fi
say "https は ${WEB} で出します"

# 8000番を別のものが使っていたら止める（骨格サーバーの置き場所）
if ss -ltnpH '( sport = :8000 )' 2>/dev/null | grep -v uvicorn | grep -q .; then
  if ! systemctl is-active --quiet "$SERVICE"; then
    ng "8000番を別のプログラムが使っています。何も変えずに止めます。"
    ss -ltnp '( sport = :8000 )'
    exit 1
  fi
fi

# ---- 1. 必要なソフト ----------------------------------------------------------
say "1/5 必要なソフトを入れています"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -y -q python3 python3-venv python3-pip libglib2.0-0 libgomp1 \
  curl ca-certificates gnupg iproute2

# ---- 2. 骨格サーバー本体 --------------------------------------------------------
say "2/5 骨格サーバーを置いています（${APP_DIR}）"
id kendo >/dev/null 2>&1 || useradd --system --home-dir "$APP_DIR" --shell /usr/sbin/nologin kendo
mkdir -p "$APP_DIR"
for f in main.py tracking.py shinai_detect.py; do
  install -m 644 "$HERE/$f" "$APP_DIR/$f"
done

if [ ! -x "$APP_DIR/venv/bin/python" ]; then
  python3 -m venv "$APP_DIR/venv"
fi
# GPU が無いので CPU 版。rtmlib は --no-deps（opencv の重複を避ける。backend/requirements.txt と同じ方針）
"$APP_DIR/venv/bin/pip" install -q --upgrade pip
"$APP_DIR/venv/bin/pip" install -q onnxruntime opencv-python-headless numpy tqdm \
  fastapi "uvicorn[standard]" python-multipart
"$APP_DIR/venv/bin/pip" install -q --no-deps rtmlib
chown -R kendo:kendo "$APP_DIR"

say "3/5 骨格モデルを先に読み込んでいます（初回だけダウンロードに数分）"
cd "$APP_DIR"
runuser -u kendo -- env HOME="$APP_DIR" POSE_DEVICE=cpu "$APP_DIR/venv/bin/python" \
  -c "import main; main.get_pose('m'); print('モデル OK / device =', main._actual_device['value'])"

# ---- 4. 常時起動（systemd）--------------------------------------------------------
say "4/5 常時起動にしています"
install -m 644 "$HERE/kendo-pose.service" "/etc/systemd/system/${SERVICE}.service"
systemctl daemon-reload
systemctl enable "$SERVICE" >/dev/null
systemctl restart "$SERVICE"

ok=0
for i in $(seq 1 60); do
  if curl -fsS http://127.0.0.1:8000/health >/dev/null 2>&1; then ok=1; break; fi
  sleep 2
done
if [ "$ok" != 1 ]; then
  ng "骨格サーバーが起動しません。直近のログ:"
  journalctl -u "$SERVICE" -n 40 --no-pager
  exit 1
fi
echo "骨格サーバー: $(curl -fsS http://127.0.0.1:8000/health)"

# ---- 5. HTTPS -------------------------------------------------------------------
say "5/5 HTTPS を設定しています（${WEB}）"

if [ "$WEB" = nginx ]; then
  CONF=/etc/nginx/sites-available/kendo-pose.conf
  LINK=/etc/nginx/sites-enabled/kendo-pose.conf
  if [ ! -f "$CONF" ]; then
    # 初回だけ置く。2回目以降は certbot が https を書き足したものを残す
    sed "s/__DOMAIN__/${DOMAIN}/g" "$HERE/nginx-kendo-pose.conf.template" > "$CONF"
  fi
  ln -sf "$CONF" "$LINK"
  # 既存のサイトを壊さないよう、読み込む前に必ず確かめる。駄目なら足した設定を外して止める
  if ! nginx -t 2>/tmp/kendo-nginx-test.txt; then
    rm -f "$LINK"
    ng "nginx の設定確認に失敗したので、足した設定を外しました（既存のサイトはそのままです）"
    cat /tmp/kendo-nginx-test.txt
    exit 1
  fi
  systemctl reload nginx

  if ! grep -q "listen 443" "$CONF"; then
    command -v certbot >/dev/null 2>&1 || apt-get install -y -q certbot python3-certbot-nginx
    dpkg -s python3-certbot-nginx >/dev/null 2>&1 || apt-get install -y -q python3-certbot-nginx
    # この名前の分だけ証明書を取り、この設定ファイルにだけ https を書き足す
    if ! certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos \
         --register-unsafely-without-email --redirect; then
      ng "証明書を取れませんでした。80番が外から開いているか確認してください"
    fi
  fi
else
  if ! command -v caddy >/dev/null 2>&1; then
    apt-get install -y -q debian-keyring debian-archive-keyring apt-transport-https
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
      | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
      > /etc/apt/sources.list.d/caddy-stable.list
    apt-get update -q
    apt-get install -y -q caddy
  fi
  sed "s/__DOMAIN__/${DOMAIN}/g" "$HERE/Caddyfile.template" > /etc/caddy/Caddyfile
  caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null
  systemctl enable caddy >/dev/null
  systemctl restart caddy
fi

# VPS の中のファイアウォール（ufw）が有効なら、80/443 を開ける
if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  ufw allow OpenSSH >/dev/null; ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null
  echo "ufw: 80/443 を開けました"
fi

ok=0
for i in $(seq 1 30); do
  if curl -fsS "https://${DOMAIN}/health" >/dev/null 2>&1; then ok=1; break; fi
  sleep 3
done

echo
if [ "$ok" = 1 ]; then
  printf '\033[1;32m===== 完了 =====\033[0m\n'
  echo "外から確認: https://${DOMAIN}/health"
else
  ng "骨格サーバーは動いていますが、外から https でつながりません。"
  echo "  KAGOYA のコントロールパネル「セキュリティ」で、80番と443番（TCP）が開いているか確認してください。"
  echo "  ${WEB} のログ: journalctl -u ${WEB} -n 30 --no-pager"
fi
