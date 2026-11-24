"""Blender で剣道の合成動画と、その正解（骨格・竹刀・打った時刻）を作る。

使い方（Blender 4.2 で動かす）:
    blender -b -P kendo_blender.py -- --tech men --attacker RED --red-left 1 --cam side --out OUT_DIR

できるもの（OUT_DIR）:
    <名前>.mp4            動画
    <名前>.frames.json    骨格の正解。アプリの骨格と同じ形（frames[i].poses = [①, ②]、関節は 0〜1 の画面座標）
                          ①＝最初に画面の左にいた人。各関節に visibility（1=見える／0=隠れている）
    <名前>.labels.json    打った時刻・打った人（画面の左右と色）・部位・作った条件・検査値

動き（関節・竹刀の3D）は kendo_motion.py が数字で決めるので、正解は作った時点で正しい。
ここでは、その数字どおりに形を置き、カメラから見た位置を Blender 自身の計算で求めて書き出す。
"""
import argparse
import json
import math
import os
import sys

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kendo_motion as KM  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--tech", default="men", choices=["men", "kote", "do", "tsuki", "hikimen", "hikido"])
ap.add_argument("--attacker", default="RED", choices=["RED", "WHITE"])
ap.add_argument("--red-left", type=int, default=1)
ap.add_argument("--scale-red", type=float, default=1.0)
ap.add_argument("--scale-white", type=float, default=1.0)
ap.add_argument("--gap", type=float, default=2.0)
ap.add_argument("--t-hit", type=float, default=2.8)
ap.add_argument("--speed", type=float, default=1.0)
ap.add_argument("--dur", type=float, default=6.0)
ap.add_argument("--fps", type=int, default=30)
ap.add_argument("--cam", default="side", choices=["side", "diag", "high", "low_side"])
ap.add_argument("--res", default="960x540")
ap.add_argument("--samples", type=int, default=12)
ap.add_argument("--color-red", default="navy", choices=["navy", "white"])
ap.add_argument("--color-white", default="navy", choices=["navy", "white"])
ap.add_argument("--out", default="out")
ap.add_argument("--name", default="")
ap.add_argument("--no-render", action="store_true", help="正解だけ書き出す（動画を作らない・速い）")
a = ap.parse_args(argv)

att_red = a.attacker == "RED"
clip = KM.build_clip(a.tech, attacker_is_red=att_red, red_on_left=bool(a.red_left),
                     scale_a=a.scale_red if att_red else a.scale_white,
                     scale_b=a.scale_white if att_red else a.scale_red,
                     gap=a.gap, t_hit=a.t_hit, speed=a.speed, dur=a.dur, fps=a.fps)
chk = clip["checks"]
if chk["max_shinai_len_error_m"] > 1e-6 or chk["max_left_hand_gap_m"] > 1e-6 or chk["max_right_hand_gap_m"] > 1e-6:
    raise SystemExit(f"検査に通らないので作りません: {chk}")

name = a.name or f"synth_{a.tech}_{a.attacker.lower()}_{'redL' if a.red_left else 'redR'}_{a.cam}"
os.makedirs(a.out, exist_ok=True)

# ---------------------------------------------------------------- 場面
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
W, H = (int(v) for v in a.res.split("x"))
sc.render.resolution_x, sc.render.resolution_y = W, H
sc.render.fps = a.fps
sc.frame_start, sc.frame_end = 1, len(clip["frames"])


def mat(name, rgb, rough=0.6):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    return m


M = {
    "floor": mat("floor", (0.55, 0.36, 0.20), 0.5), "wall": mat("wall", (0.85, 0.82, 0.74)),
    "navy": mat("navy", (0.04, 0.06, 0.14)), "white": mat("white", (0.85, 0.85, 0.82)),
    "bogu": mat("bogu", (0.03, 0.03, 0.05), 0.4), "grille": mat("grille", (0.55, 0.55, 0.58), 0.3),
    "do": mat("do", (0.10, 0.05, 0.03), 0.25), "kote": mat("kote", (0.12, 0.05, 0.05)),
    "skin": mat("skin", (0.80, 0.62, 0.50)), "bamboo": mat("bamboo", (0.82, 0.68, 0.40), 0.5),
    "tsuba": mat("tsuba", (0.08, 0.06, 0.05)), "red": mat("red", (0.75, 0.05, 0.05)),
    "whiteribbon": mat("whiteribbon", (0.95, 0.95, 0.95)),
}

bpy.ops.mesh.primitive_plane_add(size=14, location=(0, 0, 0))
bpy.context.object.data.materials.append(M["floor"])
for y, rot in ((5.0, (math.pi / 2, 0, 0)),):
    bpy.ops.mesh.primitive_plane_add(size=14, location=(0, y, 3.0), rotation=rot)
    bpy.context.object.data.materials.append(M["wall"])
world = bpy.data.worlds.new("w")
sc.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.75, 0.75, 0.72, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 0.6
bpy.ops.object.light_add(type="AREA", location=(0, -1.5, 4.5))
bpy.context.object.data.energy = 900
bpy.context.object.data.size = 6

# ---------------------------------------------------------------- 体の形（骨ごとの円柱＋頭など）
OWN = {}   # 物体の名前 → その人（"RED"/"WHITE"）。隠れているかの判定に使う
SEGS = [("left_shoulder", "left_elbow", 0.055), ("left_elbow", "left_wrist", 0.05),
        ("right_shoulder", "right_elbow", 0.055), ("right_elbow", "right_wrist", 0.05),
        ("left_hip", "left_knee", 0.09), ("left_knee", "left_ankle", 0.08),
        ("right_hip", "right_knee", 0.09), ("right_knee", "right_ankle", 0.08),
        ("left_shoulder", "right_shoulder", 0.06)]


def new_cyl(nm, r, m, owner):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=1.0, vertices=16)
    o = bpy.context.object
    o.name = nm
    o.data.materials.append(m)
    o.rotation_mode = "QUATERNION"
    OWN[nm] = owner
    return o


def new_sph(nm, r, m, owner, scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, segments=20, ring_count=12)
    o = bpy.context.object
    o.name = nm
    o.scale = scale
    o.data.materials.append(m)
    o.rotation_mode = "QUATERNION"
    OWN[nm] = owner
    return o


def place_seg(o, p0, p1, key):
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    L = max(d.length, 1e-4)
    o.location = (p0 + p1) / 2
    o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized())
    o.scale = (1, 1, L)
    if key:
        o.keyframe_insert("location")
        o.keyframe_insert("rotation_quaternion")
        o.keyframe_insert("scale")


cloth = {"RED": a.color_red, "WHITE": a.color_white}
OBJ = {}
for who in ("RED", "WHITE"):
    c = M[cloth[who]]
    o = {}
    for j0, j1, r in SEGS:
        o[(j0, j1)] = new_cyl(f"{who}_{j0}_{j1}", r * (1.0 if "shoulder" not in j0 or "elbow" in j1 else 1.0), c, who)
    o["torso"] = new_cyl(f"{who}_torso", 0.16, c, who)
    o["do"] = new_cyl(f"{who}_do", 0.175, M["do"], who)
    o["hakama"] = new_cyl(f"{who}_hakama", 0.20, c, who)
    o["head"] = new_sph(f"{who}_men", 0.13, M["bogu"], who, (1.0, 1.0, 1.15))
    o["grille"] = new_sph(f"{who}_grille", 0.10, M["grille"], who, (0.55, 1.0, 1.1))
    o["kote_l"] = new_sph(f"{who}_kote_l", 0.065, M["kote"], who)
    o["kote_r"] = new_sph(f"{who}_kote_r", 0.065, M["kote"], who)
    o["tasuki"] = new_cyl(f"{who}_tasuki", 0.035, M["red" if who == "RED" else "whiteribbon"], who)
    o["shinai"] = new_cyl(f"{who}_shinai", 0.016, M["bamboo"], who)
    o["handle"] = new_cyl(f"{who}_handle", 0.02, M["white"], who)
    o["tsuba"] = new_cyl(f"{who}_tsuba", 0.045, M["tsuba"], who)
    OBJ[who] = o


def pose_objects(who, sol, key):
    J = {k: Vector(v) for k, v in sol["joints"].items()}
    o = OBJ[who]
    for j0, j1, _ in SEGS:
        place_seg(o[(j0, j1)], J[j0], J[j1], key)
    pelvis, chest, tu = Vector(sol["pelvis"]), Vector(sol["chest"]), Vector(sol["torso_up"])
    place_seg(o["torso"], pelvis, chest, key)
    place_seg(o["do"], pelvis + tu * 0.12, chest - tu * 0.05, key)
    feet = (J["left_ankle"] + J["right_ankle"]) / 2
    place_seg(o["hakama"], pelvis, Vector((feet.x, feet.y, 0.05)), key)
    head_c = chest + tu * 0.22
    face = (J["nose"] - head_c)
    face.z = 0
    face = face.normalized() if face.length > 1e-6 else Vector((1, 0, 0))
    for nm, loc in (("head", head_c), ("grille", head_c + face * 0.07)):
        ob = o[nm]
        ob.location = loc
        ob.rotation_quaternion = Vector((1, 0, 0)).rotation_difference(face)
        if key:
            ob.keyframe_insert("location")
            ob.keyframe_insert("rotation_quaternion")
    for nm, p in (("kote_l", sol["hands"]["left"]), ("kote_r", sol["hands"]["right"])):
        o[nm].location = Vector(p)
        if key:
            o[nm].keyframe_insert("location")
    back = chest - face * 0.17
    place_seg(o["tasuki"], back - tu * 0.10, back + tu * 0.02, key)
    sh = sol["shinai"]
    place_seg(o["shinai"], sh["tsuba"], sh["tip"], key)
    place_seg(o["handle"], sh["butt"], sh["tsuba"], key)
    d = Vector(sh["dir"])
    place_seg(o["tsuba"], Vector(sh["tsuba"]) - d * 0.006, Vector(sh["tsuba"]) + d * 0.006, key)


for i, fr in enumerate(clip["frames"]):
    sc.frame_set(i + 1)
    for who in ("RED", "WHITE"):
        pose_objects(who, fr[who], True)
for ob in bpy.data.objects:
    if ob.animation_data and ob.animation_data.action:
        for fc in ob.animation_data.action.fcurves:
            for kp in fc.keyframe_points:
                kp.interpolation = "LINEAR"

# ---------------------------------------------------------------- カメラ
CAMS = {   # (位置, 見る点)
    "side": ((0.0, -6.5, 1.25), (0.0, 0.0, 1.0)),
    "low_side": ((0.6, -5.0, 0.9), (0.0, 0.0, 1.0)),
    "diag": ((-4.2, -4.6, 1.5), (0.0, 0.0, 1.0)),
    "high": ((0.0, -6.0, 3.6), (0.0, 0.0, 0.9)),
}
cpos, look = CAMS[a.cam]
bpy.ops.object.camera_add(location=cpos)
cam = bpy.context.object
cam.data.lens = 32
dirv = Vector(look) - Vector(cpos)
cam.rotation_mode = "QUATERNION"
cam.rotation_quaternion = dirv.to_track_quat("-Z", "Y")
sc.camera = cam

# ---------------------------------------------------------------- 正解（画面上の関節・竹刀）
depsgraph = bpy.context.evaluated_depsgraph_get()


def to_screen(p):
    v = world_to_camera_view(sc, cam, Vector(p))
    return float(v.x), float(1.0 - v.y), float(v.z)


def visible(p, who):
    """カメラから関節までの間に、物があるか。自分の体で隠れても 0（見えない）にする。"""
    origin = cam.matrix_world.translation
    target = Vector(p)
    d = target - origin
    dist = d.length
    hit, loc, _n, _i, obj, _m = sc.ray_cast(depsgraph, origin, d.normalized(), distance=dist)
    if not hit:
        return 1.0
    if OWN.get(obj.name) not in (None, who):
        return 0.0                         # 相手の体・竹刀に隠れている
    # 自分の体: 関節はもともと体の形の内側にあるので、すぐ手前の面は「隠れ」に数えない。
    # 25cm 以上手前（反対側の腕など）で当たったときだけ隠れている
    return 0.0 if (target - loc).length > 0.25 else 1.0


first = clip["frames"][0]
x_red = to_screen(first["RED"]["pelvis"])[0]
x_white = to_screen(first["WHITE"]["pelvis"])[0]
order = ["RED", "WHITE"] if x_red <= x_white else ["WHITE", "RED"]     # ① = 最初に画面の左にいた人

out_frames = []
for i, fr in enumerate(clip["frames"]):
    sc.frame_set(i + 1)
    depsgraph = bpy.context.evaluated_depsgraph_get()
    poses, shinai = [], []
    for who in order:
        sol = fr[who]
        jj = {}
        for k, p in sol["joints"].items():
            x, y, z = to_screen(p)
            inside = 0.0 <= x <= 1.0 and 0.0 <= y <= 1.0 and z > 0
            jj[k] = {"x": round(x, 5), "y": round(y, 5), "z": 0.0,
                     "visibility": visible(p, who) if inside else 0.0}
        poses.append(jj)
        gx, gy, _ = to_screen(sol["shinai"]["grip"])
        tx, ty, _ = to_screen(sol["shinai"]["tip"])
        shinai.append({"grip": {"x": round(gx, 5), "y": round(gy, 5)}, "tip": {"x": round(tx, 5), "y": round(ty, 5)}})
    out_frames.append({**poses[0], "poses": poses, "status": ["tracked", "tracked"], "shinai": shinai,
                       "source_time_sec": round(fr["t"], 4)})

lab = clip["label"]
att_slot = "p1" if order[0] == lab["attacker"] else "p2"
labels = {
    "video": name + ".mp4", "fps": a.fps, "synthetic": True, "generator": "backend/tools/synth3d",
    "players": {"p1": order[0], "p2": order[1]},
    "strikes": [{**lab, "attacker_slot": att_slot}],
    "conditions": vars(a), "checks": chk,
    "note": "関節の位置は作った数字そのもの（骨格の正解）。visibility は Blender の光線で隠れを調べた値。"
            "AIの合成データなので練習用。精度の数字は本物の動画で測る。",
}
json.dump({"frames": out_frames, "pose_fps": a.fps, "synthetic": True}, open(os.path.join(a.out, name + ".frames.json"), "w"))
json.dump(labels, open(os.path.join(a.out, name + ".labels.json"), "w"), ensure_ascii=False, indent=1)
print("正解を書き出しました:", name, "打った人", lab["attacker"], att_slot, "部位", lab["tech"], "時刻", lab["t"], "ずれcm", lab["contact_error_cm"])

# ---------------------------------------------------------------- 動画
if not a.no_render:
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = a.samples
    sc.cycles.use_denoising = False
    sc.render.image_settings.file_format = "FFMPEG"
    sc.render.ffmpeg.format = "MPEG4"
    sc.render.ffmpeg.codec = "H264"
    sc.render.ffmpeg.constant_rate_factor = "MEDIUM"
    sc.render.filepath = os.path.join(a.out, name + ".mp4")
    bpy.ops.render.render(animation=True)
    print("動画を書き出しました:", sc.render.filepath)
