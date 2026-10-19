# 自宅PCで続きをやるための引き継ぎ（2026-10-19 更新）

このファイルを Claude Code に読ませて「続きから」と伝えれば、続きから始められます。

---

## 0. 大事なこと（最初に読む）
- **作業の元は `master`**（`main` と同じ中身。最新は `72b1af4`、2026-10-19）。
  - 前の引き継ぎ（10/14）では `wip/2026-08-07-move` で作業していたが、その中身（エックスサーバー準備・提案ページなど）は、ほぼ master にも入っている。
  - 自宅では **master を取ってきて、そこから続ける**。
- 本番の画面: https://kendo-ai-coach.vercel.app （main → master の順に push すると更新）

---

## 1. 最初に1回だけやること
1. **Git・GitHub CLI（gh）・Node.js・Python（py）** を入れる
2. `gh auth login`（GitHub アカウント **zitnei** でログイン）
3. 取ってくる
   ```
   gh repo clone zitnei/kendo-ai-coach
   cd kendo-ai-coach
   git checkout master
   cd frontend
   npm install
   npm run dev
   ```
   → ブラウザで http://localhost:5173 を開くと画面が出る
4. Claude Code（デスクトップアプリ）で `kendo-ai-coach` フォルダを開く
5. このファイル（`docs/引き継ぎ_自宅PC.md`）を読ませて「続きから」と伝える

> すでに自宅に取ってきてある場合は、`git fetch origin` → `git checkout master` → `git pull origin master` だけでよい。

---

## 2. 直近でやったこと（10/14〜10/19）
### 印付け（正解データ作り）— 大学生がブラウザだけで作業できる
| ページ | 内容 |
|---|---|
| `/label` | 打突の印付け。技・分類・好機・残心も付けられる（分かる所だけ） |
| `/label/tracking` | 骨格の判定。「P1とP2が入れ替わっている」「その選手が写っていない」も選べる |
| `/label/teacher` | 師範の実演の正解表の確認。話している内容（時刻つき文字起こし）を字幕のように出す |
| `/label/youtube` | YouTube の動画で打突の印を付ける（動画ファイル・骨格なしでOK） |
| `/label/fix` | 骨格を直す。AIの候補を薄く出し、「この人がP1／P2」とタップすると追いかけ直す |
| `/label/check` | 複数人の印を突き合わせ、食い違った所だけ人が決める |

### 10/19 最後にやったこと：「書き出す」を一発で分かるように
- Chrome・Edge では保存先を選ぶ画面が開く
- 保存すると画面のまん中に「保存しました」と大きく出て、
  「`印付けセット_動画○` の中の **送り返すファイル** フォルダに入れて、まとめ役に送る」と案内する
- ファイル名は `動画5_骨格の判定__名前.json`、`動画5_打突__名前.json` のように、どの動画の何の作業か分かる形
- 関係するファイル: `frontend/src/components/labeling/SaveNotice.tsx`、`frontend/src/lib/labeling.ts`（`KIT_VIDEOS` に動画1〜6の対応）
- 本番に出して確認済み。手順書の「7. 終わったら」も書き直し、動画ごとの6つのセットと `.zip` も作り直した

### そのほか
- 骨格の仕上げ `backend/stabilize.py`（重なったコマは出さない・見失った間を5秒までつなぐ・①②の入れ替わり防止）
- 判定基準の文書 `docs/剣道AI_判定基準.md`
- 骨格の候補の書き出し `backend/tools/export_candidates.py`

---

## 3. GitHub に入っていないもの（必要なら職場PCから持っていく）
| もの | 場所（職場PC） | 自宅で要るとき |
|---|---|---|
| 大学生に配るセット | `デスクトップ\大学生用_動画ごとのセット\`（6つのセットと .zip、手順書） | 手順書やセットを直すとき |
| 骨格の印付けのデータ | `C:\kendo-temp\`（tracking_labels・teacher_labels・frames など） | 印付けの続き。**人の手作業なので消さない・上書きしない** |
| 剣道の動画 | `Desktop\kendo-videos\` | 印付け・骨格分析の試し |
| VPS に入る鍵 | `C:\Users\DX16B\.ssh\kendo_vps` | VPS（AI・骨格分析）を直すとき。USBなどで安全に運ぶ。**チャットやメールに貼らない** |
| 開発用の設定 | `frontend\.env.local` | 無くても画面は動く |
| Claude の覚え書き | `C:\Users\DX16B\.claude\projects\...\memory\` | 同じ場所にコピーすると、Claude が今までの決まりを覚えたまま続けられる |

※ 試合の動画は外へ出さない決まり。印付けのページも、動画をサーバーに送らない作りになっている。

---

## 4. 残っている作業
### エックスサーバーへの引っ越し（ai-coach.saishikan.com）
- 済み: VPS・n8n・nginx でこのアドレスからの通信を許可／`frontend/build-xserver.ps1` で zip を作る／`frontend/public/.htaccess`（500エラーは直した）／SSL は有効
- 残り:
  1. `https://ai-coach.saishikan.com` を開き、全ページ・ログイン・AIチャット・骨格分析・心・体の送信を確認
  2. Base44 の「ログインを許可するアドレス」に `https://ai-coach.saishikan.com` を足す
  3. しばらく Vercel と並べて動かし、問題なければ Vercel の本番を止める
  4. 心・体の入力ページのURLを配っているなら、新しいアドレスで配り直す

### 印付け
- 大学生から「送り返すファイル」が届いたら `/label/check` で突き合わせる
- 骨格の印付け: 03323a58 は済み、0c95c8fe は途中（やり直し）、残り4本はまだ（10/14時点）

### 思いついている改善（まだやっていない）
- Firefox・Safari では保存先を選ぶ画面が出ず「ダウンロード」に入るので、その人向けの案内を増やす
- 届いたファイルを、まとめ役が集計しやすくする

---

## 5. 自宅から VPS を触るときの注意
- VPS の管理用の入口（2222番）は、KAGOYA のセキュリティグループで **職場のIPだけ** 許可している。
- 自宅から使うときは、KAGOYA の管理画面で 2222番の許可に **自宅のIP** を足す（`curl https://api.ipify.org` で分かる）。
- 80・443・8080番は消さない（サイトとAIが止まる）。

---

## 6. 本番に出す手順（Vercel）
- master で作業し、**main を先に** push → 本番に反映されたのを確かめてから master に push（同時に送ると Vercel が本番を作らないことがある）
- push で止まるときは `git -c credential.helper= -c credential.helper='!gh auth git-credential' push ...`

---

## 7. 守ること（約束）
- 推測で「直りました」と言わず、必ず確かめてから報告する
- 悪化したら素直に戻す
- 剣道の指導者が見るもの。精度の水増しより「間違ったものを見せない」
- try_frames.json を上書きしない／モデルを触る前にバックアップ／real_labels.json は消さない
- APIキー・パスワードはチャットに貼らない（VPS のキーは `VPSにAIキーを設定.bat` で入れる）
