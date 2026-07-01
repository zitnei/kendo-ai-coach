# 骨格バックエンド（YOLOv8-pose + ByteTrack）

動画から人物を検出・ID追跡し、タップ指定した剣道選手だけの骨格を返すローカルサーバーです。
ブラウザの MediaPipe より高精度で、審判・背景を無視できます。GPU（RTX等）があれば高速です。

## セットアップ

```bash
# GPU（NVIDIA）を使う場合は先に CUDA 版 PyTorch を入れる
py -m pip install torch torchvision --index-url https://download.pytorch.org/whl/cu121

# 依存関係
py -m pip install ultralytics fastapi "uvicorn[standard]" opencv-python python-multipart
```

## 起動

```bash
cd pose_backend
py -m uvicorn main:app --host 127.0.0.1 --port 8000
```

- 初回起動時に YOLOv8 の重みが自動ダウンロードされます。
- 精度重視は `yolov8m-pose.pt`（既定）、速度重視は環境変数で `POSE_MODEL=yolov8n-pose.pt`。
- 起動後、フロント（アプリ）が自動でこのサーバーを使います。使えない場合はブラウザ処理に自動フォールバックします。

## 動作確認

ブラウザで http://127.0.0.1:8000/health を開き `{"ok": true, ...}` が出ればOK。

## API

- `POST /extract` （multipart/form-data）
  - `file`: 動画ファイル
  - `fps`: サンプリングfps（既定10）
  - `max_seconds`: 解析する最大秒数（既定30）
  - `targets`: `[{"x":0.4,"y":0.5}, ...]`（タップ位置・正規化座標。省略時は中央2人を自動選択）
  - 返り値: `{ "frames": [ { ...関節, "poses": [ ... ] }, ... ] }`
