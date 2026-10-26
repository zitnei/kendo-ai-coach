# 設計: 分析一覧に「選手ごとの心技体」と「骨格分析」を並べる

## 目的（ユーザーの要望 2026-10-26）
「選手管理でできた結果（心技体の結果・骨格分析の結果）を分析一覧に入れてほしい。新しくしてほしい」。
今の分析一覧は動画の骨格分析だけで、選手ごとの心技体（カルテ）は選手管理 → 「心技体の結果」からしか見られない。

## 今のしくみ（調べた事実）
- `pages/AnalysisList.tsx`（333行）: `listAnalyses()`（lib/store.ts）を読み、年代タブ（age_category）で絞って一覧。
- 骨格分析の保存: `pages/VideoUpload.tsx:220` `createAnalysis({... title: '名前｜動画名', score_details.playerName ...})`。**`player_id` を送っていない**（サーバーでは NULL）。選手は title の「名前｜」と `score_details.playerName` でしか分からない。
  - そのため、管理者・スタッフが選手管理からアップロードした分析は `family_id` も NULL になり、その選手の親・子・担当スタッフには見えない（backend/accounts.py `_analysis_where`）。
- `lib/intakePlayers.ts` `prepareUploadFor(name, ip)`: 名前を sessionStorage に入れるだけ（選手の id は持たない）。
- 心技体のまとめ: `lib/karteData.ts` `loadKarte(name)`（listAnalyses と intake を毎回読む）、`isPlayersAnalysis(a, name)`、`karteShinGiTai(d, latestTech)`。画面は `pages/Karte.tsx`（/karte?name=）。
- 本番サーバーの analyses は 2026-10-26 時点で1件だけ（10/20）。それ以前の分析は、各端末の localStorage（`kendo_local_analyses`）に残っている可能性がある（lib/migrate.ts がログイン時に移す）。

## 変えること
1. **分析一覧の上に「選手ごとの心技体」**
   - 見える選手（`listPlayers()`）ごとに1枚のカード: 名前、心（%）、技（最新の骨格分析の点）、体（点・評価）、総合、最後に更新した日、骨格分析の件数。押すと `/karte?name=...`。
   - データは1回ずつだけ取る: `listPlayers()`・`fetchIntakePlayers()`・`listAnalyses()` を並列で1回 → 選手ごとに `findIntake` / `isPlayersAnalysis` / `karteShinGiTai`（または同じ計算）で組み立てる。`loadKarte` を人数分呼ばない。
   - カードは選手管理と同じ横スライド（`components/kendo/PlayerSlider.tsx`）で並べる。
   - サンプル選手（名前が「（例）」で終わる）は後ろに回す、または「サンプルも表示」で切りかえ（今の選手管理の分け方に合わせる）。
   - 心・体が未回答なら「未回答」、骨格分析がまだなら「未分析」と出す。
2. **下に「動画の骨格分析」**（今の一覧）
   - 「選手」で絞りこむ選択を足す（全員／選手ごと）。各行に選手名を出す（title の「名前｜」か score_details.playerName）。
   - 年代タブなど今の機能はそのまま。
3. **これからの骨格分析に `player_id` を付ける**
   - `prepareUploadFor` に選手の id も渡して sessionStorage に入れる（Players.tsx・Karte.tsx の呼び出し元も）。
   - `VideoUpload.tsx` の `createAnalysis` に `player_id` を足す（ある時だけ）。
   - サーバー（accounts.py `POST /analyses`）は `player_id` を受け取る。**その選手がログイン中の人に見える選手かを確かめ**、見えない id なら無視する（または 403）。可能なら、その選手の `family_id` を分析にも入れて、親・子にも見えるようにする。
4. 見た目は今のアプリ（和の落ち着いた色・カード）に合わせ、こどもモードの CSS でも崩れないこと。

## Codex レビュー（2026-10-26）を受けて決めたこと（上と違うところはこちらが優先）
- サーバーの `POST /analyses` は既に `player_id` を受け取り、見える選手か確かめ、`family_id` も写している（accounts.py:754）。サーバー側の追加は不要。
- **PUT では `player_id` を変えない**（受け取っても無視。列と JSON がずれないように、`player_id` を JSON から外す扱いにそろえる。ただし `_row_out` が列の `player_id` を返していることを確かめてから）。
- `prepareUploadFor(name, ip, playerId?)`、sessionStorage の値は `{id, name}`（古い形＝名前だけの文字列も読めるように）。Players.tsx・Karte.tsx が id を渡し、VideoUpload が `player_id` を付けて保存。
- 選手と分析の結びつけ: **まず `analysis.player_id === player.id`、無いときだけ名前**（今の isPlayersAnalysis）で。分析は1回だけ id と名前で索引を作る（人数×件数の総当たりにしない）。
- karteData.ts に「取得済みの intake と analyses から1人分の KarteData を作る」純粋な関数を出し、`loadKarte` と分析一覧の両方で使う。**技は Karte と同じ決まり**（Karte の初期の期間の決め方を共通にして、その期間の最新）。総合も Karte と同じ計算（karteShinGiTai）。
- `/karte` は `?player_id=` も受け取る（そこから今の名前を引く）。今の `?name=` もそのまま使える。分析一覧のカードは player_id 付きで開く。
- サンプル（デモ id、または名前が「（例）」で終わる）は選手管理と同じ分け方で、別の「サンプル」欄に。サーバーが0件のときはデモが返る作り（store.ts:58）なので、その時は「サンプル」として出る。
- 下の一覧の「選手」絞りこみは、履歴・最新のまとめ・推移グラフのすべてにかかり、年代タブとは両方の条件（AND）。
- 取得件数の上限（store.ts の 500）はそのまま。超えたら注意を出す程度でよい。

## 完成の条件
- C1 管理者で分析一覧を開くと、上に選手ごとの心技体カードが横スライドで出る。押すとその人の心技体の結果（/karte）へ。
- C2 心・体・技の数字が、同じ選手の /karte と一致する。
- C3 下の骨格分析の一覧で選手を選ぶと、その人の分析だけになる。
- C4 選手管理 → アップロード → 分析すると、`player_id` 付きで保存され、一覧の上のカードの「技」と件数が増える。
- C5 親アカウントでは、自分の家族の選手だけが出る（他の家族の名前・結果は出ない）。
- C6 `npx tsc --noEmit` と `npm run build` が通る。backend は `py -m py_compile`。

## 触るファイル（予定）
- frontend/src/pages/AnalysisList.tsx（または新しい部品 components/kendo/PlayerShinGiTaiCards.tsx）
- frontend/src/lib/karteData.ts（共通の計算を出すだけ）
- frontend/src/lib/intakePlayers.ts, frontend/src/pages/Players.tsx, frontend/src/pages/Karte.tsx, frontend/src/pages/VideoUpload.tsx
- backend/accounts.py（POST /analyses の player_id の確かめ）
