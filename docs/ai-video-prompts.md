# AIで剣道の技の動画を作るプロンプト（正解データ用）

動画を作るAI（Gemini / Veo など）に渡すプロンプトです。
**1本の動画に技を1つだけ**入れ、「何の技か・誰が打ったか・どこを打ったか」を作る前に決めておくことで、
作った動画をそのまま正解データ（技の答え）にできるようにしています。

> 動きの説明は、全日本剣道連盟「木刀による剣道基本技稽古法」の説明と、一般的な技の解説に合わせています。
> **★の付いた技は、名前や形が道場・流儀で違うことがあるので、使う前に剣道の先生に確かめてください。**
> 中学生以下の動画では、突きは作らない（中学校では安全のため突きを指導しない）。

---

## 1. 共通の前置き（すべてのプロンプトの最初に付ける）

```
Realistic video, 1280x720, 30 fps, 8 seconds, camera on a tripod, filmed exactly from the side at chest height in a Japanese dojo with a wooden floor and plain walls. Two kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one bamboo shinai with a round tsuba and a string on top, gripped with both hands, left hand at the end of the handle. The ATTACKER stands on the LEFT side of the frame and wears a RED tasuki ribbon tied on the back of his do. The RECEIVER stands on the RIGHT side and wears a WHITE tasuki ribbon. Both start in chudan-no-kamae at issoku-itto-no-maai, with the shinai tips only slightly crossing, and hold still for about 2 seconds. Then exactly one technique happens, described below. After the technique, the attacker shows zanshin and both return to chudan-no-kamae and hold still until the end. Correct kendo footwork with suri-ashi and one short, clear fumikomi stamp on the strike (not a long walking step). The receiver does NOT block or raise his shinai unless the technique below says so. At the moment of the strike, the attacker's shinai comes DOWN and clearly touches the target named below, with the shinai almost horizontal for men. After the strike the attacker passes straight by and stops; nobody turns around. One continuous shot: no cuts, no jumps in position, the background stays exactly the same. The camera and tripod are NOT visible in the frame. Natural speed. No sparks, no slow motion, no cinematic effects, no extra people, no text on screen.
```

**なぜこうしているか**
- 横から・三脚で固定 → 打った部位と竹刀がいちばん見やすい
- 打つ人は**いつも左・赤のたすき**、受ける人は**右・白のたすき** → 「誰が打ったか」の正解が決まる
- 最初と最後に2秒ずつ構えて止まる → 技の始まりと終わりが分かりやすい
- 技は1つだけ → 「何の技か」の正解が決まる

---

## 2. 技ごとのプロンプト（前置きの後ろに続ける）

### しかけ技（自分から打つ技）

| 技 | 分類 | プロンプト |
|---|---|---|
| 正面 | 一本打ち | The receiver opens his shinai tip slightly to his right. The attacker raises the shinai straight overhead with both hands, steps in with fumikomi and strikes the center top of the receiver's men. |
| 右面（受ける人の右側の面） | 一本打ち | The attacker raises the shinai overhead, steps in and strikes diagonally at the right side of the receiver's men (the receiver's right temple), keeping both hands on the shinai. |
| 小手 | 一本打ち | The receiver raises his shinai tip slightly. The attacker strikes the receiver's right kote (right wrist) with a small, quick motion while stepping in. |
| 胴（右胴） | 一本打ち | The receiver raises both hands as if to strike men. The attacker steps diagonally forward to the right and strikes the right side of the receiver's do, turning his wrists, then passes by. |
| 逆胴（左胴）★ | 一本打ち | The receiver raises both hands. The attacker strikes the LEFT side of the receiver's do with a clear diagonal cut, then steps away. |
| 突き | 一本打ち | The receiver's shinai tip opens slightly down to his right. The attacker extends both arms and thrusts the shinai tip straight into the receiver's throat guard (tsuki-dare), then immediately pulls the hands back. |
| 小手面 | 連続技 | The attacker strikes the receiver's right kote, and as the receiver steps back, immediately follows with a strike to the center of the men without stopping. |
| 小手胴 | 連続技 | The attacker strikes the receiver's right kote; the receiver raises his hands to defend, and the attacker immediately strikes the right do. |
| 面胴 | 連続技 | The attacker strikes men; the receiver blocks by raising his shinai, and the attacker immediately strikes the right do. |
| 面面 | 連続技 | The attacker strikes men, the receiver steps back, and the attacker immediately strikes men a second time. |
| 小手面胴 | 三段の技 | The attacker strikes kote, then men, then do in one continuous attack while the receiver steps back. |
| 表払い面 | 払い技 | The attacker sweeps the receiver's shinai upward from the LEFT side of the receiver's shinai (omote), breaking his guard, and in the same motion strikes men. |
| 裏払い面★ | 払い技 | The attacker sweeps the receiver's shinai upward from the RIGHT side of the receiver's shinai (ura), breaking his guard, and strikes men. |
| 払い小手★ | 払い技 | The attacker sweeps the receiver's shinai to the side and immediately strikes the right kote. |
| 巻き落とし面★ | 巻き技 | The attacker winds his shinai around the receiver's shinai in a small circle and knocks it down to the side, then strikes men. |
| 巻き上げ小手★ | 巻き技 | The attacker winds the receiver's shinai upward in a small circle, opening the kote, and strikes the right kote. |
| 出ばな面 | 出ばな技 | The receiver starts to step forward to attack. At that exact moment, before his attack begins, the attacker steps in and strikes men first. |
| 出ばな小手 | 出ばな技 | The receiver starts to step forward and lifts his shinai tip. At that moment the attacker strikes the right kote quickly and sharply. |
| 引き面 | 引き技 | Both stand in tsubazeriai, hands close together. The attacker pushes the receiver's hands, then steps back while striking men. |
| 引き小手 | 引き技 | Both stand in tsubazeriai. The attacker moves the receiver's hands slightly to the side, then steps back while striking the right kote. |
| 引き胴 | 引き技 | Both stand in tsubazeriai. The attacker pushes the receiver's hands down; when the receiver's hands rise, the attacker steps back while striking the right do. |
| かつぎ面★ | かつぎ技 | The attacker swings the shinai back over his left shoulder (katsugi), the receiver reacts by raising his guard, and the attacker strikes men. |
| かつぎ小手★ | かつぎ技 | The attacker swings the shinai over his left shoulder, the receiver lowers his guard, and the attacker strikes the right kote. |
| 片手面★ | 片手技 | The attacker strikes the receiver's men with the shinai held in the LEFT hand only, extending the arm fully. |
| 片手突き★ | 片手技 | The attacker thrusts at the receiver's throat guard with the shinai held in the LEFT hand only, then pulls back. |
| 上段からの面★ | 上段技 | The attacker stands in hidari-jodan-no-kamae (shinai raised overhead, left foot forward) and strikes men in one motion from jodan. |
| 上段からの小手★ | 上段技 | The attacker stands in hidari-jodan-no-kamae and strikes the receiver's kote from jodan. |

### 応じ技（相手の打ちに応じて打つ技）
応じ技では、**受ける人（右・白）が先に打ち**、打つ人（左・赤）がそれに応じて打ちます。正解の「打った人」は**左・赤**です。

| 技 | 分類 | プロンプト |
|---|---|---|
| 面抜き胴 | 抜き技 | The receiver strikes men. The attacker moves diagonally forward to the right, letting the strike miss completely, and strikes the right do, keeping his eyes on the receiver. |
| 面抜き面★ | 抜き技 | The receiver strikes men. The attacker steps back so the strike misses, then immediately steps in and strikes men. |
| 小手抜き面 | 抜き技 | The receiver strikes kote. The attacker raises his hands so the strike misses, then immediately strikes men. |
| 小手すり上げ面 | すり上げ技 | The receiver strikes kote. The attacker steps back and slides the receiver's shinai upward with the back side of his own shinai, then steps in and strikes men in one smooth motion. |
| 面すり上げ面 | すり上げ技 | The receiver strikes men. The attacker slides the receiver's shinai upward with his own shinai, deflecting it, and strikes men in one smooth motion. |
| 面返し胴 | 返し技 | The receiver strikes men. The attacker meets the strike with the front side of his shinai, turns his wrists, and strikes the right do. |
| 小手返し面 | 返し技 | The receiver strikes kote. The attacker receives it with his shinai, turns his wrists, and strikes men. |
| 面返し面★ | 返し技 | The receiver strikes men. The attacker receives it with his shinai, turns his wrists, and strikes men. |
| 胴打ち落とし面 | 打ち落とし技 | The receiver strikes the right do. The attacker steps diagonally back to the left, knocks the receiver's shinai down near its middle, then immediately raises his shinai and strikes men. |

---

## 3. 正解の書き方（作るたびに1行）

| 動画のファイル名 | 技 | 分類 | 打った人 | 打った部位 | 打った時刻（秒） | 剣道として正しいか |
|---|---|---|---|---|---|---|
| 例: shomen_01.mp4 | 正面 | しかけ技・一本打ち | 左（赤） | 面 | 4.6 | ○ |

- **技・分類・打った人・打った部位**は、プロンプトで決めたとおりに書く
- **打った時刻**だけは、動画を見て書く（アプリの打突の印付けで Enter を押すだけでもよい）
- 連続技は、打つたびに1行（小手面なら「小手」と「面」の2行）

---

## 4. 使う前の確認（1つでも×なら使わない）

- [ ] プロンプトの技のとおりに動いている（抜き胴なら、面を空振りさせてから胴）
- [ ] 打った竹刀が、決めた部位にはっきり当たっている
- [ ] 打つ人は左・赤のたすき、受ける人は右・白のたすきのまま、入れ替わっていない
- [ ] 竹刀は1人1本で、つばと弦があり、火花が出ない
- [ ] 両手で竹刀を持っている（片手技を除く）
- [ ] 足さばきが自然で、打ったあとに残心がある
- [ ] 人数・防具・竹刀が途中で変わらない

---

## 5. 本物の動画に近づけるための作り分け（技ごとに2〜5本）

前置きの一部を、次のように変えて作ると、本物の知らない動画に強くなります。
- 撮る向き: `filmed exactly from the side` → `filmed diagonally from the front-left` / `filmed from behind the attacker`
- 撮り方: `camera on a tripod` → `handheld smartphone with slight shake, filmed from the spectator area`
- 場所: `in a Japanese dojo` → `in a school gymnasium with three referees holding red and white flags and spectators sitting along the walls`
- 年代: `Two kendo practitioners` → `Two elementary school kendo students` / `Two high school kendo players`

**ただし**、作り分けた動画でも、たすきの色と打つ人の左右は変えない（正解がずれないように）。
