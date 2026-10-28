# 続きのメモ（2026-10-28）正解データ × 答え合わせ

返事はやさしい日本語で。本番は main ブランチ（このメモも main にある）。`wip/2026-08-07-move` は古いので使わない。

## 今日やったこと（main に反映済み・画面は本番に出ている）
- 正解データの判定を変更（`backend/gt_completeness.py` と `frontend/src/lib/labeling.ts` は同じ決まり）
  - 選手の位置: ①②が全コマ付いていれば完成。間合・中心・本人確認の基準は「あると良いもの」（notes）。
  - worklist の無い古いファイルは、動画の最初〜最後まで 5 秒より空いていないかを見る。
- 正解データのページ（`/ground-truth`）: 取り込みはファイルごとに結果を表示、同じ中身は飛ばす、管理者は「全部消してから取り込む」で入れ替え。
- 答え合わせの画面 `/ground-truth/check`（`frontend/src/pages/GroundTruthCheck.tsx`）
  - アプリの骨格（P1・P2）と正解（①②の四角・打突）を動画に重ね、割合・色の帯・まちがえた場面（①②の入れ替わりを区別）を出す。
  - サーバー: 評価のたびに骨格を `EVAL_DIR/<sha>/skeleton_<mode>.json.gz` に保存。管理者だけの
    `GET /gt/videos/{sha}/file`、`GET /gt/videos/{sha}/skeleton?mode=auto`、`POST /gt/videos/{sha}/evaluate`。

## まだ終わっていないこと
1. **サーバーの更新**: ユーザーが PowerShell（DX16B ユーザー）で `backend/deploy/kagoya/update_vps.ps1` を動かす。AIは本番デプロイを止められている。
2. **本番に正解データを入れる**: 管理者でログイン →「正解データ」→「今ある正解データを全部消してから取り込む」にチェック → 下のJSONを選ぶ。
3. **評価動画を入れて答え合わせ**: 動画1・3・4・5・6を「評価動画を追加」→ 分析が終わったら `/ground-truth/check`。
4. 動画5の位置は 1:10 以降が未入力（麦田さんに続きを依頼）。
5. 精度を上げる作業: いちばん多いまちがいは **①②の番号が途中で入れ替わる（乗り移り）**。次は打突の出しすぎ（本物より何倍も多く出る）。

## 前の版のアプリでの採点（手元の古い骨格 C:/kendo-temp/frames）
| 動画 | ①/② 正しく追えた | 打突 見つけた | アプリの打突が本物 |
|---|---|---|---|
| 1 | 56% / 51%（まちがい31件中30件が①②の入れ替わり） | 17/39 | 17/149 |
| 3 | 約36% | 1/32 | 1/27 |
| 4 | 約47% | 12/29 | 12/97 |
| 5 | 約59% | — | — |
| 6 | 約50% | — | — |
いまの版のアプリでの採点は、会社のPCで実行中だった（結果は下に追記するか、評価動画を入れて本番で見る）。

## 材料の場所（Google Drive）
- 正解データ（スタッフ作成）フォルダ id `1wHNiMPjKfxNkG9Z_CJ1qaXjsmdfsCwVv`
  - 動画1_位置 `1pJMq6AbQfc2gxwUyGbK2dTM1WHb5cOtm` / 動画1_打突 `1U7k8q_JnfdZzxfsXKx55ddwT8rcRhRy8`
  - 動画3_位置 `1ciPCvKo1SLspgQtcT2XAAOgbbG3VcX6J` / 動画3_打突 `1KrWzQT8xOrgo4LQxVIyUJ5_V6eaTCZQ_`
  - 動画4_位置 `11qg5TITQaXy-u0PSl6K2wtYl085iEuyF` / 動画4_打突 `1e_yhpdABw7Xs1-ECJuRd9Vjm3Avmnapx`
  - 動画5_位置 `1CTl9AoCaMDvQQeuSAs-WlHgoJ3omV71t`
  - 動画6_位置 `1LDzt4dk6gSpV_Ky-5BbRG-qoG_oMyHEZ`（同じ名前がもう1つあるが中身は同じ）
- 動画と骨格: 動画1 `03323a58-….mp4` id `1gWZu66wQXg4sNlz3EpVc0vcpClfBOo3i`、動画6 `video_627397128242856170-Vzq01Qw5.MP4` id `1vWX8VNOGQc2Mihp9PzXBie5HSyJLUFUb`（ほかの動画も同じ名前で Drive 検索すると出る）
- 動画名と番号: 1=`03323a58-f721-46d4-b8b8-55a284a76c61` 3=`6b09e9c3-70d1-467c-a1ff-c2d31c4bb38e` 4=`929741f2-fa56-4ab4-bca2-24b587d51103` 5=`b27f26e5-1890-44b1-aba4-895401188a08` 6=`video_627397128242856170-Vzq01Qw5`

## 手元で採点するとき
- いまのアプリで分析して採点: `backend/` で `gt_eval.run_evaluation(動画パス, {"positions":…, "strikes":…}, "auto")`（rtmlib のモデルを初回に取ってくる）。
- 古い骨格ファイルは `source_time_sec` が無いので、`i / pose_fps` を入れてから `score_tracking`。
- 画面での確認は `/ground-truth/check` の「このPCのファイルで見る」（動画・骨格JSON・正解JSON）。
