# 骨格サーバーの常時起動（KAGOYA CLOUD VPS）

2026-09-14 時点の構成。公開アプリ（Vercel）は、このPCで骨格サーバーを動かしていなければ、ここを使う。

## 全体

```
公開アプリ（https://kendo-ai-coach.vercel.app）
   │  https
   ▼
nginx（443） server_name 133-18-141-81.sslip.io   … /etc/nginx/sites-available/kendo-pose
   │  証明書: Let's Encrypt（certbot が自動更新）
   ▼
kendo-backend.service（127.0.0.1:8000・常時起動）  … /etc/systemd/system/kendo-backend.service
   コード: /root/kendo-ai-coach/backend（main.py / tracking.py / shinai_detect.py）
   設定:   /etc/kendo-backend.env
```

- 同じ VPS で、ゲームのサイト（`zintei.duckdns.org` → 8080 の node）も動いている。**そちらの設定には触らない。**
- GPU は無い（CPU 4コア・メモリ 4GB）。モデルは **m に固定**（`frontend/src/lib/poseBackend.ts` の `REMOTE_TIER`）。
- 速さの実測（10秒の動画・100コマ・m）: **約57秒**（HTTPS経由・アップロード込みで59秒）。1分の動画で約6分。
  - 時間の96%は AI の計算（人物検出 43% ・ 骨格 53%）。動画の読み込みや追跡は合わせて約1%。
  - 以前は115〜117秒だった。ONNX Runtime の「スピン待ち」を切って2倍にした（`main.py` の `ORT_ALLOW_SPINNING`）。
    検出と骨格を1コマごとに交互に呼ぶため、片方の空回りがもう片方とCPUを取り合っていた。
    関節の位置は変更前と完全に同じ（247点すべて差0・検出人数も同じ1894人）。戻すときは `/etc/kendo-backend.env` に `KENDO_ORT_SPIN=1`。
  - さらに OpenVINO（Intel CPU 向けの計算方式）にすると約44秒。ただし関節位置が最大0.43画素ずれるので未採用（`/root/ov-test` で実験のみ）。

| 項目 | 値 |
|---|---|
| 外から確認 | `https://133-18-141-81.sslip.io/health` |
| 使ってよいサイト（CORS） | `ALLOWED_ORIGINS`（`/etc/kendo-backend.env`）。公開アプリと localhost:5173 だけ |
| 1つのIPから同時に流せる数 | 3（nginx の `limit_conn`） |

## 入り方（SSH）

| PC | ポート | 認証 |
|---|---|---|
| DX13 | 22 | 鍵（RSA） |
| DX16 | 2222 | 鍵 `%USERPROFILE%\.ssh\kendo_vps`（ED25519） |

- root はパスワードでは入れない（`PermitRootLogin without-password`）。
- 接続元 IP は KAGOYA の「セキュリティ」で絞っている。KAGOYA の画面では **同じポートは1行しか登録できない** ので、PC ごとにポートを分けている。
- 2222 番は `/etc/ssh/sshd_config.d/p.conf`（`Port 22` と `Port 2222`）。

```
ssh -i %USERPROFILE%\.ssh\kendo_vps -p 2222 root@133.18.141.81
```

## AIコメントの設定（APIキー）

AIコーチのコメントは、このサーバーが作る。キーはここにだけ置く（アプリ側には置かない）。
無料枠のAIを何社か並べておくと、上限に当たったとき自動で次のAIに切り替わる。

**いちばん簡単な方法**: このPCで `backend\deploy\kagoya\VPSにAIキーを設定.bat` をダブルクリックし、
キーを貼るだけ。キーが使えるかの確認 → 最新コードの送信 → キーの設定と再起動 → 公開URLからの試験まで、
全部自動でやる。キーは画面にも、このPCにも残らない。キーを変えたいときも、これをもう一度実行する。

手で書く場合は、`/etc/kendo-backend.env` に足す:

```
KENDO_LLM_PROVIDERS=gemini,groq,cerebras,openrouter
KENDO_LLM_KEY_GEMINI=（https://aistudio.google.com/apikey で取る）
KENDO_LLM_KEY_GROQ=（https://console.groq.com/keys）
KENDO_LLM_KEY_CEREBRAS=（https://cloud.cerebras.ai）
KENDO_LLM_KEY_OPENROUTER=（https://openrouter.ai/keys）
```

書いたら `systemctl restart kendo-backend`。
確認は `curl -s https://133-18-141-81.sslip.io/health` の `llm` の欄。
`ready: true` のAIが使われ、`resting_seconds` が入っているAIは上限で休み中。

キーを1つも入れなければ、AIコメントは出ず、アプリの決まった文章がそのまま出る（画面は止まらない）。

## コードを更新する

このPCの `backend` のファイル（main.py・tracking.py・shinai_detect.py・llm_comment.py・prompts/）を
送って再起動する。起動しなければ自動で元に戻す。

```
backend\deploy\kagoya\update_vps.bat
```

## 困ったとき

```
systemctl status kendo-backend          # 動いているか
journalctl -u kendo-backend -n 50       # 直近のログ
ss -ltnp | grep -E ':(80|443|8000|8080) '  # どのポートを何が使っているか
nginx -t                                 # nginx の設定が正しいか
```

## 2026-09-14 に変えたもの（戻すとき用）

- nginx の設定を丸ごと控えた: `/root/nginx-backup-20260914.tgz`
- nginx に `kendo-pose` のサイトを足した（ゲームのサイトとは別の名前）
- `133-18-141-81.sslip.io` の証明書を取った
- `/etc/kendo-backend.env` に `ALLOWED_ORIGINS` を足した（元: `backend/_bak-20260914/kendo-backend.env`）
- 骨格サーバーのコードを 8/17 版から最新に更新した（元: `backend/_bak-20260914/`）
- root の鍵ファイルで2つの鍵が同じ行にくっついていたのを直した（元: `/root/.ssh/authorized_keys.bak-kendo`）
