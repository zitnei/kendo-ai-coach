# 設計: 試合ビューア（時間ボタン・骨格の直し・心体AIコメント） 第1段階

対象: frontend（React/Vite）。分析結果ページ `src/pages/AnalysisDetail.tsx`。
動画・骨格はこの端末の IndexedDB にだけある（`lib/store.ts` の `getAnalysisVideoUrl` / `getAnalysisSkeleton` / `putAnalysisMedia`、キーは `mediaKey(analysis)`）。

## ユーザーの要望（原文の要約）
- スマホでもPCでも使える
- 知らない試合動画（選手2人）を分析し、骨格表示・技・審判のルールを出す
- 骨格は直せる（編集）
- YouTube のチャプターのように、時間ボタンで「何秒に何の技が起きたか」「審判のルール・旗」を見やすく出す
- 心と体を AI コメントで出す
- （第2段階・今回はやらない）高校・大学・お手本・古文書・正解データで学習し、正しく判定する

## 正直に守ること
- 今の技の見つけ方（`lib/matchAnalysis.ts` analyzeMatch）は、正解データで測ると精度が低い（打突の当たり 10〜15%）。旗・一本は AI では決められない。
- だから画面では「AIの見立て（参考）」と必ず書く。一本・旗を断定しない。
- 旗は「有効打突の条件のうち、動画から確かめられたもの」のチェックで出す（下記）。

## 1. 新しい部品 `components/kendo/MatchViewer.tsx`
AnalysisDetail の「動画の詳しい分析」の見出しの直後（sgt が無い古い分析では StrengthsWeaknesses の前）に置く。videoUrl が無ければ「動画はこの端末に保存されていません」とだけ出す。

props: `{ analysisKey: string; videoUrl: string; skeleton: Frame[] | null; fps?: number (既定10); stored: { left?: MatchAnalysis; right?: MatchAnalysis } ; onSkeletonSaved?: (frames) => void }`

### 1-1 動画と骨格
- PC（lg 以上）: 2列。左 2/3 に動画、右 1/3 に時間ボタンの一覧（高さは動画にそろえて中だけスクロール）。
- スマホ: 動画 → 一覧の縦並び。動画はページ上部に `sticky top-0`（一覧を押しても動画が見える）。横はみ出し禁止。
- 骨格の重ね方を直す: 今の `SkeletonOverlay` は枠いっぱいに描くので、縦動画（スマホ撮影）や 16:9 でない動画だと骨格がずれる。`object-contain` の黒帯を考えて、`video.videoWidth/videoHeight` から実際に映っている四角を計算し、その中に描く。（SkeletonOverlay に `contentRect` を渡せるようにするか、MatchViewer 用の描画を新しく作る。既存の SkeletonVideoPlayer の使い方は壊さない）
- 動画の枠の縦横比は動画に合わせる（縦動画なら縦長、ただし PC では高さ 70vh まで）。
- 操作: 再生/停止、0.5倍速の切り替え、前後 0.1 秒（1コマ）送り、シークバー。シークバーの上に出来事の印（色付きの縦線）。

### 1-2 時間ボタン（チャプター）
出来事の一覧。押すとその 0.5 秒前から再生して、その場所を 2 秒くり返し再生（もう一度押すか「くり返しを止める」で止める）。いま再生中の出来事は色を付ける。
出来事の種類:
- 打突: `① 0:12 面（仕掛け技）` のように「選手・時刻・技・3分類・好機」。技が null なら「部位は分からない」。引き技は「引き面」など、`kotemen`（小手の後1秒以内の面）は「小手面（連続技）」。
- 残心: 打突の行に「残心あり」の印として付ける（zanshinAt は打突の2コマ後の時刻。打突時刻の 0〜0.4 秒後にあれば、その打突の残心とする）。
- つばぜり合い: 骨格の status が両選手とも 'clinch'、または両選手の腰の距離がとても近い状態が 1 秒以上続いた区間。`つばぜり合い 0:40〜0:47（7秒）`。審判のルールとして「つばぜり合いから、どちらかがすぐ引くか、分かれる。こう着が続くと審判が『分かれ』をかける」と添える。
- 選手のフィルタ: 全部 / ①だけ / ②だけ。技のフィルタ: 面・小手・胴・つばぜり合い。
- 一覧の上に合計（①: 打突 12・面 5 …）。

### 1-3 審判のルールと旗（AIの見立て・参考）
打突ごとに、有効打突の条件（全日本剣道連盟 剣道試合・審判規則 第12条「充実した気勢、適正な姿勢をもって、竹刀の打突部で打突部位を刃筋正しく打突し、残心あるもの」）を、動画で確かめられた分だけチェックする:
- 打突部位: 技が分かった ✓ / 分からない ？
- 気勢（発声・打突音）: 打突の ±0.3 秒に音の立ち上がりがある ✓ / 無い ？（`lib/strikeCandidates.ts` の `audioLevels` と `audioOnsets(db, 9, 0.5)` を使う。音が読めない動画は全部 ？）
- 残心: ✓ / ×
- 姿勢・刃筋・竹刀の打突部: 動画からは分からない → いつも ？
旗の見立て: 部位 ✓ かつ 気勢 ✓ かつ 残心 ✓ のときだけ、その選手の色の小さな旗アイコンと「旗が上がりやすい打突（参考）」。それ以外は旗なし。一本とは書かない。
一覧の上に1回だけ「旗・一本は審判が決めます。ここは動画から分かる条件だけを見たAIの見立てです」と書く。
各打突を押して開くと、上の条件チェックと、その技の規則の短い説明（面・小手・胴・突きの打突部位、引き技・応じ技の説明）を出す。説明文は新しい `lib/refereeRules.ts` に定数で置く。

### 1-4 骨格を直す（編集）
一覧の上（またはツールバー）に「骨格を直す」ボタン。押すと編集モード（再生は止める）。
- 今のコマの ①② の関節を丸で出し、指（スマホ）・マウスで引っぱって動かせる（pointer events、touch-action: none）。
- 「①②を入れ替える（ここから）」: 今のコマから、次に入れ替えた所（無ければ最後）までの poses[0] と poses[1] と status を入れ替える。
- 「この人の線を消す（このコマ）」と「この人の線を消す（ここから1秒）」: poses[k]=null、status[k]='undetected'。
- 「元に戻す」（1手ずつ）、「やめる」（直しを捨てる）、「保存」。
- 保存: `putLocalSkeleton(mediaKey(analysis), frames)` で端末に保存し（関数を store.ts から1つ出す: `saveAnalysisSkeleton(a, frames)`）、その骨格で `analyzeMatchBoth(frames, fps)` をやり直して時間ボタンを作り直す。画面に「直した骨格で数え直しました（総合スコアは変わりません）」と出す。サーバーの score_details は今回は書き換えない。
- 直した骨格があることは、骨格の各コマに `edited: true` を付けて分かるようにする（後で正解データに使えるように）。

### 1-5 出来事の作り方（`lib/matchEvents.ts`、テストしやすい純関数）
`buildMatchEvents({ left, right, frames, fps, onsets }) => MatchEvent[]`
- left/right は MatchAnalysis（保存済み、または直した骨格で数え直したもの）。
- `type MatchEvent = { kind: 'strike' | 'tsuba'; t: number; end?: number; player: 0 | 1; tech: Tech | null; cat; chance; renzoku?: '小手面'; zanshin: boolean; checks: { part: 'ok'|'unknown'; kisei: 'ok'|'unknown'; zanshin: 'ok'|'no' }; flag: boolean }`
- つばぜり合いの区間: frames の status / 腰の距離から作る（1秒以上、0.3 秒以内の切れ目はつなぐ）。
- 時刻順に並べる。
- テストは既存の形（`frontend/scripts/check_position_prefill.mjs` と同じ esbuild で束ねて node で動かす）で `frontend/scripts/check_match_events.mjs` を作る。vitest は無い。

## 2. 心・体の AI コメント（AnalysisDetail）
- `buildFacts`（lib/aiComment.ts）に、この分析の kokoro52 / mental12 / mentalMethod / fitness / shinGiTai / giScore / giDetail（`techniqueFacts(analysis)`）を入れ、`fetchAiCommentsCached('analysis:'+id, facts)` を呼ぶ（KarteView.tsx 86〜101行と同じ形）。
- 心: 「AIコーチ（メンタル）」の箱に `comments.mental` を出す。来るまでは今のルールの文（mentalComment）、失敗したら今のルールの文のまま。読み込み中は小さく「AIが書いています…」。
- 体: `FitnessResultSection` に `aiComment={comments.fitness}` を渡す（今は渡していない）。
- 技: 技の項目の下に `comments.technique` を「AIコーチ（技）」として出す。
- by が 'fixed'（未入力の決まり文）のものは出さない。
- sgt が無い古い分析では呼ばない。

## 3. スマホの見やすさ
- MatchAnalysisSection の棒グラフの行: 値の欄 `min-w-32` をスマホでは小さくする（`min-w-20 sm:min-w-32` など）。
- 心技体の3枚カードの basis 文はスマホで2行までにする（line-clamp-2）。

## 完成条件
- 型チェック（tsc）エラー0、`npm run build` が通る（ビルドは Claude 側で確認）。
- matchEvents の純関数テストが通る（つばぜり合いの区間・残心の結び付け・旗の条件・小手面）。
- 375px 幅と 1280px 幅で横はみ出しが無い。縦動画で骨格が人に重なる。
- 骨格を直して保存 → ページを開き直しても直した骨格が出る。
- 既存の画面（SkeletonVideoPlayer を使う AnalysisReferences など）は変わらない。

## 第2段階（今回はやらない・ユーザーに説明する）
- 正解データ（打突の印・中身・つばぜり合い）で、技・旗の見立ての当たり具合を測り、しきい値を調整する。
- 突き・応じ技の名前（返し・すり上げ・抜き・出ばな）の見分け。
- 高校・大学・八段の動画との比べ方を判定に使う。

## Codex の確認を受けて変えたこと（2026-11-09）
- 選手は「左・右」と呼ばず「①（緑）・②（水色）」と呼ぶ（poses[0]/[1] は大きさ順や追跡の順で、画面の左右とは限らない）。骨格と同じ色で出す。
- 速さ（fps）: 今の抽出は全部 10fps（VideoUpload.tsx は extractPose を fps 指定なしで呼ぶ）。ビューアは fps を props で受け、既定 10。
- 「つばぜり合い」は断定しない。「近づいて重なった区間（つばぜり合いの可能性）」と出す。
- 旗の「上がりやすい」は出さない。音は「打った瞬間に大きな音あり」とだけ書き、「気勢」とは書かない。残心は「打った後に止まった（残心の目安）」。打突ごとに「審判が見ること」（気勢・姿勢・竹刀の打突部・刃筋・残心）を並べ、動画で分かる目安だけ印を付け、他は「動画では分からない」。旗は「有効打突なら、審判は打った選手の側の旗を上げる」という規則の説明として出す。
- 音は自動で調べない。「打った音も調べる」ボタンで、動画が 300MB 以下・10 分以下のときだけ。失敗しても画面は壊さない。AudioContext は必ず閉じる。
- 骨格の保存: 初めて直したときに元の骨格を別キー（skel_orig_<id>）に残し、「元の骨格に戻す」を出す。保存の失敗は画面に出す。「保存しました」は書き込みが終わってから。
- 骨格の重ね方: ResizeObserver で大きさが変わるたびに、映っている四角（黒帯を除く）を計算し直す。devicePixelRatio も入れる。
- スマホで動画を上に固定するときは、ヘッダー（56px＋セーフエリア）の下に置き、高さは画面の 45% まで。
- AIコメントの保存キーにアカウントを入れる（`analysis:<user.id>:<分析id>`）。名前は送らない。
- 実装は Claude、差分の確認を Codex（Codex のシェルが長い依頼で失敗したため）。
