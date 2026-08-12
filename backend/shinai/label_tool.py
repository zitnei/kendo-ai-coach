"""実映像の竹刀に、マウスで印を付ける道具。

モデルが見るのと同じ切り出しを大きく表示し、竹刀の「手元」と「剣先」を
2回クリックするだけ。付けた印は本物の正解として、
  ・剣先が本当にずれているのかの判定（check_real.py）
  ・実データでの微調整（finetune_shinai.py）
の両方に使う。

使い方:
    py -3 label_tool.py

    左クリック1回目 … 竹刀の手元（つばの少し後ろ、握っているあたり）
    左クリック2回目 … 剣先（竹刀の先端）
                       2点入れると自動で次のコマへ進む
    s キー … この画は飛ばす（竹刀が見えない・判断できない）
    u キー … 直前のクリックを取り消す
    b キー … 1つ前のコマに戻ってやり直す
    q キー … 保存して終了（途中で終わってもOK。次回は続きから）

印は1コマごとに自動保存されるので、途中で閉じても失われない。
"""
import json, os, sys
import cv2
import numpy as np

sys.stdout.reconfigure(encoding='utf-8')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import infer_shinai as I

import paths

VIDEO = (paths.videos() or [''])[0]
FRAMES = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'try_frames.json')
LABELS = os.path.join(paths.MODEL_DIR, 'real_labels.json')

VIEW = 840          # 表示する大きさ（クリックしやすいよう拡大する）
TARGET = 80         # 目標の印付け数


def build_worklist():
    """印を付けるコマを選ぶ。動画全体に散らし、実測の骨格を優先する。"""
    frames = json.load(open(FRAMES, encoding='utf-8'))['frames']
    cands = []
    for fi, f in enumerate(frames):
        ps = f.get('poses') or [None, None]
        st = f.get('status') or []
        for pi in range(2):
            p = ps[pi] if pi < len(ps) else None
            if not p:
                continue
            s = st[pi] if pi < len(st) else 'unknown'
            if s != 'tracked':          # 補間は位置が推測なので印付けに向かない
                continue
            cands.append((fi, pi))
    if not cands:
        return []
    # 全体に均等に散らす（似た場面ばかりにしない）
    step = max(1, len(cands) // TARGET)
    return cands[::step][:TARGET]


def load_labels():
    if os.path.exists(LABELS):
        with open(LABELS, encoding='utf-8') as fh:
            return json.load(fh)
    return {"video": VIDEO, "items": {}}


def save_labels(data):
    os.makedirs(os.path.dirname(LABELS), exist_ok=True)
    with open(LABELS, 'w', encoding='utf-8') as fh:
        json.dump(data, fh, ensure_ascii=False, indent=1)


def main():
    if not os.path.exists(VIDEO):
        print('動画が見つかりません:', VIDEO)
        return
    work = build_worklist()
    if not work:
        print('印を付けられるコマがありません（try_frames.json を確認）')
        return

    data = load_labels()
    items = data['items']
    cap = cv2.VideoCapture(VIDEO)
    vfps = cap.get(cv2.CAP_PROP_FPS) or 30
    W = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    H = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    frames = json.load(open(FRAMES, encoding='utf-8'))['frames']

    done = sum(1 for k in items)
    print('全 %d コマ / 済 %d コマ' % (len(work), done))
    print('手元 → 剣先 の順に2回クリック。s=飛ばす  u=取消  b=戻る  q=保存して終了')

    clicks = []
    win = 'shinai label  (click: grip -> tip)'
    cv2.namedWindow(win, cv2.WINDOW_AUTOSIZE)

    def on_mouse(ev, x, y, flags, param):
        if ev == cv2.EVENT_LBUTTONDOWN and len(clicks) < 2:
            clicks.append((x, y))

    cv2.setMouseCallback(win, on_mouse)

    i = 0
    while i < len(work):
        fi, pi = work[i]
        key_id = '%d_%d' % (fi, pi)
        if key_id in items:          # 済みは飛ばす（やり直したいときは b で戻る）
            i += 1
            continue

        pose = (frames[fi].get('poses') or [None, None])[pi]
        hand, scale = I.hand_and_scale(pose, W, H)
        if hand is None or scale is None:
            items[key_id] = {"visible": False, "reason": "hand_not_visible"}
            i += 1
            continue

        cap.set(cv2.CAP_PROP_POS_FRAMES, int(round(fi / 10.0 * vfps)))
        ok, img = cap.read()
        if not ok:
            i += 1
            continue

        # detect() と完全に同じ切り出し（モデルが見ているのと同じ範囲）
        wsz = scale * 5.5
        hx, hy = hand
        x0, y0 = int(round(hx - wsz / 2)), int(round(hy - wsz / 2))
        x1, y1 = x0 + int(round(wsz)), y0 + int(round(wsz))
        pl, pt = max(0, -x0), max(0, -y0)
        pr, pb = max(0, x1 - W), max(0, y1 - H)
        sub = img[max(0, y0):min(H, y1), max(0, x0):min(W, x1)]
        if sub.size == 0:
            i += 1
            continue
        if pl or pt or pr or pb:
            sub = cv2.copyMakeBorder(sub, pt, pb, pl, pr, cv2.BORDER_REPLICATE)
        view = cv2.resize(sub, (VIEW, VIEW), interpolation=cv2.INTER_CUBIC)
        k = wsz / VIEW                      # 表示座標 → 元画像座標

        clicks.clear()
        while True:
            vis = view.copy()
            # 手の位置を示す（この選手の竹刀を選ぶ目印）
            hvx, hvy = int((hx - x0) / k), int((hy - y0) / k)
            cv2.circle(vis, (hvx, hvy), 10, (0, 200, 255), 2)
            cv2.putText(vis, 'hand', (hvx + 12, hvy - 8),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 200, 255), 1)
            for ci, (cx, cy) in enumerate(clicks):
                col = (0, 255, 0) if ci == 0 else (0, 0, 255)
                cv2.circle(vis, (cx, cy), 6, col, -1)
                cv2.putText(vis, 'grip' if ci == 0 else 'tip', (cx + 8, cy),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.6, col, 2)
            if len(clicks) == 2:
                cv2.line(vis, clicks[0], clicks[1], (0, 255, 255), 2)
            hint = 'click GRIP' if len(clicks) == 0 else ('click TIP' if len(clicks) == 1 else 'OK -> next')
            cv2.rectangle(vis, (0, 0), (VIEW, 34), (0, 0, 0), -1)
            cv2.putText(vis, '%d/%d  P%d  %.1fs   %s   [s]skip [u]undo [b]back [q]quit'
                        % (i + 1, len(work), pi + 1, fi / 10.0, hint),
                        (8, 23), cv2.FONT_HERSHEY_SIMPLEX, 0.52, (255, 255, 255), 1)
            cv2.imshow(win, vis)
            kk = cv2.waitKey(20) & 0xFF

            if len(clicks) == 2:
                g, t = clicks
                items[key_id] = {
                    "visible": True,
                    "time": fi / 10.0,
                    "player": pi,
                    "grip": [g[0] * k + x0, g[1] * k + y0],
                    "tip": [t[0] * k + x0, t[1] * k + y0],
                    "hand": [hx, hy],
                    "scale": scale,
                }
                save_labels(data)
                i += 1
                break
            if kk == ord('s'):
                items[key_id] = {"visible": False, "reason": "not_visible",
                                 "time": fi / 10.0, "player": pi}
                save_labels(data)
                i += 1
                break
            if kk == ord('u') and clicks:
                clicks.pop()
            if kk == ord('b'):
                # 1つ前の「済み」を消して戻る
                j = i - 1
                while j >= 0:
                    kid = '%d_%d' % (work[j][0], work[j][1])
                    if kid in items:
                        del items[kid]
                        save_labels(data)
                        i = j
                        break
                    j -= 1
                break
            if kk == ord('q'):
                cap.release()
                cv2.destroyAllWindows()
                n_vis = sum(1 for v in items.values() if v.get('visible'))
                print('保存しました: %s' % LABELS)
                print('印付け済み %d コマ（うち竹刀が見えた %d コマ）' % (len(items), n_vis))
                return

    cap.release()
    cv2.destroyAllWindows()
    n_vis = sum(1 for v in items.values() if v.get('visible'))
    print('全部終わりました: %s' % LABELS)
    print('印付け済み %d コマ（うち竹刀が見えた %d コマ）' % (len(items), n_vis))


if __name__ == '__main__':
    main()
