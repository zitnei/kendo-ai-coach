# 設計: 正解データが入ったら自動で学ぶ（採点 → 調整 → 本番テスト → 採用）

## 目的（ユーザー 2026-10-27）
「正解データを入れたら、ちゃんとAIが学習するようにして」。2選手の骨格分析を、知らない動画でも限りなく99%へ。
ユーザー判断: 正解を付けた動画は**サーバーに置く（管理者だけ・学習用）**。保護者の同意が取れた動画だけ。

## 前提（今あるもの）
- 正解: `backend/ground_truth.py`（gt_labels: positions/strikes/tracking、manifest.sha256 で動画を束ねる）。staff/admin が「アプリに送る」。
- 採点: `frontend/src/lib/gtScore.ts`（追跡: 正しい人/乗り移り/出ていない/入れ替わり、打突: precision/recall）。ブラウザのみ。
- 追跡: `backend/main.py _process_video`（タップあり=tap_targets 経路／なし=tracking.py の自動）→ `stabilize.py`。
- 打突検出: `frontend/src/lib/matchAnalysis.ts`（STRIKE_TUNING のしきい値）。調整の道具 `frontend/scripts/tune_strikes.mjs`（esbuild で TS を束ねて node で実行）。
- 候補（全員の骨格）: `backend/tools/export_candidates.py`（ローカル用）。
- 背景処理: `/jobs` はメモリ上だけ（再起動で消える）。
- 設計書: docs/design/ground-truth-pipeline.md（第3・第4段階がこの文書）。

## 作るもの

### 1. 学習用の動画置き場（管理者だけ）
- `POST /api/gt/videos`（require_admin, multipart）: 動画＋「保護者の同意を確認した」チェック（必須）＋会場名・撮影日（まとまり=group）。サーバーで SHA-256 を計算。保存先 `/root/kendo-eval/<sha256>/video.<ext>`（Web に公開しない、パーミッション 600）。
- `GET /api/gt/videos`（一覧: sha, 名前, 大きさ, 長さ, group, 同意, 正解の件数, 処理の状態, holdout かどうか）、`DELETE /api/gt/videos/{sha}`（動画・候補・結果を全部消す）。
- 上限: 1本 2GB、合計 50GB（超えたら受け付けない）。保存期限: 既定 1年（設定で変更）。毎日のDBバックアップには動画を含めない。
- 正解の manifest.sha256 と一致する動画だけが学習に使われる（一致しない正解は「動画待ち」と表示）。

### 2. 候補の取り出し（動画1本につき1回）
- 永続ジョブ表 `gt_jobs(id, kind, sha256, status, progress, created, started, finished, error, result_path)`（SQLite）。サーバー起動時に running→queued に戻す。
- 1つずつ処理する背景スレッド。**通常の利用者の解析（/jobs, /extract）が動いている間は待つ**（優先度を下げる）。
- 候補取り出し: 固定 fps（例 10）で全コマの全員の骨格・箱・見た目の特徴を保存（export_candidates 相当を本番の main.py のモデル・前処理で）。`/root/kendo-eval/<sha>/candidates.json.gz`。これがあれば追跡だけの再計算は速い。

### 3. 採点（run）
- 追跡を候補から再現する関数を main.py/tracking.py から切り出す（今の _process_video と**同じ結果**になることをテストで確かめる）。
- 二本立て: `auto`（タップなし）と `tap`（正解で最初に「①②とも visible・clinch でない」コマの枠中心をタップとして与える）。
- 追跡の採点を Python で（gtScore.ts と同じ決まり。両者が同じ数字になるテストを付ける）。
- 打突の採点: サーバーに node を入れ、`matchAnalysis.ts`＋`gtScore.ts` を esbuild で束ねたスクリプトで frames と strikes 正解を比べる（ブラウザと同じコード）。
- 結果を `gt_runs(id, config_version, sha256, mode, metrics_json, created)` に保存。

### 4. 調整（学習）
- 調整する値（パラメータ）を1か所にまとめる: 追跡（tracking.py / main.py タップ経路の定数: 再捕捉の半径、大きさの比の許容、見た目の重み、入れ替わりの余裕 LABEL_SWAP_MARGIN など）と打突（STRIKE_TUNING）。`analysis_config` 表に版ごとに JSON で保存。**本番が使う「採用中の版」**を1つ持つ。
- 本番は採用中の版を読む: backend は起動時と変更時に読み込み、frontend は `GET /api/analysis-config`（ログイン不要でよい・数値だけ）で STRIKE_TUNING を受け取る（取れなければ今の既定値）。
- 学習の進め方: 学習用（train）の動画だけでランダム探索＋細かい探索（例 200 通り）。目的: 追跡は ①②の「正しい人に付いている割合」（auto と tap の平均）、打突は precision を第一・次に F1。
- **本番テスト（holdout）**: 動画の group（会場＋撮影日）単位で約 25% を固定で holdout にする（group 名のハッシュで決める）。holdout は調整に使わない。
- 結果は「提案」として保存: 学習前/学習後 × train/holdout × auto/tap の数字。**holdout で良くなり、どの指標も 1 ポイント以上悪くならないときだけ「採用できます」**。

### 5. 自動で回す
- 正解が届いた・動画が上がった → 自動で 候補取り出し → 採点（今の版） → 学習 → 提案、まで進む（重複は1つにまとめる。夜間や空いている時に）。
- **採用は管理者がボタンで決める**（勝手に本番を変えない）。採用後に戻すボタン（元の版へ）。採用・戻しは記録に残す。

### 6. 画面（/ground-truth を作りかえ・管理者）
- 上: 全体の数字（holdout の追跡%・打突の正しさ）と、目標 99% までのバー、版ごとの推移。
- 動画の一覧: 名前・会場・同意・正解の種類と人数・状態（動画待ち/候補取り出し中/採点済み）・追跡%・打突、holdout の印。
- 「学習の提案」: 学習前→後の比較表（train/holdout、auto/tap）、「採用する」「見送る」。採用中の版と「元に戻す」。
- 動画を上げる欄（同意のチェック必須、会場・撮影日）。
- スタッフには今どおり自分の送った正解の一覧だけ。

## やらないこと（今回）
- ニューラルネットの学習（再識別・打突の見分け）。データが動画100本以上になってから別に設計。
- 学生や外部へ動画を渡すこと。

## Codex レビュー（2026-10-27）を受けて決めたこと（上と違うところはこちらが優先）
- VPS 実測: 空き 544GB、node v22 あり、4コア、メモリ 3.8GB（余裕少ない）。→ 背景処理は同時1件・利用者の解析中は待つ・メモリを見て待つ。
- **段階A（今回出す）= 動画を上げると、自動で「今の本番の実力」を測る**
  1. 動画置き場（admin のみ。同意チェック必須・会場/撮影日=group・SHA-256・非公開ディレクトリ・ランダム名・0600・MIME/デコード検査・2GB/本、合計上限とディスク残量チェック・期限削除・監査ログ・実パスを返さない）。
  2. 永続ジョブ（SQLite gt_jobs、単一 worker スレッド、再起動で running→queued、利用者の /jobs・/extract 実行中は待つ）。
  3. 評価は**本番と同じ処理をそのまま再実行**（候補キャッシュでの近似はしない）: `auto`（タップなし）と `tap`（正解の最初の「①②とも visible・clinch でない」コマの枠中心をタップに。そのコマの時刻より前は採点しない）。本番の _process_video を関数として呼ぶ（必要なら小さく切り出すだけ、結果は変えない）。
  4. 出力 frames に**各コマの元動画の秒（PTS 由来 or idx/vfps）**を必ず入れ、採点は正解の currentTime 秒と最近傍で対応（±半コマ以内）。
  5. 採点: 追跡は Python で（gtScore.ts と同じ決まり。同じ入力で同じ数字になるテストを付ける）。打突は node で TS（matchAnalysis＋gtScore）を esbuild で固定 bundle にしてサーバーで実行（ブラウザと同じコード）。
  6. 結果を gt_runs（config 版・git ハッシュ・モデル・スキーマ版・mode・metrics）に保存。ボードに表示。
- **段階B（次）**: 候補キャッシュ（完全メタデータ＋PTS、同一入力で再追跡が一致するテスト）。
- **段階C**: 調整は少数パラメータだけ（追跡: tap 半径・大きさ比・見た目の重み・入れ替わり余裕／打突: STRIKE_TUNING 4値＋oppStill/oppRetreat）。**最低データ条件**（group 8以上・holdout 2 group以上・review 済み打突 50件以上・各 group 約80点の位置・3〜5本は二重ラベル）を満たすまで提案しない。信頼区間と悪化禁止。
- **段階D**: 版の固定（解析ごとに config/model/git/schema 版を保存し、過去の結果は変えない）、採用・戻し（新しい解析にだけ効く）。自動起動は最後。

## 完成の条件
- C1 管理者が同意チェック付きで動画を上げると、自動で候補→採点まで進み、ボードに追跡%（auto/tap）と打突の数字が出る。
- C2 正解を増やすと自動で学習の提案ができ、holdout で良くなったときだけ「採用できます」になる。採用すると本番の解析（アップロード）が新しい値で動く。戻せる。
- C3 候補から再現した追跡が、今の _process_video と同じ結果になる（テスト）。Python と TS の採点が同じ数字になる（テスト）。
- C4 サーバー再起動でもジョブが消えない。普通の利用者の解析を遅くしない。
- C5 動画は管理者以外は見られない・消せる・上限と期限がある。
- C6 tsc・build・py_compile・テストが通る。update_vps.ps1 の転送対象を更新。VPS に node が要るなら、入れる手順を書く。

## 触るファイル（予定）
- backend: ground_truth.py（動画・ジョブ・提案・採用のルート）, 新 gt_worker.py（背景ジョブ）, 新 gt_eval.py（候補取り出し・追跡再現・採点）, 新 analysis_config.py, main.py / tracking.py（定数を設定から読む・追跡を関数に切り出す）, deploy/kagoya/update_vps.ps1, tests
- frontend: pages/GroundTruth.tsx, lib/matchAnalysis.ts（STRIKE_TUNING を設定から）, lib/analysisConfig.ts（新）, scripts/（サーバー用の打突採点の束ね）
