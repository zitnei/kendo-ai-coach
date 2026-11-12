# AIで審判の旗の動画を作るプロンプト（正解データ用）

動画を作るAI（Gemini / Veo など）に渡すプロンプトです。**1本の動画に旗の表示を1つだけ**入れ、
「どの審判が・どの旗を・どう動かしたか」を作る前に決めておくことで、正解データにできるようにしています。

## もとにした公式の資料
- 宣告と旗の表示（図1〜図10）: 全日本剣道連盟ホームページの表（[市川市剣道連盟 審判講習会資料 2024](https://www.ichikawakenren.com/wp-content/uploads/2024/05/R06.06.02_%E8%AC%9B%E7%BF%92%E4%BC%9A_%E5%AF%A9%E5%88%A4%E6%B3%95_%E3%83%86%E3%82%AD%E3%82%B9%E3%83%88-1.pdf) に掲載）
- 旗の持ち方: [文部科学省 剣道試合審判規則の解説](https://www.mext.go.jp/a_menu/sports/jyujitsu/__icsFiles/afieldfile/2011/05/24/1306064_05.pdf)
  - 移動するときは、両旗を右手に持つ
  - 定位置では、**主審は赤旗を右手・白旗を左手、副審はその逆（白旗を右手・赤旗を左手）**

> 審判の立ち位置と選手の赤・白の位置関係は、作る前に剣道の先生か公式の規則で確かめてください。

---

## 1. 旗の表示の一覧（公式の表より）

| 図 | 旗の表示 | 主な場面と宣告 |
|---|---|---|
| 図1 | 両旗は体側（下ろしたまま） | 「始め」（開始・再開・延長・代表者戦）、両者同時に不正用具を使ったとき「両者負け」 |
| 図2 | 旗を体側斜め上方に上げる／上げた旗を下ろす | 有効打突「面（小手・胴・突き）あり」、1本勝ち・判定勝ち・不戦勝・試合不能・抽選「勝負あり」、「2本目」「勝負」（上げた旗を下ろす）、反則2回で「1本あり」 |
| 図3 | 両旗を前下で左右に振る | 有効打突を認めないとき、「取り消し」、「相殺」 |
| 図4 | 両旗を前下で交差させ停止する | 有効打突の判定を棄権するとき |
| 図5 | 両旗を前上で交差させ停止する | 「引き分け」 |
| 図6 | 両旗を真上に上げる | 「止め」（試合を中止するとき） |
| 図7 | 両旗を前方に出す → 両旗を下ろす | 「分かれ」（鍔競り合いが膠着したとき）→「始め」 |
| 図8 | 両旗を右手で真上に上げる | 「合議」 |
| 図9 | 旗を斜め下方に上げる（反則回数を指で示す） | 「反則○回」（足を掛ける・払う、不当に場外に出す、場外、竹刀を落とす、不当な中止要請 など） |
| 図10 | 両旗を斜め下方に上げる | 同時反則 |

---

## 2. 共通の前置き（すべてのプロンプトの最初に付ける）

```
Realistic video, 1280x720, 30 fps, 8 seconds, camera on a tripod, filmed from the spectator side at a slight height so that the whole square kendo court and all three referees are clearly visible, in a Japanese school gymnasium with a wooden floor. Two kendo players in full bogu, dark navy keikogi and hakama, each holding one bamboo shinai with a tsuba and a string; one player wears a RED tasuki ribbon on his back, the other a WHITE tasuki ribbon. Three referees wear navy blazers, white shirts, ties and grey trousers. Each referee holds one small red flag and one small white flag with short wooden sticks. The chief referee (shushin) holds the RED flag in his RIGHT hand and the WHITE flag in his LEFT hand; the two side referees (fukushin) hold the WHITE flag in their RIGHT hand and the RED flag in their LEFT hand. At the start, all referees stand still with both flags held down at their sides. Then exactly the flag signal described below happens, clearly and slowly enough to see. After the signal, the referees hold the position for about 2 seconds. One continuous shot: no cuts, no jumps in position, the background stays exactly the same. The camera and tripod are NOT visible in the frame. No extra flags, no text on screen, no slow motion, no cinematic effects.
```

---

## 3. 旗の表示ごとのプロンプト（前置きの後ろに続ける）

| 正解のラベル | 図 | プロンプト |
|---|---|---|
| RED_IPPON（赤の一本） | 図2 | The RED player strikes men cleanly. All three referees immediately raise the RED flag diagonally upward to the side, at about 45 degrees, holding the white flag down. The chief referee calls out. |
| WHITE_IPPON（白の一本） | 図2 | The WHITE player strikes kote cleanly. All three referees immediately raise the WHITE flag diagonally upward to the side, at about 45 degrees, holding the red flag down. |
| SPLIT_DECISION（2対1） | 図2 | The RED player strikes men. The chief referee and one side referee raise the RED flag diagonally upward; the other side referee waves both flags low in front of his body (not accepting). |
| NOT_ACCEPTED（認めない） | 図3 | The WHITE player strikes but the strike is weak. One side referee waves both flags left and right low in front of his body several times (without stopping in an X shape), while the others keep their flags down. |
| ABSTAIN（棄権） | 図4 | After a strike, one side referee crosses both flags low in front of his body and holds them still in an X shape. |
| HIKIWAKE（引き分け） | 図5 | At the end of the match, the chief referee crosses both flags high in front of his body above his head height and holds them still in an X shape. |
| YAME（止め） | 図6 | The chief referee raises both flags straight up above his head, and the players stop moving. |
| WAKARE（分かれ） | 図7 | The two players are stuck in tsubazeriai. The chief referee extends both flags forward horizontally between them, the players separate, then he lowers both flags. |
| GOGI（合議） | 図8 | The chief referee moves both flags into his right hand and raises them straight up above his head; the side referees walk toward the center of the court. |
| HANSOKU_RED（赤の反則） | 図9 | The RED player drops his shinai. The chief referee raises the RED flag diagonally downward toward the red player and shows one finger with the other hand. |
| HANSOKU_BOTH（同時反則） | 図10 | Both players step out of the court at the same time. The chief referee raises both flags diagonally downward. |
| LOWER_FLAG（旗を下ろす） | 図2 | All three referees are holding the RED flag diagonally up after a point. The chief referee calls the next bout, and all three referees lower the red flag back down to their sides at the same time. |
| HAJIME（始め） | 図1 | The two players face each other in chudan. The referees stand still with both flags down at their sides; the chief referee calls "hajime" and the players start moving. |

---

## 4. 正解の書き方（作るたびに1行）

| 動画のファイル名 | ラベル | 図 | 旗を動かした審判 | 旗の色 | 動き始めた時刻（秒） | 剣道として正しいか |
|---|---|---|---|---|---|---|
| 例: red_ippon_01.mp4 | RED_IPPON | 図2 | 主審・副審・副審 | 赤 | 4.2 | ○ |

- ラベル・図・審判・旗の色は、プロンプトで決めたとおりに書く
- **動き始めた時刻だけは、動画を見て書く**

---

## 5. 使う前の確認（1つでも×なら使わない）

- [ ] 審判は3人で、1人が赤と白の旗を1本ずつ持っている
- [ ] 主審は右手に赤・左手に白、副審は右手に白・左手に赤になっている
- [ ] プロンプトの旗の表示（図）のとおりに動いている（斜め上・前下で振る・交差・真上・前方・斜め下）
- [ ] 一本のときは、打った選手のたすきの色と、上げた旗の色が同じ
- [ ] 旗の数や色が途中で変わらない、旗が増えない
- [ ] 選手の竹刀は1人1本、火花が出ない

---

## 6. 本物に近づけるための作り分け

- 撮る位置: 客席の上から／コートの角から／主審の後ろから
- 撮り方: 三脚 → スマホの手持ち
- 審判の服: ブレザー → 黒い道着と袴（道場の試合）
- 場所: 体育館 → 道場、大きな大会の会場
- 選手の年代: 小学生／中学生／高校生／大人
