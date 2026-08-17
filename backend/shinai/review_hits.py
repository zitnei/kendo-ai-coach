"""モデルが出した竹刀を1枚ずつ見て、○×を付ける。

狙いは「表示するものは100%正しい」状態にすること。そのためには、まず
今どれだけ誤っているかを知り、誤りが出る条件を見つけて関門で弾く必要がある。

    py -3 review_hits.py

    o / ← 正しい（線が竹刀に乗っていて、剣先もほぼ合っている）
    k     おしい（向きは合っているが剣先がずれている）
    x / → 誤り（竹刀でない場所に線がある／別人の竹刀）
    u     1つ前に戻ってやり直す
    q     保存して終了（途中でやめてOK。次回は続きから）

赤線=モデルの竹刀 / 白丸=モデルの剣先 / オレンジ丸=手元 / 灰枠=判定に使った窓
"""
import json, os, sys
import cv2

sys.stdout.reconfigure(encoding='utf-8')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import paths

HITS = os.path.join(paths.WORK, 'shinai', 'hits')
VERDICTS = os.path.join(HITS, 'verdicts.json')


def main():
    idx_path = os.path.join(HITS, 'hits.json')
    if not os.path.exists(idx_path):
        print('先に verify_hits.py を実行してください')
        return
    hits = json.load(open(idx_path, encoding='utf-8'))
    verdicts = {}
    if os.path.exists(VERDICTS):
        verdicts = json.load(open(VERDICTS, encoding='utf-8'))

    win = 'review  [o]correct  [k]tip-off  [x]wrong  [u]undo  [q]quit'
    cv2.namedWindow(win, cv2.WINDOW_AUTOSIZE)

    i = 0
    while i < len(hits):
        h = hits[i]
        if h['file'] in verdicts:
            i += 1
            continue
        img = cv2.imdecode(
            __import__('numpy').fromfile(os.path.join(HITS, h['file']), dtype='uint8'), 1)
        if img is None:
            i += 1
            continue
        vis = img.copy()
        cv2.rectangle(vis, (0, vis.shape[0] - 30), (vis.shape[1], vis.shape[0]), (0, 0, 0), -1)
        cv2.putText(vis, '%d/%d   [o]correct  [k]tip-off  [x]wrong  [u]undo  [q]quit'
                    % (i + 1, len(hits)), (8, vis.shape[0] - 9),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.55, (255, 255, 255), 1)
        cv2.imshow(win, vis)

        while True:
            kk = cv2.waitKey(30) & 0xFF
            if kk in (ord('o'), 81):
                verdicts[h['file']] = 'correct'
            elif kk == ord('k'):
                verdicts[h['file']] = 'tip_off'
            elif kk in (ord('x'), 83):
                verdicts[h['file']] = 'wrong'
            elif kk == ord('u'):
                j = i - 1
                while j >= 0:
                    if hits[j]['file'] in verdicts:
                        del verdicts[hits[j]['file']]
                        i = j
                        break
                    j -= 1
                break
            elif kk == ord('q'):
                json.dump(verdicts, open(VERDICTS, 'w', encoding='utf-8'),
                          ensure_ascii=False, indent=1)
                cv2.destroyAllWindows()
                report(hits, verdicts)
                return
            else:
                continue
            json.dump(verdicts, open(VERDICTS, 'w', encoding='utf-8'),
                      ensure_ascii=False, indent=1)
            if verdicts.get(h['file']):
                i += 1
            break

    cv2.destroyAllWindows()
    report(hits, verdicts)


def report(hits, verdicts):
    n = len(verdicts)
    if not n:
        print('まだ何も付いていません')
        return
    c = sum(1 for v in verdicts.values() if v == 'correct')
    k = sum(1 for v in verdicts.values() if v == 'tip_off')
    x = sum(1 for v in verdicts.values() if v == 'wrong')
    print('\n見た %d コマ' % n)
    print('  正しい        %3d (%.0f%%)' % (c, c / n * 100))
    print('  剣先がずれる   %3d (%.0f%%)' % (k, k / n * 100))
    print('  誤り          %3d (%.0f%%)' % (x, x / n * 100))
    print('\n表示してよい水準（誤り0%%）にはあと %d コマ分の誤りを消す必要がある' % x)
    print('判定は %s に保存されています' % VERDICTS)

    # 誤ったコマに共通する特徴を探す（関門を締める手がかり）
    by = {v: [] for v in ('correct', 'tip_off', 'wrong')}
    for h in hits:
        v = verdicts.get(h['file'])
        if v:
            by[v].append(h)
    print('\n特徴の比較（関門を締める手がかり）')
    for v, rows in by.items():
        if not rows:
            continue
        import statistics as st
        print('  %-8s n=%2d  長さ中央 %.2f  画素中央 %3.0f'
              % (v, len(rows),
                 st.median([r['length_ratio'] for r in rows]),
                 st.median([r['pixels'] for r in rows])))


if __name__ == '__main__':
    main()
