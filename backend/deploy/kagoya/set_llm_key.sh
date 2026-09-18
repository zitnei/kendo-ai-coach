#!/bin/bash
# VPS側で動く部分。set_ai_key.ps1 から呼ばれる（直接使わない）。
#
# 標準入力で受け取った Gemini のAPIキーを /etc/kendo-backend.env に書き、骨格サーバーを再起動する。
# ・キーは画面にもログにも出さない（コマンドの引数にも載せない）
# ・設定ファイルは root だけが読める（600）
# ・起動しない／AIの設定が読めないときは、元の設定に戻す
set -e
ENV=/etc/kendo-backend.env
STAMP=$(date +%Y%m%d-%H%M%S)

IFS= read -r KEY || true
# Windows PowerShell は、渡す文字列の頭に見えない印（BOM: EF BB BF）を付けることがあるので取る
KEY=$(printf %s "$KEY" | LC_ALL=C sed '1s/^\xEF\xBB\xBF//' | tr -d '\r\n\t ')
if ! printf %s "$KEY" | grep -Eq '^[A-Za-z0-9._-]{20,200}$'; then
  echo 'X キーの形がおかしいので、何も変えずに終わります'
  exit 2
fi

cp -p "$ENV" "$ENV.bak-$STAMP"
chmod 600 "$ENV.bak-$STAMP"
TMP=$(mktemp)
# 前に設定したAIの行は消してから書き直す（何度実行しても1組だけになる）
grep -v -E '^(KENDO_LLM_[A-Z_]*=|# AIコーチのコメント)' "$ENV" > "$TMP" || true
{
  echo "# AIコーチのコメント（$STAMP 設定）。キーを変えるときは VPSにAIキーを設定.bat を使う"
  echo "KENDO_LLM_PROVIDERS=gemini,gemini-lite"
  echo "KENDO_LLM_KEY_GEMINI=$KEY"
} >> "$TMP"
install -m 600 -o root -g root "$TMP" "$ENV"
rm -f "$TMP"
unset KEY

systemctl restart kendo-backend
H=""
for i in $(seq 1 60); do
  H=$(curl -fsS -m 3 http://127.0.0.1:8000/health 2>/dev/null) && break
  H=""; sleep 2
done
if [ -n "$H" ] && printf %s "$H" | python3 -c 'import json,sys; d=json.load(sys.stdin); sys.exit(0 if d.get("llm",{}).get("ready") else 1)'; then
  echo "OK 設定しました（前の設定は $ENV.bak-$STAMP に残しています）"
  exit 0
fi

echo 'X 起動しないか、AIの設定が読めないので、元の設定に戻します'
journalctl -u kendo-backend -n 15 --no-pager | sed -E 's/(KEY[A-Z_]*=)[^ ]+/\1***/g'
cp -p "$ENV.bak-$STAMP" "$ENV"
systemctl restart kendo-backend
exit 1
