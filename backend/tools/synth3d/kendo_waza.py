"""剣道の技を組み立てて、1本ぶんの動き（3D）と正解ラベルを作る（Blender なしで動く）。

技は「レシピ」として書く。レシピは次の部品を組み合わせる:
  構え（中段・上段・下段・八相・脇構え）／打つ（部位・振りかぶりの型・足）／
  竹刀どうしを当てる（払う・巻く・すり上げる・受ける・打ち落とす）／相手の動き（打つ・下がる・手元を上げる）

作った動きは全部、数字で検査する。1つでも合わなければ作らない。
  - 当たる打ち: 物打ちと部位の点のずれ 3cm 以内
  - 外れる打ち（抜かれた・空振り）: 物打ちと相手の体のいちばん近い所が 12cm 以上はなれている
  - 竹刀どうし: 当てる点のずれ 3cm 以内
  - 竹刀が相手の胴体・頭にめりこまない（打った瞬間以外で 4cm 以上めりこんだら作らない）
  - 竹刀の長さ・手と柄のずれは 0（kendo_motion の作りで保証）

二刀流・小太刀はあつかわない。
"""
from __future__ import annotations

import math
from dataclasses import replace

import numpy as np

import kendo_motion as KM
from kendo_motion import Pose, Player, Track, solve_pose

HIT_TOL = 0.03
MISS_MIN = 0.12
PEN_MAX = 0.04

# ---------------------------------------------------------------- 構え（その人の向きが基準）
KAMAE = {
    "chudan": dict(),
    "jodan_left": dict(left_front=True, lw_fwd=0.12, lw_up=0.74, lw_lat=0.05, sh_elev=2.3, crouch=0.02),
    "jodan_right": dict(lw_fwd=0.12, lw_up=0.74, lw_lat=-0.02, sh_elev=2.3, crouch=0.02),
    "gedan": dict(lw_fwd=0.20, lw_up=0.08, sh_elev=-0.30),
    "hasso": dict(left_front=True, lw_fwd=0.10, lw_up=0.40, lw_lat=-0.10, sh_elev=1.95, sh_azim=-0.25),
    "waki": dict(left_front=True, lw_fwd=0.04, lw_up=0.06, lw_lat=-0.12, sh_elev=-0.40, sh_azim=-2.7),
}
KAMAE_JP = {"chudan": "中段", "jodan_left": "左上段", "jodan_right": "右上段", "gedan": "下段", "hasso": "八相", "waki": "脇構え"}

PART_JP = {"men": "正面", "men_right": "右面", "men_left": "左面", "kote": "右小手", "kote_left": "左小手",
           "do": "右胴", "do_left": "左胴", "tsuki": "突き", "shoulder_right": "肩（打突部位以外）"}
PART_LABEL = {"men": "men", "men_right": "men", "men_left": "men", "kote": "kote", "kote_left": "kote",
              "do": "do", "do_left": "do", "tsuki": "tsuki", "shoulder_right": "other"}


def _pt_seg_dist(p, a, b):
    ab = b - a
    t = float(np.clip(np.dot(p - a, ab) / max(np.dot(ab, ab), 1e-12), 0, 1))
    return float(np.linalg.norm(p - (a + ab * t)))


def _seg_seg_dist(p1, q1, p2, q2):
    """2本の線分のいちばん近い距離（Ericson の方法）。"""
    d1, d2, r = q1 - p1, q2 - p2, p1 - p2
    a, e, f = np.dot(d1, d1), np.dot(d2, d2), np.dot(d2, r)
    c = np.dot(d1, r)
    b = np.dot(d1, d2)
    den = a * e - b * b
    s = float(np.clip((b * f - c * e) / den, 0, 1)) if den > 1e-12 else 0.0
    t = (b * s + f) / e
    if t < 0:
        t, s = 0.0, float(np.clip(-c / a, 0, 1))
    elif t > 1:
        t, s = 1.0, float(np.clip((b - c) / a, 0, 1))
    return float(np.linalg.norm((p1 + d1 * s) - (p2 + d2 * t)))


class Clip:
    """2人の動きを組み立てる台。A=打つ人（技をする人）、O=相手。"""

    def __init__(self, a: Player, o: Player, gap=2.0, dur=6.0, fps=30):
        self.A, self.O = a, o
        self.gap, self.dur, self.fps = gap, dur, fps
        self.tr = {a.name: Track(a, []), o.name: Track(o, [])}
        self.events, self.checks = [], []
        self.allow_touch = []            # (t, 色) 竹刀が体に触れてよい時刻（打った瞬間）
        self.base_x = {a.name: -a.facing * gap / 2, o.name: -o.facing * gap / 2}

    # ---- 基本
    def pl(self, who):
        return self.A if who == self.A.name else self.O

    def base(self, who, kamae="chudan", dx=0.0, **kw):
        pl = self.pl(who)
        return Pose(px=self.base_x[who] + pl.facing * dx, **{**KAMAE[kamae], **kw})

    def key(self, who, t, pose):
        ks = self.tr[who].keys
        ks.append((t, pose))
        ks.sort(key=lambda k: k[0])

    def at(self, who, t):
        return self.tr[who].at(t)

    def sol(self, who, t):
        return solve_pose(self.pl(who), self.at(who, t))

    def other(self, who):
        return self.O.name if who == self.A.name else self.A.name

    # ---- 竹刀の点を、ある点に合わせる（踏み込みの深さと竹刀の向きを自動で決める）
    def fit(self, who, pose, target, from_tip=KM.MONOUCHI_FROM_TIP, lat=None, iters=80):
        pl = self.pl(who)
        k = KM.shinai_k(pl.scale)
        need = (KM.SHINAI_LEN - from_tip) * k
        p = pose
        for _ in range(iters):
            try:
                s = solve_pose(pl, p)
            except ValueError:
                # 腕が届かない: 手を少し体に近づけてやり直す
                p = replace(p, lw_fwd=p.lw_fwd - 0.03)
                if p.lw_fwd < 0.05:
                    raise
                continue
            v = target - s["shinai"]["butt"]
            dist = float(np.linalg.norm(v))
            d = v / dist
            fwd, left = s["fwd"], s["left"]
            elev = math.asin(max(-1.0, min(1.0, float(d[2]))))
            h = d - np.array([0, 0, d[2]])
            azim = math.atan2(float(np.dot(h, left)), float(np.dot(h, fwd))) if np.linalg.norm(h) > 1e-6 else p.sh_azim
            step = max(-0.08, min(0.08, (dist - need) * 0.8))       # 一度に動かす量を制限（発散させない）
            p = replace(p, sh_elev=elev, sh_azim=azim, px=p.px + pl.facing * step)
            if abs(dist - need) < 1e-4:
                break
        s = solve_pose(pl, p)
        point = s["shinai"]["butt"] + s["shinai"]["dir"] * need
        return p, float(np.linalg.norm(point - target))

    # ---- 竹刀の向きを決めて、竹刀の点がある点に来るように「手の位置」で置く（竹刀どうしを当てるとき）
    def place(self, who, pose, target, from_tip, elev, azim):
        pl = self.pl(who)
        s = pl.scale
        k = KM.shinai_k(s)
        need = (KM.SHINAI_LEN - from_tip) * k
        best = None
        for de in (0.0, 0.15, -0.15, 0.3, -0.3, 0.45):
            for dpx in (0.0, -0.1, 0.1, -0.2, 0.2, -0.3, 0.3):
                q = replace(pose, sh_elev=elev + de, sh_azim=azim, px=pose.px + pl.facing * dpx)
                s0 = solve_pose(pl, q) if True else None
                d = s0["shinai"]["dir"]
                butt = target - d * need
                grip = butt + d * KM.LEFT_FROM_BUTT * k
                rel = grip - s0["pelvis"]
                q = replace(q, lw_fwd=float(np.dot(rel, s0["fwd"])) / s, lw_up=float(rel[2]) / s,
                            lw_lat=float(np.dot(rel, s0["left"])) / s)
                try:
                    sq = solve_pose(pl, q)
                except ValueError:
                    continue
                pt = sq["shinai"]["butt"] + sq["shinai"]["dir"] * need
                err = float(np.linalg.norm(pt - target))
                if best is None or err < best[1]:
                    best = (q, err)
                if err < 1e-3:
                    return q, err
        if best is None:
            raise ValueError(f"{who}: 竹刀どうしを当てる姿勢が作れない（腕が届かない）")
        return best

    # ---- 打つ
    WINDUP = {
        # 基本（木刀による剣道基本技稽古法）: 振りかぶりは高く、ほぼ真上からやや後ろまで
        "normal": dict(lw_up=0.66, lw_fwd=0.14, sh_elev=2.10),
        "big": dict(lw_up=0.58, lw_fwd=0.16, sh_elev=1.70),        # 基本の小手: 大きく振りかぶってから打つ
        "renzoku_men": dict(lw_up=0.56, lw_fwd=0.20, sh_elev=1.55),  # 連続技の2本目の面: 小手のあと手元を頭の上へ
        "small": dict(lw_up=0.30, lw_fwd=0.28, sh_elev=0.80),
        "do": dict(lw_up=0.55, lw_fwd=0.18, sh_elev=1.80, lw_lat=0.05),
        "do_left": dict(lw_up=0.55, lw_fwd=0.18, sh_elev=1.80, lw_lat=-0.08),
        "tsuki": dict(lw_up=0.05, lw_fwd=0.20, sh_elev=0.12),
        "katsugi": dict(lw_up=0.52, lw_fwd=0.08, lw_lat=0.10, sh_elev=2.55, sh_azim=0.6),
        "jodan": dict(),
    }
    HIT_HANDS = {   # 打った瞬間の左手（体の大きさで自動で縮む）
        "men": dict(lw_up=0.30, lw_fwd=0.42), "men_right": dict(lw_up=0.28, lw_fwd=0.40, lw_lat=0.04),
        "men_left": dict(lw_up=0.28, lw_fwd=0.40, lw_lat=-0.04), "kote": dict(lw_up=0.10, lw_fwd=0.30),
        "kote_left": dict(lw_up=0.30, lw_fwd=0.34), "do": dict(lw_up=0.08, lw_fwd=0.24, lw_lat=0.06),
        "do_left": dict(lw_up=0.08, lw_fwd=0.24, lw_lat=-0.10), "tsuki": dict(lw_up=0.10, lw_fwd=0.32),
        "shoulder_right": dict(lw_up=0.26, lw_fwd=0.40),
    }

    def strike(self, who, t, part, *, style=None, step="fwd", windup_dt=0.35, result="hit", one_hand=False,
               from_kamae=None, tech="", miss_offset=None, record=True, lat=0.0):
        """who が t に part を打つ。result: hit / miss（外れる）/ blocked（受けられる・竹刀に当たる）。"""
        pl, opp = self.pl(who), self.other(who)
        prev = self.at(who, t - windup_dt - 0.01)
        style = style or ("do" if part == "do" else "do_left" if part == "do_left" else "tsuki" if part == "tsuki"
                          else "small" if part in ("kote",) else "normal")
        wind = replace(prev, **self.WINDUP[style]) if style != "jodan" else prev
        wind = replace(wind, front_lift=0.06)
        steps = {"fwd": 0.50, "small": 0.30, "back": -0.40, "none": 0.0, "diag_r": 0.40, "diag_l": 0.40, "deep": 0.65}
        dx = steps[step]
        hands = dict(self.HIT_HANDS[part])
        if prev.left_front:
            hands["lw_fwd"] = hands["lw_fwd"] - 0.08     # 左足前（左上段など）は右肩が引けるので手を近づける
        if one_hand:
            hands["lw_fwd"] = hands["lw_fwd"] + 0.12
            hands["lw_up"] = hands["lw_up"] + 0.10
        hit = replace(prev, px=prev.px + pl.facing * dx, py=prev.py + lat, front_foot=0.26, back_foot=-0.30,
                      back_heel=0.06, crouch=0.06, front_lift=0.0, one_hand=one_hand, **hands)
        o_sol = self.sol(opp, t)
        target = o_sol["targets"][part]
        if result == "miss":
            off = miss_offset if miss_offset is not None else (o_sol["fwd"] * 0.0 + np.array([0, 0, 0.0]))
            target = target + off
        hit, err = self.fit(who, hit, target)
        self.key(who, t - windup_dt, wind)
        self.key(who, t, hit)
        if result == "hit":
            self.checks.append(("hit", who, t, part, err))
            self.allow_touch.append((t, who))
        if record:
            self.events.append({"t": round(t, 3), "kind": "strike", "by": who, "part": PART_LABEL[part],
                                "part_jp": PART_JP[part], "result": result, "technique": tech})
        return hit

    def contact_shinai(self, who, t, from_tip_self=0.55, from_tip_other=0.35, side=0.0, up=0.0, record_as=""):
        """who の竹刀（先から from_tip_self）を、相手の竹刀（先から from_tip_other）に当てる。
        side: 相手の竹刀の左(+)／右(-)から当てる（表・裏）。"""
        opp = self.other(who)
        o = self.sol(opp, t)
        k = KM.shinai_k(self.pl(opp).scale)
        q = o["shinai"]["tip"] - o["shinai"]["dir"] * from_tip_other * k
        q = q + o["left"] * side + np.array([0, 0, up])
        prev = self.at(who, t - 0.01)
        # 竹刀の向き: 相手の竹刀と交わる向き。上から来る相手の竹刀は横にして受ける
        od = o["shinai"]["dir"]
        me = solve_pose(self.pl(who), prev)
        if od[2] < -0.35:            # 相手の竹刀が上から下りてくる（面などを受ける・すり上げる）
            elev, azim = 0.55, (0.9 if side >= 0 else -0.55)
        elif record_as == "uchiotoshi":
            elev, azim = 0.15, 0.0
        else:
            elev, azim = 0.30, (0.35 if side >= 0 else -0.35)
        p, err = self.place(who, prev, q, from_tip_self, elev, azim)
        self.key(who, t, p)
        self.checks.append(("shinai", who, t, record_as, err))
        return p

    def set_after(self, who, t, **kw):
        self.key(who, t, replace(self.at(who, t - 0.01), **kw))

    def recover(self, who, t, kamae="chudan", dx=None, dur=1.2):
        """打ったあと: 構え直しながら間合いに戻る（残心）。"""
        pl = self.pl(who)
        cur = self.at(who, t)
        # 残心: 竹刀を上げながら体を通り抜けさせず、間合いに戻って構え直す
        mid = replace(cur, lw_up=0.35, lw_fwd=0.22, sh_elev=1.2, one_hand=False, crouch=0.03, front_lift=0.0,
                      px=cur.px - pl.facing * 0.15)
        self.key(who, t + 0.3, mid)
        end = self.base(who, kamae) if dx is None else replace(self.base(who, kamae), px=cur.px + pl.facing * dx)
        self.key(who, min(self.dur - 0.05, t + dur), end)
        self.key(who, self.dur, end)

    def hold(self, who, t, pose=None):
        self.key(who, t, pose or self.at(who, t))

    # ---- 竹刀が相手の体にめりこむコマでは、竹刀を横へよける（本物でも体に当たった竹刀は押しのけられる）
    def touching_allowed(self, who, t):
        return any(abs(t - ta) < 0.06 and who == wa for ta, wa in self.allow_touch)

    def _pen(self, sol_w, sol_o, sc_o):
        sh = sol_w["shinai"]
        a, b = sh["tsuba"], sh["tip"]
        torso_d = _seg_seg_dist(a, b, sol_o["pelvis"], sol_o["chest"])
        head_d = _pt_seg_dist(sol_o["head_c"], a, b)
        return max(0.16 * sc_o - torso_d, 0.13 * sc_o - head_d)

    def final(self, who, t):
        """そのコマの最終の姿勢（めりこみをよけたもの）。打った瞬間はよけない。"""
        p = self.at(who, t)
        if self.touching_allowed(who, t):
            return p
        pl, o = self.pl(who), self.other(who)
        so = solve_pose(self.pl(o), self.at(o, t))
        sw = solve_pose(pl, p)
        if self._pen(sw, so, self.pl(o).scale) <= 0.01:
            return p
        best = None
        for mag in (0.1, 0.2, 0.3, 0.45, 0.6, 0.8, 1.0, 1.3):
            for de, da in ((0, -mag), (0, mag), (mag, 0), (-mag * 0.6, -mag), (mag, -mag), (mag, mag)):
                q = replace(p, sh_elev=p.sh_elev + de, sh_azim=p.sh_azim + da)
                try:
                    sq = solve_pose(pl, q)
                except ValueError:
                    continue
                if self._pen(sq, so, self.pl(o).scale) <= 0.01:
                    best = q
                    break
            if best is not None:
                return best
        return p

    def fsol(self, who, t):
        return solve_pose(self.pl(who), self.final(who, t))

    # ---- 検査（作ったあと全部のコマで）
    def verify(self):
        problems = []
        for kind, who, t, what, err in self.checks:
            if err > HIT_TOL:
                problems.append(f"{kind} {who} {t:.2f}s {what}: ずれ {err * 100:.1f}cm")
        n = int(round(self.dur * self.fps))
        max_pen = 0.0
        for i in range(n):
            t = i / self.fps
            S = {w: self.fsol(w, t) for w in (self.A.name, self.O.name)}
            for w in S:
                o = self.other(w)
                if self.touching_allowed(w, t):
                    continue
                sh = S[w]["shinai"]
                a, b = sh["tsuba"], sh["tip"]
                sc = self.pl(o).scale
                torso_d = _seg_seg_dist(a, b, S[o]["pelvis"], S[o]["chest"])
                head_d = _pt_seg_dist(S[o]["head_c"], a, b)
                pen = max(0.16 * sc - torso_d, 0.13 * sc - head_d)
                if pen > max_pen:
                    max_pen = pen
                if pen > PEN_MAX:
                    problems.append(f"{t:.2f}s {w} の竹刀が {o} に {pen * 100:.1f}cm めりこむ")
                    break
            if len(problems) > 5:
                break
        for ev in self.events:
            if ev.get("result") == "miss":
                t = ev["t"]
                w, o = ev["by"], self.other(ev["by"])
                S = self.fsol(w, t)
                Oo = self.fsol(o, t)
                m = S["shinai"]["monouchi"]
                d = min(_pt_seg_dist(m, Oo["pelvis"], Oo["chest"]) - 0.16, float(np.linalg.norm(m - Oo["head_c"])) - 0.13,
                        *(float(np.linalg.norm(m - Oo["joints"][j])) for j in ("left_wrist", "right_wrist")))
                if d < MISS_MIN:
                    problems.append(f"外れるはずの打ち {t:.2f}s が {d * 100:.1f}cm まで近い（{MISS_MIN * 100:.0f}cm 以上必要）")
        return problems, max_pen


# ================================================================ レシピ
T0 = 2.6     # 主な打突の時刻（既定）


def _start(c, a_kamae="chudan", o_kamae="chudan"):
    c.key(c.A.name, 0.0, c.base(c.A.name, a_kamae))
    c.key(c.O.name, 0.0, c.base(c.O.name, o_kamae))
    c.key(c.O.name, c.dur, c.base(c.O.name, o_kamae))


def _open(c, t, part):
    """相手が、打たれる部位を空ける（剣先を開く・手元を上げる）。"""
    O = c.O.name
    cur = c.at(O, t - 0.4)
    if part in ("do", "do_left"):
        c.key(O, t - 0.4, cur)
        # 基本の胴: 打たれる側は、面を打つように手元を頭の上まで上げる
        c.key(O, t - 0.05, replace(cur, lw_up=0.66, lw_fwd=0.14, sh_elev=2.0))
        c.key(O, t + 0.6, replace(cur, lw_up=0.66, lw_fwd=0.14, sh_elev=2.0))
        c.key(O, t + 1.4, cur)
    elif part in ("men", "men_right", "men_left", "tsuki"):
        c.key(O, t - 0.4, cur)
        c.key(O, t - 0.1, replace(cur, sh_azim=cur.sh_azim - 0.22))
        c.key(O, t + 0.8, cur)
    elif part == "kote":
        c.key(O, t - 0.4, cur)
        c.key(O, t - 0.1, replace(cur, sh_elev=cur.sh_elev + 0.18))
        c.key(O, t + 0.8, cur)


def r_ippon(part, style=None, step="fwd", a_kamae="chudan", o_kamae="chudan", one_hand=False, lat=0.0):
    def f(c, name):
        _start(c, a_kamae, o_kamae)
        if o_kamae == "chudan":
            _open(c, T0, part)
        c.hold(c.A.name, T0 - 0.6)
        c.strike(c.A.name, T0, part, style=style, step=step, one_hand=one_hand, tech=name, lat=lat)
        c.recover(c.A.name, T0, kamae=a_kamae)
    return f


def r_renzoku(parts, gap=0.5):
    def f(c, name):
        _start(c)
        t = T0
        c.hold(c.A.name, t - 0.6)
        O = c.O.name
        for i, part in enumerate(parts):
            if i > 0:
                # 相手は1つ前の打ちで少し下がる。胴の前は手元を上げる
                cur = c.at(O, t - gap + 0.05)
                back = replace(cur, px=cur.px - c.O.facing * 0.22)
                if part == "do":
                    back = replace(back, lw_up=0.60, lw_fwd=0.18, sh_elev=1.25)
                c.key(O, t - 0.05, back)
                c.key(O, t + 0.5, back)
            else:
                _open(c, t, part)
            # 2本目以降: 前の打ちのあと、一度手元を上げてから打つ（面は肩より上まで上げる）
            sty = None if i == 0 else ("do" if part == "do" else "renzoku_men" if part.startswith("men") else "small")
            c.strike(c.A.name, t, part, step="fwd" if i == 0 else "small", windup_dt=0.35 if i == 0 else 0.25,
                     style=sty, tech=name)
            t += gap
        c.recover(c.A.name, t - gap)
    return f


def r_harai(part, side=+1, maki=None):
    """払い技（side +1＝表＝相手の竹刀の左から、-1＝裏）。maki='otoshi'/'age' で巻き技。"""
    def f(c, name):
        _start(c)
        A, O = c.A.name, c.O.name
        t_c = T0 - 0.35
        c.hold(A, t_c - 0.4)
        c.contact_shinai(A, t_c, from_tip_self=0.60, from_tip_other=0.35, side=0.02 * side, record_as="harai/maki")
        cur = c.at(O, t_c)
        c.key(O, t_c, cur)
        if maki == "otoshi":
            knocked = replace(cur, sh_elev=-0.55, sh_azim=cur.sh_azim + 0.5 * side, lw_fwd=0.15, lw_up=0.04)
        elif maki == "age":
            knocked = replace(cur, sh_elev=1.05, sh_azim=cur.sh_azim + 0.45 * side)
        else:
            knocked = replace(cur, sh_elev=cur.sh_elev + 0.25, sh_azim=cur.sh_azim + 0.55 * side)
        c.key(O, t_c + 0.15, knocked)
        c.key(O, T0 + 0.5, knocked)
        c.key(O, T0 + 1.3, cur)
        c.strike(A, T0, part, windup_dt=0.2, style="small" if part != "do" else "do", tech=name)
        c.recover(A, T0)
        c.events.insert(0, {"t": round(t_c, 3), "kind": "shinai_contact", "by": A,
                            "action": ("巻き落とし" if maki == "otoshi" else "巻き上げ" if maki == "age" else "払い"),
                            "side": "表" if side > 0 else "裏", "technique": name})
    return f


def r_debana(part):
    def f(c, name):
        _start(c)
        A, O = c.A.name, c.O.name
        c.hold(A, T0 - 0.5)
        cur = c.at(O, T0 - 0.35)
        c.key(O, T0 - 0.35, cur)
        # 相手が打とうとして出る（前に出て手元が上がり始める）
        rising = replace(cur, px=cur.px + c.O.facing * 0.12, lw_up=0.30 if part != "kote" else 0.22,
                         lw_fwd=0.20, sh_elev=0.95 if part != "do" else 1.35, front_lift=0.05)
        c.key(O, T0, rising)
        c.key(O, T0 + 0.6, replace(rising, front_lift=0.0))
        c.key(O, T0 + 1.5, cur)
        c.strike(A, T0, part, windup_dt=0.25, style="small" if part != "do" else "do", tech=name)
        c.recover(A, T0)
        c.events.append({"t": round(T0 - 0.2, 3), "kind": "action", "by": O, "action": "打とうとして出る（出ばな）",
                         "technique": name})
    return f


def r_hiki(part):
    def f(c, name):
        _start(c)
        A, O = c.A.name, c.O.name
        close = 0.30
        tb = dict(lw_fwd=0.20, lw_up=0.18, sh_elev=1.00)
        a_tb = c.base(A, dx=(c.gap / 2 - close), **tb)
        o_tb = c.base(O, dx=(c.gap / 2 - close), **tb)
        c.key(A, 0.9, c.base(A))
        c.key(O, 0.9, c.base(O))
        c.key(A, 1.7, a_tb)
        c.key(O, 1.7, o_tb)
        c.key(A, T0 - 0.4, a_tb)
        c.key(O, T0 - 0.4, o_tb)
        if part == "do":
            c.key(O, T0 - 0.05, replace(o_tb, lw_up=0.45, sh_elev=1.3))
        c.key(O, T0 + 0.8, o_tb)
        c.strike(A, T0, part, step="back", windup_dt=0.3, style="small" if part != "do" else "do", tech=name)
        c.recover(A, T0, dx=-0.6)
        c.events.insert(0, {"t": 1.7, "kind": "action", "by": "both", "action": "つば競り合い", "technique": name})
    return f


# ---- 応じ技: 相手（O）が先に打ち、A が応じる
def _opp_attack(c, t1, part, result):
    return c.strike(c.O.name, t1, part, windup_dt=0.35, result=result, tech="（相手の打ち）")


def r_nuki(opp_part, my_part):
    def f(c, name):
        _start(c)
        A, O = c.A.name, c.O.name
        t1 = T0
        c.hold(A, t1 - 0.45)
        c.hold(O, t1 - 0.45)
        if opp_part in ("men",) and my_part == "do":        # 面抜き胴: 右ななめ前に抜けながら胴
            evade = replace(c.at(A, t1 - 0.4), py=c.at(A, t1 - 0.4).py - c.A.facing * 0.40)
            c.key(A, t1 - 0.05, replace(evade, lw_up=0.50, lw_fwd=0.18, sh_elev=1.6))
            off = None
        elif my_part == "men" and opp_part == "men":         # 面抜き面: 下がって空を打たせる
            cur = c.at(A, t1 - 0.4)
            c.key(A, t1 - 0.02, replace(cur, px=cur.px - c.A.facing * 0.45, lw_up=0.45, sh_elev=1.5))
        elif opp_part == "kote":                             # 小手抜き面／小手抜き小手: 手元を上げて／引いてかわす
            cur = c.at(A, t1 - 0.4)
            if my_part == "men":
                c.key(A, t1 - 0.02, replace(cur, lw_up=0.62, lw_fwd=0.16, sh_elev=1.95, px=cur.px - c.A.facing * 0.10))
            else:
                c.key(A, t1 - 0.02, replace(cur, lw_fwd=0.05, lw_lat=0.10, sh_elev=0.9, px=cur.px - c.A.facing * 0.25))
        elif opp_part == "do":                               # 胴抜き面: 下がって胴を空振りさせる
            cur = c.at(A, t1 - 0.4)
            c.key(A, t1 - 0.02, replace(cur, px=cur.px - c.A.facing * 0.45, lw_up=0.55, sh_elev=1.7))
        # 相手の打ちは、A がかわす前にいた所をねらう → 外れる
        a_before = c.sol(A, t1 - 0.4)
        tgt_before = a_before["targets"][opp_part]
        o_sol_t1 = c.sol(A, t1)
        off = tgt_before - o_sol_t1["targets"][opp_part]
        _opp_attack(c, t1, opp_part, "miss") if False else None
        c.strike(O, t1, opp_part, windup_dt=0.35, result="miss", tech="（相手の打ち・抜かれる）", miss_offset=off)
        t2 = t1 + (0.15 if my_part == "do" else 0.35)
        c.key(O, t2 + 0.6, c.at(O, t1))
        c.key(O, t2 + 1.5, c.base(O))
        c.strike(A, t2, my_part, windup_dt=0.15 if my_part == "do" else 0.22, step="small" if my_part != "do" else "none",
                 style="small" if my_part != "do" else "do", tech=name)
        c.recover(A, t2)
    return f


def r_suriage(opp_part, my_part, side=+1):
    def f(c, name):
        _start(c)
        A, O = c.A.name, c.O.name
        t1 = T0
        c.hold(A, t1 - 0.5)
        o_hit = c.strike(O, t1, opp_part, windup_dt=0.35, result="blocked", tech="（相手の打ち・すり上げられる）")
        t_int = t1 - 0.08
        c.contact_shinai(A, t_int, from_tip_self=0.55, from_tip_other=0.40, side=0.02 * side, record_as="suriage")
        # すり上げられた相手の竹刀は上・横にそれる（A に当たらない）
        cur = c.at(O, t_int)
        sent = replace(cur, sh_elev=cur.sh_elev + 0.55, sh_azim=cur.sh_azim + 0.5 * side)
        c.tr[O].keys = [k for k in c.tr[O].keys if not (t_int < k[0] <= t1 + 0.01)]
        c.key(O, t_int + 0.12, sent)
        c.key(O, t1 + 0.6, sent)
        c.key(O, t1 + 1.5, c.base(O))
        c.events[-1]["result"] = "suriage_sareta"
        t2 = t_int + 0.28
        c.strike(A, t2, my_part, windup_dt=0.18, step="small", style="small", tech=name)
        c.recover(A, t2)
        c.events.insert(0, {"t": round(t_int, 3), "kind": "shinai_contact", "by": A, "action": "すり上げ",
                            "side": "表" if side > 0 else "裏", "technique": name})
    return f


def r_kaeshi(opp_part, my_part):
    def f(c, name):
        _start(c)
        A, O = c.A.name, c.O.name
        t1 = T0
        c.hold(A, t1 - 0.45)
        # 相手の打ちを竹刀で受ける（受ける所で相手の竹刀が止まる）
        c.strike(O, t1, opp_part, windup_dt=0.35, result="blocked", tech="（相手の打ち・返される）")
        c.contact_shinai(A, t1, from_tip_self=0.50, from_tip_other=0.30, record_as="kaeshi_uke")
        c.key(O, t1 + 0.45, c.at(O, t1))
        c.key(O, t1 + 1.4, c.base(O))
        t2 = t1 + 0.32
        c.strike(A, t2, my_part, windup_dt=0.2, step="none" if my_part == "do" else "small",
                 style="do" if my_part == "do" else "small", tech=name)
        c.recover(A, t2)
        c.events.insert(0, {"t": round(t1, 3), "kind": "shinai_contact", "by": A, "action": "受けて返す", "technique": name})
    return f


def r_uchiotoshi(opp_part, my_part):
    def f(c, name):
        _start(c)
        A, O = c.A.name, c.O.name
        t1 = T0
        c.hold(A, t1 - 0.5)
        c.strike(O, t1, opp_part, windup_dt=0.35, result="blocked", tech="（相手の打ち・打ち落とされる）")
        t_int = t1 - 0.06
        c.contact_shinai(A, t_int, from_tip_self=0.45, from_tip_other=0.45, up=0.02, record_as="uchiotoshi")
        cur = c.at(O, t_int)
        down = replace(cur, sh_elev=-0.7, lw_fwd=0.14, lw_up=0.04)
        c.tr[O].keys = [k for k in c.tr[O].keys if not (t_int < k[0] <= t1 + 0.01)]
        c.key(O, t_int + 0.12, down)
        c.key(O, t1 + 0.7, down)
        c.key(O, t1 + 1.5, c.base(O))
        c.events[-1]["result"] = "uchiotosareta"
        t2 = t_int + 0.30
        c.strike(A, t2, my_part, windup_dt=0.2, step="small", style="small", tech=name)
        c.recover(A, t2)
        c.events.insert(0, {"t": round(t_int, 3), "kind": "shinai_contact", "by": A, "action": "打ち落とし", "technique": name})
    return f


# ---- 打たない動き（打突の出しすぎを防ぐための正解）
def r_kamae_change(seq):
    def f(c, name):
        _start(c, seq[0])
        t = 1.0
        for k in seq[1:]:
            c.key(c.A.name, t, c.base(c.A.name, KAMAE_PREV[0]) if False else c.at(c.A.name, t))
            c.key(c.A.name, t + 0.6, c.base(c.A.name, k))
            c.events.append({"t": round(t + 0.6, 3), "kind": "action", "by": c.A.name, "action": f"構え: {KAMAE_JP[k]}",
                             "technique": name})
            t += 1.3
        c.key(c.A.name, c.dur, c.at(c.A.name, t))
    return f


KAMAE_PREV = ["chudan"]


def r_footwork(kind):
    def f(c, name):
        _start(c)
        A = c.A.name
        b = c.base(A)
        fa = c.A.facing
        if kind == "okuri":       # 送り足: 前へ2歩・後ろへ2歩
            xs = [0.0, 0.25, 0.5, 0.25, 0.0]
            for i, x in enumerate(xs):
                c.key(A, 0.8 + i * 0.6, replace(b, px=b.px + fa * x, front_lift=0.0))
                if i < len(xs) - 1:
                    c.key(A, 1.05 + i * 0.6, replace(b, px=b.px + fa * (x + xs[i + 1]) / 2, front_lift=0.03))
        elif kind == "ayumi":     # 歩み足: 左右の足を交互に出す
            for i in range(4):
                c.key(A, 0.8 + i * 0.7, replace(b, px=b.px + fa * 0.25 * i * (1 if i < 3 else 0.5), left_front=(i % 2 == 1)))
        elif kind == "hiraki":    # 開き足: ななめ横へ
            c.key(A, 1.2, b)
            c.key(A, 1.8, replace(b, py=b.py - fa * 0.35, px=b.px + fa * 0.1))
            c.key(A, 2.8, replace(b, py=b.py - fa * 0.35, px=b.px + fa * 0.1))
            c.key(A, 3.6, b)
        elif kind == "tsugi":     # 継ぎ足: 後ろ足を引きつけてから前へ
            c.key(A, 1.2, b)
            c.key(A, 1.6, replace(b, back_foot=-0.05))
            c.key(A, 2.0, replace(b, px=b.px + fa * 0.35))
            c.key(A, 3.2, replace(b, px=b.px + fa * 0.35))
            c.key(A, 4.0, b)
        c.key(A, c.dur, c.at(A, c.dur - 0.01) if c.tr[A].keys else b)
        c.events.append({"t": 0.8, "kind": "action", "by": A, "action": f"足さばき: {ASHI_JP[kind]}", "technique": name})
    return f


ASHI_JP = {"okuri": "送り足", "ayumi": "歩み足", "hiraki": "開き足", "tsugi": "継ぎ足"}


def r_seme():
    def f(c, name):
        _start(c)
        A, O = c.A.name, c.O.name
        b = c.base(A)
        c.key(A, 1.2, b)
        c.key(A, 1.7, replace(b, px=b.px + c.A.facing * 0.15, sh_elev=0.30, lw_fwd=0.26))
        c.key(A, 2.6, replace(b, px=b.px + c.A.facing * 0.15, sh_elev=0.30, lw_fwd=0.26))
        ob = c.base(O)
        c.key(O, 1.7, ob)
        c.key(O, 2.2, replace(ob, px=ob.px - c.O.facing * 0.2))
        c.key(A, 3.6, b)
        c.key(O, 3.6, ob)
        c.events.append({"t": 1.7, "kind": "action", "by": A, "action": "攻め（剣先で中心を取って前に出る）", "technique": name})
    return f


def r_defense(part):
    """相手（O）が打ち、A が竹刀で受けて防ぐ（打ち返さない）。"""
    def f(c, name):
        _start(c)
        A, O = c.A.name, c.O.name
        c.hold(A, T0 - 0.45)
        c.strike(O, T0, part, windup_dt=0.35, result="blocked", tech="（相手の打ち・防がれる）")
        c.contact_shinai(A, T0, from_tip_self=0.55, from_tip_other=0.30, record_as="defense")
        c.key(O, T0 + 0.5, c.at(O, T0))
        c.key(O, T0 + 1.4, c.base(O))
        c.key(A, T0 + 0.5, c.at(A, T0))
        c.key(A, T0 + 1.4, c.base(A))
        c.events.append({"t": T0, "kind": "action", "by": A, "action": f"防御: {PART_JP[part]}を受ける", "technique": name})
    return f


def r_tsuba():
    def f(c, name):
        _start(c)
        A, O = c.A.name, c.O.name
        close = 0.30
        tb = dict(lw_fwd=0.20, lw_up=0.18, sh_elev=1.00)
        for w in (A, O):
            c.key(w, 1.0, c.base(w))
            c.key(w, 1.8, c.base(w, dx=(c.gap / 2 - close), **tb))
            c.key(w, 3.4, c.base(w, dx=(c.gap / 2 - close), **tb))
            c.key(w, 4.4, c.base(w))
        c.events.append({"t": 1.8, "kind": "action", "by": "both", "action": "つば競り合い→分かれる", "technique": name})
    return f


def r_fail(part, how):
    """打突の失敗: miss（空振り）／blocked（受けられる）／off（打突部位以外に当たる）。"""
    def f(c, name):
        _start(c)
        A, O = c.A.name, c.O.name
        c.hold(A, T0 - 0.6)
        if how == "miss":
            # 相手が下がって届かない
            ob = c.at(O, T0 - 0.4)
            c.key(O, T0 - 0.4, ob)
            c.key(O, T0 - 0.05, replace(ob, px=ob.px - c.O.facing * 0.55))
            c.key(O, T0 + 1.2, c.base(O))
            c.strike(A, T0, part, result="miss", tech=name, step="small",
                     miss_offset=np.array([-c.A.facing * 0.35, 0, 0]))
        elif how == "blocked":
            ob = c.at(O, T0 - 0.35)
            c.key(O, T0 - 0.35, ob)
            guard = dict(men=dict(lw_up=0.55, lw_fwd=0.25, sh_elev=0.15, sh_azim=1.1),
                         kote=dict(lw_fwd=0.14, sh_elev=-0.15, sh_azim=-0.5),
                         do=dict(lw_lat=-0.10, sh_elev=-0.55, sh_azim=-0.6))[PART_LABEL[part]]
            g = replace(ob, **guard)
            c.key(O, T0 - 0.05, g)
            c.key(O, T0 + 0.6, g)
            c.key(O, T0 + 1.4, c.base(O))
            o_sol = c.sol(O, T0)
            kk = KM.shinai_k(c.O.scale)
            q = o_sol["shinai"]["tip"] - o_sol["shinai"]["dir"] * 0.55 * kk
            pl = c.A
            prev = c.at(A, T0 - 0.36)
            c.key(A, T0 - 0.35, replace(prev, **c.WINDUP["do" if part == "do" else "small" if part == "kote" else "normal"]))
            hit = replace(prev, px=prev.px + pl.facing * 0.45, front_foot=0.26, back_foot=-0.30, crouch=0.06,
                          **c.HIT_HANDS[part])
            hit, err = c.fit(A, hit, q, from_tip=0.20)
            c.key(A, T0, hit)
            c.checks.append(("shinai", A, T0, "blocked", err))
            c.events.append({"t": T0, "kind": "strike", "by": A, "part": PART_LABEL[part], "part_jp": PART_JP[part],
                             "result": "blocked", "technique": name})
        else:   # off: 肩に当たる
            _open(c, T0, "men")
            c.strike(A, T0, "shoulder_right", result="hit", tech=name)
            c.events[-1]["result"] = "off_target"
        c.recover(A, T0)
    return f


# ---------------------------------------------------------------- 技の辞書（名前 → 分類・レシピ）
W = {}


def add(name, cat, sub, recipe, a_kamae="chudan", o_kamae="chudan", adult_only=False):
    W[name] = {"cat": cat, "sub": sub, "recipe": recipe, "a_kamae": a_kamae, "o_kamae": o_kamae, "adult_only": adult_only}


# 仕掛け技
add("正面", "仕掛け技", "一本打ち", r_ippon("men"))
add("右面", "仕掛け技", "一本打ち", r_ippon("men_right"))
add("左面", "仕掛け技", "一本打ち", r_ippon("men_left"))
add("右小手", "仕掛け技", "一本打ち", r_ippon("kote", step="small"))
add("右小手（基本・大きく）", "仕掛け技", "一本打ち", r_ippon("kote", style="big", step="fwd"))
add("左小手（対上段）", "仕掛け技", "一本打ち", r_ippon("kote_left", step="small", o_kamae="jodan_left"), o_kamae="jodan_left")
add("右胴", "仕掛け技", "一本打ち", r_ippon("do"))
add("左胴（逆胴）", "仕掛け技", "一本打ち", r_ippon("do_left"))
add("突き", "仕掛け技", "一本打ち", r_ippon("tsuki", step="small"), adult_only=True)
add("小手面", "仕掛け技", "連続技（二段）", r_renzoku(["kote", "men"]))
add("小手胴", "仕掛け技", "連続技（二段）", r_renzoku(["kote", "do"]))
add("面面", "仕掛け技", "連続技（二段）", r_renzoku(["men", "men"]))
add("面小手", "仕掛け技", "連続技（二段）", r_renzoku(["men", "kote"]))
add("面胴", "仕掛け技", "連続技（二段）", r_renzoku(["men", "do"]))
add("小手面胴", "仕掛け技", "連続技（三段）", r_renzoku(["kote", "men", "do"]))
add("小手面面", "仕掛け技", "連続技（三段）", r_renzoku(["kote", "men", "men"]))
add("小手小手面", "仕掛け技", "連続技（三段）", r_renzoku(["kote", "kote", "men"]))
for side, sj in ((+1, "表"), (-1, "裏")):
    add(f"払い面（{sj}）", "仕掛け技", "払い技", r_harai("men", side))
    add(f"払い小手（{sj}）", "仕掛け技", "払い技", r_harai("kote", side))
    add(f"払い胴（{sj}）", "仕掛け技", "払い技", r_harai("do", side))
    add(f"払い突き（{sj}）", "仕掛け技", "払い技", r_harai("tsuki", side), adult_only=True)
    add(f"巻き面（{sj}）", "仕掛け技", "巻き技", r_harai("men", side, maki="otoshi"))
    add(f"巻き小手（{sj}）", "仕掛け技", "巻き技", r_harai("kote", side, maki="age"))
    add(f"巻き胴（{sj}）", "仕掛け技", "巻き技", r_harai("do", side, maki="age"))
    add(f"巻き突き（{sj}）", "仕掛け技", "巻き技", r_harai("tsuki", side, maki="otoshi"), adult_only=True)
add("出ばな面", "仕掛け技", "出ばな技", r_debana("men"))
add("出ばな小手", "仕掛け技", "出ばな技", r_debana("kote"))
add("出ばな胴", "仕掛け技", "出ばな技", r_debana("do"))
add("引き面", "仕掛け技", "引き技", r_hiki("men"))
add("引き小手", "仕掛け技", "引き技", r_hiki("kote"))
add("引き胴", "仕掛け技", "引き技", r_hiki("do"))
add("かつぎ面", "仕掛け技", "かつぎ技", r_ippon("men", style="katsugi"))
add("かつぎ小手", "仕掛け技", "かつぎ技", r_ippon("kote", style="katsugi", step="small"))
add("かつぎ胴", "仕掛け技", "かつぎ技", r_ippon("do", style="katsugi"))
add("片手面", "仕掛け技", "片手技", r_ippon("men", one_hand=True, step="deep"))
add("片手小手", "仕掛け技", "片手技", r_ippon("kote", one_hand=True, step="fwd"))
add("片手胴", "仕掛け技", "片手技", r_ippon("do", one_hand=True))
add("片手突き", "仕掛け技", "片手技", r_ippon("tsuki", one_hand=True), adult_only=True)
# 応じ技
add("面抜き胴", "応じ技", "抜き技", r_nuki("men", "do"))
add("面抜き面", "応じ技", "抜き技", r_nuki("men", "men"))
add("小手抜き面", "応じ技", "抜き技", r_nuki("kote", "men"))
add("小手抜き小手", "応じ技", "抜き技", r_nuki("kote", "kote"))
add("胴抜き面", "応じ技", "抜き技", r_nuki("do", "men"))
for side, sj in ((+1, "表"), (-1, "裏")):
    add(f"面すり上げ面（{sj}）", "応じ技", "すり上げ技", r_suriage("men", "men", side))
    add(f"面すり上げ小手（{sj}）", "応じ技", "すり上げ技", r_suriage("men", "kote", side))
    add(f"小手すり上げ面（{sj}）", "応じ技", "すり上げ技", r_suriage("kote", "men", side))
    add(f"小手すり上げ小手（{sj}）", "応じ技", "すり上げ技", r_suriage("kote", "kote", side))
add("面返し胴", "応じ技", "返し技", r_kaeshi("men", "do"))
add("面返し面", "応じ技", "返し技", r_kaeshi("men", "men"))
add("小手返し面", "応じ技", "返し技", r_kaeshi("kote", "men"))
add("小手返し小手", "応じ技", "返し技", r_kaeshi("kote", "kote"))
add("胴打ち落とし面", "応じ技", "打ち落とし技", r_uchiotoshi("do", "men"))
add("小手打ち落とし面", "応じ技", "打ち落とし技", r_uchiotoshi("kote", "men"))
add("面打ち落とし面", "応じ技", "打ち落とし技", r_uchiotoshi("men", "men"))
# 上段（打つ人が上段）・対上段
add("左上段 片手面", "上段", "左上段", r_ippon("men", style="jodan", one_hand=True, step="deep", a_kamae="jodan_left"),
    a_kamae="jodan_left")
add("左上段 片手小手", "上段", "左上段", r_ippon("kote", style="jodan", one_hand=True, step="fwd", a_kamae="jodan_left"),
    a_kamae="jodan_left")
add("左上段 両手面", "上段", "左上段", r_ippon("men", style="jodan", a_kamae="jodan_left"), a_kamae="jodan_left")
add("左上段 両手小手", "上段", "左上段", r_ippon("kote", style="jodan", step="small", a_kamae="jodan_left"), a_kamae="jodan_left")
add("右上段 面", "上段", "右上段", r_ippon("men", style="jodan", a_kamae="jodan_right"), a_kamae="jodan_right")
add("右上段 小手", "上段", "右上段", r_ippon("kote", style="jodan", step="small", a_kamae="jodan_right"), a_kamae="jodan_right")
add("対上段 左小手", "上段", "対上段", r_ippon("kote_left", step="small", o_kamae="jodan_left"), o_kamae="jodan_left")
add("対上段 右小手", "上段", "対上段", r_ippon("kote", step="small", o_kamae="jodan_left"), o_kamae="jodan_left")
add("対上段 胴", "上段", "対上段", r_ippon("do", o_kamae="jodan_left"), o_kamae="jodan_left")
add("対上段 突き", "上段", "対上段", r_ippon("tsuki", step="small", o_kamae="jodan_left"), o_kamae="jodan_left", adult_only=True)
# 打たない動き
for k in ("jodan_left", "gedan", "hasso", "waki"):
    add(f"構え: 中段→{KAMAE_JP[k]}→中段", "打たない動き", "構え", r_kamae_change(["chudan", k, "chudan"]))
for k, jp in ASHI_JP.items():
    add(f"足さばき: {jp}", "打たない動き", "足さばき", r_footwork(k))
add("攻め", "打たない動き", "攻め", r_seme())
add("面の防御", "打たない動き", "防御", r_defense("men"))
add("小手の防御", "打たない動き", "防御", r_defense("kote"))
add("胴の防御", "打たない動き", "防御", r_defense("do"))
add("つば競り合い→分かれ", "打たない動き", "接触", r_tsuba())
add("面の空振り", "打たない動き", "打突失敗", r_fail("men", "miss"))
add("面を受けられる", "打たない動き", "打突失敗", r_fail("men", "blocked"))
add("小手を受けられる", "打たない動き", "打突失敗", r_fail("kote", "blocked"))
add("肩に当たる（打突部位以外）", "打たない動き", "打突失敗", r_fail("men", "off"))


def build(name, attacker="RED", red_on_left=True, scale_red=1.0, scale_white=1.0, gap=2.0, dur=6.0, fps=30,
          t_shift=0.0, speed=1.0):
    """技を1つ組み立てて、全コマの3Dと正解ラベル・検査結果を返す。合わなければ ValueError。"""
    spec = W[name]
    red = Player("RED", +1 if red_on_left else -1, scale_red)
    white = Player("WHITE", -red.facing, scale_white)
    if spec["adult_only"] and min(scale_red, scale_white) < 0.95:
        raise ValueError(f"{name} は大人だけ（中学生以下では突きを作らない）")
    A, O = (red, white) if attacker == "RED" else (white, red)
    c = Clip(A, O, gap=gap, dur=dur, fps=fps)
    global T0
    T0_saved = T0
    T0 = 2.6 + t_shift
    try:
        spec["recipe"](c, name)
    finally:
        T0 = T0_saved
    if speed != 1.0:   # 速さ: 0秒を中心に時間をのばす・ちぢめる（最後のコマは dur のまま）
        for w in c.tr:
            c.tr[w].keys = [(min(dur, t / speed), p) for t, p in c.tr[w].keys]
        for ev in c.events:
            ev["t"] = round(ev["t"] / speed, 3)
        c.checks = [(k, w, t / speed, what, err) for k, w, t, what, err in c.checks]
        c.allow_touch = [(t / speed, w) for t, w in c.allow_touch]
    problems, max_pen = c.verify()
    if problems:
        raise ValueError(f"{name}: " + " / ".join(problems[:4]))
    frames = []
    n = int(round(dur * fps))
    for i in range(n):
        t = i / fps
        frames.append({"t": t, A.name: c.fsol(A.name, t), O.name: c.fsol(O.name, t)})
    worst = max((err for _k, _w, _t, _x, err in c.checks), default=0.0)
    return {"frames": frames, "fps": fps, "players": {"RED": red, "WHITE": white},
            "label": {"technique": name, "category": spec["cat"], "sub": spec["sub"], "attacker": A.name,
                      "a_kamae": spec["a_kamae"], "o_kamae": spec["o_kamae"], "events": c.events},
            "checks": {"max_contact_error_cm": round(worst * 100, 2), "max_penetration_cm": round(max_pen * 100, 2),
                       "n_checks": len(c.checks)}}


if __name__ == "__main__":
    import sys
    names = sys.argv[1:] or list(W)
    ok = ng = 0
    for nm in names:
        for att in ("RED", "WHITE"):
            for sc in (1.0, 0.85):
                try:
                    r = build(nm, attacker=att, red_on_left=(att == "RED"), scale_red=sc if att == "RED" else 1.0,
                              scale_white=sc if att == "WHITE" else 1.0)
                    ok += 1
                except ValueError as e:
                    if "大人だけ" in str(e):
                        continue
                    ng += 1
                    print("NG", att, sc, str(e)[:220])
    print(f"OK {ok} / NG {ng}  （技 {len(names)} 種類）")
