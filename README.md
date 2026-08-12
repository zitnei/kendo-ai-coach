# Kendo AI Coach

剣道の動画をアップロードし、AIが「心・技・体」の観点で分析するWebアプリです。

## リポジトリ構成（フロントエンド / バックエンド分離）

```
kendo-ai-coach/
├─ frontend/   … React + Vite アプリ（Base44アプリ本体）
│   ├─ src/            画面・ロジック・UI
│   ├─ public/         静的ファイル（guide.html 等）
│   ├─ index.html
│   ├─ vite.config.js / tailwind.config.js / package.json …
│   └─ vercel.json     フロントの Vercel デプロイ設定
│
├─ backend/    … Python + FastAPI 骨格抽出サーバー（RTMPose, 5段階モデルティア対応）
│   ├─ main.py         /health・/extract エンドポイント
│   ├─ requirements.txt
│   ├─ start.bat       Windows 用起動スクリプト
│   └─ Dockerfile.vercel  バックエンドのコンテナデプロイ用
│
└─ base44/     … Base44 プラットフォーム設定（ルート固定）
    ├─ entities/       データ定義（Analysis, Player 等）
    ├─ functions/      サーバーレス関数（Deno・補助的なAI分析経路）
    └─ config.jsonc    ビルド/配信コマンドは frontend/ を参照
```

- **フロントエンド（`frontend/`）**: 画面・骨格描画・心技体スコアリング。動画はブラウザ内で処理します。分析スコアと選手情報は Base44 にユーザーごとに保存し、動画と骨格フレームは端末内（IndexedDB）に残します（`frontend/src/lib/store.ts` がこの振り分けを担います）。
- **バックエンド（`backend/`）**: YOLOX（人物検出）→ RTMPose（姿勢推定）による高精度な骨格抽出サーバー。t/s/m/l/xの5段階モデルティアから選択可能（既定はGPU環境で `m`）。フロントは `http://127.0.0.1:8000`（環境変数 `VITE_POSE_BACKEND` で変更可）を自動検出し、起動していなければブラウザ内 MediaPipe に自動フォールバックします。両者は REST（`/extract`）で疎結合です。
- **`base44/`**: Base44 のプラットフォーム設定。CLIの都合上ルートに置いたままにし、ビルド/配信は `frontend/` を指すよう設定済みです。

## 主な機能
- 選手プロフィール管理
- 動画アップロード・骨格抽出
- お手本動画登録
- AIによる心技体スコアリング
- 個別練習メニュー生成
- 分析履歴・成長確認
- 管理者ページ（利用状況・ユーザー・分析データの横断確認）

## 起動方法

### フロントエンド

```bash
base44 dev   # リポジトリのルートで実行（Base44のバックエンドとフロントを一緒に起動）
```

分析・選手データは Base44 に保存するため、ログインが必要です。初回は `base44 link` でアプリを
紐付けてください。`frontend/` 単体の `npm run dev` は、`VITE_BASE44_APP_ID` と
`VITE_BASE44_APP_BASE_URL` を `frontend/.env.local` に置いた場合のみ動きます（未設定だと
`/api` がプロキシされず、認証が 404 になります）。

```bash
cd frontend
npm install   # 依存の取得だけなら frontend 単体で可
```

### バックエンド（任意・高精度な骨格抽出を使う場合）

```bash
cd backend
py -m pip install -r requirements.txt
py -m uvicorn main:app --host 127.0.0.1 --port 8000
```

- 初回起動時に RTMPose(YOLOX検出器＋姿勢推定モデル) の重みが自動ダウンロードされます。
- 起動後、フロントが自動でこのサーバーを使います。未起動でもブラウザ処理で動作します。
- GPU(CUDA)が使えればGPUで、無ければ自動でCPUにフォールバックします。詳細は `backend/README.md` を参照してください。

## 管理者ページ（`/admin`）

全ユーザーの利用状況・分析データを横断で確認できます。合い言葉は **Base44 の関数環境変数
`ADMIN_PASSWORD`** に設定してください（クライアントには持たせていません。ビルド後のJSから
読めてしまうためです）。照合と全ユーザー分の読み取りは `base44/functions/adminData` が行います。

管理者から見えるのはスコアと選手情報だけです。動画と骨格フレームは各利用者の端末内にあるため
再生できません。

## 技術スタック
- フロント: React / Vite / Tailwind CSS / Base44 / Recharts / MediaPipe
- バック: Python / FastAPI / RTMPose（rtmlib, YOLOX+RTMPose） / OpenCV
- AI分析: Base44 InvokeLLM（Gemini）

## デプロイ時の注意（重要）

フォルダ分割に伴い、デプロイ設定の更新が必要です。

- **Vercel（フロント）**: プロジェクト設定の **Root Directory** を `frontend` に変更してください（`vercel.json` は `frontend/` 内にあります）。
- **Base44**: `base44/config.jsonc` のビルド/配信コマンドは `frontend/` を参照するよう更新済みです（`npm --prefix frontend ...`）。
- **バックエンド**: `backend/Dockerfile.vercel` で別サービスとしてコンテナデプロイし、フロントの `VITE_POSE_BACKEND` にそのURLを設定してください。VercelはGPU非対応のためCPU推論（約0.8秒/フレーム）となり、Hobbyプランの実行時間制限（〜60秒）で長い動画はタイムアウトする可能性があります。短いクリップ・軽量ティア（既定`s`）向けの構成です。本格利用にはローカルGPU実行、またはGPUが借りられる別ホスト（Fly.io / RunPod / Google Cloud Run 等）への移行を推奨します。

## 注意
骨格抽出は既定でブラウザ内のMediaPipeによる簡易推定です。高精度が必要な場合は `backend/`（RTMPose）を起動してください。5段階のモデルティア（t/s/m/l/x）から精度と速度のバランスを選べます。
