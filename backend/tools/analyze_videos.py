"""動画をまとめて解析し、動画ごとに骨格ファイルを書き出す。

gen_det_match.py（検出）と try_track.py（追跡）を1本にまとめたもの。
違いは出力先で、こちらは**動画ごとに別のファイル**に書く。

    <KENDO_WORK>/frames/<動画名>.json

try_track.py は行き先が `try_frames.json` 1つしか無く、別の動画を解析すると
前の結果を上書きしてしまう。上書きしたまま採点すると、別動画の骨格に印を
当てて「精度0%」という誤った結果が出る（実際にやらかした）。

使い方:
    py -3 analyze_videos.py                 KENDO_VIDEOS の中の動画を全部
    py -3 analyze_videos.py <動画> [<動画>…] 指定したものだけ
    py -3 analyze_videos.py --skip-done      すでに骨格があるものは飛ばす
    py -3 analyze_videos.py --stats          解析はせず、できている骨格の取得率だけ出す
    py -3 analyze_videos.py --targets [動画] 人がクリックして決めた2人だけを追う
    py -3 analyze_videos.py --court [動画]   試合場の外にいる人を除いてから追跡する
    py -3 analyze_videos.py --size [動画]    選手とかけ離れた大きさの人を除いてから追跡する
    py -3 analyze_videos.py --static [動画]  ずっと同じ場所にいる人（観客）を除いてから追跡する

--size は pick_players.py でクリックした選手の大きさを基準にする。
人が印を付けた141件で調べたところ、体の大きさ（胴体長）が

    審判 平均0.155（手前で大きい） / 選手 平均0.090 / 観客 平均0.046（奥で小さい）

と、選手だけが中間の帯にいた。基準の 0.6〜1.4倍だけを残すと、正しい骨格を
1件も捨てずに、誤りの大半が消えた（正しさ 50%→90% / 54%→86%、前半で決めて
後半で採点）。試合場の四隅から自動計算する方法も試したが、奥行きで割ると
手前の審判が「その距離なら普通」になって区別が消え、56〜70%にとどまった。

--court は pick_court.py で保存した四隅を使う。人が80コマを判定した結果、
骨格が正しい人物に乗っているのは 53/108（49%）で、間違いの内訳は
観客・関係者 54% / 審判 30% だった。観客は試合場の外に座っているので、
四隅が分かれば誤りの半分以上が原理的に消える。

--targets は pick_players.py で保存した指定を使う。自動で選手を選ぶと審判や
奥の試合の選手に乗るため（見分ける方法を5つ試して全部だめだった）、人が
2回クリックして決めた2人を、その位置から前後に追いかける。

検出結果は <KENDO_WORK>/det/<動画名>.pkl に残すので、選び直したときは
検出をやり直さずに追跡だけ作り直せる（1本あたり数分の節約になる）。
"""
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
BACKEND = os.path.dirname(HERE)
sys.path.insert(0, BACKEND)
sys.path.insert(0, os.path.join(BACKEND, 'shinai'))
sys.stdout.reconfigure(encoding='utf-8')

import paths  # noqa: E402
from stabilize import stabilize  # noqa: E402

USE_TARGETS = False      # 人がクリックして決めた2人だけを追うか
USE_COURT = False        # 試合場の外にいる人を除いてから追跡するか
USE_SIZE = False         # 選手とかけ離れた大きさの人を除いてから追跡するか
USE_STATIC = False       # ずっと同じ場所にいる人（観客）を除いてから追跡するか
FPS = 10                 # 骨格を取る間隔。analyzeMatch / label_strikes と同じ
MAX_SECONDS = 300        # 解析する最大の長さ


def out_path(video):
    stem = os.path.splitext(os.path.basename(video))[0]
    return os.path.join(paths.WORK, 'frames', stem + '.json')


def det_path(video):
    stem = os.path.splitext(os.path.basename(video))[0]
    return os.path.join(paths.WORK, 'det', stem + '.pkl')


def targets_path(video):
    stem = os.path.splitext(os.path.basename(video))[0]
    return os.path.join(paths.WORK, 'targets', stem + '.json')


def court_path(video):
    stem = os.path.splitext(os.path.basename(video))[0]
    return os.path.join(paths.WORK, 'court', stem + '.json')


# クリックした選手の大きさの、何倍までを「その選手たち」とみなすか。
#
# 下限を 0.60 から 0.75 に上げてある。人が印を付けた135件で測ったところ、
# 0.60 では残る誤りが15%あり、その全部が「奥のコートの審判」だった
# （体の大きさ 誤り0.063 / 正しい0.088）。下限を上げると:
#
#   0.60倍  正しさ 82% / 88%（前半/後半）  正しい骨格を100%残す
#   0.70倍  正しさ 98% / 98%              97%残す
#   0.75倍  正しさ 100% / 100%            90%残す
#
# 0.70 を採る。0.75 の「100%」は104件だけで出た値で楽観的すぎるうえ、
# 6本に当てたところ、奥にいる選手が消えてカバー率が4割台まで落ちる動画が
# あった（video_6273 の選手① 34%）。0.70 なら 98% を保ったまま
# カバー率も戻る。
# ※ この値は 03323a58 の135件だけで決めている。他の動画でも印を付けて
#    確かめること（1本に合わせすぎている可能性がある）。
SIZE_LO, SIZE_HI = 0.70, 1.40


def _torso(joints):
    ls, rs = (joints or {}).get('left_shoulder'), (joints or {}).get('right_shoulder')
    lh, rh = (joints or {}).get('left_hip'), (joints or {}).get('right_hip')
    if not (ls and rs and lh and rh):
        return None
    v = abs((lh['y'] + rh['y']) / 2 - (ls['y'] + rs['y']) / 2)
    return v if v > 0.01 else None


def size_anchor(per_frame, tg):
    """クリックしていただいた選手それぞれの大きさ。[選手①, 選手②] を返す。

    二人まとめた中央値にしてはいけない。二人がカメラから違う距離にいると、
    奥の選手が下限に引っかかって消える（実測: まとめた基準で、ある動画の
    選手①が34%しか出なくなった）。選手ごとに基準を取る。

    クリックしたコマの前後も見て、取れたものの中央値を使う。1コマだけだと
    その瞬間にしゃがんでいたり隠れていたりして外すことがある。
    """
    out = []
    base = tg.get('pose_frame', 0)
    for t in tg['targets']:
        vals = []
        for fi in range(max(0, base - 10), min(len(per_frame), base + 11)):
            best = None
            for p in per_frame[fi]:
                d = ((p['cx'] - t['x']) ** 2 + (p['cy'] - t['y']) ** 2) ** 0.5
                if best is None or d < best[0]:
                    best = (d, p)
            if best and best[0] < 0.15:
                tv = _torso(best[1].get('joints'))
                if tv:
                    vals.append(tv)
        vals.sort()
        out.append(vals[len(vals) // 2] if vals else None)
    return out if any(out) else None


def filter_by_size(per_frame, anchors):
    """選手とかけ離れた大きさの人を、検出の段階で除く。

    追跡の後で捨てるのではなく前で除くのは、審判や観客が候補に残っていると
    追跡がそちらを「安定して写っている人」として選んでしまうため。

    帯は「小さい方の選手の下限」から「大きい方の選手の上限」まで。
    二人が違う距離にいても、どちらも残る。
    """
    av = [a for a in anchors if a]
    lo, hi = min(av) * SIZE_LO, max(av) * SIZE_HI
    anchor = sum(av) / len(av)
    out, kept, dropped = [], 0, 0
    for det in per_frame:
        nf = []
        for p in det:
            tv = _torso(p.get('joints'))
            if tv is None or lo <= tv <= hi:
                nf.append(p); kept += 1
            else:
                dropped += 1
        out.append(nf)
    print('  大きさ %.3f〜%.3f（基準 %.3f の %.1f〜%.1f倍）'
          % (lo, hi, anchor, SIZE_LO, SIZE_HI))
    print('  選手らしい大きさ %d 人 / 大きさが違うとして除外 %d 人 (%.0f%%)'
          % (kept, dropped, dropped / max(1, kept + dropped) * 100))
    return out


STATIC_CELL = 0.02        # 場所を区切る細かさ（画面の何割か）
STATIC_THR = 0.55         # その場所に人がいたコマの割合が、これを超えたら「ずっといる人」


def filter_by_static(per_frame):
    """動画を通してずっと同じ場所にいる人を、候補から外す。

    観客・関係者は座って動かないので、同じ場所に居続ける。選手は動き回るので
    一つの場所に留まらない。

    実測（03323a58）: 選手がいた場所の占有率は中央0.04〜0.05、最大でも0.48。
    0.55 を超える場所は選手ではない。ただし観客席は人が密集して重なるため、
    これで消えるのは検出の3%ほど。効果は限定的だが、確実に安全な範囲。
    """
    n = len(per_frame)
    occ = {}
    for fr in per_frame:
        for c in {(int(p['cx'] / STATIC_CELL), int(p['cy'] / STATIC_CELL)) for p in fr}:
            occ[c] = occ.get(c, 0) + 1
    out, kept, dropped = [], 0, 0
    for fr in per_frame:
        nf = []
        for p in fr:
            c = (int(p['cx'] / STATIC_CELL), int(p['cy'] / STATIC_CELL))
            if occ.get(c, 0) / max(1, n) > STATIC_THR:
                dropped += 1
            else:
                nf.append(p); kept += 1
        out.append(nf)
    print('  動く人 %d / ずっと同じ場所にいるとして除外 %d 人 (%.0f%%)'
          % (kept, dropped, dropped / max(1, kept + dropped) * 100))
    return out


def _inside(poly, x, y):
    """点が四角形の中にあるか（画面座標のまま判定する）。"""
    inside = False
    n = len(poly)
    for i in range(n):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % n]
        if (y1 > y) != (y2 > y):
            xx = x1 + (y - y1) * (x2 - x1) / (y2 - y1)
            if x < xx:
                inside = not inside
    return inside


def filter_by_court(per_frame, corners, margin):
    """試合場の外に立っている人を検出から除く。

    足元（体の中心＋身長の半分）で判定する。頭の位置で見ると、手前の観客が
    しゃがんでいるだけで場内と判定されてしまう。
    重心から margin ぶん外側へ広げるので、線を少し踏み越えた選手は残る。
    """
    cx = sum(c['x'] for c in corners) / len(corners)
    cy = sum(c['y'] for c in corners) / len(corners)
    poly = [(cx + (c['x'] - cx) * (1 + margin), cy + (c['y'] - cy) * (1 + margin))
            for c in corners]
    out, kept, dropped = [], 0, 0
    for det in per_frame:
        nf = []
        for p in det:
            foot_y = p['cy'] + p['h'] / 2
            if _inside(poly, p['cx'], foot_y):
                nf.append(p); kept += 1
            else:
                dropped += 1
        out.append(nf)
    print('  試合場の中 %d 人 / 外として除外 %d 人 (%.0f%%)'
          % (kept, dropped, dropped / max(1, kept + dropped) * 100))
    return out


# 見失った時に直前の骨格を何コマ保持するか。0 = 保持しない。
#
# 0 にしてある。保持すると、選手が動いても骨格は古い位置に取り残され、
# 再検出した瞬間に一気に飛ぶ。画面上ではこれが「骨格が飛ぶ」に見える
# （実測: 骨格2432件のうち38%が保持コマ。瞬間移動や大きさ違いは1%以下）。
# 止まった骨格を見せるのは「間違ったものを見せる」ことそのものなので、
# 見えているコマだけ出す。片方しか見えなければ片方だけ、両方見えなければ何も出さない。
# 見失っている間も探し続けるので（探索範囲を少しずつ広げる）、
# 再び見つかれば同じ選手に戻る。
HOLD = 0

# 一度その選手を掴んだら、他人に移らないための決まり。
#
# これまでは見失うと探索範囲を画面の1/4（0.25）まで広げ、見た目の基準も
# 毎コマ少しずつ更新していた。そのため、選手が隠れている間に近くの審判を
# 掴み、見た目の基準もそちらへ寄っていき、戻らなくなっていた
# （実測: 11秒で正しく選んでも、2〜3分後には審判に乗っていた）。
#
# 掴んだ後は次の3つを固定する。厳しくすると出ないコマは増えるが、
# 別人を出すよりは出さない方がよい。
LOCK_RADIUS_MAX = 1.6      # 見失っても、探索範囲は最初の何倍までしか広げない
LOCK_APPEAR_MIN = 0.50     # 見失った後に「同じ人」と認める見た目の一致度（通常は0.35）
LOCK_SIZE_LO = 0.70        # その選手自身の大きさに対して、認める下限
LOCK_SIZE_HI = 1.45        # 同じく上限
APPEAR_FREEZE_AFTER = 20   # これだけのコマで掴めたら、見た目の基準を固定する
TRACK_APPEAR_MIN = 0.40    # 追えている間も、見た目がこれ未満なら同じ人と認めない
UNASSIGNED_COST = 1.0      # 片方を出さずに済ませるときの重み（距離より十分大きく取る）
SIZE_FREEZE_AFTER = 20     # これだけのコマで掴めたら、大きさの基準も固定する
ANCHOR_MAX_DIST = 0.10     # クリック位置から、この距離までに人がいなければ掴めない
ANCHOR_WINDOW = 15         # クリックしたコマの前後、これだけのコマから本人を探す
# 1コマ(0.1秒)で動いてよい上限。胴体の長さに対する比。
# 1.5倍は秒速およそ8mで、剣道の踏み込みでも腰がこれを超えることはない。
# 実測（6本12667コマ）でも、人の動きは中央0.06倍、乗り換えは3.3倍以上と
# 完全に分かれていた。これを超える相手は、近くにいても同じ人ではない。
# 見失っている間は本人も動くので、その分だけ許容を広げる（上限あり）。
MAX_MOVE_BODY = 1.5
MAX_MOVE_MISS_CAP = 4      # 見失いが続いても、許容はこのコマ数ぶんまで


def find_anchor(per_frame, target, base):
    """クリック位置にいる人を、前後のコマも見て特定する。

    クリックしたそのコマで検出できているとは限らない（実測: 選手①のクリック
    位置には人が検出されておらず、0.167 離れた別人を掴んで最後まで追っていた）。
    前後を探し、いちばん近い検出を本人とする。それでも遠ければ掴めないとする。
    黙って近くの別人を掴むより、掴めないと言う方がよい。
    """
    best = None
    for fi in range(max(0, base - ANCHOR_WINDOW),
                    min(len(per_frame), base + ANCHOR_WINDOW + 1)):
        for p in per_frame[fi]:
            d = ((p['cx'] - target['x']) ** 2 + (p['cy'] - target['y']) ** 2) ** 0.5
            if best is None or d < best[0]:
                best = (d, fi, p)
    if best is None or best[0] > ANCHOR_MAX_DIST:
        return None, (best[0] if best else None)
    return best, best[0]


def track_from_targets(per_frame, targets, start_idx, M, anchors=None):
    """人がクリックして決めた2人を、その位置から前後に追いかける。

    割当の考え方（探索範囲・見た目の一致・重複しない割当）は main.py の
    タップ追跡と同じにしてある。違いは、クリックしたコマから前にも遡ること。
    本番は動画の先頭でタップする前提だが、先頭では二人が並んでいなかったり
    入場中だったりするので、見やすいコマを選べるようにした。
    """
    n = len(per_frame)
    poses_out = [None] * n
    status_out = [None] * n

    def run(order):
        state = []
        for ti, tg in enumerate(targets):
            st = {'pos': (tg['x'], tg['y']), 'size': None, 'last': None,
                  'miss': 0, 'appear': None,
                  'torsos': [], 'torso_ref': None, 'hits': 0}
            # クリック位置で特定できた本人の情報から始める。
            # ここを空のまま始めると、初回の探索範囲(0.20)に入った別人を掴む。
            a = (anchors or [None] * len(targets))[ti]
            if a:
                _d, _fi, p = a
                st['pos'] = (p['cx'], p['cy'])
                st['size'] = p['h']
                st['appear'] = p.get('appearance')
                tv = _torso(p.get('joints'))
                if tv:
                    st['torsos'].append(tv)
                    st['torso_ref'] = tv
            state.append(st)
        for i in order:
            det = per_frame[i]
            pairs = []
            for ti, st in enumerate(state):
                base = 0.20 if st['size'] is None else max(0.05, min(0.15, st['size'] * 0.8))
                # 見失っても、探索範囲は最初の LOCK_RADIUS_MAX 倍までしか広げない。
                # 際限なく広げると、離れた場所にいる審判まで候補に入ってしまう。
                radius = min(base * LOCK_RADIUS_MAX, base * (1.0 + 0.15 * st['miss']))
                for di, info in enumerate(det):
                    if st['size'] and st['size'] > 0:
                        ratio = info['h'] / st['size']
                        if ratio < 0.5 or ratio > 2.2:
                            continue
                    # その選手自身の大きさから外れた人は、同じ人ではない
                    if st['torso_ref']:
                        tv = _torso(info.get('joints'))
                        if tv is None:
                            continue
                        r = tv / st['torso_ref']
                        if r < LOCK_SIZE_LO or r > LOCK_SIZE_HI:
                            continue
                    d = ((info['cx'] - st['pos'][0]) ** 2 + (info['cy'] - st['pos'][1]) ** 2) ** 0.5
                    if d >= radius:
                        continue
                    # 人体にあり得ない速さで動いた相手は、同じ人ではない
                    if st['torso_ref']:
                        gap = 1 + min(st['miss'], MAX_MOVE_MISS_CAP)
                        if d > st['torso_ref'] * MAX_MOVE_BODY * gap:
                            continue
                    sim = M.appearance_similarity(st['appear'], info.get('appearance'))
                    # 見失った後に掴み直すときは、見た目の一致をより厳しく見る。
                    # 隣にいる別人を「近いから」で掴まないため。
                    need = LOCK_APPEAR_MIN if st['miss'] > 0 else TRACK_APPEAR_MIN
                    if sim is not None and sim < need:
                        continue
                    if sim is None and st['miss'] > 0 and st['hits'] >= APPEAR_FREEZE_AFTER:
                        continue      # 見た目を照合できない候補は、掴み直しには使わない
                    pairs.append((d - (sim if sim is not None else 0.0) * M.APPEARANCE_WEIGHT, ti, di))
            # 近い順に取る（greedy）と、二人が重なって離れた直後に
            # 入れ替わることがある。選手は2人しかいないので、
            # 「①をA・②をB」と「①をB・②をA」の両方を計算して、
            # 合計の良い方を選ぶ。これで入れ替わりが起きない。
            #
            # 片方だけを出す場合には UNASSIGNED_COST を足す。距離より十分
            # 大きいので、両方に良い相手がいれば必ず両方に付く。片方しか
            # いなければ（重なって1人に見えるとき）、良い方だけに付いて
            # もう片方は出さない。
            cand = [{}, {}]
            for cost, ti, di in pairs:
                if di not in cand[ti] or cost < cand[ti][di]:
                    cand[ti][di] = cost
            best, assigned = None, {}
            for d0 in list(cand[0].keys()) + [None]:
                for d1 in list(cand[1].keys()) + [None]:
                    if d0 is not None and d0 == d1:
                        continue          # 同じ人に2人ぶんは付けない
                    tot = 0.0
                    tot += cand[0][d0] if d0 is not None else UNASSIGNED_COST
                    tot += cand[1][d1] if d1 is not None else UNASSIGNED_COST
                    if best is None or tot < best[0]:
                        best = (tot, d0, d1)
            if best:
                if best[1] is not None:
                    assigned[0] = best[1]
                if best[2] is not None:
                    assigned[1] = best[2]
            poses, status = [], []
            for ti, st in enumerate(state):
                if ti in assigned:
                    d = det[assigned[ti]]
                    st['pos'] = (d['cx'], d['cy'])
                    st['size'] = d['h']
                    st['last'] = d['joints']
                    st['miss'] = 0
                    st['hits'] += 1
                    # 見た目の基準は、掴み始めのうちだけ更新して以後は固定する。
                    # 毎コマ更新し続けると、少しずつ別人へ寄っていく。
                    if st['hits'] <= APPEAR_FREEZE_AFTER:
                        st['appear'] = M.blend_appearance(st['appear'], d.get('appearance'))
                    # 大きさの基準も、掴み始めのうちだけ更新して以後は固定する。
                    # 直近のコマで更新し続けると、基準そのものが少しずつ小さい方へ
                    # ずれ、やがて奥の別人を「同じ大きさ」と認めてしまう
                    # （実測: 55秒で胴体0.091だった選手①が、56秒で0.061の別人へ移った）。
                    tv = _torso(d.get('joints'))
                    if tv and st['hits'] <= SIZE_FREEZE_AFTER:
                        st['torsos'].append(tv)
                        ss = sorted(st['torsos'])
                        st['torso_ref'] = ss[len(ss) // 2]
                    poses.append(d['joints'])
                    status.append('tracked')
                else:
                    st['miss'] += 1
                    if st['miss'] <= HOLD and st['last'] is not None:
                        poses.append(st['last'])
                        status.append('interpolated')
                    else:
                        poses.append(None)
                        status.append('undetected')
            # 前向きと後ろ向きで同じコマに当たったら、実測できた方（tracked）を残す
            better = poses_out[i] is None or (
                'tracked' in status and 'tracked' not in (status_out[i] or []))
            if better:
                poses_out[i] = poses
                status_out[i] = status

    run(range(start_idx, n))
    run(range(start_idx, -1, -1))

    frames = []
    for i in range(n):
        ps = poses_out[i] or [None, None]
        st = status_out[i] or ['undetected', 'undetected']
        base = ps[0] if ps and ps[0] else {}
        frames.append({**base, 'poses': ps, 'status': st})
    return frames


def pose_rates(frames):
    """骨格の取得率を2通りで返す。[(甘い, 厳しい), (甘い, 厳しい)]（選手①, 選手②）。

    甘い方（これまで記録してきた値）… 隠れて見えないコマに加え、補間したコマも
        母数から外す。「見えていて、かつ補間に頼らずに済んだコマのうち、
        追跡できた割合」。
    厳しい方 … 補間したコマを母数に残す。補間は追跡できなかった穴を埋めた
        ものなので、外すと失敗を隠すことになる。

    どちらも「骨格を出せたか」であって「正しい人物か」ではない。追跡が観客に
    乗ったコマも tracked と数えられている（実測で確認済み）。
    """
    n = len(frames)
    out = []
    for i in range(2):
        c = {}
        for f in frames:
            st = f.get('status') or []
            s = st[i] if i < len(st) else 'unknown'
            c[s] = c.get(s, 0) + 1
        tr = c.get('tracked', 0)
        hidden = c.get('clinch', 0) + c.get('occluded', 0) + c.get('out_of_view', 0)
        visible = (n - c.get('not_filmed', 0)) - hidden
        out.append((tr / max(1, visible - c.get('interpolated', 0)) * 100,
                    tr / max(1, visible) * 100))
    return out


def detect(video, M):
    """人物検出。結果は動画ごとに残し、2回目からは読み直すだけにする。"""
    import pickle
    dp = det_path(video)
    if os.path.exists(dp):
        print('  検出結果を再利用します')
        return pickle.load(open(dp, 'rb'))
    os.makedirs(os.path.dirname(dp), exist_ok=True)
    os.environ['KENDO_DUMP_DETECTIONS'] = dp
    M._process_video(video, fps=FPS, max_seconds=MAX_SECONDS, tgts=[],
                     tier=M.resolve_tier(''), want_debug=False)
    return pickle.load(open(dp, 'rb'))


def analyze(video, M, T, use_targets=False, use_court=False, use_size=False,
            use_static=False):
    """1本を解析して骨格ファイルを書き、取得率を返す。"""
    t0 = time.time()
    d = detect(video, M)
    per_frame, max_move = d['per_frame'], d['max_move']

    if use_court:
        cp = court_path(video)
        if not os.path.exists(cp):
            print('  ！ 試合場の指定がありません。先に pick_court.py で四隅を決めてください')
            return None
        cd = json.load(open(cp, encoding='utf-8'))
        per_frame = filter_by_court(per_frame, cd['corners'], cd.get('margin', 0.10))

    if use_static:
        per_frame = filter_by_static(per_frame)

    if use_size:
        tp = targets_path(video)
        if not os.path.exists(tp):
            print('  ！ 選手の指定がありません。先に pick_players.py で2人を決めてください')
            return None
        anchor = size_anchor(per_frame, json.load(open(tp, encoding='utf-8')))
        if anchor is None:
            print('  ！ クリック位置に人が見つからず、基準の大きさを取れませんでした')
            return None
        per_frame = filter_by_size(per_frame, anchor)

    info = {}
    if use_targets:
        tp = targets_path(video)
        if not os.path.exists(tp):
            print('  ！ 選手の指定がありません。先に pick_players.py で2人を決めてください')
            return None
        tg = json.load(open(tp, encoding='utf-8'))
        start = min(max(0, tg.get('pose_frame', 0)), len(per_frame) - 1)
        print('  人が決めた2人を使います（%.1f秒のコマ基準）' % tg.get('t', 0))
        anchors, ng = [], []
        for ti, t in enumerate(tg['targets']):
            a, dist = find_anchor(per_frame, t, start)
            anchors.append(a)
            if a:
                print('    選手%d クリック位置から %.3f のところに本人を確認（%.1f秒のコマ）'
                      % (ti + 1, dist, a[1] / FPS))
            else:
                ng.append(ti + 1)
                print('    ！ 選手%d クリック位置に人が見つかりません（最も近くて %s）'
                      % (ti + 1, ('%.3f' % dist) if dist else '検出なし'))
        if ng:
            print('  クリックし直してください（選手%s）。'
                  '体の中心あたりを、二人がはっきり見えているコマで押してください。'
                  % '・'.join(map(str, ng)))
            return None
        frames = track_from_targets(per_frame, tg['targets'], start, M, anchors)
    else:
        assignments, summaries, merged = T.run_tracking(per_frame, max_court_move=max_move)
        id_a, id_b, _dbg = T.select_player_pair(summaries, assignments)
        if id_a is None:
            print('  ！ 選手の組を選べませんでした（追跡できる人物がいない）')
            return None
        frames, info = T.emit_frames(assignments, id_a, id_b, max_court_move=max_move)

    # 仕上げ: 2人が重なったコマは骨格を出さない／見失った間を前後からつなぐ（アプリと同じ）
    frames, stab = stabilize(frames, FPS)
    print('  仕上げ: 重なり %d コマを外し、抜けを ①%d・②%d コマ埋めた' % (stab['overlap_frames'], stab['filled'][0], stab['filled'][1]))
    rates = pose_rates(frames)
    op = out_path(video)
    os.makedirs(os.path.dirname(op), exist_ok=True)
    json.dump({'frames': frames, 'video': os.path.abspath(video),
               'video_name': os.path.basename(video), 'pose_fps': FPS,
               'player_choice': 'human' if use_targets else 'auto',
               'court_filter': bool(use_court), 'size_filter': bool(use_size)},
              open(op, 'w', encoding='utf-8'), ensure_ascii=False)
    mp = info.get('multipass') or {}
    print('  選手① %.1f%% / 選手② %.1f%%   （補間も母数に入れると %.1f%% / %.1f%%）'
          % (rates[0][0], rates[1][0], rates[0][1], rates[1][1]))
    print('  %dコマ / %.0f秒 / 解析範囲 %s' % (len(frames), time.time() - t0, mp.get('analysis_range')))
    print('  保存:', op)
    return rates


def main():
    global USE_TARGETS, USE_COURT, USE_SIZE, USE_STATIC
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    skip_done = '--skip-done' in sys.argv
    USE_TARGETS = '--targets' in sys.argv
    USE_COURT = '--court' in sys.argv
    USE_SIZE = '--size' in sys.argv
    USE_STATIC = '--static' in sys.argv
    videos = args or paths.videos()
    if not videos:
        print('動画が見つかりません（KENDO_VIDEOS を確認してください）:', paths.VIDEO_DIR)
        return

    if '--stats' in sys.argv:
        # すでに作ってある骨格ファイルから測り直すだけ（解析はしない）
        results = []
        for v in videos:
            op = out_path(v)
            if not os.path.exists(op):
                print('骨格がありません（先に解析してください）:', os.path.basename(v))
                continue
            fr = json.load(open(op, encoding='utf-8'))['frames']
            results.append((os.path.basename(v), pose_rates(fr)))
        report(results)
        return

    import main as M
    import tracking as T

    print('解析する動画 %d 本  (%dfps / 最大%d秒)\n' % (len(videos), FPS, MAX_SECONDS))
    results = []
    for i, v in enumerate(videos):
        print('[%d/%d] %s' % (i + 1, len(videos), os.path.basename(v)))
        if skip_done and os.path.exists(out_path(v)):
            print('  すでに骨格があるので飛ばします')
            continue
        try:
            results.append((os.path.basename(v), analyze(v, M, T, use_targets=USE_TARGETS,
                                                        use_court=USE_COURT,
                                                        use_size=USE_SIZE,
                                                        use_static=USE_STATIC)))
        except Exception as e:
            print('  ！ 失敗:', e)
            results.append((os.path.basename(v), None))
        print('')

    report(results)


def report(results):
    print('=== 骨格の取得率（隠れて見えないコマ・補間したコマは母数から外した値） ===')
    for name, r in results:
        print('  %-48s %s' % (name, '取れませんでした' if not r
                              else '選手① %5.1f%% / 選手② %5.1f%%' % (r[0][0], r[1][0])))
    got = [x[0] for _, r in results if r for x in r]
    if got:
        print('  %d件の平均 %.1f%% / 中央 %.1f%% / 最低 %.1f%% / 最高 %.1f%%'
              % (len(got), sum(got) / len(got), sorted(got)[len(got) // 2], min(got), max(got)))
    print()
    print('=== 補間したコマも母数に残した値（こちらの方が厳しい） ===')
    for name, r in results:
        print('  %-48s %s' % (name, '取れませんでした' if not r
                              else '選手① %5.1f%% / 選手② %5.1f%%' % (r[0][1], r[1][1])))
    got2 = [x[1] for _, r in results if r for x in r]
    if got2:
        print('  %d件の平均 %.1f%% / 中央 %.1f%% / 最低 %.1f%% / 最高 %.1f%%'
              % (len(got2), sum(got2) / len(got2), sorted(got2)[len(got2) // 2], min(got2), max(got2)))
    print()
    print('  ※ どちらも「骨格を出せたか」であって「正しい人物か」ではない。')
    print('    追跡が観客に乗ったコマも tracked と数えられている。')


if __name__ == '__main__':
    main()
