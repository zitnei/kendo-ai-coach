"""見本の剣士の人形（blender_kendoka.blend：面・胴・垂れ・小手・竹刀・袴の作り込み）に骨を入れて、
kihon_waza.blend の人形の動きで動かす。

見本の人形は「中段の構え」で固まった置物（骨も動きも無い）なので、ここで次のようにする:
    1. 見本の部品を読み込み、構えの形のまま骨を入れる（骨の名前と親子は build_kihon.py の人形と同じ）
    2. 面・胴・垂れ・小手・足は骨にそのまま付ける。腕（道着の袖）と袴は骨で曲がるようにする（自動の重み）
    3. 骨を、動きの人形の骨に向ける（腰の位置・背すじ・頭・脚は向きを合わせ、腕は手首が動きの手元に来るよう IK）
    4. 竹刀は動きの人形の木刀の骨に付ける（剣先の位置がいつも正確に分かる）
動きの人形（build_kihon の骨）は見えないようにして、動かすためだけに使う。
"""
import math
import os

import bpy
from mathutils import Matrix, Vector

SKIP_PREFIX = ('BG_', 'Floor_', 'Camera', 'Light_')
RIGID = {
    'head': ('Men_', 'Head', 'Eye', 'Brow', 'Mouth', 'Nose'),
    'spine': ('Do_', 'Keikogi_Torso'),
    'hips': ('Tare_', 'Zekken'),
    'forearm.L': ('Kote_Futon_L',),
    'forearm.R': ('Kote_Futon_R',),
}
# 柄を握るこぶし（小手の頭・親指・手首の部分）。見本では竹刀の柄を正しく握っているので、竹刀と一緒に動かす
# （前腕に付けると、腕と竹刀の角度が変わったときにこぶしが柄から外れる）。腕はこぶしの手首まで伸ばす
GRIP = ('Kote_Kashira_', 'Kote_Thumb_', 'Kote_Kera_')
ARMS = ('Arm_L', 'Arm_R', 'Sleeve_L', 'Sleeve_R')


def _font():
    for p in ('/usr/share/fonts/opentype/ipafont-gothic/ipag.ttf', 'C:/Windows/Fonts/msgothic.ttc', 'C:/Windows/Fonts/meiryo.ttc'):
        if os.path.exists(p):
            return bpy.data.fonts.load(p, check_existing=True)
    return None


def load_parts(ref_blend, tag):
    """見本の部品を読み込む（背景・カメラ・光は読まない）。tag で名前を分ける"""
    with bpy.data.libraries.load(ref_blend, link=False) as (src, dst):
        dst.objects = [n for n in src.objects if not n.startswith(SKIP_PREFIX)]
    col = bpy.data.collections.new('見た目_' + tag)
    bpy.context.scene.collection.children.link(col)
    root = None
    for o in dst.objects:
        if o is None: continue
        o.name = tag + '_' + o.name
        col.objects.link(o)
        if o.name.endswith('Kendoka_Root'): root = o
    f = _font()
    for o in col.objects:
        if o.type == 'FONT' and f: o.data.font = f
    return col, root


def _local_bb(o, inv):
    pts = [inv @ (o.matrix_world @ Vector(c)) for c in o.bound_box]
    return (Vector([min(p[i] for p in pts) for i in range(3)]), Vector([max(p[i] for p in pts) for i in range(3)]))


def measure(col, root, tag):
    """見本の人形（root の座標。−Y が前、+Z が上、右手は −X）から、構えの関節の位置を出す"""
    inv = root.matrix_world.inverted()
    bb = {o.name[len(tag) + 1:]: _local_bb(o, inv) for o in col.objects if o.type in ('MESH', 'CURVE', 'FONT')}
    c = lambda n: (bb[n][0] + bb[n][1]) / 2
    J = {}
    J['hip'] = Vector((0, 0, 0.93))
    J['neck'] = Vector((0, 0, 1.47))
    J['head_top'] = Vector((0, -0.01, 1.80))
    for s, sx in (('R', -1), ('L', 1)):
        J['sh' + s] = Vector((sx * 0.19, 0.0, 1.39))
        J['wr' + s] = c('Kote_Kera_' + s)
        # 肘: 腕の形の中で、肩からの距離が上腕の長さくらいの所の真ん中
        arm = bpy.data.objects[tag + '_Arm_' + s]
        me = arm.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
        vs = [inv @ (arm.matrix_world @ v.co) for v in me.vertices]
        up = ((J['wr' + s] - J['sh' + s]).length) * 0.55
        band = [v for v in vs if abs((v - J['sh' + s]).length - up) < 0.035]
        J['el' + s] = sum(band, Vector()) / len(band) if band else (J['sh' + s] + J['wr' + s]) / 2 + Vector((sx * 0.05, 0, -0.08))
        J['hj' + s] = Vector((sx * 0.09, 0.0, 0.90))
    feet = sorted([n for n in bb if n.startswith('Foot')], key=lambda n: c(n).x)   # 右（−X）から
    for s, n in zip(('R', 'L'), feet):
        lo, hi = bb[n]
        J['an' + s] = Vector(((lo.x + hi.x) / 2, hi.y - 0.06, 0.08))
        J['toe' + s] = Vector(((lo.x + hi.x) / 2, lo.y, 0.03))
        J['kn' + s] = (J['hj' + s] + J['an' + s]) / 2 + Vector((0, -0.04, 0))
    sh = [o for o in col.objects if '_Shinai_' in o.name]
    tsuka_end = Vector((0, bb['Shinai_Tsuka'][1].y, 0)); tip = Vector((0, bb['Shinai_Sakigawa'][0].y, 0))
    # 竹刀の軸: 柄の端と剣先（頂点から）
    ends = []
    for n, pick in (('Shinai_Tsuka', max), ('Shinai_Sakigawa', min)):
        o = bpy.data.objects[tag + '_' + n]
        me = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
        ends.append(pick((inv @ (o.matrix_world @ v.co) for v in me.vertices), key=lambda v: v.y))
    tb = c('Shinai_Tsuba')
    J['tsuka_end'], J['tip'], J['tsuba'] = ends[0], ends[1], tb
    return J, sh


def build_rig(tag, root, J):
    """構えの形の骨。名前と親子は build_kihon.Figure と同じ"""
    arm = bpy.data.armatures.new(tag + '_見た目骨')
    ob = bpy.data.objects.new(tag + '_見た目骨', arm)
    bpy.context.scene.collection.objects.link(ob)
    ob.matrix_world = root.matrix_world.copy()
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode='EDIT')
    E = arm.edit_bones

    def bone(name, h, t, parent=None, deform=True):
        b = E.new(name); b.head, b.tail = h, t; b.roll = 0; b.use_deform = deform
        if parent: b.parent = E[parent]
        return b
    hip, neck = J['hip'], J['neck']
    bone('hips', hip - Vector((0, 0, 0.12)), hip)
    bone('spine', hip, neck, 'hips')
    bone('head', neck, J['head_top'], 'spine')
    for s in ('L', 'R'):
        bone('upperarm.' + s, J['sh' + s], J['el' + s], 'spine').use_connect = False
        bone('forearm.' + s, J['el' + s], J['wr' + s], 'upperarm.' + s).use_connect = True
        bone('thigh.' + s, J['hj' + s], J['kn' + s], 'hips')
        bone('shin.' + s, J['kn' + s], J['an' + s], 'thigh.' + s).use_connect = True
        bone('foot.' + s, J['an' + s], J['toe' + s], 'shin.' + s, deform=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    # 大きさは骨の長さに焼き込んで、骨の入れ物の縮尺は1にする（縮尺が1でないと、手首を合わせる IK が腕をゆがめる）
    bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    for pb in ob.pose.bones: pb.rotation_mode = 'QUATERNION'
    arm.display_type = 'STICK'
    return ob


def _parent_rigid(o, rig, bone):
    mw = o.matrix_world.copy()
    o.parent = rig; o.parent_type = 'BONE'; o.parent_bone = bone
    o.matrix_world = mw


def _parent_deform(objs, rig, bones):
    """objs を、bones だけを使う自動の重みで骨に付ける"""
    for b in rig.data.bones: b.use_deform = b.name in bones
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    for o in objs:
        mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    for b in rig.data.bones: b.use_deform = not b.name.startswith('foot')
    bpy.ops.object.select_all(action='DESELECT')


def dress(motion_arm, ref_blend, scale=None):
    """動きの人形 motion_arm に、見本の見た目を着せる。返り値: (見た目の骨, 竹刀の部品の一覧, 部品のコレクション)"""
    tag = motion_arm.name
    # 付けるあいだは、動きの人形を「立った姿」（骨の初めの形）にしておく
    motion_arm.data.pose_position = 'REST'
    bpy.context.view_layer.update()
    col, root = load_parts(ref_blend, tag)
    J, shinai = measure(col, root, tag)
    # 向き: 見本は −Y が前。動きの人形の「前」（木刀の向き）に合わせ、首の高さで大きさをそろえる
    B = motion_arm.data.bones
    f = 1 if B['bokuto'].tail_local.x > B['bokuto'].head_local.x else -1
    if scale is None:
        scale = (B['spine'].tail_local.z) / J['neck'].z
    root.matrix_world = Matrix.Translation(motion_arm.matrix_world.translation) @ Matrix.Rotation(math.radians(90 * f), 4, 'Z') @ Matrix.Scale(scale, 4)
    bpy.context.view_layer.update()
    rig = build_rig(tag, root, J)
    by_name = {o.name[len(tag) + 1:]: o for o in col.objects}
    # 竹刀は動きの人形の木刀の骨へ（鍔を骨の頭に、柄→剣先を骨の向きに）
    inv = root.matrix_world.inverted()
    bh = B['bokuto'].head_local; bd = (B['bokuto'].tail_local - bh).normalized()
    t_rest = root.matrix_world @ J['tsuba']; ax = (root.matrix_world.to_3x3() @ (J['tip'] - J['tsuka_end'])).normalized()
    R = ax.rotation_difference(motion_arm.matrix_world.to_3x3() @ bd).to_matrix().to_4x4()
    move = Matrix.Translation(motion_arm.matrix_world @ bh) @ R @ Matrix.Translation(-t_rest)
    sb = motion_arm.data.bones['bokuto']
    grip_parts = [o for o in col.objects if o.name[len(tag) + 1:].startswith(GRIP)]
    # 手首の的: 見本の手首（小手の手首の部分の真ん中）。竹刀と一緒に動き、腕はここへ伸ばす
    wrist_marks = {}
    for s_ in ('L', 'R'):
        e = bpy.data.objects.new('%s_手首の的%s' % (tag, s_), None); e.empty_display_size = 0.02
        col.objects.link(e)
        e.matrix_world = Matrix.Translation(root.matrix_world @ J['wr' + s_])
        wrist_marks[s_] = e
    for o in list(shinai) + grip_parts + list(wrist_marks.values()):
        mw = move @ o.matrix_world
        o.parent = motion_arm; o.parent_type = 'BONE'; o.parent_bone = 'bokuto'
        o.matrix_parent_inverse = (motion_arm.matrix_world @ sb.matrix_local @ Matrix.Translation((0, sb.length, 0))).inverted()
        o.matrix_basis = mw                   # 立った姿のとき、世界での位置がちょうど mw になる
    # 剣先: 先革のいちばん先の頂点（先革の部品の中の座標）。描いた竹刀の先そのものなので、ずれない
    saki = next(o for o in shinai if o.name.endswith('Shinai_Sakigawa'))
    bpy.context.view_layer.update()
    me = saki.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    tsuka_w = move @ (root.matrix_world @ J['tsuka_end'])
    far = max(me.vertices, key=lambda v: ((saki.matrix_world @ v.co) - tsuka_w).length)
    tip_along = (saki, far.co.copy())
    # 固い部品
    for bone, prefixes in RIGID.items():
        for n, o in by_name.items():
            if n.startswith(prefixes) and o.parent in (root, None):
                _parent_rigid(o, rig, bone)
    for n, o in by_name.items():
        if n.startswith('Foot'):
            _parent_rigid(o, rig, 'foot.R' if (inv @ o.matrix_world.translation).x < 0 or n == 'Foot' else 'foot.L')
    # 曲がる部品: 腕（袖）と袴
    _parent_deform([by_name[n] for n in ARMS if n in by_name], rig, {'upperarm.L', 'forearm.L', 'upperarm.R', 'forearm.R', 'spine'})
    if 'Hakama' in by_name:
        _parent_deform([by_name['Hakama']], rig, {'hips', 'thigh.L', 'shin.L', 'thigh.R', 'shin.R'})
    # 残り（ひも・縁など、root に付いたままのもの）は高さで振り分ける
    for n, o in by_name.items():
        if o.parent is root:
            z = (inv @ o.matrix_world.translation).z if o.type != 'CURVE' else (_local_bb(o, inv)[0].z + _local_bb(o, inv)[1].z) / 2
            _parent_rigid(o, rig, 'head' if z > 1.45 else 'spine' if z > 1.0 else 'hips')
    # 骨を動きの人形に向ける
    PB = rig.pose.bones
    c = PB['hips'].constraints.new('COPY_LOCATION'); c.target = motion_arm; c.subtarget = 'hips'
    for b in ('hips', 'spine', 'head', 'thigh.L', 'thigh.R', 'shin.L', 'shin.R', 'foot.L', 'foot.R'):
        c = PB[b].constraints.new('DAMPED_TRACK'); c.target = motion_arm; c.subtarget = b; c.head_tail = 1.0
    # 腕: 肘と手首の目印（空のオブジェクト）に向ける。目印の位置は bake_arms で全コマ分を計算して入れる
    markers = {}
    for s in ('L', 'R'):
        for b, key in (('upperarm.', '肘'), ('forearm.', '手首')):
            # 名前は人形の部品（「掛かり手_肘R」など）と重ならないようにする。重なると別の物に動きが入り、
            # 上腕が原点を向いて肘が曲がったままになった（2026-11-25 に見つけた不具合）
            e = bpy.data.objects.new('%s_%sの目印%s' % (tag, key, s), None)
            markers[(key, s)] = e
            e.empty_display_size = 0.03
            col.objects.link(e)
            if b == 'forearm.':
                # 前腕は手首の的まで伸び縮みする（届かないときも、こぶしと前腕が離れない）
                c = PB[b + s].constraints.new('STRETCH_TO'); c.target = wrist_marks[s]; c.volume = 'NO_VOLUME'
                c.rest_length = rig.data.bones[b + s].length
            else:
                c = PB[b + s].constraints.new('DAMPED_TRACK'); c.target = e
    # 動きの人形の形は隠す（骨は動かすために残す）
    for o in bpy.data.objects:
        if o.parent is motion_arm and o not in shinai and o not in grip_parts:
            o.hide_render = True; o.hide_viewport = True
    root.hide_render = True
    motion_arm.data.pose_position = 'POSE'
    bpy.context.view_layer.update()
    bake_arms(rig, motion_arm, tag, markers=markers, wrist_marks=wrist_marks)
    return rig, shinai, col, tip_along


def bake_arms(rig, motion_arm, tag, frames=None, markers=None, wrist_marks=None):
    """全コマで、見た目の腕の肘と手首の位置を計算して目印に入れる。
    手首 = 動きの人形の手首（竹刀の柄の上）。肘 = 見た目の腕の長さで届く位置のうち、動きの人形の肘の側。
    届かないときは、手首を肩から腕の長さいっぱいの所に置く（柄から少し離れる）"""
    sc = bpy.context.scene
    frames = frames or range(sc.frame_start, sc.frame_end + 1)
    R = rig.data.bones
    lens = {s: (R['upperarm.' + s].length * rig.matrix_world.to_scale()[0], R['forearm.' + s].length * rig.matrix_world.to_scale()[0]) for s in ('L', 'R')}
    keys = {s: ([], []) for s in ('L', 'R')}
    for fr in frames:
        sc.frame_set(fr)
        for s in ('L', 'R'):
            S = rig.matrix_world @ rig.pose.bones['upperarm.' + s].head
            W = wrist_marks[s].matrix_world.translation.copy()
            P = motion_arm.matrix_world @ motion_arm.pose.bones['forearm.' + s].head
            a, b = lens[s]
            d = W - S; dist = max(d.length, 1e-4); n = d / dist
            dist = min(max(dist, abs(a - b) + 1e-3), (a + b) * 0.999)
            W = S + n * dist
            x = (a * a - b * b + dist * dist) / (2 * dist); h = math.sqrt(max(a * a - x * x, 0))
            p = P - S; p = p - n * p.dot(n)
            p = p.normalized() if p.length > 1e-5 else Vector((0, 0, -1))
            E = S + n * x + p * h
            keys[s][0].append((fr, E)); keys[s][1].append((fr, W))
    for s in ('L', 'R'):
        for key, data in (('肘', keys[s][0]), ('手首', keys[s][1])):
            e = markers[(key, s)]
            ad = e.animation_data_create()
            act = bpy.data.actions.new(e.name + '_動き'); ad.action = act
            if hasattr(act, 'slots'):
                slot = act.slots.new(id_type='OBJECT', name=e.name); ad.action_slot = slot
                bag = act.layers.new('動き').strips.new(type='KEYFRAME').channelbag(slot, ensure=True)
                mk = lambda i: bag.fcurves.new('location', index=i)
            else:
                mk = lambda i: act.fcurves.new('location', index=i)
            for i in range(3):
                fc = mk(i); fc.keyframe_points.add(len(data))
                fc.keyframe_points.foreach_set('co', [v for fr, P in data for v in (fr, P[i])])
                fc.update()
