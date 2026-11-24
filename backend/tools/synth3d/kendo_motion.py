"""剣道の3D合成データの「動き」を計算する（Blender なしで動く。numpy だけ）。

正解が作った時点で確実に正しくなるように、次のようにする。
- 関節の位置はこのプログラムが数字で決める（骨格の正解そのもの）
- 竹刀は、左手（柄頭）と右手（鍔の下）の位置から計算して置く。手から離れることがない
  （右手は左手から竹刀の向きに RIGHT_FROM_LEFT だけ先、と決めてから、腕の関節を逆算する）
- 打った瞬間は、竹刀の物打ち（先から15cm）が、相手の打突部位の点に来るように
  踏み込みの位置を自動で合わせ、ずれ（cm）を測って検査する
- 腕・脚の長さは決まった値。届かない姿勢はエラーにする（無理な姿勢の正解を作らない）

座標: x = 2人を結ぶ線（A は +x を向く）、y = A から見て左、z = 上。単位はメートル。
B は -x を向くので、B の右は +y 側。
"""
from __future__ import annotations

import json
import math
from dataclasses import dataclass, field, replace

import numpy as np

# ---------------------------------------------------------------- 体（身長 170cm の人。scale で子どもも作る）
BODY = dict(
    ankle_z=0.08, hip_z=0.92, shoulder_z=1.42, nose_z=1.60, eye_z=1.64, ear_z=1.62, head_top_z=1.74,
    shoulder_half=0.19, hip_half=0.10, eye_half=0.032, ear_half=0.075, foot_half=0.11,
    upper_arm=0.30, forearm=0.27, hand=0.08, thigh=0.44, shin=0.42,
)
# 竹刀（大人用 39 = 120cm）
SHINAI_LEN = 1.20
HANDLE_LEN = 0.28          # 柄の長さ（柄頭から鍔まで）
LEFT_FROM_BUTT = 0.03      # 左手（手首の点）は柄頭から 3cm
RIGHT_FROM_LEFT = 0.21     # 右手は左手から 21cm 先（鍔の少し下）
MONOUCHI_FROM_TIP = 0.15   # 物打ち（打つところ）は先から 15cm
CONTACT_TOL = 0.03         # 打った瞬間、物打ちと部位の点のずれは 3cm 以内でなければ作らない

COCO17 = ["nose", "left_eye", "right_eye", "left_ear", "right_ear", "left_shoulder", "right_shoulder",
          "left_elbow", "right_elbow", "left_wrist", "right_wrist", "left_hip", "right_hip",
          "left_knee", "right_knee", "left_ankle", "right_ankle"]


def _unit(v):
    v = np.asarray(v, float)
    n = np.linalg.norm(v)
    if n < 1e-9:
        raise ValueError("長さ0のベクトル")
    return v / n


def shinai_k(scale: float) -> float:
    """竹刀の長さの倍率。大人は39（120cm）、小さい人は36（約111cm）相当まで短くする。"""
    return min(1.0, max(0.92, scale))


def two_bone_ik(root, target, l1, l2, pole):
    """root から target へ、長さ l1, l2 の2本の骨。曲がる向きは pole 側。中間の関節の位置を返す。
    届かない（または近すぎる）ときは ValueError（無理な姿勢の正解を作らない）。"""
    root, target, pole = (np.asarray(a, float) for a in (root, target, pole))
    d = target - root
    dist = float(np.linalg.norm(d))
    if dist > l1 + l2 - 1e-4:
        raise ValueError(f"届かない: 距離 {dist:.3f} > 腕/脚の長さ {l1 + l2:.3f}")
    if dist < abs(l1 - l2) + 1e-4:
        raise ValueError(f"近すぎる: 距離 {dist:.3f}")
    ax = d / dist
    a = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist)
    h = math.sqrt(max(l1 * l1 - a * a, 0.0))
    p = pole - root
    perp = p - np.dot(p, ax) * ax
    if np.linalg.norm(perp) < 1e-6:
        perp = np.cross(ax, [0, 0, 1.0])
    return root + ax * a + _unit(perp) * h


@dataclass
class Pose:
    """1人の姿勢（その人の向きを基準にした数字）。"""
    px: float                      # 腰の中心の x（世界座標）
    py: float = 0.0
    crouch: float = 0.03           # 腰を下げる量（m）。中段でも膝は少し曲げる
    lean: float = 0.04             # 上体の前傾（ラジアン、前が正）
    front_foot: float = 0.17       # 右足（前）の、腰からの前後位置（その人の前方向）
    back_foot: float = -0.17       # 左足（後ろ）
    back_heel: float = 0.04        # 左かかとを上げる量
    lw_fwd: float = 0.22           # 左手（握るところ）の、腰の中心からの前方向。へその前こぶし1つ
    lw_up: float = 0.08            # 左手の、腰の高さからの上下（へその高さ）
    lw_lat: float = 0.0            # 左手の左右（その人の左が正）
    sh_elev: float = 0.38          # 竹刀の仰角（水平から上が正、ラジアン）。剣先は相手ののどの高さ
    sh_azim: float = 0.0           # 竹刀の左右の向き（その人の左が正、ラジアン）
    one_hand: bool = False         # 片手技（右手を竹刀から離す）
    left_front: bool = False       # 左足が前（左上段・八相・脇構え）
    front_lift: float = 0.0        # 前足を上げる高さ（踏み込みの直前）


@dataclass
class Player:
    name: str                      # "RED" / "WHITE"
    facing: int                    # +1 = +x を向く、-1 = -x を向く
    scale: float = 1.0             # 身長の倍率（子ども 0.8〜）


def solve_pose(pl: Player, ps: Pose) -> dict:
    """姿勢から、3Dの関節・竹刀の位置を計算する。"""
    s = pl.scale
    B = {k: v * s for k, v in BODY.items()}
    f = pl.facing
    fwd = np.array([f, 0.0, 0.0])
    left = np.array([0.0, float(f), 0.0])         # A(+x) の左は +y、B(-x) の左は -y
    up = np.array([0.0, 0.0, 1.0])
    # 足・手の位置や腰の下げ方は、体の大きさに合わせる（子どもは小さく）
    ps = replace(ps, crouch=ps.crouch * s, front_foot=ps.front_foot * s, back_foot=ps.back_foot * s,
                 back_heel=ps.back_heel * s, lw_fwd=ps.lw_fwd * s, lw_up=ps.lw_up * s, lw_lat=ps.lw_lat * s,
                 front_lift=ps.front_lift * s)
    pelvis = np.array([ps.px, ps.py, B["hip_z"] - ps.crouch])
    # 上体（前傾）
    torso_up = _unit(up * math.cos(ps.lean) + fwd * math.sin(ps.lean))
    torso_len = B["shoulder_z"] - B["hip_z"]
    chest = pelvis + torso_up * torso_len
    J = {}
    J["left_hip"] = pelvis + left * B["hip_half"]
    J["right_hip"] = pelvis - left * B["hip_half"]
    # 前に出ている足の側の肩が少し前になる（中段は右足前、左上段などは左足前）
    lf_sign = -1.0 if ps.left_front else 1.0
    J["left_shoulder"] = chest + left * B["shoulder_half"] - fwd * 0.03 * s * lf_sign
    J["right_shoulder"] = chest - left * B["shoulder_half"] + fwd * 0.05 * s * lf_sign
    head_c = chest + torso_up * (B["nose_z"] - B["shoulder_z"])
    J["nose"] = head_c + fwd * 0.10 * s
    J["left_eye"] = head_c + fwd * 0.09 * s + left * B["eye_half"] + up * (B["eye_z"] - B["nose_z"])
    J["right_eye"] = head_c + fwd * 0.09 * s - left * B["eye_half"] + up * (B["eye_z"] - B["nose_z"])
    J["left_ear"] = head_c + left * B["ear_half"] + up * (B["ear_z"] - B["nose_z"])
    J["right_ear"] = head_c - left * B["ear_half"] + up * (B["ear_z"] - B["nose_z"])
    head_top = chest + torso_up * (B["head_top_z"] - B["shoulder_z"])
    # 足（足首）。床から ankle_z の高さ
    base = np.array([ps.px, ps.py, 0.0])
    front = fwd * ps.front_foot + up * (B["ankle_z"] + ps.front_lift)
    back = fwd * ps.back_foot + up * (B["ankle_z"] + ps.back_heel)
    if ps.left_front:
        lf, rf = base + front + left * B["foot_half"], base + back - left * B["foot_half"]
    else:
        rf, lf = base + front - left * B["foot_half"], base + back + left * B["foot_half"]
    J["right_ankle"], J["left_ankle"] = rf, lf
    J["right_knee"] = two_bone_ik(J["right_hip"], rf, B["thigh"], B["shin"], J["right_hip"] + fwd * 1.0)
    J["left_knee"] = two_bone_ik(J["left_hip"], lf, B["thigh"], B["shin"], J["left_hip"] + fwd * 1.0)
    # 竹刀の向き（その人の前・左・上で決めて、世界の向きにする）
    d = (fwd * math.cos(ps.sh_elev) * math.cos(ps.sh_azim) + left * math.cos(ps.sh_elev) * math.sin(ps.sh_azim)
         + up * math.sin(ps.sh_elev))
    d = _unit(d)
    # 竹刀を握るところ（手のひらの中心）。左手は柄頭から3cm、右手はそこから21cm先
    k = shinai_k(s)
    reach = B["forearm"] + B["hand"]
    arm = B["upper_arm"] + reach
    lw = pelvis + fwd * ps.lw_fwd + up * ps.lw_up + left * ps.lw_lat
    # 腕が届かない（または近すぎる）ときは、竹刀を握ったまま両手を体の方へ／外へ寄せる。
    # 手は竹刀から離れない（右手はいつも左手から竹刀の向きに決まった所）。
    mid_sh = (J["left_shoulder"] + J["right_shoulder"]) / 2
    for _ in range(40):
        rw = lw + d * RIGHT_FROM_LEFT * k
        far = max(np.linalg.norm(lw - J["left_shoulder"]) - (arm - 0.005),
                  (0.0 if ps.one_hand else np.linalg.norm(rw - J["right_shoulder"]) - (arm - 0.005)))
        near = min(np.linalg.norm(lw - J["left_shoulder"]), 9.0 if ps.one_hand else np.linalg.norm(rw - J["right_shoulder"]))
        if far > 0:
            lw = lw + _unit(mid_sh - lw) * min(0.02, far + 0.002)
        elif near < 0.12:
            lw = lw + _unit(lw - mid_sh) * 0.02
        else:
            break
    rw = lw + d * RIGHT_FROM_LEFT * k
    butt = lw - d * LEFT_FROM_BUTT * k
    tip = butt + d * SHINAI_LEN * k
    r_grip = rw if not ps.one_hand else J["right_shoulder"] + fwd * 0.05 - up * 0.50
    # 腕: 肩 →（上腕）→ 肘 →（前腕＋手）→ 握るところ。手首の点は肘から前腕の長さの所
    J["left_elbow"] = two_bone_ik(J["left_shoulder"], lw, B["upper_arm"], reach, J["left_shoulder"] - up + left * 0.6)
    J["right_elbow"] = two_bone_ik(J["right_shoulder"], r_grip, B["upper_arm"], reach,
                                   J["right_shoulder"] - up - left * 0.6)
    J["left_wrist"] = J["left_elbow"] + _unit(lw - J["left_elbow"]) * B["forearm"]
    J["right_wrist"] = J["right_elbow"] + _unit(r_grip - J["right_elbow"]) * B["forearm"]
    return {
        "joints": {k: J[k] for k in COCO17},
        "hands": {"left": lw, "right": r_grip},
        "shinai": {"butt": butt, "grip": lw, "right_hand": rw, "tsuba": butt + d * HANDLE_LEN * k, "tip": tip,
                   "monouchi": tip - d * MONOUCHI_FROM_TIP * k, "dir": d, "length": SHINAI_LEN * k},
        "head_top": head_top, "chest": chest, "pelvis": pelvis, "torso_up": torso_up,
        "head_c": head_c, "fwd": fwd, "left": left,
        "targets": {
            # 打突部位の点（相手の体の表面）。right/left は打たれる人から見た左右
            "men": head_top,                                                        # 正面（頭のてっぺん）
            "men_right": head_c - left * 0.10 * s + up * 0.08 * s,                  # 右面（右のこめかみの上）
            "men_left": head_c + left * 0.10 * s + up * 0.08 * s,                   # 左面
            "kote": J["right_wrist"] + _unit(r_grip - J["right_elbow"]) * 0.02,     # 右小手（手首の少し先）
            "kote_left": J["left_wrist"] + _unit(lw - J["left_elbow"]) * 0.02,      # 左小手（上段などのとき）
            "do": pelvis + torso_up * 0.30 - left * 0.17 * s,                       # 右胴（右の脇腹）
            "do_left": pelvis + torso_up * 0.30 + left * 0.17 * s,                  # 左胴（逆胴）
            "tsuki": head_c - torso_up * 0.17 * s + fwd * 0.08 * s,                 # 突き垂（のど）
            "shoulder_right": J["right_shoulder"] + up * 0.06 * s,                  # 肩（打突部位ではない）
        },
    }


def _smooth(t):
    return t * t * (3 - 2 * t)


def lerp_pose(a: Pose, b: Pose, t: float) -> Pose:
    t = _smooth(min(max(t, 0.0), 1.0))
    kw = {}
    for k, va in a.__dict__.items():
        vb = getattr(b, k)
        kw[k] = (va + (vb - va) * t) if isinstance(va, float) else (vb if t >= 0.5 else va)
    return Pose(**kw)


@dataclass
class Track:
    """1人の、時刻つきの姿勢の並び。"""
    player: Player
    keys: list = field(default_factory=list)       # [(t, Pose)]

    def at(self, t: float) -> Pose:
        ks = self.keys
        if t <= ks[0][0]:
            return ks[0][1]
        for (t0, p0), (t1, p1) in zip(ks, ks[1:]):
            if t0 <= t <= t1:
                return lerp_pose(p0, p1, (t - t0) / max(t1 - t0, 1e-6))
        return ks[-1][1]


def fit_contact(att: Player, pose: Pose, opp_solved: dict, part: str, iters=60) -> Pose:
    """打った瞬間の姿勢を、物打ちが相手の部位の点にぴったり来るように直す。
    竹刀の向きを部位の点に向け、腰の前後位置（踏み込みの深さ）を合わせる。"""
    target = opp_solved["targets"][part]
    p = pose
    for _ in range(iters):
        sol = solve_pose(att, p)
        grip = sol["shinai"]["grip"]
        butt_to_target = target - sol["shinai"]["butt"]
        dist = float(np.linalg.norm(butt_to_target))
        d = butt_to_target / dist
        fwd = np.array([att.facing, 0, 0.0])
        left = np.array([0, float(att.facing), 0.0])
        elev = math.asin(max(-1, min(1, d[2])))
        horiz = d - np.array([0, 0, d[2]])
        azim = math.atan2(float(np.dot(horiz, left)), float(np.dot(horiz, fwd))) if np.linalg.norm(horiz) > 1e-6 else 0.0
        need = (SHINAI_LEN - MONOUCHI_FROM_TIP) * shinai_k(att.scale)   # 柄頭から物打ちまで
        p = replace(p, sh_elev=elev, sh_azim=azim, px=p.px + att.facing * (dist - need) * 0.8)
        if abs(dist - need) < 1e-4:
            break
    return p


def contact_error(att: Player, pose: Pose, opp_solved: dict, part: str) -> float:
    sol = solve_pose(att, pose)
    return float(np.linalg.norm(sol["shinai"]["monouchi"] - opp_solved["targets"][part]))


# ---------------------------------------------------------------- 技
def chudan(px, facing, **kw):
    return Pose(px=px, **kw)


def make_technique(tech: str, att: Player, opp: Player, gap=2.0, t_hit=2.8, speed=1.0, dur=6.0):
    """技を1つ作る。戻り値: (攻め側 Track, 受け側 Track, 正解のラベル)。
    tech: men / kote / do / tsuki / hikimen / hikido"""
    fa, fo = att.facing, opp.facing
    ax0, ox0 = -fa * gap / 2, -fo * gap / 2            # 2人の腰の位置（向き合う）
    a_ch = Pose(px=ax0)
    o_ch = Pose(px=ox0)
    sp = 1.0 / speed
    raise_t = t_hit - 0.35 * sp
    start_t = raise_t - 0.25 * sp
    keys_a = [(0.0, a_ch), (start_t, a_ch)]
    keys_o = [(0.0, o_ch)]
    o_at_hit = o_ch
    hiki = tech in ("hikimen", "hikido")
    if hiki:
        # つば競りから: 2人が近づいて手元を合わせ、攻め側が下がりながら打つ
        close = 0.55
        a_tb = replace(a_ch, px=-fa * close / 2, lw_fwd=0.22, lw_up=0.16, sh_elev=0.95)
        o_tb = replace(o_ch, px=-fo * close / 2, lw_fwd=0.22, lw_up=0.16, sh_elev=0.95)
        keys_a = [(0.0, a_ch), (1.0, a_ch), (1.8, a_tb), (start_t, a_tb)]
        keys_o = [(0.0, o_ch), (1.0, o_ch), (1.8, o_tb)]
        o_at_hit = o_tb
        a_ch = a_tb
    if tech == "do":
        # 受け側が手元を上げて胴が空く
        o_up = replace(o_ch, lw_up=0.62, lw_fwd=0.18, sh_elev=1.25)
        keys_o += [(raise_t, o_ch), (t_hit - 0.05, o_up)]
        o_at_hit = o_up
    else:
        keys_o += [(t_hit, o_at_hit)]
    opp_track = Track(opp, keys_o)
    o_sol = solve_pose(opp, o_at_hit)
    part = {"men": "men", "hikimen": "men", "kote": "kote", "do": "do", "hikido": "do", "tsuki": "tsuki"}[tech]
    # 振りかぶり
    if tech in ("men", "hikimen"):
        up = replace(a_ch, lw_up=0.62, lw_fwd=0.16, sh_elev=1.95, front_foot=a_ch.front_foot + 0.05)
    elif tech == "kote":
        up = replace(a_ch, lw_up=0.30, lw_fwd=0.30, sh_elev=0.75)
    elif tech in ("do", "hikido"):
        up = replace(a_ch, lw_up=0.55, lw_fwd=0.18, sh_elev=1.75, lw_lat=0.05)
    else:  # tsuki
        up = replace(a_ch, lw_up=0.06, lw_fwd=0.22, sh_elev=0.10)
    # 打った瞬間（踏み込み・腕を伸ばす）。引き技は下がる
    step = -0.35 if hiki else (0.55 if tech != "kote" else 0.40)
    # 打った瞬間の左手の位置（部位ごと）。腕は伸ばすが、届かないほど前には出さない
    hit_fwd = {"men": 0.42, "kote": 0.30, "do": 0.26, "tsuki": 0.32}[part]
    hit = replace(a_ch, px=a_ch.px + fa * step, lw_up=0.30 if part == "men" else 0.10, lw_fwd=hit_fwd,
                  lw_lat=(-0.02 if part == "do" else 0.0), front_foot=0.26, back_foot=-0.30, back_heel=0.06,
                  crouch=0.06)
    if part == "do":
        hit = replace(hit, lw_up=0.08, lw_fwd=0.24, lw_lat=0.06)
    hit = fit_contact(att, hit, o_sol, part)
    err = contact_error(att, hit, o_sol, part)
    if err > CONTACT_TOL:
        raise ValueError(f"{tech}: 打った瞬間のずれ {err * 100:.1f}cm（{CONTACT_TOL * 100:.0f}cm を超えた）")
    # 打ったあと: 竹刀を構え直しながら下がり、最初の間合いに戻る（相手の体を通り抜けない）
    after = replace(hit, lw_up=0.15, lw_fwd=0.24, sh_elev=0.45, px=hit.px - fa * 0.10)
    end = Pose(px=ax0 if not hiki else a_ch.px - fa * 0.9)
    keys_a += [(raise_t, up), (t_hit, hit), (t_hit + 0.3 * sp, after), (min(dur - 0.2, t_hit + 1.5 * sp), end), (dur, end)]
    keys_o += [(dur, o_ch if not hiki else o_at_hit)]
    label = {"t": round(t_hit, 3), "attacker": att.name, "tech": {"hikimen": "men", "hikido": "do"}.get(tech, tech),
             "waza": "hiki" if hiki else "tobikomi", "contact": "hit", "contact_error_cm": round(err * 100, 2),
             "technique": tech}
    return Track(att, keys_a), opp_track, label


def check_frame(sol: dict) -> dict:
    """1コマの検査値（竹刀の長さ・手と柄の距離）。"""
    sh = sol["shinai"]
    return {"shinai_len": float(np.linalg.norm(sh["tip"] - sh["butt"]) - sh["length"]),
            "left_hand_on_handle": float(np.linalg.norm(sh["grip"] - sol["hands"]["left"])),
            "right_hand_on_handle": float(np.linalg.norm(sh["right_hand"] - sol["hands"]["right"]))}


def build_clip(tech="men", attacker_is_red=True, red_on_left=True, scale_a=1.0, scale_b=1.0, gap=2.0,
               t_hit=2.8, speed=1.0, dur=6.0, fps=30):
    """1本ぶんの動き（全コマの3D）と正解ラベルを作る。"""
    red = Player("RED", +1 if red_on_left else -1, scale_a if attacker_is_red else scale_b)
    white = Player("WHITE", -red.facing, scale_b if attacker_is_red else scale_a)
    att, opp = (red, white) if attacker_is_red else (white, red)
    ta, to, label = make_technique(tech, att, opp, gap=gap, t_hit=t_hit, speed=speed, dur=dur)
    frames, worst = [], {"shinai_len": 0.0, "left_hand_on_handle": 0.0, "right_hand_on_handle": 0.0}
    n = int(round(dur * fps))
    for i in range(n):
        t = i / fps
        sa, so = solve_pose(att, ta.at(t)), solve_pose(opp, to.at(t))
        for s in (sa, so):
            c = check_frame(s)
            worst["shinai_len"] = max(worst["shinai_len"], abs(c["shinai_len"]))
            worst["left_hand_on_handle"] = max(worst["left_hand_on_handle"], c["left_hand_on_handle"])
            if not s is None:
                worst["right_hand_on_handle"] = max(worst["right_hand_on_handle"], c["right_hand_on_handle"])
        frames.append({"t": t, att.name: sa, opp.name: so})
    return {"frames": frames, "label": label, "players": {p.name: p for p in (red, white)}, "fps": fps,
            "checks": {"max_shinai_len_error_m": worst["shinai_len"], "max_left_hand_gap_m": worst["left_hand_on_handle"],
                       "max_right_hand_gap_m": worst["right_hand_on_handle"], "contact_error_cm": label["contact_error_cm"]}}


if __name__ == "__main__":
    for tech in ("men", "kote", "do", "tsuki", "hikimen", "hikido"):
        for red_att in (True, False):
            c = build_clip(tech, attacker_is_red=red_att, red_on_left=red_att, scale_a=0.85 if red_att else 1.0)
            print(tech, "RED打つ" if red_att else "WHITE打つ", json.dumps({k: round(v, 4) for k, v in c["checks"].items()}))
