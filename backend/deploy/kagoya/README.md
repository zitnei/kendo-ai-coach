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
- 速さの実測（10秒の動画・100コマ）: m = 115秒 / s = 84秒 / t = 75秒。1分の動画で m は約11分。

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

## コードを更新する

このPCの `backend` の3ファイルを送って再起動する。起動しなければ自動で元に戻す。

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
