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
UPPER, FORE = 0.30, 0.31     # 肩→肘、肘→握りこぶしの中心（身長170cm。0.29/0.27 だと打つ瞬間に腕が伸び切らず、肘が曲がった
THIGH, SHIN = 0.44, 0.42
ANKLE_H = 0.08
FOOT_W = 0.11         # 足の左右の開き（半分）
HAND_GAP = 0.10       # 手元の中心から左右の手まで（柄を握る間隔の半分）
BOKUTO_LEN = 1.015
TSUKA = 0.24          # 柄の長さ
MONOUCHI = 0.58       # 鍔から物打ち（当てる所）まで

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
        self.keys = {}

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
            if b not in self.NO_LOC:
                for k in range(3): self.keys.setdefault((b, 'location', k), []).append((frame, loc[k]))
            for k in range(4): self.keys.setdefault((b, 'rotation_quaternion', k), []).append((frame, q[k]))
            if b.startswith('hakama'):
                self.keys.setdefault((b, 'scale', 1), []).append((frame, st))

    # 親の骨の先にいつも付いている骨は、位置のキーを打たない（ファイルを小さくする）
    NO_LOC = ('spine', 'head', 'forearm.L', 'forearm.R', 'shin.L', 'shin.R')

    def flush(self):
        """ためた姿勢を、まとめてキーにする（1コマずつ打つより桁違いに速い）"""
        curves = fcurve_maker(self.ob, self.name + '_動き')
        for (b, path, k), pts in self.keys.items():
            write_curve(curves('pose.bones["%s"].%s' % (b, path) if b else path, k, b or '人形ごと'), pts)
        self.keys = {}


def emissive(name, rgb, strength=2.0):
    m = material(name, rgb, 0.5)
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Emission Color'].default_value = (*rgb, 1)
    b.inputs['Emission Strength'].default_value = strength
    return m


def iter_fcurves(ob):
    """オブジェクトの F カーブ（Blender 4.4 以降の層つきアクションと、それより前の両方）"""
    act = ob.animation_data.action if ob.animation_data else None
    if not act: return []
    if hasattr(act, 'layers') and len(act.layers):
        return [fc for ly in act.layers for stp in ly.strips for bag in stp.channelbags for fc in bag.fcurves]
    return list(act.fcurves)


def fcurve_maker(ob, name):
    """そのオブジェクトの動き（アクション）に F カーブを足す関数を返す。Blender 4.4 以降と、それより前の両方に対応"""
    act = bpy.data.actions.new(name)
    ad = ob.animation_data_create()
    ad.action = act
    if hasattr(act, 'slots'):
        slot = act.slots.new(id_type='OBJECT', name=ob.name)
        ad.action_slot = slot
        strip = act.layers.new('動き').strips.new(type='KEYFRAME')
        bag = strip.channelbag(slot, ensure=True)
        def make(path, index, group=None):
            fc = bag.fcurves.new(path, index=index)
            if group:
                fc.group = bag.groups.get(group) or bag.groups.new(group)
            return fc
        return make
    return lambda path, index, group=None: act.fcurves.new(path, index=index, action_group=group or '')


def write_curve(fc, pts):
    fc.keyframe_points.add(len(pts))
    flat = [v for p in pts for v in p]
    fc.keyframe_points.foreach_set('co', flat)
    fc.update()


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


def figure_pose(fig, m, i, yaw, aim=None):
    """動きの数字（横から見た X,Z）の i コマ目を、3Dの骨の姿勢にする。
    yaw: 木刀を奥行き方向へ傾ける量（胴打ちで相手の右胴へ。−1〜1）
    aim: (当てる所, 重み)。打った瞬間に、物打ち（剣先から約20cm）が相手の打突部位に当たるよう木刀の向きを寄せる"""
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
    lim = (UPPER + FORE) * 0.995
    for _ in range(3):
        for s, sy, k in (('L', f, -1), ('R', -f, 1)):
            sh = sc + V((0, sy * SH_W, 0))
            hnd = g + u * (k * HAND_GAP)
            over = (hnd - sh).length - lim
            if over > 0: g = g - (hnd - sh).normalized() * over
    if aim is not None and aim[1] > 0:
        want = aim[0] - g
        if want.length > 0.2:
            u = u.slerp(want.normalized(), min(aim[1], 1.0)) if u.dot(want.normalized()) > -0.99 else u
            # 手元から当てる所までが物打ちの位置より遠ければ、手元を前へ出す（届かない分だけ。肩から届く範囲で）
            reach = HAND_GAP + 0.045 + (aim[2] if len(aim) > 2 else MONOUCHI)
            g = g + u * (max(want.length - reach, -0.15) * aim[1] * 0.6)
            for _ in range(2):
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
    lifts = (m.get('lift_front', [0] * (i + 1))[i], m.get('lift_back', [0] * (i + 1))[i])
    for (s, sy, fx), lift in zip((('R', -f, front), ('L', f, back)), lifts):
        hj = hip + V((0, sy * HIP_W, 0))
        an = V((fx, sy * FOOT_W, ANKLE_H + lift))
        kn, an = ik(hj, an, THIGH, SHIN, V((f, sy * 0.15, 0.2)))
        J['thigh.' + s] = (hj, kn - hj)
        J['shin.' + s] = (kn, an - kn)
        J['foot.' + s] = (V((an.x - f * 0.06, an.y, an.z - ANKLE_H + 0.03)), V((f, 0, 0)))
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


def target_on(J, f, part):
    """相手の姿勢 J（向き f）の、打突部位の表面の点"""
    V = Vector
    neck, hd = J['head']
    hip, sp = J['spine']
    if part == 'men':
        return neck + hd * (NECK + HEAD_R * 0.95)
    if part in ('men_r', 'men_l'):                       # 左右の面: こめかみのあたり（相手の右は −f の側）
        sy = -f if part == 'men_r' else f
        return neck + hd * (NECK + HEAD_R * 0.45) + V((0, sy * HEAD_R * 0.85, 0))
    if part == 'kote':                                   # 相手の右の小手（手首の少し手前）
        el, d = J['forearm.R']
        return el + d.normalized() * (FORE * 0.8) + V((0, 0, 0.035))
    if part in ('dou', 'dou_l'):                         # 右胴（自分から見て左）／逆胴（相手の左胴）
        sy = -f if part == 'dou' else f
        return hip + sp * 0.24 + V((f * 0.05, sy * 0.16, 0))
    return neck + hd * 0.03 + V((f * 0.07, 0, 0))         # 突き: のど


def tip_of(J):
    h, u = J['bokuto']
    return h + u.normalized() * (BOKUTO_LEN - TSUKA), h + u.normalized() * MONOUCHI


def blade_gap(J, p, detail=False):
    """木刀（鍔から剣先までの線）と点 p の距離。detail なら（距離, 剣先から当たる点までの長さ）"""
    h, u = J['bokuto']; u = u.normalized()
    L = BOKUTO_LEN - TSUKA
    t = max(0.0, min(L, (p - h).dot(u)))
    d = (h + u * t - p).length
    return (d, L - t) if detail else d


def center_of_mass(J):
    """体の重心（体重の割合はふつうの成人の値）"""
    pts = []
    hip, sp = J['spine']; neck, hd = J['head']
    pts.append((hip + sp * (SPINE * 0.45), 0.50))
    pts.append((neck + hd * NECK, 0.08))
    for s in ('L', 'R'):
        for b, L, w in (('upperarm.', UPPER, 0.028), ('forearm.', FORE, 0.022), ('thigh.', THIGH, 0.10), ('shin.', SHIN, 0.06)):
            h, d = J[b + s][0], J[b + s][1]
            pts.append((h + d.normalized() * L * 0.45, w))
    tot = sum(w for _, w in pts)
    return sum((p * w for p, w in pts), Vector()) / tot


def yaw_at(tech, role, i, fps):
    """胴打ちのとき、打つ前後だけ木刀を相手の右胴の側へ傾ける"""
    out = 0.0
    for st in tech.get('strikes', []):
        sign = {'dou': 1.0, 'dou_l': -1.0, 'men_r': 0.45, 'men_l': -0.45}.get(st['part'])
        if st['role'] != role or sign is None: continue
        dt = (i - st['frame']) / fps
        w = smoothstep((dt + 0.35) / 0.3) * (1 - smoothstep((dt - 0.25) / 0.4))
        if abs(w * sign) > abs(out): out = w * sign
    return out


# ---------------------------------------------------------------- 場面
def build():
    data = json.load(open(MOTION, encoding='utf-8'))
    fps = data['fps']
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    ntsc = abs(fps - 29.97) < 0.05
    sc.render.fps = 30
    sc.render.fps_base = 1.001 if ntsc else 1.0
    step = 1 if ntsc else 30 / fps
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
    obkeys = []          # 掛かり手の人形ごとの横ずれ（抜き胴・返し胴）
    gaps = []            # 二人の間合い（カメラを引く量に使う）
    marks = []           # 軌道・当たる所の印
    com = {kak: [], mot: []}
    metrics = []
    for tech in data['techniques']:
        n = len(tech['kakarite']['hip'])
        start = frame
        fr_of = lambda i: round(start + i * step)
        # 抜き胴・返し胴は、右ななめ前へ出て相手の左わきを抜ける。横からの動きには奥行きが無いので、
        # 二人が近づいた分だけ掛かり手を自分の右（＋Y）へずらす
        side = [0.42 * smoothstep((1.05 - abs(tech['kakarite']['hip'][i][0] - tech['motodachi']['hip'][i][0])) / 0.55)
                if tech.get('sidestep') else 0.0 for i in range(n)]
        # 胴は相手の右胴へ。相手の右は、自分の向き f と同じ符号の Y の側にある
        P = {kak: [figure_pose(kak, tech['kakarite'], i, 0.75 * kak.f * yaw_at(tech, 'kakarite', i, fps)) for i in range(n)],
             mot: [figure_pose(mot, tech['motodachi'], i, 0.75 * mot.f * yaw_at(tech, 'motodachi', i, fps)) for i in range(n)]}
        off = {kak: side, mot: [0.0] * n}
        # 打った瞬間の前後だけ、物打ちが相手の打突部位に当たるよう木刀の向きを寄せる
        for st in tech.get('strikes', []):
            att, opp = (kak, mot) if st['role'] == 'kakarite' else (mot, kak)
            m_att = tech[st['role']]
            c = min(st['frame'], n - 1); W = max(2, round(0.22 * fps))
            pdist = BOKUTO_LEN - TSUKA - 0.02 if st['part'] == 'tsuki' else MONOUCHI
            raw_gap = blade_gap(P[att][c], target_on(P[opp][c], opp.f, st['part']) + Vector((0, off[opp][c] - off[att][c], 0)))
            for i in range(max(0, c - W), min(n, c + W + 1)) if st.get('lands', True) else []:
                w = smoothstep(1 - abs(i - c) / W)
                # 寸前で止める打突（突き）は、元の演武で測った距離だけ手前をねらう
                tgt = target_on(P[opp][i], opp.f, st['part']) + Vector((opp.f * st.get('stop_m', 0.0), off[opp][i] - off[att][i], 0))
                yaw = 0.75 * att.f * yaw_at(tech, st['role'], i, fps)
                P[att][i] = figure_pose(att, m_att, i, yaw, aim=(tgt, w, pdist))
            # 剣先の通り道（打つ前0.8秒〜打った後0.2秒）と速さ
            lo, hi = max(0, c - round(0.8 * fps)), min(n - 1, c + round(0.2 * fps))
            tips = [tip_of(P[att][i])[0] + Vector((0, off[att][i], 0)) for i in range(lo, hi + 1)]
            sp = [(tips[k + 1] - tips[k]).length * fps for k in range(len(tips) - 1)]
            ci = c - lo
            kp = max(range(ci + 1), key=lambda k: sp[k]) if ci > 0 else 0
            peak = sp[kp] if ci > 0 else 0.0
            # 動き出し: いちばん速いコマからさかのぼって、剣先が 1m/秒 より遅くなったコマ
            k0 = kp
            while k0 > 0 and sp[k0 - 1] > 1.0: k0 -= 1
            tgt = target_on(P[opp][c], opp.f, st['part']) + Vector((0, off[opp][c], 0))
            gap_cm, from_tip = blade_gap(P[att][c], tgt - Vector((0, off[att][c], 0)), True)
            fa = tech[st['role']]['foot_front'][lo + k0]
            fo = tech['motodachi' if st['role'] == 'kakarite' else 'kakarite']['foot_front'][lo + k0]
            mt = {'tech': tech['id'], 'role': st['role'], 'part': st['part'], 'frame': fr_of(c),
                  'tip_peak_mps': round(peak, 1), 'move_sec': round((ci - k0) / fps, 2),
                  'maai_m': round(abs(fa - fo), 2), 'lands': st.get('lands', True),
                  'gap_cm_before': round(raw_gap * 100, 1), 'gap_cm': round(gap_cm * 100, 1), 'hit_from_tip_cm': round(from_tip * 100)}
            if st.get('note'): mt['note'] = st['note']
            metrics.append(mt)
            if not st.get('lands', True): tgt = None
            marks.append({'part': st['part'], 'role': st['role'], 'tips': tips, 'hit': tgt,
                          'show': fr_of(lo), 'contact': fr_of(c), 'hide': fr_of(min(n - 1, c + round(1.2 * fps)))})
        for i in range(n):
            fr = fr_of(i)
            kak.pose(fr, P[kak][i]); mot.pose(fr, P[mot][i])
            obkeys.append((fr, side[i]))
            gaps.append((fr, abs(tech['kakarite']['hip'][i][0] - tech['motodachi']['hip'][i][0]), 0))
            for fg in (kak, mot):
                cm = center_of_mass(P[fg][i]) + Vector((0, off[fg][i], 0))
                com[fg].append((fr, cm))
        end = fr_of(n - 1)
        sc.timeline_markers.new(tech['name'], frame=start)
        ranges.append({'id': tech['id'], 'name': tech['name'], 'start': start, 'end': end,
                       'strikes': [dict(st, frame=fr_of(st['frame'])) for st in tech.get('strikes', [])]})
        frame = end + (1 if data.get('continuous') else GAP)
    kak.keys[(None, 'location', 1)] = obkeys
    kak.flush(); mot.flush()

    # 解説の印（軌道・当たる所・重心）。まとめて隠せるよう1つのコレクションに入れる
    col = bpy.data.collections.new('解説（剣先の軌道・当たる所・重心）')
    sc.collection.children.link(col)
    PART_COLOR = {'men': (1.0, 0.45, 0.05), 'kote': (0.1, 0.75, 1.0), 'dou': (0.2, 0.9, 0.3), 'tsuki': (0.95, 0.2, 0.9)}
    glow = {k: emissive('印_' + k, c) for k, c in PART_COLOR.items()}

    def show_between(ob, a, b):
        for fr, h in ((1, True), (a, False), (b, True)):
            ob.hide_render = h; ob.hide_viewport = h
            ob.keyframe_insert('hide_render', frame=fr); ob.keyframe_insert('hide_viewport', frame=fr)
        for fc in iter_fcurves(ob):
            for kp in fc.keyframe_points: kp.interpolation = 'CONSTANT'

    for k, mk in enumerate(marks):
        cu = bpy.data.curves.new('軌道%d' % k, 'CURVE'); cu.dimensions = '3D'
        cu.bevel_depth = 0.007; cu.bevel_resolution = 2
        spl = cu.splines.new('POLY'); spl.points.add(len(mk['tips']) - 1)
        for p, v in zip(spl.points, mk['tips']): p.co = (v.x, v.y, v.z, 1)
        ob = bpy.data.objects.new('剣先の軌道_%s_%s_%d' % (mk['role'], mk['part'], k), cu)
        ob.data.materials.append(glow[mk['part'].split('_')[0]]); col.objects.link(ob)
        show_between(ob, mk['show'], mk['hide'])
        if mk['hit'] is None: continue
        bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=10, radius=0.035)
        bmesh.ops.translate(bm, vec=mk['hit'], verts=bm.verts)
        hit = new_mesh_obj('当たる所_%s_%d' % (mk['part'], k), bm, glow[mk['part'].split('_')[0]])
        sc.collection.objects.unlink(hit); col.objects.link(hit)
        show_between(hit, mk['contact'] - 1, mk['hide'])
    for fg, rgb in ((kak, (0.85, 0.05, 0.05)), (mot, (0.95, 0.95, 0.95))):
        bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=32, radius1=0.07, radius2=0.07, depth=0.006)
        disc = new_mesh_obj('重心_' + fg.name, bm, emissive('重心_' + fg.name, rgb, 1.5))
        sc.collection.objects.unlink(disc); col.objects.link(disc)
        mk_ = fcurve_maker(disc, '重心_' + fg.name + '_動き')
        for ax in (0, 1):
            write_curve(mk_('location', ax), [(fr, v[ax]) for fr, v in com[fg]])
        disc.location.z = 0.006
    sc['kihon_metrics'] = json.dumps(metrics, ensure_ascii=False)
    json.dump(metrics, open(os.path.splitext(OUT)[0] + '_metrics.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    for mt in metrics: print(mt)
    # アプリのお手本（extract_kihon_motion.py が作る *_template.json）に、測った数字を書き足す
    tpl_path = os.path.splitext(MOTION)[0] + '_template.json'
    if os.path.exists(tpl_path):
        tpl = json.load(open(tpl_path, encoding='utf-8'))
        by = {(m_['tech'], m_['part']): m_ for m_ in metrics if m_['role'] == 'kakarite'}
        for st in tpl['strikes']:
            m_ = by.get((st['kihon'], st['part']))
            if m_: st['metrics'] = {k: m_[k] for k in ('tip_peak_mps', 'move_sec', 'maai_m')}
        json.dump(tpl, open(tpl_path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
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

    # 二人が離れたら（九歩の間合い）カメラを引き、近づいたら寄る。急に動かないよう1秒ほどでならす
    pull = [max(1.0, (g + 2.4) / 4.3) for _, g, _ in gaps]
    w = int(sc.render.fps * 0.8)
    pull = [sum(pull[max(0, i - w):i + w + 1]) / len(pull[max(0, i - w):i + w + 1]) for i in range(len(pull))]

    def camera(name, loc, target, lens, follow=True):
        c = bpy.data.objects.new(name, bpy.data.cameras.new(name))
        c.location = loc; c.data.lens = lens
        d = Vector(target) - Vector(loc)
        c.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        sc.collection.objects.link(c)
        if follow:
            mk = fcurve_maker(c, name + '_動き')
            for k in range(3):
                write_curve(mk('location', k), [(fr, target[k] + (loc[k] - target[k]) * pl) for (fr, _, _), pl in zip(gaps, pull)])
        return c
    side = camera('カメラ_横から', (0, -7.0, 1.3), (0, 0, 1.15), 50)
    camera('カメラ_ななめ前から', (3.6, -5.0, 2.0), (-0.1, 0, 1.15), 40)
    camera('カメラ_上から', (0, -0.01, 9.5), (0, 0, 0), 40, follow=False)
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
