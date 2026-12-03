# AI動画プロンプト v3（正解データ用）を、1つのデータから「技」と「審判の旗」に分けて書き出す
# 使い方: py docs/tools/gen_ai_video_prompts_v3.py docs
#   技:   docs/ai-video-prompts-v3-waza.md,  docs/ai-video-orders-v3-waza.csv,  docs/ai-video-prompts-v3-waza.html
#   旗:   docs/ai-video-prompts-v3-flags.md, docs/ai-video-orders-v3-flags.csv, docs/ai-video-prompts-v3-flags.html
#
# v2 との違い（くわしくは md の最初）:
# - プロンプトは「注文」。正解は、できた動画を /label/positions と /label/strikes で見て付ける
# - 本当に測りたい場面（審判・別の組・隣のコート・横切る人・左右の入れ替わり・打たない動き）を入れる
# - 打つ人の色と画面の左右を分ける（いつも左が打つ、をやめる）。打つ時刻もばらす
# - 1本に打ちが0〜2回。打たない動画も作る（打突の出すぎを測るため）
import csv, html, json, os, re, sys

OUT = sys.argv[1] if len(sys.argv) > 1 else "docs"

# ---------------------------------------------------------------- 場面
# key: (日本語, 場面の文, カメラの文, ほかの人の文)  {t} = 横切る時刻
SCENES = {
 "G": ("学校の体育館・試合（審判3人）",
  "a Japanese school gymnasium during a kendo match, a square court marked with white lines on the wooden floor, spectators sitting along the far wall",
  "a smartphone fixed on the spectator gallery, about 3 m high, looking down diagonally at about 45 degrees to the line between the two players",
  "Exactly three referees in navy blazers, white shirts and grey trousers, each holding one red and one white flag low at the sides, stand inside the court around the two players and take small steps to keep a good view. Around {t} s one referee walks between the camera and the players for about one second, partly hiding them. The referees do not raise their flags."),
 "D": ("道場の稽古（奥で別の組が打っている）",
  "a Japanese dojo with a wooden floor during group practice",
  "a smartphone on a stand at chest height, about 5 m away, side-on to the main pair",
  "Behind the main pair, two other pairs in the same kind of bogu practice their own strikes at the same time, with their own kiai. They are smaller in the frame and sometimes overlap with the main pair. Only the main pair in front follows the timeline below."),
 "T": ("大会会場（隣のコートで別の試合）",
  "a large tournament hall with several kendo courts side by side, white tape lines on the floor",
  "a smartphone on a stand at the edge of the court, about 1.5 m high, slightly diagonal (about 30 degrees) to the players",
  "Three referees stand on the main court. Beyond the main court, another match is going on in the next court with its own two players and referees. Around {t} s a person in a tracksuit walks across the foreground from one side to the other."),
 "C": ("道場（ほかに誰もいない）",
  "a quiet Japanese dojo with a wooden floor and plain walls",
  "a smartphone on a stand at chest height, about 5 m away, exactly side-on to the players",
  "There is nobody else in the room."),
}
SCENE_CYCLE = ["G", "D", "T", "G", "D", "C", "T", "G"]

# 服  (日本語, 赤の人, 白の人)
CLOTHES = [
 ("2人とも紺", "dark navy keikogi and hakama", "dark navy keikogi and hakama"),
 ("赤が白い道着・白が紺", "white keikogi and white hakama", "dark navy keikogi and hakama"),
 ("2人とも白い道着", "white keikogi and white hakama", "white keikogi and white hakama"),
 ("2人とも紺", "dark navy keikogi and hakama", "dark navy keikogi and hakama"),
]
AGES = [("大人", "adult"), ("大人", "adult"), ("高校生", "high school")]

# ---------------------------------------------------------------- 技
# key: (日本語, 印の技 tech, 印の技の名前 waza, 分類, 当たる?, 文)  {A}=打つ人 {B}=相手
T_MEN = "{A}'s shinai comes DOWN and lands on the top center of {B}'s men (top of the head)"
T_KOTE = "{A}'s shinai lands on {B}'s RIGHT kote (right wrist glove)"
T_DO = "{A}'s shinai swings across and lands flat on the RIGHT side of {B}'s do (chest armor)"
TECH = {
 "men": ("面", "men", "tobikomi", "しかけ", True, "{A} steps in with one short fumikomi and strikes men: " + T_MEN + "."),
 "kote": ("小手", "kote", "tobikomi", "しかけ", True, "{A} steps in with a small, quick strike: " + T_KOTE + "."),
 "do": ("胴", "do", "tobikomi", "しかけ", True, "{B} lifts both hands a little; {A} steps diagonally forward and " + T_DO + "."),
 "tsuki": ("突き", "tsuki", "tobikomi", "しかけ", True, "{A} steps in and thrusts with both arms extended: {A}'s shinai tip touches {B}'s throat guard (tsuki-dare), then {A} pulls the hands back at once."),
 "debanamen": ("出ばな面", "men", "debana", "しかけ", True, "{B} starts to step forward and lift the hands to attack; at that very moment {A} strikes first: " + T_MEN + ", before {B}'s attack comes down."),
 "debanakote": ("出ばな小手", "kote", "debana", "しかけ", True, "{B} starts to step forward and lift the shinai tip; at that very moment " + T_KOTE + "."),
 "haraimen": ("払い面", "men", "harai", "しかけ", True, "{A} knocks {B}'s shinai aside with a small sharp sweep and immediately strikes: " + T_MEN + "."),
 "hikimen": ("引き面", "men", "hiki", "引き", True, "The two stand close in tsubazeriai. {A} pushes {B}'s hands down, then steps BACKWARD and strikes while moving back: " + T_MEN + "."),
 "hikikote": ("引き小手", "kote", "hiki", "引き", True, "The two stand close in tsubazeriai. {A} moves {B}'s hands slightly aside, then steps BACKWARD and strikes while moving back: " + T_KOTE + "."),
 "hikido": ("引き胴", "do", "hiki", "引き", True, "The two stand close in tsubazeriai. {B}'s hands rise; {A} steps BACKWARD and strikes while moving back: " + T_DO + "."),
 "kotemen": ("小手面（連続）", "kotemen", "renzoku", "しかけ", True, "{A} strikes {B}'s RIGHT kote and, without stopping, goes straight on to men: first the shinai lands on the kote, about half a second later " + T_MEN + "."),
 "kotedo": ("小手胴（連続）", "kotedo", "renzoku", "しかけ", True, "{A} strikes {B}'s RIGHT kote; {B} raises both hands to defend, and without stopping " + T_DO + "."),
 "menmen": ("面面（連続）", "menmen", "renzoku", "しかけ", True, "{A} strikes men while {B} steps back, then steps in again at once and strikes men a second time; both times " + T_MEN + "."),
 "blockedmen": ("面（受けられた）", "men", "tobikomi", "しかけ", False, "{A} steps in and strikes men, but {B} raises the shinai and blocks: {A}'s shinai hits {B}'s shinai above the head and does NOT touch the men."),
 "missedkote": ("小手（外れた）", "kote", "tobikomi", "しかけ", False, "{A} strikes at {B}'s kote, but {B} pulls the hands back and {A}'s shinai misses, hitting only the air."),
}
# 応じ技: 相手（{B}）が先に打ち、{A} が応じて打つ。印は2つ（{B} の打ち、{A} の打ち）
# key: (日本語, Bの打ち tech, Bは当たる?, Aの tech, Aの waza, 文)
OJI = {
 "mennukido": ("面抜き胴", "men", False, "do", "nuki", "{B} strikes men at {A}. {A} moves diagonally forward so {B}'s shinai misses and hits nothing, and in the same motion " + T_DO + "."),
 "kotenukimen": ("小手抜き面", "kote", False, "men", "nuki", "{B} strikes at {A}'s kote. {A} lifts both hands so {B}'s shinai misses, and from that raised position " + T_MEN + "."),
 "kotesuriagemen": ("小手すり上げ面", "kote", False, "men", "suriage", "{B} strikes at {A}'s kote. {A} slides {B}'s shinai up and aside with a small arc of {A}'s own shinai, and in the same smooth motion " + T_MEN + "."),
 "menkaeshido": ("面返し胴", "men", False, "do", "kaeshi", "{B} strikes men at {A}. {A} meets {B}'s shinai above the head with {A}'s own shinai, turns the wrists, and " + T_DO + "."),
 "kotekaeshimen": ("小手返し面", "kote", False, "men", "kaeshi", "{B} strikes at {A}'s kote. {A} catches {B}'s shinai with {A}'s own shinai, turns the wrists, and " + T_MEN + "."),
}
# 打たない動き（印を付けない）
NEG = {
 "seme": ("攻め（前に出るだけ）", "{A} presses forward with the shinai tip and takes a small step in; {B} steps back. Nobody strikes."),
 "feint": ("打つふり", "{A} makes a small fake: the shoulders and the shinai tip twitch upward as if to strike, but {A} does not strike and does not step in."),
 "tsuba": ("つば競り→分かれる", "The two come close into tsubazeriai and push each other for about two seconds, then both step back apart to normal distance without striking."),
 "jodan": ("上段に構えて戻す", "{A} raises the shinai into jodan-no-kamae above the head, holds it for a second, and lowers it back to chudan. Nobody strikes."),
 "reset": ("開始線に戻る", "Both lower the shinai tips and walk back to their starting lines, turn, and face each other in chudan again. Nobody strikes."),
 "circle": ("回り込む", "Both move sideways in a slow half circle around each other with small suri-ashi steps, keeping chudan. Nobody strikes."),
}
PASS_TURN = " Then {A} runs straight past {B}; both turn around and face each other again in chudan, so now the RED and WHITE players are on the opposite sides of the frame from before."

# ---------------------------------------------------------------- 動画の一覧
# 各要素: (種類, [(時刻, 種別, key, 打つ色, 入れ替わる?)], 場面の指定 or None)
O = "OTHER"  # 打つ色を自動で交互に
CLIPS = []
def add(kind, events, scene=None): CLIPS.append((kind, events, scene))

# A. 1回打つ（しかけ技）
for i, k in enumerate(["men", "kote", "do", "men", "debanamen", "debanakote", "haraimen", "hikimen", "hikikote", "hikido", "tsuki", "kote", "do", "men", "kotemen", "kotedo", "menmen"]):
    add("1回打つ", [(None, "tech", k, O, k in ("men", "do") and i % 2 == 0)])
# B. 打ったが当たらない
add("当たらない打ち", [(None, "tech", "blockedmen", O, False)])
add("当たらない打ち", [(None, "tech", "missedkote", O, False)])
add("当たらない打ち", [(None, "tech", "blockedmen", O, False)])
# C. 2回打つ（別々の打ち・両方の人）
add("2回打つ", [(2.5, "tech", "kote", "RED", False), (5.5, "tech", "men", "WHITE", False)])
add("2回打つ", [(3.0, "tech", "men", "WHITE", True), (6.0, "tech", "do", "RED", False)])
add("2回打つ", [(2.5, "tech", "blockedmen", "RED", False), (5.0, "tech", "kote", "RED", False)])
add("2回打つ", [(3.0, "tech", "hikimen", "WHITE", False), (6.0, "tech", "men", "RED", False)])
add("2回打つ", [(2.5, "tech", "missedkote", "WHITE", False), (5.5, "tech", "debanamen", "RED", False)])
add("2回打つ", [(3.5, "tech", "men", "RED", True), (6.5, "tech", "men", "WHITE", False)])
# D. 応じ技（印は2つ）と相面
for k in ["mennukido", "kotenukimen", "kotesuriagemen", "menkaeshido", "kotekaeshimen"]:
    add("応じ技", [(None, "oji", k, O, False)])
add("相面", [(None, "aimen", "aimen", O, False)])
add("相面", [(None, "aimen", "aimen", O, False)])
# E. 打たない（印は0）
for k in ["seme", "feint", "tsuba", "jodan", "reset", "circle"]:
    add("打たない", [(None, "neg", k, O, False)])
add("打たない", [(2.5, "neg", "seme", "RED", False), (5.0, "neg", "feint", "WHITE", False)])
add("打たない", [(2.0, "neg", "circle", "RED", False), (4.5, "neg", "tsuba", "RED", False)])
add("打たない（奥の組だけ打つ）", [(2.5, "neg", "seme", "WHITE", False), (5.0, "neg", "feint", "RED", False)], "D")
add("打たない（奥の組だけ打つ）", [(3.0, "neg", "circle", "RED", False)], "D")
add("打たない（審判が横切る）", [(3.0, "neg", "seme", "RED", False)], "G")
add("打たない（隣のコートで打つ）", [(3.0, "neg", "jodan", "WHITE", False)], "T")

TIMES = [3.0, 4.5, 2.5, 5.5, 3.5, 5.0, 4.0]
OTHER = {"RED": "WHITE", "WHITE": "RED"}

def build(n, clip):
    kind, events, scene_fixed = clip
    scene = scene_fixed or SCENE_CYCLE[n % len(SCENE_CYCLE)]
    red_left = (n // 2) % 2 == 0           # 色と左右を別の周期で回す → 打つ人の左右が色と結びつかない
    first_color = "RED" if n % 2 == 0 else "WHITE"
    cloth = CLOTHES[n % len(CLOTHES)]
    age = AGES[n % len(AGES)]
    if any(e[2] in ("tsuki",) for e in events):
        age = AGES[0]                      # 突きは大人だけ
    cross_t = TIMES[(n + 3) % len(TIMES)]
    lines, marks, negs = [], [], []
    swapped = False
    def side(color):
        left = (color == "RED") == red_left
        if swapped: left = not left
        return "L" if left else "R"
    evs = []
    for j, (t, typ, key, color, turn) in enumerate(events):
        if t is None: t = TIMES[n % len(TIMES)]
        if color == O: color = first_color if j == 0 else OTHER[first_color]
        evs.append((t, typ, key, color, turn))
    for (t, typ, key, A, turn) in sorted(evs):
        B = OTHER[A]
        fmt = lambda s: re.sub(r"(^|[.;] )the ", lambda m: m.group(1) + ("The " if m.group(1).startswith(".") or m.group(1) == "" else "the "),
                               s.replace("{A}", "the " + A + " player").replace("{B}", "the " + B + " player"))
        if typ == "tech":
            jp, tech, waza, cat, landed, text = TECH[key]
            lines.append(f"about {t:.1f} s: " + fmt(text) + (fmt(PASS_TURN) if turn else ""))
            marks.append((t, A, side(A), jp, tech, waza, "当たる" if landed else "当たらない"))
            if turn: swapped = not swapped
        elif typ == "oji":
            jp, btech, bland, atech, awaza, text = OJI[key]
            lines.append(f"about {t:.1f} s: " + fmt(text))
            marks.append((t, B, side(B), "（" + jp + "の先の打ち）", btech, "tobikomi", "当たらない"))
            marks.append((round(t + 0.6, 1), A, side(A), jp, atech, awaza, "当たる"))
        elif typ == "aimen":
            lines.append(f"about {t:.1f} s: Both players strike men at the same moment, each stepping in with one fumikomi; the two shinai cross in the air and both come down near the other's men.")
            marks.append((t, "RED", side("RED"), "相面", "men", "tobikomi", "分からない"))
            marks.append((t, "WHITE", side("WHITE"), "相面", "men", "tobikomi", "分からない"))
        elif typ == "neg":
            jp, text = NEG[key]
            lines.append(f"about {t:.1f} s: " + fmt(text))
            negs.append(f"{t:.1f}秒 {jp}（{A}）")
    sc_jp, sc_text, cam, others = SCENES[scene]
    others = others.replace("{t}", f"{cross_t:.1f}")
    left_c, right_c = ("RED", "WHITE") if red_left else ("WHITE", "RED")
    red_cloth, white_cloth = cloth[1], cloth[2]
    video = (
     f"Realistic smartphone video of real {age[1]} kendo, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. "
     f"Scene: {sc_text}. Camera: {cam}. Both main players are fully visible from head to feet for the whole video.\n\n"
     f"Main players: two {age[1]} kendo players in full bogu (men with metal grille, kote, do, tare). Each holds exactly one straight bamboo shinai with both hands. "
     f"The RED player wears a RED tasuki ribbon tied on the back of the do and {red_cloth}. The WHITE player wears a WHITE tasuki ribbon and {white_cloth}. "
     f"At the start the {left_c} player is on the LEFT of the frame and the {right_c} player on the RIGHT. Each ribbon stays on the same person for the whole video.\n\n"
     f"Other people: {others}\n\n"
     "Timeline of the main pair:\n"
     "0-1.5 s: both in chudan-no-kamae at normal fighting distance, shinai tips crossing slightly, moving a little with small suri-ashi steps.\n"
     + "\n".join(lines) + "\n"
     "Between and after these actions, both stay in chudan and keep moving a little with small steps; nobody freezes, and nobody strikes except as written above.\n\n"
     "Movement: real match speed (not slow motion), natural kendo footwork, one short fumikomi on each strike, a short kiai on each strike.\n\n"
     "Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, watermark, a phone or tripod in the frame, people merging or changing clothes, the red and white ribbons changing person, extra shinai, bending shinai, sparks, any strike by the main pair that is not written above.")
    start = (f"Photo, {cam}, {sc_text}. Two {age[1]} kendo players in full bogu, fully visible head to feet, both in chudan-no-kamae, shinai tips crossing slightly. "
             f"LEFT: the {left_c} player with a {left_c} tasuki ribbon on the back of the do, wearing {red_cloth if left_c == 'RED' else white_cloth}. "
             f"RIGHT: the {right_c} player with a {right_c} tasuki ribbon, wearing {red_cloth if right_c == 'RED' else white_cloth}. "
             f"{others.split(' Around ')[0]} Each player holds exactly one straight bamboo shinai. No text.")
    return {
     "id": f"gt_ai_{n+1:03d}", "kind": kind, "scene": scene, "scene_jp": sc_jp, "cam_jp": cam,
     "red_start": "左" if red_left else "右", "clothes": cloth[0], "age": age[0],
     "marks": marks, "negs": negs, "swap": swapped, "video": video, "start": start,
    }

rows = [build(n, c) for n, c in enumerate(CLIPS)]

# ---------------------------------------------------------------- 旗（審判のいる体育館・主審はカメラの向かい）
FLAG_SCENE = (
 "Realistic smartphone video of a real kendo match, 8 seconds, ONE continuous shot. The phone stays fixed: no pan, no zoom, no cut. "
 "Scene: a Japanese school gymnasium, a square kendo court marked with white lines on the wooden floor. Camera: a smartphone fixed on the spectator gallery, about 3 m high, looking at the court from the front. "
 "Players: two adult kendo players in full bogu, dark navy keikogi and hakama, each with exactly one bamboo shinai. The RED player (RED tasuki ribbon on the back) is on the LEFT of the frame, the WHITE player (WHITE tasuki ribbon) on the RIGHT, the whole time. "
 "Referees: exactly three, in navy blazers, white shirts and grey trousers, each holding one solid bright RED flag and one solid WHITE flag on short sticks. "
 "The chief referee (shushin) stands on the far side of the court FACING the camera, between the players; he holds RED in his RIGHT hand (the LEFT of the frame, toward the red player) and WHITE in his LEFT hand. "
 "The two side referees (fukushin) stand at the two near corners of the court, seen from the side; each holds WHITE in the RIGHT hand and RED in the LEFT hand. All three referees are fully visible the whole time.")
FLAGS = [
 ("RED_IPPON", "赤の一本", "図2", "The RED player steps in and strikes clearly on the top of the WHITE player's men.", "All three referees raise the RED flag diagonally upward at about 45 degrees and keep the white flag down."),
 ("WHITE_IPPON", "白の一本", "図2", "The WHITE player steps in and strikes clearly on the RED player's right kote.", "All three referees raise the WHITE flag diagonally upward at about 45 degrees and keep the red flag down."),
 ("SPLIT_DECISION", "2対1", "図2", "The RED player strikes men.", "The chief referee and the LEFT side referee raise the RED flag diagonally upward; the RIGHT side referee waves both flags left and right low in front of the body."),
 ("NOT_ACCEPTED", "認めない", "図3", "The WHITE player strikes weakly; the shinai only brushes the men.", "The LEFT side referee waves both flags left and right low in front of the body three times. The other two referees keep their flags down."),
 ("ABSTAIN", "棄権", "図4", "The two players strike at the same time.", "The RIGHT side referee crosses both flags low in front of the body into an X and holds them still."),
 ("HIKIWAKE", "引き分け", "図5", "The players stop and lower their shinai; the match time is over.", "The chief referee crosses both flags HIGH above the head into an X and holds them still."),
 ("YAME", "止め", "図6", "The players are exchanging strikes; one player's men string comes loose.", "The chief referee raises BOTH flags straight up above the head, arms fully extended."),
 ("WAKARE", "分かれ", "図7", "The two players stay stuck in tsubazeriai.", "The chief referee extends both flags forward horizontally between the two players; the players step apart."),
 ("GOGI", "合議", "図8", "A strike happens and the referees look at each other.", "The chief referee takes BOTH flags into the RIGHT hand and raises them straight up; the side referees walk to the center."),
 ("HANSOKU_RED", "赤の反則", "図9", "The RED player's shinai falls out of the hands onto the floor.", "The chief referee points the RED flag diagonally DOWNWARD toward the red player and shows one finger with the other hand."),
 ("HANSOKU_BOTH", "同時反則", "図10", "Both players step out over the white boundary line at the same time.", "The chief referee points BOTH flags diagonally DOWNWARD."),
 ("LOWER_FLAG", "旗を下ろす", "図2", "All three referees are holding the RED flag up after a point; the players walk back to the starting lines.", "All three referees lower the red flag to their sides at the same time."),
 ("HAJIME", "始め", "図1", "The players rise from sonkyo into chudan at the starting lines.", "The chief referee calls \"Hajime!\" with both flags still down at the sides, and the players start moving."),
]
# 予定の表示（日本語・照合用）
FLAG_WHO = {
 "RED_IPPON": "主審・副審2人／赤を斜め上", "WHITE_IPPON": "主審・副審2人／白を斜め上",
 "SPLIT_DECISION": "主審と左の副審／赤を斜め上、右の副審／旗を振る", "NOT_ACCEPTED": "左の副審／旗を振る",
 "ABSTAIN": "右の副審／旗を下で交差", "HIKIWAKE": "主審／旗を上で交差", "YAME": "主審／両旗を真上",
 "WAKARE": "主審／両旗を前へ", "GOGI": "主審／右手で両旗を真上", "HANSOKU_RED": "主審／赤を斜め下＋指1本",
 "HANSOKU_BOTH": "主審／両旗を斜め下", "LOWER_FLAG": "主審・副審2人／赤を下ろす", "HAJIME": "主審／旗は体の横のまま「始め」",
}
FLAG_TIMES = [4.0, 3.5, 5.0, 4.5, 3.0]
flags = []
for i, (fid, jp, fig, trig, sig) in enumerate(FLAGS):
    t = FLAG_TIMES[i % len(FLAG_TIMES)]
    v = (FLAG_SCENE + "\n\nTimeline:\n0-1.5 s: the players move in chudan; the referees hold both flags down at their sides.\n"
         f"about {t-1.5:.1f} s: {trig}\nabout {t:.1f} s, SIGNAL: {sig} The movement is crisp and clearly visible.\n"
         f"{t:.1f}-8 s: the signal is held for about two seconds, then the referees and players continue naturally.\n\n"
         "Avoid: cuts, scene change, camera movement, zoom, slow motion, text, subtitles, a phone or tripod in the frame, extra referees, extra flags, flags changing color or hand, the red and white players swapping sides.")
    flags.append({"id": f"gt_ai_flag_{fid.lower()}", "name": jp, "fig": fig, "t": t, "video": v, "sig_jp": FLAG_WHO[fid]})

# ---------------------------------------------------------------- 書き出し（技と旗は別のファイル）
GEN = "> 生成: `py docs/tools/gen_ai_video_prompts_v3.py docs`（技と審判の旗の md・注文表・コピー用ページを同時に作ります。直すときはスクリプトを直して作り直す）\n"

def marks_jp(r):
    if not r["marks"]: return "なし（印0）"
    return "／".join(f"{m[0]:.1f}秒 {m[1]}={m[2]} {m[3]}({m[4]}) {m[6]}" for m in r["marks"])

def write_csv(name, header, body):
    with open(os.path.join(OUT, name), "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(body)

def write_page(name, title, lead, cards):
    page = ("<!doctype html><html lang=ja><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>" + title + "</title>"
            "<style>body{font-family:system-ui,sans-serif;max-width:900px;margin:0 auto;padding:16px;background:#fbf8f2;color:#1b2d4f}section{background:#fff;border:1px solid #ddd;border-radius:8px;padding:12px;margin:12px 0}"
            "pre{white-space:pre-wrap;font-size:12px;background:#f4f1ea;padding:8px;border-radius:6px}small{font-weight:normal;color:#666}button{font-size:12px;margin-left:8px}</style>"
            "<h1>" + title + "</h1><p>" + lead + "</p>" + "".join(cards) +
            "<script>document.querySelectorAll('button').forEach(b=>b.onclick=()=>{navigator.clipboard.writeText(b.parentElement.nextElementSibling.textContent);b.textContent='コピーしました';setTimeout(()=>b.textContent='コピー',1500)})</script>")
    open(os.path.join(OUT, name), "w", encoding="utf-8").write(page)

def write_md(name, lines):
    open(os.path.join(OUT, name), "w", encoding="utf-8").write("\n".join(lines) + "\n")

# ================================================================ 技
write_csv("ai-video-orders-v3-waza.csv",
  ["ファイル名", "種類", "場面", "撮り方", "赤の最初の位置", "服", "年代", "予定の打ち（時刻 色=画面の側 技 当たり）", "予定の打たない動き", "左右の入れ替わり", "見て付けた印の数", "注文どおりか（○/△/×）", "メモ"],
  [[r["id"] + ".mp4", r["kind"], r["scene_jp"], r["cam_jp"], r["red_start"], r["clothes"], r["age"], marks_jp(r), "／".join(r["negs"]), "あり" if r["swap"] else "なし", "", "", ""] for r in rows])

n_strike = sum(len(r["marks"]) for r in rows)
n_zero = sum(1 for r in rows if not r["marks"])
lr = [m[2] for r in rows for m in r["marks"]]
L = []
A = L.append
A("# AIで剣道の動画を作るプロンプト v3【技】（正解データに使える版）\n")
A(GEN)
A("審判の旗は別の資料です → [ai-video-prompts-v3-flags.md](ai-video-prompts-v3-flags.md)\n")
A(f"動画 {len(rows)} 本（予定の打ち {n_strike} 回・打たない動画 {n_zero} 本・打った人が画面の左 {lr.count('L')} 回／右 {lr.count('R')} 回）。注文表は `ai-video-orders-v3-waza.csv`、コピー用ページは `ai-video-prompts-v3-waza.html`。\n")
A("## 1. v2 が正解データに使えなかった理由と、v3 で変えたこと\n")
A("| v2 の問題 | なぜ正解データにならないか | v3 |")
A("|---|---|---|")
A("| 正解を**プロンプトから**書く（「約4秒で当たる」「部位は面」） | AIは注文どおりに動かない。注文を正解にすると、**AIの出来ばえ違いがそのまま正解の誤り**になる。『確かめずに正解にはしない』の決まりにも合わない | プロンプトは**注文**。正解は、できた動画を `/label/positions` と `/label/strikes` で**見て付ける**。注文表は「見た結果と注文が合っているか」の照合にだけ使う |")
A("| 誰もいない道場・真横・2人だけ | 精度ボードの主指標は「①②が正しい人に付いている割合」。いちばんの課題は**審判・別の組・観客への乗り移り**。邪魔な人がいない動画では毎回ほぼ100%になり、何も測れない | 場面を4つに: **体育館の試合（審判3人が動き、1回カメラの前を横切る）／道場の稽古（奥の組も打つ）／大会会場（隣のコートの試合・前を人が横切る）**／誰もいない道場（基準用に少しだけ） |")
A("| 打つ人はいつも**左・赤**、受ける人はいつも右・白 | 「左の人が打つ」という**かたより**を覚えてしまう。打突の印は「その瞬間の画面の左右」で付けるので、左しか無いと右の見落としが測れない | 赤の位置（左／右）と、打つ色（赤／白）を**別々に回す**。打った人の左右がほぼ半々になる |")
A("| 当たるのはいつも約4秒、最後の画像＝当たる瞬間 | 時刻がいつも同じだと**時刻のかたより**になる。最後のコマ＝当たる瞬間にすると、打ったあと（残心・すれ違い）が無い | 打つ時刻を 2.5〜6.5 秒でばらす。**最後の画像は使わない**（最初の画像だけ使う） |")
A("| 1本に技1つ・必ず当たる | 今の打突検出の問題は**出すぎ**（1分に数十回、本当は数回）。打たない動き・外れた打ちが無いと、出すぎ（precision）が測れない | **打たない動画**（攻め・打つふり・つば競り・上段に構えて戻す・開始線に戻る・回り込む・奥の組だけ打つ）と、**受けられた打ち・外れた打ち**・2回打つ・相面を入れる |")
A("| 「振り向かない」「入れ替わらない」と禁止 | 本物の試合では、打ってすれ違ったあと**振り向いて左右が入れ替わる**。追跡の「入れ替わり」を測る場面が消える | 一部の動画で「すれ違って振り向き、左右が入れ替わる」を注文する。①②は人で固定、たすきの色で見分ける |")
A("| 2人とも同じ紺の道着・同じ年代 | 見分けにくさの違いが無い | 服（紺／白）と年代（大人／高校生）も回す |")
A("")
A("## 2. 正解の付け方（ここがいちばん大事）\n")
A("1. 注文表 `ai-video-orders-v3-waza.csv` の1行を選び、下の「最初の画像」と「動画のプロンプト」で動画を作る。**最後の画像（当たる瞬間）は指定しない**")
A("2. できた動画を、ファイル名どおり（例 `gt_ai_001.mp4`）に保存する。**このあと切ったり変換したりしない**（正解は動画の SHA-256 で束ねるため、1バイト変わると別の動画になる）")
A("3. **捨てるか決める**（30秒）。捨てるのは『見ても正解が分からない』動画だけ:")
A("   - 途中で切れる・場面が飛ぶ・人が溶け合う／増える／消える・たすきの色が別の人に移る・竹刀が2本になる → **捨てる**")
A("   - 注文と違う動き（当たらなかった、時刻がずれた、打つ人が逆だった、余計に1回打った）→ **捨てない**。見たとおりに印を付ければ、それが正解")
A("4. `/label/positions` で①②の枠を付ける（①＝最初に2人がはっきり見えるコマで左にいた人。たすきの色で追う。審判・奥の組・隣のコートの人には付けない）")
A("5. `/label/strikes` で**最初から最後まで**見て、打った瞬間すべてに印を付ける（受けられた・外れた打ちも打ちとして付け、「一本」の欄で当たり／外れを分ける）。**奥の組・隣のコートの人の打ちには付けない**")
A("6. 注文表の「見て付けた印の数」「注文どおりか」に書く。注文と違っていても、印は見たとおりのものを送る")
A("7. アプリに送る（スタッフ・管理者）。**AIの動画は本番テスト用（holdout）に入れない**。ファイル名の `gt_ai_` で本物の動画と分けて数える（「99%」は本物の動画だけで測る）\n")
A("> 連続技（小手面など）の時刻の付け方は、二重ラベルの段階で決めた印付けの決まりに合わせてください。決まっていなければ、先に決めてから付けます。")
A("> 竹刀の先の印（`/label/shinai`）には AI の動画を使わない（AIの竹刀は曲がる・伸びるので、竹刀の先の正解にならない）。")
A("> ★や地域で形の違う技は先生に確かめる。中学生以下の動画では突きを作らない（このリストの突きは大人だけ）。\n")
A("## 3. 作り方のこつ\n")
A("- 動画のAIに**最初の画像**を指定できるなら使う（場面・人・たすきの色がぶれにくい）。最初の画像は動画ごとに下にあります")
A("- 「入れないもの」の欄があれば、動画のプロンプトの最後の `Avoid:` の後ろをそのまま入れる")
A("- 1行で2〜3回作って、捨てない動画を1本残せば十分。全部の行を作らなくてよい（打たない動画・体育館の動画を優先）\n")
A("---\n\n## 4. 動画（技・打たない動き）\n")
for r in rows:
    A(f"### {r['id']}　{r['kind']}　／　{r['scene_jp']}\n")
    A(f"- 赤の最初の位置: **{r['red_start']}**　服: {r['clothes']}　年代: {r['age']}　左右の入れ替わり: {'あり' if r['swap'] else 'なし'}")
    A(f"- 予定の打ち（照合用。正解ではない）: {marks_jp(r)}")
    if r["negs"]: A(f"- 予定の打たない動き: {'／'.join(r['negs'])}")
    A("\n最初の画像:\n\n```\n" + r["start"] + "\n```\n")
    A("動画のプロンプト:\n\n```\n" + r["video"] + "\n```\n")
write_md("ai-video-prompts-v3-waza.md", L)

write_page("ai-video-prompts-v3-waza.html", "AI動画プロンプト v3【技】",
  "正解は動画を見て付けます。「予定」は照合用です。手順は ai-video-prompts-v3-waza.md の2章。審判の旗は ai-video-prompts-v3-flags.html。",
  [f"<section><h2>{r['id']} <small>{html.escape(r['kind'])}／{html.escape(r['scene_jp'])}／赤は{r['red_start']}</small></h2>"
   f"<p>予定: {html.escape(marks_jp(r))}{(' ／ 打たない: ' + html.escape('／'.join(r['negs']))) if r['negs'] else ''}</p>"
   f"<h3>最初の画像 <button>コピー</button></h3><pre>{html.escape(r['start'])}</pre>"
   f"<h3>動画 <button>コピー</button></h3><pre>{html.escape(r['video'])}</pre></section>" for r in rows])

# ================================================================ 審判の旗
write_csv("ai-video-orders-v3-flags.csv",
  ["ファイル名", "旗の表示", "図", "予定の時刻（秒）", "予定（どの審判・どの旗）", "見た旗の時刻（秒）", "見た旗の表示", "どの審判が出したか", "注文どおりか（○/△/×）", "メモ"],
  [[fl["id"] + ".mp4", fl["name"], fl["fig"], f"{fl['t']:.1f}", fl["sig_jp"], "", "", "", "", ""] for fl in flags])

L = []
A = L.append
A("# AIで剣道の動画を作るプロンプト v3【審判の旗】（正解データに使える版）\n")
A(GEN)
A("技（打突・追跡）は別の資料です → [ai-video-prompts-v3-waza.md](ai-video-prompts-v3-waza.md)\n")
A(f"動画 {len(flags)} 本。注文表は `ai-video-orders-v3-flags.csv`、コピー用ページは `ai-video-prompts-v3-flags.html`。\n")
A("## 1. v2 からの変更\n")
A("| v2 の問題 | なぜ正解データにならないか | v3 |")
A("|---|---|---|")
A("| 正解をプロンプトから書く | AIは注文どおりに旗を上げない（上げる手・色・人を取り違える） | 予定は照合用。正解は**動画を見て**注文表に書く |")
A("| 主審の立ち位置と、赤の選手が画面のどちらかが決まっていない | 「どちらの旗が上がったか」と「どちらの選手の一本か」の対応が決まらない | 主審は**コートの向こう側でカメラの方を向く**、赤の選手は**いつも画面の左**（＝主審の右手の側）、副審は手前の左右の角、と書く |")
A("| 旗を出すのはいつも約4秒 | 時刻のかたよりになる | 旗を出す時刻を 3.0〜5.0 秒でばらす |")
A("")
A("## 2. 正解の付け方\n")
A("1. 注文表 `ai-video-orders-v3-flags.csv` の1行を選び、下のプロンプトで動画を作る")
A("2. ファイル名どおり（例 `gt_ai_flag_red_ippon.mp4`）に保存し、**切ったり変換したりしない**")
A("3. **捨てるか決める**: 途中で切れる・審判が増える／消える・旗の色が途中で変わる・旗を持つ手が入れ替わる → **捨てる**。違う旗を上げた・時刻がずれた → **捨てない**（見たとおりに書く）")
A("4. 注文表に「見た旗の時刻」「見た旗の表示」「どの審判が出したか（主審／左の副審／右の副審）」を書く")
A("5. 選手の打ちも映っている動画は、技と同じく `/label/positions`・`/label/strikes` でも印を付けてよい（「一本」の欄は旗のとおりに）")
A("6. **AIの動画は本番テスト用（holdout）に入れない**\n")
A("> 旗の持ち方・主審の位置・旗の表示（図1〜10）は、先生か公式の規則で確かめてください。\n")
A("---\n\n## 3. 動画\n")
for fl in flags:
    A(f"### {fl['id']}　{fl['name']}（{fl['fig']}）\n")
    A(f"- 予定（照合用）: {fl['t']:.1f}秒 {fl['sig_jp']}\n")
    A("```\n" + fl["video"] + "\n```\n")
write_md("ai-video-prompts-v3-flags.md", L)

write_page("ai-video-prompts-v3-flags.html", "AI動画プロンプト v3【審判の旗】",
  "正解は動画を見て注文表に書きます。「予定」は照合用です。手順は ai-video-prompts-v3-flags.md の2章。技は ai-video-prompts-v3-waza.html。",
  [f"<section><h2>{fl['id']} <small>{html.escape(fl['name'])}（{fl['fig']}）</small></h2><p>予定: {fl['t']:.1f}秒 {html.escape(fl['sig_jp'])}</p>"
   f"<h3>動画 <button>コピー</button></h3><pre>{html.escape(fl['video'])}</pre></section>" for fl in flags])

print("技:", len(rows), "clips,", n_strike, "marks,", n_zero, "no-strike,", "L/R", lr.count("L"), lr.count("R"), "／ 旗:", len(flags), "clips")
