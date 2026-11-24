"""木刀による剣道基本技稽古法（基本1〜9）の3Dアニメーションを Blender で組み立てる。

入力は「動きの数字」だけ（kihon_motion.json）。動画・画像・人物の見た目は使わない。
人形は顔のないマネキン（道着・袴・木刀）で、誰かに似せていない。

    掛かり手 … 赤のたすき（画面の右）
    元立ち   … 白のたすき（画面の左）

使い方（Blender 4.2 以上、または pip の bpy）:
    blender -b -P build_kihon.py -- [kihon_motion.json] [出力.blend]
    python build_kihon.py [kihon_motion.json] [出力.blend]

できるもの:
    出力.blend … 2体の人形（骨つき）と、技ごとの区切り（タイムラインの印）が入ったファイル
    カメラは2つ: 「横から」（動画と同じ向き）と「ななめ前から」

座標: X＝二人を結ぶ線（＋が掛かり手の側）、Y＝奥行き、Z＝上。単位はメートル。
横から撮った動きなので、奥行き（Y）は剣道の約束事で補っている:
    ・肩と腰は相手に正対  ・右足が前  ・胴打ちは相手の右胴へ刃を傾ける
    ・抜き胴・返し胴は、掛かり手が右ななめ前へ出て相手のわきを抜ける
"""
import json
import math
import os
import sys

import bpy
import bmesh
from mathutils import Matrix, Quaternion, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [a for a in sys.argv[1:] if not a.startswith('-')]
MOTION = argv[0] if len(argv) > 0 else os.path.join(HERE, 'kihon_motion.json')
OUT = argv[1] if len(argv) > 1 else os.path.join(HERE, 'kihon_waza.blend')

# ---- 人形の寸法（身長170cmの大人。誰の体格でもない、決めた数字） ----
SPINE = 0.50          # 腰 → 首の付け根
NECK = 0.19           # 首の付け根 → 頭の中心
HEAD_R = 0.105
SH_W = 0.19           # 肩の半幅
HIP_W = 0.09
UPPER, FORE = 0.29, 0.27
THIGH, SHIN = 0.44, 0.42
ANKLE_H = 0.08
FOOT_W = 0.11         # 足の左右の開き（半分）
HAND_GAP = 0.10       # 手元の中心から左右の手まで（柄を握る間隔の半分）
BOKUTO_LEN = 1.015
TSUKA = 0.24          # 柄の長さ

HAKAMA_N = 5
GAP = 20              # 技と技の間のコマ数


# ---------------------------------------------------------------- 形を作る
def new_mesh_obj(name, bm, mat):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    ob.data.materials.append(mat)
    return ob


def align_z(p0, p1):
    """Z軸を p0→p1 に向ける行列（原点は中点）"""
    d = (p1 - p0)
    q = Vector((0, 0, 1)).rotation_difference(d.normalized())
    return Matrix.Translation((p0 + p1) / 2) @ q.to_matrix().to_4x4()


def tube(name, p0, p1, r0, r1, mat, flat=1.0, seg=20):
    """p0→p1 の円すい台。flat は X方向（二人を結ぶ向き）のつぶし"""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r0, radius2=r1, depth=(p1 - p0).length)
    bmesh.ops.transform(bm, matrix=align_z(p0, p1), verts=bm.verts)
    if flat != 1.0:
        c = (p0 + p1) / 2
        for v in bm.verts: v.co.x = c.x + (v.co.x - c.x) * flat
    return new_mesh_obj(name, bm, mat)


def ball(name, c, r, mat, scale=(1, 1, 1)):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=14, radius=r)
    bmesh.ops.transform(bm, matrix=Matrix.Translation(c) @ Matrix.Diagonal((*scale, 1)), verts=bm.verts)
    return new_mesh_obj(name, bm, mat)


def box(name, c, size, mat):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.transform(bm, matrix=Matrix.Translation(c) @ Matrix.Diagonal((*size, 1)), verts=bm.verts)
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(size) * 0.3, segments=3, affect='EDGES')
    return new_mesh_obj(name, bm, mat)


def material(name, rgb, rough=0.7):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*rgb, 1)
    b.inputs['Roughness'].default_value = rough
    m.diffuse_color = (*rgb, 1)
    return m


# ---------------------------------------------------------------- 人形
class Figure:
    """骨つきの人形1体。f＝向いている向き（＋1で＋X、−1で−X）"""

    def __init__(self, name, f, mats, tasuki):
        self.name, self.f = name, f
        self.rest = {}       # 骨の名前 → (頭, 向き, 長さ)
        self.parent = {}
        self._build_armature()
        self._build_meshes(mats, tasuki)
        self.prev_q = {}

    # 立った姿（腕は前ななめ下。真上・真下を避けて、回す向きがあいまいにならないようにする）
    def _rest_points(self):
        f = self.f
        hip = Vector((0, 0, 0.92))
        neck = hip + Vector((0, 0, SPINE))
        arm = Vector((f * 0.6, 0, -0.8)).normalized()
        P = {'hips': (hip - Vector((0, 0, 0.12)), Vector((0, 0, 1)), 0.12),
             'spine': (hip, Vector((0, 0, 1)), SPINE),
             'head': (neck, Vector((0, 0, 1)), NECK + HEAD_R)}
        for s, sy in (('L', f), ('R', -f)):               # 左手は自分から見て左（＋X向きなら＋Y）
            sh = neck + Vector((0, sy * SH_W, -0.03))
            P['upperarm.' + s] = (sh, arm, UPPER)
            P['forearm.' + s] = (sh + arm * UPPER, arm, FORE)
            hj = hip + Vector((0, sy * HIP_W, 0))
            P['thigh.' + s] = (hj, Vector((0, 0, -1)), THIGH)
            P['shin.' + s] = (hj + Vector((0, 0, -THIGH)), Vector((0, 0, -1)), SHIN)
            P['foot.' + s] = (Vector((-f * 0.06, sy * FOOT_W, 0.03)), Vector((f, 0, 0)), 0.24)
        for k in range(HAKAMA_N):                           # 袴: 後ろ足から前足まで扇のように並べた筒
            P['hakama.%d' % k] = (hip + Vector((0, 0, 0.10)), Vector((0, 0, -1)), 0.92 + 0.10 - 0.05)
        P['bokuto'] = (Vector((f * 0.25, 0, 1.0)), Vector((f, 0, 0)), BOKUTO_LEN)
        return P

    PARENTS = {'spine': 'hips', 'head': 'spine',
               'upperarm.L': 'spine', 'upperarm.R': 'spine', 'forearm.L': 'upperarm.L', 'forearm.R': 'upperarm.R',
               'thigh.L': 'hips', 'thigh.R': 'hips', 'shin.L': 'thigh.L', 'shin.R': 'thigh.R',
               **{'hakama.%d' % k: 'hips' for k in range(5)}}

    def _build_armature(self):
        arm = bpy.data.armatures.new(self.name + '_骨')
        ob = bpy.data.objects.new(self.name, arm)
        bpy.context.scene.collection.objects.link(ob)
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.mode_set(mode='EDIT')
        P = self._rest_points()
        for n, (h, d, L) in P.items():
            eb = arm.edit_bones.new(n)
            eb.head, eb.tail = h, h + d * L
            eb.roll = 0
        for n, p in self.PARENTS.items():
            arm.edit_bones[n].parent = arm.edit_bones[p]
        bpy.ops.object.mode_set(mode='OBJECT')
        self.ob = ob
        for n, (h, d, L) in P.items():
            self.rest[n] = (h.copy(), d.copy(), L, arm.bones[n].matrix_local.copy())
        for pb in ob.pose.bones: pb.rotation_mode = 'QUATERNION'
        arm.display_type = 'STICK'

    def _attach(self, ob, bone):
        """骨に固定する（いまの位置のまま）"""
        b = self.ob.data.bones[bone]
        ob.parent = self.ob; ob.parent_type = 'BONE'; ob.parent_bone = bone
        ob.matrix_parent_inverse = (b.matrix_local @ Matrix.Translation((0, b.length, 0))).inverted()

    def _build_meshes(self, m, tasuki):
        f, R = self.f, self.rest
        V = Vector
        n = self.name + '_'
        hip, neck = R['spine'][0], R['spine'][0] + V((0, 0, SPINE))
        # 胴体（道着）と帯まわり
        self._attach(tube(n + '道着', hip + V((0, 0, -0.04)), neck + V((0, 0, -0.02)), 0.155, 0.185, m['gi'], flat=0.62), 'spine')
        self._attach(ball(n + '肩', neck + V((0, 0, -0.03)), 0.10, m['gi'], scale=(0.75, 2.25, 0.8)), 'spine')
        self._attach(tube(n + '腰板', hip + V((0, 0, -0.10)), hip + V((0, 0, 0.12)), 0.175, 0.165, m['hakama'], flat=0.68), 'hips')
        # たすき（背中の印。掛かり手＝赤、元立ち＝白）
        self._attach(box(n + 'たすき', hip + V((-f * 0.105, 0, 0.30)), (0.012, 0.05, 0.34), m[tasuki]), 'spine')
        # 首と頭（顔は作らない）
        hc = neck + V((0, 0, NECK))
        self._attach(tube(n + '首', neck + V((0, 0, -0.02)), hc, 0.05, 0.048, m['skin']), 'head')
        self._attach(ball(n + '頭', hc, HEAD_R, m['skin'], scale=(1.0, 0.9, 1.1)), 'head')
        for s in ('L', 'R'):
            sh, d, _, _ = R['upperarm.' + s]
            el = sh + d * UPPER; wr = el + d * FORE
            self._attach(tube(n + '上腕' + s, sh, el, 0.062, 0.056, m['gi']), 'upperarm.' + s)
            self._attach(ball(n + '肘' + s, el, 0.056, m['gi']), 'upperarm.' + s)
            self._attach(tube(n + '袖' + s, el, el + d * FORE * 0.55, 0.056, 0.062, m['gi']), 'forearm.' + s)
            self._attach(tube(n + '前腕' + s, el + d * FORE * 0.5, wr, 0.036, 0.03, m['skin']), 'forearm.' + s)
            self._attach(ball(n + '手' + s, wr + d * 0.03, 0.045, m['skin'], scale=(1, 0.8, 1)), 'forearm.' + s)
            fh, fd, fL, _ = R['foot.' + s]
            self._attach(box(n + '足' + s, fh + fd * fL / 2, (0.24, 0.09, 0.06), m['skin']), 'foot.' + s)
        # 袴（広い筒を扇のように並べて、一枚のすそに見せる。膝は中に隠れる）
        for k in range(HAKAMA_N):
            hh, hd, hL, _ = R['hakama.%d' % k]
            self._attach(tube(n + '袴%d' % k, hh, hh + hd * hL, 0.15, 0.185, m['hakama'], flat=0.8, seg=28), 'hakama.%d' % k)
        # 木刀（少し反らせる。刃は下、峰は上）
        bh, bd, _, _ = R['bokuto']
        bm = bmesh.new()
        segs, ring = 16, 10
        up = V((0, 0, 1)); side = bd.cross(up).normalized()
        rings = []
        for i in range(segs + 1):
            t = i / segs
            c = bh + bd * (BOKUTO_LEN * t - TSUKA) + up * (0.022 * math.sin(math.pi * t))
            r = 0.0155 - 0.0055 * t
            rings.append([bm.verts.new(c + (side * math.cos(2 * math.pi * k / ring) + up * 1.25 * math.sin(2 * math.pi * k / ring)) * r)
                          for k in range(ring)])
        for i in range(segs):
            for k in range(ring):
                bm.faces.new((rings[i][k], rings[i][(k + 1) % ring], rings[i + 1][(k + 1) % ring], rings[i + 1][k]))
        bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        self._attach(new_mesh_obj(n + '木刀', bm, m['wood']), 'bokuto')
        self._attach(tube(n + '鍔', bh + bd * 0.005, bh + bd * 0.02, 0.04, 0.04, m['tsuba']), 'bokuto')

    # ---- 1コマ分の姿勢を入れる ----
    def _mat(self, bone, head, d, stretch=1.0):
        h0, d0, L, M0 = self.rest[bone]
        q = d0.rotation_difference(d.normalized())
        M = Matrix.Translation(head) @ q.to_matrix().to_4x4() @ M0.to_3x3().to_4x4()
        return M, stretch

    def pose(self, frame, J):
        """J: 骨の名前 → (頭の位置, 向き[, 伸び])。世界座標"""
        world = {}
        order = ['hips', 'spine', 'head', 'upperarm.L', 'upperarm.R', 'forearm.L', 'forearm.R',
                 'thigh.L', 'thigh.R', 'shin.L', 'shin.R', 'foot.L', 'foot.R'] + ['hakama.%d' % k for k in range(HAKAMA_N)] + ['bokuto']
        for b in order:
            head, d = J[b][0], J[b][1]
            st = J[b][2] if len(J[b]) > 2 else 1.0
            M, _ = self._mat(b, head, d)
            world[b] = M
            pb = self.ob.pose.bones[b]
            p = self.PARENTS.get(b)
            M0 = self.rest[b][3]
            if p:
                base = world[p] @ self.rest[p][3].inverted() @ M0
            else:
                base = M0
            basis = base.inverted() @ M
            loc, q, _ = basis.decompose()
            pq = self.prev_q.get(b)
            if pq is not None and pq.dot(q) < 0: q = -q
            self.prev_q[b] = q.copy()
            pb.location = loc; pb.rotation_quaternion = q
            pb.keyframe_insert('location', frame=frame)
            pb.keyframe_insert('rotation_quaternion', frame=frame)
            if b.startswith('hakama'):
                pb.scale = (1, st, 1)
                pb.keyframe_insert('scale', frame=frame)


# ---------------------------------------------------------------- 2D → 3D
def ik(a, c, la, lb, pole):
    """a→c を2本の骨（la, lb）でつなぐ。曲がる向きは pole。返り値: 中間点, 届く先"""
    d = c - a
    dist = d.length
    reach = (la + lb) * 0.995
    if dist > reach:
        c = a + d * (reach / dist); d = c - a; dist = reach
    if dist < abs(la - lb) + 1e-3:
        dist = abs(la - lb) + 1e-3; d = d.normalized() * dist; c = a + d
    n = d / dist
    x = (la * la - lb * lb + dist * dist) / (2 * dist)
    h = math.sqrt(max(la * la - x * x, 0))
    p = pole - n * pole.dot(n)
    p = p.normalized() if p.length > 1e-6 else Vector((0, 0, -1))
    return a + n * x + p * h, c


def figure_pose(fig, m, i, yaw):
    """動きの数字（横から見た X,Z）の i コマ目を、3Dの骨の姿勢にする。
    yaw: 木刀を奥行き方向へ傾ける量（胴打ちで相手の右胴へ。−1〜1）"""
    f = fig.f
    V = Vector
    hx, hz = m['hip'][i]
    nx, nz = m['neck'][i]
    ex, ez = m['head'][i]
    front, back = m['foot_front'][i], m['foot_back'][i]
    # 足が届く高さに腰をおさえる
    legmax = (THIGH + SHIN) * 0.985
    for fx in (front, back):
        dx = fx - hx
        hz = min(hz, ANKLE_H + math.sqrt(max(legmax ** 2 - dx * dx - 0.0004, 0.05)))
    hip = V((hx, 0, hz))
    sp = V((nx - m['hip'][i][0], 0, nz - m['hip'][i][1])).normalized()
    if sp.z < 0.5: sp = V((sp.x, 0, 0.5)).normalized()
    neck = hip + sp * SPINE
    hd = V((ex - nx, 0, ez - nz))
    hd = hd.normalized() if hd.length > 1e-3 else V((0, 0, 1))
    hd = (hd + sp * 1.5).normalized()                       # 頭は背すじに近い向きに寄せる（ぐらつき止め）
    J = {'hips': (hip - sp * 0.12, sp), 'spine': (hip, sp), 'head': (neck, hd)}
    # 木刀と手
    a = m['sword'][i]
    u = V((math.cos(a), 0, math.sin(a)))
    if yaw:
        u = (u + V((0, yaw, 0))).normalized()
    gx, gz = m['grip'][i]
    g = V((gx, 0, gz))
    sc = neck + V((0, 0, -0.03))
    # 手元が肩から届かないときは、肩の方へ引き寄せる
    lim = (UPPER + FORE) * 0.97
    for _ in range(3):
        for s, sy, k in (('L', f, -1), ('R', -f, 1)):
            sh = sc + V((0, sy * SH_W, 0))
            hnd = g + u * (k * HAND_GAP)
            over = (hnd - sh).length - lim
            if over > 0: g = g - (hnd - sh).normalized() * over
    ehx, ehz = m['elbow'][i]
    for s, sy, k in (('L', f, -1), ('R', -f, 1)):
        sh = sc + V((0, sy * SH_W, 0))
        hnd = g + u * (k * HAND_GAP) + V((0, sy * 0.012, 0))
        mid = (sh + hnd) / 2
        pole = V((ehx - mid.x, sy * 0.10, ehz - mid.z))        # 見えた肘の向き ＋ 少し外へ
        el, hnd = ik(sh, hnd, UPPER, FORE, pole)
        J['upperarm.' + s] = (sh, el - sh)
        J['forearm.' + s] = (el, hnd - el)
    J['bokuto'] = (g + u * (HAND_GAP + 0.045), u)             # 鍔は右手のすぐ先
    # 足（右足が前）
    feet = {}
    for s, sy, fx in (('R', -f, front), ('L', f, back)):
        hj = hip + V((0, sy * HIP_W, 0))
        an = V((fx, sy * FOOT_W, ANKLE_H))
        kn, an = ik(hj, an, THIGH, SHIN, V((f, sy * 0.15, 0.2)))
        J['thigh.' + s] = (hj, kn - hj)
        J['shin.' + s] = (kn, an - kn)
        J['foot.' + s] = (V((an.x - f * 0.06, an.y, 0.03)), V((f, 0, 0)))
        feet[s] = an
    top = hip + sp * 0.10
    for k in range(HAKAMA_N):
        w = k / (HAKAMA_N - 1)
        hem = feet['L'].lerp(feet['R'], w); hem.z = 0.05
        hem.x += f * 0.03                                        # すそは足首より少し前に落ちる
        t = top + V((0, hem.y * 0.6, 0))
        L0 = fig.rest['hakama.%d' % k][2]
        J['hakama.%d' % k] = (t, hem - t, (hem - t).length / L0)
    return J


def smoothstep(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)


def yaw_at(tech, role, i, fps):
    """胴打ちのとき、打つ前後だけ木刀を相手の右胴の側へ傾ける"""
    out = 0.0
    for st in tech.get('strikes', []):
        if st['role'] != role or st['part'] != 'dou': continue
        dt = (i - st['frame']) / fps
        w = smoothstep((dt + 0.35) / 0.3) * (1 - smoothstep((dt - 0.25) / 0.4))
        out = max(out, w)
    return out


# ---------------------------------------------------------------- 場面
def build():
    data = json.load(open(MOTION, encoding='utf-8'))
    fps = data['fps']
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.fps = 30
    step = 30 / fps
    sc.unit_settings.system = 'METRIC'

    mats = {
        'gi': material('道着', (0.03, 0.04, 0.10), 0.85),
        'hakama': material('袴', (0.02, 0.025, 0.07), 0.9),
        'skin': material('人形の地', (0.62, 0.62, 0.64), 0.6),
        'wood': material('木刀', (0.55, 0.36, 0.17), 0.5),
        'tsuba': material('鍔', (0.08, 0.06, 0.05), 0.5),
        'red': material('たすき赤', (0.8, 0.03, 0.03), 0.6),
        'white': material('たすき白', (0.9, 0.9, 0.9), 0.6),
        'floor': material('床', (0.62, 0.50, 0.36), 0.35),
    }
    kak = Figure('掛かり手', -1, mats, 'red')
    mot = Figure('元立ち', +1, mats, 'white')

    frame = 1
    ranges = []
    for tech in data['techniques']:
        n = len(tech['kakarite']['hip'])
        start = frame
        for i in range(n):
            fr = round(start + i * step)
            # 胴は相手の右胴へ。相手の右は、自分の向き f と同じ符号の Y の側にある
            kak.pose(fr, figure_pose(kak, tech['kakarite'], i, 0.75 * kak.f * yaw_at(tech, 'kakarite', i, fps)))
            mot.pose(fr, figure_pose(mot, tech['motodachi'], i, 0.75 * mot.f * yaw_at(tech, 'motodachi', i, fps)))
        # 抜き胴・返し胴は、右ななめ前へ出て相手の左わきを抜ける。横からの動きには奥行きが無いので、
        # 二人が近づいた分だけ掛かり手を自分の右（＋Y）へずらす
        for i in range(n):
            gap = abs(tech['kakarite']['hip'][i][0] - tech['motodachi']['hip'][i][0])
            y = 0.42 * smoothstep((1.05 - gap) / 0.55) if tech.get('sidestep') else 0.0
            kak.ob.location = (0, y, 0)
            kak.ob.keyframe_insert('location', frame=round(start + i * step))
        end = round(start + (n - 1) * step)
        mk = sc.timeline_markers.new(tech['name'], frame=start)
        ranges.append({'id': tech['id'], 'name': tech['name'], 'start': start, 'end': end})
        frame = end + GAP
    sc.frame_start, sc.frame_end = 1, ranges[-1]['end']
    sc['kihon_ranges'] = json.dumps(ranges, ensure_ascii=False)

    # 床・光・カメラ
    bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=12)
    floor = new_mesh_obj('床', bm, mats['floor'])
    world = bpy.data.worlds.new('空'); world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (0.82, 0.84, 0.92, 1)
    world.node_tree.nodes['Background'].inputs[1].default_value = 0.9
    sc.world = world
    sun = bpy.data.objects.new('光', bpy.data.lights.new('光', 'SUN'))
    sun.data.energy = 3.0; sun.data.angle = math.radians(12)
    sun.rotation_euler = (math.radians(50), 0, math.radians(-25))
    sc.collection.objects.link(sun)

    def camera(name, loc, target, lens):
        c = bpy.data.objects.new(name, bpy.data.cameras.new(name))
        c.location = loc; c.data.lens = lens
        d = Vector(target) - Vector(loc)
        c.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        sc.collection.objects.link(c)
        return c
    side = camera('カメラ_横から', (0, -7.0, 1.2), (0, 0, 1.0), 50)
    camera('カメラ_ななめ前から', (3.4, -4.6, 1.9), (-0.1, 0, 0.95), 42)
    camera('カメラ_上から', (0, -0.01, 9.5), (0, 0, 0), 40)
    sc.camera = side

    try:
        import addon_utils
        addon_utils.enable('cycles')
        sc.render.engine = 'CYCLES'
        sc.cycles.samples = 24
        sc.cycles.use_denoising = True
    except Exception:
        pass
    sc.render.resolution_x, sc.render.resolution_y = 960, 540
    bpy.ops.wm.save_as_mainfile(filepath=OUT, compress=True)
    print('saved', OUT, ranges)


if __name__ == '__main__':
    build()
