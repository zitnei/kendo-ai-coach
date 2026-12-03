"""竹刀の先を当てる学習のための CG を大量に描く（剣先の位置が自動で正確に分かる）。

kihon_waza.blend の人形（基本技の動き）に、見本の剣士の見た目（kendoka_ref.blend：面・胴・垂れ・小手・竹刀・道着・袴）を
着せて（kendoka_rig.py）、
1枚ごとに カメラの向き・高さ・距離・焦点距離・明るさ・道着や防具の色・振りのぶれ（動きのぼけ）を変えて描く。

答えの形は、本物の印（アプリの /label/shinai）と同じ決まりにそろえる:
    手元   = 左右の手首の平均（画面の座標）
    大きさ = 肩の中点と腰の中点の縦の差（画面の画素）。frontend/src/lib/shinaiLabels.ts の handAndScale と同じ
    剣先   = 竹刀の先（画面の座標）。手元から 大きさ×1〜5 の所だけ使う（web_labels.LEN_MIN / LEN_MAX）
切り出しも backend/shinai/tip_point.py の cut() と同じ（手元を真ん中に、大きさ×WIN×CACHE_PAD の正方形）。
背景は透明で描き、学習のときに本物の試合の切り出し（make_bg.py の backgrounds.npy）に重ねる。

使い方（Blender 4.2 以上、または pip の bpy）:
    python cg_shinai_data.py <出力フォルダ> [枚数=2000] [始めの番号=0]
    blender -b -P cg_shinai_data.py -- <出力フォルダ> [枚数] [始めの番号]

出力:
    <出力フォルダ>/crops/<番号>_<k|m>.png   切り出し（RGBA、345×345）
    <出力フォルダ>/labels.jsonl              1行に1枚: file, ctip（切り出しの中の剣先）, hand, tip, scale, occluded, frame, ...
    <出力フォルダ>/preview/<番号>.jpg         確認用の全体の絵（最初の数十枚だけ。灰色の背景に重ねたもの）
"""
import json
import math
import os
import random
import sys

import bpy
import bmesh
import numpy as np
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build_kihon as BK  # noqa: E402  （形を作る道具だけ使う）

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [a for a in sys.argv[1:] if not a.startswith('-')]
OUT = argv[0] if argv else os.path.join(HERE, 'cg_shinai')
N = int(argv[1]) if len(argv) > 1 else 2000
START = int(argv[2]) if len(argv) > 2 else 0
BLEND = os.environ.get('CG_BLEND') or os.path.join(HERE, 'kihon_waza.blend')   # 作った打突なら strike_gen → build_kihon の .blend
PREVIEW_N = 40

# tip_point.py と同じ
WIN, IN, CACHE_PAD = 7.5, 256, 1.35
S = int(IN * CACHE_PAD)
LEN_MIN, LEN_MAX = 1.0, 5.0

# 竹刀（大人の39。長さ 117cm 前後）
SHINAI_TSUKA = 0.28
SHINAI_BLADE = 0.89            # 鍔から剣先まで
FIGS = ('掛かり手', '元立ち')


# ---------------------------------------------------------------- 形
def mat(name, rgb, rough=0.6, metal=0.0):
    m = BK.material(name, rgb, rough)
    m.node_tree.nodes['Principled BSDF'].inputs['Metallic'].default_value = metal
    return m


def attach(arm, ob, bone):
    b = arm.data.bones[bone]
    ob.parent = arm; ob.parent_type = 'BONE'; ob.parent_bone = bone
    ob.matrix_parent_inverse = (b.matrix_local @ Matrix.Translation((0, b.length, 0))).inverted()


def link_only(ob, col):
    for c in list(ob.users_collection): c.objects.unlink(ob)
    col.objects.link(ob)


def build_gear(arm, M, col):
    """防具と竹刀を、骨の「立った姿」の位置に作って骨に付ける"""
    V = Vector
    B = arm.data.bones
    f = 1 if B['bokuto'].tail_local.x > B['bokuto'].head_local.x else -1
    neck = B['head'].head_local.copy()
    hc = neck + V((0, 0, BK.NECK))
    hip = B['spine'].head_local.copy()
    n = arm.name + '_'
    made = []

    def keep(ob, bone):
        attach(arm, ob, bone); link_only(ob, col); made.append(ob); return ob

    # 面: 頭より一回り大きい丸い面、前に面金（横の棒）、肩にかかる面垂れ
    keep(BK.ball(n + '面', hc + V((-f * 0.01, 0, 0.01)), 0.135, M['men'], scale=(1.0, 0.95, 1.08)), 'head')
    for k in range(7):
        z = hc.z - 0.085 + k * 0.026
        keep(BK.tube(n + '面金%d' % k, V((hc.x + f * 0.115, -0.085, z)), V((hc.x + f * 0.115, 0.085, z)), 0.006, 0.006, M['mengane'], seg=8), 'head')
    keep(BK.tube(n + '面金縦', V((hc.x + f * 0.13, 0, hc.z - 0.1)), V((hc.x + f * 0.13, 0, hc.z + 0.09)), 0.007, 0.007, M['mengane'], seg=8), 'head')
    keep(BK.tube(n + '面垂れ', neck + V((-f * 0.02, 0, 0.04)), neck + V((-f * 0.02, 0, -0.10)), 0.13, 0.23, M['men'], flat=0.7, seg=24), 'spine')
    # 胴: 胸の前の丸い板（胴台）と、上の胸当て
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=False, segments=32, radius1=0.20, radius2=0.205, depth=0.36)
    for v in list(bm.verts):
        if v.co.x * f < -0.02: bm.verts.remove(v)            # 前半分だけ残す
    bmesh.ops.transform(bm, matrix=Matrix.Translation(hip + V((f * 0.03, 0, 0.27))) @ Matrix.Diagonal((0.75, 1.0, 1.0, 1)), verts=bm.verts)
    bm.normal_update()
    dou = BK.new_mesh_obj(n + '胴', bm, M['dou']); dou.modifiers.new('厚み', 'SOLIDIFY').thickness = 0.012
    keep(dou, 'spine')
    keep(BK.box(n + '胸', hip + V((f * 0.12, 0, 0.47)), (0.05, 0.30, 0.12), M['men']), 'spine')
    # 垂れ: 腰の前に3枚
    for k, y in enumerate((-0.12, 0.0, 0.12)):
        keep(BK.box(n + '垂れ%d' % k, hip + V((f * 0.17, y, -0.17)), (0.03, 0.12, 0.24), M['tare']), 'hips')
    keep(BK.tube(n + '垂れ帯', hip + V((0, 0, -0.07)), hip + V((0, 0, 0.02)), 0.185, 0.185, M['tare'], flat=0.7), 'hips')
    # 小手: 手を包む大きな手袋と、前腕の筒
    for s in ('L', 'R'):
        h, d, L, _ = None, None, None, None
        b = B['forearm.' + s]
        el, wr = b.head_local.copy(), b.tail_local.copy()
        dd = (wr - el).normalized()
        keep(BK.ball(n + '小手' + s, wr + dd * 0.05, 0.062, M['kote'], scale=(1.25, 1.0, 1.0)), 'forearm.' + s)
        keep(BK.tube(n + '小手筒' + s, wr - dd * 0.17, wr + dd * 0.01, 0.06, 0.058, M['kote'], seg=16), 'forearm.' + s)
        keep(BK.ball(n + '小手革' + s, wr + dd * 0.065, 0.05, M['kote_kawa'], scale=(1.1, 0.7, 0.7)), 'forearm.' + s)
    # 竹刀: 柄（白い革）・鍔（黒）・竹（四つ割りの淡い色）・中結い・先革（白）・弦
    bh = B['bokuto'].head_local.copy(); bd = (B['bokuto'].tail_local - bh).normalized()
    keep(BK.tube(n + '柄', bh - bd * SHINAI_TSUKA, bh - bd * 0.005, 0.017, 0.016, M['tsuka'], seg=12), 'bokuto')
    keep(BK.tube(n + '竹刀鍔', bh - bd * 0.004, bh + bd * 0.008, 0.042, 0.042, M['tsuba'], seg=20), 'bokuto')
    keep(BK.tube(n + '竹', bh + bd * 0.008, bh + bd * (SHINAI_BLADE - 0.05), 0.0145, 0.012, M['take'], seg=12), 'bokuto')
    keep(BK.tube(n + '中結い', bh + bd * (SHINAI_BLADE * 0.72), bh + bd * (SHINAI_BLADE * 0.72 + 0.015), 0.0135, 0.0135, M['tsuka'], seg=10), 'bokuto')
    keep(BK.tube(n + '先革', bh + bd * (SHINAI_BLADE - 0.05), bh + bd * SHINAI_BLADE, 0.0125, 0.012, M['tsuka'], seg=12), 'bokuto')
    keep(BK.tube(n + '弦', bh + bd * 0.01 + V((0, 0, 0.0135)), bh + bd * (SHINAI_BLADE - 0.05) + V((0, 0, 0.011)), 0.0018, 0.0018, M['tsuru'], seg=6), 'bokuto')
    return made


# ---------------------------------------------------------------- 場面
REF_BLEND = os.environ.get('KENDOKA_BLEND') or os.path.join(HERE, 'kendoka_ref.blend')


def setup():
    bpy.ops.wm.open_mainfile(filepath=BLEND)
    sc = bpy.context.scene
    # 解説の印・木刀・床・カメラは使わない
    for c in list(bpy.data.collections):
        if c.name.startswith('解説'):
            for o in list(c.objects): bpy.data.objects.remove(o)
            bpy.data.collections.remove(c)
    for o in list(bpy.data.objects):
        if o.name.endswith(('_木刀', '_鍔')) or o.name == '床' or o.type in ('CAMERA', 'LIGHT'):
            bpy.data.objects.remove(o)
    figs = {}
    use_ref = os.path.exists(REF_BLEND)
    if use_ref:
        # 見本の剣士の見た目（kendoka_ref.blend）を着せる。動きの人形は見えなくなり、骨だけが動かす役になる
        import kendoka_rig as KR
        for name in FIGS:
            arm = bpy.data.objects[name]
            rig, shinai, col, along = KR.dress(arm, REF_BLEND)
            mats = {}
            for o in col.objects:
                for slot in getattr(o, 'material_slots', []):
                    if slot.material: mats.setdefault(slot.material.name.split('.')[0], set()).add(slot.material)
            for o in shinai:
                for slot in o.material_slots:
                    if slot.material: mats.setdefault(slot.material.name.split('.')[0], set()).add(slot.material)
            # 2体で材質を共有しないよう、人形ごとに複製する
            own = {}
            for key, ms in mats.items():
                m0 = next(iter(ms)); m = m0.copy(); m.name = '%s_%s' % (name, key); own[key] = (m, _colors(m))
                for o in list(col.objects) + list(shinai):
                    for slot in getattr(o, 'material_slots', []):
                        if slot.material in ms: slot.material = m
            figs[name] = dict(arm=arm, rig=rig, shinai=shinai, along=along, mats=own)
    else:
        col = bpy.data.collections.new('防具と竹刀'); sc.collection.children.link(col)
        for name in FIGS:
            arm = bpy.data.objects[name]
            M = {k: mat('%s_%s' % (name, k), c, r, mt) for k, (c, r, mt) in {
                'men': ((0.03, 0.04, 0.09), 0.7, 0), 'mengane': ((0.75, 0.75, 0.78), 0.3, 0.9), 'dou': ((0.06, 0.03, 0.02), 0.25, 0),
                'tare': ((0.03, 0.04, 0.09), 0.85, 0), 'kote': ((0.03, 0.04, 0.09), 0.7, 0), 'kote_kawa': ((0.55, 0.42, 0.28), 0.6, 0),
                'tsuka': ((0.9, 0.88, 0.82), 0.6, 0), 'tsuba': ((0.05, 0.05, 0.05), 0.5, 0), 'take': ((0.86, 0.76, 0.52), 0.45, 0),
                'tsuru': ((0.15, 0.12, 0.1), 0.6, 0)}.items()}
            made = build_gear(arm, M, col)
            figs[name] = dict(arm=arm, rig=arm, shinai=[o for o in made if o.parent_bone == 'bokuto'], along=SHINAI_BLADE,
                              mats={k: (m, _colors(m)) for k, m in M.items()})
    cam = bpy.data.objects.new('カメラ', bpy.data.cameras.new('カメラ')); sc.collection.objects.link(cam); sc.camera = cam
    sun = bpy.data.objects.new('光', bpy.data.lights.new('光', 'SUN')); sc.collection.objects.link(sun)
    fill = bpy.data.objects.new('天井', bpy.data.lights.new('天井', 'AREA')); sc.collection.objects.link(fill)
    fill.data.size = 12; fill.location = (0, 0, 7)
    import addon_utils
    addon_utils.enable('cycles')
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 6; sc.cycles.use_denoising = True; sc.cycles.max_bounces = 2
    sc.cycles.use_adaptive_sampling = False
    sc.render.film_transparent = True
    sc.render.use_motion_blur = True
    sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'
    return sc, cam, sun, fill, figs


def _colors(m):
    """材質の中の色の入力（つながっていないもの）と、その初めの色"""
    out = []
    if not m.node_tree: return out
    for n in m.node_tree.nodes:
        for inp in n.inputs:
            if inp.type == 'RGBA' and not inp.is_linked and inp.name not in ('Emission Color', 'Subsurface Radius'):
                out.append((inp, tuple(inp.default_value)))
        if n.type == 'VALTORGB':
            for el in n.color_ramp.elements:
                out.append((el, tuple(el.color)))
    return out


def _tint(colors, mul, hue_shift=(1, 1, 1)):
    for target, c0 in colors:
        c = [max(0.0, min(1.0, c0[i] * mul * hue_shift[i])) for i in range(3)] + [c0[3]]
        if hasattr(target, 'default_value'): target.default_value = c
        else: target.color = c


DOU_COLORS = [(1, 1, 1), (8, 1.5, 1.2), (4, 2.5, 1.2), (1.5, 2, 4), (3, 3, 3)]   # 黒・赤・茶・紺・灰（初めの黒に掛ける）


def randomize_look(figs, sun, fill, sc):
    for name, F in figs.items():
        for key, (m, cols) in F['mats'].items():
            if key in ('KD_do', 'dou'):
                _tint(cols, random.uniform(0.7, 1.3), random.choice(DOU_COLORS))
            elif key in ('KD_skin', 'KD_lip', 'KD_dark'):
                _tint(cols, random.uniform(0.8, 1.2))
            else:
                j = 0.12
                _tint(cols, random.uniform(0.65, 1.5), (random.uniform(1 - j, 1 + j), random.uniform(1 - j, 1 + j), random.uniform(1 - j, 1 + j)))
    sun.data.energy = random.uniform(1.0, 5.0)
    sun.rotation_euler = (math.radians(random.uniform(10, 70)), 0, math.radians(random.uniform(0, 360)))
    fill.data.energy = random.uniform(200, 1500)
    w = sc.world.node_tree.nodes['Background']
    w.inputs[0].default_value = (*[random.uniform(0.65, 0.95)] * 3, 1)
    w.inputs[1].default_value = random.uniform(0.3, 1.2)


def world_of(arm, bone, along):
    pb = arm.pose.bones[bone]
    return arm.matrix_world @ (pb.matrix @ Vector((0, along, 0)))


def place_camera(cam, sc, figs):
    """二人のまわりのどこかから撮る。横から（試合の動画に多い）を多めに、正面・後ろ・高い所からも"""
    a, b = (figs[n]['arm'] for n in FIGS)
    pa, pb = world_of(a, 'spine', 0), world_of(b, 'spine', 0)
    mid = (pa + pb) / 2
    sep = (pb - pa).length
    az = random.gauss(90, 35) if random.random() < 0.75 else random.uniform(0, 360)
    az *= random.choice([1, -1])
    el = random.uniform(0, 30) if random.random() < 0.8 else random.uniform(30, 55)
    W = random.choice([640, 854, 960, 1280])
    sc.render.resolution_x, sc.render.resolution_y = W, W * 9 // 16
    sc.render.resolution_percentage = 100
    cam.data.sensor_fit = 'HORIZONTAL'; cam.data.sensor_width = 36
    cam.data.lens = random.uniform(30, 110)
    # 人の背丈が画面の高さの 0.15〜0.6 になる距離
    frac = random.uniform(0.15, 0.6)
    sensor_h = 36 * 9 / 16
    dist = cam.data.lens * 1.7 / (frac * sensor_h)
    dist = max(dist, sep / 2 + 2.0)
    d = Vector((math.cos(math.radians(az)) * math.cos(math.radians(el)), math.sin(math.radians(az)) * math.cos(math.radians(el)), math.sin(math.radians(el))))
    target = mid + Vector((random.uniform(-0.4, 0.4) * sep, random.uniform(-0.3, 0.3), random.uniform(-0.2, 0.3)))
    cam.location = target + d * dist
    q = (target - cam.location).to_track_quat('-Z', 'Y')
    cam.rotation_euler = q.to_euler()
    cam.rotation_euler.rotate_axis('Z', math.radians(random.gauss(0, 2)))   # わずかな傾き
    sc.render.motion_blur_shutter = random.choice([0.0, 0.15, 0.3, 0.5, 0.8])


def to_px(sc, cam, co):
    v = world_to_camera_view(sc, cam, co)
    W, H = sc.render.resolution_x, sc.render.resolution_y
    return (v.x * W, (1 - v.y) * H), v.z


def labels_for(sc, cam, F, shinai_obj_names):
    """手元・大きさは見た目の人形（小手の付け根・肩・腰）から、剣先は竹刀から"""
    rig, arm = F['rig'], F['arm']
    P = lambda bone, along: to_px(sc, cam, world_of(rig, bone, along))
    (wl, zl), (wr_, zr) = P('forearm.L', rig.pose.bones['forearm.L'].length), P('forearm.R', rig.pose.bones['forearm.R'].length)
    shl, _ = P('upperarm.L', 0); shr, _ = P('upperarm.R', 0)
    hl, _ = P('thigh.L', 0); hr, _ = P('thigh.R', 0)
    if isinstance(F['along'], tuple):              # 見本の見た目: 先革の先の頂点
        saki, co = F['along']; tip_w = saki.matrix_world @ co
    else:
        tip_w = world_of(arm, 'bokuto', F['along'])
    tip, zt = to_px(sc, cam, tip_w)
    if min(zl, zr, zt) <= 0: return None
    hand = ((wl[0] + wr_[0]) / 2, (wl[1] + wr_[1]) / 2)
    scale = abs((hl[1] + hr[1]) / 2 - (shl[1] + shr[1]) / 2)
    # 剣先が体などに隠れているか（カメラから剣先へ光を飛ばし、竹刀より手前で何かに当たるか）
    origin = cam.matrix_world.translation
    dv = tip_w - origin
    hit, loc, _, _, ob, _ = sc.ray_cast(bpy.context.evaluated_depsgraph_get(), origin, dv.normalized(), distance=dv.length - 0.02)
    occluded = bool(hit and ob.name not in shinai_obj_names)
    return dict(hand=hand, scale=scale, tip=tip, occluded=occluded)


def crop(img, hand, scale):
    """tip_point.cut() と同じ切り出し（RGBA）"""
    import cv2
    win = scale * WIN * CACHE_PAD
    k = S / win
    Mx = np.float32([[k, 0, S / 2 - hand[0] * k], [0, k, S / 2 - hand[1] * k]])
    out = cv2.warpAffine(img, Mx, (S, S), flags=cv2.INTER_AREA, borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0, 0))
    return out, Mx


def main():
    import cv2
    random.seed(1000 + START); np.random.seed(1000 + START)
    os.makedirs(os.path.join(OUT, 'crops'), exist_ok=True); os.makedirs(os.path.join(OUT, 'preview'), exist_ok=True)
    sc, cam, sun, fill, figs = setup()
    shinai_names = {o.name for F in figs.values() for o in F['shinai']}
    # 打突の前後を多めに選ぶ（剣先がいちばん難しく、いちばん大事な所）
    ranges = json.loads(sc.get('kihon_ranges', '[]'))
    hot = [st['frame'] for r in ranges for st in r.get('strikes', [])]
    f0, f1 = sc.frame_start, sc.frame_end
    tmp = os.path.join(OUT, '_render.png')
    lab = open(os.path.join(OUT, 'labels.jsonl'), 'a', encoding='utf-8')
    kept = 0
    for i in range(START, START + N):
        if hot and random.random() < 0.55:
            fr = int(random.choice(hot) + random.gauss(0, 10))
        else:
            fr = random.randint(f0, f1)
        fr = max(f0, min(f1, fr))
        sc.frame_set(fr)
        randomize_look(figs, sun, fill, sc)
        place_camera(cam, sc, figs)
        bpy.context.view_layer.update()          # カメラの新しい位置を確定してから画面の座標を出す
        labs = {}
        for name in FIGS:
            L = labels_for(sc, cam, figs[name], shinai_names)
            if not L or L['scale'] < 8: continue
            r = math.hypot(L['tip'][0] - L['hand'][0], L['tip'][1] - L['hand'][1]) / L['scale']
            W, H = sc.render.resolution_x, sc.render.resolution_y
            if not (LEN_MIN <= r <= LEN_MAX): continue
            if not (0 <= L['hand'][0] < W and 0 <= L['hand'][1] < H): continue
            labs[name] = L
        if not labs: continue
        sc.render.filepath = tmp
        bpy.ops.render.render(write_still=True)
        img = cv2.imread(tmp, cv2.IMREAD_UNCHANGED)
        if img is None: continue
        for name, L in labs.items():
            c, Mx = crop(img, L['hand'], L['scale'])
            tx = float(Mx[0, 0] * L["tip"][0] + Mx[0, 2]); ty = float(Mx[1, 1] * L["tip"][1] + Mx[1, 2])
            fn = '%06d_%s.png' % (i, 'k' if name == FIGS[0] else 'm')
            cv2.imwrite(os.path.join(OUT, 'crops', fn), c)
            lab.write(json.dumps(dict(file='crops/' + fn, ctip=[round(tx, 2), round(ty, 2)], hand=[round(v, 1) for v in L['hand']],
                                      tip=[round(v, 1) for v in L['tip']], scale=round(L['scale'], 2), occluded=L['occluded'],
                                      frame=fr, figure=name, size=[sc.render.resolution_x, sc.render.resolution_y],
                                      lens=round(cam.data.lens, 1), shutter=sc.render.motion_blur_shutter), ensure_ascii=False) + '\n')
            kept += 1
        lab.flush()
        if i - START < PREVIEW_N:
            a = img[..., 3:4].astype(np.float32) / 255
            pv = (img[..., :3] * a + 150 * (1 - a)).astype(np.uint8)
            for L in labs.values():
                cv2.circle(pv, (int(L['tip'][0]), int(L['tip'][1])), 5, (0, 0, 255), 2)
                cv2.circle(pv, (int(L['hand'][0]), int(L['hand'][1])), 4, (0, 255, 0), -1)
            cv2.imwrite(os.path.join(OUT, 'preview', '%06d.jpg' % i), pv, [cv2.IMWRITE_JPEG_QUALITY, 85])
        if (i - START) % 50 == 0:
            print('%d/%d 枚  切り出し %d' % (i - START + 1, N, kept), flush=True)
    lab.close()
    if os.path.exists(tmp): os.remove(tmp)
    print('できた切り出し', kept)


if __name__ == '__main__':
    main()
