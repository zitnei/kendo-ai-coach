# 選手の見た目を覚えて追う骨格追跡（player_reid）設計

2026-11-16 作成。ユーザーの依頼「知らない動画でも骨格を90%正しく出す」に対する本番化の設計。

## 背景（手元の実験で分かったこと）

- 人の検出（YOLOX＋RTMPose）は正解の選手の97%を検出できている。失っているのは「誰が選手か」を選ぶ段階。
  今の本番（tracking.py の global_pair）は、顔の肌色・胴の暗さによる「面」判定で19%、
  「手前の大きい2人」寄りの2人組選びで26%、試合区間の切り出しで9%を失う。
- 新方式（手元の試作 `C:/kendo-temp/player_ai/tools/gt_reid.py`）:
  1. 出発点のコマで選手2人を決める（自動の提案 → 人が確かめる）
  2. 出発点の前後2秒を位置だけで追い、「その2人＝選手」「離れた人＝それ以外」として、
     その動画だけの見分け方（体の見た目の特徴 → ロジスティック回帰）を作る
  3. 1人ずつ、動画全体を Viterbi で一度に選ぶ（見た目が選手らしい・無理なく動く。いなければ「出さない」）
  4. 自信の高いコマで覚え直して、もう一度（×2回）
  - 正解6本（重なりの場面を除く）で 正しい選手87%・別の人5%（今の本番は 正37%・別35%）
  - 知らない動画: 出発点が正しければ約82〜90%。自動の出発点は、遠いカメラ・人が多い会場で外れることがある
    → アップロード後に「この2人で合っていますか？」と1回確かめる

## 本番の構成

### サーバー（backend）

新しいファイル `backend/player_reid.py`（numpy・opencv・onnxruntime だけを使う。VPS に torch と scikit-learn は無い）。

部品（`backend/models/reid/` に置く。git には入れず、update_vps.ps1 で送る）:
- `r18_trunk.onnx`: ResNet18（ImageNet）の特徴マップ。入力 `x` (n,H,W,3) float32 の BGR 0〜255、出力 `fmap` (n,512,h,w)。H,W は可変
- `men_lr.npz`: `w` (512,) float32, `b` float32。面をかぶっている確率 = sigmoid(feat·w + b)

関数:

1. `body_features(frame, dets, sess)`:
   - 各検出の bbox（正規化 xyxy）で切り抜き（画面内に切り詰め、最小2px）、128x256（幅x高さ）に resize
   - 32人ずつ ONNX に通す → fmap (n,512,8,4) → 上4行の平均 top、下4行の平均 bot → それぞれ L2 正規化して連結（1024）
   - float16 で返す。手元の試作（emb_all.py r18）と同じ値になること
   - 速さのため、h < 0.05 の検出は計算しない（特徴は0、選手候補から外す）
2. `head_men_prob(frame, dets, sess, w, b)`:
   - 頭の位置 = 鼻（joints.nose）、無ければ (bbox中央x, bbox上 + 0.08h)
   - 半径 s = max(8, int(0.13 * h * 画面高さ)) の正方形を、114 の灰色で外側を埋めて切り抜き → 96x96 → 160x160（線形）
   - ONNX → fmap 全体の平均 (512) → sigmoid(·w + b)
   - 出発点の提案にだけ使うので、10コマに1コマ・h ≥ 0.08 の人だけ計算すればよい
3. `propose_seed(per_frame, men)`: 手元の試作 gt_reid.py の `auto` と同じ
   - 各コマで 面の確率 ≥ 0.7 の人を確率順に最大4人、その中の2人組で
     `tracking._valid_pair(a, b)` が真、2人の中心距離 ≥ 0.5 × max(h)
   - 点数 = p_a + p_b − （ほかの面らしい人の最大の確率）+ 0.5 × min(h)/max(h)
   - いちばん点数の高いコマと2人を返す。無ければ、今の本番の追跡（run_tracking → select_player_pair → emit_frames）で
     2人とも出ているコマのうち、2人が離れている最初のコマを使う。それも無ければ None
4. `learn(per_frame, feats, seed_frame, seed_idx)`: gt_reid.py の `learn_players`（span=20、0.3h 以内を位置で追う、
   2人が同じ人に重なったら止める、0.5h より離れた人を「それ以外」）
5. ロジスティック回帰（scikit-learn の代わり）: L2（C=1.0 相当）・class_weight="balanced" 相当の重み付きで、
   numpy のニュートン法か L-BFGS 風の勾配法で解く。特徴1024次元・例は数百〜数千
6. `viterbi(...)`: gt_reid.py の `viterbi` と同じ費用。設定は手元で一番良かったもの:
   `sim0=0.5, wa=10, wm=1, step_max=1.2, size=(0.6,1.6), enter=2, rounds=2, self=2`
   - 遷移の二重ループは numpy でまとめて計算（Python の二重ループだと VPS で遅すぎる）
   - 1人目を選んだら、そのコマで選んだ人を2人目では使えない（banned）。2人目→1人目の順にもう一度（rounds=2）
7. `more_examples`: gt_reid.py と同じ（5コマおき・自信0.8以上）。覚え直し×2
8. `track(per_frame, feats, seed_frame, seed_idx)` → 出力は今の本番と同じ形のフレーム列
   `{"poses": [選手①の関節 or None, 選手②の関節 or None], "status": ["tracked"/"undetected", ...]}`。
   ①＝出発点で左にいる人、②＝右にいる人。

### `_process_video` への組み込み（backend/main.py）

- 検出ループ（946行あたり）で、各コマの det を作った直後に `body_features` を計算して `det[i]["feat"]` に入れる
  （動画を読み直さない）。`head_men_prob` は10コマに1コマだけ
- `tgts`（タップ指定）が無いとき:
  1. `propose_seed` → `track` で frames_out を作る（成功したらこれを使う）
  2. 例外・出発点なし・部品が無いときは、今までの処理（run_tracking 以降）にそのまま戻す
- 結果に `reid` を足す:
  ```
  "reid": {
    "token": "<再追跡用のキー>",
    "seed_frame": 123, "seed_time": 12.3,
    "chosen": [i, j],                        # AI が選んだ2人（①, ②）
    "candidates": [{"idx": k, "bbox": [x1,y1,x2,y2]}, ...]   # そのコマの人（h ≥ 0.05）
  }
  ```
- 再追跡用に、per_frame から追跡に要る分（joints, cx, cy, h, bbox, feat）と fps・sampled_times を
  `KENDO_REID_CACHE`（既定 `/root/kendo-data/reid_cache`）に保存する（np.savez_compressed＋json）。
  24時間より古いものは保存のたびに消す。トークンは uuid4 hex
- stabilize（重なりを消す・短い抜けを埋める）と source_time_sec の付与は今までどおり後段で行う

### 新しい窓口 `POST /retrack`

- 入力（JSON）: `{"token": "...", "frame": 123, "idx": [i, j]}`
- キャッシュを読み、その出発点で `track` → stabilize → source_time_sec を付けて
  `{"frames": [...], "pose_fps": fps, "diagnostics": {"tracking": {"mode": "player_reid", ...}}}` を返す
- トークンが無い・古い → 404。idx が範囲外・同じ → 400

### 画面（frontend）— Claude が担当

- 骨格の取り出し（extractPose）の結果に `reid` があれば、分析の前に「この2人で合っていますか？」を出す
  - 動画のそのコマを表示し、候補の人の枠を薄く、AI の2人を ①赤・②青で示す
  - ［はい］→ そのまま分析へ
  - ［違う］→ 正しい人を2人押す（1人目＝①、2人目＝②）→［この2人で決定］→ `/retrack` → 骨格を差し替えて分析へ
- `reid` が無い（古いサーバー・失敗）ときは、今までどおり何も聞かない

## 完成条件

- 手元の採点（Claude が実施。正解6本、重なりを除く）で、本番の新方式が試作と同じくらい（正しい選手 ≥ 85%、別の人 ≤ 7%）
- VPS で 1分の動画の処理時間が、今より +2分以内
- 例外のときは今までの処理に戻り、アップロードが失敗しない
- backend のテスト（合成データ）: ロジスティック回帰が scikit-learn と同じ向きの答えを出す、Viterbi が明らかな正解の並びを選ぶ、
  `/retrack` の入力チェック
