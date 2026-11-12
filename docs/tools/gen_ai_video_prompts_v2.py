# AI動画プロンプト v2 を、1つのデータから md とチェックページ用 JSON に書き出す
# 使い方: python3 docs/tools/gen_ai_video_prompts_v2.py <出力json> docs/ai-video-prompts-v2.md
import json, sys

KIAI = {"men": "Men", "kote": "Kote", "do": "Do", "tsuki": "Tsuki"}
# 当たる部位の、はっきりした言い方
TARGET = {
 "men": "the shinai comes DOWN and lands on the top center of the receiver's men (top of the head), the shinai almost horizontal",
 "migimen": "the shinai comes down at an angle and lands on the receiver's RIGHT temple of the men, the shinai about 45 degrees",
 "kote": "the shinai comes down and lands on the receiver's RIGHT kote (right wrist glove), the shinai almost horizontal",
 "do": "the shinai swings across and lands flat on the RIGHT side of the receiver's do (the lacquered chest armor)",
 "gyakudo": "the shinai swings across and lands flat on the LEFT side of the receiver's do (the lacquered chest armor)",
 "tsuki": "the shinai tip goes straight forward and touches the receiver's throat guard (tsuki-dare), arms fully extended",
}

# [id, 名前, 分類, ★, 部位(正解), setup 2-3s, action 3-4s, contact, after 4-6s]
SHIKAKE = [
 ["shomen","正面","一本打ち",0,"面","The receiver's shinai tip opens slightly to his right.","The attacker raises the shinai straight up above his head with both hands, then steps in with one short fumikomi.",TARGET["men"]+".","The attacker passes by the receiver's left side in a straight line and stops."],
 ["migimen","右面","一本打ち",0,"面（右）","The receiver stays in chudan.","The attacker raises the shinai above his head and steps in with one short fumikomi.",TARGET["migimen"]+".","The attacker passes by in a straight line and stops."],
 ["kote","小手","一本打ち",0,"小手","The receiver raises his shinai tip slightly, exposing his right wrist.","The attacker lifts the shinai only a little and steps in quickly.",TARGET["kote"]+".","The attacker stays close in front of the receiver, then both step back to distance."],
 ["do","胴（右胴）","一本打ち",0,"胴","The receiver raises both hands above his head as if to strike men, exposing his body.","The attacker raises the shinai and steps diagonally forward to the right.",TARGET["do"]+".","The attacker passes by the receiver's right side in a straight line and stops."],
 ["gyakudo","逆胴（左胴）","一本打ち",1,"胴（左）","The receiver raises both hands above his head, exposing his body.","The attacker raises the shinai and steps forward slightly to the left.",TARGET["gyakudo"]+".","The attacker steps back to distance."],
 ["tsuki","突き","一本打ち",0,"突き","The receiver's shinai tip drops slightly to his right.","The attacker steps in with one short fumikomi, extending both arms forward.",TARGET["tsuki"]+".","The attacker immediately pulls the hands back to chudan and steps back."],
 ["kotemen","小手面","連続技",0,"小手→面","The receiver raises his shinai tip slightly.","The attacker steps in and hits the receiver's right kote; the receiver steps back one step.","FIRST at about 3.5 s the shinai lands on the receiver's RIGHT kote; THEN at about 4.5 s, without stopping, "+TARGET["men"]+".","The attacker passes by the receiver's left side and stops."],
 ["kotedo","小手胴","連続技",0,"小手→胴","The receiver raises his shinai tip slightly.","The attacker steps in and hits the receiver's right kote; the receiver raises both hands to defend.","FIRST at about 3.5 s the shinai lands on the receiver's RIGHT kote; THEN at about 4.5 s "+TARGET["do"]+".","The attacker passes by the receiver's right side and stops."],
 ["mendo","面胴","連続技",0,"面→胴","The receiver stays in chudan.","The attacker strikes at men; the receiver raises his shinai horizontally above his head to block it.","FIRST at about 3.5 s the attacker's shinai hits the receiver's raised shinai above his head; THEN at about 4.5 s "+TARGET["do"]+".","The attacker passes by the receiver's right side and stops."],
 ["menmen","面面","連続技",0,"面→面","The receiver stays in chudan.","The attacker strikes men; the receiver steps back one step.","FIRST at about 3.5 s "+TARGET["men"]+"; THEN at about 4.5 s the attacker steps in again and the shinai lands on the top center of the men a second time.","The attacker passes by the receiver's left side and stops."],
 ["kotemendo","小手面胴","三段の技",0,"小手→面→胴","The receiver raises his shinai tip slightly.","The attacker steps in and hits kote while the receiver steps back.","At about 3.3 s the shinai lands on the receiver's RIGHT kote, at about 4.0 s on the top center of the men, and at about 4.7 s on the RIGHT side of the do, in one continuous attack.","The attacker passes by the receiver's right side and stops."],
 ["omoteharai","表払い面","払い技",0,"面","The receiver stays in chudan.","From the LEFT side of the receiver's shinai, the attacker sweeps the receiver's shinai upward with a small, sharp motion so its tip points away from the center.","Right after the sweep, "+TARGET["men"]+".","The attacker passes by the receiver's left side and stops."],
 ["uraharai","裏払い面","払い技",1,"面","The receiver stays in chudan.","From the RIGHT side of the receiver's shinai, the attacker sweeps the receiver's shinai upward with a small, sharp motion.","Right after the sweep, "+TARGET["men"]+".","The attacker passes by the receiver's left side and stops."],
 ["haraikote","払い小手","払い技",1,"小手","The receiver stays in chudan.","The attacker sweeps the receiver's shinai to the side with a small, sharp motion, exposing the right wrist.","Right after the sweep, "+TARGET["kote"]+".","Both step back to distance."],
 ["makiotoshi","巻き落とし面","巻き技",1,"面","The receiver stays in chudan.","The attacker winds his shinai around the receiver's shinai in a small circle and presses it down to the side.","Right after the wind, "+TARGET["men"]+".","The attacker passes by the receiver's left side and stops."],
 ["makiage","巻き上げ小手","巻き技",1,"小手","The receiver stays in chudan.","The attacker winds the receiver's shinai upward in a small circle, exposing the right wrist.","Right after the wind, "+TARGET["kote"]+".","Both step back to distance."],
 ["debanamen","出ばな面","出ばな技",0,"面","The receiver starts to step forward and lifts his hands to attack.","At that exact moment the attacker steps in first with one short fumikomi.",TARGET["men"]+", before the receiver's own attack comes down.","The attacker passes by the receiver's left side and stops."],
 ["debanakote","出ばな小手","出ばな技",0,"小手","The receiver starts to step forward and lifts his shinai tip.","At that exact moment the attacker steps in quickly.",TARGET["kote"]+", while the receiver's hands are still rising.","Both stop close together, then step back to distance."],
 ["hikimen","引き面","引き技",0,"面","Both stand close in tsubazeriai, hands pressed together near each other's chest.","The attacker pushes the receiver's hands down, then steps BACKWARD while raising the shinai.",TARGET["men"]+", while the attacker is moving backward.","The attacker keeps moving backward two steps and stops in chudan."],
 ["hikikote","引き小手","引き技",0,"小手","Both stand close in tsubazeriai.","The attacker moves the receiver's hands slightly to the side, then steps BACKWARD.",TARGET["kote"]+", while the attacker is moving backward.","The attacker keeps moving backward two steps and stops in chudan."],
 ["hikido","引き胴","引き技",0,"胴","Both stand close in tsubazeriai.","The attacker pushes the receiver's hands down; the receiver pushes back and his hands rise; the attacker steps BACKWARD.",TARGET["do"]+", while the attacker is moving backward.","The attacker keeps moving backward two steps and stops in chudan."],
 ["katsugimen","かつぎ面","かつぎ技",1,"面","The receiver stays in chudan.","The attacker swings the shinai back over his LEFT shoulder (katsugi); the receiver raises his shinai tip in reaction.",TARGET["men"]+".","The attacker passes by the receiver's left side and stops."],
 ["katsugikote","かつぎ小手","かつぎ技",1,"小手","The receiver stays in chudan.","The attacker swings the shinai back over his LEFT shoulder; the receiver lowers his shinai tip in reaction.",TARGET["kote"]+".","Both step back to distance."],
 ["katatemen","片手面","片手技",1,"面","The receiver stays in chudan.","The attacker releases his right hand and swings the shinai with the LEFT hand only, arm fully extended.","With the left hand only, "+TARGET["men"]+".","The attacker brings the right hand back to the shinai and returns to chudan."],
 ["katatetsuki","片手突き","片手技",1,"突き","The receiver stays in chudan.","The attacker releases his right hand and thrusts forward with the LEFT hand only.","With the left hand only, "+TARGET["tsuki"]+".","The attacker pulls back, brings the right hand back to the shinai and returns to chudan."],
 ["jodanmen","上段からの面","上段技",1,"面","The attacker stands in hidari-jodan-no-kamae: shinai raised above his head, LEFT foot forward. The receiver stays in chudan.","The attacker steps in from jodan.","From jodan in one motion, "+TARGET["men"]+".","The attacker passes by and returns to jodan."],
 ["jodankote","上段からの小手","上段技",1,"小手","The attacker stands in hidari-jodan-no-kamae: shinai raised above his head, LEFT foot forward. The receiver stays in chudan.","The attacker steps in from jodan.","From jodan in one motion, "+TARGET["kote"]+".","The attacker steps back and returns to jodan."],
]
OJI = [
 ["mennukido","面抜き胴","抜き技",0,"胴","The receiver raises his shinai and starts to strike men.","The attacker moves diagonally forward to the right; the receiver's shinai misses completely and hits nothing.",TARGET["do"]+".","The attacker passes by the receiver's right side and stops."],
 ["mennukimen","面抜き面","抜き技",1,"面","The receiver raises his shinai and strikes men.","The attacker steps back so the receiver's shinai misses and comes down in the empty air.","Then the attacker steps in: "+TARGET["men"]+".","The attacker passes by the receiver's left side and stops."],
 ["kotenukimen","小手抜き面","抜き技",0,"面","The receiver strikes at the attacker's kote.","The attacker raises both hands above his head so the receiver's shinai misses the wrist and hits nothing.","Directly from that raised position, "+TARGET["men"]+".","The attacker passes by the receiver's left side and stops."],
 ["kotesuriage","小手すり上げ面","すり上げ技",0,"面","The receiver strikes at the attacker's kote.","The attacker slides the receiver's shinai upward with the back side of his own shinai, in a small arc, deflecting it.","In the same smooth motion, "+TARGET["men"]+".","The attacker passes by the receiver's left side and stops."],
 ["mensuriage","面すり上げ面","すり上げ技",0,"面","The receiver raises his shinai and strikes men.","The attacker slides the receiver's shinai upward with his own shinai, deflecting it to the side.","In the same smooth motion, "+TARGET["men"]+".","The attacker passes by the receiver's left side and stops."],
 ["menkaeshido","面返し胴","返し技",0,"胴","The receiver raises his shinai and strikes men.","The attacker meets the receiver's shinai with the front side of his own shinai above his head, then turns his wrists.",TARGET["do"]+".","The attacker passes by the receiver's right side and stops."],
 ["kotekaeshimen","小手返し面","返し技",0,"面","The receiver strikes at the attacker's kote.","The attacker receives the receiver's shinai with his own shinai, then turns his wrists.",TARGET["men"]+".","The attacker passes by the receiver's left side and stops."],
 ["menkaeshimen","面返し面","返し技",1,"面","The receiver raises his shinai and strikes men.","The attacker receives the receiver's shinai with his own shinai above his head, then turns his wrists.",TARGET["men"]+".","The attacker passes by the receiver's left side and stops."],
 ["douchiotoshi","胴打ち落とし面","打ち落とし技",0,"面","The receiver swings his shinai toward the attacker's right do.","The attacker steps diagonally back to the left and knocks the receiver's shinai down near its middle.","Immediately, "+TARGET["men"]+".","The attacker passes by and stops."],
]
# [id, 名前, 図, start 0-2, trigger 2-4, signal ~4, hold 4-7, 誰が・色]
FLAGS = [
 ["RED_IPPON","赤の一本","図2","The players are in chudan, the referees hold both flags down at their sides.","The RED player steps in and his shinai lands clearly on the top of the WHITE player's men.","All three referees raise the RED flag diagonally upward to the side, at about 45 degrees, and keep the white flag down.","The three red flags stay up, perfectly still.","主審・副審・副審／赤"],
 ["WHITE_IPPON","白の一本","図2","The players are in chudan, the referees hold both flags down at their sides.","The WHITE player steps in and his shinai lands clearly on the RED player's right wrist (kote).","All three referees raise the WHITE flag diagonally upward to the side, at about 45 degrees, and keep the red flag down.","The three white flags stay up, perfectly still.","主審・副審・副審／白"],
 ["SPLIT_DECISION","2対1","図2","The players are in chudan, the referees hold both flags down at their sides.","The RED player strikes men.","The chief referee and ONE side referee raise the RED flag diagonally upward; the OTHER side referee waves both flags left and right low in front of his body.","The two red flags stay up; the waving referee stops and lowers his flags.","主審・副審1／赤、副審1／振る"],
 ["NOT_ACCEPTED","認めない","図3","The players are in chudan, the referees hold both flags down at their sides.","The WHITE player strikes weakly; the shinai only brushes the men.","ONE side referee waves both flags left and right, low in front of his body, three times. The other two referees keep their flags down.","All flags are down again.","副審1／振る"],
 ["ABSTAIN","棄権","図4","The players are in chudan, the referees hold both flags down at their sides.","The two players strike at the same time and the view is unclear.","ONE side referee crosses both flags low in front of his body into an X and holds them still.","The X stays still for 2 seconds, then the flags go down.","副審1／交差（下）"],
 ["HIKIWAKE","引き分け","図5","The players stand facing each other at the starting lines.","The players stop and lower their shinai; the match time is over.","The chief referee crosses both flags HIGH in front of his body, above head height, into an X and holds them still.","The X stays still.","主審／交差（上）"],
 ["YAME","止め","図6","The players are moving and exchanging strikes.","One player's men string comes loose.","The chief referee raises BOTH flags straight up above his head, arms fully extended.","The players stop moving and the flags stay up.","主審／両旗を真上"],
 ["WAKARE","分かれ","図7","The two players stand close in tsubazeriai, not moving.","They stay stuck in tsubazeriai for two seconds.","The chief referee extends both flags forward horizontally, pointing between the two players.","The players step apart to the starting distance, then the chief referee lowers both flags.","主審／両旗を前へ"],
 ["GOGI","合議","図8","The players are in chudan, the referees hold both flags down at their sides.","A strike happens and the referees look at each other.","The chief referee moves BOTH flags into his RIGHT hand and raises them straight up above his head.","The two side referees walk toward the center of the court.","主審／右手で両旗を真上"],
 ["HANSOKU_RED","赤の反則","図9","The players are in chudan, the referees hold both flags down at their sides.","The RED player's shinai falls out of his hands onto the floor.","The chief referee raises the RED flag diagonally DOWNWARD toward the red player, and shows one finger with his other hand.","The flag and the finger stay still.","主審／赤を斜め下"],
 ["HANSOKU_BOTH","同時反則","図10","The players are near the court boundary line.","Both players step out over the white boundary line at the same time.","The chief referee raises BOTH flags diagonally DOWNWARD.","The flags stay still.","主審／両旗を斜め下"],
 ["LOWER_FLAG","旗を下ろす","図2","All three referees are holding the RED flag diagonally up after a point; the players walk back to the starting lines.","The players stand at the starting lines.","All three referees lower the red flag back down to their sides at the same time, as the chief referee calls the next bout.","All flags are down.","主審・副審・副審／赤を下ろす"],
 ["HAJIME","始め","図1","The two players crouch in sonkyo at the starting lines; the referees hold both flags down at their sides.","The players stand up into chudan.","The chief referee calls \"Hajime!\" with both flags still down at his sides.","The players start moving.","主審／旗は体側のまま"],
]

W_SCENE = ("Kendo teaching demonstration video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. "
 "Scene: a quiet Japanese dojo with a wooden floor and plain light walls, even soft daylight. The view is exactly side-on at chest height, wide enough that both people are fully visible from head to feet for the whole video. "
 "People: two adult kendo practitioners in full bogu (men with metal grille, kote, do, tare), dark navy keikogi and hakama. Each holds exactly one straight bamboo shinai with both hands. "
 "The LEFT person is the attacker and wears a RED tasuki ribbon on the back of his do. The RIGHT person is the receiver and wears a WHITE tasuki ribbon. They never swap sides.")
W_END = ("Movement: clear and deliberate like a teaching demonstration, each position readable in every frame, real-time speed. "
 "Sound: only footsteps, the bamboo hit and the kiai.")
NEG = ("camera, tripod, cuts, scene change, background change, extra people, extra shinai, bending or broken shinai, sparks, text, subtitles, slow motion, "
 "people turning around, people swapping sides, missing the target, blocking unless described")

def waza_video(r, oji):
    id_, name, cat, star, part, setup, action, contact, after = r
    kiai = KIAI["do"] if "胴" in part.split("→")[-1] else KIAI["kote"] if part.split("→")[-1].startswith("小手") else KIAI["tsuki"] if "突き" in part else KIAI["men"]
    lead = "the RIGHT receiver attacks first" if oji else "the LEFT attacker starts"
    return (W_SCENE + "\n\nTimeline (" + lead + "):\n"
      "0-2 s: both stand still in chudan-no-kamae, shinai tips just touching.\n"
      "2-3 s: " + setup + "\n"
      "3-4 s: " + action + "\n"
      "about 4 s, CONTACT: " + contact + " A sharp bamboo \"pak\" sound and the attacker shouts \"" + kiai + "!\"\n"
      "4-6 s: " + after + "\n"
      "6-8 s: both stand still in chudan-no-kamae again, facing each other.\n\n" + W_END + "\n\nAvoid: " + NEG + ".")

def waza_start_img(r):
    return ("Photo, side view at chest height, quiet Japanese dojo, wooden floor, plain light walls, soft daylight. Two adult kendo practitioners in full bogu, dark navy keikogi and hakama, fully visible head to feet. "
      "LEFT: attacker with a RED tasuki ribbon on the back of the do. RIGHT: receiver with a WHITE tasuki ribbon. Both in chudan-no-kamae, each holding one straight bamboo shinai with both hands, shinai tips just touching. No camera, no text.")

def waza_hit_img(r, oji):
    id_, name, cat, star, part, setup, action, contact, after = r
    last = part.split("→")[-1]
    key = {"面": "men", "面（右）": "migimen", "小手": "kote", "胴": "do", "胴（左）": "gyakudo", "突き": "tsuki"}[last]
    c = TARGET[key].replace("the shinai", "the LEFT attacker's shinai", 1)
    if id_.startswith("katate"): c += ", held in the LEFT hand only"
    if id_.startswith("jodan"): c += ", struck from hidari-jodan"
    return ("Photo, freeze-frame at the exact moment of a kendo strike, side view at chest height, same dojo, same two people and clothes as the first image (LEFT attacker with RED tasuki, RIGHT receiver with WHITE tasuki), both fully visible head to feet. "
      "At this instant, " + c + ". " + ("The attacker is stepping BACKWARD, moving away from the receiver." if id_.startswith("hiki") else "The attacker's front foot is just landing from the step.") + " Each person holds exactly one straight bamboo shinai. No camera, no text, no motion blur on the contact point.")

F_SCENE = ("Kendo match video, 8 seconds, ONE continuous shot, locked-off static camera that never moves. "
 "Scene: a Japanese school gymnasium with a wooden floor and a square kendo court marked with white lines. The view is from the spectator side, slightly raised, wide enough that both players and all three referees are fully visible for the whole video. "
 "Players: two kendo players in full bogu, dark navy keikogi and hakama, each with exactly one bamboo shinai; one wears a RED tasuki ribbon on his back, the other a WHITE tasuki ribbon. "
 "Referees: exactly three, in navy blazers, white shirts, ties and grey trousers. Each holds one solid bright RED flag and one solid WHITE flag on short wooden sticks. "
 "The chief referee (shushin) holds RED in his RIGHT hand and WHITE in his LEFT hand. The two side referees (fukushin) hold WHITE in their RIGHT hand and RED in their LEFT hand. All referees face the center of the court and are clearly visible.")

def flag_video(r):
    id_, name, fig, start, trigger, signal, hold, who = r
    return (F_SCENE + "\n\nTimeline:\n"
      "0-2 s: " + start + "\n"
      "2-4 s: " + trigger + "\n"
      "about 4 s, SIGNAL: " + signal + " The movement is crisp and clearly visible.\n"
      "4-7 s: " + hold + "\n"
      "7-8 s: everyone stands still.\n\n"
      "Sound: gym ambience, the chief referee's call.\n\nAvoid: camera, tripod, cuts, scene change, extra referees, extra flags, flags changing color or hand, text, subtitles, slow motion.")

def flag_signal_img(r):
    id_, name, fig, start, trigger, signal, hold, who = r
    return ("Photo, freeze-frame, Japanese school gymnasium, square kendo court with white lines, view from the spectator side, slightly raised. Two kendo players in full bogu (one RED tasuki, one WHITE tasuki) and exactly three referees in navy blazers, white shirts, ties and grey trousers, all fully visible. "
      "Chief referee: RED flag in RIGHT hand, WHITE in LEFT. Side referees: WHITE in RIGHT hand, RED in LEFT. At this instant: " + signal + " No camera, no text.")

out = {"waza": [], "flags": []}
for grp, rows, oji in (("しかけ技", SHIKAKE, False), ("応じ技", OJI, True)):
    for r in rows:
        out["waza"].append({"id": r[0], "name": r[1], "cat": r[2], "star": r[3], "part": r[4], "group": grp,
          "video": waza_video(r, oji), "start": waza_start_img(r), "hit": waza_hit_img(r, oji)})
for r in FLAGS:
    out["flags"].append({"id": r[0], "name": r[1], "fig": r[2], "who": r[7], "video": flag_video(r), "hit": flag_signal_img(r)})
out["neg"] = NEG
json.dump(out, open(sys.argv[1], "w", encoding="utf-8"), ensure_ascii=False)

# --- markdown ---
L = []
L.append("# AIで剣道の動画を作るプロンプト v2（精度を上げた版）\n")
L.append("v1（`ai-video-prompts.md` / `ai-video-prompts-flags.md`）で作った試しの動画で、次の失敗が出たので作り直しました。\n")
L.append("| 失敗 | v2での対策 |\n|---|---|")
L.append("| 竹刀が面に当たらず、横で止まる | 「約4秒で当たる」と**時刻つきの流れ**で書く。当たる部位・竹刀の角度・音（パクッ）・掛け声まで書く |")
L.append("| 受ける人が竹刀を立てて受ける | 流れの各秒で受ける人の動きも書く（「中段のまま」など） |")
L.append("| 三脚とカメラが映る | 「三脚」という言葉を使わず、`locked-off static camera` と書く。`Avoid:` にも入れる |")
L.append("| 背景や人の位置が途中で飛ぶ | `ONE continuous shot` と `Avoid: cuts` |")
L.append("| 大股で歩くような踏み込み | `one short fumikomi` と書き、`teaching demonstration`（見本の速さ）にする |\n")
L.append("## いちばん効く使い方: 画像2枚 → 動画\n")
L.append("動画のAIに **最初の画像** と **最後の画像** を指定できる機能があれば（例: Veo の「フレームから動画」）、それを使ってください。\n")
L.append("1. 画像のAIで「最初の画像」（2人が中段）を作る。**全部の技で同じ1枚を使い回してよい**")
L.append("2. 画像のAIで「当たる瞬間の画像」を作る。**竹刀が部位に乗っているかを、ここで目で確かめる**（動画より何倍も早い）")
L.append("3. 動画のAIに、最初＝1、最後＝2 を指定して、下の「動画のプロンプト」を入れる\n")
L.append("こうすると「当たる瞬間」は画像で決まっているので、動画が当たらない失敗がほぼ無くなります。")
L.append("最初の画像だけ指定できるAIなら、1だけ使っても、人や場所がぶれにくくなります。")
L.append("画像を使えないAIなら、動画のプロンプトだけでも v1 より当たりやすくなっています。\n")
L.append("入れないもの（ネガティブプロンプト）の欄があるAIなら、そこに次を入れてください（動画のプロンプトの最後の `Avoid:` と同じです）。\n")
L.append("```\n" + NEG + "\n```\n")
L.append("> ★の技は、名前や形が道場で違うことがあるので先生に確かめてください。中学生以下の動画では突きは作らない。")
L.append("> 応じ技は、受ける人（右・白）が先に打ち、打った人の正解は「左・赤」です。")
L.append("> 審判の立ち位置は、先生か公式の規則で確かめてください。\n")
L.append("チェックページ（コピーボタン付き）にも同じ文が入っています。\n")
L.append("---\n\n## 技（36）\n")
L.append("### 最初の画像（全部の技で共通）\n\n```\n" + waza_start_img(None) + "\n```\n")
for w in out["waza"]:
    L.append("### " + w["name"] + ("★" if w["star"] else "") + "（" + w["group"] + "・" + w["cat"] + "／正解の部位: " + w["part"] + "）\n")
    L.append("当たる瞬間の画像:\n\n```\n" + w["hit"] + "\n```\n")
    L.append("動画のプロンプト:\n\n```\n" + w["video"] + "\n```\n")
L.append("---\n\n## 審判の旗（13）\n")
for f in out["flags"]:
    L.append("### " + f["name"] + "（" + f["id"] + "・" + f["fig"] + "／" + f["who"] + "）\n")
    L.append("旗を出した瞬間の画像:\n\n```\n" + f["hit"] + "\n```\n")
    L.append("動画のプロンプト:\n\n```\n" + f["video"] + "\n```\n")
L.append("---\n\n## 確認（30秒で。1つでも×なら直さずに捨てて次へ）\n")
L.append("- 当たる瞬間（旗なら旗を出した瞬間）が、決めたとおりに見える1コマがある")
L.append("- 途中で切れない・人が入れ替わらない・背景が変わらない・カメラが映らない")
L.append("- 赤いたすきの人が左のまま（旗は、主審が右手に赤）\n")
L.append("正解の書き方（ファイル名・技・打った人・部位・時刻）は v1 の資料と同じです。")
open(sys.argv[2], "w", encoding="utf-8").write("\n".join(L) + "\n")
print(len(out["waza"]), len(out["flags"]))
