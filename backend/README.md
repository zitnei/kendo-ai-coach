# 骨格バックエンド（RTMPose top-down）

動画から人物を検出（YOLOX）し、検出枠ごとに姿勢推定（RTMPose, COCO17）を行い、
タップ指定した剣道選手だけの骨格を返すローカルサーバーです。ID追跡は自前で行い、
審判・背景（素顔の人物）を無視します。ブラウザの MediaPipe より高精度で、GPU（RTX等）があれば高速です。

骨格モデルは **5段階ティア `t`/`s`/`m`/`l`/`x`**（軽量←→高精度）から、アプリの画面で選べます。

## セットアップ（Windows / NVIDIA GPU の例）

```bash
# 1) GPUを使うなら CUDA12版 PyTorch（CUDA/cuDNN の DLL を供給する。main.py が自動で利用）
py -m pip install torch --index-url https://download.pytorch.org/whl/cu121

# 2) rtmlib は --no-deps で（既存の opencv-python と opencv-contrib の重複を避ける）
py -m pip install --no-deps rtmlib

# 3) GPU版 onnxruntime は CUDA12 ビルドに固定する
#    ※ 最新の onnxruntime-gpu(1.27) は CUDA13 要求で torch(cu121) と非互換のため 1.20.1 を使う
py -m pip install onnxruntime-gpu==1.20.1

# 4) 残りの依存
py -m pip install opencv-python numpy tqdm fastapi "uvicorn[standard]" python-multipart
```

- **CPUのみ**で使う場合: 手順1のtorchは不要、手順3を `py -m pip install onnxruntime` に置き換え（動作は低速）。
- まとめて入れる場合は `requirements.txt` のコメントも参照。

## 起動

```bash
cd backend
py -m uvicorn main:app --host 127.0.0.1 --port 8000
```

- **初回起動時に RTMPose/YOLOX の ONNX が自動ダウンロード**されます（`~/.cache/rtmlib/`）。既定ティア `m` と検出器を起動時に読み込みます。
- ティアはアプリの「骨格モデル」で選択（動画アップロード画面）。選択値はリクエストごとに送られ、サーバーは対応モデルを読み込み（初回のみDL）てキャッシュします。
- 既定ティアは環境変数 `POSE_MODEL=t|s|m|l|x` で変更可。デバイスは `POSE_DEVICE=cuda|cpu`（既定 `cuda`、使えなければ自動でCPU）。
- 起動後、フロント（アプリ）が自動でこのサーバーを使います。使えない場合はブラウザ処理に自動フォールバックします（その場合モデル選択は無効）。

## 動作確認

ブラウザで http://127.0.0.1:8000/health を開き `{"ok": true, "engine": "rtmpose", "device": "cuda", ...}` が出ればOK。
`device` が `cuda` ならGPU、`cpu` ならCPUで動作しています。

## モデルティア

| キー | RTMPose モデル | 入力 | 目安 |
|---|---|---|---|
| t | rtmpose-t (body7) | 256×192 | 超軽量・最速 |
| s | rtmpose-s (body7) | 256×192 | 軽量 |
| m | rtmpose-m (body7) | 256×192 | バランス（既定） |
| l | rtmpose-l (body7) | 256×192 | 高精度 |
| x | rtmpose-x (body7) | 384×288 | 最高精度 |

検出器は全ティア共通で YOLOX-m(humanart) を使用。

## API

- `POST /extract` （multipart/form-data）
  - `file`: 動画ファイル
  - `fps`: サンプリングfps（既定10）
  - `max_seconds`: 解析する最大秒数（既定30）
  - `targets`: `[{"x":0.4,"y":0.5}, ...]`（タップ位置・正規化座標。省略時は中央2人を自動選択）
  - `model`: モデルティア `t`/`s`/`m`/`l`/`x`（省略時は既定 `m`）。不正値は既定にフォールバック。
  - 返り値: `{ "frames": [ { ...関節, "poses": [ ... ] }, ... ] }`
- `GET /health` : 稼働状態・エンジン・実デバイス(cuda/cpu)・既定ティア・読み込み済みティアを返す。
- `GET /models` : 選択可能なティア一覧・既定・実デバイスを返す（UIのモデル選択用）。
