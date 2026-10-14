# -*- coding: utf-8 -*-
"""年代別剣道の「9つのこと」のイラストから、1〜9のマスを1枚ずつ切り出す（Lightbox2 で拡大して見せるため）。

  py scripts/make_byage_panels.py
    → public/illustrations/by-age/panels/<絵の名前>-<番号>.webp

マスの位置は src/lib/byAgeTips.ts の GRID と ROWS をそのまま読む（二重に持たない）。
絵を差し替えたら、byAgeTips.ts を測り直してから、これを実行しなおす。
"""
import os
import re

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


def main() -> None:
    ts = open(TIPS_TS, encoding="utf-8").read()
    grid, rows = read_table(ts, "GRID"), read_table(ts, "const ROWS")
    os.makedirs(OUT_DIR, exist_ok=True)
    for f, (l, t, r, b) in grid.items():
        im = Image.open(os.path.join(SRC_DIR, f)).convert("RGB")
        W, H = im.size
        w = (r - l) / 3
        rr = rows.get(f) or [t, t + (b - t) / 3, t + 2 * (b - t) / 3, b]
        for n in range(1, 10):
            c, ro = (n - 1) % 3, (n - 1) // 3
            box = (round((l + c * w) * W), round(rr[ro] * H), round((l + (c + 1) * w) * W), round(rr[ro + 1] * H))
            p = im.crop(box)
            p = p.resize((OUT_WIDTH, round(p.height * OUT_WIDTH / p.width)), Image.LANCZOS)
            name = f"{f[:-5]}-{n}.webp"
            p.save(os.path.join(OUT_DIR, name), "WEBP", quality=86, method=6)
        print("作りました:", f, "→ 9枚")


if __name__ == "__main__":
    main()
