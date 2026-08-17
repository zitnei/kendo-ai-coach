"""モデルが「竹刀を検出できた」と言ったコマだけを、目視検品用に書き出す。

狙いは検出率ではなく「出したものが正しいか」。指導者に見せる以上、
描いた線が竹刀に乗っていないコマが1つでもあれば信用を失う。
検出できたコマを1枚ずつ確かめ、誤りを出す条件が分かれば関門を締める。

竹刀の全体が見えないと正誤を判断できないので、判定は本番と同じ5.5倍の窓で
行い、表示だけ9倍に広げる。
"""
import json, math, os, sys
import cv2
import numpy as np

sys.stdout.reconfigure(encoding='utf-8')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import infer_shinai as I
import label_tool as L

import paths

OUT = os.path.join(paths.WORK, 'shinai', 'hits')
VIEW = 840
SHOW_MULT = 9.0        # 表示だけ広げる（判定は detect() の5.5倍のまま）


def main():
    os.makedirs(OUT, exist_ok=True)
    frames = json.load(open(L.FRAMES, encoding='utf-8'))['frames']
    cap = cv2.VideoCapture(L.VIDEO)
    vfps = cap.get(cv2.CAP_PROP_FPS) or 30
    W = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    H = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))

    times = [t / 2 for t in range(6, 200)]
    hits = []
    for t in times:
        fi = int(t * 10)
        if fi >= len(frames):
            break
        ps = frames[fi].get('poses') or [None, None]
        if not any(ps):
            continue
        cap.set(cv2.CAP_PROP_POS_FRAMES, int(round(fi / 10.0 * vfps)))
        ok, img = cap.read()
        if not ok:
            continue
        for pi in range(2):
            pose = ps[pi] if pi < len(ps) else None
            if not pose:
                continue
            s = I.detect(img, pose, W, H)
            if s is None:
                continue

            # 表示用に広い窓で切り出す（判定は上の detect() で済んでいる）
            _, scale = I.hand_and_scale(pose, W, H)
            wsz = scale * SHOW_MULT
            hx, hy = s['grip']
            x0, y0 = int(round(hx - wsz / 2)), int(round(hy - wsz / 2))
            x1, y1 = x0 + int(round(wsz)), y0 + int(round(wsz))
            pl, pt = max(0, -x0), max(0, -y0)
            pr, pb = max(0, x1 - W), max(0, y1 - H)
            sub = img[max(0, y0):min(H, y1), max(0, x0):min(W, x1)]
            if sub.size == 0:
                continue
            if pl or pt or pr or pb:
                sub = cv2.copyMakeBorder(sub, pt, pb, pl, pr, cv2.BORDER_REPLICATE)
            k = wsz / VIEW
            vis = cv2.resize(sub, (VIEW, VIEW), interpolation=cv2.INTER_CUBIC)

            def to_view(p):
                return (int(round((p[0] - x0) / k)), int(round((p[1] - y0) / k)))

            g = to_view(s['grip'])
            tip = to_view(s['tip'])
            # 本番と同じ判定窓（5.5倍）の範囲を薄く示す。枠外に竹刀が出ていれば
            # それが取れない原因だと分かる
            half = int(round((scale * 5.5 / 2) / k))
            cv2.rectangle(vis, (g[0] - half, g[1] - half), (g[0] + half, g[1] + half),
                          (90, 90, 90), 1)
            # モデルが出した竹刀
            cv2.line(vis, g, tip, (0, 0, 255), 3)
            cv2.circle(vis, tip, 8, (255, 255, 255), -1)
            cv2.circle(vis, tip, 8, (0, 0, 255), 2)
            cv2.circle(vis, g, 10, (0, 165, 255), 2)

            cv2.rectangle(vis, (0, 0), (VIEW, 30), (0, 0, 0), -1)
            cv2.putText(vis, '%.1fs P%d  len=%.2f x(shoulder-hip)  px=%d'
                        % (t, pi + 1, s['length'] / scale, s['pixels']),
                        (8, 21), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (255, 255, 255), 1)

            name = 'hit_%03d_f%d_p%d.png' % (len(hits), fi, pi)
            cv2.imencode('.png', vis)[1].tofile(os.path.join(OUT, name))
            hits.append({"file": name, "time": t, "player": pi,
                         "length_ratio": round(s['length'] / scale, 2),
                         "pixels": s['pixels'], "angle": round(s['angle'], 1)})
    cap.release()
    with open(os.path.join(OUT, 'hits.json'), 'w', encoding='utf-8') as fh:
        json.dump(hits, fh, ensure_ascii=False, indent=1)
    print('検出できた %d コマを書き出しました: %s' % (len(hits), OUT))
    print('（オレンジ=手元 / 赤線=モデルの竹刀 / 白丸=剣先 / 灰枠=判定に使った5.5倍の窓）')


if __name__ == '__main__':
    main()
