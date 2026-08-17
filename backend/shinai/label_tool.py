"""実映像の竹刀に、剣先だけをクリックして印を付ける道具。

手元の位置は骨格（手首）から分かっているので、教えていただくのは剣先だけ。
1コマに選手が2人写っていれば、そのまま続けて2人分クリックできる。

切り出しは2人がまとめて入る広さにする。本番の判定は肩〜腰の5.5倍の窓だが、
それでは竹刀が枠からはみ出して全体が見えず、人が正誤を判断できない
（実際に判断できなかった）。印付けは「人が確実に分かる」ことを優先し、
学習時に本番の窓へ換算する。

使い方:
    py -3 label_tool.py           （印付け.bat からも起動できる）

    左クリック … 今光っている選手（オレンジ）の剣先を1回
                 → 2人目に切り替わる → もう1回クリック → 次のコマへ
    s キー … 今の選手を飛ばす（見えない・交差して分からない）
    u キー … 直前のクリックを取り消す
    b キー … 1つ前に戻ってやり直す
    q キー … 保存して終了（次回は続きから）

迷ったら s で飛ばすこと。間違った印は、印が無いことより害になる。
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

VIEW = 980           # 表示の大きさ
MARGIN_MULT = 4.5    # 手元から外側にどれだけ広げるか（肩〜腰の何倍）。竹刀が収まる広さ
TARGET = int(os.environ.get('KENDO_LABEL_TARGET', '60'))   # 印を付けるコマ数


def build_worklist():
    """印を付けるコマを選ぶ。動画全体に散らし、実測の骨格だけを使う。

    戻り値は [(フレーム番号, [選手番号...]), ...]。
    2人とも取れているコマを優先する（1コマで2人分の印が取れて効率がよく、
    竹刀が交差する場面でも両者を見比べて判断できるため）。
    足りなければ1人だけのコマで補う。
    """
    frames = json.load(open(FRAMES, encoding='utf-8'))['frames']
    both, single = [], []
    for fi, f in enumerate(frames):
        ps = f.get('poses') or [None, None]
        st = f.get('status') or []
        players = [pi for pi in range(2)
                   if (ps[pi] if pi < len(ps) else None)
                   and (st[pi] if pi < len(st) else '') == 'tracked']
        if len(players) == 2:
            both.append((fi, players))
        elif players:
            single.append((fi, players))

    def spread(lst, n):
        """動画全体に散らして n 件選ぶ（似た場面ばかりにしない）。"""
        if not lst or n <= 0:
            return []
        step = max(1, len(lst) // n)
        return lst[::step][:n]

    picked = spread(both, TARGET)
    if len(picked) < TARGET:
        picked += spread(single, TARGET - len(picked))
        picked.sort(key=lambda x: x[0])
    return picked


def load_labels():
    if os.path.exists(LABELS):
        with open(LABELS, encoding='utf-8') as fh:
            return json.load(fh)
    return {"video": VIDEO, "items": {}}


def save_labels(data):
    os.makedirs(os.path.dirname(LABELS), exist_ok=True)
    with open(LABELS, 'w', encoding='utf-8') as fh:
        json.dump(data, fh, ensure_ascii=False, indent=1)


def crop_box(hands, scales, W, H):
    """写っている選手全員と、その竹刀が収まる切り出し範囲（正方形）を返す。"""
    xs = [h[0] for h in hands]
    ys = [h[1] for h in hands]
    m = max(scales) * MARGIN_MULT
    x0, x1 = min(xs) - m, max(xs) + m
    y0, y1 = min(ys) - m, max(ys) + m
    side = max(x1 - x0, y1 - y0)
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    return int(round(cx - side / 2)), int(round(cy - side / 2)), int(round(side))


def main():
    if not os.path.exists(VIDEO):
        print('動画が見つかりません:', VIDEO)
        return
    if not os.path.exists(FRAMES):
        print('骨格データがありません:', FRAMES)
        return

    work = build_worklist()
    if not work:
        print('印を付けられるコマがありません')
        return

    data = load_labels()
    items = data['items']
    frames = json.load(open(FRAMES, encoding='utf-8'))['frames']
    cap = cv2.VideoCapture(VIDEO)
    vfps = cap.get(cv2.CAP_PROP_FPS) or 30
    W = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    H = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))

    total_marks = sum(len(p) for _, p in work)
    print('全 %d コマ（のべ %d 人分）/ 済 %d 人分' % (len(work), total_marks, len(items)))
    print('オレンジで光っている選手の剣先をクリック → 2人目に切り替わります')
    print('s=飛ばす  u=取消  b=戻る  q=保存して終了')
    print('迷ったら s で飛ばしてください（間違った印は害になります）')

    click = []
    win = 'shinai label  -  click the TIP of the highlighted player'
    cv2.namedWindow(win, cv2.WINDOW_AUTOSIZE)

    def on_mouse(ev, x, y, flags, param):
        if ev == cv2.EVENT_LBUTTONDOWN and not click:
            click.append((x, y))

    cv2.setMouseCallback(win, on_mouse)

    COLORS = [(60, 220, 60), (255, 200, 0)]     # 選手①=緑 / 選手②=シアン寄り

    i = 0
    while i < len(work):
        fi, players = work[i]
        todo = [pi for pi in players if ('%d_%d' % (fi, pi)) not in items]
        if not todo:
            i += 1
            continue

        poses = frames[fi].get('poses') or [None, None]
        info = {}
        for pi in players:
            hand, scale = I.hand_and_scale(poses[pi], W, H)
            if hand is None or scale is None:
                items['%d_%d' % (fi, pi)] = {"visible": False, "reason": "hand_not_visible"}
            else:
                info[pi] = (hand, scale)
        todo = [pi for pi in todo if pi in info]
        if not todo:
            save_labels(data)
            i += 1
            continue

        cap.set(cv2.CAP_PROP_POS_FRAMES, int(round(fi / 10.0 * vfps)))
        ok, img = cap.read()
        if not ok:
            i += 1
            continue

        bx, by, side = crop_box([info[p][0] for p in info],
                                [info[p][1] for p in info], W, H)
        pl, pt = max(0, -bx), max(0, -by)
        pr, pb = max(0, bx + side - W), max(0, by + side - H)
        sub = img[max(0, by):min(H, by + side), max(0, bx):min(W, bx + side)]
        if sub.size == 0:
            i += 1
            continue
        if pl or pt or pr or pb:
            sub = cv2.copyMakeBorder(sub, pt, pb, pl, pr, cv2.BORDER_REPLICATE)
        view = cv2.resize(sub, (VIEW, VIEW), interpolation=cv2.INTER_CUBIC)
        k = side / VIEW

        def to_view(px, py):
            return int(round((px - bx) / k)), int(round((py - by) / k))

        back = False
        for pi in list(todo):
            click.clear()
            while True:
                vis = view.copy()
                # 全員の手元を出す。今の対象はオレンジで大きく、他は小さく灰色
                for q in info:
                    hv = to_view(*info[q][0])
                    if q == pi:
                        cv2.circle(vis, hv, 15, (0, 165, 255), 3)
                        cv2.line(vis, (hv[0] - 24, hv[1]), (hv[0] - 8, hv[1]), (0, 165, 255), 2)
                        cv2.line(vis, (hv[0] + 8, hv[1]), (hv[0] + 24, hv[1]), (0, 165, 255), 2)
                        cv2.putText(vis, 'P%d  <- THIS' % (q + 1), (hv[0] + 18, hv[1] + 24),
                                    cv2.FONT_HERSHEY_SIMPLEX, 0.55, (0, 165, 255), 2)
                    else:
                        cv2.circle(vis, hv, 9, (150, 150, 150), 2)
                        cv2.putText(vis, 'P%d' % (q + 1), (hv[0] + 11, hv[1] - 8),
                                    cv2.FONT_HERSHEY_SIMPLEX, 0.45, (150, 150, 150), 1)
                # このコマで既に付けた印を残して見せる（2人目を付けるときの参考になる）
                for q in info:
                    it = items.get('%d_%d' % (fi, q))
                    if it and it.get('visible'):
                        hv = to_view(*info[q][0])
                        tv = to_view(*it['tip'])
                        cv2.line(vis, hv, tv, COLORS[q % 2], 2)
                        cv2.circle(vis, tv, 6, (255, 255, 255), -1)
                        cv2.circle(vis, tv, 6, COLORS[q % 2], 2)

                if click:
                    hv = to_view(*info[pi][0])
                    cv2.line(vis, hv, click[0], (0, 0, 255), 2)
                    cv2.circle(vis, click[0], 8, (255, 255, 255), -1)
                    cv2.circle(vis, click[0], 8, (0, 0, 255), 2)

                cv2.rectangle(vis, (0, 0), (VIEW, 32), (0, 0, 0), -1)
                cv2.putText(vis, '%d/%d  %.1fs   click TIP of P%d   [s]skip [u]undo [b]back [q]quit'
                            % (i + 1, len(work), fi / 10.0, pi + 1),
                            (8, 22), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 1)
                cv2.imshow(win, vis)
                kk = cv2.waitKey(20) & 0xFF

                if click:
                    tx, ty = click[0][0] * k + bx, click[0][1] * k + by
                    items['%d_%d' % (fi, pi)] = {
                        "visible": True, "time": fi / 10.0, "player": pi,
                        "tip": [tx, ty], "hand": list(info[pi][0]), "scale": info[pi][1],
                    }
                    save_labels(data)
                    break
                if kk == ord('s'):
                    items['%d_%d' % (fi, pi)] = {"visible": False, "reason": "not_visible",
                                                 "time": fi / 10.0, "player": pi}
                    save_labels(data)
                    break
                if kk == ord('u'):
                    click.clear()
                if kk == ord('b'):
                    j = i - 1
                    while j >= 0:
                        keys = ['%d_%d' % (work[j][0], q) for q in work[j][1]]
                        if any(kk2 in items for kk2 in keys):
                            for kk2 in keys:
                                items.pop(kk2, None)
                            save_labels(data)
                            i = j
                            break
                        j -= 1
                    back = True
                    break
                if kk == ord('q'):
                    cap.release()
                    cv2.destroyAllWindows()
                    report(items)
                    return
            if back:
                break
        if not back:
            i += 1

    cap.release()
    cv2.destroyAllWindows()
    report(items)


def report(items):
    n = len(items)
    vis = sum(1 for x in items.values() if x.get('visible'))
    print('\n印付け済み %d 人分（うち剣先を記録 %d / 飛ばした %d）' % (n, vis, n - vis))
    print('保存先: %s' % LABELS)
    if vis:
        rs = [np.hypot(x['tip'][0] - x['hand'][0], x['tip'][1] - x['hand'][1]) / x['scale']
              for x in items.values() if x.get('visible')]
        print('記録された竹刀の長さ（肩〜腰の何倍）: 中央 %.2f / 範囲 %.2f〜%.2f'
              % (np.median(rs), min(rs), max(rs)))


if __name__ == '__main__':
    main()
