"""基本技（基本1〜9）を、見本の剣士の見た目（防具と竹刀）で「動画」として描く。打突の瞬間と部位の答えつき。

cg_shinai_data.py と同じ人形（kendoka_ref.blend の見た目を kendoka_rig.py で動きの人形に着せたもの）を使い、
技ごとにカメラ（向き・高さ・距離・焦点距離）、明るさ、道着や防具の色、床と壁の色、振りのぶれを変える。
カメラは技の間は動かさない（本物の動画と同じく、三脚で撮った形）。

    python cg_kihon_video.py <出力フォルダ> [回数=1] [始めの番号=0] [コマ/秒=10]

出力（回数ごとに <出力フォルダ>/pass<番号>/）:
    frames/<コマ番号>.jpg     描いたコマ（640×360）
    strikes.json               打突の答え（アプリの打突の印と同じ形: marks の t・side・tech・role）
                                side（画面の左右）は、その瞬間に打った人が画面のどちら側にいたかで決める
    cameras.json               技ごとのカメラ
骨格は backend/tools/blender/ の外の道具（YOLO の骨格推定）で、本物の動画と同じように取る。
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
OUT = argv[0] if argv else os.path.join(HERE, 'cg_kihon_video')
PASSES = int(argv[1]) if len(argv) > 1 else 1
START = int(argv[2]) if len(argv) > 2 else 0
FPS = float(argv[3]) if len(argv) > 3 else 10.0
sys.argv = [sys.argv[0]]                       # cg_shinai_data が引数を読まないように
import cg_shinai_data as CG  # noqa: E402

W, H = 640, 360


def add_room(sc):
    """床と奥の壁（色は技ごとに変える）"""
    bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=30)
    floor = bpy.data.objects.new('床', bpy.data.meshes.new('床')); bm.to_mesh(floor.data); bm.free()
    sc.collection.objects.link(floor)
    fm = CG.mat('床', (0.6, 0.45, 0.3), 0.35); floor.data.materials.append(fm)
    bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=30)
    wall = bpy.data.objects.new('壁', bpy.data.meshes.new('壁')); bm.to_mesh(wall.data); bm.free()
    sc.collection.objects.link(wall)
    wall.rotation_euler = (math.radians(90), 0, 0)
    wm = CG.mat('壁', (0.8, 0.8, 0.8), 0.8); wall.data.materials.append(wm)
    return floor, wall, fm, wm


def strike_list(sc):
    ranges = json.loads(sc.get('kihon_ranges', '[]'))
    return ranges


def place(cam, wall, sc, figs, seg):
    """打つ瞬間のまわりで二人が入るようにカメラを置く（遠い間合いのときは、はみ出すこともある）"""
    a, b = (figs[n]['arm'] for n in CG.FIGS)
    pts = []
    hot = [st['frame'] for st in seg.get('strikes', [])] or [(seg['start'] + seg['end']) // 2]
    for h in hot:                                     # 打つ瞬間の前後1.5秒で二人が収まるように
        for fr in range(max(seg['start'], h - 45), min(seg['end'], h + 45) + 1, 9):
            sc.frame_set(fr)
            pts += [CG.world_of(a, 'spine', 0), CG.world_of(b, 'spine', 0)]
    lo = Vector([min(p[i] for p in pts) for i in range(3)]); hi = Vector([max(p[i] for p in pts) for i in range(3)])
    mid = (lo + hi) / 2; span = max(hi.x - lo.x, 1.0) + 1.6               # 竹刀の分の余裕
    side = random.choice([1, -1])                                        # 手前（−Y）か奥（+Y）から
    az = math.radians(90 * side + random.gauss(0, 25))
    el = math.radians(random.uniform(2, 25))
    cam.data.lens = random.uniform(30, 70)
    # 横幅に二人が収まる距離（画面の幅の 55〜85%）
    fill = random.uniform(0.55, 0.85)
    dist = cam.data.lens / 36 * span / fill
    d = Vector((math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el)))
    target = Vector((mid.x, mid.y, 0.95 + random.uniform(-0.1, 0.15)))
    cam.location = target + d * dist
    cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
    wall.location = (0, -side * random.uniform(4, 9), 0)                 # カメラと反対側の奥に壁
    return dict(az=round(math.degrees(az), 1), el=round(math.degrees(el), 1), lens=round(cam.data.lens, 1), dist=round(dist, 2))


def screen_x(sc, cam, co):
    return world_to_camera_view(sc, cam, co).x


def main():
    import cv2
    sc, cam, sun, fill, figs = CG.setup()
    floor, wall, fm, wm = add_room(sc)
    sc.render.film_transparent = False
    sc.render.resolution_x, sc.render.resolution_y = W, H
    sc.render.image_settings.file_format = 'JPEG'; sc.render.image_settings.color_mode = 'RGB'
    sc.render.image_settings.quality = 88
    sc.cycles.samples = 4
    ranges = strike_list(sc)
    step = max(1, round(sc.render.fps / sc.render.fps_base / FPS))
    for p in range(START, START + PASSES):
        random.seed(5000 + p)
        d = os.path.join(OUT, 'pass%02d' % p); os.makedirs(os.path.join(d, 'frames'), exist_ok=True)
        marks, cams = [], []
        k = 0
        for seg in ranges:
            CG.randomize_look(figs, sun, fill, sc)
            CG._tint([(fm.node_tree.nodes['Principled BSDF'].inputs['Base Color'], (0.6, 0.45, 0.3, 1))], random.uniform(0.5, 1.4),
                     (random.uniform(0.8, 1.2), random.uniform(0.8, 1.2), random.uniform(0.8, 1.2)))
            v = random.uniform(0.3, 1.0)
            wm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (v * random.uniform(0.8, 1.1), v, v * random.uniform(0.8, 1.2), 1)
            info = place(cam, wall, sc, figs, seg)
            bpy.context.view_layer.update()
            info.update(tech=seg['id'], from_frame=k)
            sc.render.motion_blur_shutter = random.choice([0.0, 0.25, 0.5, 0.8])
            info['shutter'] = sc.render.motion_blur_shutter
            seg_frames = list(range(seg['start'], seg['end'] + 1, step))
            if os.environ.get('CG_TEST'):                  # 試し: 打つ瞬間のまわりだけ
                hot = [st['frame'] for st in seg.get('strikes', [])][:1]
                seg_frames = [f for f in seg_frames if any(abs(f - h) <= step for h in hot)] or seg_frames[:1]
            for fr in seg_frames:
                path = os.path.join(d, 'frames', '%06d.jpg' % k)
                if not os.path.exists(path):           # 途中で止まっても、描き終えたコマは飛ばして続きから
                    sc.frame_set(fr)
                    sc.render.filepath = path
                    bpy.ops.render.render(write_still=True)
                k += 1
            for st in seg.get('strikes', []):
                # 打った瞬間に一番近い描いたコマ
                i = min(range(len(seg_frames)), key=lambda j: abs(seg_frames[j] - st['frame']))
                sc.frame_set(st['frame'])
                me = figs['掛かり手' if st['role'] == 'kakarite' else '元立ち']['arm']
                op = figs['元立ち' if st['role'] == 'kakarite' else '掛かり手']['arm']
                left = screen_x(sc, cam, CG.world_of(me, 'spine', 0)) < screen_x(sc, cam, CG.world_of(op, 'spine', 0))
                marks.append(dict(t=round((info['from_frame'] + i) / FPS, 3), frame=info['from_frame'] + i, side='L' if left else 'R',
                                  tech=st['part'], role=st['role'], kihon=seg['id'], lands=st.get('lands', True)))
            cams.append(info)
            print('pass%02d %s: %dコマ  カメラ %s' % (p, seg['id'], len(seg_frames), info), flush=True)
        label = dict(version=1, kind='strikes', video_name='cg_pass%02d' % p, frames_file='cg_pass%02d.json' % p,
                     pose_fps=FPS, marks=marks, reviewed=[[0, k / FPS]], labeler='CG（答えは動きのデータから）')
        json.dump(label, open(os.path.join(d, 'strikes.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
        json.dump(cams, open(os.path.join(d, 'cameras.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
        print('pass%02d できた: %dコマ・打突 %d' % (p, k, len(marks)), flush=True)


if __name__ == '__main__':
    main()
