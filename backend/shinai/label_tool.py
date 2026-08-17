"""実映像の竹刀に、剣先だけをクリックして印を付ける道具。

手元の位置は骨格（手首）から分かっているので、教えていただくのは剣先だけ。
1コマ1クリックで済む。

窓は肩〜腰の9倍で切り出す。本番の判定は5.5倍だが、それでは竹刀が枠から
はみ出して全体が見えず、人が正誤を判断できない（実際に判断できなかった）。
印付けは「人が確実に分かる」ことを優先し、学習時に5.5倍へ換算する。

相手選手の手元も薄く表示する。竹刀が2本交差する場面で「どちらが自分の
竹刀か」を取り違えないため。

使い方:
    py -3 label_tool.py           （印付け.bat からも起動できる）

    左クリック … 剣先（竹刀の先端）を1回
                 → 自動で次のコマへ
    s キー … この画は飛ばす（見えない・交差して分からない）
    u キー … 直前のクリックを取り消す
    b キー … 1つ前のコマに戻ってやり直す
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

VIEW = 900          # 表示の大きさ
WIN_MULT = 9.0      # 切り出す窓（肩〜腰の何倍か）。竹刀の全体が入る広さ
TARGET = int(os.environ.get('KENDO_LABEL_TARGET', '100'))


def build_worklist():
    """印を付けるコマを選ぶ。動画全体に散らし、実測の骨格だけを使う。"""
    frames = json.load(open(FRAMES, encoding='utf-8'))['frames']
    cands = []
    for fi, f in enumerate(frames):
        ps = f.get('poses') or [None, None]
        st = f.get('status') or []
        for pi in range(2):
            if not (ps[pi] if pi < len(ps) else None):
                continue
            if (st[pi] if pi < len(st) else '') != 'tracked':
                continue          # 補間は位置が推測なので印付けに向かない
            cands.append((fi, pi))
    if not cands:
        return []
    step = max(1, len(cands) // TARGET)
    return cands[::step][:TARGET]


def load_labels():
    if os.path.exists(LABELS):
        with open(LABELS, encoding='utf-8') as fh:
            return json.load(fh)
    return {"video": VIDEO, "window_mult": WIN_MULT, "items": {}}


def save_labels(data):
    os.makedirs(os.path.dirname(LABELS), exist_ok=True)
    with open(LABELS, 'w', encoding='utf-8') as fh:
        json.dump(data, fh, ensure_ascii=False, indent=1)


def main():
    if not os.path.exists(VIDEO):
        print('動画が見つかりません:', VIDEO)
        return
    if not os.path.exists(FRAMES):
        print('骨格データがありません:', FRAMES)
        print('先に backend/tools/gen_det_match.py と try_track.py を実行してください')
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

    done = len(items)
    print('全 %d コマ / 済 %d コマ' % (len(work), done))
    print('剣先を1回クリックしてください。 s=飛ばす  u=取消  b=戻る  q=保存して終了')
    print('迷ったら s で飛ばしてください（間違った印は害になります）')

    click = []
    win = 'shinai label  -  click the TIP of the shinai'
    cv2.namedWindow(win, cv2.WINDOW_AUTOSIZE)

    def on_mouse(ev, x, y, flags, param):
        if ev == cv2.EVENT_LBUTTONDOWN and not click:
            click.append((x, y))

    cv2.setMouseCallback(win, on_mouse)

    i = 0
    while i < len(work):
        fi, pi = work[i]
        key_id = '%d_%d' % (fi, pi)
        if key_id in items:
            i += 1
            continue

        poses = frames[fi].get('poses') or [None, None]
        pose = poses[pi]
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

        wsz = scale * WIN_MULT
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
        k = wsz / VIEW

        def to_view(px, py):
            return int(round((px - x0) / k)), int(round((py - y0) / k))

        hv = to_view(hx, hy)
        # 相手の手元（竹刀の取り違え防止）
        other = poses[1 - pi] if len(poses) > 1 else None
        ov = None
        if other:
            oh, _ = I.hand_and_scale(other, W, H)
            if oh:
                ov = to_view(oh[0], oh[1])

        click.clear()
        while True:
            vis = view.copy()
            if ov and 0 <= ov[0] < VIEW and 0 <= ov[1] < VIEW:
                cv2.circle(vis, ov, 9, (150, 150, 150), 2)
                cv2.putText(vis, 'other', (ov[0] + 11, ov[1] - 7),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.45, (150, 150, 150), 1)
            cv2.circle(vis, hv, 13, (0, 165, 255), 2)
            cv2.line(vis, (hv[0] - 20, hv[1]), (hv[0] - 7, hv[1]), (0, 165, 255), 2)
            cv2.line(vis, (hv[0] + 7, hv[1]), (hv[0] + 20, hv[1]), (0, 165, 255), 2)
            cv2.putText(vis, 'THIS hand', (hv[0] + 16, hv[1] + 20),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 165, 255), 1)

            if click:
                cv2.line(vis, hv, click[0], (0, 0, 255), 2)
                cv2.circle(vis, click[0], 7, (255, 255, 255), -1)
                cv2.circle(vis, click[0], 7, (0, 0, 255), 2)

            cv2.rectangle(vis, (0, 0), (VIEW, 32), (0, 0, 0), -1)
            cv2.putText(vis, '%d/%d   %.1fs  P%d   click the TIP   [s]skip [u]undo [b]back [q]quit'
                        % (i + 1, len(work), fi / 10.0, pi + 1),
                        (8, 22), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 1)
            cv2.imshow(win, vis)
            kk = cv2.waitKey(20) & 0xFF

            if click:
                tx = click[0][0] * k + x0
                ty = click[0][1] * k + y0
                items[key_id] = {
                    "visible": True,
                    "time": fi / 10.0,
                    "player": pi,
                    "tip": [tx, ty],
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
            if kk == ord('u'):
                click.clear()
            if kk == ord('b'):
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
                report(items)
                return

    cap.release()
    cv2.destroyAllWindows()
    report(items)


def report(items):
    n = len(items)
    vis = sum(1 for x in items.values() if x.get('visible'))
    print('\n印付け済み %d コマ（うち剣先を記録 %d コマ / 飛ばした %d コマ）'
          % (n, vis, n - vis))
    print('保存先: %s' % LABELS)
    if vis:
        rs = [np.hypot(x['tip'][0] - x['hand'][0], x['tip'][1] - x['hand'][1]) / x['scale']
              for x in items.values() if x.get('visible')]
        print('記録された竹刀の長さ（肩〜腰の何倍）: 中央 %.2f / 範囲 %.2f〜%.2f'
              % (np.median(rs), min(rs), max(rs)))


if __name__ == '__main__':
    main()
