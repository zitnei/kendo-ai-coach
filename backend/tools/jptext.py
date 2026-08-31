"""OpenCV の画面に日本語を描く。

cv2.putText は日本語を描けない（英数字しか持っていない）。師範に見ていただく
画面が英語では意味がないので、Pillow で日本語フォントを描いてから戻す。

Pillow か日本語フォントが無い環境では、英語のまま描いて動き続ける。
道具が起動しなくなる方が困るため。
"""
import os

import cv2
import numpy as np

_FONTS = [
    r'C:\Windows\Fonts\meiryo.ttc',
    r'C:\Windows\Fonts\YuGothM.ttc',
    r'C:\Windows\Fonts\msgothic.ttc',
    '/System/Library/Fonts/ヒラギノ角ゴシック W4.ttc',
    '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
]
_cache = {}
_available = None


def available():
    """日本語を描けるか。1回だけ調べて覚える。"""
    global _available
    if _available is None:
        try:
            from PIL import ImageFont  # noqa: F401
            _available = any(os.path.exists(p) for p in _FONTS)
        except Exception:
            _available = False
    return _available


def _font(size):
    if size not in _cache:
        from PIL import ImageFont
        path = next(p for p in _FONTS if os.path.exists(p))
        _cache[size] = ImageFont.truetype(path, size)
    return _cache[size]


def put(img, text, org, size=24, color=(255, 255, 255), outline=(0, 0, 0)):
    """画像に日本語を書き込む（BGR画像をその場で置き換えて返す）。

    org は cv2.putText と同じく「文字の左下」を指す。
    outline を指定すると、まわりに縁取りを付ける（明るい背景でも読めるように）。
    """
    if not available():
        cv2.putText(img, text, org, cv2.FONT_HERSHEY_SIMPLEX, size / 30.0,
                    color, 2, cv2.LINE_AA)
        return img
    from PIL import Image, ImageDraw
    pil = Image.fromarray(cv2.cvtColor(img, cv2.COLOR_BGR2RGB))
    draw = ImageDraw.Draw(pil)
    font = _font(size)
    x, y = org[0], org[1] - size            # PIL は左上を指すので上へずらす
    rgb = (color[2], color[1], color[0])
    if outline is not None:
        oc = (outline[2], outline[1], outline[0])
        for dx, dy in ((-2, 0), (2, 0), (0, -2), (0, 2), (-2, -2), (2, -2), (-2, 2), (2, 2)):
            draw.text((x + dx, y + dy), text, font=font, fill=oc)
    draw.text((x, y), text, font=font, fill=rgb)
    out = cv2.cvtColor(np.array(pil), cv2.COLOR_RGB2BGR)
    img[:, :, :] = out
    return img
