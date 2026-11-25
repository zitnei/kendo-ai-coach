"""打突のまわりだけを短い動画（クリップ）として大量に描く。技（面・小手・胴・突き）の見分けを学ぶため。

cg_kihon_video.py は演武の全部を描くので、1回で打突が18本しか増えない。ここでは打つ1.2秒前〜0.6秒後だけを
（10コマ/秒で約18コマ）描き、1クリップごとに次を変える:
    どの打突か（面・小手・胴・突きが同じくらいになるよう選ぶ）、カメラ（向き・高さ・距離・焦点距離）、
    明るさ、道着や防具・床や壁の色、振りのぶれ、速さ（0.7〜1.4倍。コマを間引く間隔を変える）
左右の反転は、骨格を取るときに絵を反転して作る（描き直さない）。

    python cg_kihon_clips.py <出力フォルダ> [クリップの数=200] [始めの番号=0]

出力: <出力フォルダ>/clip<番号>/frames/*.jpg と strikes.json（アプリの打突の印と同じ形）
"""
import json
import os
import random
import sys

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [a for a in sys.argv[1:] if not a.startswith('-')]
OUT = argv[0] if argv else os.path.join(HERE, 'cg_kihon_clips')
N = int(argv[1]) if len(argv) > 1 else 200
START = int(argv[2]) if len(argv) > 2 else 0
sys.argv = [sys.argv[0]]
import cg_shinai_data as CG  # noqa: E402
import cg_kihon_video as CV  # noqa: E402

FPS_OUT = 10
PRE, POST = 1.2, 0.6                  # 打つ前・後（秒、出す動画の上での長さ）


def main():
    sc, cam, sun, fill, figs = CG.setup()
    floor, wall, fm, wm = CV.add_room(sc)
    sc.render.film_transparent = False
    sc.render.resolution_x, sc.render.resolution_y = CV.W, CV.H
    sc.render.image_settings.file_format = 'JPEG'; sc.render.image_settings.color_mode = 'RGB'
    sc.render.image_settings.quality = 88
    sc.cycles.samples = 4
    ranges = CV.strike_list(sc)
    strikes = [(seg, st) for seg in ranges for st in seg.get('strikes', [])]
    by_part = {}
    for seg, st in strikes:
        by_part.setdefault(st['part'], []).append((seg, st))
    base = sc.render.fps / sc.render.fps_base / FPS_OUT          # 元の動き（約30コマ/秒）で何コマおきに描くか
    for c in range(START, START + N):
        random.seed(9000 + c)
        part = random.choice(sorted(by_part))                    # 部位を同じくらいに
        seg, st = random.choice(by_part[part])
        speed = random.uniform(0.7, 1.4)                          # 1より大きい＝速い打ち
        step = base * speed
        d = os.path.join(OUT, 'clip%05d' % c)
        if os.path.exists(os.path.join(d, 'strikes.json')):
            continue
        os.makedirs(os.path.join(d, 'frames'), exist_ok=True)
        CG.randomize_look(figs, sun, fill, sc)
        CG._tint([(fm.node_tree.nodes['Principled BSDF'].inputs['Base Color'], (0.6, 0.45, 0.3, 1))], random.uniform(0.5, 1.4),
                 (random.uniform(0.8, 1.2), random.uniform(0.8, 1.2), random.uniform(0.8, 1.2)))
        v = random.uniform(0.3, 1.0)
        wm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (v * random.uniform(0.8, 1.1), v, v * random.uniform(0.8, 1.2), 1)
        info = CV.place(cam, wall, sc, figs, {'start': max(seg['start'], st['frame'] - 40), 'end': min(seg['end'], st['frame'] + 20), 'strikes': [st]})
        sc.render.motion_blur_shutter = random.choice([0.0, 0.25, 0.5, 0.8])
        bpy.context.view_layer.update()
        n_pre, n_post = round(PRE * FPS_OUT), round(POST * FPS_OUT)
        src = [st['frame'] + (k * step) for k in range(-n_pre, n_post + 1)]
        src = [f for f in src if seg['start'] <= f <= seg['end']]
        for k, f in enumerate(src):
            sc.frame_set(int(f), subframe=f - int(f))
            sc.render.filepath = os.path.join(d, 'frames', '%04d.jpg' % k)
            bpy.ops.render.render(write_still=True)
        # このクリップに入る打突（応じ技では、相手の打突もほぼ同じ時に入る）
        marks = []
        for st2 in seg.get('strikes', []):
            if not (src[0] <= st2['frame'] <= src[-1]): continue
            k = min(range(len(src)), key=lambda j: abs(src[j] - st2['frame']))
            sc.frame_set(st2['frame'])
            me = figs['掛かり手' if st2['role'] == 'kakarite' else '元立ち']['arm']
            op = figs['元立ち' if st2['role'] == 'kakarite' else '掛かり手']['arm']
            left = CV.screen_x(sc, cam, CG.world_of(me, 'spine', 0)) < CV.screen_x(sc, cam, CG.world_of(op, 'spine', 0))
            marks.append(dict(t=round(k / FPS_OUT, 3), frame=k, side='L' if left else 'R', tech=st2['part'], role=st2['role'],
                              kihon=seg['id'], lands=st2.get('lands', True)))
        info.update(kihon=seg['id'], part=part, speed=round(speed, 2), shutter=sc.render.motion_blur_shutter)
        json.dump(dict(version=1, kind='strikes', video_name='clip%05d' % c, frames_file='clip%05d.json' % c, pose_fps=FPS_OUT,
                       marks=marks, reviewed=[[0, len(src) / FPS_OUT]], camera=info, labeler='CG（答えは動きのデータから）'),
                  open(os.path.join(d, 'strikes.json'), 'w', encoding='utf-8'), ensure_ascii=False)
        print('clip%05d %s %s 速さ%.2f %dコマ' % (c, seg['id'], part, speed, len(src)), flush=True)


if __name__ == '__main__':
    main()
