# AIで剣道の動画を作るプロンプト v2（精度を上げた版）

v1（`ai-video-prompts.md` / `ai-video-prompts-flags.md`）で作った試しの動画で、次の失敗が出たので作り直しました。

| 失敗 | v2での対策 |
|---|---|
| 竹刀が面に当たらず、横で止まる | 「約4秒で当たる」と**時刻つきの流れ**で書く。当たる部位・竹刀の角度・音（パクッ）・掛け声まで書く |
| 受ける人が竹刀を立てて受ける | 流れの各秒で受ける人の動きも書く（「中段のまま」など） |
| 三脚とカメラが映る | 「三脚」という言葉を使わず、`locked-off static camera` と書く。`Avoid:` にも入れる |
| 背景や人の位置が途中で飛ぶ | `ONE continuous shot` と `Avoid: cuts` |
| 大股で歩くような踏み込み | `one short fumikomi` と書き、`teaching demonstration`（見本の速さ）にする |

## いちばん効く使い方: 画像2枚 → 動画

動画のAIに **最初の画像** と **最後の画像** を指定できる機能があれば（例: Veo の「フレームから動画」）、それを使ってください。

1. 画像のAIで「最初の画像」（2人が中段）を作る。**全部の技で同じ1枚を使い回してよい**
2. 画像のAIで「当たる瞬間の画像」を作る。**竹刀が部位に乗っているかを、ここで目で確かめる**（動画より何倍も早い）
3. 動画のAIに、最初＝1、最後＝2 を指定して、下の「動画のプロンプト」を入れる

こうすると「当たる瞬間」は画像で決まっているので、動画が当たらない失敗がほぼ無くなります。
最初の画像だけ指定できるAIなら、1だけ使っても、人や場所がぶれにくくなります。
画像を使えないAIなら、動画のプロンプトだけでも v1 より当たりやすくなっています。

入れないもの（ネガティブプロンプト）の欄があるAIなら、そこに次を入れてください（動画のプロンプトの最後の `Avoid:` と同じです）。

```
camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described
```

> ★の技は、名前や形が道場で違うことがあるので先生に確かめてください。中学生以下の動画では突きは作らない。
> 応じ技は、受ける人（右・白）が先に打ち、打った人の正解は「左・赤」です。
> 審判の立ち位置は、先生か公式の規則で確かめてください。

チェックページ（コピーボタン付き）にも同じ文が入っています。

---

## 技（36）

### 最初の画像（全部の技で共通）

```
Photo, side view at chest height, quiet Japanese dojo, wooden floor, plain light walls, soft daylight. Two adult kendo practitioners in full bogu, dark navy keikogi and hakama, fully visible head to feet. LEFT: attacker with a RED tasuki ribbon on the back of the do. RIGHT: receiver with a WHITE tasuki ribbon. Both in chudan-no-kamae, each holding one straight bamboo shinai with both hands, shinai tips just touching. No camera, no text.
```

### 正面（しかけ技・一本打ち／正解の部位: 面）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal. The attacker's front foot is just landing from the step. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the LEFT attacker starts):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: The receiver's shinai tip opens slightly to his right.
3-4 s: The attacker raises the shinai straight up above his head with both hands, then steps in with one short fumikomi.
about 4 s, CONTACT: the shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal. A sharp bamboo "pak" sound and the attacker shouts "Men!"
4-6 s: The attacker passes by the receiver's left side in a straight line and stops.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### 右面（しかけ技・一本打ち／正解の部位: 面（右））

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai comes down at an angle and lands on the receiver's RIGHT temple of the men, the shinai about 45 degrees. The attacker's front foot is just landing from the step. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the LEFT attacker starts):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: The receiver stays in chudan.
3-4 s: The attacker raises the shinai above his head and steps in with one short fumikomi.
about 4 s, CONTACT: the shinai comes down at an angle and lands on the receiver's RIGHT temple of the men, the shinai about 45 degrees. A sharp bamboo "pak" sound and the attacker shouts "Men!"
4-6 s: The attacker passes by in a straight line and stops.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### 小手（しかけ技・一本打ち／正解の部位: 小手）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai comes down and lands on the receiver's RIGHT kote (right wrist glove), the shinai almost horizontal. The attacker's front foot is just landing from the step. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the LEFT attacker starts):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: The receiver raises his shinai tip slightly, exposing his right wrist.
3-4 s: The attacker lifts the shinai only a little and steps in quickly.
about 4 s, CONTACT: the shinai comes down and lands on the receiver's RIGHT kote (right wrist glove), the shinai almost horizontal. A sharp bamboo "pak" sound and the attacker shouts "Kote!"
4-6 s: The attacker stays close in front of the receiver, then both step back to distance.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### 胴（右胴）（しかけ技・一本打ち／正解の部位: 胴）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai swings across and lands flat on the RIGHT side of the receiver's do (the lacquered chest armor). The attacker's front foot is just landing from the step. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the LEFT attacker starts):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: The receiver raises both hands above his head as if to strike men, exposing his body.
3-4 s: The attacker raises the shinai and steps diagonally forward to the right.
about 4 s, CONTACT: the shinai swings across and lands flat on the RIGHT side of the receiver's do (the lacquered chest armor). A sharp bamboo "pak" sound and the attacker shouts "Do!"
4-6 s: The attacker passes by the receiver's right side in a straight line and stops.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### 逆胴（左胴）★（しかけ技・一本打ち／正解の部位: 胴（左））

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai swings across and lands flat on the LEFT side of the receiver's do (the lacquered chest armor). The attacker's front foot is just landing from the step. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the LEFT attacker starts):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: The receiver raises both hands above his head, exposing his body.
3-4 s: The attacker raises the shinai and steps forward slightly to the left.
about 4 s, CONTACT: the shinai swings across and lands flat on the LEFT side of the receiver's do (the lacquered chest armor). A sharp bamboo "pak" sound and the attacker shouts "Do!"
4-6 s: The attacker steps back to distance.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### 突き（しかけ技・一本打ち／正解の部位: 突き）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai tip goes straight forward and touches the receiver's throat guard (tsuki-dare), arms fully extended. The attacker's front foot is just landing from the step. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the LEFT attacker starts):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: The receiver's shinai tip drops slightly to his right.
3-4 s: The attacker steps in with one short fumikomi, extending both arms forward.
about 4 s, CONTACT: the shinai tip goes straight forward and touches the receiver's throat guard (tsuki-dare), arms fully extended. A sharp bamboo "pak" sound and the attacker shouts "Tsuki!"
4-6 s: The attacker immediately pulls the hands back to chudan and steps back.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### 小手面（しかけ技・連続技／正解の部位: 小手→面）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal. The attacker's front foot is just landing from the step. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the LEFT attacker starts):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: The receiver raises his shinai tip slightly.
3-4 s: The attacker steps in and hits the receiver's right kote; the receiver steps back one step.
about 4 s, CONTACT: FIRST at about 3.5 s the shinai lands on the receiver's RIGHT kote; THEN at about 4.5 s, without stopping, the shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal. A sharp bamboo "pak" sound and the attacker shouts "Men!"
4-6 s: The attacker passes by the receiver's left side and stops.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### 小手胴（しかけ技・連続技／正解の部位: 小手→胴）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai swings across and lands flat on the RIGHT side of the receiver's do (the lacquered chest armor). The attacker's front foot is just landing from the step. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the LEFT attacker starts):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: The receiver raises his shinai tip slightly.
3-4 s: The attacker steps in and hits the receiver's right kote; the receiver raises both hands to defend.
about 4 s, CONTACT: FIRST at about 3.5 s the shinai lands on the receiver's RIGHT kote; THEN at about 4.5 s the shinai swings across and lands flat on the RIGHT side of the receiver's do (the lacquered chest armor). A sharp bamboo "pak" sound and the attacker shouts "Do!"
4-6 s: The attacker passes by the receiver's right side and stops.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### 面胴（しかけ技・連続技／正解の部位: 面→胴）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai swings across and lands flat on the RIGHT side of the receiver's do (the lacquered chest armor). The attacker's front foot is just landing from the step. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the LEFT attacker starts):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: The receiver stays in chudan.
3-4 s: The attacker strikes at men; the receiver raises his shinai horizontally above his head to block it.
about 4 s, CONTACT: FIRST at about 3.5 s the attacker's shinai hits the receiver's raised shinai above his head; THEN at about 4.5 s the shinai swings across and lands flat on the RIGHT side of the receiver's do (the lacquered chest armor). A sharp bamboo "pak" sound and the attacker shouts "Do!"
4-6 s: The attacker passes by the receiver's right side and stops.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### 面面（しかけ技・連続技／正解の部位: 面→面）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal. The attacker's front foot is just landing from the step. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the LEFT attacker starts):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: The receiver stays in chudan.
3-4 s: The attacker strikes men; the receiver steps back one step.
about 4 s, CONTACT: FIRST at about 3.5 s the shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal; THEN at about 4.5 s the attacker steps in again and the shinai lands on the top center of the men a second time. A sharp bamboo "pak" sound and the attacker shouts "Men!"
4-6 s: The attacker passes by the receiver's left side and stops.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### 小手面胴（しかけ技・三段の技／正解の部位: 小手→面→胴）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai swings across and lands flat on the RIGHT side of the receiver's do (the lacquered chest armor). The attacker's front foot is just landing from the step. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the LEFT attacker starts):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: The receiver raises his shinai tip slightly.
3-4 s: The attacker steps in and hits kote while the receiver steps back.
about 4 s, CONTACT: At about 3.3 s the shinai lands on the receiver's RIGHT kote, at about 4.0 s on the top center of the men, and at about 4.7 s on the RIGHT side of the do, in one continuous attack. A sharp bamboo "pak" sound and the attacker shouts "Do!"
4-6 s: The attacker passes by the receiver's right side and stops.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### 表払い面（しかけ技・払い技／正解の部位: 面）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal. The attacker's front foot is just landing from the step. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the LEFT attacker starts):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: The receiver stays in chudan.
3-4 s: From the LEFT side of the receiver's shinai, the attacker sweeps the receiver's shinai upward with a small, sharp motion so its tip points away from the center.
about 4 s, CONTACT: Right after the sweep, the shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal. A sharp bamboo "pak" sound and the attacker shouts "Men!"
4-6 s: The attacker passes by the receiver's left side and stops.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### 裏払い面★（しかけ技・払い技／正解の部位: 面）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal. The attacker's front foot is just landing from the step. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the LEFT attacker starts):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: The receiver stays in chudan.
3-4 s: From the RIGHT side of the receiver's shinai, the attacker sweeps the receiver's shinai upward with a small, sharp motion.
about 4 s, CONTACT: Right after the sweep, the shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal. A sharp bamboo "pak" sound and the attacker shouts "Men!"
4-6 s: The attacker passes by the receiver's left side and stops.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### 払い小手★（しかけ技・払い技／正解の部位: 小手）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai comes down and lands on the receiver's RIGHT kote (right wrist glove), the shinai almost horizontal. The attacker's front foot is just landing from the step. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the LEFT attacker starts):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: The receiver stays in chudan.
3-4 s: The attacker sweeps the receiver's shinai to the side with a small, sharp motion, exposing the right wrist.
about 4 s, CONTACT: Right after the sweep, the shinai comes down and lands on the receiver's RIGHT kote (right wrist glove), the shinai almost horizontal. A sharp bamboo "pak" sound and the attacker shouts "Kote!"
4-6 s: Both step back to distance.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### 巻き落とし面★（しかけ技・巻き技／正解の部位: 面）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal. The attacker's front foot is just landing from the step. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the LEFT attacker starts):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: The receiver stays in chudan.
3-4 s: The attacker winds his shinai around the receiver's shinai in a small circle and presses it down to the side.
about 4 s, CONTACT: Right after the wind, the shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal. A sharp bamboo "pak" sound and the attacker shouts "Men!"
4-6 s: The attacker passes by the receiver's left side and stops.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### 巻き上げ小手★（しかけ技・巻き技／正解の部位: 小手）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai comes down and lands on the receiver's RIGHT kote (right wrist glove), the shinai almost horizontal. The attacker's front foot is just landing from the step. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the LEFT attacker starts):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: The receiver stays in chudan.
3-4 s: The attacker winds the receiver's shinai upward in a small circle, exposing the right wrist.
about 4 s, CONTACT: Right after the wind, the shinai comes down and lands on the receiver's RIGHT kote (right wrist glove), the shinai almost horizontal. A sharp bamboo "pak" sound and the attacker shouts "Kote!"
4-6 s: Both step back to distance.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### 出ばな面（しかけ技・出ばな技／正解の部位: 面）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal. The attacker's front foot is just landing from the step. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the LEFT attacker starts):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: The receiver starts to step forward and lifts his hands to attack.
3-4 s: At that exact moment the attacker steps in first with one short fumikomi.
about 4 s, CONTACT: the shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal, before the receiver's own attack comes down. A sharp bamboo "pak" sound and the attacker shouts "Men!"
4-6 s: The attacker passes by the receiver's left side and stops.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### 出ばな小手（しかけ技・出ばな技／正解の部位: 小手）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai comes down and lands on the receiver's RIGHT kote (right wrist glove), the shinai almost horizontal. The attacker's front foot is just landing from the step. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the LEFT attacker starts):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: The receiver starts to step forward and lifts his shinai tip.
3-4 s: At that exact moment the attacker steps in quickly.
about 4 s, CONTACT: the shinai comes down and lands on the receiver's RIGHT kote (right wrist glove), the shinai almost horizontal, while the receiver's hands are still rising. A sharp bamboo "pak" sound and the attacker shouts "Kote!"
4-6 s: Both stop close together, then step back to distance.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### 引き面（しかけ技・引き技／正解の部位: 面）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal. The attacker is stepping BACKWARD, moving away from the receiver. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the LEFT attacker starts):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: Both stand close in tsubazeriai, hands pressed together near each other's chest.
3-4 s: The attacker pushes the receiver's hands down, then steps BACKWARD while raising the shinai.
about 4 s, CONTACT: the shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal, while the attacker is moving backward. A sharp bamboo "pak" sound and the attacker shouts "Men!"
4-6 s: The attacker keeps moving backward two steps and stops in chudan.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### 引き小手（しかけ技・引き技／正解の部位: 小手）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai comes down and lands on the receiver's RIGHT kote (right wrist glove), the shinai almost horizontal. The attacker is stepping BACKWARD, moving away from the receiver. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the LEFT attacker starts):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: Both stand close in tsubazeriai.
3-4 s: The attacker moves the receiver's hands slightly to the side, then steps BACKWARD.
about 4 s, CONTACT: the shinai comes down and lands on the receiver's RIGHT kote (right wrist glove), the shinai almost horizontal, while the attacker is moving backward. A sharp bamboo "pak" sound and the attacker shouts "Kote!"
4-6 s: The attacker keeps moving backward two steps and stops in chudan.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### 引き胴（しかけ技・引き技／正解の部位: 胴）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai swings across and lands flat on the RIGHT side of the receiver's do (the lacquered chest armor). The attacker is stepping BACKWARD, moving away from the receiver. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the LEFT attacker starts):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: Both stand close in tsubazeriai.
3-4 s: The attacker pushes the receiver's hands down; the receiver pushes back and his hands rise; the attacker steps BACKWARD.
about 4 s, CONTACT: the shinai swings across and lands flat on the RIGHT side of the receiver's do (the lacquered chest armor), while the attacker is moving backward. A sharp bamboo "pak" sound and the attacker shouts "Do!"
4-6 s: The attacker keeps moving backward two steps and stops in chudan.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### かつぎ面★（しかけ技・かつぎ技／正解の部位: 面）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal. The attacker's front foot is just landing from the step. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the LEFT attacker starts):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: The receiver stays in chudan.
3-4 s: The attacker swings the shinai back over his LEFT shoulder (katsugi); the receiver raises his shinai tip in reaction.
about 4 s, CONTACT: the shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal. A sharp bamboo "pak" sound and the attacker shouts "Men!"
4-6 s: The attacker passes by the receiver's left side and stops.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### かつぎ小手★（しかけ技・かつぎ技／正解の部位: 小手）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai comes down and lands on the receiver's RIGHT kote (right wrist glove), the shinai almost horizontal. The attacker's front foot is just landing from the step. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the LEFT attacker starts):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: The receiver stays in chudan.
3-4 s: The attacker swings the shinai back over his LEFT shoulder; the receiver lowers his shinai tip in reaction.
about 4 s, CONTACT: the shinai comes down and lands on the receiver's RIGHT kote (right wrist glove), the shinai almost horizontal. A sharp bamboo "pak" sound and the attacker shouts "Kote!"
4-6 s: Both step back to distance.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### 片手面★（しかけ技・片手技／正解の部位: 面）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal, held in the LEFT hand only. The attacker's front foot is just landing from the step. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the LEFT attacker starts):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: The receiver stays in chudan.
3-4 s: The attacker releases his right hand and swings the shinai with the LEFT hand only, arm fully extended.
about 4 s, CONTACT: With the left hand only, the shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal. A sharp bamboo "pak" sound and the attacker shouts "Men!"
4-6 s: The attacker brings the right hand back to the shinai and returns to chudan.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### 片手突き★（しかけ技・片手技／正解の部位: 突き）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai tip goes straight forward and touches the receiver's throat guard (tsuki-dare), arms fully extended, held in the LEFT hand only. The attacker's front foot is just landing from the step. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the LEFT attacker starts):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: The receiver stays in chudan.
3-4 s: The attacker releases his right hand and thrusts forward with the LEFT hand only.
about 4 s, CONTACT: With the left hand only, the shinai tip goes straight forward and touches the receiver's throat guard (tsuki-dare), arms fully extended. A sharp bamboo "pak" sound and the attacker shouts "Tsuki!"
4-6 s: The attacker pulls back, brings the right hand back to the shinai and returns to chudan.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### 上段からの面★（しかけ技・上段技／正解の部位: 面）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal, struck from hidari-jodan. The attacker's front foot is just landing from the step. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the LEFT attacker starts):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: The attacker stands in hidari-jodan-no-kamae: shinai raised above his head, LEFT foot forward. The receiver stays in chudan.
3-4 s: The attacker steps in from jodan.
about 4 s, CONTACT: From jodan in one motion, the shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal. A sharp bamboo "pak" sound and the attacker shouts "Men!"
4-6 s: The attacker passes by and returns to jodan.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### 上段からの小手★（しかけ技・上段技／正解の部位: 小手）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai comes down and lands on the receiver's RIGHT kote (right wrist glove), the shinai almost horizontal, struck from hidari-jodan. The attacker's front foot is just landing from the step. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the LEFT attacker starts):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: The attacker stands in hidari-jodan-no-kamae: shinai raised above his head, LEFT foot forward. The receiver stays in chudan.
3-4 s: The attacker steps in from jodan.
about 4 s, CONTACT: From jodan in one motion, the shinai comes down and lands on the receiver's RIGHT kote (right wrist glove), the shinai almost horizontal. A sharp bamboo "pak" sound and the attacker shouts "Kote!"
4-6 s: The attacker steps back and returns to jodan.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### 面抜き胴（応じ技・抜き技／正解の部位: 胴）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai swings across and lands flat on the RIGHT side of the receiver's do (the lacquered chest armor). The attacker's front foot is just landing from the step. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the RIGHT receiver attacks first):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: The receiver raises his shinai and starts to strike men.
3-4 s: The attacker moves diagonally forward to the right; the receiver's shinai misses completely and hits nothing.
about 4 s, CONTACT: the shinai swings across and lands flat on the RIGHT side of the receiver's do (the lacquered chest armor). A sharp bamboo "pak" sound and the attacker shouts "Do!"
4-6 s: The attacker passes by the receiver's right side and stops.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### 面抜き面★（応じ技・抜き技／正解の部位: 面）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal. The attacker's front foot is just landing from the step. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the RIGHT receiver attacks first):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: The receiver raises his shinai and strikes men.
3-4 s: The attacker steps back so the receiver's shinai misses and comes down in the empty air.
about 4 s, CONTACT: Then the attacker steps in: the shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal. A sharp bamboo "pak" sound and the attacker shouts "Men!"
4-6 s: The attacker passes by the receiver's left side and stops.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### 小手抜き面（応じ技・抜き技／正解の部位: 面）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal. The attacker's front foot is just landing from the step. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the RIGHT receiver attacks first):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: The receiver strikes at the attacker's kote.
3-4 s: The attacker raises both hands above his head so the receiver's shinai misses the wrist and hits nothing.
about 4 s, CONTACT: Directly from that raised position, the shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal. A sharp bamboo "pak" sound and the attacker shouts "Men!"
4-6 s: The attacker passes by the receiver's left side and stops.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### 小手すり上げ面（応じ技・すり上げ技／正解の部位: 面）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal. The attacker's front foot is just landing from the step. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the RIGHT receiver attacks first):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: The receiver strikes at the attacker's kote.
3-4 s: The attacker slides the receiver's shinai upward with the back side of his own shinai, in a small arc, deflecting it.
about 4 s, CONTACT: In the same smooth motion, the shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal. A sharp bamboo "pak" sound and the attacker shouts "Men!"
4-6 s: The attacker passes by the receiver's left side and stops.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### 面すり上げ面（応じ技・すり上げ技／正解の部位: 面）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal. The attacker's front foot is just landing from the step. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the RIGHT receiver attacks first):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: The receiver raises his shinai and strikes men.
3-4 s: The attacker slides the receiver's shinai upward with his own shinai, deflecting it to the side.
about 4 s, CONTACT: In the same smooth motion, the shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal. A sharp bamboo "pak" sound and the attacker shouts "Men!"
4-6 s: The attacker passes by the receiver's left side and stops.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### 面返し胴（応じ技・返し技／正解の部位: 胴）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai swings across and lands flat on the RIGHT side of the receiver's do (the lacquered chest armor). The attacker's front foot is just landing from the step. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the RIGHT receiver attacks first):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: The receiver raises his shinai and strikes men.
3-4 s: The attacker meets the receiver's shinai with the front side of his own shinai above his head, then turns his wrists.
about 4 s, CONTACT: the shinai swings across and lands flat on the RIGHT side of the receiver's do (the lacquered chest armor). A sharp bamboo "pak" sound and the attacker shouts "Do!"
4-6 s: The attacker passes by the receiver's right side and stops.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### 小手返し面（応じ技・返し技／正解の部位: 面）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal. The attacker's front foot is just landing from the step. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the RIGHT receiver attacks first):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: The receiver strikes at the attacker's kote.
3-4 s: The attacker receives the receiver's shinai with his own shinai, then turns his wrists.
about 4 s, CONTACT: the shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal. A sharp bamboo "pak" sound and the attacker shouts "Men!"
4-6 s: The attacker passes by the receiver's left side and stops.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### 面返し面★（応じ技・返し技／正解の部位: 面）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal. The attacker's front foot is just landing from the step. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the RIGHT receiver attacks first):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: The receiver raises his shinai and strikes men.
3-4 s: The attacker receives the receiver's shinai with his own shinai above his head, then turns his wrists.
about 4 s, CONTACT: the shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal. A sharp bamboo "pak" sound and the attacker shouts "Men!"
4-6 s: The attacker passes by the receiver's left side and stops.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

### 胴打ち落とし面（応じ技・打ち落とし技／正解の部位: 面）

当たる瞬間の画像:

```
Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. At this instant, the LEFT attacker's shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal. The attacker's front foot is just landing from the step. Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.
```

動画のプロンプト:

```
Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.

Timeline (the RIGHT receiver attacks first):
0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.
2-3 s: The receiver swings his shinai toward the attacker's right do.
3-4 s: The attacker steps diagonally back to the left and knocks the receiver's shinai down near its middle.
about 4 s, CONTACT: Immediately, the shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal. A sharp bamboo "pak" sound and the attacker shouts "Men!"
4-6 s: The attacker passes by and stops.
6-8 s: both stand still in chudan-no-kamae again, facing each other.

Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. Sound: only footsteps, the bamboo hit and the kiai.

Avoid: camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, people turning around, people swapping sides, missing the target, blocking unless described.
```

---

## 審判の旗（13）

### 赤の一本（RED_IPPON・図2／主審・副審・副審／赤）

旗を出した瞬間の画像:

```
Photo, freeze-frame, Japanese school gymnasium, square kendo court with white lines, view from the spectator side, slightly raised. Two kendo players in full bogu (one RED tasuki, one WHITE tasuki) and exactly three referees in navy blazers, white shirts, ties and grey trousers, all fully visible. Chief referee: RED flag in RIGHT hand, WHITE in LEFT. Side referees: WHITE in RIGHT hand, RED in LEFT. At this instant: All three referees raise the RED flag diagonally upward to the side, at about 45 degrees, and keep the white flag down. No camera, no text.
```

動画のプロンプト:

```
Kendo match video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a Japanese school gymnasium with a wooden floor and a square kendo court marked with white lines. The view is from the spectator side, slightly raised, wide enough that both players and all three referees are fully visible for the whole video. Players: two kendo players in full bogu, dark navy keikogi and hakama, each with exactly one bamboo shinai; one wears a RED tasuki ribbon on his back, the other a WHITE tasuki ribbon. Referees: exactly three, in navy blazers, white shirts, ties and grey trousers. Each holds one solid bright RED flag and one solid WHITE flag on short wooden sticks. The chief referee (shushin) holds RED in his RIGHT hand and WHITE in his LEFT hand. The two side referees (fukushin) hold WHITE in their RIGHT hand and RED in their LEFT hand. All referees face the center of the court and are clearly visible.

Timeline:
0-2 s: The players are in chudan, the referees hold both flags down at their sides.
2-4 s: The RED player steps in and his shinai lands clearly on the top of the WHITE player's men.
about 4 s, SIGNAL: All three referees raise the RED flag diagonally upward to the side, at about 45 degrees, and keep the white flag down. The movement is crisp and clearly visible.
4-7 s: The three red flags stay up, perfectly still.
7-8 s: everyone stands still.

Sound: gym ambience, the chief referee's call.

Avoid: camera, tripod, cuts, scene change, extra referees, extra flags, flags changing color or hand, text, subtitles, slow motion.
```

### 白の一本（WHITE_IPPON・図2／主審・副審・副審／白）

旗を出した瞬間の画像:

```
Photo, freeze-frame, Japanese school gymnasium, square kendo court with white lines, view from the spectator side, slightly raised. Two kendo players in full bogu (one RED tasuki, one WHITE tasuki) and exactly three referees in navy blazers, white shirts, ties and grey trousers, all fully visible. Chief referee: RED flag in RIGHT hand, WHITE in LEFT. Side referees: WHITE in RIGHT hand, RED in LEFT. At this instant: All three referees raise the WHITE flag diagonally upward to the side, at about 45 degrees, and keep the red flag down. No camera, no text.
```

動画のプロンプト:

```
Kendo match video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a Japanese school gymnasium with a wooden floor and a square kendo court marked with white lines. The view is from the spectator side, slightly raised, wide enough that both players and all three referees are fully visible for the whole video. Players: two kendo players in full bogu, dark navy keikogi and hakama, each with exactly one bamboo shinai; one wears a RED tasuki ribbon on his back, the other a WHITE tasuki ribbon. Referees: exactly three, in navy blazers, white shirts, ties and grey trousers. Each holds one solid bright RED flag and one solid WHITE flag on short wooden sticks. The chief referee (shushin) holds RED in his RIGHT hand and WHITE in his LEFT hand. The two side referees (fukushin) hold WHITE in their RIGHT hand and RED in their LEFT hand. All referees face the center of the court and are clearly visible.

Timeline:
0-2 s: The players are in chudan, the referees hold both flags down at their sides.
2-4 s: The WHITE player steps in and his shinai lands clearly on the RED player's right wrist (kote).
about 4 s, SIGNAL: All three referees raise the WHITE flag diagonally upward to the side, at about 45 degrees, and keep the red flag down. The movement is crisp and clearly visible.
4-7 s: The three white flags stay up, perfectly still.
7-8 s: everyone stands still.

Sound: gym ambience, the chief referee's call.

Avoid: camera, tripod, cuts, scene change, extra referees, extra flags, flags changing color or hand, text, subtitles, slow motion.
```

### 2対1（SPLIT_DECISION・図2／主審・副審1／赤、副審1／振る）

旗を出した瞬間の画像:

```
Photo, freeze-frame, Japanese school gymnasium, square kendo court with white lines, view from the spectator side, slightly raised. Two kendo players in full bogu (one RED tasuki, one WHITE tasuki) and exactly three referees in navy blazers, white shirts, ties and grey trousers, all fully visible. Chief referee: RED flag in RIGHT hand, WHITE in LEFT. Side referees: WHITE in RIGHT hand, RED in LEFT. At this instant: The chief referee and ONE side referee raise the RED flag diagonally upward; the OTHER side referee waves both flags left and right low in front of his body. No camera, no text.
```

動画のプロンプト:

```
Kendo match video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a Japanese school gymnasium with a wooden floor and a square kendo court marked with white lines. The view is from the spectator side, slightly raised, wide enough that both players and all three referees are fully visible for the whole video. Players: two kendo players in full bogu, dark navy keikogi and hakama, each with exactly one bamboo shinai; one wears a RED tasuki ribbon on his back, the other a WHITE tasuki ribbon. Referees: exactly three, in navy blazers, white shirts, ties and grey trousers. Each holds one solid bright RED flag and one solid WHITE flag on short wooden sticks. The chief referee (shushin) holds RED in his RIGHT hand and WHITE in his LEFT hand. The two side referees (fukushin) hold WHITE in their RIGHT hand and RED in their LEFT hand. All referees face the center of the court and are clearly visible.

Timeline:
0-2 s: The players are in chudan, the referees hold both flags down at their sides.
2-4 s: The RED player strikes men.
about 4 s, SIGNAL: The chief referee and ONE side referee raise the RED flag diagonally upward; the OTHER side referee waves both flags left and right low in front of his body. The movement is crisp and clearly visible.
4-7 s: The two red flags stay up; the waving referee stops and lowers his flags.
7-8 s: everyone stands still.

Sound: gym ambience, the chief referee's call.

Avoid: camera, tripod, cuts, scene change, extra referees, extra flags, flags changing color or hand, text, subtitles, slow motion.
```

### 認めない（NOT_ACCEPTED・図3／副審1／振る）

旗を出した瞬間の画像:

```
Photo, freeze-frame, Japanese school gymnasium, square kendo court with white lines, view from the spectator side, slightly raised. Two kendo players in full bogu (one RED tasuki, one WHITE tasuki) and exactly three referees in navy blazers, white shirts, ties and grey trousers, all fully visible. Chief referee: RED flag in RIGHT hand, WHITE in LEFT. Side referees: WHITE in RIGHT hand, RED in LEFT. At this instant: ONE side referee waves both flags left and right, low in front of his body, three times. The other two referees keep their flags down. No camera, no text.
```

動画のプロンプト:

```
Kendo match video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a Japanese school gymnasium with a wooden floor and a square kendo court marked with white lines. The view is from the spectator side, slightly raised, wide enough that both players and all three referees are fully visible for the whole video. Players: two kendo players in full bogu, dark navy keikogi and hakama, each with exactly one bamboo shinai; one wears a RED tasuki ribbon on his back, the other a WHITE tasuki ribbon. Referees: exactly three, in navy blazers, white shirts, ties and grey trousers. Each holds one solid bright RED flag and one solid WHITE flag on short wooden sticks. The chief referee (shushin) holds RED in his RIGHT hand and WHITE in his LEFT hand. The two side referees (fukushin) hold WHITE in their RIGHT hand and RED in their LEFT hand. All referees face the center of the court and are clearly visible.

Timeline:
0-2 s: The players are in chudan, the referees hold both flags down at their sides.
2-4 s: The WHITE player strikes weakly; the shinai only brushes the men.
about 4 s, SIGNAL: ONE side referee waves both flags left and right, low in front of his body, three times. The other two referees keep their flags down. The movement is crisp and clearly visible.
4-7 s: All flags are down again.
7-8 s: everyone stands still.

Sound: gym ambience, the chief referee's call.

Avoid: camera, tripod, cuts, scene change, extra referees, extra flags, flags changing color or hand, text, subtitles, slow motion.
```

### 棄権（ABSTAIN・図4／副審1／交差（下））

旗を出した瞬間の画像:

```
Photo, freeze-frame, Japanese school gymnasium, square kendo court with white lines, view from the spectator side, slightly raised. Two kendo players in full bogu (one RED tasuki, one WHITE tasuki) and exactly three referees in navy blazers, white shirts, ties and grey trousers, all fully visible. Chief referee: RED flag in RIGHT hand, WHITE in LEFT. Side referees: WHITE in RIGHT hand, RED in LEFT. At this instant: ONE side referee crosses both flags low in front of his body into an X and holds them still. No camera, no text.
```

動画のプロンプト:

```
Kendo match video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a Japanese school gymnasium with a wooden floor and a square kendo court marked with white lines. The view is from the spectator side, slightly raised, wide enough that both players and all three referees are fully visible for the whole video. Players: two kendo players in full bogu, dark navy keikogi and hakama, each with exactly one bamboo shinai; one wears a RED tasuki ribbon on his back, the other a WHITE tasuki ribbon. Referees: exactly three, in navy blazers, white shirts, ties and grey trousers. Each holds one solid bright RED flag and one solid WHITE flag on short wooden sticks. The chief referee (shushin) holds RED in his RIGHT hand and WHITE in his LEFT hand. The two side referees (fukushin) hold WHITE in their RIGHT hand and RED in their LEFT hand. All referees face the center of the court and are clearly visible.

Timeline:
0-2 s: The players are in chudan, the referees hold both flags down at their sides.
2-4 s: The two players strike at the same time and the view is unclear.
about 4 s, SIGNAL: ONE side referee crosses both flags low in front of his body into an X and holds them still. The movement is crisp and clearly visible.
4-7 s: The X stays still for 2 seconds, then the flags go down.
7-8 s: everyone stands still.

Sound: gym ambience, the chief referee's call.

Avoid: camera, tripod, cuts, scene change, extra referees, extra flags, flags changing color or hand, text, subtitles, slow motion.
```

### 引き分け（HIKIWAKE・図5／主審／交差（上））

旗を出した瞬間の画像:

```
Photo, freeze-frame, Japanese school gymnasium, square kendo court with white lines, view from the spectator side, slightly raised. Two kendo players in full bogu (one RED tasuki, one WHITE tasuki) and exactly three referees in navy blazers, white shirts, ties and grey trousers, all fully visible. Chief referee: RED flag in RIGHT hand, WHITE in LEFT. Side referees: WHITE in RIGHT hand, RED in LEFT. At this instant: The chief referee crosses both flags HIGH in front of his body, above head height, into an X and holds them still. No camera, no text.
```

動画のプロンプト:

```
Kendo match video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a Japanese school gymnasium with a wooden floor and a square kendo court marked with white lines. The view is from the spectator side, slightly raised, wide enough that both players and all three referees are fully visible for the whole video. Players: two kendo players in full bogu, dark navy keikogi and hakama, each with exactly one bamboo shinai; one wears a RED tasuki ribbon on his back, the other a WHITE tasuki ribbon. Referees: exactly three, in navy blazers, white shirts, ties and grey trousers. Each holds one solid bright RED flag and one solid WHITE flag on short wooden sticks. The chief referee (shushin) holds RED in his RIGHT hand and WHITE in his LEFT hand. The two side referees (fukushin) hold WHITE in their RIGHT hand and RED in their LEFT hand. All referees face the center of the court and are clearly visible.

Timeline:
0-2 s: The players stand facing each other at the starting lines.
2-4 s: The players stop and lower their shinai; the match time is over.
about 4 s, SIGNAL: The chief referee crosses both flags HIGH in front of his body, above head height, into an X and holds them still. The movement is crisp and clearly visible.
4-7 s: The X stays still.
7-8 s: everyone stands still.

Sound: gym ambience, the chief referee's call.

Avoid: camera, tripod, cuts, scene change, extra referees, extra flags, flags changing color or hand, text, subtitles, slow motion.
```

### 止め（YAME・図6／主審／両旗を真上）

旗を出した瞬間の画像:

```
Photo, freeze-frame, Japanese school gymnasium, square kendo court with white lines, view from the spectator side, slightly raised. Two kendo players in full bogu (one RED tasuki, one WHITE tasuki) and exactly three referees in navy blazers, white shirts, ties and grey trousers, all fully visible. Chief referee: RED flag in RIGHT hand, WHITE in LEFT. Side referees: WHITE in RIGHT hand, RED in LEFT. At this instant: The chief referee raises BOTH flags straight up above his head, arms fully extended. No camera, no text.
```

動画のプロンプト:

```
Kendo match video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a Japanese school gymnasium with a wooden floor and a square kendo court marked with white lines. The view is from the spectator side, slightly raised, wide enough that both players and all three referees are fully visible for the whole video. Players: two kendo players in full bogu, dark navy keikogi and hakama, each with exactly one bamboo shinai; one wears a RED tasuki ribbon on his back, the other a WHITE tasuki ribbon. Referees: exactly three, in navy blazers, white shirts, ties and grey trousers. Each holds one solid bright RED flag and one solid WHITE flag on short wooden sticks. The chief referee (shushin) holds RED in his RIGHT hand and WHITE in his LEFT hand. The two side referees (fukushin) hold WHITE in their RIGHT hand and RED in their LEFT hand. All referees face the center of the court and are clearly visible.

Timeline:
0-2 s: The players are moving and exchanging strikes.
2-4 s: One player's men string comes loose.
about 4 s, SIGNAL: The chief referee raises BOTH flags straight up above his head, arms fully extended. The movement is crisp and clearly visible.
4-7 s: The players stop moving and the flags stay up.
7-8 s: everyone stands still.

Sound: gym ambience, the chief referee's call.

Avoid: camera, tripod, cuts, scene change, extra referees, extra flags, flags changing color or hand, text, subtitles, slow motion.
```

### 分かれ（WAKARE・図7／主審／両旗を前へ）

旗を出した瞬間の画像:

```
Photo, freeze-frame, Japanese school gymnasium, square kendo court with white lines, view from the spectator side, slightly raised. Two kendo players in full bogu (one RED tasuki, one WHITE tasuki) and exactly three referees in navy blazers, white shirts, ties and grey trousers, all fully visible. Chief referee: RED flag in RIGHT hand, WHITE in LEFT. Side referees: WHITE in RIGHT hand, RED in LEFT. At this instant: The chief referee extends both flags forward horizontally, pointing between the two players. No camera, no text.
```

動画のプロンプト:

```
Kendo match video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a Japanese school gymnasium with a wooden floor and a square kendo court marked with white lines. The view is from the spectator side, slightly raised, wide enough that both players and all three referees are fully visible for the whole video. Players: two kendo players in full bogu, dark navy keikogi and hakama, each with exactly one bamboo shinai; one wears a RED tasuki ribbon on his back, the other a WHITE tasuki ribbon. Referees: exactly three, in navy blazers, white shirts, ties and grey trousers. Each holds one solid bright RED flag and one solid WHITE flag on short wooden sticks. The chief referee (shushin) holds RED in his RIGHT hand and WHITE in his LEFT hand. The two side referees (fukushin) hold WHITE in their RIGHT hand and RED in their LEFT hand. All referees face the center of the court and are clearly visible.

Timeline:
0-2 s: The two players stand close in tsubazeriai, not moving.
2-4 s: They stay stuck in tsubazeriai for two seconds.
about 4 s, SIGNAL: The chief referee extends both flags forward horizontally, pointing between the two players. The movement is crisp and clearly visible.
4-7 s: The players step apart to the starting distance, then the chief referee lowers both flags.
7-8 s: everyone stands still.

Sound: gym ambience, the chief referee's call.

Avoid: camera, tripod, cuts, scene change, extra referees, extra flags, flags changing color or hand, text, subtitles, slow motion.
```

### 合議（GOGI・図8／主審／右手で両旗を真上）

旗を出した瞬間の画像:

```
Photo, freeze-frame, Japanese school gymnasium, square kendo court with white lines, view from the spectator side, slightly raised. Two kendo players in full bogu (one RED tasuki, one WHITE tasuki) and exactly three referees in navy blazers, white shirts, ties and grey trousers, all fully visible. Chief referee: RED flag in RIGHT hand, WHITE in LEFT. Side referees: WHITE in RIGHT hand, RED in LEFT. At this instant: The chief referee moves BOTH flags into his RIGHT hand and raises them straight up above his head. No camera, no text.
```

動画のプロンプト:

```
Kendo match video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a Japanese school gymnasium with a wooden floor and a square kendo court marked with white lines. The view is from the spectator side, slightly raised, wide enough that both players and all three referees are fully visible for the whole video. Players: two kendo players in full bogu, dark navy keikogi and hakama, each with exactly one bamboo shinai; one wears a RED tasuki ribbon on his back, the other a WHITE tasuki ribbon. Referees: exactly three, in navy blazers, white shirts, ties and grey trousers. Each holds one solid bright RED flag and one solid WHITE flag on short wooden sticks. The chief referee (shushin) holds RED in his RIGHT hand and WHITE in his LEFT hand. The two side referees (fukushin) hold WHITE in their RIGHT hand and RED in their LEFT hand. All referees face the center of the court and are clearly visible.

Timeline:
0-2 s: The players are in chudan, the referees hold both flags down at their sides.
2-4 s: A strike happens and the referees look at each other.
about 4 s, SIGNAL: The chief referee moves BOTH flags into his RIGHT hand and raises them straight up above his head. The movement is crisp and clearly visible.
4-7 s: The two side referees walk toward the center of the court.
7-8 s: everyone stands still.

Sound: gym ambience, the chief referee's call.

Avoid: camera, tripod, cuts, scene change, extra referees, extra flags, flags changing color or hand, text, subtitles, slow motion.
```

### 赤の反則（HANSOKU_RED・図9／主審／赤を斜め下）

旗を出した瞬間の画像:

```
Photo, freeze-frame, Japanese school gymnasium, square kendo court with white lines, view from the spectator side, slightly raised. Two kendo players in full bogu (one RED tasuki, one WHITE tasuki) and exactly three referees in navy blazers, white shirts, ties and grey trousers, all fully visible. Chief referee: RED flag in RIGHT hand, WHITE in LEFT. Side referees: WHITE in RIGHT hand, RED in LEFT. At this instant: The chief referee raises the RED flag diagonally DOWNWARD toward the red player, and shows one finger with his other hand. No camera, no text.
```

動画のプロンプト:

```
Kendo match video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a Japanese school gymnasium with a wooden floor and a square kendo court marked with white lines. The view is from the spectator side, slightly raised, wide enough that both players and all three referees are fully visible for the whole video. Players: two kendo players in full bogu, dark navy keikogi and hakama, each with exactly one bamboo shinai; one wears a RED tasuki ribbon on his back, the other a WHITE tasuki ribbon. Referees: exactly three, in navy blazers, white shirts, ties and grey trousers. Each holds one solid bright RED flag and one solid WHITE flag on short wooden sticks. The chief referee (shushin) holds RED in his RIGHT hand and WHITE in his LEFT hand. The two side referees (fukushin) hold WHITE in their RIGHT hand and RED in their LEFT hand. All referees face the center of the court and are clearly visible.

Timeline:
0-2 s: The players are in chudan, the referees hold both flags down at their sides.
2-4 s: The RED player's shinai falls out of his hands onto the floor.
about 4 s, SIGNAL: The chief referee raises the RED flag diagonally DOWNWARD toward the red player, and shows one finger with his other hand. The movement is crisp and clearly visible.
4-7 s: The flag and the finger stay still.
7-8 s: everyone stands still.

Sound: gym ambience, the chief referee's call.

Avoid: camera, tripod, cuts, scene change, extra referees, extra flags, flags changing color or hand, text, subtitles, slow motion.
```

### 同時反則（HANSOKU_BOTH・図10／主審／両旗を斜め下）

旗を出した瞬間の画像:

```
Photo, freeze-frame, Japanese school gymnasium, square kendo court with white lines, view from the spectator side, slightly raised. Two kendo players in full bogu (one RED tasuki, one WHITE tasuki) and exactly three referees in navy blazers, white shirts, ties and grey trousers, all fully visible. Chief referee: RED flag in RIGHT hand, WHITE in LEFT. Side referees: WHITE in RIGHT hand, RED in LEFT. At this instant: The chief referee raises BOTH flags diagonally DOWNWARD. No camera, no text.
```

動画のプロンプト:

```
Kendo match video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a Japanese school gymnasium with a wooden floor and a square kendo court marked with white lines. The view is from the spectator side, slightly raised, wide enough that both players and all three referees are fully visible for the whole video. Players: two kendo players in full bogu, dark navy keikogi and hakama, each with exactly one bamboo shinai; one wears a RED tasuki ribbon on his back, the other a WHITE tasuki ribbon. Referees: exactly three, in navy blazers, white shirts, ties and grey trousers. Each holds one solid bright RED flag and one solid WHITE flag on short wooden sticks. The chief referee (shushin) holds RED in his RIGHT hand and WHITE in his LEFT hand. The two side referees (fukushin) hold WHITE in their RIGHT hand and RED in their LEFT hand. All referees face the center of the court and are clearly visible.

Timeline:
0-2 s: The players are near the court boundary line.
2-4 s: Both players step out over the white boundary line at the same time.
about 4 s, SIGNAL: The chief referee raises BOTH flags diagonally DOWNWARD. The movement is crisp and clearly visible.
4-7 s: The flags stay still.
7-8 s: everyone stands still.

Sound: gym ambience, the chief referee's call.

Avoid: camera, tripod, cuts, scene change, extra referees, extra flags, flags changing color or hand, text, subtitles, slow motion.
```

### 旗を下ろす（LOWER_FLAG・図2／主審・副審・副審／赤を下ろす）

旗を出した瞬間の画像:

```
Photo, freeze-frame, Japanese school gymnasium, square kendo court with white lines, view from the spectator side, slightly raised. Two kendo players in full bogu (one RED tasuki, one WHITE tasuki) and exactly three referees in navy blazers, white shirts, ties and grey trousers, all fully visible. Chief referee: RED flag in RIGHT hand, WHITE in LEFT. Side referees: WHITE in RIGHT hand, RED in LEFT. At this instant: All three referees lower the red flag back down to their sides at the same time, as the chief referee calls the next bout. No camera, no text.
```

動画のプロンプト:

```
Kendo match video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a Japanese school gymnasium with a wooden floor and a square kendo court marked with white lines. The view is from the spectator side, slightly raised, wide enough that both players and all three referees are fully visible for the whole video. Players: two kendo players in full bogu, dark navy keikogi and hakama, each with exactly one bamboo shinai; one wears a RED tasuki ribbon on his back, the other a WHITE tasuki ribbon. Referees: exactly three, in navy blazers, white shirts, ties and grey trousers. Each holds one solid bright RED flag and one solid WHITE flag on short wooden sticks. The chief referee (shushin) holds RED in his RIGHT hand and WHITE in his LEFT hand. The two side referees (fukushin) hold WHITE in their RIGHT hand and RED in their LEFT hand. All referees face the center of the court and are clearly visible.

Timeline:
0-2 s: All three referees are holding the RED flag diagonally up after a point; the players walk back to the starting lines.
2-4 s: The players stand at the starting lines.
about 4 s, SIGNAL: All three referees lower the red flag back down to their sides at the same time, as the chief referee calls the next bout. The movement is crisp and clearly visible.
4-7 s: All flags are down.
7-8 s: everyone stands still.

Sound: gym ambience, the chief referee's call.

Avoid: camera, tripod, cuts, scene change, extra referees, extra flags, flags changing color or hand, text, subtitles, slow motion.
```

### 始め（HAJIME・図1／主審／旗は体側のまま）

旗を出した瞬間の画像:

```
Photo, freeze-frame, Japanese school gymnasium, square kendo court with white lines, view from the spectator side, slightly raised. Two kendo players in full bogu (one RED tasuki, one WHITE tasuki) and exactly three referees in navy blazers, white shirts, ties and grey trousers, all fully visible. Chief referee: RED flag in RIGHT hand, WHITE in LEFT. Side referees: WHITE in RIGHT hand, RED in LEFT. At this instant: The chief referee calls "Hajime!" with both flags still down at his sides. No camera, no text.
```

動画のプロンプト:

```
Kendo match video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. Scene: a Japanese school gymnasium with a wooden floor and a square kendo court marked with white lines. The view is from the spectator side, slightly raised, wide enough that both players and all three referees are fully visible for the whole video. Players: two kendo players in full bogu, dark navy keikogi and hakama, each with exactly one bamboo shinai; one wears a RED tasuki ribbon on his back, the other a WHITE tasuki ribbon. Referees: exactly three, in navy blazers, white shirts, ties and grey trousers. Each holds one solid bright RED flag and one solid WHITE flag on short wooden sticks. The chief referee (shushin) holds RED in his RIGHT hand and WHITE in his LEFT hand. The two side referees (fukushin) hold WHITE in their RIGHT hand and RED in their LEFT hand. All referees face the center of the court and are clearly visible.

Timeline:
0-2 s: The two players crouch in sonkyo at the starting lines; the referees hold both flags down at their sides.
2-4 s: The players stand up into chudan.
about 4 s, SIGNAL: The chief referee calls "Hajime!" with both flags still down at his sides. The movement is crisp and clearly visible.
4-7 s: The players start moving.
7-8 s: everyone stands still.

Sound: gym ambience, the chief referee's call.

Avoid: camera, tripod, cuts, scene change, extra referees, extra flags, flags changing color or hand, text, subtitles, slow motion.
```

---

## 確認（30秒で。1つでも×なら直さずに捨てて次へ）

- 当たる瞬間（旗なら旗を出した瞬間）が、決めたとおりに見える1コマがある
- 途中で切れない・人が入れ替わらない・背景が変わらない・カメラが映らない
- 赤いたすきの人が左のまま（旗は、主審が右手に赤）

正解の書き方（ファイル名・技・打った人・部位・時刻）は v1 の資料と同じです。
