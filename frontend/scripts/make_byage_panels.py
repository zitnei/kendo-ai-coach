# -*- coding: utf-8 -*-
"""年代別剣道の「9つのこと」のイラストから、1〜9のマスを1枚ずつ切り出す（Lightbox2 で拡大して見せるため）。

  py scripts/make_byage_panels.py
    → public/illustrations/by-age/panels/<絵の名前>-<番号>.webp

マスの位置は src/lib/byAgeTips.ts の GRID と ROWS をそのまま読む（二重に持たない）。
絵を差し替えたら、byAgeTips.ts を測り直してから、これを実行しなおす。
"""
import os
import re

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, ".."))
TIPS_TS = os.path.join(ROOT, "src", "lib", "byAgeTips.ts")
SRC_DIR = os.path.join(ROOT, "public", "illustrations", "by-age")
OUT_DIR = os.path.join(SRC_DIR, "panels")
OUT_WIDTH = 760   # 拡大して見せる幅（元のマスは330〜410px。読みやすいよう少し大きくする）


def read_table(ts: str, name: str) -> dict:
    block = re.search(name + r"[^=]*=\s*\{(.*?)\n\};", ts, re.S).group(1)
    out = {}
    for m in re.finditer(r"'([^']+\.webp)':\s*\[([^\]]+)\]", block):
        out[m.group(1)] = [float(x) for x in m.group(2).split(",")]
    return out


def white_mask(p: Image.Image) -> np.ndarray:
    """真っ白に近い（色味の無い）ところ。クリーム色や水色の背景は白に入れない"""
    a = np.asarray(p).astype(int)
    return (a.min(axis=2) >= 236) & (a.max(axis=2) - a.min(axis=2) <= 14)


def trim_margin(p: Image.Image) -> Image.Image:
    """マスのまわりの白いすき間（と、その外に写りこんだ隣のマスのふち）を切り落とす。
    各辺の外側 8% の中で、白が半分近い行・列のいちばん内側までを捨てる"""
    white = white_mask(p)
    H, W = white.shape

    def cut(frac) -> int:
        k = 0
        for i in range(int(len(frac) * 0.08)):
            if frac[i] > 0.45:
                k = i + 1
        return k

    rows, cols = white.mean(axis=1), white.mean(axis=0)
    return p.crop((cut(cols), cut(rows), W - cut(cols[::-1]), H - cut(rows[::-1])))


def main() -> None:
    ts = open(TIPS_TS, encoding="utf-8").read()
    grid, rows = read_table(ts, "GRID"), read_table(ts, "const ROWS")
    os.makedirs(OUT_DIR, exist_ok=True)
    for f, (l, t, r, b) in grid.items():
        im = Image.open(os.path.join(SRC_DIR, f)).convert("RGB")
        W, H = im.size
        w = (r - l) / 3
        rr = rows.get(f) or [t, t + (b - t) / 3, t + 2 * (b - t) / 3, b]
        panels = []
        for n in range(1, 10):
            c, ro = (n - 1) % 3, (n - 1) // 3
            box = (round((l + c * w) * W), round(rr[ro] * H), round((l + (c + 1) * w) * W), round(rr[ro + 1] * H))
            panels.append(im.crop(box))
        # マスに色が付いている絵だけ、まわりの白いすき間を切る（背景が白い絵は、白も絵の一部なので切らない）
        colored = np.mean([white_mask(p).mean() for p in panels]) < 0.2
        for n, p in enumerate(panels, 1):
            if colored:
                p = trim_margin(p)
            p = p.resize((OUT_WIDTH, round(p.height * OUT_WIDTH / p.width)), Image.LANCZOS)
            name = f"{f[:-5]}-{n}.webp"
            p.save(os.path.join(OUT_DIR, name), "WEBP", quality=86, method=6)
        print("作りました:", f, "→ 9枚", "（白いすき間を切った）" if colored else "")


if __name__ == "__main__":
    main()
