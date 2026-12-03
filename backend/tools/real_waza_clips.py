"""本物の試合の動画から、技を見分ける学習・採点用の短い動画（CG と同じ形）を切り出す。

打突の印（strike_labels/<動画名>.json の marks: t・side・tech・cat）と骨格（frames/<動画名>.json）を使い、
1本の打突につき、打つ0.5秒前〜0.2秒後の8コマ（10コマ/秒）と、二人の枠を書き出す。
打った人は、印の側（L/R）と、そのコマの二人の腰の左右で決める。

    py -3 real_waza_clips.py <動画のフォルダ> <KENDO_WORK> <出力フォルダ>

出力: <出力フォルダ>/<動画名>_<番号>/00.jpg … 07.jpg と clip.json（cg_waza_clips.py と同じ項目。video を足す）
"""
import json
import os
import sys

import cv2

OFFSETS = [-0.5, -0.4, -0.3, -0.2, -0.1, 0.0, 0.1, 0.2]
PART = {'men': 'men', 'kote': 'kote', 'do': 'dou', 'dou': 'dou', 'tsuki': 'tsuki'}


def pose_box(p):
    pts = [(v['x'], v['y']) for v in p.values() if isinstance(v, dict) and v.get('visibility', 1) > 0.3]
    if len(pts) < 5:
        return None
    xs = [x for x, _ in pts]; ys = [y for _, y in pts]
    w, h = max(xs) - min(xs), max(ys) - min(ys)
    return [min(xs) - 0.15 * w, min(ys) - 0.25 * h, max(xs) + 0.15 * w, max(ys) + 0.05 * h]


def hip_x(p):
    hs = [p[k]['x'] for k in ('left_hip', 'right_hip') if p.get(k)]
    return sum(hs) / len(hs) if hs else None


def main():
    vdir, work, out = sys.argv[1:4]
    os.makedirs(out, exist_ok=True)
    n = 0
    for lf in sorted(os.listdir(os.path.join(work, 'strike_labels'))):
        L = json.load(open(os.path.join(work, 'strike_labels', lf), encoding='utf-8'))
        stem = os.path.splitext(L.get('frames_file') or lf)[0]
        vid = next((os.path.join(vdir, f) for f in os.listdir(vdir) if os.path.splitext(f)[0] == stem), None)
        fp = os.path.join(work, 'frames', stem + '.json')
        if not vid or not os.path.exists(fp):
            print('動画か骨格が無い:', stem); continue
        F = json.load(open(fp, encoding='utf-8')); fr = F['frames']; pfps = F.get('pose_fps', 10)
        cap = cv2.VideoCapture(vid); vfps = cap.get(cv2.CAP_PROP_FPS) or 30
        for k, m in enumerate(L.get('marks', [])):
            part = PART.get(m.get('tech'))
            if not part: continue
            i = int(round(m['t'] * pfps))
            if not (0 <= i < len(fr)): continue
            ps = fr[i].get('poses') or []
            if len(ps) < 2 or not ps[0] or not ps[1]: continue
            hx = [hip_x(ps[0]), hip_x(ps[1])]
            if None in hx: continue
            left = 0 if hx[0] < hx[1] else 1
            att = left if m['side'] == 'L' else 1 - left
            d = os.path.join(out, '%s_%03d' % (stem, k)); os.makedirs(d, exist_ok=True)
            boxes = []
            for j, off in enumerate(OFFSETS):
                cap.set(cv2.CAP_PROP_POS_FRAMES, int(round((m['t'] + off) * vfps)))
                ok, img = cap.read()
                if not ok: break
                cv2.imwrite(os.path.join(d, '%02d.jpg' % j), img, [cv2.IMWRITE_JPEG_QUALITY, 92])
                q = fr[min(len(fr) - 1, max(0, int(round((m['t'] + off) * pfps))))].get('poses') or [None, None]
                ba = pose_box(q[att]) if len(q) > att and q[att] else None
                bo = pose_box(q[1 - att]) if len(q) > 1 - att and q[1 - att] else None
                boxes.append({'attacker': ba, 'opponent': bo})
            if len(boxes) < len(OFFSETS): continue
            json.dump(dict(part=part, base=part, name=m.get('tech'), cat=m.get('cat'), chance=m.get('chance'), video=stem,
                           t=m['t'], contact_index=OFFSETS.index(0.0), offsets=OFFSETS, attacker_side=m['side'], boxes=boxes),
                      open(os.path.join(d, 'clip.json'), 'w', encoding='utf-8'), ensure_ascii=False)
            n += 1
        cap.release()
        print(stem, 'ok')
    print('切り出した打突', n)


if __name__ == '__main__':
    main()
