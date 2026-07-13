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
├─ backend/    … Python + FastAPI 骨格抽出サーバー（YOLOv8-pose）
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

- **フロントエンド（`frontend/`）**: 画面・骨格描画・心技体スコアリング。動画はブラウザ内で処理し、結果は localStorage / IndexedDB に保存します。
- **バックエンド（`backend/`）**: 高精度な骨格抽出サーバー。フロントは `http://127.0.0.1:8000`（環境変数 `VITE_POSE_BACKEND` で変更可）を自動検出し、起動していなければブラウザ内 MediaPipe に自動フォールバックします。両者は REST（`/extract`）で疎結合です。
- **`base44/`**: Base44 のプラットフォーム設定。CLIの都合上ルートに置いたままにし、ビルド/配信は `frontend/` を指すよう設定済みです。

## 主な機能
- 選手プロフィール管理
- 動画アップロード・骨格抽出
- お手本動画登録
- AIによる心技体スコアリング
- 個別練習メニュー生成
- 分析履歴・成長確認

## 起動方法

### フロントエンド

```bash
cd frontend
npm install
npm run dev
```

### バックエンド（任意・高精度な骨格抽出を使う場合）

```bash
cd backend
py -m pip install -r requirements.txt
py -m uvicorn main:app --host 127.0.0.1 --port 8000
```

- 初回起動時に YOLOv8 の重みが自動ダウンロードされます。
- 起動後、フロントが自動でこのサーバーを使います。未起動でもブラウザ処理で動作します。

## 技術スタック
- フロント: React / Vite / Tailwind CSS / Base44 / Recharts / MediaPipe
- バック: Python / FastAPI / YOLOv8-pose / OpenCV
- AI分析: Base44 InvokeLLM（Gemini）

## デプロイ時の注意（重要）

フォルダ分割に伴い、デプロイ設定の更新が必要です。

- **Vercel（フロント）**: プロジェクト設定の **Root Directory** を `frontend` に変更してください（`vercel.json` は `frontend/` 内にあります）。
- **Base44**: `base44/config.jsonc` のビルド/配信コマンドは `frontend/` を参照するよう更新済みです（`npm --prefix frontend ...`）。
- **バックエンド**: `backend/Dockerfile.vercel` で別サービスとしてコンテナデプロイし、フロントの `VITE_POSE_BACKEND` にそのURLを設定してください。

## 注意
骨格抽出はMVP段階では簡易推定です。高精度が必要な場合は `backend/`（YOLOv8-pose）を起動してください。
