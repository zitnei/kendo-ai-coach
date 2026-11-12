# AIで剣道の動画を作るプロンプト v3（正解データに使える版）

> 生成: `py docs/tools/gen_ai_video_prompts_v3.py docs`（この md・注文表 `ai-video-orders-v3.csv`・コピー用ページ `ai-video-prompts-v3.html` を同時に作ります。直すときはスクリプトを直して作り直す）

動画 45 本（予定の打ち 46 回・打たない動画 12 本・打った人が画面の左 22 回／右 24 回）＋ 審判の旗 13 本。

## 1. v2 が正解データに使えなかった理由と、v3 で変えたこと

| v2 の問題 | なぜ正解データにならないか | v3 |
|---|---|---|
| 正解を**プロンプトから**書く（「約4秒で当たる」「部位は面」） | AIは注文どおりに動かない。注文を正解にすると、**AIの出来ばえ違いがそのまま正解の誤り**になる。『確かめずに正解にはしない』の決まりにも合わない | プロンプトは**注文**。正解は、できた動画を `/label/positions` と `/label/strikes` で**見て付ける**。注文表は「見た結果と注文が合っているか」の照合にだけ使う |
| 誰もいない道場・真横・2人だけ | 精度ボードの主指標は「①②が正しい人に付いている割合」。いちばんの課題は**審判・別の組・観客への乗り移り**。邪魔な人がいない動画では毎回ほぼ100%になり、何も測れない | 場面を4つに: **体育館の試合（審判3人が動き、1回カメラの前を横切る）／道場の稽古（奥の組も打つ）／大会会場（隣のコートの試合・前を人が横切る）**／誰もいない道場（基準用に少しだけ） |
| 打つ人はいつも**左・赤**、受ける人はいつも右・白 | 「左の人が打つ」という**かたより**を覚えてしまう。打突の印は「その瞬間の画面の左右」で付けるので、左しか無いと右の見落としが測れない | 赤の位置（左／右）と、打つ色（赤／白）を**別々に回す**。打った人の左右がほぼ半々になる |
| 当たるのはいつも約4秒、最後の画像＝当たる瞬間 | 時刻がいつも同じだと**時刻のかたより**になる。最後のコマ＝当たる瞬間にすると、打ったあと（残心・すれ違い）が無い | 打つ時刻を 2.5〜6.5 秒でばらす。**最後の画像は使わない**（最初の画像だけ使う） |
| 1本に技1つ・必ず当たる | 今の打突検出の問題は**出すぎ**（1分に数十回、本当は数回）。打たない動き・外れた打ちが無いと、出すぎ（precision）が測れない | **打たない動画**（攻め・打つふり・つば競り・上段に構えて戻す・開始線に戻る・回り込む・奥の組だけ打つ）と、**受けられた打ち・外れた打ち**・2回打つ・相面を入れる |
| 「振り向かない」「入れ替わらない」と禁止 | 本物の試合では、打ってすれ違ったあと**振り向いて左右が入れ替わる**。追跡の「入れ替わり」を測る場面が消える | 一部の動画で「すれ違って振り向き、左右が入れ替わる」を注文する。①②は人で固定、たすきの色で見分ける |
| 2人とも同じ紺の道着・同じ年代 | 見分けにくさの違いが無い | 服（紺／白）と年代（大人／高校生）も回す |
| 旗: 主審の立ち位置と赤の画面の側が決まっていない | 「どちらの旗が上がったか」と「どちらの選手か」の対応が決まらない | 主審は**カメラの向かいでこちら向き**、赤の選手は**いつも画面の左**（＝主審の右手の側）と書く |

## 2. 正解の付け方（ここがいちばん大事）

1. 注文表 `ai-video-orders-v3.csv` の1行を選び、下の「最初の画像」と「動画のプロンプト」で動画を作る。**最後の画像（当たる瞬間）は指定しない**
2. できた動画を、ファイル名どおり（例 `gt_ai_001.mp4`）に保存する。**このあと切ったり変換したりしない**（正解は動画の SHA-256 で束ねるため、1バイト変わると別の動画になる）
3. **捨てるか決める**（30秒）。捨てるのは『見ても正解が分からない』動画だけ:
   - 途中で切れる・場面が飛ぶ・人が溶け合う／増える／消える・たすきの色が別の人に移る・竹刀が2本になる → **捨てる**
   - 注文と違う動き（当たらなかった、時刻がずれた、打つ人が逆だった、余計に1回打った）→ **捨てない**。見たとおりに印を付ければ、それが正解
4. `/label/positions` で①②の枠を付ける（①＝最初に2人がはっきり見えるコマで左にいた人。たすきの色で追う。審判・奥の組・隣のコートの人には付けない）
5. `/label/strikes` で**最初から最後まで**見て、打った瞬間すべてに印を付ける（受けられた・外れた打ちも打ちとして付け、「一本」の欄で当たり／外れを分ける）。**奥の組・隣のコートの人の打ちには付けない**
6. 注文表の「見て付けた印の数」「注文どおりか」に書く。注文と違っていても、印は見たとおりのものを送る
7. アプリに送る（スタッフ・管理者）。**AIの動画は本番テスト用（holdout）に入れない**。ファイル名の `gt_ai_` で本物の動画と分けて数える（「99%」は本物の動画だけで測る）

> 連続技（小手面など）の時刻の付け方は、二重ラベルの段階で決めた印付けの決まりに合わせてください。決まっていなければ、先に決めてから付けます。
> 竹刀の先の印（`/label/shinai`）には AI の動画を使わない（AIの竹刀は曲がる・伸びるので、竹刀の先の正解にならない）。
> ★や地域で形の違う技は先生に確かめる。中学生以下の動画では突きを作らない（このリストの突きは大人だけ）。

## 3. 作り方のこつ

- 動画のAIに**最初の画像**を指定できるなら使う（場面・人・たすきの色がぶれにくい）。最初の画像は動画ごとに下にあります
- 「入れないもの」の欄があれば、動画のプロンプトの最後の `Avoid:` の後ろをそのまま入れる
- 1行で2〜3回作って、捨てない動画を1本残せば十分。全部の行を作らなくてよい（打たない動画・体育館の動画を優先）

---

## 4. 動画（技・打たない動き）

### gt_ai_001　1回打つ　／　学校の体育館・試合（審判3人）

- 赤の最初の位置: **左**　服: 2人とも紺　年代: 大人　左右の入れ替わり: あり
- 予定の打ち（照合用。正解ではない）: 3.0秒 RED=L 面(men) 当たる

最初の画像:

```
Photo, a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players, a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Two adult kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the RED player with a RED tasuki ribbon on the back of the do, wearing dark navy keikogi and hakama. RIGHT: the WHITE player with a WHITE tasuki ribbon, wearing dark navy keikogi and hakama. Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real adult kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Camera: a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players. Both main players are fully visible from head to feet for the whole video.

Main players: two adult kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and dark navy keikogi and hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the RED player is on the LEFT of the frame and the WHITE player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Around 5.5 s one referee walks between the camera and the players for about one second, partly hiding them. The referees do not raise their flags.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 3.0 s: The RED player steps in with one short fumikomi and strikes men: the RED player's shinai comes DOWN and lands on the top center of the WHITE player's men (top of the head). Then the RED player runs straight past the WHITE player; both turn around and face each other again in chudan, so now the RED and WHITE players are on the opposite sides of the frame from before.
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_002　1回打つ　／　道場の稽古（奥で別の組が打っている）

- 赤の最初の位置: **左**　服: 赤が白い道着・白が紺　年代: 大人　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: 4.5秒 WHITE=R 小手(kote) 当たる

最初の画像:

```
Photo, a smartphone on a stand at chest height, about 5 m away, side-on to the main pair, a Japanese dojo with a wooden floor during group practice. Two adult kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the RED player with a RED tasuki ribbon on the back of the do, wearing white keikogi and white hakama. RIGHT: the WHITE player with a WHITE tasuki ribbon, wearing dark navy keikogi and hakama. Behind the main pair, two other pairs in the same kind of bogu practice their own strikes at the same time, with their own kiai. They are smaller in the frame and sometimes overlap with the main pair. Only the main pair in front follows the timeline below. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real adult kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese dojo with a wooden floor during group practice. Camera: a smartphone on a stand at chest height, about 5 m away, side-on to the main pair. Both main players are fully visible from head to feet for the whole video.

Main players: two adult kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and white keikogi and white hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the RED player is on the LEFT of the frame and the WHITE player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Behind the main pair, two other pairs in the same kind of bogu practice their own strikes at the same time, with their own kiai. They are smaller in the frame and sometimes overlap with the main pair. Only the main pair in front follows the timeline below.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 4.5 s: The WHITE player steps in with a small, quick strike: the WHITE player's shinai lands on the RED player's RIGHT kote (right wrist glove).
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_003　1回打つ　／　大会会場（隣のコートで別の試合）

- 赤の最初の位置: **右**　服: 2人とも白い道着　年代: 高校生　左右の入れ替わり: あり
- 予定の打ち（照合用。正解ではない）: 2.5秒 RED=R 胴(do) 当たる

最初の画像:

```
Photo, a smartphone on a stand at the edge of the court, about 1.5 m high, slightly diagonal (about 30 degrees) to the players, a large tournament hall with several kendo courts side by side, white tape lines on the floor. Two high school kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the WHITE player with a WHITE tasuki ribbon on the back of the do, wearing white keikogi and white hakama. RIGHT: the RED player with a RED tasuki ribbon, wearing white keikogi and white hakama. Three referees stand on the main court. Beyond the main court, another match is going on in the next court with its own two players and referees. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real high school kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a large tournament hall with several kendo courts side by side, white tape lines on the floor. Camera: a smartphone on a stand at the edge of the court, about 1.5 m high, slightly diagonal (about 30 degrees) to the players. Both main players are fully visible from head to feet for the whole video.

Main players: two high school kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and white keikogi and white hakama. The WHITE player wears a WHITE tasuki ribbon and white keikogi and white hakama. At the start the WHITE player is on the LEFT of the frame and the RED player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Three referees stand on the main court. Beyond the main court, another match is going on in the next court with its own two players and referees. Around 5.0 s a person in a tracksuit walks across the foreground from one side to the other.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 2.5 s: The WHITE player lifts both hands a little; the RED player steps diagonally forward and the RED player's shinai swings across and lands flat on the RIGHT side of the WHITE player's do (chest armor). Then the RED player runs straight past the WHITE player; both turn around and face each other again in chudan, so now the RED and WHITE players are on the opposite sides of the frame from before.
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_004　1回打つ　／　学校の体育館・試合（審判3人）

- 赤の最初の位置: **右**　服: 2人とも紺　年代: 大人　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: 5.5秒 WHITE=L 面(men) 当たる

最初の画像:

```
Photo, a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players, a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Two adult kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the WHITE player with a WHITE tasuki ribbon on the back of the do, wearing dark navy keikogi and hakama. RIGHT: the RED player with a RED tasuki ribbon, wearing dark navy keikogi and hakama. Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real adult kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Camera: a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players. Both main players are fully visible from head to feet for the whole video.

Main players: two adult kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and dark navy keikogi and hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the WHITE player is on the LEFT of the frame and the RED player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Around 4.0 s one referee walks between the camera and the players for about one second, partly hiding them. The referees do not raise their flags.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 5.5 s: The WHITE player steps in with one short fumikomi and strikes men: the WHITE player's shinai comes DOWN and lands on the top center of the RED player's men (top of the head).
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_005　1回打つ　／　道場の稽古（奥で別の組が打っている）

- 赤の最初の位置: **左**　服: 2人とも紺　年代: 大人　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: 3.5秒 RED=L 出ばな面(men) 当たる

最初の画像:

```
Photo, a smartphone on a stand at chest height, about 5 m away, side-on to the main pair, a Japanese dojo with a wooden floor during group practice. Two adult kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the RED player with a RED tasuki ribbon on the back of the do, wearing dark navy keikogi and hakama. RIGHT: the WHITE player with a WHITE tasuki ribbon, wearing dark navy keikogi and hakama. Behind the main pair, two other pairs in the same kind of bogu practice their own strikes at the same time, with their own kiai. They are smaller in the frame and sometimes overlap with the main pair. Only the main pair in front follows the timeline below. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real adult kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese dojo with a wooden floor during group practice. Camera: a smartphone on a stand at chest height, about 5 m away, side-on to the main pair. Both main players are fully visible from head to feet for the whole video.

Main players: two adult kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and dark navy keikogi and hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the RED player is on the LEFT of the frame and the WHITE player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Behind the main pair, two other pairs in the same kind of bogu practice their own strikes at the same time, with their own kiai. They are smaller in the frame and sometimes overlap with the main pair. Only the main pair in front follows the timeline below.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 3.5 s: The WHITE player starts to step forward and lift the hands to attack; at that very moment the RED player strikes first: the RED player's shinai comes DOWN and lands on the top center of the WHITE player's men (top of the head), before the WHITE player's attack comes down.
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_006　1回打つ　／　道場（ほかに誰もいない）

- 赤の最初の位置: **左**　服: 赤が白い道着・白が紺　年代: 高校生　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: 5.0秒 WHITE=R 出ばな小手(kote) 当たる

最初の画像:

```
Photo, a smartphone on a stand at chest height, about 5 m away, exactly side-on to the players, a quiet Japanese dojo with a wooden floor and plain walls. Two high school kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the RED player with a RED tasuki ribbon on the back of the do, wearing white keikogi and white hakama. RIGHT: the WHITE player with a WHITE tasuki ribbon, wearing dark navy keikogi and hakama. There is nobody else in the room. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real high school kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a quiet Japanese dojo with a wooden floor and plain walls. Camera: a smartphone on a stand at chest height, about 5 m away, exactly side-on to the players. Both main players are fully visible from head to feet for the whole video.

Main players: two high school kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and white keikogi and white hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the RED player is on the LEFT of the frame and the WHITE player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: There is nobody else in the room.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 5.0 s: The RED player starts to step forward and lift the shinai tip; at that very moment the WHITE player's shinai lands on the RED player's RIGHT kote (right wrist glove).
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_007　1回打つ　／　大会会場（隣のコートで別の試合）

- 赤の最初の位置: **右**　服: 2人とも白い道着　年代: 大人　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: 4.0秒 RED=R 払い面(men) 当たる

最初の画像:

```
Photo, a smartphone on a stand at the edge of the court, about 1.5 m high, slightly diagonal (about 30 degrees) to the players, a large tournament hall with several kendo courts side by side, white tape lines on the floor. Two adult kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the WHITE player with a WHITE tasuki ribbon on the back of the do, wearing white keikogi and white hakama. RIGHT: the RED player with a RED tasuki ribbon, wearing white keikogi and white hakama. Three referees stand on the main court. Beyond the main court, another match is going on in the next court with its own two players and referees. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real adult kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a large tournament hall with several kendo courts side by side, white tape lines on the floor. Camera: a smartphone on a stand at the edge of the court, about 1.5 m high, slightly diagonal (about 30 degrees) to the players. Both main players are fully visible from head to feet for the whole video.

Main players: two adult kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and white keikogi and white hakama. The WHITE player wears a WHITE tasuki ribbon and white keikogi and white hakama. At the start the WHITE player is on the LEFT of the frame and the RED player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Three referees stand on the main court. Beyond the main court, another match is going on in the next court with its own two players and referees. Around 2.5 s a person in a tracksuit walks across the foreground from one side to the other.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 4.0 s: The RED player knocks the WHITE player's shinai aside with a small sharp sweep and immediately strikes: the RED player's shinai comes DOWN and lands on the top center of the WHITE player's men (top of the head).
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_008　1回打つ　／　学校の体育館・試合（審判3人）

- 赤の最初の位置: **右**　服: 2人とも紺　年代: 大人　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: 3.0秒 WHITE=L 引き面(men) 当たる

最初の画像:

```
Photo, a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players, a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Two adult kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the WHITE player with a WHITE tasuki ribbon on the back of the do, wearing dark navy keikogi and hakama. RIGHT: the RED player with a RED tasuki ribbon, wearing dark navy keikogi and hakama. Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real adult kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Camera: a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players. Both main players are fully visible from head to feet for the whole video.

Main players: two adult kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and dark navy keikogi and hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the WHITE player is on the LEFT of the frame and the RED player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Around 5.5 s one referee walks between the camera and the players for about one second, partly hiding them. The referees do not raise their flags.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 3.0 s: The two stand close in tsubazeriai. The WHITE player pushes the RED player's hands down, then steps BACKWARD and strikes while moving back: the WHITE player's shinai comes DOWN and lands on the top center of the RED player's men (top of the head).
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_009　1回打つ　／　学校の体育館・試合（審判3人）

- 赤の最初の位置: **左**　服: 2人とも紺　年代: 高校生　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: 4.5秒 RED=L 引き小手(kote) 当たる

最初の画像:

```
Photo, a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players, a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Two high school kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the RED player with a RED tasuki ribbon on the back of the do, wearing dark navy keikogi and hakama. RIGHT: the WHITE player with a WHITE tasuki ribbon, wearing dark navy keikogi and hakama. Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real high school kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Camera: a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players. Both main players are fully visible from head to feet for the whole video.

Main players: two high school kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and dark navy keikogi and hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the RED player is on the LEFT of the frame and the WHITE player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Around 3.5 s one referee walks between the camera and the players for about one second, partly hiding them. The referees do not raise their flags.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 4.5 s: The two stand close in tsubazeriai. The RED player moves the WHITE player's hands slightly aside, then steps BACKWARD and strikes while moving back: the RED player's shinai lands on the WHITE player's RIGHT kote (right wrist glove).
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_010　1回打つ　／　道場の稽古（奥で別の組が打っている）

- 赤の最初の位置: **左**　服: 赤が白い道着・白が紺　年代: 大人　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: 2.5秒 WHITE=R 引き胴(do) 当たる

最初の画像:

```
Photo, a smartphone on a stand at chest height, about 5 m away, side-on to the main pair, a Japanese dojo with a wooden floor during group practice. Two adult kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the RED player with a RED tasuki ribbon on the back of the do, wearing white keikogi and white hakama. RIGHT: the WHITE player with a WHITE tasuki ribbon, wearing dark navy keikogi and hakama. Behind the main pair, two other pairs in the same kind of bogu practice their own strikes at the same time, with their own kiai. They are smaller in the frame and sometimes overlap with the main pair. Only the main pair in front follows the timeline below. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real adult kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese dojo with a wooden floor during group practice. Camera: a smartphone on a stand at chest height, about 5 m away, side-on to the main pair. Both main players are fully visible from head to feet for the whole video.

Main players: two adult kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and white keikogi and white hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the RED player is on the LEFT of the frame and the WHITE player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Behind the main pair, two other pairs in the same kind of bogu practice their own strikes at the same time, with their own kiai. They are smaller in the frame and sometimes overlap with the main pair. Only the main pair in front follows the timeline below.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 2.5 s: The two stand close in tsubazeriai. The RED player's hands rise; the WHITE player steps BACKWARD and strikes while moving back: the WHITE player's shinai swings across and lands flat on the RIGHT side of the RED player's do (chest armor).
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_011　1回打つ　／　大会会場（隣のコートで別の試合）

- 赤の最初の位置: **右**　服: 2人とも白い道着　年代: 大人　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: 5.5秒 RED=R 突き(tsuki) 当たる

最初の画像:

```
Photo, a smartphone on a stand at the edge of the court, about 1.5 m high, slightly diagonal (about 30 degrees) to the players, a large tournament hall with several kendo courts side by side, white tape lines on the floor. Two adult kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the WHITE player with a WHITE tasuki ribbon on the back of the do, wearing white keikogi and white hakama. RIGHT: the RED player with a RED tasuki ribbon, wearing white keikogi and white hakama. Three referees stand on the main court. Beyond the main court, another match is going on in the next court with its own two players and referees. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real adult kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a large tournament hall with several kendo courts side by side, white tape lines on the floor. Camera: a smartphone on a stand at the edge of the court, about 1.5 m high, slightly diagonal (about 30 degrees) to the players. Both main players are fully visible from head to feet for the whole video.

Main players: two adult kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and white keikogi and white hakama. The WHITE player wears a WHITE tasuki ribbon and white keikogi and white hakama. At the start the WHITE player is on the LEFT of the frame and the RED player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Three referees stand on the main court. Beyond the main court, another match is going on in the next court with its own two players and referees. Around 4.0 s a person in a tracksuit walks across the foreground from one side to the other.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 5.5 s: The RED player steps in and thrusts with both arms extended: the RED player's shinai tip touches the WHITE player's throat guard (tsuki-dare), then the RED player pulls the hands back at once.
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_012　1回打つ　／　学校の体育館・試合（審判3人）

- 赤の最初の位置: **右**　服: 2人とも紺　年代: 高校生　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: 3.5秒 WHITE=L 小手(kote) 当たる

最初の画像:

```
Photo, a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players, a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Two high school kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the WHITE player with a WHITE tasuki ribbon on the back of the do, wearing dark navy keikogi and hakama. RIGHT: the RED player with a RED tasuki ribbon, wearing dark navy keikogi and hakama. Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real high school kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Camera: a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players. Both main players are fully visible from head to feet for the whole video.

Main players: two high school kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and dark navy keikogi and hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the WHITE player is on the LEFT of the frame and the RED player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Around 3.0 s one referee walks between the camera and the players for about one second, partly hiding them. The referees do not raise their flags.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 3.5 s: The WHITE player steps in with a small, quick strike: the WHITE player's shinai lands on the RED player's RIGHT kote (right wrist glove).
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_013　1回打つ　／　道場の稽古（奥で別の組が打っている）

- 赤の最初の位置: **左**　服: 2人とも紺　年代: 大人　左右の入れ替わり: あり
- 予定の打ち（照合用。正解ではない）: 5.0秒 RED=L 胴(do) 当たる

最初の画像:

```
Photo, a smartphone on a stand at chest height, about 5 m away, side-on to the main pair, a Japanese dojo with a wooden floor during group practice. Two adult kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the RED player with a RED tasuki ribbon on the back of the do, wearing dark navy keikogi and hakama. RIGHT: the WHITE player with a WHITE tasuki ribbon, wearing dark navy keikogi and hakama. Behind the main pair, two other pairs in the same kind of bogu practice their own strikes at the same time, with their own kiai. They are smaller in the frame and sometimes overlap with the main pair. Only the main pair in front follows the timeline below. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real adult kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese dojo with a wooden floor during group practice. Camera: a smartphone on a stand at chest height, about 5 m away, side-on to the main pair. Both main players are fully visible from head to feet for the whole video.

Main players: two adult kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and dark navy keikogi and hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the RED player is on the LEFT of the frame and the WHITE player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Behind the main pair, two other pairs in the same kind of bogu practice their own strikes at the same time, with their own kiai. They are smaller in the frame and sometimes overlap with the main pair. Only the main pair in front follows the timeline below.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 5.0 s: The WHITE player lifts both hands a little; the RED player steps diagonally forward and the RED player's shinai swings across and lands flat on the RIGHT side of the WHITE player's do (chest armor). Then the RED player runs straight past the WHITE player; both turn around and face each other again in chudan, so now the RED and WHITE players are on the opposite sides of the frame from before.
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_014　1回打つ　／　道場（ほかに誰もいない）

- 赤の最初の位置: **左**　服: 赤が白い道着・白が紺　年代: 大人　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: 4.0秒 WHITE=R 面(men) 当たる

最初の画像:

```
Photo, a smartphone on a stand at chest height, about 5 m away, exactly side-on to the players, a quiet Japanese dojo with a wooden floor and plain walls. Two adult kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the RED player with a RED tasuki ribbon on the back of the do, wearing white keikogi and white hakama. RIGHT: the WHITE player with a WHITE tasuki ribbon, wearing dark navy keikogi and hakama. There is nobody else in the room. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real adult kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a quiet Japanese dojo with a wooden floor and plain walls. Camera: a smartphone on a stand at chest height, about 5 m away, exactly side-on to the players. Both main players are fully visible from head to feet for the whole video.

Main players: two adult kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and white keikogi and white hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the RED player is on the LEFT of the frame and the WHITE player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: There is nobody else in the room.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 4.0 s: The WHITE player steps in with one short fumikomi and strikes men: the WHITE player's shinai comes DOWN and lands on the top center of the RED player's men (top of the head).
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_015　1回打つ　／　大会会場（隣のコートで別の試合）

- 赤の最初の位置: **右**　服: 2人とも白い道着　年代: 高校生　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: 3.0秒 RED=R 小手面（連続）(kotemen) 当たる

最初の画像:

```
Photo, a smartphone on a stand at the edge of the court, about 1.5 m high, slightly diagonal (about 30 degrees) to the players, a large tournament hall with several kendo courts side by side, white tape lines on the floor. Two high school kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the WHITE player with a WHITE tasuki ribbon on the back of the do, wearing white keikogi and white hakama. RIGHT: the RED player with a RED tasuki ribbon, wearing white keikogi and white hakama. Three referees stand on the main court. Beyond the main court, another match is going on in the next court with its own two players and referees. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real high school kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a large tournament hall with several kendo courts side by side, white tape lines on the floor. Camera: a smartphone on a stand at the edge of the court, about 1.5 m high, slightly diagonal (about 30 degrees) to the players. Both main players are fully visible from head to feet for the whole video.

Main players: two high school kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and white keikogi and white hakama. The WHITE player wears a WHITE tasuki ribbon and white keikogi and white hakama. At the start the WHITE player is on the LEFT of the frame and the RED player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Three referees stand on the main court. Beyond the main court, another match is going on in the next court with its own two players and referees. Around 5.5 s a person in a tracksuit walks across the foreground from one side to the other.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 3.0 s: The RED player strikes the WHITE player's RIGHT kote and, without stopping, goes straight on to men: first the shinai lands on the kote, about half a second later the RED player's shinai comes DOWN and lands on the top center of the WHITE player's men (top of the head).
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_016　1回打つ　／　学校の体育館・試合（審判3人）

- 赤の最初の位置: **右**　服: 2人とも紺　年代: 大人　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: 4.5秒 WHITE=L 小手胴（連続）(kotedo) 当たる

最初の画像:

```
Photo, a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players, a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Two adult kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the WHITE player with a WHITE tasuki ribbon on the back of the do, wearing dark navy keikogi and hakama. RIGHT: the RED player with a RED tasuki ribbon, wearing dark navy keikogi and hakama. Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real adult kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Camera: a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players. Both main players are fully visible from head to feet for the whole video.

Main players: two adult kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and dark navy keikogi and hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the WHITE player is on the LEFT of the frame and the RED player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Around 3.5 s one referee walks between the camera and the players for about one second, partly hiding them. The referees do not raise their flags.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 4.5 s: The WHITE player strikes the RED player's RIGHT kote; the RED player raises both hands to defend, and without stopping the WHITE player's shinai swings across and lands flat on the RIGHT side of the RED player's do (chest armor).
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_017　1回打つ　／　学校の体育館・試合（審判3人）

- 赤の最初の位置: **左**　服: 2人とも紺　年代: 大人　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: 2.5秒 RED=L 面面（連続）(menmen) 当たる

最初の画像:

```
Photo, a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players, a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Two adult kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the RED player with a RED tasuki ribbon on the back of the do, wearing dark navy keikogi and hakama. RIGHT: the WHITE player with a WHITE tasuki ribbon, wearing dark navy keikogi and hakama. Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real adult kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Camera: a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players. Both main players are fully visible from head to feet for the whole video.

Main players: two adult kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and dark navy keikogi and hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the RED player is on the LEFT of the frame and the WHITE player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Around 5.0 s one referee walks between the camera and the players for about one second, partly hiding them. The referees do not raise their flags.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 2.5 s: The RED player strikes men while the WHITE player steps back, then steps in again at once and strikes men a second time; both times the RED player's shinai comes DOWN and lands on the top center of the WHITE player's men (top of the head).
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_018　当たらない打ち　／　道場の稽古（奥で別の組が打っている）

- 赤の最初の位置: **左**　服: 赤が白い道着・白が紺　年代: 高校生　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: 5.5秒 WHITE=R 面（受けられた）(men) 当たらない

最初の画像:

```
Photo, a smartphone on a stand at chest height, about 5 m away, side-on to the main pair, a Japanese dojo with a wooden floor during group practice. Two high school kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the RED player with a RED tasuki ribbon on the back of the do, wearing white keikogi and white hakama. RIGHT: the WHITE player with a WHITE tasuki ribbon, wearing dark navy keikogi and hakama. Behind the main pair, two other pairs in the same kind of bogu practice their own strikes at the same time, with their own kiai. They are smaller in the frame and sometimes overlap with the main pair. Only the main pair in front follows the timeline below. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real high school kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese dojo with a wooden floor during group practice. Camera: a smartphone on a stand at chest height, about 5 m away, side-on to the main pair. Both main players are fully visible from head to feet for the whole video.

Main players: two high school kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and white keikogi and white hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the RED player is on the LEFT of the frame and the WHITE player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Behind the main pair, two other pairs in the same kind of bogu practice their own strikes at the same time, with their own kiai. They are smaller in the frame and sometimes overlap with the main pair. Only the main pair in front follows the timeline below.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 5.5 s: The WHITE player steps in and strikes men, but the RED player raises the shinai and blocks: the WHITE player's shinai hits the RED player's shinai above the head and does NOT touch the men.
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_019　当たらない打ち　／　大会会場（隣のコートで別の試合）

- 赤の最初の位置: **右**　服: 2人とも白い道着　年代: 大人　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: 3.5秒 RED=R 小手（外れた）(kote) 当たらない

最初の画像:

```
Photo, a smartphone on a stand at the edge of the court, about 1.5 m high, slightly diagonal (about 30 degrees) to the players, a large tournament hall with several kendo courts side by side, white tape lines on the floor. Two adult kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the WHITE player with a WHITE tasuki ribbon on the back of the do, wearing white keikogi and white hakama. RIGHT: the RED player with a RED tasuki ribbon, wearing white keikogi and white hakama. Three referees stand on the main court. Beyond the main court, another match is going on in the next court with its own two players and referees. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real adult kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a large tournament hall with several kendo courts side by side, white tape lines on the floor. Camera: a smartphone on a stand at the edge of the court, about 1.5 m high, slightly diagonal (about 30 degrees) to the players. Both main players are fully visible from head to feet for the whole video.

Main players: two adult kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and white keikogi and white hakama. The WHITE player wears a WHITE tasuki ribbon and white keikogi and white hakama. At the start the WHITE player is on the LEFT of the frame and the RED player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Three referees stand on the main court. Beyond the main court, another match is going on in the next court with its own two players and referees. Around 3.0 s a person in a tracksuit walks across the foreground from one side to the other.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 3.5 s: The RED player strikes at the WHITE player's kote, but the WHITE player pulls the hands back and the RED player's shinai misses, hitting only the air.
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_020　当たらない打ち　／　学校の体育館・試合（審判3人）

- 赤の最初の位置: **右**　服: 2人とも紺　年代: 大人　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: 5.0秒 WHITE=L 面（受けられた）(men) 当たらない

最初の画像:

```
Photo, a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players, a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Two adult kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the WHITE player with a WHITE tasuki ribbon on the back of the do, wearing dark navy keikogi and hakama. RIGHT: the RED player with a RED tasuki ribbon, wearing dark navy keikogi and hakama. Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real adult kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Camera: a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players. Both main players are fully visible from head to feet for the whole video.

Main players: two adult kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and dark navy keikogi and hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the WHITE player is on the LEFT of the frame and the RED player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Around 4.5 s one referee walks between the camera and the players for about one second, partly hiding them. The referees do not raise their flags.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 5.0 s: The WHITE player steps in and strikes men, but the RED player raises the shinai and blocks: the WHITE player's shinai hits the RED player's shinai above the head and does NOT touch the men.
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_021　2回打つ　／　道場の稽古（奥で別の組が打っている）

- 赤の最初の位置: **左**　服: 2人とも紺　年代: 高校生　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: 2.5秒 RED=L 小手(kote) 当たる／5.5秒 WHITE=R 面(men) 当たる

最初の画像:

```
Photo, a smartphone on a stand at chest height, about 5 m away, side-on to the main pair, a Japanese dojo with a wooden floor during group practice. Two high school kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the RED player with a RED tasuki ribbon on the back of the do, wearing dark navy keikogi and hakama. RIGHT: the WHITE player with a WHITE tasuki ribbon, wearing dark navy keikogi and hakama. Behind the main pair, two other pairs in the same kind of bogu practice their own strikes at the same time, with their own kiai. They are smaller in the frame and sometimes overlap with the main pair. Only the main pair in front follows the timeline below. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real high school kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese dojo with a wooden floor during group practice. Camera: a smartphone on a stand at chest height, about 5 m away, side-on to the main pair. Both main players are fully visible from head to feet for the whole video.

Main players: two high school kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and dark navy keikogi and hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the RED player is on the LEFT of the frame and the WHITE player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Behind the main pair, two other pairs in the same kind of bogu practice their own strikes at the same time, with their own kiai. They are smaller in the frame and sometimes overlap with the main pair. Only the main pair in front follows the timeline below.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 2.5 s: The RED player steps in with a small, quick strike: the RED player's shinai lands on the WHITE player's RIGHT kote (right wrist glove).
about 5.5 s: The WHITE player steps in with one short fumikomi and strikes men: the WHITE player's shinai comes DOWN and lands on the top center of the RED player's men (top of the head).
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_022　2回打つ　／　道場（ほかに誰もいない）

- 赤の最初の位置: **左**　服: 赤が白い道着・白が紺　年代: 大人　左右の入れ替わり: あり
- 予定の打ち（照合用。正解ではない）: 3.0秒 WHITE=R 面(men) 当たる／6.0秒 RED=R 胴(do) 当たる

最初の画像:

```
Photo, a smartphone on a stand at chest height, about 5 m away, exactly side-on to the players, a quiet Japanese dojo with a wooden floor and plain walls. Two adult kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the RED player with a RED tasuki ribbon on the back of the do, wearing white keikogi and white hakama. RIGHT: the WHITE player with a WHITE tasuki ribbon, wearing dark navy keikogi and hakama. There is nobody else in the room. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real adult kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a quiet Japanese dojo with a wooden floor and plain walls. Camera: a smartphone on a stand at chest height, about 5 m away, exactly side-on to the players. Both main players are fully visible from head to feet for the whole video.

Main players: two adult kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and white keikogi and white hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the RED player is on the LEFT of the frame and the WHITE player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: There is nobody else in the room.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 3.0 s: The WHITE player steps in with one short fumikomi and strikes men: the WHITE player's shinai comes DOWN and lands on the top center of the RED player's men (top of the head). Then the WHITE player runs straight past the RED player; both turn around and face each other again in chudan, so now the RED and WHITE players are on the opposite sides of the frame from before.
about 6.0 s: The WHITE player lifts both hands a little; the RED player steps diagonally forward and the RED player's shinai swings across and lands flat on the RIGHT side of the WHITE player's do (chest armor).
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_023　2回打つ　／　大会会場（隣のコートで別の試合）

- 赤の最初の位置: **右**　服: 2人とも白い道着　年代: 大人　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: 2.5秒 RED=R 面（受けられた）(men) 当たらない／5.0秒 RED=R 小手(kote) 当たる

最初の画像:

```
Photo, a smartphone on a stand at the edge of the court, about 1.5 m high, slightly diagonal (about 30 degrees) to the players, a large tournament hall with several kendo courts side by side, white tape lines on the floor. Two adult kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the WHITE player with a WHITE tasuki ribbon on the back of the do, wearing white keikogi and white hakama. RIGHT: the RED player with a RED tasuki ribbon, wearing white keikogi and white hakama. Three referees stand on the main court. Beyond the main court, another match is going on in the next court with its own two players and referees. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real adult kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a large tournament hall with several kendo courts side by side, white tape lines on the floor. Camera: a smartphone on a stand at the edge of the court, about 1.5 m high, slightly diagonal (about 30 degrees) to the players. Both main players are fully visible from head to feet for the whole video.

Main players: two adult kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and white keikogi and white hakama. The WHITE player wears a WHITE tasuki ribbon and white keikogi and white hakama. At the start the WHITE player is on the LEFT of the frame and the RED player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Three referees stand on the main court. Beyond the main court, another match is going on in the next court with its own two players and referees. Around 3.5 s a person in a tracksuit walks across the foreground from one side to the other.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 2.5 s: The RED player steps in and strikes men, but the WHITE player raises the shinai and blocks: the RED player's shinai hits the WHITE player's shinai above the head and does NOT touch the men.
about 5.0 s: The RED player steps in with a small, quick strike: the RED player's shinai lands on the WHITE player's RIGHT kote (right wrist glove).
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_024　2回打つ　／　学校の体育館・試合（審判3人）

- 赤の最初の位置: **右**　服: 2人とも紺　年代: 高校生　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: 3.0秒 WHITE=L 引き面(men) 当たる／6.0秒 RED=R 面(men) 当たる

最初の画像:

```
Photo, a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players, a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Two high school kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the WHITE player with a WHITE tasuki ribbon on the back of the do, wearing dark navy keikogi and hakama. RIGHT: the RED player with a RED tasuki ribbon, wearing dark navy keikogi and hakama. Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real high school kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Camera: a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players. Both main players are fully visible from head to feet for the whole video.

Main players: two high school kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and dark navy keikogi and hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the WHITE player is on the LEFT of the frame and the RED player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Around 5.0 s one referee walks between the camera and the players for about one second, partly hiding them. The referees do not raise their flags.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 3.0 s: The two stand close in tsubazeriai. The WHITE player pushes the RED player's hands down, then steps BACKWARD and strikes while moving back: the WHITE player's shinai comes DOWN and lands on the top center of the RED player's men (top of the head).
about 6.0 s: The RED player steps in with one short fumikomi and strikes men: the RED player's shinai comes DOWN and lands on the top center of the WHITE player's men (top of the head).
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_025　2回打つ　／　学校の体育館・試合（審判3人）

- 赤の最初の位置: **左**　服: 2人とも紺　年代: 大人　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: 2.5秒 WHITE=R 小手（外れた）(kote) 当たらない／5.5秒 RED=L 出ばな面(men) 当たる

最初の画像:

```
Photo, a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players, a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Two adult kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the RED player with a RED tasuki ribbon on the back of the do, wearing dark navy keikogi and hakama. RIGHT: the WHITE player with a WHITE tasuki ribbon, wearing dark navy keikogi and hakama. Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real adult kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Camera: a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players. Both main players are fully visible from head to feet for the whole video.

Main players: two adult kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and dark navy keikogi and hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the RED player is on the LEFT of the frame and the WHITE player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Around 4.0 s one referee walks between the camera and the players for about one second, partly hiding them. The referees do not raise their flags.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 2.5 s: The WHITE player strikes at the RED player's kote, but the RED player pulls the hands back and the WHITE player's shinai misses, hitting only the air.
about 5.5 s: The WHITE player starts to step forward and lift the hands to attack; at that very moment the RED player strikes first: the RED player's shinai comes DOWN and lands on the top center of the WHITE player's men (top of the head), before the WHITE player's attack comes down.
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_026　2回打つ　／　道場の稽古（奥で別の組が打っている）

- 赤の最初の位置: **左**　服: 赤が白い道着・白が紺　年代: 大人　左右の入れ替わり: あり
- 予定の打ち（照合用。正解ではない）: 3.5秒 RED=L 面(men) 当たる／6.5秒 WHITE=L 面(men) 当たる

最初の画像:

```
Photo, a smartphone on a stand at chest height, about 5 m away, side-on to the main pair, a Japanese dojo with a wooden floor during group practice. Two adult kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the RED player with a RED tasuki ribbon on the back of the do, wearing white keikogi and white hakama. RIGHT: the WHITE player with a WHITE tasuki ribbon, wearing dark navy keikogi and hakama. Behind the main pair, two other pairs in the same kind of bogu practice their own strikes at the same time, with their own kiai. They are smaller in the frame and sometimes overlap with the main pair. Only the main pair in front follows the timeline below. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real adult kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese dojo with a wooden floor during group practice. Camera: a smartphone on a stand at chest height, about 5 m away, side-on to the main pair. Both main players are fully visible from head to feet for the whole video.

Main players: two adult kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and white keikogi and white hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the RED player is on the LEFT of the frame and the WHITE player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Behind the main pair, two other pairs in the same kind of bogu practice their own strikes at the same time, with their own kiai. They are smaller in the frame and sometimes overlap with the main pair. Only the main pair in front follows the timeline below.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 3.5 s: The RED player steps in with one short fumikomi and strikes men: the RED player's shinai comes DOWN and lands on the top center of the WHITE player's men (top of the head). Then the RED player runs straight past the WHITE player; both turn around and face each other again in chudan, so now the RED and WHITE players are on the opposite sides of the frame from before.
about 6.5 s: The WHITE player steps in with one short fumikomi and strikes men: the WHITE player's shinai comes DOWN and lands on the top center of the RED player's men (top of the head).
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_027　応じ技　／　大会会場（隣のコートで別の試合）

- 赤の最初の位置: **右**　服: 2人とも白い道着　年代: 高校生　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: 5.0秒 WHITE=L （面抜き胴の先の打ち）(men) 当たらない／5.6秒 RED=R 面抜き胴(do) 当たる

最初の画像:

```
Photo, a smartphone on a stand at the edge of the court, about 1.5 m high, slightly diagonal (about 30 degrees) to the players, a large tournament hall with several kendo courts side by side, white tape lines on the floor. Two high school kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the WHITE player with a WHITE tasuki ribbon on the back of the do, wearing white keikogi and white hakama. RIGHT: the RED player with a RED tasuki ribbon, wearing white keikogi and white hakama. Three referees stand on the main court. Beyond the main court, another match is going on in the next court with its own two players and referees. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real high school kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a large tournament hall with several kendo courts side by side, white tape lines on the floor. Camera: a smartphone on a stand at the edge of the court, about 1.5 m high, slightly diagonal (about 30 degrees) to the players. Both main players are fully visible from head to feet for the whole video.

Main players: two high school kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and white keikogi and white hakama. The WHITE player wears a WHITE tasuki ribbon and white keikogi and white hakama. At the start the WHITE player is on the LEFT of the frame and the RED player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Three referees stand on the main court. Beyond the main court, another match is going on in the next court with its own two players and referees. Around 4.5 s a person in a tracksuit walks across the foreground from one side to the other.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 5.0 s: The WHITE player strikes men at the RED player. The RED player moves diagonally forward so the WHITE player's shinai misses and hits nothing, and in the same motion the RED player's shinai swings across and lands flat on the RIGHT side of the WHITE player's do (chest armor).
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_028　応じ技　／　学校の体育館・試合（審判3人）

- 赤の最初の位置: **右**　服: 2人とも紺　年代: 大人　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: 4.0秒 RED=R （小手抜き面の先の打ち）(kote) 当たらない／4.6秒 WHITE=L 小手抜き面(men) 当たる

最初の画像:

```
Photo, a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players, a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Two adult kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the WHITE player with a WHITE tasuki ribbon on the back of the do, wearing dark navy keikogi and hakama. RIGHT: the RED player with a RED tasuki ribbon, wearing dark navy keikogi and hakama. Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real adult kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Camera: a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players. Both main players are fully visible from head to feet for the whole video.

Main players: two adult kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and dark navy keikogi and hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the WHITE player is on the LEFT of the frame and the RED player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Around 2.5 s one referee walks between the camera and the players for about one second, partly hiding them. The referees do not raise their flags.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 4.0 s: The RED player strikes at the WHITE player's kote. The WHITE player lifts both hands so the RED player's shinai misses, and from that raised position the WHITE player's shinai comes DOWN and lands on the top center of the RED player's men (top of the head).
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_029　応じ技　／　道場の稽古（奥で別の組が打っている）

- 赤の最初の位置: **左**　服: 2人とも紺　年代: 大人　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: 3.0秒 WHITE=R （小手すり上げ面の先の打ち）(kote) 当たらない／3.6秒 RED=L 小手すり上げ面(men) 当たる

最初の画像:

```
Photo, a smartphone on a stand at chest height, about 5 m away, side-on to the main pair, a Japanese dojo with a wooden floor during group practice. Two adult kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the RED player with a RED tasuki ribbon on the back of the do, wearing dark navy keikogi and hakama. RIGHT: the WHITE player with a WHITE tasuki ribbon, wearing dark navy keikogi and hakama. Behind the main pair, two other pairs in the same kind of bogu practice their own strikes at the same time, with their own kiai. They are smaller in the frame and sometimes overlap with the main pair. Only the main pair in front follows the timeline below. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real adult kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese dojo with a wooden floor during group practice. Camera: a smartphone on a stand at chest height, about 5 m away, side-on to the main pair. Both main players are fully visible from head to feet for the whole video.

Main players: two adult kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and dark navy keikogi and hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the RED player is on the LEFT of the frame and the WHITE player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Behind the main pair, two other pairs in the same kind of bogu practice their own strikes at the same time, with their own kiai. They are smaller in the frame and sometimes overlap with the main pair. Only the main pair in front follows the timeline below.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 3.0 s: The WHITE player strikes at the RED player's kote. The RED player slides the WHITE player's shinai up and aside with a small arc of the RED player's own shinai, and in the same smooth motion the RED player's shinai comes DOWN and lands on the top center of the WHITE player's men (top of the head).
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_030　応じ技　／　道場（ほかに誰もいない）

- 赤の最初の位置: **左**　服: 赤が白い道着・白が紺　年代: 高校生　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: 4.5秒 RED=L （面返し胴の先の打ち）(men) 当たらない／5.1秒 WHITE=R 面返し胴(do) 当たる

最初の画像:

```
Photo, a smartphone on a stand at chest height, about 5 m away, exactly side-on to the players, a quiet Japanese dojo with a wooden floor and plain walls. Two high school kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the RED player with a RED tasuki ribbon on the back of the do, wearing white keikogi and white hakama. RIGHT: the WHITE player with a WHITE tasuki ribbon, wearing dark navy keikogi and hakama. There is nobody else in the room. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real high school kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a quiet Japanese dojo with a wooden floor and plain walls. Camera: a smartphone on a stand at chest height, about 5 m away, exactly side-on to the players. Both main players are fully visible from head to feet for the whole video.

Main players: two high school kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and white keikogi and white hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the RED player is on the LEFT of the frame and the WHITE player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: There is nobody else in the room.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 4.5 s: The RED player strikes men at the WHITE player. The WHITE player meets the RED player's shinai above the head with the WHITE player's own shinai, turns the wrists, and the WHITE player's shinai swings across and lands flat on the RIGHT side of the RED player's do (chest armor).
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_031　応じ技　／　大会会場（隣のコートで別の試合）

- 赤の最初の位置: **右**　服: 2人とも白い道着　年代: 大人　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: 2.5秒 WHITE=L （小手返し面の先の打ち）(kote) 当たらない／3.1秒 RED=R 小手返し面(men) 当たる

最初の画像:

```
Photo, a smartphone on a stand at the edge of the court, about 1.5 m high, slightly diagonal (about 30 degrees) to the players, a large tournament hall with several kendo courts side by side, white tape lines on the floor. Two adult kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the WHITE player with a WHITE tasuki ribbon on the back of the do, wearing white keikogi and white hakama. RIGHT: the RED player with a RED tasuki ribbon, wearing white keikogi and white hakama. Three referees stand on the main court. Beyond the main court, another match is going on in the next court with its own two players and referees. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real adult kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a large tournament hall with several kendo courts side by side, white tape lines on the floor. Camera: a smartphone on a stand at the edge of the court, about 1.5 m high, slightly diagonal (about 30 degrees) to the players. Both main players are fully visible from head to feet for the whole video.

Main players: two adult kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and white keikogi and white hakama. The WHITE player wears a WHITE tasuki ribbon and white keikogi and white hakama. At the start the WHITE player is on the LEFT of the frame and the RED player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Three referees stand on the main court. Beyond the main court, another match is going on in the next court with its own two players and referees. Around 5.0 s a person in a tracksuit walks across the foreground from one side to the other.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 2.5 s: The WHITE player strikes at the RED player's kote. The RED player catches the WHITE player's shinai with the RED player's own shinai, turns the wrists, and the RED player's shinai comes DOWN and lands on the top center of the WHITE player's men (top of the head).
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_032　相面　／　学校の体育館・試合（審判3人）

- 赤の最初の位置: **右**　服: 2人とも紺　年代: 大人　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: 5.5秒 RED=R 相面(men) 分からない／5.5秒 WHITE=L 相面(men) 分からない

最初の画像:

```
Photo, a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players, a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Two adult kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the WHITE player with a WHITE tasuki ribbon on the back of the do, wearing dark navy keikogi and hakama. RIGHT: the RED player with a RED tasuki ribbon, wearing dark navy keikogi and hakama. Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real adult kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Camera: a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players. Both main players are fully visible from head to feet for the whole video.

Main players: two adult kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and dark navy keikogi and hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the WHITE player is on the LEFT of the frame and the RED player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Around 4.0 s one referee walks between the camera and the players for about one second, partly hiding them. The referees do not raise their flags.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 5.5 s: Both players strike men at the same moment, each stepping in with one fumikomi; the two shinai cross in the air and both come down near the other's men.
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_033　相面　／　学校の体育館・試合（審判3人）

- 赤の最初の位置: **左**　服: 2人とも紺　年代: 高校生　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: 3.5秒 RED=L 相面(men) 分からない／3.5秒 WHITE=R 相面(men) 分からない

最初の画像:

```
Photo, a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players, a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Two high school kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the RED player with a RED tasuki ribbon on the back of the do, wearing dark navy keikogi and hakama. RIGHT: the WHITE player with a WHITE tasuki ribbon, wearing dark navy keikogi and hakama. Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real high school kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Camera: a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players. Both main players are fully visible from head to feet for the whole video.

Main players: two high school kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and dark navy keikogi and hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the RED player is on the LEFT of the frame and the WHITE player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Around 3.0 s one referee walks between the camera and the players for about one second, partly hiding them. The referees do not raise their flags.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 3.5 s: Both players strike men at the same moment, each stepping in with one fumikomi; the two shinai cross in the air and both come down near the other's men.
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_034　打たない　／　道場の稽古（奥で別の組が打っている）

- 赤の最初の位置: **左**　服: 赤が白い道着・白が紺　年代: 大人　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: なし（印0）
- 予定の打たない動き: 5.0秒 攻め（前に出るだけ）（WHITE）

最初の画像:

```
Photo, a smartphone on a stand at chest height, about 5 m away, side-on to the main pair, a Japanese dojo with a wooden floor during group practice. Two adult kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the RED player with a RED tasuki ribbon on the back of the do, wearing white keikogi and white hakama. RIGHT: the WHITE player with a WHITE tasuki ribbon, wearing dark navy keikogi and hakama. Behind the main pair, two other pairs in the same kind of bogu practice their own strikes at the same time, with their own kiai. They are smaller in the frame and sometimes overlap with the main pair. Only the main pair in front follows the timeline below. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real adult kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese dojo with a wooden floor during group practice. Camera: a smartphone on a stand at chest height, about 5 m away, side-on to the main pair. Both main players are fully visible from head to feet for the whole video.

Main players: two adult kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and white keikogi and white hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the RED player is on the LEFT of the frame and the WHITE player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Behind the main pair, two other pairs in the same kind of bogu practice their own strikes at the same time, with their own kiai. They are smaller in the frame and sometimes overlap with the main pair. Only the main pair in front follows the timeline below.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 5.0 s: The WHITE player presses forward with the shinai tip and takes a small step in; the RED player steps back. Nobody strikes.
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_035　打たない　／　大会会場（隣のコートで別の試合）

- 赤の最初の位置: **右**　服: 2人とも白い道着　年代: 大人　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: なし（印0）
- 予定の打たない動き: 4.0秒 打つふり（RED）

最初の画像:

```
Photo, a smartphone on a stand at the edge of the court, about 1.5 m high, slightly diagonal (about 30 degrees) to the players, a large tournament hall with several kendo courts side by side, white tape lines on the floor. Two adult kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the WHITE player with a WHITE tasuki ribbon on the back of the do, wearing white keikogi and white hakama. RIGHT: the RED player with a RED tasuki ribbon, wearing white keikogi and white hakama. Three referees stand on the main court. Beyond the main court, another match is going on in the next court with its own two players and referees. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real adult kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a large tournament hall with several kendo courts side by side, white tape lines on the floor. Camera: a smartphone on a stand at the edge of the court, about 1.5 m high, slightly diagonal (about 30 degrees) to the players. Both main players are fully visible from head to feet for the whole video.

Main players: two adult kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and white keikogi and white hakama. The WHITE player wears a WHITE tasuki ribbon and white keikogi and white hakama. At the start the WHITE player is on the LEFT of the frame and the RED player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Three referees stand on the main court. Beyond the main court, another match is going on in the next court with its own two players and referees. Around 2.5 s a person in a tracksuit walks across the foreground from one side to the other.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 4.0 s: The RED player makes a small fake: the shoulders and the shinai tip twitch upward as if to strike, but the RED player does not strike and does not step in.
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_036　打たない　／　学校の体育館・試合（審判3人）

- 赤の最初の位置: **右**　服: 2人とも紺　年代: 高校生　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: なし（印0）
- 予定の打たない動き: 3.0秒 つば競り→分かれる（WHITE）

最初の画像:

```
Photo, a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players, a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Two high school kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the WHITE player with a WHITE tasuki ribbon on the back of the do, wearing dark navy keikogi and hakama. RIGHT: the RED player with a RED tasuki ribbon, wearing dark navy keikogi and hakama. Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real high school kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Camera: a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players. Both main players are fully visible from head to feet for the whole video.

Main players: two high school kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and dark navy keikogi and hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the WHITE player is on the LEFT of the frame and the RED player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Around 5.5 s one referee walks between the camera and the players for about one second, partly hiding them. The referees do not raise their flags.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 3.0 s: The two come close into tsubazeriai and push each other for about two seconds, then both step back apart to normal distance without striking.
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_037　打たない　／　道場の稽古（奥で別の組が打っている）

- 赤の最初の位置: **左**　服: 2人とも紺　年代: 大人　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: なし（印0）
- 予定の打たない動き: 4.5秒 上段に構えて戻す（RED）

最初の画像:

```
Photo, a smartphone on a stand at chest height, about 5 m away, side-on to the main pair, a Japanese dojo with a wooden floor during group practice. Two adult kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the RED player with a RED tasuki ribbon on the back of the do, wearing dark navy keikogi and hakama. RIGHT: the WHITE player with a WHITE tasuki ribbon, wearing dark navy keikogi and hakama. Behind the main pair, two other pairs in the same kind of bogu practice their own strikes at the same time, with their own kiai. They are smaller in the frame and sometimes overlap with the main pair. Only the main pair in front follows the timeline below. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real adult kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese dojo with a wooden floor during group practice. Camera: a smartphone on a stand at chest height, about 5 m away, side-on to the main pair. Both main players are fully visible from head to feet for the whole video.

Main players: two adult kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and dark navy keikogi and hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the RED player is on the LEFT of the frame and the WHITE player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Behind the main pair, two other pairs in the same kind of bogu practice their own strikes at the same time, with their own kiai. They are smaller in the frame and sometimes overlap with the main pair. Only the main pair in front follows the timeline below.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 4.5 s: The RED player raises the shinai into jodan-no-kamae above the head, holds it for a second, and lowers it back to chudan. Nobody strikes.
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_038　打たない　／　道場（ほかに誰もいない）

- 赤の最初の位置: **左**　服: 赤が白い道着・白が紺　年代: 大人　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: なし（印0）
- 予定の打たない動き: 2.5秒 開始線に戻る（WHITE）

最初の画像:

```
Photo, a smartphone on a stand at chest height, about 5 m away, exactly side-on to the players, a quiet Japanese dojo with a wooden floor and plain walls. Two adult kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the RED player with a RED tasuki ribbon on the back of the do, wearing white keikogi and white hakama. RIGHT: the WHITE player with a WHITE tasuki ribbon, wearing dark navy keikogi and hakama. There is nobody else in the room. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real adult kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a quiet Japanese dojo with a wooden floor and plain walls. Camera: a smartphone on a stand at chest height, about 5 m away, exactly side-on to the players. Both main players are fully visible from head to feet for the whole video.

Main players: two adult kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and white keikogi and white hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the RED player is on the LEFT of the frame and the WHITE player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: There is nobody else in the room.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 2.5 s: Both lower the shinai tips and walk back to their starting lines, turn, and face each other in chudan again. Nobody strikes.
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_039　打たない　／　大会会場（隣のコートで別の試合）

- 赤の最初の位置: **右**　服: 2人とも白い道着　年代: 高校生　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: なし（印0）
- 予定の打たない動き: 5.5秒 回り込む（RED）

最初の画像:

```
Photo, a smartphone on a stand at the edge of the court, about 1.5 m high, slightly diagonal (about 30 degrees) to the players, a large tournament hall with several kendo courts side by side, white tape lines on the floor. Two high school kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the WHITE player with a WHITE tasuki ribbon on the back of the do, wearing white keikogi and white hakama. RIGHT: the RED player with a RED tasuki ribbon, wearing white keikogi and white hakama. Three referees stand on the main court. Beyond the main court, another match is going on in the next court with its own two players and referees. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real high school kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a large tournament hall with several kendo courts side by side, white tape lines on the floor. Camera: a smartphone on a stand at the edge of the court, about 1.5 m high, slightly diagonal (about 30 degrees) to the players. Both main players are fully visible from head to feet for the whole video.

Main players: two high school kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and white keikogi and white hakama. The WHITE player wears a WHITE tasuki ribbon and white keikogi and white hakama. At the start the WHITE player is on the LEFT of the frame and the RED player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Three referees stand on the main court. Beyond the main court, another match is going on in the next court with its own two players and referees. Around 4.0 s a person in a tracksuit walks across the foreground from one side to the other.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 5.5 s: Both move sideways in a slow half circle around each other with small suri-ashi steps, keeping chudan. Nobody strikes.
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_040　打たない　／　学校の体育館・試合（審判3人）

- 赤の最初の位置: **右**　服: 2人とも紺　年代: 大人　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: なし（印0）
- 予定の打たない動き: 2.5秒 攻め（前に出るだけ）（RED）／5.0秒 打つふり（WHITE）

最初の画像:

```
Photo, a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players, a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Two adult kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the WHITE player with a WHITE tasuki ribbon on the back of the do, wearing dark navy keikogi and hakama. RIGHT: the RED player with a RED tasuki ribbon, wearing dark navy keikogi and hakama. Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real adult kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Camera: a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players. Both main players are fully visible from head to feet for the whole video.

Main players: two adult kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and dark navy keikogi and hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the WHITE player is on the LEFT of the frame and the RED player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Around 3.0 s one referee walks between the camera and the players for about one second, partly hiding them. The referees do not raise their flags.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 2.5 s: The RED player presses forward with the shinai tip and takes a small step in; the WHITE player steps back. Nobody strikes.
about 5.0 s: The WHITE player makes a small fake: the shoulders and the shinai tip twitch upward as if to strike, but the WHITE player does not strike and does not step in.
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_041　打たない　／　学校の体育館・試合（審判3人）

- 赤の最初の位置: **左**　服: 2人とも紺　年代: 大人　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: なし（印0）
- 予定の打たない動き: 2.0秒 回り込む（RED）／4.5秒 つば競り→分かれる（RED）

最初の画像:

```
Photo, a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players, a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Two adult kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the RED player with a RED tasuki ribbon on the back of the do, wearing dark navy keikogi and hakama. RIGHT: the WHITE player with a WHITE tasuki ribbon, wearing dark navy keikogi and hakama. Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real adult kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Camera: a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players. Both main players are fully visible from head to feet for the whole video.

Main players: two adult kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and dark navy keikogi and hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the RED player is on the LEFT of the frame and the WHITE player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Around 4.5 s one referee walks between the camera and the players for about one second, partly hiding them. The referees do not raise their flags.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 2.0 s: Both move sideways in a slow half circle around each other with small suri-ashi steps, keeping chudan. Nobody strikes.
about 4.5 s: The two come close into tsubazeriai and push each other for about two seconds, then both step back apart to normal distance without striking.
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_042　打たない（奥の組だけ打つ）　／　道場の稽古（奥で別の組が打っている）

- 赤の最初の位置: **左**　服: 赤が白い道着・白が紺　年代: 高校生　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: なし（印0）
- 予定の打たない動き: 2.5秒 攻め（前に出るだけ）（WHITE）／5.0秒 打つふり（RED）

最初の画像:

```
Photo, a smartphone on a stand at chest height, about 5 m away, side-on to the main pair, a Japanese dojo with a wooden floor during group practice. Two high school kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the RED player with a RED tasuki ribbon on the back of the do, wearing white keikogi and white hakama. RIGHT: the WHITE player with a WHITE tasuki ribbon, wearing dark navy keikogi and hakama. Behind the main pair, two other pairs in the same kind of bogu practice their own strikes at the same time, with their own kiai. They are smaller in the frame and sometimes overlap with the main pair. Only the main pair in front follows the timeline below. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real high school kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese dojo with a wooden floor during group practice. Camera: a smartphone on a stand at chest height, about 5 m away, side-on to the main pair. Both main players are fully visible from head to feet for the whole video.

Main players: two high school kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and white keikogi and white hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the RED player is on the LEFT of the frame and the WHITE player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Behind the main pair, two other pairs in the same kind of bogu practice their own strikes at the same time, with their own kiai. They are smaller in the frame and sometimes overlap with the main pair. Only the main pair in front follows the timeline below.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 2.5 s: The WHITE player presses forward with the shinai tip and takes a small step in; the RED player steps back. Nobody strikes.
about 5.0 s: The RED player makes a small fake: the shoulders and the shinai tip twitch upward as if to strike, but the RED player does not strike and does not step in.
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_043　打たない（奥の組だけ打つ）　／　道場の稽古（奥で別の組が打っている）

- 赤の最初の位置: **右**　服: 2人とも白い道着　年代: 大人　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: なし（印0）
- 予定の打たない動き: 3.0秒 回り込む（RED）

最初の画像:

```
Photo, a smartphone on a stand at chest height, about 5 m away, side-on to the main pair, a Japanese dojo with a wooden floor during group practice. Two adult kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the WHITE player with a WHITE tasuki ribbon on the back of the do, wearing white keikogi and white hakama. RIGHT: the RED player with a RED tasuki ribbon, wearing white keikogi and white hakama. Behind the main pair, two other pairs in the same kind of bogu practice their own strikes at the same time, with their own kiai. They are smaller in the frame and sometimes overlap with the main pair. Only the main pair in front follows the timeline below. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real adult kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese dojo with a wooden floor during group practice. Camera: a smartphone on a stand at chest height, about 5 m away, side-on to the main pair. Both main players are fully visible from head to feet for the whole video.

Main players: two adult kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and white keikogi and white hakama. The WHITE player wears a WHITE tasuki ribbon and white keikogi and white hakama. At the start the WHITE player is on the LEFT of the frame and the RED player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Behind the main pair, two other pairs in the same kind of bogu practice their own strikes at the same time, with their own kiai. They are smaller in the frame and sometimes overlap with the main pair. Only the main pair in front follows the timeline below.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 3.0 s: Both move sideways in a slow half circle around each other with small suri-ashi steps, keeping chudan. Nobody strikes.
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_044　打たない（審判が横切る）　／　学校の体育館・試合（審判3人）

- 赤の最初の位置: **右**　服: 2人とも紺　年代: 大人　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: なし（印0）
- 予定の打たない動き: 3.0秒 攻め（前に出るだけ）（RED）

最初の画像:

```
Photo, a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players, a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Two adult kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the WHITE player with a WHITE tasuki ribbon on the back of the do, wearing dark navy keikogi and hakama. RIGHT: the RED player with a RED tasuki ribbon, wearing dark navy keikogi and hakama. Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real adult kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall. Camera: a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players. Both main players are fully visible from head to feet for the whole video.

Main players: two adult kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and dark navy keikogi and hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the WHITE player is on the LEFT of the frame and the RED player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Around 3.5 s one referee walks between the camera and the players for about one second, partly hiding them. The referees do not raise their flags.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 3.0 s: The RED player presses forward with the shinai tip and takes a small step in; the WHITE player steps back. Nobody strikes.
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

### gt_ai_045　打たない（隣のコートで打つ）　／　大会会場（隣のコートで別の試合）

- 赤の最初の位置: **左**　服: 2人とも紺　年代: 高校生　左右の入れ替わり: なし
- 予定の打ち（照合用。正解ではない）: なし（印0）
- 予定の打たない動き: 3.0秒 上段に構えて戻す（WHITE）

最初の画像:

```
Photo, a smartphone on a stand at the edge of the court, about 1.5 m high, slightly diagonal (about 30 degrees) to the players, a large tournament hall with several kendo courts side by side, white tape lines on the floor. Two high school kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. LEFT: the RED player with a RED tasuki ribbon on the back of the do, wearing dark navy keikogi and hakama. RIGHT: the WHITE player with a WHITE tasuki ribbon, wearing dark navy keikogi and hakama. Three referees stand on the main court. Beyond the main court, another match is going on in the next court with its own two players and referees. Each player holds exactly one straight bamboo shinai. No text.
```

動画のプロンプト:

```
Realistic smartphone video of real high school kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a large tournament hall with several kendo courts side by side, white tape lines on the floor. Camera: a smartphone on a stand at the edge of the court, about 1.5 m high, slightly diagonal (about 30 degrees) to the players. Both main players are fully visible from head to feet for the whole video.

Main players: two high school kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. The RED player wears a RED tasuki ribbon tied on the back of the do and dark navy keikogi and hakama. The WHITE player wears a WHITE tasuki ribbon and dark navy keikogi and hakama. At the start the RED player is on the LEFT of the frame and the WHITE player on the RIGHT. Each ribbon stays on the same person for the whole video.

Other people: Three referees stand on the main court. Beyond the main court, another match is going on in the next court with its own two players and referees. Around 5.0 s a person in a tracksuit walks across the foreground from one side to the other.

Timeline of the main pair:
0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.
about 3.0 s: The WHITE player raises the shinai into jodan-no-kamae above the head, holds it for a second, and lowers it back to chudan. Nobody strikes.
Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.

Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.
```

---

## 5. 審判の旗

旗の正解（旗を出した時刻・種類・どの審判か）も、動画を見て注文表に書きます。予定の時刻は照合用です。旗の持ち方・主審の位置は、先生か公式の規則で確かめてください。

### gt_ai_flag_red_ippon　赤の一本（図2）

```
Realistic smartphone video of a real kendo match, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese school gymnasium, a square kendo court marked with white lines on the wooden floor. Camera: a smartphone fixed on the spectator gallery, about 3 m high, looking at the court from the front. Players: two adult kendo players in full bogu, dark navy keikogi and hakama, each with exactly one bamboo shinai. The RED player (RED tasuki ribbon on the back) is on the LEFT of the frame, the WHITE player (WHITE tasuki ribbon) on the RIGHT, the whole time. Referees: exactly three, in navy blazers, white shirts and grey trousers, each holding one solid bright RED flag and one solid WHITE flag on short sticks. The chief referee (shushin) stands on the far side of the court FACING the camera, between the players; he holds RED in his RIGHT hand (the LEFT of the frame, toward the red player) and WHITE in his LEFT hand. The two side referees (fukushin) stand at the two near corners of the court, seen from the side; each holds WHITE in the RIGHT hand and RED in the LEFT hand. All three referees are fully visible the whole time.

Timeline:
0-1.5 s: the players move in chudan; the referees hold both flags down at their sides.
about 2.5 s: The RED player steps in and strikes clearly on the top of the WHITE player's men.
about 4.0 s, SIGNAL: All three referees raise the RED flag diagonally upward at about 45 degrees and keep the white flag down. The movement is crisp and clearly visible.
4.0-8 s: the signal is held for about two seconds, then the referees and players continue naturally.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, a phone or tripod in the frame, extra referees, extra flags, flags changing color or hand, the red and white players swapping sides.
```

### gt_ai_flag_white_ippon　白の一本（図2）

```
Realistic smartphone video of a real kendo match, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese school gymnasium, a square kendo court marked with white lines on the wooden floor. Camera: a smartphone fixed on the spectator gallery, about 3 m high, looking at the court from the front. Players: two adult kendo players in full bogu, dark navy keikogi and hakama, each with exactly one bamboo shinai. The RED player (RED tasuki ribbon on the back) is on the LEFT of the frame, the WHITE player (WHITE tasuki ribbon) on the RIGHT, the whole time. Referees: exactly three, in navy blazers, white shirts and grey trousers, each holding one solid bright RED flag and one solid WHITE flag on short sticks. The chief referee (shushin) stands on the far side of the court FACING the camera, between the players; he holds RED in his RIGHT hand (the LEFT of the frame, toward the red player) and WHITE in his LEFT hand. The two side referees (fukushin) stand at the two near corners of the court, seen from the side; each holds WHITE in the RIGHT hand and RED in the LEFT hand. All three referees are fully visible the whole time.

Timeline:
0-1.5 s: the players move in chudan; the referees hold both flags down at their sides.
about 2.0 s: The WHITE player steps in and strikes clearly on the RED player's right kote.
about 3.5 s, SIGNAL: All three referees raise the WHITE flag diagonally upward at about 45 degrees and keep the red flag down. The movement is crisp and clearly visible.
3.5-8 s: the signal is held for about two seconds, then the referees and players continue naturally.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, a phone or tripod in the frame, extra referees, extra flags, flags changing color or hand, the red and white players swapping sides.
```

### gt_ai_flag_split_decision　2対1（図2）

```
Realistic smartphone video of a real kendo match, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese school gymnasium, a square kendo court marked with white lines on the wooden floor. Camera: a smartphone fixed on the spectator gallery, about 3 m high, looking at the court from the front. Players: two adult kendo players in full bogu, dark navy keikogi and hakama, each with exactly one bamboo shinai. The RED player (RED tasuki ribbon on the back) is on the LEFT of the frame, the WHITE player (WHITE tasuki ribbon) on the RIGHT, the whole time. Referees: exactly three, in navy blazers, white shirts and grey trousers, each holding one solid bright RED flag and one solid WHITE flag on short sticks. The chief referee (shushin) stands on the far side of the court FACING the camera, between the players; he holds RED in his RIGHT hand (the LEFT of the frame, toward the red player) and WHITE in his LEFT hand. The two side referees (fukushin) stand at the two near corners of the court, seen from the side; each holds WHITE in the RIGHT hand and RED in the LEFT hand. All three referees are fully visible the whole time.

Timeline:
0-1.5 s: the players move in chudan; the referees hold both flags down at their sides.
about 3.5 s: The RED player strikes men.
about 5.0 s, SIGNAL: The chief referee and the LEFT side referee raise the RED flag diagonally upward; the RIGHT side referee waves both flags left and right low in front of the body. The movement is crisp and clearly visible.
5.0-8 s: the signal is held for about two seconds, then the referees and players continue naturally.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, a phone or tripod in the frame, extra referees, extra flags, flags changing color or hand, the red and white players swapping sides.
```

### gt_ai_flag_not_accepted　認めない（図3）

```
Realistic smartphone video of a real kendo match, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese school gymnasium, a square kendo court marked with white lines on the wooden floor. Camera: a smartphone fixed on the spectator gallery, about 3 m high, looking at the court from the front. Players: two adult kendo players in full bogu, dark navy keikogi and hakama, each with exactly one bamboo shinai. The RED player (RED tasuki ribbon on the back) is on the LEFT of the frame, the WHITE player (WHITE tasuki ribbon) on the RIGHT, the whole time. Referees: exactly three, in navy blazers, white shirts and grey trousers, each holding one solid bright RED flag and one solid WHITE flag on short sticks. The chief referee (shushin) stands on the far side of the court FACING the camera, between the players; he holds RED in his RIGHT hand (the LEFT of the frame, toward the red player) and WHITE in his LEFT hand. The two side referees (fukushin) stand at the two near corners of the court, seen from the side; each holds WHITE in the RIGHT hand and RED in the LEFT hand. All three referees are fully visible the whole time.

Timeline:
0-1.5 s: the players move in chudan; the referees hold both flags down at their sides.
about 3.0 s: The WHITE player strikes weakly; the shinai only brushes the men.
about 4.5 s, SIGNAL: The LEFT side referee waves both flags left and right low in front of the body three times. The other two referees keep their flags down. The movement is crisp and clearly visible.
4.5-8 s: the signal is held for about two seconds, then the referees and players continue naturally.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, a phone or tripod in the frame, extra referees, extra flags, flags changing color or hand, the red and white players swapping sides.
```

### gt_ai_flag_abstain　棄権（図4）

```
Realistic smartphone video of a real kendo match, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese school gymnasium, a square kendo court marked with white lines on the wooden floor. Camera: a smartphone fixed on the spectator gallery, about 3 m high, looking at the court from the front. Players: two adult kendo players in full bogu, dark navy keikogi and hakama, each with exactly one bamboo shinai. The RED player (RED tasuki ribbon on the back) is on the LEFT of the frame, the WHITE player (WHITE tasuki ribbon) on the RIGHT, the whole time. Referees: exactly three, in navy blazers, white shirts and grey trousers, each holding one solid bright RED flag and one solid WHITE flag on short sticks. The chief referee (shushin) stands on the far side of the court FACING the camera, between the players; he holds RED in his RIGHT hand (the LEFT of the frame, toward the red player) and WHITE in his LEFT hand. The two side referees (fukushin) stand at the two near corners of the court, seen from the side; each holds WHITE in the RIGHT hand and RED in the LEFT hand. All three referees are fully visible the whole time.

Timeline:
0-1.5 s: the players move in chudan; the referees hold both flags down at their sides.
about 1.5 s: The two players strike at the same time.
about 3.0 s, SIGNAL: The RIGHT side referee crosses both flags low in front of the body into an X and holds them still. The movement is crisp and clearly visible.
3.0-8 s: the signal is held for about two seconds, then the referees and players continue naturally.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, a phone or tripod in the frame, extra referees, extra flags, flags changing color or hand, the red and white players swapping sides.
```

### gt_ai_flag_hikiwake　引き分け（図5）

```
Realistic smartphone video of a real kendo match, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese school gymnasium, a square kendo court marked with white lines on the wooden floor. Camera: a smartphone fixed on the spectator gallery, about 3 m high, looking at the court from the front. Players: two adult kendo players in full bogu, dark navy keikogi and hakama, each with exactly one bamboo shinai. The RED player (RED tasuki ribbon on the back) is on the LEFT of the frame, the WHITE player (WHITE tasuki ribbon) on the RIGHT, the whole time. Referees: exactly three, in navy blazers, white shirts and grey trousers, each holding one solid bright RED flag and one solid WHITE flag on short sticks. The chief referee (shushin) stands on the far side of the court FACING the camera, between the players; he holds RED in his RIGHT hand (the LEFT of the frame, toward the red player) and WHITE in his LEFT hand. The two side referees (fukushin) stand at the two near corners of the court, seen from the side; each holds WHITE in the RIGHT hand and RED in the LEFT hand. All three referees are fully visible the whole time.

Timeline:
0-1.5 s: the players move in chudan; the referees hold both flags down at their sides.
about 2.5 s: The players stop and lower their shinai; the match time is over.
about 4.0 s, SIGNAL: The chief referee crosses both flags HIGH above the head into an X and holds them still. The movement is crisp and clearly visible.
4.0-8 s: the signal is held for about two seconds, then the referees and players continue naturally.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, a phone or tripod in the frame, extra referees, extra flags, flags changing color or hand, the red and white players swapping sides.
```

### gt_ai_flag_yame　止め（図6）

```
Realistic smartphone video of a real kendo match, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese school gymnasium, a square kendo court marked with white lines on the wooden floor. Camera: a smartphone fixed on the spectator gallery, about 3 m high, looking at the court from the front. Players: two adult kendo players in full bogu, dark navy keikogi and hakama, each with exactly one bamboo shinai. The RED player (RED tasuki ribbon on the back) is on the LEFT of the frame, the WHITE player (WHITE tasuki ribbon) on the RIGHT, the whole time. Referees: exactly three, in navy blazers, white shirts and grey trousers, each holding one solid bright RED flag and one solid WHITE flag on short sticks. The chief referee (shushin) stands on the far side of the court FACING the camera, between the players; he holds RED in his RIGHT hand (the LEFT of the frame, toward the red player) and WHITE in his LEFT hand. The two side referees (fukushin) stand at the two near corners of the court, seen from the side; each holds WHITE in the RIGHT hand and RED in the LEFT hand. All three referees are fully visible the whole time.

Timeline:
0-1.5 s: the players move in chudan; the referees hold both flags down at their sides.
about 2.0 s: The players are exchanging strikes; one player's men string comes loose.
about 3.5 s, SIGNAL: The chief referee raises BOTH flags straight up above the head, arms fully extended. The movement is crisp and clearly visible.
3.5-8 s: the signal is held for about two seconds, then the referees and players continue naturally.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, a phone or tripod in the frame, extra referees, extra flags, flags changing color or hand, the red and white players swapping sides.
```

### gt_ai_flag_wakare　分かれ（図7）

```
Realistic smartphone video of a real kendo match, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese school gymnasium, a square kendo court marked with white lines on the wooden floor. Camera: a smartphone fixed on the spectator gallery, about 3 m high, looking at the court from the front. Players: two adult kendo players in full bogu, dark navy keikogi and hakama, each with exactly one bamboo shinai. The RED player (RED tasuki ribbon on the back) is on the LEFT of the frame, the WHITE player (WHITE tasuki ribbon) on the RIGHT, the whole time. Referees: exactly three, in navy blazers, white shirts and grey trousers, each holding one solid bright RED flag and one solid WHITE flag on short sticks. The chief referee (shushin) stands on the far side of the court FACING the camera, between the players; he holds RED in his RIGHT hand (the LEFT of the frame, toward the red player) and WHITE in his LEFT hand. The two side referees (fukushin) stand at the two near corners of the court, seen from the side; each holds WHITE in the RIGHT hand and RED in the LEFT hand. All three referees are fully visible the whole time.

Timeline:
0-1.5 s: the players move in chudan; the referees hold both flags down at their sides.
about 3.5 s: The two players stay stuck in tsubazeriai.
about 5.0 s, SIGNAL: The chief referee extends both flags forward horizontally between the two players; the players step apart. The movement is crisp and clearly visible.
5.0-8 s: the signal is held for about two seconds, then the referees and players continue naturally.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, a phone or tripod in the frame, extra referees, extra flags, flags changing color or hand, the red and white players swapping sides.
```

### gt_ai_flag_gogi　合議（図8）

```
Realistic smartphone video of a real kendo match, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese school gymnasium, a square kendo court marked with white lines on the wooden floor. Camera: a smartphone fixed on the spectator gallery, about 3 m high, looking at the court from the front. Players: two adult kendo players in full bogu, dark navy keikogi and hakama, each with exactly one bamboo shinai. The RED player (RED tasuki ribbon on the back) is on the LEFT of the frame, the WHITE player (WHITE tasuki ribbon) on the RIGHT, the whole time. Referees: exactly three, in navy blazers, white shirts and grey trousers, each holding one solid bright RED flag and one solid WHITE flag on short sticks. The chief referee (shushin) stands on the far side of the court FACING the camera, between the players; he holds RED in his RIGHT hand (the LEFT of the frame, toward the red player) and WHITE in his LEFT hand. The two side referees (fukushin) stand at the two near corners of the court, seen from the side; each holds WHITE in the RIGHT hand and RED in the LEFT hand. All three referees are fully visible the whole time.

Timeline:
0-1.5 s: the players move in chudan; the referees hold both flags down at their sides.
about 3.0 s: A strike happens and the referees look at each other.
about 4.5 s, SIGNAL: The chief referee takes BOTH flags into the RIGHT hand and raises them straight up; the side referees walk to the center. The movement is crisp and clearly visible.
4.5-8 s: the signal is held for about two seconds, then the referees and players continue naturally.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, a phone or tripod in the frame, extra referees, extra flags, flags changing color or hand, the red and white players swapping sides.
```

### gt_ai_flag_hansoku_red　赤の反則（図9）

```
Realistic smartphone video of a real kendo match, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese school gymnasium, a square kendo court marked with white lines on the wooden floor. Camera: a smartphone fixed on the spectator gallery, about 3 m high, looking at the court from the front. Players: two adult kendo players in full bogu, dark navy keikogi and hakama, each with exactly one bamboo shinai. The RED player (RED tasuki ribbon on the back) is on the LEFT of the frame, the WHITE player (WHITE tasuki ribbon) on the RIGHT, the whole time. Referees: exactly three, in navy blazers, white shirts and grey trousers, each holding one solid bright RED flag and one solid WHITE flag on short sticks. The chief referee (shushin) stands on the far side of the court FACING the camera, between the players; he holds RED in his RIGHT hand (the LEFT of the frame, toward the red player) and WHITE in his LEFT hand. The two side referees (fukushin) stand at the two near corners of the court, seen from the side; each holds WHITE in the RIGHT hand and RED in the LEFT hand. All three referees are fully visible the whole time.

Timeline:
0-1.5 s: the players move in chudan; the referees hold both flags down at their sides.
about 1.5 s: The RED player's shinai falls out of the hands onto the floor.
about 3.0 s, SIGNAL: The chief referee points the RED flag diagonally DOWNWARD toward the red player and shows one finger with the other hand. The movement is crisp and clearly visible.
3.0-8 s: the signal is held for about two seconds, then the referees and players continue naturally.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, a phone or tripod in the frame, extra referees, extra flags, flags changing color or hand, the red and white players swapping sides.
```

### gt_ai_flag_hansoku_both　同時反則（図10）

```
Realistic smartphone video of a real kendo match, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese school gymnasium, a square kendo court marked with white lines on the wooden floor. Camera: a smartphone fixed on the spectator gallery, about 3 m high, looking at the court from the front. Players: two adult kendo players in full bogu, dark navy keikogi and hakama, each with exactly one bamboo shinai. The RED player (RED tasuki ribbon on the back) is on the LEFT of the frame, the WHITE player (WHITE tasuki ribbon) on the RIGHT, the whole time. Referees: exactly three, in navy blazers, white shirts and grey trousers, each holding one solid bright RED flag and one solid WHITE flag on short sticks. The chief referee (shushin) stands on the far side of the court FACING the camera, between the players; he holds RED in his RIGHT hand (the LEFT of the frame, toward the red player) and WHITE in his LEFT hand. The two side referees (fukushin) stand at the two near corners of the court, seen from the side; each holds WHITE in the RIGHT hand and RED in the LEFT hand. All three referees are fully visible the whole time.

Timeline:
0-1.5 s: the players move in chudan; the referees hold both flags down at their sides.
about 2.5 s: Both players step out over the white boundary line at the same time.
about 4.0 s, SIGNAL: The chief referee points BOTH flags diagonally DOWNWARD. The movement is crisp and clearly visible.
4.0-8 s: the signal is held for about two seconds, then the referees and players continue naturally.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, a phone or tripod in the frame, extra referees, extra flags, flags changing color or hand, the red and white players swapping sides.
```

### gt_ai_flag_lower_flag　旗を下ろす（図2）

```
Realistic smartphone video of a real kendo match, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese school gymnasium, a square kendo court marked with white lines on the wooden floor. Camera: a smartphone fixed on the spectator gallery, about 3 m high, looking at the court from the front. Players: two adult kendo players in full bogu, dark navy keikogi and hakama, each with exactly one bamboo shinai. The RED player (RED tasuki ribbon on the back) is on the LEFT of the frame, the WHITE player (WHITE tasuki ribbon) on the RIGHT, the whole time. Referees: exactly three, in navy blazers, white shirts and grey trousers, each holding one solid bright RED flag and one solid WHITE flag on short sticks. The chief referee (shushin) stands on the far side of the court FACING the camera, between the players; he holds RED in his RIGHT hand (the LEFT of the frame, toward the red player) and WHITE in his LEFT hand. The two side referees (fukushin) stand at the two near corners of the court, seen from the side; each holds WHITE in the RIGHT hand and RED in the LEFT hand. All three referees are fully visible the whole time.

Timeline:
0-1.5 s: the players move in chudan; the referees hold both flags down at their sides.
about 2.0 s: All three referees are holding the RED flag up after a point; the players walk back to the starting lines.
about 3.5 s, SIGNAL: All three referees lower the red flag to their sides at the same time. The movement is crisp and clearly visible.
3.5-8 s: the signal is held for about two seconds, then the referees and players continue naturally.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, a phone or tripod in the frame, extra referees, extra flags, flags changing color or hand, the red and white players swapping sides.
```

### gt_ai_flag_hajime　始め（図1）

```
Realistic smartphone video of a real kendo match, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese school gymnasium, a square kendo court marked with white lines on the wooden floor. Camera: a smartphone fixed on the spectator gallery, about 3 m high, looking at the court from the front. Players: two adult kendo players in full bogu, dark navy keikogi and hakama, each with exactly one bamboo shinai. The RED player (RED tasuki ribbon on the back) is on the LEFT of the frame, the WHITE player (WHITE tasuki ribbon) on the RIGHT, the whole time. Referees: exactly three, in navy blazers, white shirts and grey trousers, each holding one solid bright RED flag and one solid WHITE flag on short sticks. The chief referee (shushin) stands on the far side of the court FACING the camera, between the players; he holds RED in his RIGHT hand (the LEFT of the frame, toward the red player) and WHITE in his LEFT hand. The two side referees (fukushin) stand at the two near corners of the court, seen from the side; each holds WHITE in the RIGHT hand and RED in the LEFT hand. All three referees are fully visible the whole time.

Timeline:
0-1.5 s: the players move in chudan; the referees hold both flags down at their sides.
about 3.5 s: The players rise from sonkyo into chudan at the starting lines.
about 5.0 s, SIGNAL: The chief referee calls "Hajime!" with both flags still down at the sides, and the players start moving. The movement is crisp and clearly visible.
5.0-8 s: the signal is held for about two seconds, then the referees and players continue naturally.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, a phone or tripod in the frame, extra referees, extra flags, flags changing color or hand, the red and white players swapping sides.
```

