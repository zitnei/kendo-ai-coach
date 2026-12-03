"""お手本動画の技（kihon_waza.blend の基本1〜9、掛かり手と元立ちの打突すべて）を、技を見分ける学習用の短い動画として大量に描く。
動きは動画のまま変えない。見た目・カメラ・試合場だけを毎回変える。

1本の打突につき、打つ0.5秒前〜0.2秒後の8コマ（10コマ/秒）を、毎回ちがう見た目で描く:
    カメラ（向き・高さ・距離・焦点距離）、明るさ、道着・防具・床・壁の色、振りのぶれ、
    審判（旗を持った人）・観客・壁の幕など、試合場らしい「ほかの人や物」
答え（clip.json）: 部位（men/men_r/men_l/kote/dou/dou_l/tsuki）、打ち方、打った人の画面の左右、
    コマごとの二人の枠（画面の割合 x0,y0,x1,y1）、当たった瞬間のコマ番号。
画質の荒さ（縮小・圧縮）は、学習のときに毎回変えて足す（描き直さなくてよいように）。

    CG_NEG=4 python cg_waza_clips.py <出力> …   打突ではない場面（見つける学習の「打突ではない」側）
    CG_BLEND=<作った打突の.blend> python cg_waza_clips.py <出力フォルダ> [1本の打突を描く回数=2] [始めの番号=0]
"""
import json
import math
import os
import random
import sys

import bpy
import bmesh
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [a for a in sys.argv[1:] if not a.startswith('-')]
OUT = argv[0] if argv else os.path.join(HERE, 'cg_waza_clips')
REPEAT = int(argv[1]) if len(argv) > 1 else 2
START = int(argv[2]) if len(argv) > 2 else 0
NEG = int(os.environ.get('CG_NEG', '0'))      # >0: 打突ではない場面を、技の動画1本につきこの数ずつ描く（part='none'）
sys.argv = [sys.argv[0]]
import cg_shinai_data as CG  # noqa: E402
import cg_kihon_video as CV  # noqa: E402

OFFSETS = [-0.5, -0.4, -0.3, -0.2, -0.1, 0.0, 0.1, 0.2]      # 打った瞬間からの秒
BONES = ['hips', 'spine', 'head', 'upperarm.L', 'forearm.L', 'upperarm.R', 'forearm.R', 'thigh.L', 'shin.L', 'thigh.R', 'shin.R']


def flat_mat(name, rgb):
    return CG.mat(name, rgb, 0.8)


def person_prop(name, loc, suit, shirt, flags=False):
    """審判や観客の簡単な人影（胴・頭・脚、旗）"""
    obs = []
    def tube(n, p0, p1, r, m):
        o = CG.BK.tube(n, Vector(p0), Vector(p1), r, r * 0.9, m); obs.append(o); return o
    x, y = loc
    tube(name + '脚', (x, y, 0.0), (x, y, 0.85), 0.13, suit)
    tube(name + '胴', (x, y, 0.85), (x, y, 1.45), 0.19, suit)
    tube(name + '襟', (x, y - 0.01, 1.3), (x, y - 0.01, 1.45), 0.08, shirt)
    obs.append(CG.BK.ball(name + '頭', Vector((x, y, 1.6)), 0.11, CG.BK.material(name + '肌', (0.55, 0.4, 0.32), 0.6)))
    if flags:
        for k, (dx, col) in enumerate(((-0.28, (0.8, 0.05, 0.05)), (0.28, (0.92, 0.92, 0.92)))):
            up = random.random() < 0.3
            p1 = (x + dx * (1.6 if up else 1.0), y, 1.9 if up else 0.75)
            tube(name + '旗竿%d' % k, (x + dx * 0.7, y, 1.05), p1, 0.012, suit)
            bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=0.13)
            o = bpy.data.objects.new(name + '旗%d' % k, bpy.data.meshes.new(name + '旗%d' % k)); bm.to_mesh(o.data); bm.free()
            bpy.context.scene.collection.objects.link(o); o.location = Vector(p1) + Vector((0, 0, -0.1)); o.rotation_euler = (math.radians(90), 0, 0)
            o.data.materials.append(flat_mat(name + '旗色%d' % k, col)); obs.append(o)
    return obs


def build_venue(sc):
    """毎回作り直す: 審判2〜3人、観客、壁の幕。返り値は消すための一覧"""
    obs = []
    suit = flat_mat('審判服', random.choice([(0.05, 0.05, 0.08), (0.12, 0.12, 0.14), (0.04, 0.06, 0.15)]))
    shirt = flat_mat('シャツ', (0.9, 0.9, 0.9))
    for k in range(random.randint(0, 3)):
        a = random.uniform(0, 2 * math.pi); r = random.uniform(3.0, 5.0)
        obs += person_prop('審判%d' % k, (r * math.cos(a), r * math.sin(a)), suit, shirt, flags=True)
    for k in range(random.randint(0, 14)):                # 観客（場外の遠く）
        a = random.uniform(0, 2 * math.pi); r = random.uniform(6.5, 11)
        m = flat_mat('観客%d' % k, tuple(random.uniform(0.05, 0.8) for _ in range(3)))
        obs += person_prop('観客%d' % k, (r * math.cos(a), r * math.sin(a)), m, m)
    for k in range(random.randint(0, 6)):                 # 幕・看板
        bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=1)
        o = bpy.data.objects.new('幕%d' % k, bpy.data.meshes.new('幕%d' % k)); bm.to_mesh(o.data); bm.free()
        sc.collection.objects.link(o)
        a = random.uniform(0, 2 * math.pi); r = random.uniform(8, 13)
        o.location = (r * math.cos(a), r * math.sin(a), random.uniform(1.5, 3.5))
        o.rotation_euler = (math.radians(90), 0, a + math.pi / 2)
        o.scale = (random.uniform(0.8, 3), random.uniform(0.4, 1.2), 1)
        o.data.materials.append(flat_mat('幕色%d' % k, tuple(random.uniform(0.1, 0.95) for _ in range(3)))); obs.append(o)
    return obs


def box_of(sc, cam, F):
    """人形の骨と、竹刀の先を画面に写した枠（画面の割合）。頭の上と足もとに少し余裕"""
    rig = F['rig']
    pts = []
    for b in BONES:
        pb = rig.pose.bones[b]
        for co in (pb.head, pb.tail):
            pts.append(world_to_camera_view(sc, cam, rig.matrix_world @ co))
    xs = [p.x for p in pts]; ys = [1 - p.y for p in pts]
    w, h = max(xs) - min(xs), max(ys) - min(ys)
    return [round(min(xs) - 0.15 * w, 4), round(min(ys) - 0.12 * h, 4), round(max(xs) + 0.15 * w, 4), round(max(ys) + 0.05 * h, 4)]


def cat_of(seg, st):
    """仕掛け・応じ・引き（動画の技の名前と、打った人から）"""
    if st['role'] != 'kakarite' or st['part'] == 'none': return 'shikake'
    if '引き' in seg['name'] and st['part'].startswith('dou'): return 'hiki'
    if any(k in seg['name'] for k in ('抜き', 'すり上げ', '返し', '打ち落とし')): return 'oji'
    return 'shikake'


def main():
    sc, cam, sun, fill, figs = CG.setup()
    floor, wall, fm, wm = CV.add_room(sc)
    sc.render.film_transparent = False
    sc.render.resolution_x, sc.render.resolution_y = CV.W, CV.H
    sc.render.image_settings.file_format = 'JPEG'; sc.render.image_settings.color_mode = 'RGB'
    sc.render.image_settings.quality = 90
    sc.cycles.samples = 4
    ranges = CV.strike_list(sc)
    fps_src = sc.render.fps / sc.render.fps_base
    # 動画の技そのまま: 掛かり手・元立ちの打突を全部（打った人を答えにする）
    items = [(seg, st) for seg in ranges for st in seg['strikes']]
    if NEG:
        # 打突ではない場面: 構え・攻め・振りかぶり・つばぜり・打った後など。どの打突からも 0.35秒以上はなれた時刻
        rng = random.Random(START + 99)
        items = []
        for seg in ranges:
            hits = [s['frame'] for s in seg['strikes']]
            cand = [f for f in range(seg['start'] + 20, seg['end'] - 10) if all(abs(f - h) > 0.35 * fps_src for h in hits)]
            for _ in range(NEG):
                f = rng.choice(cand)
                items.append((seg, dict(frame=f, part='none', role=rng.choice(['kakarite', 'motodachi']))))
    n = 0
    for rep in range(REPEAT):
        for ri, (seg, st) in enumerate(items):
            cid = START + rep * len(items) + ri
            d = os.path.join(OUT, 'c%06d' % cid)
            if os.path.exists(os.path.join(d, 'clip.json')):
                continue
            random.seed(cid * 7919 + 13)
            os.makedirs(d, exist_ok=True)
            venue = build_venue(sc)
            CG.randomize_look(figs, sun, fill, sc)
            CG._tint([(fm.node_tree.nodes['Principled BSDF'].inputs['Base Color'], (0.6, 0.45, 0.3, 1))], random.uniform(0.5, 1.4),
                     (random.uniform(0.8, 1.2), random.uniform(0.8, 1.2), random.uniform(0.8, 1.2)))
            v = random.uniform(0.3, 1.0)
            wm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (v * random.uniform(0.8, 1.1), v, v * random.uniform(0.8, 1.2), 1)
            info = CV.place(cam, wall, sc, figs, {'start': max(seg['start'], st['frame'] - 30), 'end': min(seg['end'], st['frame'] + 15), 'strikes': [st]})
            sc.render.motion_blur_shutter = random.choice([0.0, 0.25, 0.5, 0.8])
            bpy.context.view_layer.update()
            frames, boxes = [], []
            for k, off in enumerate(OFFSETS):
                fr = st['frame'] + off * fps_src
                sc.frame_set(int(fr), subframe=fr - int(fr))
                sc.render.filepath = os.path.join(d, '%02d.jpg' % k)
                bpy.ops.render.render(write_still=True)
                boxes.append({name: box_of(sc, cam, F) for name, F in figs.items()})
            sc.frame_set(st['frame'])
            an, on = ('掛かり手', '元立ち') if st['role'] == 'kakarite' else ('元立ち', '掛かり手')
            K, M = figs[an], figs[on]
            left = CV.screen_x(sc, cam, CG.world_of(K['arm'], 'spine', 0)) < CV.screen_x(sc, cam, CG.world_of(M['arm'], 'spine', 0))
            json.dump(dict(part=st['part'], base=st['part'].split('_')[0], name=seg['name'], tech=seg['id'], contact_index=OFFSETS.index(0.0),
                           cat=cat_of(seg, st), offsets=OFFSETS, attacker=an, attacker_side='L' if left else 'R',
                           boxes=[{'attacker': b[an], 'opponent': b[on]} for b in boxes],
                           camera=info, shutter=sc.render.motion_blur_shutter),
                      open(os.path.join(d, 'clip.json'), 'w', encoding='utf-8'), ensure_ascii=False)
            for o in venue:
                bpy.data.objects.remove(o)
            n += 1
            print('c%06d %s %s %s' % (cid, seg['name'], st['role'], st['part']), flush=True)
    print('できた', n)


if __name__ == '__main__':
    main()
