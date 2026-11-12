# AIで剣道の動画を作るプロンプト v3【審判の旗】（正解データに使える版）

> 生成: `py docs/tools/gen_ai_video_prompts_v3.py docs`（技と審判の旗の md・注文表・コピー用ページを同時に作ります。直すときはスクリプトを直して作り直す）

技（打突・追跡）は別の資料です → [ai-video-prompts-v3-waza.md](ai-video-prompts-v3-waza.md)

動画 13 本。注文表は `ai-video-orders-v3-flags.csv`、コピー用ページは `ai-video-prompts-v3-flags.html`。

## 1. v2 からの変更

| v2 の問題 | なぜ正解データにならないか | v3 |
|---|---|---|
| 正解をプロンプトから書く | AIは注文どおりに旗を上げない（上げる手・色・人を取り違える） | 予定は照合用。正解は**動画を見て**注文表に書く |
| 主審の立ち位置と、赤の選手が画面のどちらかが決まっていない | 「どちらの旗が上がったか」と「どちらの選手の一本か」の対応が決まらない | 主審は**コートの向こう側でカメラの方を向く**、赤の選手は**いつも画面の左**（＝主審の右手の側）、副審は手前の左右の角、と書く |
| 旗を出すのはいつも約4秒 | 時刻のかたよりになる | 旗を出す時刻を 3.0〜5.0 秒でばらす |

## 2. 正解の付け方

1. 注文表 `ai-video-orders-v3-flags.csv` の1行を選び、下のプロンプトで動画を作る
2. ファイル名どおり（例 `gt_ai_flag_red_ippon.mp4`）に保存し、**切ったり変換したりしない**
3. **捨てるか決める**: 途中で切れる・審判が増える／消える・旗の色が途中で変わる・旗を持つ手が入れ替わる → **捨てる**。違う旗を上げた・時刻がずれた → **捨てない**（見たとおりに書く）
4. 注文表に「見た旗の時刻」「見た旗の表示」「どの審判が出したか（主審／左の副審／右の副審）」を書く
5. 選手の打ちも映っている動画は、技と同じく `/label/positions`・`/label/strikes` でも印を付けてよい（「一本」の欄は旗のとおりに）
6. **AIの動画は本番テスト用（holdout）に入れない**

> 旗の持ち方・主審の位置・旗の表示（図1〜10）は、先生か公式の規則で確かめてください。

---

## 3. 動画

### gt_ai_flag_red_ippon　赤の一本（図2）

- 予定（照合用）: 4.0秒 主審・副審2人／赤を斜め上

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

- 予定（照合用）: 3.5秒 主審・副審2人／白を斜め上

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

- 予定（照合用）: 5.0秒 主審と左の副審／赤を斜め上、右の副審／旗を振る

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

- 予定（照合用）: 4.5秒 左の副審／旗を振る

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

- 予定（照合用）: 3.0秒 右の副審／旗を下で交差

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

- 予定（照合用）: 4.0秒 主審／旗を上で交差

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

- 予定（照合用）: 3.5秒 主審／両旗を真上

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

- 予定（照合用）: 5.0秒 主審／両旗を前へ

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

- 予定（照合用）: 4.5秒 主審／右手で両旗を真上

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

- 予定（照合用）: 3.0秒 主審／赤を斜め下＋指1本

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

- 予定（照合用）: 4.0秒 主審／両旗を斜め下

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

- 予定（照合用）: 3.5秒 主審・副審2人／赤を下ろす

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

- 予定（照合用）: 5.0秒 主審／旗は体の横のまま「始め」

```
Realistic smartphone video of a real kendo match, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. Scene: a Japanese school gymnasium, a square kendo court marked with white lines on the wooden floor. Camera: a smartphone fixed on the spectator gallery, about 3 m high, looking at the court from the front. Players: two adult kendo players in full bogu, dark navy keikogi and hakama, each with exactly one bamboo shinai. The RED player (RED tasuki ribbon on the back) is on the LEFT of the frame, the WHITE player (WHITE tasuki ribbon) on the RIGHT, the whole time. Referees: exactly three, in navy blazers, white shirts and grey trousers, each holding one solid bright RED flag and one solid WHITE flag on short sticks. The chief referee (shushin) stands on the far side of the court FACING the camera, between the players; he holds RED in his RIGHT hand (the LEFT of the frame, toward the red player) and WHITE in his LEFT hand. The two side referees (fukushin) stand at the two near corners of the court, seen from the side; each holds WHITE in the RIGHT hand and RED in the LEFT hand. All three referees are fully visible the whole time.

Timeline:
0-1.5 s: the players move in chudan; the referees hold both flags down at their sides.
about 3.5 s: The players rise from sonkyo into chudan at the starting lines.
about 5.0 s, SIGNAL: The chief referee calls "Hajime!" with both flags still down at the sides, and the players start moving. The movement is crisp and clearly visible.
5.0-8 s: the signal is held for about two seconds, then the referees and players continue naturally.

Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, a phone or tripod in the frame, extra referees, extra flags, flags changing color or hand, the red and white players swapping sides.
```

