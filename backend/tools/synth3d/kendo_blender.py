"""Blender で剣道の合成動画と、その正解（骨格・竹刀・打った時刻と技）を作る。

使い方（Blender 4.2 で動かす）:
    blender -b -P kendo_blender.py -- --tech 正面 --attacker RED --red-left 1 --cam side --out OUT_DIR
    blender -b -P kendo_blender.py -- --list          # 作れる技の一覧

できるもの（OUT_DIR）:
    <名前>.mp4            動画
    <名前>.frames.json    骨格の正解。アプリの骨格と同じ形（frames[i].poses = [①, ②]、関節は 0〜1 の画面座標）
                          ①＝最初に画面の左にいた人。各関節に visibility（1=見える／0=隠れている）。竹刀の手元と先も入る
    <名前>.labels.json    技の名前・分類・打った時刻・打った人（色と①②）・部位・当たり／外れ・作った条件・検査値

動き（関節・竹刀の3D）は kendo_waza.py / kendo_motion.py が数字で決め、全部のコマで検査してある。
ここでは、その数字どおりに防具をつけた人と竹刀を置き、カメラから見た位置を Blender 自身の計算で書き出す。
"""
import argparse
import json
import math
import os
import sys

import bpy
import bmesh
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kendo_waza as KW  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--list", action="store_true")
ap.add_argument("--tech", default="正面")
ap.add_argument("--attacker", default="RED", choices=["RED", "WHITE"])
ap.add_argument("--red-left", type=int, default=1)
ap.add_argument("--scale-red", type=float, default=1.0)
ap.add_argument("--scale-white", type=float, default=1.0)
ap.add_argument("--gap", type=float, default=2.0)
ap.add_argument("--t-shift", type=float, default=0.0, help="主な打突の時刻をずらす（秒）")
ap.add_argument("--speed", type=float, default=1.0, help="動きの速さ（2.0 で2倍速）")
ap.add_argument("--dur", type=float, default=6.0)
ap.add_argument("--fps", type=int, default=30)
ap.add_argument("--cam", default="side", choices=["side", "diag", "high", "low_side", "front_diag"])
ap.add_argument("--res", default="960x540")
ap.add_argument("--samples", type=int, default=16)
ap.add_argument("--motion-blur", type=int, default=1, help="1=動きのぶれを付ける（スマホで速い動きを撮ったときと同じ）")
ap.add_argument("--color-red", default="navy", choices=["navy", "white"])
ap.add_argument("--color-white", default="navy", choices=["navy", "white"])
ap.add_argument("--out", default="out")
ap.add_argument("--name", default="")
ap.add_argument("--no-render", action="store_true", help="正解だけ書き出す（動画を作らない・速い）")
ap.add_argument("--save", default="", help="Blender のファイル（.blend）として保存する（Blender で開いて見られる）")
a = ap.parse_args(argv)

if a.list:
    for nm, sp in KW.W.items():
        print(f"{sp['cat']}\t{sp['sub']}\t{nm}")
    raise SystemExit(0)

clip = KW.build(a.tech, attacker=a.attacker, red_on_left=bool(a.red_left), scale_red=a.scale_red,
                scale_white=a.scale_white, gap=a.gap, dur=a.dur, fps=a.fps, t_shift=a.t_shift, speed=a.speed)
chk = clip["checks"]
name = a.name or f"synth3d_{a.attacker.lower()}_{'redL' if a.red_left else 'redR'}_{a.cam}"
os.makedirs(a.out, exist_ok=True)

# ---------------------------------------------------------------- 場面
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
W, H = (int(v) for v in a.res.split("x"))
sc.render.resolution_x, sc.render.resolution_y = W, H
sc.render.fps = a.fps
sc.frame_start, sc.frame_end = 1, len(clip["frames"])


def mat(nm, rgb, rough=0.6, metal=0.0):
    m = bpy.data.materials.new(nm)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*rgb, 1.0)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    return m


M = {
    "floor": mat("floor", (0.50, 0.33, 0.18), 0.35), "wall": mat("wall", (0.86, 0.83, 0.76)),
    "navy": mat("navy", (0.035, 0.05, 0.12), 0.8), "white": mat("white", (0.86, 0.86, 0.83), 0.8),
    "bogu": mat("bogu", (0.03, 0.035, 0.07), 0.7), "futon_stitch": mat("stitch", (0.10, 0.11, 0.16), 0.7),
    "mengane": mat("mengane", (0.62, 0.62, 0.66), 0.25, 0.9), "do": mat("do", (0.06, 0.03, 0.02), 0.15),
    "mune": mat("mune", (0.08, 0.06, 0.05), 0.5), "kote_leather": mat("kote_leather", (0.45, 0.32, 0.20), 0.6),
    "kote": mat("kote", (0.04, 0.045, 0.09), 0.7), "bamboo": mat("bamboo", (0.82, 0.68, 0.40), 0.45),
    "tsuka": mat("tsuka", (0.92, 0.90, 0.84), 0.6), "tsuba": mat("tsuba", (0.07, 0.05, 0.04), 0.4),
    "tsuru": mat("tsuru", (0.40, 0.32, 0.22), 0.7), "skin": mat("skin", (0.78, 0.60, 0.48), 0.6),
    "red": mat("red", (0.78, 0.04, 0.05), 0.6), "whiteribbon": mat("whiteribbon", (0.96, 0.96, 0.96), 0.6),
    "tare_name": mat("tare_name", (0.04, 0.05, 0.12), 0.8),
}

bpy.ops.mesh.primitive_plane_add(size=16, location=(0, 0, 0))
bpy.context.object.data.materials.append(M["floor"])
bpy.ops.mesh.primitive_plane_add(size=16, location=(0, 5.5, 3.0), rotation=(math.pi / 2, 0, 0))
bpy.context.object.data.materials.append(M["wall"])
world = bpy.data.worlds.new("w")
sc.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.78, 0.78, 0.74, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 0.7
bpy.ops.object.light_add(type="AREA", location=(0, -1.5, 4.8))
bpy.context.object.data.energy = 1100
bpy.context.object.data.size = 7

# ---------------------------------------------------------------- 防具をつけた人（部品をローカル座標で作って1つにまとめる）
OWN = {}


def _join(parts, nm, owner):
    bpy.ops.object.select_all(action="DESELECT")
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    o = bpy.context.object
    # 部品はローカル座標（原点まわり）で作ったので、まとめた物の原点を (0,0,0) にする
    bpy.context.scene.cursor.location = (0, 0, 0)
    bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
    o.name = nm
    o.rotation_mode = "QUATERNION"
    OWN[nm] = owner
    return o


def _cyl(r, depth, loc, rot=(0, 0, 0), m=None, verts=24, r2=None):
    if r2 is None:
        bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=depth, vertices=verts, location=loc, rotation=rot)
    else:
        bpy.ops.mesh.primitive_cone_add(radius1=r, radius2=r2, depth=depth, vertices=verts, location=loc, rotation=rot)
    o = bpy.context.object
    if m:
        o.data.materials.append(m)
    return o


def _sph(r, loc, scale=(1, 1, 1), m=None):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, segments=24, ring_count=14, location=loc)
    o = bpy.context.object
    o.scale = scale
    if m:
        o.data.materials.append(m)
    bpy.ops.object.transform_apply(scale=True)
    return o


def _box(size, loc, m=None, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    if m:
        o.data.materials.append(m)
    return o


def make_men(nm, owner, s):
    """面: 面布団（頭を包む）＋面金（顔の前の格子）＋面垂れ（肩にかかる）＋突き垂れ（のど）。
    ローカル座標: x=前、y=左、z=上。原点は頭の中心。"""
    P = []
    P.append(_sph(0.125 * s, (0, 0, 0.01 * s), (1.0, 1.0, 1.12), M["bogu"]))
    # 面金: 縦の棒を顔の前に弧で並べ、横の棒を数本
    for i in range(-5, 6):
        ang = i * 0.13
        x, y = 0.115 * s * math.cos(ang), 0.115 * s * math.sin(ang)
        P.append(_cyl(0.0035 * s, 0.17 * s, (x + 0.015 * s, y, -0.005 * s), m=M["mengane"], verts=6))
    for z in (-0.06, -0.02, 0.02, 0.06):
        P.append(_cyl(0.004 * s, 0.24 * s, (0.13 * s, 0, z * s), rot=(math.pi / 2, 0, 0), m=M["mengane"], verts=6))
    P.append(_box((0.05 * s, 0.24 * s, 0.03 * s), (0.10 * s, 0, 0.09 * s), M["kote_leather"]))      # 面金の上の革
    # 面垂れ（左右・後ろ。肩の上まで）
    for y in (1, -1):
        P.append(_box((0.16 * s, 0.03 * s, 0.13 * s), (-0.02 * s, y * 0.13 * s, -0.13 * s), M["bogu"],
                      rot=(y * 0.25, 0, 0)))
    P.append(_box((0.03 * s, 0.22 * s, 0.12 * s), (-0.12 * s, 0, -0.12 * s), M["bogu"]))
    P.append(_box((0.03 * s, 0.10 * s, 0.10 * s), (0.10 * s, 0, -0.15 * s), M["bogu"]))            # 突き垂れ
    return _join(P, nm, owner)


def make_trunk(nm, owner, s, cloth):
    """胴体: 道着（上体）＋胴（胸の前の殻・胸当て）＋垂（腰の前の板）＋たすき。
    ローカル座標: x=前、y=左、z=上体の上向き。原点は腰の中心、肩は z=0.50*s。"""
    P = []
    P.append(_cyl(0.15 * s, 0.52 * s, (0, 0, 0.26 * s), m=M[cloth], r2=0.17 * s))                 # 道着の上体
    for y in (1, -1):
        P.append(_sph(0.075 * s, (0, y * 0.17 * s, 0.48 * s), m=M[cloth]))                         # 肩
    # 胴: 前に丸くふくらんだ殻（円柱の前半分を少し前に）
    do = _cyl(0.19 * s, 0.30 * s, (0.03 * s, 0, 0.26 * s), m=M["do"], verts=32)
    bpy.context.view_layer.objects.active = do
    bpy.ops.object.mode_set(mode="EDIT")
    bm = bmesh.from_edit_mesh(do.data)
    for v in list(bm.verts):
        if v.co.x < -0.02 * s:
            bm.verts.remove(v)
    bmesh.update_edit_mesh(do.data)
    bpy.ops.object.mode_set(mode="OBJECT")
    P.append(do)
    P.append(_box((0.06 * s, 0.30 * s, 0.13 * s), (0.10 * s, 0, 0.47 * s), M["mune"]))             # 胸（胴胸）
    # 垂: 前の大きな板と左右の板
    P.append(_box((0.04 * s, 0.22 * s, 0.20 * s), (0.17 * s, 0, -0.08 * s), M["bogu"]))
    P.append(_box((0.03 * s, 0.08 * s, 0.05 * s), (0.195 * s, 0, -0.06 * s), M["tare_name"]))        # 名札
    for y in (1, -1):
        P.append(_box((0.04 * s, 0.14 * s, 0.18 * s), (0.11 * s, y * 0.15 * s, -0.08 * s), M["bogu"], rot=(0, 0, y * 0.6)))
    P.append(_cyl(0.18 * s, 0.07 * s, (0, 0, 0.03 * s), m=M["bogu"]))                              # 垂の帯
    # たすき（胴の後ろの紐の結び目）
    P.append(_box((0.03 * s, 0.05 * s, 0.30 * s), (-0.17 * s, 0, 0.28 * s), M["red" if owner == "RED" else "whiteribbon"]))
    return _join(P, nm, owner)


def make_hakama(nm, owner, s, cloth):
    """袴: 腰から床まで広がる（ローカル z=0 が床、z=1 が腰。高さは毎コマ縮める）。"""
    P = [_cyl(0.30 * s, 1.0, (0, 0, 0.5), m=M[cloth], r2=0.19 * s, verts=32)]
    for i in range(8):                                                                                  # ひだ
        ang = i * math.pi / 4
        P.append(_box((0.012 * s, 0.012 * s, 0.95), (0.24 * s * math.cos(ang), 0.24 * s * math.sin(ang), 0.48),
                      M["futon_stitch"], rot=(0, 0, ang)))
    return _join(P, nm, owner)


def make_kote(nm, owner, s):
    """小手: 拳（ローカル原点）を包む手袋と、前腕の筒（-x 方向）。"""
    P = [_sph(0.055 * s, (0, 0, 0), (1.25, 1.0, 1.0), M["kote"]),
         _cyl(0.05 * s, 0.13 * s, (-0.10 * s, 0, 0), rot=(0, math.pi / 2, 0), m=M["kote"]),
         _cyl(0.042 * s, 0.02 * s, (-0.03 * s, 0, 0), rot=(0, math.pi / 2, 0), m=M["kote_leather"])]
    return _join(P, nm, owner)


def make_shinai(nm, owner, k):
    """竹刀: ローカル z=0 が柄頭、z=長さが剣先。柄（白い革）・鍔・竹・中結・先革・弦（+x 側＝上側）。"""
    L = 1.20 * k
    P = [_cyl(0.017, 0.28 * k, (0, 0, 0.14 * k), m=M["tsuka"]),
         _cyl(0.045, 0.012, (0, 0, 0.28 * k), m=M["tsuba"], verts=32),
         _cyl(0.016, L - 0.28 * k - 0.05, (0, 0, (0.28 * k + L - 0.05) / 2), m=M["bamboo"], r2=0.013),
         _cyl(0.0145, 0.02, (0, 0, L - 0.30 * k), m=M["tsuka"]),                                    # 中結
         _cyl(0.0135, 0.05, (0, 0, L - 0.025), m=M["tsuka"]),                                        # 先革
         _cyl(0.0022, L - 0.30 * k, (0.016, 0, (0.28 * k + L) / 2), m=M["tsuru"], verts=6)]          # 弦
    return _join(P, nm, owner)


def make_limb(nm, owner, r, m):
    o = _cyl(r, 1.0, (0, 0, 0.5), m=m, verts=16)
    bpy.ops.object.transform_apply(location=True)
    o.name = nm
    o.rotation_mode = "QUATERNION"
    OWN[nm] = owner
    return o


cloth = {"RED": a.color_red, "WHITE": a.color_white}
OBJ = {}
for who in ("RED", "WHITE"):
    pl = clip["players"][who]
    s = pl.scale
    k = KW.KM.shinai_k(s)
    OBJ[who] = {
        "men": make_men(f"{who}_men", who, s), "trunk": make_trunk(f"{who}_trunk", who, s, cloth[who]),
        "hakama": make_hakama(f"{who}_hakama", who, s, cloth[who]),
        "kote_l": make_kote(f"{who}_kote_l", who, s), "kote_r": make_kote(f"{who}_kote_r", who, s),
        "shinai": make_shinai(f"{who}_shinai", who, k),
        "ua_l": make_limb(f"{who}_ua_l", who, 0.07 * s, M[cloth[who]]), "ua_r": make_limb(f"{who}_ua_r", who, 0.07 * s, M[cloth[who]]),
        "fa_l": make_limb(f"{who}_fa_l", who, 0.055 * s, M[cloth[who]]), "fa_r": make_limb(f"{who}_fa_r", who, 0.055 * s, M[cloth[who]]),
        "foot_l": make_limb(f"{who}_foot_l", who, 0.045 * s, M["skin"]), "foot_r": make_limb(f"{who}_foot_r", who, 0.045 * s, M["skin"]),
    }


def frame_quat(x_axis, z_axis):
    """前（x）と上（z）からの向き。"""
    z = Vector(z_axis).normalized()
    x = Vector(x_axis)
    x = (x - z * x.dot(z)).normalized()
    y = z.cross(x)
    return Matrix((x, y, z)).transposed().to_quaternion()


def put(o, loc, quat, scale=None):
    o.location = Vector(loc)
    o.rotation_quaternion = quat
    if scale is not None:
        o.scale = scale
    o.keyframe_insert("location")
    o.keyframe_insert("rotation_quaternion")
    if scale is not None:
        o.keyframe_insert("scale")


def put_limb(o, p0, p1):
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    put(o, p0, Vector((0, 0, 1)).rotation_difference(d.normalized()), (1, 1, max(d.length, 1e-3)))


def pose_objects(who, sol):
    J = {kk: Vector(v) for kk, v in sol["joints"].items()}
    o = OBJ[who]
    fwd, up = Vector(sol["fwd"]), Vector((0, 0, 1))
    tu = Vector(sol["torso_up"])
    put(o["trunk"], sol["pelvis"], frame_quat(fwd, tu))
    put(o["men"], Vector(sol["head_c"]) + tu * 0.02, frame_quat(fwd, tu))
    feet = (J["left_ankle"] + J["right_ankle"]) / 2
    pel = Vector(sol["pelvis"])
    put(o["hakama"], Vector((feet.x, feet.y, 0.0)), frame_quat(fwd, pel - Vector((feet.x, feet.y, 0.0))),
        (1, 1, max(pel.z - 0.02, 0.3)))
    put_limb(o["ua_l"], J["left_shoulder"], J["left_elbow"])
    put_limb(o["ua_r"], J["right_shoulder"], J["right_elbow"])
    put_limb(o["fa_l"], J["left_elbow"], J["left_wrist"])
    put_limb(o["fa_r"], J["right_elbow"], J["right_wrist"])
    for side, ank in (("foot_l", J["left_ankle"]), ("foot_r", J["right_ankle"])):
        put_limb(o[side], ank - fwd * 0.05 + Vector((0, 0, -0.06)), ank + fwd * 0.16 + Vector((0, 0, -0.06)))
    for kk, hand, wrist in (("kote_l", sol["hands"]["left"], J["left_wrist"]), ("kote_r", sol["hands"]["right"], J["right_wrist"])):
        hd = Vector(hand) - wrist
        put(o[kk], hand, frame_quat(hd if hd.length > 1e-4 else fwd, up if abs(hd.normalized().z) < 0.9 else fwd))
    sh = sol["shinai"]
    d = Vector(sh["dir"])
    # 弦は上側（刃の反対側）。竹刀が立っているときは、その人の後ろ側
    n = up - d * up.dot(d)
    if n.length < 0.3:
        n = -fwd - d * (-fwd).dot(d)
    put(o["shinai"], sh["butt"], frame_quat(n, d))


for i, fr in enumerate(clip["frames"]):
    sc.frame_set(i + 1)
    for who in ("RED", "WHITE"):
        pose_objects(who, fr[who])
for ob in bpy.data.objects:
    if ob.animation_data and ob.animation_data.action:
        for fc in ob.animation_data.action.fcurves:
            for kp in fc.keyframe_points:
                kp.interpolation = "LINEAR"

# ---------------------------------------------------------------- カメラ
CAMS = {
    "side": ((0.0, -6.5, 1.25), (0.0, 0.0, 1.0)),
    "low_side": ((0.6, -5.0, 0.9), (0.0, 0.0, 1.0)),
    "diag": ((-4.2, -4.6, 1.5), (0.0, 0.0, 1.0)),
    "front_diag": ((3.8, -4.4, 1.4), (0.0, 0.0, 1.0)),
    "high": ((0.0, -6.0, 3.6), (0.0, 0.0, 0.9)),
}
cpos, look = CAMS[a.cam]
bpy.ops.object.camera_add(location=cpos)
cam = bpy.context.object
cam.data.lens = 32
cam.rotation_mode = "QUATERNION"
cam.rotation_quaternion = (Vector(look) - Vector(cpos)).to_track_quat("-Z", "Y")
sc.camera = cam

# ---------------------------------------------------------------- 正解（画面上の関節・竹刀）
def to_screen(p):
    v = world_to_camera_view(sc, cam, Vector(p))
    return float(v.x), float(1.0 - v.y), float(v.z)


def visible(p, who, dg):
    origin = cam.matrix_world.translation
    target = Vector(p)
    dvec = target - origin
    hit, loc, _n, _i, obj, _m = sc.ray_cast(dg, origin, dvec.normalized(), distance=dvec.length)
    if not hit:
        return 1.0
    if OWN.get(obj.name) not in (None, who):
        return 0.0
    return 0.0 if (target - loc).length > 0.25 else 1.0


first = clip["frames"][0]
order = ["RED", "WHITE"] if to_screen(first["RED"]["pelvis"])[0] <= to_screen(first["WHITE"]["pelvis"])[0] else ["WHITE", "RED"]
slot = {order[0]: "p1", order[1]: "p2"}
out_frames = []
for i, fr in enumerate(clip["frames"]):
    sc.frame_set(i + 1)
    dg = bpy.context.evaluated_depsgraph_get()
    poses, shinai = [], []
    for who in order:
        sol = fr[who]
        jj = {}
        for kk, p in sol["joints"].items():
            x, y, z = to_screen(p)
            inside = 0.0 <= x <= 1.0 and 0.0 <= y <= 1.0 and z > 0
            jj[kk] = {"x": round(x, 5), "y": round(y, 5), "z": 0.0, "visibility": visible(p, who, dg) if inside else 0.0}
        poses.append(jj)
        gx, gy, _ = to_screen(sol["shinai"]["grip"])
        tx, ty, _ = to_screen(sol["shinai"]["tip"])
        shinai.append({"grip": {"x": round(gx, 5), "y": round(gy, 5)}, "tip": {"x": round(tx, 5), "y": round(ty, 5)}})
    out_frames.append({**poses[0], "poses": poses, "status": ["tracked", "tracked"], "shinai": shinai,
                       "source_time_sec": round(fr["t"], 4)})

lab = clip["label"]
events = []
for ev in lab["events"]:
    e = dict(ev)
    if e.get("by") in slot:
        e["by_slot"] = slot[e["by"]]
    events.append(e)
labels = {
    "video": name + ".mp4", "fps": a.fps, "synthetic": True, "generator": "backend/tools/synth3d",
    "technique": lab["technique"], "category": lab["category"], "sub": lab["sub"],
    "attacker": lab["attacker"], "attacker_slot": slot[lab["attacker"]], "players": {"p1": order[0], "p2": order[1]},
    "kamae": {"attacker": lab["a_kamae"], "opponent": lab["o_kamae"]},
    "events": events, "conditions": vars(a), "checks": chk,
    "note": "関節・竹刀の位置は作った数字そのもの（全コマ検査済み）。visibility は Blender の光線で隠れを調べた値。"
            "AIの合成データなので練習用。精度の数字は本物の動画で測る。",
}
json.dump({"frames": out_frames, "pose_fps": a.fps, "synthetic": True}, open(os.path.join(a.out, name + ".frames.json"), "w"))
json.dump(labels, open(os.path.join(a.out, name + ".labels.json"), "w"), ensure_ascii=False, indent=1)
print("正解を書き出しました:", name, lab["technique"], "打った人", lab["attacker"], slot[lab["attacker"]],
      "検査", chk)

if a.save:
    sc.frame_set(1)
    sc.render.engine = "BLENDER_EEVEE_NEXT"     # 開いたときに画面ですぐ見られるように
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(a.save))
    print("Blender のファイルを保存しました:", a.save)

if not a.no_render:
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = a.samples
    sc.cycles.use_denoising = False
    sc.render.use_motion_blur = bool(a.motion_blur)
    sc.render.motion_blur_shutter = 0.5
    sc.render.image_settings.file_format = "FFMPEG"
    sc.render.ffmpeg.format = "MPEG4"
    sc.render.ffmpeg.codec = "H264"
    sc.render.ffmpeg.constant_rate_factor = "MEDIUM"
    sc.render.filepath = os.path.join(a.out, name + ".mp4")
    bpy.ops.render.render(animation=True)
    print("動画を書き出しました:", sc.render.filepath)
