"""「骨格を直す」（/label/fix）の準備を、動画フォルダの全部の動画にまとめてする。

    py -3 prepare_fix.py              KENDO_VIDEOS の動画を全部
    py -3 prepare_fix.py 動画.mp4 …   指定した動画だけ

動画ごとに:
    1. AIが見つけた全員（det/<動画名>.pkl）を作る。すでにあれば飛ばす（時間がかかるのはここだけ）
    2. 候補（candidates/<動画名>.json）を書き出す

終わったら、ブラウザの /label/fix で「動画」と「candidates/<動画名>.json」を読み込んで直す。
直して書き出した <動画名>.json は fixed/ に入れる → 骨格を覚えさせる.bat
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'shinai'))
try:
    sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    pass

import paths  # noqa: E402


def main():
    videos = [a for a in sys.argv[1:] if not a.startswith('--')] or paths.videos()
    if not videos:
        print('動画が見つかりません（KENDO_VIDEOS を確認してください）:', paths.VIDEO_DIR)
        return 1
    fixed_dir = os.path.join(paths.WORK, 'fixed')
    os.makedirs(fixed_dir, exist_ok=True)
    done = {os.path.splitext(f)[0] for f in os.listdir(fixed_dir) if f.endswith('.json')}

    import analyze_videos as A
    import export_candidates as E
    M = None
    todo = []
    print('動画 %d 本\n' % len(videos))
    for i, v in enumerate(videos):
        stem = os.path.splitext(os.path.basename(v))[0]
        print('[%d/%d] %s' % (i + 1, len(videos), stem))
        if stem in done:
            print('  もう直してあります（fixed/ にある）')
            continue
        try:
            if not os.path.exists(A.det_path(v)):
                if M is None:
                    import main as M  # 重いので、要るときだけ読む
                A.detect(v, M)
            else:
                print('  検出結果はもうあります')
            E.export(stem)
            todo.append(stem)
        except Exception as e:
            print('  ！ 失敗:', e)
    print('\n直す動画: %d 本（もう直してある動画: %d 本）' % (len(todo), len(done)))
    print('候補の置き場所: %s' % os.path.join(paths.WORK, 'candidates'))
    print('直して書き出した骨格の置き場所: %s' % fixed_dir)
    return 0


if __name__ == '__main__':
    sys.exit(main())
