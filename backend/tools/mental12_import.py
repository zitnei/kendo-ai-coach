"""Googleフォーム「剣道メンタルセルフチェック」の回答を取り込む。

映像からは心の状態を測れない（面をつけていて視線が見えない）。12項目に
分けても、映像だけでは根拠のない点数が増えるだけになる。そこで、本人か
指導者に答えていただいた値を「事実」として扱い、映像から測れたことと
並べて出す。

フォームは質問群ごとに選択肢が違う（数字1〜5／4段階／5段階）。
列の位置ではなく**項目名**で対応づけるので、質問を足しても並べ替えても壊れない。

アプリの画面（アップロード → メンタルチェックリスト）からも同じ取り込みが
できる。こちらはまとめて処理したいときや、動作を確かめたいときに使う。

使い方:
    py -3 mental12_import.py <CSVファイル> [--name 選手名]

出力: <KENDO_WORK>/mental12/<選手名>.json
"""
import csv
import json
import os
import sys

sys.stdout.reconfigure(encoding='utf-8')

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'shinai'))
import paths  # noqa: E402

# CSVの見出しから項目を見つける言葉。フォームの行ラベルと合わせてある。
# matchAnalysis.ts の MENTAL12_DEF と同じ key を使う。
MATCH = [
    ('nintai', '忍耐力'), ('toso', '闘争心'), ('jitsugen', '自己実現意欲'),
    ('shori', '勝利意欲'), ('control', '自己コントロール力'), ('relax', 'リラックス力'),
    ('shuchu', '集中力'), ('jishin', '自信'), ('ketsudan', '決断力'),
    ('yosoku', '予測力'), ('handan', '判断力'), ('kyocho', '協調性'),
]

# 答えの言葉を 0〜100 に直す。質問群ごとに選択肢が違うので、言葉ごとに割り当てる。
ANSWER_SCORE = {
    '常にできる': 100, '時々できる': 67, 'あまりできない': 33, '全くできない': 0,
    '非常に高い': 100, '高い': 75, '普通': 50, '低い': 25, '非常に低い': 0,
    '非常に得意': 100, '得意': 75, 'どちらとも言えない': 50, '苦手': 25, '非常に苦手': 0,
}


def to_score(v):
    t = str(v or '').strip()
    if not t:
        return None
    if t in ANSWER_SCORE:
        return ANSWER_SCORE[t]
    try:
        x = float(t)
    except ValueError:
        return None
    return round((x - 1) / 4 * 100) if 1 <= x <= 5 else None


def find_col(header, word):
    for i, h in enumerate(header):
        if word in h:
            return i
    return None


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    if not args:
        print(__doc__)
        return
    path = args[0]
    forced = sys.argv[sys.argv.index('--name') + 1] if '--name' in sys.argv else None
    if not os.path.exists(path):
        print('CSVが見つかりません:', path)
        return

    with open(path, encoding='utf-8-sig', newline='') as fh:
        rows = list(csv.reader(fh))
    if len(rows) < 2:
        print('回答がありません')
        return
    header, body = rows[0], rows[1:]

    cols = {}
    for key, word in MATCH:
        i = find_col(header, word)
        if i is not None:
            cols[key] = i
    if not cols:
        print('項目名（忍耐力・闘争心…）を含む列が見つかりません。')
        print('フォームの回答をCSVで書き出したものか確認してください。')
        return
    missing = [w for k, w in MATCH if k not in cols]
    if missing:
        print('※ 見つからなかった項目: %s' % ' / '.join(missing))

    name_col = next((i for i, h in enumerate(header)
                     if '名前' in h or '選手名' in h or '氏名' in h), None)
    note_col = find_col(header, '課題')

    out_dir = os.path.join(paths.WORK, 'mental12')
    os.makedirs(out_dir, exist_ok=True)
    for n, r in enumerate(body):
        name = forced or (r[name_col].strip() if name_col is not None and name_col < len(r) else '')
        name = name or ('回答%d' % (n + 1))
        values = {}
        for key, _w in MATCH:
            i = cols.get(key)
            if i is None or i >= len(r):
                continue
            v = to_score(r[i])
            if v is not None:
                values[key] = v
        data = {'values': values}
        if note_col is not None and note_col < len(r) and r[note_col].strip():
            data['note'] = r[note_col].strip()
        p = os.path.join(out_dir, name + '.json')
        with open(p, 'w', encoding='utf-8') as fh:
            json.dump(data, fh, ensure_ascii=False, indent=1)
        print('\n%s → %s  （12項目のうち %d 項目）' % (name, p, len(values)))
        for key, word in MATCH:
            v = values.get(key)
            print('  %-12s %s' % (word, '—' if v is None else '%3d 点' % v))
        if data.get('note'):
            print('  自由記述: %s' % data['note'])
    print('\n%d 人ぶん書き出しました。' % len(body))
    print('映像からも推定できるのは 集中力・決断力・予測力・判断力 の4つです。')
    print('答えと推定が食い違ったら、それ自体が指導の手がかりになります。')


if __name__ == '__main__':
    main()
