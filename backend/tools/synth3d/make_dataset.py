"""3Dの合成データを、条件を変えながらまとめて作る（Blender を何回も呼ぶ）。

使い方:
    python make_dataset.py --blender <blenderの場所> --out <出力フォルダ> [--per-tech 8] [--jobs 2] [--no-render]

技（面・小手・胴・突き・引き面・引き胴）ごとに --per-tech 本ずつ、次をばらして作る:
  打つ色（赤／白）・赤の左右・カメラ（横・ななめ・高い・低い横）・体の大きさ（大人／子ども）・
  道着の色・間合い・打つ時刻・速さ
同じ見た目と技が組にならないよう、番号から決まった周期でずらす（作り直しても同じものができる）。
すでにある動画は作り直さない（途中で止めても続きから作れる）。
最後に、全部の正解ラベルを index.json にまとめる。
"""
import argparse
import json
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
TECHS = ["men", "kote", "do", "tsuki", "hikimen", "hikido"]
CAMS = ["side", "diag", "high", "low_side"]
SCALES = [(1.0, 1.0), (0.85, 0.85), (1.0, 0.9), (0.9, 1.0)]
CLOTH = [("navy", "navy"), ("white", "navy"), ("navy", "white"), ("white", "white")]
GAPS = [2.0, 2.2, 1.9, 2.1]
THIT = [2.6, 3.2, 2.9, 3.5, 2.7]
SPEED = [1.0, 1.2, 0.9]


def plan(per_tech):
    jobs = []
    for ti, tech in enumerate(TECHS):
        for j in range(per_tech):
            n = j + ti * 3
            jobs.append({
                "tech": tech,
                "attacker": "RED" if (j + ti) % 2 == 0 else "WHITE",
                "red-left": str((j // 2 + ti) % 2 == 0 and 1 or 0),
                "cam": CAMS[n % len(CAMS)],
                "scale-red": str(SCALES[(n + 1) % len(SCALES)][0]),
                "scale-white": str(SCALES[(n + 1) % len(SCALES)][1]),
                "color-red": CLOTH[(n + 2) % len(CLOTH)][0],
                "color-white": CLOTH[(n + 2) % len(CLOTH)][1],
                "gap": str(GAPS[n % len(GAPS)]),
                "t-hit": str(THIT[n % len(THIT)]),
                "speed": str(SPEED[n % len(SPEED)]),
                "name": f"synth3d_{tech}_{j + 1:03d}",
            })
    return jobs


def run(job, blender, out, extra):
    if os.path.exists(os.path.join(out, job["name"] + ".labels.json")) and (
            "--no-render" in extra or os.path.exists(os.path.join(out, job["name"] + ".mp4"))):
        return job["name"], "あり（作り直さない）"
    cmd = [blender, "-b", "-noaudio", "-P", os.path.join(HERE, "kendo_blender.py"), "--", "--out", out] + extra
    for k, v in job.items():
        cmd += [f"--{k}", v]
    r = subprocess.run(cmd, capture_output=True, text=True)
    ok = r.returncode == 0 and os.path.exists(os.path.join(out, job["name"] + ".labels.json"))
    if not ok:
        return job["name"], "失敗: " + (r.stdout + r.stderr)[-400:]
    return job["name"], "OK"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--blender", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--per-tech", type=int, default=8)
    ap.add_argument("--jobs", type=int, default=2)
    ap.add_argument("--fps", default="30")
    ap.add_argument("--res", default="960x540")
    ap.add_argument("--samples", default="12")
    ap.add_argument("--no-render", action="store_true")
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    extra = ["--fps", a.fps, "--res", a.res, "--samples", a.samples] + (["--no-render"] if a.no_render else [])
    jobs = plan(a.per_tech)
    print(f"{len(jobs)} 本を作ります（同時に {a.jobs} 本）")
    with ThreadPoolExecutor(a.jobs) as ex:
        for name, st in ex.map(lambda j: run(j, a.blender, a.out, extra), jobs):
            print(name, st, flush=True)
    index = []
    for j in jobs:
        p = os.path.join(a.out, j["name"] + ".labels.json")
        if os.path.exists(p):
            index.append(json.load(open(p, encoding="utf-8")))
    json.dump(index, open(os.path.join(a.out, "index.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"index.json に {len(index)} 本の正解をまとめました")


if __name__ == "__main__":
    sys.exit(main())
