# 自宅PCで続きをやるための引き継ぎ（2026-10-14）

## 1. 最初に1回だけやること
1. **Git と GitHub CLI（gh）、Node.js、Python（py）** を入れる
2. `gh auth login`（GitHub アカウント **zitnei** でログイン）
3. 取ってくる
   ```
   gh repo clone zitnei/kendo-ai-coach
   cd kendo-ai-coach
   git checkout wip/2026-08-07-move
   cd frontend
   npm install
   ```
4. Claude Code（デスクトップアプリ）で、この `kendo-ai-coach` フォルダを開く
5. このファイル（docs/引き継ぎ_自宅PC.md）を Claude に読ませて「続きから」と伝える

## 2. GitHub に入っていないもの（必要なら別に持っていく）
| もの | 場所（職場PC） | 自宅で要るとき |
|---|---|---|
| VPS に入る鍵 | `C:\Users\DX16B\.ssh\kendo_vps` | VPS（AI・骨格分析）を直すとき。USBなどで安全に運ぶ。チャットやメールに貼らない |
| 骨格の印付けのデータ | `C:\kendo-temp\`（tracking_labels・teacher_labels・frames など） | 印付けの続き。**人の手作業なので消さない・上書きしない** |
| 剣道の動画 | `Desktop\kendo-videos\` | 印付け・骨格分析の試し |
| 開発用の設定 | `frontend\.env.local` | 無くても画面は動く |
| Claude の覚え書き | `C:\Users\DX16B\.claude\projects\...\memory\` | 同じ場所にコピーすると、Claude が今までの決まりを覚えたまま続けられる |

## 3. 自宅から VPS を触るときの注意
- VPS の管理用の入口（2222番）は、KAGOYA のセキュリティグループで **職場のIPだけ** 許可している。
- 自宅から使うときは、KAGOYA の管理画面で、2222番の許可に **自宅のIP** を足す（`curl https://api.ipify.org` で自宅のIPが分かる）。
- 80・443・8080番は消さないこと（サイトとAIが止まる）。

## 4. いまの状態
- **本番の画面**: https://kendo-ai-coach.vercel.app （GitHub の main と master に送ると更新）
- **エックスサーバーへ移す途中**: https://ai-coach.saishikan.com （2026-10-14 に coack から coach に変更。SSL は有効、public_html は空で準備済み。Matrix Code Breaker は別ドメイン secretrp.com のサイトで関係なし）
  - 済み: VPS 側でこのアドレスからの通信を許可、zip を作る `frontend/build-xserver.ps1`、`.htaccess`
  - 残り: zip をファイルマネージャで `public_html` に入れて展開 → SSL を ON → Base44 にアドレスを登録 → 全画面の確認 → しばらく並べて動かして Vercel を止める
  - 心・体の入力ページのURLを配っているなら、新しいアドレスで配り直す
- **AI**: AIコメント・AIチャットは VPS の有料 Gemini（チャットは1日20回/台）
- **骨格の印付け**: 03323a58 は済み、0c95c8fe は途中（やり直し）、残り4本はまだ

## 5. 本番に出す手順（Vercel）
- 作業は `wip/2026-08-07-move` ブランチで行い、本番には main（と master）に反映する。
- 必ず **main を先に** push して、本番に反映されたのを確かめてから master に push する（同時に送ると Vercel が本番を作らないことがある）。
- push で止まるときは `git -c credential.helper= -c credential.helper='!gh auth git-credential' push ...`

## 6. 守ること（ユーザーとの約束）
- 推測で「直りました」と言わず、必ず確かめてから報告する
- 悪化したら素直に戻す
- 剣道の指導者が見るもの。精度の水増しより「間違ったものを見せない」
- try_frames.json を上書きしない／モデルを触る前にバックアップ／real_labels.json は消さない
- APIキー・パスワードはチャットに貼らない（VPS のキーは `VPSにAIキーを設定.bat` で入れる）
